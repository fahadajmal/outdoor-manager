/** Financial (reporting) year: the month it starts in is a setting (default July, Pakistan's tax year). */
import { state } from "../state.js";

export const FY_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const fyStart = () => {
  const v = +state.settings.fy;
  return Number.isInteger(v) && v >= 1 && v <= 12 ? v : 7;
};

/** Year label for a calendar month: FY 2026-27 (or FY 2027 when the year starts in January). */
export function fyOf(year, month) {
  const s = fyStart(),
    y0 = month >= s ? year : year - 1;
  return { y0, label: s === 1 ? "FY " + y0 : "FY " + y0 + "-" + String(y0 + 1).slice(2) };
}

/** Tracked months grouped by financial year, with revenue / cost / net from calc(). */
export function fiscalYears(k, n = 9) {
  const out = [];
  for (let m = 0; m < n; m++) {
    const d = new Date(state.startYear, state.startMonth - 1 + m, 1),
      f = fyOf(d.getFullYear(), d.getMonth() + 1);
    let g = out.find((x) => x.label === f.label);
    if (!g) out.push((g = { label: f.label, months: [], rev: 0, cost: 0 }));
    g.months.push(m);
    g.rev += k.mrev[m] || 0;
    g.cost += k.mcost[m] || 0;
  }
  out.forEach((g) => (g.net = g.rev - g.cost));
  return out;
}
