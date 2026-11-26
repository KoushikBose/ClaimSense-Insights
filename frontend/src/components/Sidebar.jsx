import { BarChart3, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";

export default function Sidebar({ meta, userId, onUser, onExample, onClear, busy, hasHistory, open, onClose }) {
  const user = meta?.users.find((u) => u.id === userId);

  return (
    <>
      <div className={`scrim ${open ? "show" : ""}`} onClick={onClose} />
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <BarChart3 size={18} />
          </div>
          <div>
            <strong>ClaimSense</strong>
            <span>Insights</span>
          </div>
          <button className="icon-btn close-btn" onClick={onClose} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="side-section">
          <h3>Signed in as</h3>
          <div className="users">
            {meta?.users.map((u) => (
              <button
                key={u.id}
                className={`user-card ${u.id === userId ? "active" : ""}`}
                onClick={() => onUser(u.id)}
                disabled={busy}
              >
                <span className="avatar">{u.name.split(" ").map((p) => p[0]).join("")}</span>
                <span className="user-meta">
                  <strong>{u.name}</strong>
                  <small>{u.title}</small>
                </span>
              </button>
            ))}
          </div>
          {user && (
            <div className="access">
              <ShieldCheck size={14} />
              <span>Can query</span>
              {user.tables.map((t) => (
                <code key={t}>{t}</code>
              ))}
            </div>
          )}
        </div>

        <div className="side-section grow">
          <h3>
            <Sparkles size={13} /> Try these
          </h3>
          <div className="examples">
            {meta?.examples.map((ex) => (
              <button key={ex} className="example" onClick={() => onExample(ex)} disabled={busy}>
                {ex}
              </button>
            ))}
          </div>
        </div>

        <div className="side-footer">
          <button className="ghost-btn" onClick={onClear} disabled={busy || !hasHistory}>
            <Trash2 size={14} /> Clear conversation
          </button>
        </div>
      </aside>
    </>
  );
}
