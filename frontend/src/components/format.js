export const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

const MONEY = /amount|paid|premium|sum_insured|total|claimed|value|inr|rupee/i;

export function formatCell(value, column = "") {
  if (value === null || value === undefined) return "—";
  if (isNumber(value)) {
    if (MONEY.test(column) && Math.abs(value) >= 100) {
      return "₹" + value.toLocaleString("en-IN", { maximumFractionDigits: 0 });
    }
    return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }
  return String(value);
}

export function prettyColumn(name) {
  return name.replace(/_/g, " ");
}
