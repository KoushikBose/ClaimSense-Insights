export async function getMeta() {
  const res = await fetch("/api/meta");
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  return res.json();
}

// Starts a run. review: pause for a person to approve the SQL before it runs
export function ask(user, question, review, onEvent, signal) {
  return post("/api/ask", { user, question, review }, onEvent, signal);
}

// While a run waits for review: run its SQL read-only and get { columns, rows, ms } or { error }
export async function preview(user, threadId, sql) {
  const res = await fetch("/api/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user, thread_id: threadId, sql }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Server error ${res.status}`);
  return data;
}

// The person's decision on a paused run: { action: "approve" | "reject", sql, note }
export function resume(user, threadId, decision, onEvent, signal) {
  return post("/api/resume", { user, thread_id: threadId, ...decision }, onEvent, signal);
}

// Streams the workflow: calls onEvent once per JSON line, as each step finishes
async function post(url, body, onEvent, signal) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || `Server error ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line));
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer));
}
