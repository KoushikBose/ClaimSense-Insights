import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square, UserCheck } from "lucide-react";
import { ask, getMeta, resume } from "./api.js";
import Sidebar from "./components/Sidebar.jsx";
import Turn from "./components/Turn.jsx";
import EmptyState from "./components/EmptyState.jsx";
import Pipeline from "./components/Pipeline.jsx";

const HISTORY_KEY = "claimsense.history";
const REVIEW_KEY = "claimsense.review";

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

export default function App() {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState("");
  const [userId, setUserId] = useState("p.nair");
  const [history, setHistory] = useState(loadHistory);
  const [question, setQuestion] = useState("");
  const [review, setReview] = useState(() => localStorage.getItem(REVIEW_KEY) !== "off");
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const abortRef = useRef(null);
  const feedRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    getMeta().then(setMeta).catch((e) => setMetaError(e.message));
  }, []);

  useEffect(() => {
    // keep finished turns between visits (a paused run cannot outlive the page)
    const finished = history.filter((t) => t.status !== "running" && t.status !== "review");
    localStorage.setItem(HISTORY_KEY, JSON.stringify(finished));
  }, [history]);

  useEffect(() => {
    localStorage.setItem(REVIEW_KEY, review ? "on" : "off");
  }, [review]);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [history]);

  const user = meta?.users.find((u) => u.id === userId);
  const waiting = history.some((t) => t.status === "review");

  function updateTurn(id, fn) {
    setHistory((h) => h.map((t) => (t.id === id ? fn(t) : t)));
  }

  // Runs one streamed request and folds its events into the turn
  async function run(id, request) {
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await request(controller.signal, (event) => {
        if (event.type === "step") {
          updateTurn(id, (t) => ({
            ...t,
            steps: [...t.steps, { node: event.node, lines: event.lines }],
            sql: event.sql ?? t.sql,
            columns: event.columns ?? t.columns,
            rows: event.rows ?? t.rows,
            answer: event.answer ?? t.answer,
            stopped: event.stopped ?? t.stopped,
          }));
        } else if (event.type === "review") {
          updateTurn(id, (t) => ({
            ...t,
            status: "review",
            threadId: event.thread_id,
            sql: event.sql,
            pausedAt: Date.now(),
          }));
        } else if (event.type === "error") {
          updateTurn(id, (t) => ({ ...t, status: "error", answer: event.message }));
        } else if (event.type === "done") {
          updateTurn(id, (t) => ({
            ...t,
            status: t.stopped ? "stopped" : "answered",
            ms: Date.now() - t.startedAt - (t.reviewMs || 0),
          }));
        }
      });
    } catch (e) {
      updateTurn(id, (t) => ({
        ...t,
        status: "error",
        answer: e.name === "AbortError" ? "Cancelled." : e.message,
      }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function submit(text) {
    const q = (text ?? question).trim();
    if (!q || busy || waiting || !user) return;
    setQuestion("");
    setSidebarOpen(false);

    const id = crypto.randomUUID();
    setHistory((h) => [
      ...h,
      {
        id,
        user: { id: user.id, name: user.name, title: user.title, role: user.role },
        question: q,
        review,
        steps: [],
        sql: "",
        columns: [],
        rows: [],
        answer: "",
        stopped: "",
        status: "running",
        startedAt: Date.now(),
      },
    ]);
    await run(id, (signal, onEvent) => ask(user.id, q, review, onEvent, signal));
    inputRef.current?.focus();
  }

  // The person approved (maybe with edits) or rejected the SQL of a paused turn
  async function decide(turn, decision) {
    updateTurn(turn.id, (t) => ({
      ...t,
      status: "running",
      decision: decision.action,
      reviewMs: Date.now() - t.pausedAt, // time spent reviewing is not processing time
    }));
    await run(turn.id, (signal, onEvent) => resume(turn.user.id, turn.threadId, decision, onEvent, signal));
  }

  function onKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="app">
      <Sidebar
        meta={meta}
        userId={userId}
        onUser={setUserId}
        onExample={submit}
        onClear={() => setHistory([])}
        busy={busy || waiting}
        hasHistory={history.length > 0}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            ☰
          </button>
          <div className="topbar-title">
            <h1>Ask the claims database</h1>
            <p>Plain English in, reviewed read-only SQL out.</p>
          </div>
          {meta && <Pipeline steps={meta.steps} compact />}
        </header>

        <section className="feed" ref={feedRef}>
          {metaError && (
            <div className="banner error">
              Can't reach the API ({metaError}). Start it with <code>uvicorn server:app --port 8000</code>.
            </div>
          )}
          {history.length === 0 ? (
            <EmptyState examples={meta?.examples || []} onPick={submit} user={user} />
          ) : (
            history.map((turn) => (
              <Turn key={turn.id} turn={turn} steps={meta?.steps || []} onDecide={(d) => decide(turn, d)} busy={busy} />
            ))
          )}
        </section>

        <footer className="composer-wrap">
          <div className={`composer ${waiting ? "locked" : ""}`}>
            <textarea
              ref={inputRef}
              rows={1}
              value={question}
              placeholder={
                waiting
                  ? "Approve or reject the SQL above first…"
                  : user
                    ? `Ask as ${user.name} (${user.title})…`
                    : "Loading…"
              }
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={!user || waiting}
            />
            <label className={`review-toggle ${review ? "on" : ""}`} title="A person approves the SQL before it runs">
              <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} />
              <span className="switch" />
              <UserCheck size={14} />
              <span className="review-label">Review SQL</span>
            </label>
            {busy ? (
              <button className="send stop" onClick={() => abortRef.current?.abort()} aria-label="Stop">
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                className="send"
                onClick={() => submit()}
                disabled={!question.trim() || !user || waiting}
                aria-label="Send"
              >
                <ArrowUp size={18} />
              </button>
            )}
          </div>
          <p className="hint">
            Enter to send · Shift+Enter for a new line ·{" "}
            {review ? "You approve every query before it touches the database" : "Queries run automatically"}
          </p>
        </footer>
      </main>
    </div>
  );
}
