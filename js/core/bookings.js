/**
 * Booking dates, FOC days and overlaps. Pure reads of state.
 *
 * A booking (or quote) is month-based: m = first month index, n = months.
 * Optionally it also carries exact dates (sd .. ed, inclusive) and FOC days
 * (foc: free-of-charge days inside the booked period). The rules, the same as
 * the database trigger in supabase/migrations/20261209000000_round2.sql:
 *   - effective period = sd .. ed when both are set, otherwise the whole months;
 *   - two bookings of one site may not share a single day;
 *   - FOC days are occupied but not billed: the billed monthly amount is
 *     a x (1 - foc / days in the period).
 */
import { state } from "../state.js";

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const firstDay = (m) => ymd(new Date(state.startYear, state.startMonth - 1 + m, 1));
const lastDay = (m) => ymd(new Date(state.startYear, state.startMonth - 1 + m + 1, 0));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s) => typeof s === "string" && DATE_RE.test(s) && !isNaN(new Date(s + "T00:00:00"));

/** Month index of a 'YYYY-MM-DD' date in the tracked window (may be < 0 or > 8). */
export const monthOfDate = (s) => (+s.slice(0, 4) - state.startYear) * 12 + (+s.slice(5, 7) - state.startMonth);

/** { from, to } inclusive 'YYYY-MM-DD' strings, or null when the record has no period. */
export function bookingSpan(e) {
  if (!e) return null;
  if (isDate(e.sd) && isDate(e.ed)) return { from: e.sd, to: e.ed };
  if (!Number.isInteger(+e.m) || !(+e.n >= 1)) return null;
  return { from: firstDay(+e.m), to: lastDay(+e.m + +e.n - 1) };
}
export const spanDays = (sp) =>
  sp ? Math.round((new Date(sp.to + "T00:00:00") - new Date(sp.from + "T00:00:00")) / 864e5) + 1 : 0;
export const spansOverlap = (a, b) => !!(a && b && a.from <= b.to && b.from <= a.to);

/** Share of the period given free of charge (0..1). */
export function focShare(e) {
  const f = +((e && e.foc) || 0),
    d = spanDays(bookingSpan(e));
  return f > 0 && d > 0 ? Math.min(1, f / d) : 0;
}
/** Billed amount per month after FOC days. */
export const billedMonthly = (e) => (+e.a || 0) * (1 - focShare(e));

/** m / n covering the dates sd..ed. */
export function monthsFromDates(sd, ed) {
  const m = monthOfDate(sd),
    last = monthOfDate(ed);
  return { m, n: last - m + 1 };
}

/** The booking (or built-in booked month) that overlaps { from, to } on site sid, if any. */
export function findClash(sid, span, exceptId) {
  if (!span) return null;
  const e = state.entries.find((x) => x.t === "b" && x.s === sid && x.id !== exceptId && spansOverlap(bookingSpan(x), span));
  if (e) return e;
  const s = state.sites.find((x) => x.id === sid),
    v = (s && s.v) || [];
  for (let m = 0; m < v.length; m++)
    if (v[m] > 0 && spansOverlap({ from: firstDay(m), to: lastDay(m) }, span)) return { cl: s.cl, m, n: 1, builtIn: true };
  return null;
}

const nice = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
/** Friendly sentence about a clash, matching the database message. */
export function clashMessage(siteNameText, c) {
  const sp = bookingSpan(c);
  return (
    siteNameText +
    " is already booked by " +
    (c.cl || "another client") +
    (sp ? " from " + nice(sp.from) + " to " + nice(sp.to) : "") +
    ". Pick other dates or another site."
  );
}
