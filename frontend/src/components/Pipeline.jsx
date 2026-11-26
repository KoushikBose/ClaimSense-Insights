import { Check, Loader2, X, Minus, Hand } from "lucide-react";

const KIND_LABEL = { code: "code", agent: "agent", llm: "LLM", human: "human" };

// The status of every step of one turn: done, running, stopped, skipped or waiting
export function stepStatuses(steps, turn) {
  const seen = new Map(turn.steps.map((s) => [s.node, s]));
  const stopIndex = steps.findIndex((s) => seen.get(s.node)?.lines.some((l) => l.kind === "stop"));
  const lastSeen = Math.max(-1, ...steps.map((s, i) => (seen.has(s.node) ? i : -1)));

  return steps.map((s, i) => {
    if (seen.has(s.node)) return stopIndex === i ? "stopped" : "done";
    if (stopIndex !== -1 && i > stopIndex && i < steps.length - 1) return "skipped";
    if (turn.status === "running" || turn.status === "review") {
      const next = stopIndex !== -1 ? steps.length - 1 : lastSeen + 1;
      if (i !== next) return "waiting";
      return turn.status === "review" ? "awaiting" : "running";
    }
    return turn.status === "error" ? "skipped" : "waiting";
  });
}

const ICON = {
  done: <Check size={12} strokeWidth={3} />,
  stopped: <X size={12} strokeWidth={3} />,
  running: <Loader2 size={12} className="spin" />,
  skipped: <Minus size={12} />,
  awaiting: <Hand size={11} />,
  waiting: null,
};

export default function Pipeline({ steps, turn, compact }) {
  const statuses = turn ? stepStatuses(steps, turn) : steps.map(() => "idle");
  return (
    <ol className={`pipeline ${compact ? "compact" : ""}`}>
      {steps.map((s, i) => (
        <li key={s.node} className={`pipe-step kind-${s.kind} st-${statuses[i]}`} title={`${i + 1}. ${s.node} · ${KIND_LABEL[s.kind]}`}>
          <span className="pipe-dot">{ICON[statuses[i]] ?? i + 1}</span>
          <span className="pipe-text">
            <span className="pipe-label">{s.label}</span>
            {!compact && <span className="pipe-kind">{KIND_LABEL[s.kind]}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
