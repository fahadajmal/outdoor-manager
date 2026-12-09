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

const R3_KINDS = ["Flex change", "Repair", "Install", "Inspection"];
export const WO_STATUS = ["Open", "In progress", "Done", "Cancelled"];
export const RENT_FREQ = { Monthly: 1, Quarterly: 3, "Half-yearly": 6, Yearly: 12 };
/** Round 3 records (same rules as private.om_check_r3 in the round 3 migration). */
function validateRound3(o) {
  const neg = (k) => !blank(o[k]) && !(+o[k] >= 0);
  switch (o.t) {
    case "k":
      if (blank(o.s)) return "Permit: choose a site.";
      if (!isDate(o.ed)) return "Permit: enter the expiry date.";
      if (isDate(o.sd) && o.ed < o.sd) return "Permit: the expiry date is before the start date.";
      if (neg("fee")) return "Permit: the fee cannot be negative.";
      break;
    case "v":
      if (blank(o.s)) return "Contract: choose a site.";
      if (!isDate(o.sd)) return "Contract: enter the start date.";
      if (isDate(o.ed) && o.ed < o.sd) return "Contract: the end date is before the start date.";
      if (blank(o.rent) || neg("rent")) return "Contract: enter the rent amount.";
      if (!blank(o.fq) && !RENT_FREQ[o.fq]) return "Contract: rent frequency must be Monthly, Quarterly, Half-yearly or Yearly.";
      if (!blank(o.esc) && !(+o.esc >= 0 && +o.esc <= 100)) return "Contract: escalation must be between 0 and 100%.";
      if (!blank(o.escm) && !(Number.isInteger(+o.escm) && +o.escm >= 1)) return "Contract: escalation interval must be at least 1 month.";
      break;
    case "z":
      if (blank(o.c)) return "Rent payment: choose the contract.";
      if (!isDate(o.d)) return "Rent payment: enter the payment date.";
      if (!(+o.a > 0)) return "Rent payment: the amount must be more than 0.";
      break;
    case "w":
      if (blank(o.s)) return "Work order: choose a site.";
      if (!R3_KINDS.includes(o.kind)) return "Work order: choose the type.";
      if (!isDate(o.due)) return "Work order: enter the due date.";
      if (!WO_STATUS.includes(o.st)) return "Work order: unknown status.";
      break;
  }
  return "";
}

export function validateRecord(o) {
  if (o && "kvzw".includes(o.t) && o.t) return validateRound3(o);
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
  if ("rem" in p && p.rem && Object.values(p.rem).some((v) => !(Number.isInteger(+v) && +v >= 0 && +v <= 365))) return "Settings: reminder days must be whole numbers from 0 to 365.";
  if ("logo" in p && p.logo && !/^https?:\/\//i.test(p.logo)) return "Settings: the logo must be an uploaded image.";
  if ("fy" in p && !(Number.isInteger(+p.fy) && +p.fy >= 1 && +p.fy <= 12)) return "Settings: pick the month the financial year starts.";
  return "";
}
