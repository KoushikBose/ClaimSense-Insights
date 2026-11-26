import { ArrowRight, Database, ShieldCheck, UserCheck, Workflow } from "lucide-react";

export default function EmptyState({ examples, onPick, user }) {
  return (
    <div className="empty">
      <div className="empty-glow" />
      <h2>
        What would you like to know{user ? `, ${user.name.split(" ").pop()}` : ""}?
      </h2>
      <p>
        An agent writes the SQL, code checks it, you approve it, and the database runs it read-only. You see every step
        as it happens.
      </p>

      <div className="features">
        <div>
          <Workflow size={16} /> 7-step workflow, 1 agent
        </div>
        <div>
          <UserCheck size={16} /> You approve every query
        </div>
        <div>
          <ShieldCheck size={16} /> 5 layers of guardrails
        </div>
        <div>
          <Database size={16} /> Read-only, fully audited
        </div>
      </div>

      <div className="example-grid">
        {examples.map((ex) => (
          <button key={ex} className="example-card" onClick={() => onPick(ex)}>
            <span>{ex}</span>
            <ArrowRight size={16} />
          </button>
        ))}
      </div>
    </div>
  );
}
