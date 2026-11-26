import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Database,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { preview } from "../api.js";
import SqlBlock from "./SqlBlock.jsx";
import ResultTable from "./ResultTable.jsx";

// Human in the loop: the workflow is paused until the person approves, edits or rejects the SQL.
// "Run" fetches the data read-only first, so the person can look at it before approving.
export default function ReviewPanel({ turn, onDecide, busy }) {
  const sql = turn.sql;
  const [draft, setDraft] = useState(sql);
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null); // { sql, columns, rows, ms } or { sql, error }
  const edited = draft.trim() !== sql.trim();
  const stale = result && result.sql !== draft.trim();

  async function run() {
    if (!draft.trim() || running) return;
    setRunning(true);
    const ran = draft.trim();
    try {
      setResult({ sql: ran, ...(await preview(turn.user.id, turn.threadId, ran)) });
    } catch (e) {
      setResult({ sql: ran, error: e.message });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="review">
      <div className="review-head">
        <div className="review-icon">
          <UserCheck size={18} />
        </div>
        <div>
          <strong>Your review is needed</strong>
          <p>
            The agent wrote this query and it passed the guardrails. <b>Run</b> it to look at the data, edit it if
            needed, then approve it.
          </p>
        </div>
      </div>

      <div className="review-badges">
        <span className="badge ok">
          <ShieldCheck size={13} /> Guardrails passed
        </span>
        <span className="badge">SELECT only</span>
        <span className="badge">Read-only connection</span>
        {edited && <span className="badge warn">Edited: will be checked again</span>}
      </div>

      {/* ---------- 1. the SQL */}
      {editing ? (
        <textarea
          className="sql-editor"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              run();
            }
          }}
          spellCheck={false}
          rows={Math.min(16, Math.max(5, draft.split("\n").length + 1))}
          autoFocus
        />
      ) : (
        <SqlBlock sql={draft} />
      )}
      {editing && <p className="editor-hint">Ctrl+Enter to run</p>}

      {/* ---------- 2. run: fetch the data before approving */}
      <div className="run-section">
        <div className="run-bar">
          <button className="btn run" onClick={run} disabled={running || busy || !draft.trim()}>
            {running ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
            {running ? "Running…" : result ? "Run again" : "Run query"}
          </button>
          <span className="run-status">
            {!result && !running && (
              <>
                <Database size={13} /> Fetch the data from the database (read-only, up to 100 rows) before you approve
              </>
            )}
            {result && !result.error && (
              <span className="run-ok">
                <Check size={13} /> {result.rows.length} row{result.rows.length === 1 ? "" : "s"} in {result.ms} ms
              </span>
            )}
            {stale && (
              <span className="run-stale">
                <AlertTriangle size={13} /> SQL changed since this run
              </span>
            )}
          </span>
        </div>

        {result?.error && (
          <div className="run-error">
            <AlertTriangle size={15} />
            <span>{result.error}</span>
          </div>
        )}
        {result && !result.error && (
          <div className={`run-result ${stale ? "is-stale" : ""}`}>
            {result.rows.length ? (
              <ResultTable columns={result.columns} rows={result.rows} name={turn.question} />
            ) : (
              <p className="run-empty">The query ran fine but returned no rows.</p>
            )}
          </div>
        )}
      </div>

      {/* ---------- 3. decide */}
      {rejecting ? (
        <div className="reject-box">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why are you rejecting it? (optional, goes to the audit log)"
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && onDecide({ action: "reject", note })}
          />
          <button className="btn danger" disabled={busy} onClick={() => onDecide({ action: "reject", note })}>
            <X size={15} /> Confirm reject
          </button>
          <button className="btn ghost" onClick={() => setRejecting(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="review-actions">
          <button
            className="btn primary"
            disabled={busy || running || !draft.trim()}
            onClick={() => onDecide({ action: "approve", sql: draft })}
            title={result && !stale ? "" : "Tip: run the query first to check the data"}
          >
            <Check size={15} /> {edited ? "Approve edited query" : "Approve"}
          </button>
          {editing ? (
            <button className="btn ghost" onClick={() => setEditing(false)}>
              <Check size={15} /> Done editing
            </button>
          ) : (
            <button className="btn ghost" onClick={() => setEditing(true)}>
              <Pencil size={15} /> Edit SQL
            </button>
          )}
          {edited && (
            <button className="btn ghost" onClick={() => setDraft(sql)}>
              <RotateCcw size={15} /> Reset
            </button>
          )}
          <button className="btn ghost danger-text" onClick={() => setRejecting(true)}>
            <X size={15} /> Reject
          </button>
          {!result && <span className="approve-hint">Not run yet</span>}
        </div>
      )}
    </div>
  );
}
