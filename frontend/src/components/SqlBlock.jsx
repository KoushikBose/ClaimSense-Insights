import { useState } from "react";
import { Check, Copy } from "lucide-react";

const KEYWORDS =
  "SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|LIMIT|AS|AND|OR|NOT|IN|IS|NULL|CASE|WHEN|THEN|ELSE|END|HAVING|DISTINCT|DESC|ASC|BETWEEN|LIKE|UNION|ALL|WITH|DELETE|UPDATE|INSERT|DROP";
const TOKEN = new RegExp(
  `('(?:[^']|'')*')|(\\b(?:${KEYWORDS})\\b)|(\\b(?:SUM|COUNT|AVG|MIN|MAX|ROUND|CAST|COALESCE|date|strftime|julianday)\\b)|(\\b\\d+(?:\\.\\d+)?\\b)`,
  "gi"
);

// Tiny SQL highlighter: strings, keywords, functions, numbers
function highlight(sql) {
  const parts = [];
  let last = 0;
  for (const m of sql.matchAll(TOKEN)) {
    if (m.index > last) parts.push(sql.slice(last, m.index));
    const cls = m[1] ? "tk-str" : m[2] ? "tk-kw" : m[3] ? "tk-fn" : "tk-num";
    parts.push(
      <span key={m.index} className={cls}>
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  parts.push(sql.slice(last));
  return parts;
}

export default function SqlBlock({ sql, compact }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className={`code ${compact ? "compact" : ""}`}>
      <button className="copy" onClick={copy} aria-label="Copy SQL">
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
      <pre>{highlight(sql)}</pre>
    </div>
  );
}
