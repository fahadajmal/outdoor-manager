/** The 12-month window the app tracks (first month set in Invoices -> settings). */
import { state } from "../state.js";

export function applyStart(v) {
  const m = /^(\d{4})-(\d{2})$/.exec(v || "");
  state.startYear = m ? +m[1] : 2026;
  state.startMonth = m && +m[2] >= 1 && +m[2] <= 12 ? +m[2] : 10;
  state.monthLabels = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(state.startYear, state.startMonth - 1 + i, 1);
    return d.toLocaleString("en-GB", { month: "short" }) + "-" + String(d.getFullYear()).slice(2);
  });
}

export const monthEnd = (b) => new Date(state.startYear, state.startMonth - 1 + b + 1, 0);

export const today = new Date().toLocaleDateString("en-CA");
