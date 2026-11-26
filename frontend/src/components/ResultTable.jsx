import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download } from "lucide-react";
import { formatCell, isNumber, prettyColumn } from "./format.js";

export default function ResultTable({ columns, rows, name }) {
  const [sort, setSort] = useState({ col: -1, dir: 1 });

  const sorted = useMemo(() => {
    if (sort.col < 0) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.col];
      const y = b[sort.col];
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x > y ? 1 : -1) * sort.dir;
    });
  }, [rows, sort]);

  const numeric = columns.map((_, i) => rows.every((r) => r[i] === null || isNumber(r[i])));

  function toggle(i) {
    setSort((s) => (s.col === i ? { col: i, dir: -s.dir } : { col: i, dir: 1 }));
  }

  function download() {
    const esc = (v) => (v === null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = [columns, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = (name || "results").replace(/[^\w]+/g, "_").slice(0, 60) + ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="table-wrap">
      <div className="panel-tools">
        <span>
          {rows.length} row{rows.length === 1 ? "" : "s"}
          {rows.length === 100 ? " (limit reached)" : ""}
        </span>
        <button className="ghost-btn small" onClick={download}>
          <Download size={13} /> CSV
        </button>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c} className={numeric[i] ? "num" : ""} onClick={() => toggle(i)}>
                  {prettyColumn(c)}
                  {sort.col === i && (sort.dir > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, r) => (
              <tr key={r}>
                {row.map((v, i) => (
                  <td key={i} className={numeric[i] ? "num" : ""}>
                    {formatCell(v, columns[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
