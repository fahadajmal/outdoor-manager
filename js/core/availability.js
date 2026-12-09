/** Availability by day / week / month, built on the month-based bookings and holds. Pure reads of state. */
import { state } from "../state.js";
import { today } from "./calendar.js";
import { siteById, siteInfo } from "./sites.js";

export const TRACKED_MONTHS = 9;
export const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const parseDate = (s) => new Date(s + "T00:00:00");
export const addDays = (s, n) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const monthIndexOf = (s) => (+s.slice(0, 4) - state.startYear) * 12 + (+s.slice(5, 7) - state.startMonth);
export const monthStart = (m) => ymd(new Date(state.startYear, state.startMonth - 1 + m, 1));
export const monthLast = (m) => ymd(new Date(state.startYear, state.startMonth - 1 + m + 1, 0));
export const shortDate = (s) => parseDate(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

export function bookingAt(sid, m) {
  const e = state.entries.find((x) => x.t === "b" && x.s === sid && m >= x.m && m < x.m + x.n);
  if (e) return e;
  const s = siteById(sid);
  return (s.v || [])[m] > 0 ? { cl: s.cl, builtIn: true } : null;
}
export const holdAt = (sid, m) =>
  state.entries.find((x) => x.t === "h" && x.s === sid && m >= x.m && m < x.m + x.n && (x.exp || "") >= today);

/** { k: 'booked' | 'held' | 'free' | 'out', cl, m, e } for one site on one day. */
export function statusOn(sid, day) {
  const m = monthIndexOf(day);
  if (m < 0 || m >= TRACKED_MONTHS) return { k: "out", m };
  const b = bookingAt(sid, m);
  if (b) return { k: "booked", cl: b.cl, m, e: b };
  const h = holdAt(sid, m);
  if (h) return { k: "held", cl: h.cl, m, e: h };
  return { k: "free", m };
}

/** Today's status of a site: available | booked | held | maintenance. */
export function siteStatus(s) {
  if (s.st === "maintenance") return "maintenance";
  const r = statusOn(s.id, today);
  return r.k === "booked" ? "booked" : r.k === "held" ? "held" : "available";
}
export const STATUS_LABEL = { available: "Available", booked: "Booked", held: "On hold", maintenance: "Maintenance" };
export const STATUS_BADGE = { available: "ok", booked: "info", held: "warn", maintenance: "bad" };

/** Monday-based weeks starting with the current one. */
export function weekStarts(n = 6) {
  const d = parseDate(today);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: n }, (_, i) => addDays(ymd(d), i * 7));
}

/** Status of a site over a 7-day week (booked wins over held, held over free). */
export function weekStatus(sid, start) {
  let held = null,
    free = null,
    out = true;
  for (let i = 0; i < 7; i++) {
    const r = statusOn(sid, addDays(start, i));
    if (r.k === "booked") return r;
    if (r.k !== "out") out = false;
    if (r.k === "held" && !held) held = r;
    if (r.k === "free" && !free) free = r;
  }
  return held || free || { k: out ? "out" : "free", m: monthIndexOf(start) };
}

/** Photos of a site: the rate-card photo first, then the gallery. Only http(s) URLs. */
export function sitePhotos(id) {
  const i = siteInfo(id);
  return [...new Set([i.photo, ...(Array.isArray(i.photos) ? i.photos : [])].filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)))];
}

/** Bookings of a site, with live / scheduled / completed against the current month. */
export function siteBookings(sid) {
  const cur = state.currentMonthIndex;
  return state.entries
    .filter((e) => e.t === "b" && e.s === sid)
    .map((e) => ({ e, st: e.m + e.n - 1 < cur ? "Completed" : e.m > cur ? "Scheduled" : "Live" }))
    .sort((a, b) => a.e.m - b.e.m);
}
