/**
 * Input checks for every record type, run before anything is saved. The
 * database runs the same rules again (supabase/migrations/20261209000000_round2.sql),
 * so a check skipped here cannot slip through. Returns "" when the record is
 * fine, otherwise a sentence for the warning bar.
 */
import { state } from "../state.js";
import { bookingSpan, isDate, spanDays } from "./bookings.js";

const blank = (v) => v === undefined || v === null || String(v).trim() === "";
const num = (v) => (blank(v) ? null : +v);
const bad = (v) => v !== null && !Number.isFinite(v);
const LABEL = { s: "Site", b: "Booking", h: "Hold", q: "Quote", y: "Payment", x: "Expense", r: "Receivable" };
export const TRACKED = 9;

export function validateRecord(o) {
  const L = LABEL[o && o.t];
  if (!L) return "";
  for (const k of ["a", "amt", "price", "rec", "rate", "min", "mc"]) {
    const v = num(o[k]);
    if (bad(v)) return L + ": " + k + " must be a number.";
    if (v !== null && v < 0) return L + ": amounts cannot be negative.";
    if (v !== null && v > 1e11) return L + ": that amount is too large.";
  }
  if ("n" in o && o.t !== "s") {
    const n = num(o.n);
    if (n === null || !Number.isInteger(n) || n < 1) return L + ": months must be a whole number, at least 1.";
  }
  if ("m" in o && o.t !== "s") {
    const m = num(o.m);
    if (m === null || !Number.isInteger(m) || m < 0) return L + ": the month is before the first tracked month.";
    if (["b", "h", "q"].includes(o.t) && m + (+o.n || 1) > TRACKED)
      return L + ": it runs past " + state.monthLabels[TRACKED - 1] + ", the last month tracked.";
    if (o.t === "x" && m >= TRACKED) return L + ": the month is after the last tracked month.";
  }
  if (!blank(o.sd) || !blank(o.ed)) {
    if (blank(o.sd) || blank(o.ed)) return L + ": give both a start and an end date, or neither.";
    if (!isDate(o.sd) || !isDate(o.ed)) return L + ": dates must be valid dates.";
    if (o.ed < o.sd) return L + ": the end date is before the start date.";
  }
  if (!blank(o.foc)) {
    const f = num(o.foc);
    if (!Number.isInteger(f) || f < 0) return L + ": FOC days must be a whole number, 0 or more.";
    const d = spanDays(bookingSpan(o));
    if (d && f > d) return L + ": FOC days (" + f + ") are more than the " + d + " days booked.";
  }
  switch (o.t) {
    case "b":
    case "h":
      if (blank(o.s)) return L + ": choose a site.";
      if (blank(o.cl)) return L + ": enter a client.";
      if (o.t === "b" && blank(o.a)) return "Booking: enter the monthly amount.";
      if (o.t === "h" && !blank(o.exp) && !isDate(o.exp)) return "Hold: the hold-until date is not a valid date.";
      break;
    case "q":
      if (blank(o.cl)) return "Quote: enter a client.";
      if (!Array.isArray(o.ss) || !o.ss.length) return "Quote: select at least one site.";
      if (!blank(o.d) && !(+o.d >= 0 && +o.d <= 100)) return "Quote: the discount must be between 0 and 100%.";
      break;
    case "s":
      if (blank(o.n)) return "Site: enter a name.";
      if (!blank(o.sh) && !(+o.sh >= 0.01 && +o.sh <= 1)) return "Site: the company share must be between 1% and 100%.";
      break;
    case "x":
    case "y":
      if (blank(o.a)) return L + ": enter the amount.";
      if (o.t === "y" && !isDate(o.due)) return "Payment: enter a valid due date.";
      break;
    case "r":
      if (blank(o.party)) return "Receivable: enter the party.";
      if (blank(o.amt)) return "Receivable: enter the amount.";
      if (num(o.rec) !== null && +o.rec > +o.amt) return "Receivable: received is more than the amount.";
      if (!blank(o.inv)) {
        const v = String(o.inv).trim().toLowerCase();
        const dup = state.entries.find((x) => x.t === "r" && x.id !== o.id && String(x.inv || "").trim().toLowerCase() === v);
        if (dup) return "Invoice number " + String(o.inv).trim() + " is already used. Each invoice number must be unique.";
        if (Object.values(state.invoiceNos || {}).some((x) => String(x).toLowerCase() === v))
          return "Invoice number " + String(o.inv).trim() + " is already used by an issued invoice.";
      }
      break;
  }
  return "";
}

/** Settings checks (tax, margin, first month, financial-year month). */
export function validateSettings(p) {
  if ("tax" in p && !(+p.tax >= 0 && +p.tax <= 100)) return "Settings: tax must be between 0 and 100%.";
  if ("tm" in p && !(+p.tm >= 0 && +p.tm < 100)) return "Settings: the target margin must be from 0 to 99%.";
  if ("start" in p && p.start && !/^\d{4}-(0[1-9]|1[0-2])$/.test(p.start)) return "Settings: the first tracked month must look like 2026-10.";
  if ("fy" in p && !(Number.isInteger(+p.fy) && +p.fy >= 1 && +p.fy <= 12)) return "Settings: pick the month the financial year starts.";
  return "";
}
