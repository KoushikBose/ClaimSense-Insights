import { useEffect, useState } from "react";
import { AlertTriangle, BarChart2, Bot, Code2, ListTree, ShieldAlert, Table2, Timer, UserCheck } from "lucide-react";
import Pipeline from "./Pipeline.jsx";
import ReviewPanel from "./ReviewPanel.jsx";
import ResultTable from "./ResultTable.jsx";
import BarChart, { chartable } from "./BarChart.jsx";
import SqlBlock from "./SqlBlock.jsx";
import Trace from "./Trace.jsx";

export default function Turn({ turn, steps, onDecide, busy }) {
  const running = turn.status === "running";
  const inReview = turn.status === "review";
  const hasRows = turn.rows.length > 0;
  const canChart = chartable(turn.columns, turn.rows);
  const reviewLine = turn.steps.find((s) => s.node === "human_review")?.lines[0];
  const reviewed = reviewLine && turn.review !== false;

  const tabs = [
    hasRows && { id: "table", label: `Results · ${turn.rows.length}`, icon: Table2 },
    canChart && { id: "chart", label: "Chart", icon: BarChart2 },
    turn.sql && !inReview && { id: "sql", label: "SQL", icon: Code2 },
    turn.steps.length > 0 && { id: "trace", label: `Trace · ${turn.steps.length}`, icon: ListTree },
  ].filter(Boolean);

  const [tab, setTab] = useState(null);
  const activeTab = tabs.find((t) => t.id === tab) ? tab : tabs[0]?.id;
  // while running, follow the trace; once results land, switch to them
  useEffect(() => {
    if (running) setTab("trace");
    else setTab(null);
  }, [running]);

  return (
    <article className="turn">
      <div className="q-row">
        <div className="q-bubble">
          <span className="q-who">
            {turn.user.name} · {turn.user.title}
          </span>
          {turn.question}
        </div>
      </div>

      <div className={`a-card status-${turn.status}`}>
        <div className="a-head">
          <div className="a-avatar">
            <Bot size={16} />
          </div>
          <Pipeline steps={steps} turn={turn} />
          {reviewed && (
            <span className={`reviewed ${reviewLine.kind === "stop" ? "bad" : ""}`} title={reviewLine.text}>
              <UserCheck size={12} /> {turn.user.name}:{" "}
              {turn.decision === "reject" ? "rejected" : reviewLine.kind === "stop" ? "edit blocked" : "approved"}
            </span>
          )}
          {turn.ms > 0 && (
            <span className="elapsed">
              <Timer size={12} /> {(turn.ms / 1000).toFixed(1)}s
            </span>
          )}
        </div>

        <div className="a-body">
          {running && !turn.answer && <ThinkingLine turn={turn} steps={steps} />}

          {inReview && <ReviewPanel turn={turn} onDecide={onDecide} busy={busy} />}

          {turn.answer && turn.status === "stopped" && (
            <div className="answer refused">
              <ShieldAlert size={18} />
              <div>
                <strong>{turn.decision === "reject" ? "Rejected by reviewer" : "Request blocked"}</strong>
                <p>{turn.stopped || turn.answer}</p>
              </div>
            </div>
          )}
          {turn.answer && turn.status === "error" && (
            <div className="answer refused">
              <AlertTriangle size={18} />
              <div>
                <strong>Something went wrong</strong>
                <p>{turn.answer}</p>
              </div>
            </div>
          )}
          {turn.answer && (turn.status === "answered" || (running && !turn.stopped)) && (
            <p className="answer">{turn.answer}</p>
          )}
        </div>

        {tabs.length > 0 && (
          <div className="a-panels">
            <div className="tabs" role="tablist">
              {tabs.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={activeTab === id}
                  className={`tab ${activeTab === id ? "active" : ""}`}
                  onClick={() => setTab(id)}
                >
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
            <div className="panel">
              {activeTab === "table" && <ResultTable columns={turn.columns} rows={turn.rows} name={turn.question} />}
              {activeTab === "chart" && <BarChart columns={turn.columns} rows={turn.rows} />}
              {activeTab === "sql" && <SqlBlock sql={turn.sql} />}
              {activeTab === "trace" && <Trace steps={steps} turnSteps={turn.steps} running={running} />}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

function ThinkingLine({ turn, steps }) {
  const done = new Set(turn.steps.map((s) => s.node));
  const next = turn.stopped ? steps[steps.length - 1] : steps.find((s) => !done.has(s.node));
  const text = {
    load_schema: "Loading the tables your role can see…",
    sql_agent: "The agent is exploring the data and writing SQL…",
    check_sql: "Checking the SQL against the guardrails…",
    human_review: "Applying your review…",
    run_sql: "Running the query read-only…",
    explain: "Writing a short explanation…",
    format_and_log: "Writing the audit log…",
  }[next?.node];
  return (
    <div className="thinking">
      <span className="dots">
        <i />
        <i />
        <i />
      </span>
      {text || "Working…"}
    </div>
  );
}
