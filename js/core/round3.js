/**
 * Round 3 pure logic: rent schedules for vendor lease contracts, permit status
 * and the in-app reminders (computed from the data on every render; nothing is
 * stored on the server). Snooze / dismiss is per user, in this browser.
 */
import { state } from "../state.js";
import { today } from "./calendar.js";
import { addDays, parseDate, ymd } from "./availability.js";
import { bookingSpan } from "./bookings.js";
import { buildInvoices, receivableRows } from "./calculations.js";
import { siteName } from "./sites.js";
import { RENT_FREQ } from "./validate.js";
import { readLocal, writeLocal } from "../utils/dom.js";
import { formatNumber } from "../utils/format.js";

export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
export const daysFromToday = (d) => daysBetween(today, d);
/** 'YYYY-MM-DD' + n months, day clamped to the month's last day (31 Jan + 1 = 28/29 Feb). */
export function addMonths(s, n) {
  const y = +s.slice(0, 4),
    m = +s.slice(5, 7) - 1 + n,
    d = +s.slice(8, 10);
  const last = new Date(y, m + 1, 0).getDate();
  return ymd(new Date(y, m, Math.min(d, last)));
}
export const fmtDay = (s) => (s ? parseDate(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-");

// ------------------------------------------------------------------ permits
export const PERMIT_KINDS = ["Permit", "Ad tax", "Other"];
/** Latest record per site + kind: older renewals do not raise reminders. */
export function currentPermits() {
  const best = {};
  state.entries
    .filter((x) => x.t === "k" && x.ed)
    .forEach((x) => {
      const key = x.s + "|" + (x.kind || "Permit");
      if (!best[key] || x.ed > best[key].ed) best[key] = x;
    });
  return Object.values(best);
}
export function permitStatus(p, lead = remLead().perm) {
  if (!p || !p.ed) return { st: "none", label: "No expiry", d: null };
  const d = daysFromToday(p.ed);
  if (d < 0) return { st: "expired", label: "Expired " + -d + " day" + (d === -1 ? "" : "s") + " ago", d };
  if (d <= lead) return { st: "soon", label: d === 0 ? "Expires today" : "Expires in " + d + " day" + (d === 1 ? "" : "s"), d };
  return { st: "ok", label: "Valid to " + fmtDay(p.ed), d };
}

// ------------------------------------------------------------------ vendor contracts
export const periodMonths = (c) => RENT_FREQ[c.fq || "Monthly"] || 1;
/**
 * Rent periods of a contract up to `until` (inclusive): due date and amount
 * (rent x (1 + escalation%) ^ completed escalation steps), with payments
 * applied oldest first. paidAmt / bal per period, plus totals to today.
 */
export function rentSchedule(c, until = addDays(today, 92)) {
  const per = periodMonths(c),
    escm = Math.max(1, +c.escm || 12),
    esc = +c.esc || 0,
    rows = [];
  if (!c.sd) return { rows, due: 0, paid: 0, bal: 0, next: null, payments: [] };
  for (let i = 0; rows.length < 1200; i++) {
    const due = addMonths(c.sd, i * per);
    if ((c.ed && due > c.ed) || due > until) break;
    rows.push({ due, amt: Math.round((+c.rent || 0) * Math.pow(1 + esc / 100, Math.floor((i * per) / escm))), paidAmt: 0 });
  }
  const payments = state.entries.filter((x) => x.t === "z" && x.c === c.id).sort((a, b) => String(a.d).localeCompare(String(b.d)));
  let pool = payments.reduce((a, p) => a + (+p.a || 0), 0);
  const paid = pool;
  rows.forEach((r) => {
    r.paidAmt = Math.min(r.amt, pool);
    pool -= r.paidAmt;
    r.bal = r.amt - r.paidAmt;
    r.st = r.bal <= 0 ? "Paid" : r.paidAmt > 0 ? "Part paid" : r.due < today ? "Overdue" : "Due";
  });
  const toDate = rows.filter((r) => r.due <= today);
  const due = toDate.reduce((a, r) => a + r.amt, 0);
  return { rows, due, paid, bal: due - paid, next: rows.find((r) => r.bal > 0) || null, payments, credit: Math.max(0, pool) };
}
export const currentRent = (c) => {
  const s = rentSchedule(c, today);
  return s.rows.length ? s.rows[s.rows.length - 1].amt : +c.rent || 0;
};

// ------------------------------------------------------------------ reminders
export const REM_KINDS = [
  ["camp", "Campaigns ending (renewal)", 30],
  ["vac", "Sites going vacant", 30],
  ["ar", "Overdue invoices / receivables", 0],
  ["rent", "Vendor rent and site payments due", 7],
  ["perm", "Permits and ad tax expiring", 30],
  ["wo", "Work orders due", 3],
];
export const REM_LABEL = Object.fromEntries(REM_KINDS.map(([k, l]) => [k, l]));
export const remLead = () => ({
  ...Object.fromEntries(REM_KINDS.map(([k, , d]) => [k, d])),
  ...Object.fromEntries(Object.entries(state.settings.rem || {}).filter(([, v]) => Number.isFinite(+v) && +v >= 0).map(([k, v]) => [k, +v])),
});
const ROLE_KINDS = {
  Owner: ["camp", "vac", "ar", "rent", "perm", "wo"],
  Sales: ["camp", "vac", "perm", "wo"],
  Field: ["wo"],
  Accounts: ["ar", "rent", "perm"],
};
export const kindsFor = (role) => ROLE_KINDS[role] || [];

const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
const when = (d) => (d < 0 ? "overdue by " + plural(-d, "day") : d === 0 ? "due today" : "due in " + plural(d, "day"));
const ends = (d) => (d === 0 ? "ends today" : "ends in " + plural(d, "day"));

/** Every reminder for the role (round-3 kinds only when the tables exist). */
export function computeReminders(k, role) {
  const lead = remLead(),
    kinds = kindsFor(role),
    out = [];
  const add = (r) => out.push({ ...r, sev: r.d < 0 ? "over" : r.d <= 1 ? "now" : "soon" });
  const B = state.entries.filter((x) => x.t === "b").map((b) => ({ b, sp: bookingSpan(b) })).filter((x) => x.sp);
  if (kinds.includes("camp"))
    B.forEach(({ b, sp }) => {
      const d = daysFromToday(sp.to);
      if (d < 0 || d > lead.camp) return;
      const renewed = B.some((o) => o.b.id !== b.id && o.b.s === b.s && o.b.cl === b.cl && o.sp.from > sp.to);
      if (renewed) return;
      add({ id: "camp:" + b.id + ":" + sp.to, kind: "camp", d, date: sp.to, title: (b.cl || "Campaign") + " " + ends(d), detail: siteName(b.s) + " · renewal opportunity, ends " + fmtDay(sp.to), tab: "book", site: b.s });
    });
  if (kinds.includes("vac"))
    state.sites.forEach((s) => {
      const sps = B.filter((x) => x.b.s === s.id).map((x) => x.sp);
      const ends = sps
        .map((sp) => sp.to)
        .filter((end) => end >= today && daysFromToday(end) <= lead.vac)
        .filter((end) => !sps.some((o) => o.from <= addDays(end, 1) && o.to > end))
        .sort();
      if (!ends.length) return;
      const d = daysFromToday(ends[0]);
      add({ id: "vac:" + s.id + ":" + ends[0], kind: "vac", d, date: ends[0], title: s.n + " goes vacant " + (d === 0 ? "after today" : "after " + fmtDay(ends[0])), detail: "No booking follows · free from " + fmtDay(addDays(ends[0], 1)), tab: "plan", site: s.id });
    });
  if (kinds.includes("ar")) {
    buildInvoices(k)
      .filter((x) => x.st === "Overdue")
      .forEach((x) => {
        const dueS = ymd(x.due),
          d = daysFromToday(dueS);
        if (-d < lead.ar) return;
        add({ id: "inv:" + x.key + ":" + dueS, kind: "ar", d, date: dueS, title: "Invoice " + x.no + " " + when(d), detail: x.cl + " · " + x.s.n + " · PKR " + formatNumber(x.tot), tab: "inv" });
      });
    receivableRows()
      .filter((x) => x.od)
      .forEach((x) => {
        const dueS = addDays(x.e.end, state.settings.arT || 60),
          d = daysFromToday(dueS);
        if (-d < lead.ar) return;
        add({ id: "ar:" + x.e.id + ":" + dueS, kind: "ar", d, date: dueS, title: (x.e.party || "Receivable") + " owes PKR " + formatNumber(x.out), detail: (x.e.inv ? "Invoice " + x.e.inv + " · " : "") + x.age + " days since display end", tab: "ar" });
      });
  }
  if (kinds.includes("rent")) {
    if (state.caps.round3)
      state.entries
        .filter((x) => x.t === "v")
        .forEach((c) => {
          const sch = rentSchedule(c, addDays(today, lead.rent)),
            open = sch.rows.filter((r) => r.bal > 0);
          if (!open.length) return;
          // one reminder per contract: everything unpaid so far, dated by the oldest open period
          const first = open[0],
            d = daysFromToday(first.due),
            bal = open.reduce((a, r) => a + r.bal, 0);
          add({ id: "rent:" + c.id + ":" + first.due + ":" + open.length, kind: "rent", d, date: first.due, title: "Rent PKR " + formatNumber(bal) + " " + when(d) + (open.length > 1 ? " (" + open.length + " periods)" : ""), detail: siteName(c.s) + " · " + (c.ven || "vendor") + " · " + (c.fq || "Monthly"), tab: "perm", site: c.s });
        });
    state.entries
      .filter((x) => x.t === "y" && !x.paid && x.due)
      .forEach((y) => {
        const d = daysFromToday(y.due);
        if (d > lead.rent) return;
        add({ id: "pay:" + y.id + ":" + y.due, kind: "rent", d, date: y.due, title: (y.cat || "Payment") + " PKR " + formatNumber(y.a) + " " + when(d), detail: siteName(y.s) + " · site payment schedule", tab: "exp", site: y.s });
      });
  }
  if (kinds.includes("perm")) {
    const withRecords = new Set();
    if (state.caps.round3)
      currentPermits().forEach((p) => {
        withRecords.add(p.s);
        const d = daysFromToday(p.ed);
        if (d > lead.perm) return;
        add({ id: "perm:" + p.id + ":" + p.ed, kind: "perm", d, date: p.ed, title: (p.kind || "Permit") + " " + (d < 0 ? "expired " + plural(-d, "day") + " ago" : d === 0 ? "expires today" : "expires in " + plural(d, "day")), detail: siteName(p.s) + (p.auth ? " · " + p.auth : "") + (p.no ? " · No. " + p.no : ""), tab: "perm", site: p.s });
      });
    state.sites.forEach((s) => {
      if (withRecords.has(s.id)) return;
      const e = (state.settings.permits[s.id] || {}).exp || s.perm;
      if (!e) return;
      const d = daysFromToday(e);
      if (d > lead.perm) return;
      add({ id: "permx:" + s.id + ":" + e, kind: "perm", d, date: e, title: "Permit " + (d < 0 ? "expired " + plural(-d, "day") + " ago" : d === 0 ? "expires today" : "expires in " + plural(d, "day")), detail: s.n + " · expiry on the site record", tab: state.caps.round3 ? "perm" : "sites", site: s.id });
    });
  }
  if (kinds.includes("wo") && state.caps.round3)
    state.entries
      .filter((x) => x.t === "w" && x.due && !["Done", "Cancelled"].includes(x.st))
      .forEach((w) => {
        const d = daysFromToday(w.due);
        if (d > lead.wo) return;
        add({ id: "wo:" + w.id + ":" + w.due, kind: "wo", d, date: w.due, title: (w.kind || "Work order") + ": " + (w.ti || siteName(w.s)) + " " + when(d), detail: siteName(w.s) + (w.ton ? " · " + w.ton : "") + " · " + (w.st || "Open"), tab: "wo", site: w.s });
      });
  return out.sort((a, b) => a.d - b.d || a.kind.localeCompare(b.kind));
}

// ------------------------------------------------------------------ snooze / dismiss (per user, this browser)
const remKey = () => "om-rem-" + ((state.currentUser && state.currentUser.id) || "local");
export function remState() {
  try {
    const v = JSON.parse(readLocal(remKey(), "{}") || "{}");
    return v && typeof v === "object" ? v : {};
  } catch (e) {
    return {};
  }
}
export function setRemState(id, v) {
  const s = remState();
  if (v === null) delete s[id];
  else s[id] = v;
  // forget entries for reminders that are long gone
  for (const [k, x] of Object.entries(s)) if (x !== "x" && x < addDays(today, -60)) delete s[k];
  writeLocal(remKey(), JSON.stringify(s));
  state.remTick++;
}
export const isHidden = (id, s = remState()) => !!s[id] && (s[id] === "x" || s[id] > today);
export function visibleReminders(k, role) {
  const s = remState(),
    all = computeReminders(k, role);
  return { all, shown: all.filter((r) => !isHidden(r.id, s)), hidden: all.filter((r) => isHidden(r.id, s)) };
}
