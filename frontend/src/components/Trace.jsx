import { useState } from "react";
import { ChevronRight } from "lucide-react";
import SqlBlock from "./SqlBlock.jsx";

const KIND_LABEL = { code: "code", agent: "agent", llm: "LLM", human: "human" };

// Every step the workflow took, with what it did
export default function Trace({ steps, turnSteps, running }) {
  const byNode = Object.fromEntries(steps.map((s, i) => [s.node, { ...s, n: i + 1 }]));
  return (
    <ol className="trace">
      {turnSteps.map((s, i) => (
        <TraceStep key={i} step={s} info={byNode[s.node]} defaultOpen={s.node === "sql_agent"} />
      ))}
      {running && (
        <li className="trace-step pending">
          <span className="trace-dot" />
          <span className="muted">waiting for the next step…</span>
        </li>
      )}
    </ol>
  );
}

function TraceStep({ step, info, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const stopped = step.lines.some((l) => l.kind === "stop");
  const summary = step.lines[step.lines.length - 1];

  return (
    <li className={`trace-step kind-${info?.kind} ${stopped ? "stopped" : ""}`}>
      <span className="trace-dot" />
      <button className="trace-head" onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className={`chev ${open ? "open" : ""}`} />
        <span className="trace-n">{info?.n}</span>
        <strong>{info?.label || step.node}</strong>
        <span className={`kind-pill kind-${info?.kind}`}>{KIND_LABEL[info?.kind]}</span>
        {!open && summary && <span className="trace-summary">{summary.text.split("\n")[0]}</span>}
      </button>
      {open && (
        <div className="trace-lines">
          {step.lines.map((l, i) => (
            <div key={i} className={`trace-line lk-${l.kind}`}>
              <span className="trace-label">{l.label}</span>
              {l.kind === "sql" || (l.kind === "tool" && /^\s*select/i.test(l.text)) ? (
                <SqlBlock sql={l.text} compact />
              ) : (
                <pre className="trace-text">{l.text}</pre>
              )}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
