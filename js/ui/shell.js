/**
 * App shell: page headers, theme switch, sidebar collapse / mobile drawer,
 * and a post-render pass over tables (status badges, number cells, empty
 * states, pagination). Purely presentational: no data is read or written here.
 * Everything inserted into the page is either a static string or set with
 * textContent, so screen output stays escaped.
 */
import { state } from "../state.js";
import { readLocal, writeLocal } from "../utils/dom.js";
import { icon } from "./icons.js";

/** Eyebrow, subtitle and quick-jump actions for each tab. [eyebrow, subtitle, [[label, target selector, icon]]] */
export const PAGE_META = {
  dash: ["Overview", "Occupancy, cash position and everything that needs attention today.", []],
  sites: ["Site inventory", "Add, import and manage your billboard sites, rates, permits and addresses.", [["Add site", "#sn", "plus"], ["Import", "#xf", "upload"]]],
  map: ["Map view", "Every site on the map, coloured by today's status. Click a pin for details.", []],
  rate: ["Pricing", "Price each site from its cost and your target margin, and print rate cards.", []],
  plan: ["Availability", "See which sites are booked, on hold or open month by month, and build quotes.", []],
  cli: ["Client accounts", "Contacts, payment terms and everything each client has booked.", [["Add client", "#cn", "plus"]]],
  book: ["Campaigns", "Add bookings and holds, and keep track of site payments.", [["Add booking", "#bs", "plus"]]],
  pipe: ["Sales pipeline", "Quotes from lead to won, with win rate and open value.", []],
  proof: ["Field operations", "Log day and night proof photos for every live site.", [["Log proof", "#ps", "proof"]]],
  wo: ["Field operations", "Flex changes, repairs, installs and inspections: who does what, by when.", [["New work order", "#wos", "plus"]]],
  perm: ["Compliance", "Authority permits and ad tax per site, vendor lease contracts and rent paid against them.", [["Add permit", "#kps", "plus"], ["Add contract", "#vcs", "plus"]]],
  exp: ["Costs", "Record site costs by month and category.", [["Add expense", "#xs", "plus"]]],
  inv: ["Billing", "Monthly invoices, sales tax and payment status.", []],
  ar: ["Collections", "What customers owe, by age and by party.", [["Add receivable", "#rpty", "plus"]]],
  fin: ["Finance", "Profit and loss by month, site analytics and revenue by client.", []],
  ins: ["Analysis", "Unsold capacity, occupancy and audience cost.", []],
  cash: ["Finance", "Cash flow by month and the funding you need.", []],
  rep: ["Exports", "Download CSV reports, print the financial report and back up your data.", []],
  users: ["Team access", "Approve new accounts and choose what each person can see.", []],
};

export function pageHeader(tab, title) {
  const m = PAGE_META[tab] || ["Outdoor Manager", "", []];
  const acts = m[2]
    .map(
      (a, i) =>
        `<button type="button" class="${i ? "btn-ghost" : "btn-cta"}" data-jump="${a[1]}">${icon(a[2])}<span>${a[0]}</span></button>`,
    )
    .join("");
  return `<header class="ph noprint"><div class="ph-text"><span class="eyebrow">${icon(tab, "ic sm")}${m[0]}</span><h1>${title}</h1>${m[1] ? `<p>${m[1]}</p>` : ""}</div>${acts ? `<div class="ph-acts">${acts}</div>` : ""}</header>`;
}

// ------------------------------------------------------------------ theme
export const currentTheme = () => {
  const t = readLocal("om-theme", "system");
  return t === "light" || t === "dark" ? t : "system";
};

export function applyTheme(t) {
  writeLocal("om-theme", t);
  if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  else document.documentElement.removeAttribute("data-theme");
  document.querySelectorAll("[data-theme-set]").forEach((b) => {
    b.classList.toggle("on", b.dataset.themeSet === t);
    b.setAttribute("aria-pressed", b.dataset.themeSet === t ? "true" : "false");
  });
}

export const themeSwitch = () => {
  const t = currentTheme();
  return `<div class="theme-sw" role="group" aria-label="Theme">${[
    ["light", "sun", "Light"],
    ["dark", "moon", "Dark"],
    ["system", "system", "System"],
  ]
    .map(
      ([v, ic, lab]) =>
        `<button type="button" data-theme-set="${v}" class="${t === v ? "on" : ""}" aria-pressed="${t === v}" title="${lab} theme" aria-label="${lab} theme">${icon(ic, "ic sm")}</button>`,
    )
    .join("")}</div>`;
};

// ------------------------------------------------------------------ tables
const STATUS = {
  Paid: "ok", Won: "ok", Received: "ok", Active: "ok", Live: "ok", Issued: "info", Booked: "ok", Own: "info",
  Overdue: "bad", Lost: "bad", Expired: "bad", Unpaid: "warn", Due: "warn", Pending: "warn",
  Scheduled: "info", Completed: "mut", Hold: "warn", Verified: "ok", Issue: "bad",
  Quoted: "info", Negotiating: "warn", Lead: "mut", Draft: "mut", "Not issued": "mut", "Not invoiced": "mut",
};
const NUM = /^[−\-–+]?(PKR\s?)?[\d,]+(\.\d+)?\s?(%|M|K|mo)?$/;
const CODE = /^[A-Z]{2,6}[-_/]?\d[\w\-/]*$/;
const pages = new Map(); // `${tab}:${n}` -> { p, per }
const PER = [10, 25, 50, 100];

export function enhance(root) {
  root.querySelectorAll("[data-jump]").forEach((b) => {
    if (!root.querySelector(b.dataset.jump)) b.remove();
  });
  root.querySelectorAll(".ph-acts").forEach((a) => {
    if (!a.children.length) a.remove();
  });
  let n = 0;
  root.querySelectorAll("table").forEach((t) => {
    const key = state.activeTab + ":" + n++;
    const body = t.tBodies[0];
    if (!body) return;
    const plain = t.classList.contains("pl");
    if (!plain)
      for (const td of body.querySelectorAll("td")) {
        if (td.children.length) continue;
        const s = td.textContent.trim();
        if (!s) continue;
        if (STATUS[s]) {
          const sp = document.createElement("span");
          sp.className = "badge " + STATUS[s];
          sp.textContent = s;
          td.textContent = "";
          td.appendChild(sp);
        } else if (NUM.test(s)) td.classList.add("num");
        else if (CODE.test(s) && s.length < 24) {
          const c = document.createElement("code");
          c.className = "tag";
          c.textContent = s;
          td.textContent = "";
          td.appendChild(c);
        }
      }
    if (t.tFoot) t.tFoot.querySelectorAll("td").forEach((td) => NUM.test(td.textContent.trim()) && td.classList.add("num"));
    const cols = (t.tHead && t.tHead.rows[0] && [...t.tHead.rows[0].cells].reduce((a, c) => a + (c.colSpan || 1), 0)) || 1;
    if (!body.rows.length) {
      const tr = document.createElement("tr");
      tr.className = "empty-row";
      const td = document.createElement("td");
      td.colSpan = cols;
      td.innerHTML = `<div class="empty">${icon("inbox", "ic lg")}<b>Nothing here yet</b><span>Records you add will show up here.</span></div>`;
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }
    if (body.rows.length === 1 && body.rows[0].cells.length === 1 && body.rows[0].cells[0].classList.contains("note")) {
      const td = body.rows[0].cells[0];
      const msg = td.textContent;
      td.innerHTML = `<div class="empty">${icon("inbox", "ic lg")}<span></span></div>`;
      td.querySelector("span").textContent = msg;
      body.rows[0].classList.add("empty-row");
      return;
    }
    if (plain || t.closest(".inv")) return;
    const rows = [...body.rows];
    if (rows.length <= PER[0]) return;
    const st = pages.get(key) || { p: 0, per: 25 };
    const last = st.per ? Math.max(0, Math.ceil(rows.length / st.per) - 1) : 0;
    if (st.p > last) st.p = last;
    pages.set(key, st);
    const from = st.per ? st.p * st.per : 0,
      to = st.per ? Math.min(rows.length, from + st.per) : rows.length;
    rows.forEach((r, i) => {
      if (i < from || i >= to) r.hidden = true;
    });
    const pager = document.createElement("div");
    pager.className = "pager noprint";
    const btn = (p, ic, lab, dis) =>
      `<button type="button" class="pg" data-pg="${key}" data-p="${p}" aria-label="${lab}" ${dis ? "disabled" : ""}>${icon(ic, "ic sm")}</button>`;
    pager.innerHTML =
      `<label class="pp">Rows per page<select data-pp="${key}">${[...PER, 0]
        .map((v) => `<option value="${v}"${v === st.per ? " selected" : ""}>${v || "All"}</option>`)
        .join("")}</select></label>` +
      `<span class="pg-info">Showing <b>${from + 1}–${to}</b> of <b>${rows.length}</b></span>` +
      `<span class="pg-btns">${btn(0, "first", "First page", st.p === 0)}${btn(st.p - 1, "left", "Previous page", st.p === 0)}<span class="pg-cur">${st.p + 1}</span>${btn(st.p + 1, "chevron", "Next page", st.p >= last)}${btn(last, "last", "Last page", st.p >= last)}</span>`;
    (t.closest(".sc") || t).after(pager);
  });
}

// ------------------------------------------------------------------ handlers
const mobile = () => window.matchMedia("(max-width: 760px)").matches;
export const closeDrawer = () => document.body.classList.remove("drawer-open");

export function installShellHandlers(rerender) {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button, [data-scrim]");
    if (!b) return;
    if (b.dataset.themeSet) applyTheme(b.dataset.themeSet);
    else if (b.dataset.collapse !== undefined) {
      if (mobile()) closeDrawer();
      else {
        const on = !document.documentElement.classList.contains("side-collapsed");
        document.documentElement.classList.toggle("side-collapsed", on);
        writeLocal("om-side", on ? "collapsed" : "open");
      }
    } else if (b.dataset.drawer !== undefined) document.body.classList.toggle("drawer-open");
    else if (b.dataset.scrim !== undefined) closeDrawer();
    else if (b.dataset.tab) closeDrawer();
    else if (b.dataset.jump) {
      const el = document.querySelector(b.dataset.jump);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.focus({ preventScroll: true });
      }
    } else if (b.dataset.pg) {
      const st = pages.get(b.dataset.pg);
      if (st) {
        st.p = Math.max(0, +b.dataset.p || 0);
        rerender();
      }
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.pp) {
      pages.set(t.dataset.pp, { p: 0, per: +t.value || 0 });
      rerender();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });
  // "System" follows the OS live.
  try {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => currentTheme() === "system" && applyTheme("system"));
  } catch (e) {}
}
