"""API for the React UI of ClaimSense Insights.

Dev:   uvicorn server:app --reload --port 8000      (and `npm run dev` in frontend/)
Prod:  cd frontend && npm run build, then  uvicorn server:app --port 8000  and open http://localhost:8000
(first time: python database.py)

    POST /api/ask      starts a run; streams each step; stops with a "review" event if a person must approve the SQL
    POST /api/preview  while a run waits for review: runs its SQL (or the edited SQL) read-only to look at the data
    POST /api/resume   the person's decision (approve / edit / reject); streams the rest of the same run
"""

import json
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from langgraph.types import Command
from pydantic import BaseModel

import database
from nodes import LOG
from tools import ROLE_TABLES, check_guardrails
from workflow import workflow

# The role is decided here, on the server. The browser only says who it is logged in as.
USERS = {
    "p.nair": {"name": "P. Nair", "title": "Claims manager", "role": "claims_manager"},
    "s.das": {"name": "S. Das", "title": "Call centre", "role": "call_centre"},
}
EXAMPLES = [
    "Top 5 garages by total amount paid this year",
    "Which city has the highest rejection rate for health claims?",
    "What is the total amount we paid out last month?",
    "Show me the phone numbers of customers with rejected claims",
    "Delete all rejected claims",
]
STEPS = [  # each step of the workflow, and what kind of step it is
    {"node": "load_schema", "label": "Load schema", "kind": "code"},
    {"node": "sql_agent", "label": "SQL agent", "kind": "agent"},
    {"node": "check_sql", "label": "Check SQL", "kind": "code"},
    {"node": "human_review", "label": "Human review", "kind": "human"},
    {"node": "run_sql", "label": "Run SQL", "kind": "code"},
    {"node": "explain", "label": "Explain", "kind": "llm"},
    {"node": "format_and_log", "label": "Format & log", "kind": "code"},
]
REVIEW_TEXT = {
    "approved": "Approved as written",
    "edited": "Approved with edits (guardrails checked again)",
    "rejected": "Rejected",
    "skipped": "Review turned off: ran automatically",
}

# thread_id -> user who started it, so only that user can resume their own paused run
THREADS = {}

app = FastAPI(title="ClaimSense Insights")


class Ask(BaseModel):
    user: str
    question: str
    review: bool = True


class Preview(BaseModel):
    user: str
    thread_id: str
    sql: str


class Resume(BaseModel):
    user: str
    thread_id: str
    action: Literal["approve", "reject"]
    sql: str = ""
    note: str = ""


# Turns one step's update into lines to show: what the step did
def get_lines(node, update):
    if node == "load_schema":
        return [{"label": "Tables this role can use", "kind": "schema", "text": update["schema"]}]
    if node == "sql_agent":
        lines = []
        for message in update["agent_messages"]:
            if message.type == "ai":
                for call in message.tool_calls:
                    args = call["args"]
                    text = args.get("sql") or args.get("term") or json.dumps(args)
                    lines.append({"label": f"Tool call · {call['name']}", "kind": "tool", "text": text})
            elif message.type == "tool":
                lines.append({"label": "Tool result", "kind": "result", "text": str(message.content)})
        if update.get("sql"):
            lines.append({"label": "Final SQL", "kind": "sql", "text": update["sql"]})
        else:
            lines.append({"label": "Cannot answer", "kind": "stop", "text": update.get("stopped", "")})
        return lines
    if node == "check_sql":
        if update.get("stopped"):
            return [{"label": "Guardrails", "kind": "stop", "text": update["stopped"]}]
        return [{"label": "Guardrails", "kind": "ok", "text": "Passed"}]
    if node == "human_review":
        result = update.get("review_result", "")
        lines = [{"label": "Reviewer", "kind": "stop" if update.get("stopped") else "ok",
                  "text": update.get("stopped") or REVIEW_TEXT.get(result, result)}]
        if result == "edited":
            lines.append({"label": "SQL after edit", "kind": "sql", "text": update["sql"]})
        return lines
    if node == "run_sql":
        if update.get("stopped"):
            return [{"label": "Database", "kind": "stop", "text": update["stopped"]}]
        return [{"label": "Database", "kind": "ok", "text": f"{len(update['rows'])} rows (read-only)"}]
    if node == "explain":
        return [{"label": "Explainer", "kind": "text", "text": update["answer"]}]
    return [{"label": "Audit", "kind": "ok", "text": "Saved to audit_log.txt"}]


# Runs (or resumes) the workflow and turns it into one JSON object per line
def stream(graph_input, thread_id, run_name):
    config = {"configurable": {"thread_id": thread_id}, "run_name": run_name}  # run_name: the name in LangSmith

    def events():
        try:
            for update in workflow.stream(graph_input, config, stream_mode="updates"):
                for node, changes in update.items():
                    if node == "__interrupt__":                 # paused: a person must look at the SQL
                        yield json.dumps({"type": "review", "thread_id": thread_id, **changes[0].value}) + "\n"
                        return
                    changes = changes or {}                     # a step that changed nothing sends None
                    event = {"type": "step", "node": node, "lines": get_lines(node, changes)}
                    for key in ("sql", "columns", "rows", "answer", "stopped"):
                        if key in changes:
                            event[key] = changes[key]
                    yield json.dumps(event, default=str) + "\n"
            THREADS.pop(thread_id, None)
            yield json.dumps({"type": "done"}) + "\n"
        except Exception as error:
            THREADS.pop(thread_id, None)
            yield json.dumps({"type": "error", "message": str(error)}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson")


@app.get("/api/meta")
def meta():
    return {
        "users": [{"id": key, **info, "tables": ROLE_TABLES[info["role"]]} for key, info in USERS.items()],
        "examples": EXAMPLES,
        "steps": STEPS,
    }


@app.post("/api/ask")
def ask(body: Ask):
    if body.user not in USERS:
        raise HTTPException(400, "Unknown user")
    question = body.question.strip()
    if not question:
        raise HTTPException(400, "Empty question")

    thread_id = str(uuid.uuid4())
    THREADS[thread_id] = body.user
    graph_input = {"user": body.user, "role": USERS[body.user]["role"], "question": question, "review": body.review}
    return stream(graph_input, thread_id, f"{body.user}: {question}")


# The paused run this user may act on, or an HTTP error
def paused_run(user, thread_id):
    if THREADS.get(thread_id) != user:
        raise HTTPException(404, "This run is not waiting for your review (it may have expired after a server restart).")
    snapshot = workflow.get_state({"configurable": {"thread_id": thread_id}})
    if "human_review" not in snapshot.next:
        raise HTTPException(409, "This run is not waiting for a review.")
    return snapshot.values


@app.post("/api/preview")
def preview(body: Preview):
    state = paused_run(body.user, body.thread_id)
    sql = body.sql.strip()

    # The same guardrails and read-only connection as the real run
    refusal = check_guardrails(sql, state["role"])
    if refusal:
        return {"error": refusal}
    started = time.perf_counter()
    try:
        columns, rows = database.run_query(sql, limit=100)
    except Exception as error:
        return {"error": f"The query failed: {error}"}
    ms = round((time.perf_counter() - started) * 1000)

    # Looking at data is logged too
    with open(LOG, "a", encoding="utf-8") as file:
        file.write(f"{datetime.now():%Y-%m-%d %H:%M}  {body.user} ({state['role']}): PREVIEW for: {state['question']}\n")
        file.write(f"SQL: {sql}\n")
        file.write(f"Result: preview, {len(rows)} rows\n\n")

    return {"columns": columns, "rows": rows, "ms": ms}


@app.post("/api/resume")
def resume(body: Resume):
    paused_run(body.user, body.thread_id)

    decision = {"action": body.action, "sql": body.sql, "note": body.note}
    return stream(Command(resume=decision), body.thread_id, f"{body.user}: review ({body.action})")


# Serve the built React app (frontend/dist), if it has been built
DIST = Path(__file__).parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        file = DIST / path
        return FileResponse(file if path and file.is_file() else DIST / "index.html")
