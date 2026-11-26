import { formatCell, isNumber, prettyColumn } from "./format.js";

// A bar chart makes sense for 2–25 rows with one text column and one number column
function pick(columns, rows) {
  if (rows.length < 2 || rows.length > 25) return null;
  const label = columns.findIndex((_, i) => rows.every((r) => !isNumber(r[i]) && r[i] !== null));
  let value = -1;
  for (let i = columns.length - 1; i >= 0; i--) {
    if (rows.every((r) => isNumber(r[i]))) {
      value = i;
      break;
    }
  }
  return label >= 0 && value >= 0 ? { label, value } : null;
}

export const chartable = (columns, rows) => pick(columns, rows) !== null;

export default function BarChart({ columns, rows }) {
  const p = pick(columns, rows);
  if (!p) return null;
  const max = Math.max(...rows.map((r) => Math.abs(r[p.value]))) || 1;

  return (
    <figure className="chart">
      <figcaption>
        {prettyColumn(columns[p.value])} by {prettyColumn(columns[p.label])}
      </figcaption>
      <div className="bars">
        {rows.map((r, i) => (
          <div className="bar-row" key={i} style={{ "--d": `${i * 40}ms` }}>
            <span className="bar-label" title={String(r[p.label])}>
              {r[p.label]}
            </span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: `${(Math.abs(r[p.value]) / max) * 100}%` }} />
            </span>
            <span className="bar-value">{formatCell(r[p.value], columns[p.value])}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
