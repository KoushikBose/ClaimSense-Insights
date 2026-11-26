"""The 7 steps of the workflow. Each step gets the state and returns only what it changed.

    1. load_schema     code    the role decides which tables the agent hears about
    2. sql_agent       AGENT   looks up words, looks at the data, tests its query, hands over the final SQL
    3. check_sql       code    the final query is checked again: the agent is never trusted
    4. human_review    HUMAN   a person approves, edits or rejects the SQL before it runs
    5. run_sql         code    the official run, read-only
    6. explain         LLM     one plain call: rows -> a short answer
    7. format_and_log  code    the reply, and an audit row (who asked what, which SQL ran, who reviewed it)

A step that cannot go on sets state["stopped"] to the reason, and the workflow jumps to step 7.
"""

from datetime import datetime
from pathlib import Path

from langgraph.types import interrupt

import database
from agent import build_agent
from config import explainer_llm
from prompts import EXPLAINER
from tools import ROLE_TABLES, check_guardrails

LOG = Path(__file__).parent / "audit_log.txt"     # the audit log sits next to the code


# 1. CODE
def load_schema(state):
    tables = ROLE_TABLES[state["role"]]
    return {"schema": "\n\n".join(database.SCHEMA[table] for table in tables)}


# 2. AGENT
def sql_agent(state):
    agent = build_agent(state["schema"])
    result = agent.invoke({"messages": [("user", state["question"])]}, context={"role": state["role"]})
    reply = result["messages"][-1].content.replace("```sql", "").replace("```", "").strip()

    if reply.startswith("CANNOT"):
        return {"stopped": reply.removeprefix("CANNOT:").strip(), "agent_messages": result["messages"]}
    return {"sql": reply, "agent_messages": result["messages"]}


# 3. CODE
def check_sql(state):
    refusal = check_guardrails(state["sql"], state["role"])
    if refusal:
        return {"stopped": refusal}     # not allowed: jump to the last step
    return {}                           # allowed: nothing changes, go on


# 4. HUMAN
# interrupt() pauses the workflow and hands the SQL to the UI. The run carries on when the
# person answers with {"action": "approve" | "reject", "sql": <maybe edited>, "note": <why>}.
# On resume this function runs again from the top, so nothing before interrupt() may have side effects.
def human_review(state):
    if not state.get("review"):
        return {"review_result": "skipped"}

    decision = interrupt({"sql": state["sql"]})

    if decision.get("action") != "approve":
        note = (decision.get("note") or "").strip()
        return {"stopped": "The reviewer rejected the SQL." + (f" Reason: {note}" if note else ""),
                "review_result": "rejected"}

    sql = (decision.get("sql") or state["sql"]).strip()
    if sql == state["sql"].strip():
        return {"review_result": "approved"}

    # The person changed the SQL: it gets the same guardrails as the agent's SQL
    refusal = check_guardrails(sql, state["role"])
    if refusal:
        return {"sql": sql, "stopped": refusal, "review_result": "edited"}
    return {"sql": sql, "review_result": "edited"}


# 5. CODE
def run_sql(state):
    try:
        columns, rows = database.run_query(state["sql"], limit=100)
    except Exception as error:
        return {"stopped": f"The query failed: {error}"}
    return {"columns": columns, "rows": rows}


# 6. LLM
def explain(state):
    rows = "\n".join([" | ".join(state["columns"])] + [" | ".join(map(str, row)) for row in state["rows"][:30]])
    reply = explainer_llm.invoke(EXPLAINER.format(question=state["question"], rows=rows))
    return {"answer": reply.content}


# 7. CODE
def format_and_log(state):
    # The reply: the answer, or why we stopped
    if state.get("stopped"):
        answer = "I could not answer this. " + state["stopped"]
        outcome = "stopped"
    else:
        answer = state["answer"]
        outcome = "answered"

    # The audit log: who asked what, which SQL ran, and how it ended
    with open(LOG, "a", encoding="utf-8") as file:
        file.write(f"{datetime.now():%Y-%m-%d %H:%M}  {state['user']} ({state['role']}): {state['question']}\n")
        file.write(f"SQL: {state.get('sql', '-')}\n")
        if state.get("review_result"):
            file.write(f"Review: {state['review_result']}\n")
        file.write(f"Result: {outcome}\n\n")

    return {"answer": answer}
