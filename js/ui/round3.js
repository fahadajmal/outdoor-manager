/**
 * Round 3 screens: reminders centre (bell + dashboard panel), Permits & leases
 * tab, Work orders tab, the site-page section, and the PDF buttons' handler.
 */
import { state } from "../state.js";
import { today } from "../core/calendar.js";
import { addDays } from "../core/availability.js";
import { calc } from "../core/calculations.js";
import { canManageWork, effectiveRole, roleCan, roleCanSettings } from "../core/roles.js";
import { siteById, siteName } from "../core/sites.js";
import {
  PERMIT_KINDS,
  REM_KINDS,
  REM_LABEL,
  currentPermits,
  currentRent,
  daysFromToday,
  fmtDay,
  permitStatus,
  remLead,
  rentSchedule,
  setRemState,
  visibleReminders,
} from "../core/round3.js";
import { RENT_FREQ, WO_STATUS } from "../core/validate.js";
import { addEntry, deleteEntry, logActivity, showWarning, updateEntry, updateSettings } from "../data/actions.js";
import { escapeHtml as e, formatNumber } from "../utils/format.js";
import { $ } from "../utils/dom.js";
import { ef, siteOptions } from "./widgets.js";
import { icon } from "./icons.js";
import { confirmDelete } from "./dialog.js";
import { OMB } from "../backend/index.js";

const WO_KINDS = ["Flex change", "Repair", "Install", "Inspection"];
const AUTHORITIES = ["KMC", "DMC", "Cantonment Board", "DHA", "SBCA", "KDA", "Excise & Taxation", "PHA", "CDA", "LDA"];
const REM_ICON = { camp: "book", vac: "plan", ar: "ar", rent: "exp", perm: "perm", wo: "wo" };
const docLink = (u) => (u && /^https?:\/\//i.test(u) ? `<a href="${e(u)}" target="_blank" rel="noopener">${icon("perm", "ic xs")} Document</a>` : "");
const badge = (cls, t) => `<span class="badge ${cls}">${e(t)}</span>`;
const PST = { expired: "bad", soon: "warn", ok: "ok", none: "mut" };
const WST = { Open: "info", "In progress": "warn", Done: "ok", Cancelled: "mut" };
export const round3On = () => state.caps.round3 !== false;

// ------------------------------------------------------------------ reminders
export function reminders(k) {
  if (!k) return { all: [], shown: [], hidden: [] };
  return visibleReminders(k, effectiveRole());
}
export function bellButton(k) {
  const n = reminders(k).shown.length,
    over = reminders(k).shown.filter((r) => r.sev === "over").length;
  return `<button type="button" class="bell${state.remOpen ? " on" : ""}${over ? " has-over" : ""}" data-r3bell="1" aria-expanded="${state.remOpen}" aria-label="Reminders, ${n} open" title="Reminders">${icon("bell", "ic sm")}${n ? `<b class="cnt" id="om-remcount">${n > 99 ? "99+" : n}</b>` : ""}</button>`;
}
function remItem(r, hidden) {
  const sev = r.sev === "over" ? "bad" : r.sev === "now" ? "warn" : "info";
  return `<li class="rem rem-${r.sev}"><span class="rem-ic">${icon(REM_ICON[r.kind] || "alert", "ic sm")}</span><div class="rem-t"><b>${e(r.title)}</b><small>${e(r.detail)}</small></div><span class="badge ${sev}">${r.d < 0 ? "Overdue" : r.d === 0 ? "Today" : fmtDay(r.date)}</span><span class="rem-a"><button type="button" class="lk" data-r3open="${e(r.tab)}|${e(r.site || "")}">Open</button>${
    hidden
      ? `<button type="button" class="lk" data-r3rest="${e(r.id)}">Restore</button>`
      : `<button type="button" class="lk" data-r3snz="${e(r.id)}" title="Hide for 3 days">Snooze</button><button type="button" class="lk" data-r3dis="${e(r.id)}" title="Hide until the date changes">Dismiss</button>`
  }</span></li>`;
}
export function remindersCentre(k) {
  if (!state.remOpen) return "";
  const { shown, hidden } = reminders(k),
    lead = remLead(),
    role = effectiveRole();
  const groups = REM_KINDS.filter(([kind]) => shown.some((r) => r.kind === kind))
    .map(([kind, label]) => `<h3>${e(label)} <small class="note">(${shown.filter((r) => r.kind === kind).length})</small></h3><ul class="rems">${shown.filter((r) => r.kind === kind).map((r) => remItem(r)).join("")}</ul>`)
    .join("");
  const settings = roleCanSettings()
    ? `<details class="rem-set"><summary>Reminder settings (days ahead)</summary><div class="f">${REM_KINDS.map(
        ([kind, label]) =>
          `<label>${e(label)}<input type="number" min="0" max="365" step="1" data-r3lead="${kind}" value="${lead[kind]}" style="width:80px"></label>`,
      ).join("")}</div><p class="note">How many days before the date a reminder appears. For overdue invoices / receivables it is the days past due before they show (0 = as soon as overdue). Shared by everyone.</p></details>`
    : "";
  return `<section class="remc noprint" id="om-remc" aria-label="Reminders"><div class="f" style="justify-content:space-between"><h2>${icon("bell", "ic sm")} Reminders <small class="note">${shown.length} open${hidden.length ? ", " + hidden.length + " snoozed or dismissed" : ""}</small></h2><button type="button" class="icon-btn" data-r3bell="1" aria-label="Close reminders">${icon("close", "ic sm")}</button></div>${
    groups || `<div class="empty">${icon("check", "ic lg")}<b>All clear</b><span>Nothing needs attention for the ${e(role)} role right now.</span></div>`
  }${hidden.length ? `<details><summary>Snoozed and dismissed (${hidden.length})</summary><ul class="rems">${hidden.map((r) => remItem(r, true)).join("")}</ul></details>` : ""}${settings}<p class="note">Worked out from the data on every change: nothing is emailed. Snooze and dismiss are per person, in this browser.${round3On() ? "" : " Permits, vendor rent from contracts and work orders appear once the round 3 database upgrade is applied."}</p></section>`;
}
export function dashboardReminders(k) {
  if (state.remOpen) return ""; // the full centre is open above
  const { shown } = reminders(k);
  const top = shown.slice(0, 6);
  return `<section class="remp"><div class="f" style="justify-content:space-between"><h2>${icon("bell", "ic sm")} Reminders</h2><button type="button" class="btn-ghost sm" data-r3bell="open">View all (${shown.length})</button></div>${
    top.length ? `<ul class="rems">${top.map((r) => remItem(r)).join("")}</ul>` : '<p class="note">Nothing due. Renewals, overdue invoices, rent, vacancies, permits and work orders show here.</p>'
  }</section>`;
}

// ------------------------------------------------------------------ permits & leases tab
function permitsSection() {
  const P = state.entries.filter((x) => x.t === "k").sort((a, b) => String(a.ed).localeCompare(String(b.ed)));
  const cur = new Set(currentPermits().map((p) => p.id));
  const w = roleCan("k");
  const rows =
    P.map((p) => {
      const ps = permitStatus(p),
        id = e(p.id);
      return `<tr><td>${e(siteName(p.s))}</td><td>${w ? ef(p, "kind", { label: "Kind", opts: PERMIT_KINDS }) : e(p.kind || "Permit")}</td><td>${w ? ef(p, "no", { w: 110, label: "Number", ph: "Number" }) : e(p.no || "")}</td><td>${w ? ef(p, "auth", { w: 120, label: "Authority", ph: "Authority" }) : e(p.auth || "")}</td><td class="dates">${w ? ef(p, "sd", { k: "date", label: "Start" }) : fmtDay(p.sd)}</td><td class="dates">${w ? ef(p, "ed", { k: "date", label: "Expiry", req: true }) : fmtDay(p.ed)}<br>${cur.has(p.id) ? badge(PST[ps.st], ps.label) : badge("mut", "Renewed")}</td><td>${w ? ef(p, "fee", { k: "num", w: 90, label: "Fee", min: 0 }) : formatNumber(p.fee)}</td><td>${docLink(p.doc)}${w && state.assets ? `<label class="upl sm">${icon("upload", "ic xs")}<span>${p.doc ? "Replace" : "Attach"}</span><input type="file" accept="application/pdf,image/*" data-r3doc="${id}"></label>` : ""}</td><td>${w ? `<button class="x" data-del="${id}" aria-label="Delete permit">✕</button>` : ""}</td></tr>`;
    }).join("") || '<tr><td colspan="9" class="note">No permit or ad-tax records yet.</td></tr>';
  const form = w
    ? `<div class="f"><label>Site<select id="kps">${siteOptions()}</select></label><label>Kind<select id="kpk">${PERMIT_KINDS.map((x) => `<option>${x}</option>`).join("")}</select></label><label>Number<input id="kpn" placeholder="Permit / challan no."></label><label>Authority<input id="kpa" list="om-auth" placeholder="e.g. KMC"></label><label>Start<input id="kpsd" type="date"></label><label>Expiry<input id="kped" type="date" required></label><label>Fee (PKR)<input id="kpf" type="number" min="0" step="100" style="width:110px"></label>${state.assets ? '<label>Document<input id="kpdoc" type="file" accept="application/pdf,image/*"></label>' : ""}<button class="btn" data-r3add="k">Add permit</button></div><datalist id="om-auth">${AUTHORITIES.map((a) => `<option value="${e(a)}">`).join("")}</datalist>`
    : "";
  return `<section><h2>Authority permits and ad tax</h2>${form}<div class="sc"><table style="min-width:1050px"><thead><tr><th>Site</th><th>Kind</th><th>Number</th><th>Authority</th><th>Start</th><th>Expiry</th><th>Fee</th><th>Document</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Add a new record when a permit is renewed; the latest expiry per site and kind drives the reminders (${remLead().perm} days ahead). Documents: PDF or image, up to 10 MB.</p></section>`;
}

function contractsSection() {
  if (!["Owner", "Sales", "Accounts"].includes(effectiveRole())) return "";
  const C = state.entries.filter((x) => x.t === "v"),
    w = roleCan("v");
  const vendorSites = state.sites.filter((s) => /vendor|jv|joint/i.test(s.own || "") || s.sh < 1);
  const opts = [...vendorSites, ...state.sites.filter((s) => !vendorSites.includes(s))].map((s) => `<option value="${e(s.id)}">${e(s.n)}${vendorSites.includes(s) ? " (" + e(s.own || "JV") + ")" : ""}</option>`).join("");
  const rows =
    C.map((c) => {
      const sch = rentSchedule(c),
        id = e(c.id),
        sel = state.permSite === c.id;
      return `<tr${sel ? ' class="sel"' : ""}><td>${e(siteName(c.s))}</td><td>${w ? ef(c, "ven", { w: 120, label: "Vendor", ph: "Vendor" }) : e(c.ven || "")}</td><td class="dates">${w ? ef(c, "sd", { k: "date", label: "Start", req: true }) + ef(c, "ed", { k: "date", label: "End" }) : fmtDay(c.sd) + " - " + fmtDay(c.ed)}</td><td>${w ? ef(c, "rent", { k: "num", w: 100, label: "Rent", min: 0, req: true }) : formatNumber(c.rent)}<br>${w ? ef(c, "fq", { label: "Frequency", opts: Object.keys(RENT_FREQ) }) : e(c.fq || "Monthly")}</td><td>${w ? ef(c, "esc", { k: "num", w: 60, label: "Escalation %", min: 0 }) : e(c.esc || 0)}% every ${w ? ef(c, "escm", { k: "int", w: 55, label: "Escalation every (months)", min: 1, ph: "12" }) : e(c.escm || 12)} mo<br><small class="note">now ${formatNumber(currentRent(c))}</small></td><td class="num">${formatNumber(sch.due)}</td><td class="num">${formatNumber(sch.paid)}</td><td class="num ${sch.bal > 0 ? "neg" : "pos"}">${formatNumber(sch.bal)}</td><td>${sch.next ? fmtDay(sch.next.due) + "<br>" + badge(sch.next.due < today ? "bad" : "warn", formatNumber(sch.next.bal)) : badge("ok", "Up to date")}</td><td>${docLink(c.doc)}${w && state.assets ? `<label class="upl sm">${icon("upload", "ic xs")}<span>${c.doc ? "Replace" : "Attach"}</span><input type="file" accept="application/pdf,image/*" data-r3doc="${id}"></label>` : ""}</td><td><button class="lk" data-r3led="${id}">${sel ? "Hide" : "Rent log"}</button>${w ? `<button class="x" data-del="${id}" aria-label="Delete contract">✕</button>` : ""}</td></tr>`;
    }).join("") || '<tr><td colspan="11" class="note">No vendor lease contracts yet.</td></tr>';
  const form = w
    ? `<div class="f"><label>Site<select id="vcs">${opts}</select></label><label>Vendor<input id="vcv" placeholder="Landlord / media owner"></label><label>Start<input id="vcsd" type="date" required></label><label>End<input id="vced" type="date"></label><label>Rent (PKR)<input id="vcr" type="number" min="0" step="1000" style="width:120px" required></label><label>Per<select id="vcf">${Object.keys(RENT_FREQ).map((x) => `<option>${x}</option>`).join("")}</select></label><label>Escalation %<input id="vce" type="number" min="0" max="100" step="0.5" style="width:80px" placeholder="0"></label><label>Every (months)<input id="vcem" type="number" min="1" step="1" style="width:80px" placeholder="12"></label>${state.assets ? '<label>Contract<input id="vcdoc" type="file" accept="application/pdf,image/*"></label>' : ""}<button class="btn" data-r3add="v">Add contract</button></div>`
    : "";
  const c0 = C.find((c) => c.id === state.permSite);
  let ledger = "";
  if (c0) {
    const sch = rentSchedule(c0);
    ledger = `<section class="ledger"><h2>Rent log: ${e(siteName(c0.s))}${c0.ven ? " · " + e(c0.ven) : ""}</h2><div class="row"><div class="k"><small>Due to date</small><b>${formatNumber(sch.due)}</b></div><div class="k"><small>Paid</small><b>${formatNumber(sch.paid)}</b></div><div class="k"><small>Balance</small><b class="${sch.bal > 0 ? "neg" : "pos"}">${formatNumber(sch.bal)}</b></div><div class="k"><small>Current rent</small><b>${formatNumber(currentRent(c0))}</b></div></div>${
      roleCan("z")
        ? `<div class="f"><label>Paid on<input id="zpd" type="date" value="${today}"></label><label>Amount (PKR)<input id="zpa" type="number" min="1" step="1000" value="${sch.next ? sch.next.bal : ""}" style="width:120px"></label><label>For period due<select id="zpdue">${sch.rows.filter((r) => r.bal > 0).map((r) => `<option value="${r.due}">${fmtDay(r.due)} (${formatNumber(r.bal)})</option>`).join("")}<option value="">Not specified</option></select></label><label>Reference<input id="zpr" placeholder="Cheque / transfer no."></label><button class="btn" data-r3add="z" data-c="${e(c0.id)}">Log payment</button></div>`
        : ""
    }<div class="dgrid"><div class="sc"><table><thead><tr><th>Due</th><th>Rent due</th><th>Paid</th><th>Status</th></tr></thead><tbody>${
      sch.rows
        .slice()
        .reverse()
        .map((r) => `<tr><td>${fmtDay(r.due)}</td><td class="num">${formatNumber(r.amt)}</td><td class="num">${formatNumber(r.paidAmt)}</td><td>${badge(r.st === "Paid" ? "ok" : r.st === "Overdue" ? "bad" : "warn", r.st)}</td></tr>`)
        .join("") || '<tr><td colspan="4" class="note">No rent periods yet.</td></tr>'
    }</tbody></table></div><div class="sc"><table><thead><tr><th>Paid on</th><th>Amount</th><th>For period</th><th>Reference</th><th></th></tr></thead><tbody>${
      sch.payments
        .slice()
        .reverse()
        .map((p) => `<tr><td>${fmtDay(p.d)}</td><td class="num">${formatNumber(p.a)}</td><td>${p.due ? fmtDay(p.due) : "-"}</td><td>${e(p.ref || "")}</td><td>${roleCan("z") ? `<button class="x" data-del="${e(p.id)}" aria-label="Delete rent payment">✕</button>` : ""}</td></tr>`)
        .join("") || '<tr><td colspan="5" class="note">No payments logged.</td></tr>'
    }</tbody></table></div></div><p class="note">Payments are applied to the oldest unpaid period first. Rent rises by the escalation % after every escalation interval from the start date.</p></section>`;
  }
  return `<section><h2>Vendor lease contracts</h2>${form}<div class="sc"><table style="min-width:1200px"><thead><tr><th>Site</th><th>Vendor</th><th>Term</th><th>Rent / period</th><th>Escalation</th><th>Due to date</th><th>Paid</th><th>Balance</th><th>Next due</th><th>Contract</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">For vendor and joint-venture sites. Rent due reminders appear ${remLead().rent} days ahead.${w ? "" : " Owner and Accounts edit contracts and log payments."}</p></section>${ledger}`;
}

export function renderPermitsTab() {
  if (!round3On()) return upgradeNote("Permits & leases");
  return permitsSection() + contractsSection();
}
const upgradeNote = (what) =>
  `<section><div class="empty">${icon("alert", "ic lg")}<b>${e(what)} needs a database upgrade</b><span>Run supabase/migrations/20261210000000_round3.sql in the Supabase SQL editor (see README). Everything else keeps working.</span></div></section>`;

// ------------------------------------------------------------------ work orders tab
function loadFieldUsers() {
  if (state.fieldUsers !== null || !state.db || !canManageWork() || !OMB.fieldUsers) return;
  state.fieldUsers = [];
  OMB.fieldUsers()
    .then((u) => {
      state.fieldUsers = u;
      import("./render.js").then((r) => r.render());
    })
    .catch(() => {});
}
const assigneeInput = (id = "woto", cur = "") =>
  state.db
    ? `<select id="${id}"${id === "woto" ? "" : ` data-r3to="${e(id)}"`}><option value="">Unassigned</option>${(state.fieldUsers || []).map((u) => `<option value="${e(u.id)}"${u.id === cur ? " selected" : ""}>${e(u.name)}</option>`).join("")}</select>`
    : `<input id="${id}" placeholder="Field person">`;
function woCard(w) {
  const id = e(w.id),
    mgr = canManageWork(),
    d = w.due ? daysFromToday(w.due) : null,
    open = !["Done", "Cancelled"].includes(w.st),
    late = open && d !== null && d < 0,
    sts = mgr ? WO_STATUS : WO_STATUS.filter((x) => x !== "Cancelled" || x === w.st);
  const photo = (f, lab) =>
    `<div class="wo-ph"><small>${lab}</small>${w[f] ? `<a href="${e(w[f])}" target="_blank" rel="noopener"><img src="${e(w[f])}" alt="${lab} photo" loading="lazy"></a>` : `<span class="empty-ph sm">${icon("image", "ic sm")}</span>`}${state.assets && roleCan("w") ? `<label class="upl sm">${icon("upload", "ic xs")}<span>${w[f] ? "Replace" : "Upload"}</span><input type="file" accept="image/*" data-r3ph="${f}|${id}"></label>` : ""}</div>`;
  return `<article class="wo${late ? " late" : ""}"><header><span class="badge info">${e(w.kind || "")}</span>${badge(WST[w.st] || "mut", w.st || "Open")}${late ? badge("bad", -d + " days overdue") : open && d !== null && d <= 1 ? badge("warn", d === 0 ? "Due today" : "Due tomorrow") : ""}</header><h3>${mgr ? ef(w, "ti", { w: 260, label: "Title", ph: "What needs doing" }) : e(w.ti || w.kind)}</h3><p class="note"><button type="button" class="lk" data-r3open="sites|${e(w.s)}">${icon("pin", "ic xs")} ${e(siteName(w.s))}</button> · ${mgr ? `Due ${ef(w, "due", { k: "date", label: "Due date", req: true })}` : "Due " + fmtDay(w.due)} · ${
    mgr ? (state.db ? `Assignee ${assigneeInput(w.id, w.to)}` : `Assignee ${ef(w, "ton", { w: 120, label: "Assignee", ph: "Field person" })}`) : e(w.ton || "Unassigned")
  }</p><div class="f"><label>Status<select data-r3st="${id}">${sts.map((x) => `<option${x === w.st ? " selected" : ""}>${x}</option>`).join("")}</select></label>${w.done ? `<span class="note">Done ${fmtDay(String(w.done).slice(0, 10))}</span>` : ""}</div><label class="wo-notes">Notes${ef(w, "note", { w: 320, label: "Notes", ph: "Notes for the team" })}</label><div class="wo-phs">${photo("bf", "Before")}${photo("af", "After")}</div>${mgr ? `<footer><button class="x" data-del="${id}" aria-label="Delete work order">✕ Delete</button></footer>` : ""}</article>`;
}
export function renderWorkOrdersTab() {
  if (!round3On()) return upgradeNote("Work orders");
  loadFieldUsers();
  const mgr = canManageWork(),
    all = state.entries.filter((x) => x.t === "w"),
    f = state.woFilter;
  const isOpen = (w) => !["Done", "Cancelled"].includes(w.st);
  const pick = {
    open: all.filter(isOpen),
    over: all.filter((w) => isOpen(w) && w.due && w.due < today),
    done: all.filter((w) => w.st === "Done"),
    all,
  };
  const list = (pick[f] || pick.open).slice().sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const form = mgr
    ? `<section><h2>New work order</h2><div class="f"><label>Site<select id="wos">${siteOptions()}</select></label><label>Type<select id="wok">${WO_KINDS.map((x) => `<option>${x}</option>`).join("")}</select></label><label>Title<input id="woti" placeholder="e.g. Change flex to Brand B"></label><label>Assign to${assigneeInput()}</label><label>Due<input id="wodue" type="date" value="${addDays(today, 2)}"></label><label>Notes<input id="wonote" placeholder="Details, access, materials"></label><button class="btn" data-r3add="w">Create work order</button></div>${state.db && state.fieldUsers && !state.fieldUsers.length ? '<p class="note">No Field users yet: give someone the Field role on the Users tab to assign orders.</p>' : ""}</section>`
    : "";
  const chips = [
    ["open", "Open"],
    ["over", "Overdue"],
    ["done", "Done"],
    ["all", "All"],
  ]
    .map(([k, l]) => `<button type="button" class="chip${f === k ? " on" : ""}" data-r3wf="${k}">${l} <span class="cnt">${pick[k].length}</span></button>`)
    .join("");
  return `${form}<section><div class="f" style="justify-content:space-between"><h2>${effectiveRole() === "Field" ? "My work orders" : "Work orders"}</h2><div class="chips">${chips}</div></div>${
    list.length ? `<div class="wo-grid">${list.map(woCard).join("")}</div>` : `<div class="empty">${icon("wo", "ic lg")}<b>No work orders here</b><span>${mgr ? "Create one above: flex change, repair, install or inspection." : "Orders assigned to you appear here."}</span></div>`
  }<p class="note">${effectiveRole() === "Field" ? "You can update the status, notes and before / after photos of your own orders." : "Field users see only the orders assigned to them and can update status, notes and photos."}</p></section>`;
}

// ------------------------------------------------------------------ site page section
export function siteRound3Section(sid) {
  if (!round3On()) return "";
  const P = currentPermits().filter((p) => p.s === sid),
    C = state.entries.filter((x) => x.t === "v" && x.s === sid),
    Wo = state.entries.filter((x) => x.t === "w" && x.s === sid).sort((a, b) => String(b.due).localeCompare(String(a.due)));
  const canSeeC = ["Owner", "Sales", "Accounts"].includes(effectiveRole());
  const prm = P.length
    ? `<ul class="plain">${P.map((p) => {
        const ps = permitStatus(p);
        return `<li>${e(p.kind || "Permit")}${p.no ? " " + e(p.no) : ""}${p.auth ? " · " + e(p.auth) : ""} ${badge(PST[ps.st], ps.label)} ${docLink(p.doc)}</li>`;
      }).join("")}</ul>`
    : '<p class="note">No permit records.</p>';
  const con =
    canSeeC && C.length
      ? `<ul class="plain">${C.map((c) => {
          const s = rentSchedule(c);
          return `<li>${e(c.ven || "Vendor")} · ${formatNumber(currentRent(c))} ${e((c.fq || "Monthly").toLowerCase())} · balance <b class="${s.bal > 0 ? "neg" : "pos"}">${formatNumber(s.bal)}</b>${s.next ? " · next " + fmtDay(s.next.due) : ""}</li>`;
        }).join("")}</ul>`
      : canSeeC
        ? '<p class="note">No vendor contract.</p>'
        : "";
  const wo = Wo.length
    ? `<div class="sc"><table><thead><tr><th>Type</th><th>Title</th><th>Assignee</th><th>Due</th><th>Status</th></tr></thead><tbody>${Wo.slice(0, 8)
        .map((w) => `<tr><td>${e(w.kind)}</td><td>${e(w.ti || "")}</td><td>${e(w.ton || "-")}</td><td>${fmtDay(w.due)}</td><td>${badge(WST[w.st] || "mut", w.st || "Open")}</td></tr>`)
        .join("")}</tbody></table></div>`
    : '<p class="note">No work orders for this site.</p>';
  return `<div class="dgrid r3site"><section><h2>${icon("perm", "ic sm")} Permits${canSeeC ? " and lease" : ""}</h2>${prm}${con}${effectiveRole() !== "Field" ? `<button type="button" class="lk" data-r3open="perm|">Open Permits & leases</button>` : ""}</section><section><h2>${icon("wo", "ic sm")} Work orders</h2>${wo}${canManageWork() ? `<button type="button" class="btn sm" data-r3newwo="${e(sid)}">${icon("plus", "ic xs")} New work order</button>` : ""}</section></div>`;
}

// ------------------------------------------------------------------ PDF buttons
export const pdfButtons = (ref, label = "PDF") =>
  `<button type="button" class="lk" data-r3pdf="${e(ref)}" title="Download PDF">${icon("pdf", "ic xs")} ${e(label)}</button><button type="button" class="lk" data-r3share="${e(ref)}" title="Share PDF (WhatsApp, email...)">${icon("share", "ic xs")} Share</button>`;

async function makePdf(ref, share) {
  if (state.pdfBusy) return;
  state.pdfBusy = ref;
  rr();
  try {
    const m = await import("./pdf.js"),
      [kind, ...rest] = ref.split(":"),
      v = rest.join(":");
    const job = kind === "quote" ? await m.quotePdf(v) : kind === "inv" ? await m.invoicePdf(v) : await m.proofPdf(kind === "proofc" ? "c:" + v : "b:" + v);
    const how = await m.deliver(job, share);
    if (how === "downloaded-no-share") showWarning("This browser cannot share files, so the PDF was downloaded instead (" + job.filename + "). Attach it in WhatsApp or email from your downloads.");
    logActivity("Created PDF " + job.filename);
  } catch (err) {
    showWarning("Could not create the PDF: " + ((err && err.message) || err));
  } finally {
    state.pdfBusy = "";
    rr();
  }
}

// ------------------------------------------------------------------ events
let rr = () => {};
const val = (s) => ($(s) ? $(s).value.trim() : "");
async function upload(input, doc) {
  const f = input.files && input.files[0];
  if (!f || !state.assets) return null;
  try {
    return (await (doc && state.assets.uploadDoc ? state.assets.uploadDoc(f) : state.assets.upload(f))).url;
  } catch (err) {
    showWarning("Could not upload the file: " + ((err && err.message) || err));
    return null;
  }
}
async function addRound3(t, b) {
  let o;
  if (t === "k") {
    o = { t, s: val("#kps"), kind: val("#kpk") || "Permit", no: val("#kpn") || undefined, auth: val("#kpa") || undefined, sd: val("#kpsd") || undefined, ed: val("#kped") || undefined, fee: val("#kpf") === "" ? undefined : +val("#kpf") };
    if ($("#kpdoc") && $("#kpdoc").files.length) o.doc = (await upload($("#kpdoc"), true)) || undefined;
  } else if (t === "v") {
    o = { t, s: val("#vcs"), ven: val("#vcv") || siteById(val("#vcs")).ven || undefined, sd: val("#vcsd") || undefined, ed: val("#vced") || undefined, rent: val("#vcr") === "" ? undefined : +val("#vcr"), fq: val("#vcf") || "Monthly", esc: val("#vce") === "" ? undefined : +val("#vce"), escm: val("#vcem") === "" ? undefined : Math.floor(+val("#vcem")) };
    if ($("#vcdoc") && $("#vcdoc").files.length) o.doc = (await upload($("#vcdoc"), true)) || undefined;
  } else if (t === "z") {
    const c = state.entries.find((x) => x.t === "v" && x.id === b.dataset.c);
    if (!c) return;
    o = { t, c: c.id, s: c.s, d: val("#zpd") || undefined, a: val("#zpa") === "" ? undefined : +val("#zpa"), due: val("#zpdue") || undefined, ref: val("#zpr") || undefined };
  } else if (t === "w") {
    const sel = $("#woto"),
      to = state.db ? val("#woto") : "";
    o = { t, s: val("#wos"), kind: val("#wok"), ti: val("#woti") || undefined, due: val("#wodue") || undefined, st: "Open", note: val("#wonote") || undefined };
    if (state.db) {
      if (to) o.to = to;
      o.ton = to && sel ? sel.options[sel.selectedIndex].text : undefined;
    } else o.ton = val("#woto") || undefined;
  }
  Object.keys(o).forEach((k) => o[k] === undefined && delete o[k]);
  if (await addEntry(o)) {
    state.warning = "";
    logActivity("Added " + { k: "permit", v: "vendor contract", z: "rent payment", w: "work order" }[t] + " for " + siteName(o.s));
  }
}

export function installRound3Handlers(render) {
  rr = render;
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.r3bell) {
      state.remOpen = d.r3bell === "open" ? true : !state.remOpen;
      render();
      if (state.remOpen) {
        const c = document.getElementById("om-remc");
        if (c) c.scrollIntoView({ block: "start" });
      }
    } else if (d.r3open !== undefined) {
      const [tab, site] = d.r3open.split("|");
      state.activeTab = tab;
      state.remOpen = false;
      state.siteDetail = site && tab === "sites" ? site : null;
      render();
      scrollTo(0, 0);
    } else if (d.r3snz) {
      setRemState(d.r3snz, addDays(today, 3));
      render();
    } else if (d.r3dis) {
      setRemState(d.r3dis, "x");
      render();
    } else if (d.r3rest) {
      setRemState(d.r3rest, null);
      render();
    } else if (d.r3add) await addRound3(d.r3add, b);
    else if (d.r3led) {
      state.permSite = state.permSite === d.r3led ? "" : d.r3led;
      render();
    } else if (d.r3wf) {
      state.woFilter = d.r3wf;
      render();
    } else if (d.r3newwo) {
      state.siteDetail = null;
      state.activeTab = "wo";
      render();
      const s = $("#wos");
      if (s) {
        s.value = d.r3newwo;
        s.scrollIntoView({ block: "center" });
      }
    } else if (d.r3pdf) await makePdf(d.r3pdf, false);
    else if (d.r3share) await makePdf(d.r3share, true);
    else if (d.r3logorm) {
      if (await confirmDelete("Remove the logo from PDFs?", { ok: "Remove", detail: "The image file stays in storage." })) await updateSettings({ logo: "" });
    }
  });
  document.addEventListener("change", async (ev) => {
    const t = ev.target,
      d = t.dataset || {};
    if (d.r3lead) {
      const v = Math.max(0, Math.min(365, Math.floor(+t.value || 0)));
      await updateSettings({ rem: { ...(state.settings.rem || {}), [d.r3lead]: v } });
    } else if (d.r3st) {
      const w = state.entries.find((x) => x.id === d.r3st);
      if (w && !(await updateEntry(w, { st: t.value }))) render();
    } else if (d.r3to) {
      const w = state.entries.find((x) => x.id === d.r3to);
      if (w && !(await updateEntry(w, { to: t.value || undefined, ton: t.value ? t.options[t.selectedIndex].text : undefined }))) render();
    } else if (d.r3doc) {
      const r = state.entries.find((x) => x.id === d.r3doc),
        url = r && (await upload(t, true));
      if (url) await updateEntry(r, { doc: url });
    } else if (d.r3ph) {
      const [f, id] = d.r3ph.split("|"),
        w = state.entries.find((x) => x.id === id),
        url = w && (await upload(t, false));
      if (url) await updateEntry(w, { [f]: url });
    } else if (d.r3logo !== undefined) {
      const url = await upload(t, false);
      if (url) await updateSettings({ logo: url });
    }
  });
}

/** Logo / letterhead fields for the PDFs (Invoice settings). */
export function brandingFields() {
  if (!roleCanSettings()) return "";
  return `<div class="f brand-f">${state.settings.logo ? `<img class="logo-prev" src="${e(state.settings.logo)}" alt="Company logo">` : ""}${state.assets ? `<label>Logo for PDFs<input type="file" accept="image/png,image/jpeg,image/webp" data-r3logo="1"></label>` : ""}${state.settings.logo ? '<button type="button" class="lk" data-r3logorm="1">Remove logo</button>' : ""}<label>Address on PDFs<input data-cf="addr" value="${e(state.settings.addr || "")}" placeholder="Office address" style="width:260px"></label><label>Phone on PDFs<input data-cf="phone" value="${e(state.settings.phone || "")}" placeholder="+92 ..." style="width:140px"></label></div>`;
}
export { REM_LABEL };
