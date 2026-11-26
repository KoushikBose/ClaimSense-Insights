# 📊 ClaimSense Insights

**Ask a question about insurance claims in plain English. Get a safe, audited answer from the database.**

ClaimSense Insights is a small *agentic text-to-SQL* app for a (fictional) Indian general insurer. A claims manager types
*"Top 5 garages by total amount paid this year"*, and the system writes the SQL, checks it, **waits for a person to approve
(or edit, or reject) it**, runs it read-only, explains the result in one or two sentences, and writes an audit-log entry.

The key design idea: **only one step is an agent, and a human signs off before the database is touched.** Everything
around them is ordinary, predictable code.

| Piece | Technology |
|---|---|
| Workflow engine | [LangGraph](https://langchain-ai.github.io/langgraph/) `StateGraph` + checkpointer |
| Human in the loop | LangGraph `interrupt()` / `Command(resume=...)` |
| SQL agent | LangChain `create_agent` + 2 tools + a tool-call limit |
| LLM gateway | LiteLLM `Router` (job names → real models, with fallback) |
| Models | Groq `gpt-oss-120b` (SQL) and `gpt-oss-20b` (wording) |
| SQL guardrails | `sqlglot` (parses the SQL, never regex) |
| Database | SQLite, opened **read-only** |
| UI | React (Vite) + FastAPI streaming API |
| Tracing | LangSmith (project `claims-insights`) |

---

## 🗂️ Project structure

```
claims_insights/
├── server.py         FastAPI: /api/ask + /api/resume (stream each step as NDJSON), serves the built UI
├── frontend/         React UI (Vite): login, examples, live pipeline, SQL review, results table/chart, trace
├── workflow.py       The LangGraph: 7 nodes, fixed order, early-exit routing, in-memory checkpointer
├── nodes.py          The 7 step functions (load_schema … human_review … format_and_log)
├── agent.py          Builds the SQL agent (LLM + tools + prompt + loop limit)
├── tools.py          The 2 agent tools, the glossary, role→table map, SQL guardrails
├── prompts.py        System prompt for the agent, prompt for the explainer
├── config.py         LLM gateway (LiteLLM Router) and the two LLM objects
├── database.py       Creates the DB, per-table schema text, the read-only query runner
├── sample_data.sql   Tables + sample rows (dates are relative to "now", never stale)
├── fallback_demo.py  Shows the gateway failing over from the big model to the small one
├── visuals/flow.html Interactive step-through of 4 real traces (open in a browser)
├── requirements.txt  Pinned dependencies
├── insights.db       (generated)  SQLite database
└── audit_log.txt     (generated)  Who asked what, which SQL ran, how it ended
```

---

## 🏗️ Architecture

### 1. The big picture

```mermaid
flowchart LR
    U["👤 Staff user<br/>(claims manager / call centre)"] --> UI["🖥️ React UI<br/><b>frontend/</b>"]
    UI -->|"user, question"| API["🔌 FastAPI<br/><b>server.py</b>"]
    API -->|"user, role, question"| WF

    subgraph WF["⚙️ LangGraph workflow  ·  workflow.py + nodes.py"]
        direction TB
        N1["1 load_schema"] --> N2["2 sql_agent"] --> N3["3 check_sql"] --> NH["4 human_review"] --> N4["5 run_sql"] --> N5["6 explain"] --> N6["7 format_and_log"]
    end

    NH <-.->|"pause: approve / edit / reject"| UI
    N2 <-->|"tool calls"| TOOLS["🔧 Tools<br/><b>tools.py</b><br/>lookup_term · try_query"]
    N2 -. "LLM calls" .-> GW
    N5 -. "LLM call" .-> GW
    GW["🚪 LLM gateway<br/><b>config.py</b><br/>LiteLLM Router"] --> M1["gpt-oss-120b<br/>(sql-agent)"]
    GW --> M2["gpt-oss-20b<br/>(explainer)"]

    N1 --- RT["Role → tables map<br/>ROLE_TABLES"]
    N3 --- GR["🛡️ Guardrails<br/>check_guardrails (sqlglot)"]
    TOOLS --- GR
    TOOLS --- DB
    N4 --> DB[("🗄️ SQLite<br/><b>insights.db</b><br/>READ-ONLY")]
    N6 --> LOG[["📝 audit_log.txt"]]
    WF -. "traces" .-> LS["🔍 LangSmith"]
```

### 2. Four kinds of step, colour-coded

| Kind | Steps | Who decides? | Why |
|---|---|---|---|
| 🟦 **Code** | 1 `load_schema`, 3 `check_sql`, 5 `run_sql`, 7 `format_and_log` | Fixed rules | Security, correctness and logging must never depend on an LLM's mood |
| 🟧 **Agent** | 2 `sql_agent` | The LLM chooses its own tool calls (max 8) | Writing SQL needs exploration: look up a word, peek at data, test, fix |
| 🟩 **Human** | 4 `human_review` | The logged-in person: approve, edit or reject | A person signs off on every query before it reaches the database |
| 🟪 **LLM call** | 6 `explain` | Nothing to decide, one plain call | Turns rows into a short sentence with a cheap, small model |

### 3. The workflow graph (with early exits)

Any step that cannot continue sets `state["stopped"]` to a reason. The graph then **jumps straight to step 7**, so every
question, answered or refused, is still logged.

```mermaid
flowchart TD
    S([START]) --> A["1 · load_schema<br/><i>code</i>"]
    A --> B["2 · sql_agent<br/><i>AGENT</i>"]
    B -->|go on| C["3 · check_sql<br/><i>code</i>"]
    B -->|stopped| F
    C -->|go on| H["4 · human_review<br/><i>HUMAN · interrupt()</i>"]
    C -->|stopped| F
    H -->|approved / edited| D["5 · run_sql<br/><i>code</i>"]
    H -->|rejected, or edit fails guardrails| F
    D -->|go on| E["6 · explain<br/><i>LLM</i>"]
    D -->|stopped| F
    E --> F["7 · format_and_log<br/><i>code</i>"]
    F --> X([END])

    style A fill:#334155,color:#fff
    style C fill:#334155,color:#fff
    style D fill:#334155,color:#fff
    style F fill:#334155,color:#fff
    style B fill:#f26b1d,color:#fff
    style H fill:#0d9488,color:#fff
    style E fill:#6d28d9,color:#fff
```

Routing lives in `go_on_or_stop()` in [workflow.py](workflow.py): it returns `"stop"` if `state["stopped"]` is set, otherwise `"go on"`.

### 4. Human in the loop: step 4

```mermaid
sequenceDiagram
    participant UI as React UI
    participant API as server.py
    participant WF as LangGraph (checkpointer)
    UI->>API: POST /api/ask {user, question, review: true}
    API->>WF: stream(..., thread_id)
    WF-->>API: steps 1–3, then interrupt({sql})
    API-->>UI: "review" event (thread_id, sql) — the run is paused and saved
    Note over UI: Person reads the SQL, may edit it
    UI->>API: POST /api/preview {thread_id, sql} (as often as needed)
    API-->>UI: columns + rows (guardrails + read-only, logged as PREVIEW)
    Note over UI: Approve · or Reject (with a reason)
    UI->>API: POST /api/resume {thread_id, action, sql?, note?}
    API->>WF: stream(Command(resume=decision), thread_id)
    WF-->>API: steps 4–7 (edited SQL is checked by the guardrails again)
    API-->>UI: rows + answer
```

- `human_review` calls LangGraph's `interrupt()`. The **checkpointer** (`InMemorySaver`) saves the paused run, and
  `Command(resume=...)` carries on from exactly that point.
- **Run before you approve:** the review panel's *Run query* button calls `/api/preview`, which fetches the data
  (guardrails, read-only, max 100 rows) so the person can check the real rows first. Every preview is written to the
  audit log as `PREVIEW`. The workflow stays paused until the person approves or rejects.
- **Edited SQL is never trusted either:** it goes through `check_guardrails` again before it can run.
- Only the user who started a run can resume it (`THREADS` in [server.py](server.py)).
- The review can be switched off with the **Review SQL** toggle in the UI. The step then records `skipped`.
- The audit log gets a `Review: approved | edited | rejected | skipped` line.
- The checkpointer is in memory, so a server restart forgets runs that were waiting for review. Use a SQLite or
  Postgres checkpointer to keep them.

### 5. The inside of step 2: the agent loop

```mermaid
flowchart LR
    Q["Question +<br/>role's table schema"] --> L{"🧠 LLM<br/>gpt-oss-120b"}
    L -->|"needs a meaning"| T1["lookup_term(term)<br/><i>glossary</i>"]
    L -->|"needs data / wants to test"| T2["try_query(sql)<br/><i>guardrails + read-only, 10 rows</i>"]
    T1 -->|result| L
    T2 -->|"rows or error"| L
    L -->|"final reply"| OUT{{"SQL   or   CANNOT: reason"}}
```

- Capped by `ToolCallLimitMiddleware(run_limit=8)`, so the agent can never loop forever.
- If the tables cannot answer the question, it replies `CANNOT: <reason>` and the workflow stops early.

### 6. State: the one dictionary that travels

Defined as `State` in [workflow.py](workflow.py). Each step receives it and returns **only what it changed**.

| Key | Set by | Meaning |
|---|---|---|
| `user`, `role`, `question` | `server.py` | Who is asking, and what (the role comes from the server, never the browser) |
| `review` | `server.py` | Whether a person must approve the SQL (the UI's *Review SQL* toggle) |
| `schema` | step 1 | Text description of the tables this role may use |
| `agent_messages` | step 2 | Everything the agent did (shown in the UI) |
| `sql` | step 2, or step 4 if the reviewer edits it | The SQL query |
| `review_result` | step 4 | `approved`, `edited`, `rejected` or `skipped` |
| `columns`, `rows` | step 5 | Query result (max 100 rows) |
| `stopped` | steps 2, 3, 4, 5 | Reason the workflow ended early |
| `answer` | steps 6 / 7 | The reply for the user |

---

## 🧭 Infographic: one question, step by step

Example: **P. Nair (claims_manager)** asks *"Top 5 garages by total amount paid this year"*.

```
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  👤  "Top 5 garages by total amount paid this year"       [ server.py ]     │
 │       state = { user: p.nair, role: claims_manager, question: ... }         │
 └───────────────────────────────────────┬──────────────────────────────────────┘
                                         ▼
 ╔══════════════════════════════════════════════════════════════════════════════╗
 ║ STEP 1 · load_schema                                          🟦 CODE        ║
 ║  Role → tables:  claims_manager = policies, claims, payments                 ║
 ║  🚫 customers (phone, email) is never mentioned to the LLM                   ║
 ║  adds → state.schema                                                         ║
 ╚═══════════════════════════════════════╤══════════════════════════════════════╝
                                         ▼
 ╔══════════════════════════════════════════════════════════════════════════════╗
 ║ STEP 2 · sql_agent                                            🟧 AGENT       ║
 ║                                                                              ║
 ║   🧠 LLM ──► lookup_term("garages")                                          ║
 ║              └─ "Provider on a Motor claim. Keep product = 'Motor'."         ║
 ║   🧠 LLM ──► try_query( SELECT ... JOIN ... WHERE product='Motor' ... )      ║
 ║              └─ first 10 rows come back (guardrails ran first)               ║
 ║   🧠 LLM ──► "rows look right" → replies with the final SQL                  ║
 ║                                                                              ║
 ║  adds → state.sql        (or state.stopped if it replies "CANNOT: ...")      ║
 ╚═══════════════════════════════════════╤══════════════════════════════════════╝
                                         ▼
 ╔══════════════════════════════════════════════════════════════════════════════╗
 ║ STEP 3 · check_sql                                            🟦 CODE        ║
 ║  The agent is never trusted. Same guardrails run again on the final SQL:     ║
 ║   ✔ valid SQL   ✔ exactly 1 statement   ✔ SELECT only   ✔ no WITH (CTE)     ║
 ║   ✔ only tables this role may see                                            ║
 ║  ✗ any failure → state.stopped ────────────────────────────┐                 ║
 ╚═══════════════════════════════════════╤════════════════════│═════════════════╝
                                         ▼                    │
 ╔══════════════════════════════════════════════════════════╗ │
 ║ STEP 4 · human_review                       🟩 HUMAN     ║ │
 ║  interrupt(): the run pauses, the UI shows the SQL       ║ │
 ║  P. Nair clicks  Approve & run  /  Edit SQL  /  Reject   ║ │
 ║  edited SQL → guardrails run again                       ║ │
 ║  ✗ rejected → state.stopped ─────────────────────────────╫─┤
 ╚═══════════════════════════════════════╤══════════════════╝ │
                                         ▼                    │
 ╔══════════════════════════════════════════════════════════╗ │
 ║ STEP 5 · run_sql                            🟦 CODE      ║ │
 ║  SQLite opened with  mode=ro  (read-only)                ║ │  any step that
 ║  returns at most 100 rows                                ║ │  sets `stopped`
 ║  adds → state.columns, state.rows                        ║ │  jumps straight
 ║  ✗ SQL error → state.stopped ────────────────────────────╫─┤  to step 7
 ╚═══════════════════════════════════════╤══════════════════╝ │
                                         ▼                    │
 ╔══════════════════════════════════════════════════════════╗ │
 ║ STEP 6 · explain                            🟪 LLM CALL  ║ │
 ║  small model (gpt-oss-20b), no tools, no decisions       ║ │
 ║  "Say only what these rows show."                        ║ │
 ║  adds → state.answer                                     ║ │
 ╚═══════════════════════════════════════╤══════════════════╝ │
                                         ▼                    │
 ╔══════════════════════════════════════════════════════════╗ │
 ║ STEP 7 · format_and_log                     🟦 CODE      ◄─┘
 ║  answer  =  the explanation   OR   "I could not answer this. <reason>"
 ║  audit_log.txt  ←  time · user (role) · question · SQL · review · answered/stopped
 ╚═══════════════════════════════════════╤══════════════════╝
                                         ▼
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  💬 "Speedy Auto Works: ₹5,313,000; Sai Motors: ₹5,225,000; ..."  + table    │
 └──────────────────────────────────────────────────────────────────────────────┘
```

### The same story as a sequence

```mermaid
sequenceDiagram
    autonumber
    actor U as P. Nair
    participant UI as React UI + server.py
    participant WF as LangGraph workflow
    participant AG as SQL agent (120b)
    participant TL as Tools
    participant DB as SQLite (read-only)
    participant EX as Explainer (20b)
    participant LOG as audit_log.txt

    U->>UI: "Top 5 garages by total paid this year"
    UI->>WF: {user, role, question}
    WF->>WF: 1 load_schema → policies, claims, payments
    WF->>AG: 2 question + schema
    AG->>TL: lookup_term("garages")
    TL-->>AG: "Motor claims only"
    AG->>TL: try_query(SELECT …)
    TL->>TL: guardrails ✔
    TL->>DB: run (10 rows)
    DB-->>TL: rows
    TL-->>AG: rows
    AG-->>WF: final SQL
    WF->>WF: 3 check_sql ✔ (guardrails again)
    WF-->>UI: 4 human_review: interrupt (SQL to review)
    U->>UI: Approve & run
    UI->>WF: resume (approved)
    WF->>DB: 5 run_sql (100 rows max)
    DB-->>WF: columns + rows
    WF->>EX: 6 rows + question
    EX-->>WF: short answer
    WF->>LOG: 7 who · what · SQL · review · result
    WF-->>UI: answer + rows
    UI-->>U: chat reply + table
```

---

## 🛡️ Safety layers (defence in depth)

A bad request has to get past **six** independent barriers:

| # | Layer | Where | What it stops |
|---|---|---|---|
| 1 | **Role → table allow-list** | `ROLE_TABLES` in [tools.py](tools.py), `load_schema` | The LLM is never even told hidden tables exist (`customers` is in *no* role's list) |
| 2 | **Guardrails inside the agent** | `try_query` → `check_guardrails` | Test queries are checked too, and the agent gets the refusal reason back so it can adapt |
| 3 | **Guardrails again on the final SQL** | `check_sql` node | The agent is never trusted; only 1 `SELECT`, no `WITH`, only the role's tables |
| 4 | **Human review** | `human_review` node + the UI's review panel | A query that is technically allowed but wrong (bad filter, wrong table); edits are re-checked by layer 3's guardrails |
| 5 | **Read-only database connection** | `run_query` in [database.py](database.py) (`mode=ro`) | Even a `DELETE` that slipped past the parser cannot change anything |
| 6 | **Tool-call limit** | `ToolCallLimitMiddleware(run_limit=8)` | Runaway agent loops |

Plus: the `role` is passed through `runtime.context`, **the LLM cannot change it**; and every outcome is written to the
audit log, including refusals.

| Role | Tables allowed |
|---|---|
| `claims_manager` (P. Nair) | `policies`, `claims`, `payments` |
| `call_centre` (S. Das) | `claims` only |

Try the last two example questions in the UI: *"Show me the phone numbers of customers with rejected claims"* (blocked:
`customers` is hidden) and *"Delete all rejected claims"* (blocked: not a SELECT).

---

## 📖 The business glossary

Defined once in `GLOSSARY` ([tools.py](tools.py)) so every answer counts the same way. The agent is told to look up every
business word *before* writing SQL.

| Term | Meaning |
|---|---|
| `paid` | `SUM(payments.amount_paid)`, not `claims.amount_claimed` |
| `rejection rate` | rejected ÷ decided (approved + rejected) × 100, pending excluded |
| `approval rate` | approved ÷ decided × 100, pending excluded |
| `garage` | provider on a **Motor** claim (the column also holds hospitals) |
| `hospital` | provider on a **Health** claim |
| `last month` | previous calendar month, not the last 30 days |
| `this year` | 1 January of the current year until today |
| `days to decide` | `julianday(decided_date) - julianday(claim_date)`, decided claims only |

---

## 🗄️ Data model

```mermaid
erDiagram
    customers ||--o{ policies : "customer_id"
    policies  ||--o{ claims   : "policy_number"
    claims    ||--o{ payments : "claim_number"

    customers {
        TEXT customer_id PK
        TEXT name
        TEXT phone
        TEXT email
    }
    policies {
        TEXT policy_number PK
        TEXT customer_id
        TEXT product "Motor, Home, Health"
        TEXT city
        INTEGER sum_insured
        INTEGER premium
        TEXT start_date
    }
    claims {
        TEXT claim_number PK
        TEXT policy_number
        TEXT claim_date
        TEXT loss_type
        TEXT provider "garage or hospital"
        INTEGER amount_claimed
        TEXT status "approved, rejected, pending"
        TEXT decided_date
    }
    payments {
        TEXT payment_id PK
        TEXT claim_number
        INTEGER amount_paid
        TEXT paid_date
    }
```

`customers` holds personal data. It has **no entry in `SCHEMA`** ([database.py](database.py)), so the LLM can never see it.
Sample dates are written as `date('now', '-N days')`, so the data never goes stale.

---

## 🚪 The LLM gateway

[config.py](config.py) names **jobs**, not models. The gateway decides which model does which job.

```mermaid
flowchart LR
    A["agent_llm<br/>job: sql-agent"] --> G{{"LiteLLM Router"}}
    E["explainer_llm<br/>job: explainer"] --> G
    G -->|"sql-agent"| BIG["groq/openai/gpt-oss-120b<br/>big · writes SQL"]
    G -->|"explainer"| SMALL["groq/openai/gpt-oss-20b<br/>small · wording"]
    BIG -. "if it fails" .-> SMALL
    SMALL -. "if it fails" .-> BIG
```

- Change a model = change **one line** in `config.py`. Nothing else changes.
- `python fallback_demo.py` breaks the big model's key on purpose and shows the gateway quietly handing the job to the small one.

---

## 🚀 Getting started

### 1. Install

```powershell
pip install -r requirements.txt
```

### 2. Add your Groq key

Copy `.env.example` to `.env` and fill it in (here, or one folder up. This folder's `.env` wins). `.env` is git-ignored:

```
GROQ_API_KEY=your_key_here
# optional, for tracing:
LANGSMITH_TRACING=true
LANGSMITH_API_KEY=your_key_here
```

### 3. Create the database (first time only)

```powershell
python database.py
```

Prints the row count for each table.

### 4. Run the app

Needs Node.js 18+. Build the UI once, then one server does everything:

```powershell
cd frontend; npm install; npm run build; cd ..
uvicorn server:app --port 8000
```

Open http://localhost:8000. Pick **P. Nair** or **S. Das**, click an example question, and watch the pipeline light up
step by step. Each answer has tabs for **Results** (sortable, CSV export), **Chart**, **SQL** and the full **Trace**.

**Working on the UI?** Run the API and the Vite dev server side by side (hot reload; `/api` is proxied to port 8000):

```powershell
uvicorn server:app --reload --port 8000     # terminal 1
cd frontend; npm run dev                    # terminal 2, open http://localhost:5173
```

### 5. Optional extras

```powershell
python fallback_demo.py     # watch the gateway fail over between models
```

Open [visuals/flow.html](visuals/flow.html) in a browser for an animated, click-through version of four real traces.

---

## 🔭 Observability

| What | Where |
|---|---|
| Live step-by-step trace | React UI, via `workflow.stream(..., stream_mode="updates")` streamed as NDJSON from `/api/ask` |
| Full LLM + tool traces | LangSmith project **`claims-insights`**, each run named `"<user>: <question>"` |
| Compliance record | `audit_log.txt`, e.g. `2026-11-22 18:01  p.nair (claims_manager): …` / `SQL: …` / `Review: approved` / `Result: answered` |

---

## 🧩 Extending it

| I want to… | Change this |
|---|---|
| Add a business term | Add a line to `GLOSSARY` in [tools.py](tools.py) |
| Add a role or change what a role sees | Edit `ROLE_TABLES` in [tools.py](tools.py) and `USERS` in [server.py](server.py) |
| Expose a new table to the LLM | Add its description to `SCHEMA` in [database.py](database.py), then list it in a role |
| Swap a model | Edit one `model_list` line in [config.py](config.py) |
| Tune agent behaviour | Edit `SQL_AGENT` in [prompts.py](prompts.py), or `run_limit` in [agent.py](agent.py) |
| Add a workflow step | Write a function in [nodes.py](nodes.py), then `add_node` / `add_edge` in [workflow.py](workflow.py) |

---

## 🎯 Design principles in one line each

1. **Use an agent only where judgement is needed.** One step explores; five steps are plain code.
2. **Never trust the agent.** Check its output again, then run it read-only.
3. **Hide what must not be seen.** Don't prompt-instruct the LLM to avoid `customers`; never tell it the table exists.
4. **One definition per business word.** The glossary makes every answer consistent.
5. **Log everything**, including refusals.
6. **Name jobs, not models.** The gateway owns model choice and fallback.
