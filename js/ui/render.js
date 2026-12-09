/** Draws the top bar and the active tab. */
import { ROLE_TABS, TABS } from "../config/constants.js";
import { calc } from "../core/calculations.js";
import { applyStart, today } from "../core/calendar.js";
import { effectiveRole, roleCan } from "../core/roles.js";
import { basket } from "../data/basket.js";
import { mountMap } from "./map.js";
import { scrollStrip } from "./proof-tracker.js";
import { savePick } from "./feature-events.js";
import { state } from "../state.js";
import { renderView } from "./tabs.js";
import { $, readLocal } from "../utils/dom.js";
import { escapeHtml } from "../utils/format.js";
import { OMB } from "../backend/index.js";
import { icon } from "./icons.js";
import { enhance, pageHeader, themeSwitch } from "./shell.js";
import { enhanceLists } from "./lists.js";
import { bellButton, remindersCentre } from "./round3.js";

export function render() {
  applyStart(state.settings.start);
  state.currentMonthIndex = (+today.slice(0, 4) - state.startYear) * 12 + (+today.slice(5, 7) - state.startMonth);
  const role = effectiveRole(),
    al = ROLE_TABS[role] || null;
  // round 3 tabs only when the database has their tables
  const r3 = (t) => state.caps.round3 !== false || !["wo", "perm"].includes(t);
  if ((al && !al.includes(state.activeTab)) || !r3(state.activeTab)) state.activeTab = al ? al[0] : "dash";
  const tabs = TABS.filter((t) =>
    t[0] === "users"
      ? state.mode === "cloud" && state.currentUser && state.currentUser.role === "Owner" && !al
      : (!al || al.includes(t[0])) && r3(t[0]),
  );
  const k = calc();
  const canViewAs = state.mode === "local" || (state.currentUser && state.currentUser.role === "Owner");
  const name = state.mode === "cloud" && state.currentUser ? state.currentUser.name : readLocal("om-name", "");
  const email = state.currentUser ? state.currentUser.email || "" : "";
  const realRole = state.currentUser ? state.currentUser.role : state.mode === "local" ? "Owner" : "";
  const initials =
    String(name || email || "?")
      .trim()
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0].toUpperCase())
      .join("") || "?";
  $("#nav").innerHTML =
    `<div class="brand"><span class="logo">${icon("logo")}</span><span class="brand-name">Outdoor <em>Manager</em></span><button type="button" class="icon-btn collapse" data-collapse aria-label="Collapse sidebar" title="Collapse sidebar">${icon("panel")}</button></div>` +
    '<div class="nav-lbl">Navigation</div><div class="nav-list">' +
    tabs
      .map(
        (t) =>
          `<button class="nav-it${t[0] === state.activeTab ? " on" : ""}" data-tab="${t[0]}" title="${t[1]}"${t[0] === state.activeTab ? ' aria-current="page"' : ""}>${icon(t[0])}<span class="nl">${t[1]}</span></button>`,
      )
      .join("") +
    '</div><div class="side-foot">' +
    `<div class="me" title="${escapeHtml(email)}"><span class="av" aria-hidden="true">${escapeHtml(initials)}</span><span class="me-txt"><input id="who" value="${escapeHtml(name)}" placeholder="Your name" aria-label="Your name"><span class="me-role">${escapeHtml(realRole)}</span></span></div>` +
    (canViewAs
      ? `<label class="viewas"><span>View as</span><select id="role" aria-label="View as">${Object.keys(ROLE_TABS)
          .map((r) => `<option${r === role ? " selected" : ""}>${r}</option>`)
          .join("")}</select></label>`
      : "") +
    `<div class="foot-row">${themeSwitch()}${
      state.mode === "cloud"
        ? `<button type="button" class="signout" data-signout="1" title="${escapeHtml(email)}">${icon("logout", "ic sm")}<span class="nl">Sign out</span></button>`
        : ""
    }</div></div>`;
  const tabLabel = (TABS.find((t) => t[0] === state.activeTab) || ["", "Outdoor Manager"])[1];
  const conn = !state.db
    ? '<span class="conn off"><i></i>Offline mode</span>'
    : state.connectionStatus
      ? '<span class="conn warn"><i></i>Reconnecting</span>'
      : '<span class="conn ok"><i></i>Live</span>';
  $("#top").innerHTML =
    `<button type="button" class="icon-btn menu" data-drawer aria-label="Open menu">${icon("menu")}</button>` +
    `<div class="crumb"><span>Outdoor Manager</span>${icon("chevron", "ic xs")}<b>${tabLabel}</b></div>` +
    `<div class="top-r">${conn}${bellButton(k)}${
      roleCan("b")
        ? `<button type="button" class="bsk-top${state.basketOpen ? " on" : ""}" data-ombopen="1" aria-label="Booking basket, ${basket().length} sites" title="Booking basket">${icon("basket", "ic sm")}<span class="nl">Basket</span><b class="cnt" id="om-bcount">${basket().length}</b></button>`
        : ""
    }<span class="role-pill">${icon("shield", "ic xs")}${
      canViewAs && role !== realRole ? "Viewing as " + escapeHtml(role) : escapeHtml(role) + " access"
    }</span><span class="top-slot" id="top-slot"></span></div>`;
  const w =
    (state.warning ? '<div class="warn">' + escapeHtml(state.warning) + "</div>" : "") +
    (state.connectionStatus ? '<div class="warn">' + escapeHtml(state.connectionStatus) + "</div>" : "") +
    (state.db
      ? ""
      : '<div class="warn">Offline mode: changes are kept in this browser only and are not shared. Configure Supabase (config.js) and sign in to save for everyone.</div>') +
    localBanner();
  if (!state.db)
    try {
      localStorage.setItem("om-local", JSON.stringify({ E: state.entries, cfg: state.settings, CL: state.clients }));
    } catch (e) {}
  document.body.classList.toggle(
    "pi",
    (state.activeTab === "inv" && !!state.viewedInvoice) ||
      (state.activeTab === "pipe" && !!state.viewedQuote) ||
      (state.activeTab === "rate" && !!state.rateCardSite) ||
      (state.activeTab === "cli" && !!state.reportClient),
  );
  if (state.activeTab === "users" && state.profiles === null && !state.profilesLoading) {
    state.profilesLoading = true;
    loadProfiles();
  }
  const main = $("#main");
  main.innerHTML = pageHeader(state.activeTab, tabLabel) + w + remindersCentre(k) + renderView(k);
  enhance(main);
  enhanceLists(main);
  if (state.activeTab === "map") mountMap(render, savePick);
  if (state.activeTab === "proof") scrollStrip();
}

function localCount() {
  return state.localData ? (state.localData.E || []).length + Object.keys(state.localData.CL || {}).length : 0;
}

function localBanner() {
  if (
    state.mode !== "cloud" ||
    !state.currentUser ||
    state.currentUser.role !== "Owner" ||
    !localCount() ||
    readLocal("om-import-dismissed", "")
  )
    return "";
  return `<div class="warn">Data from the old browser-only version was found in this browser (${(state.localData.E || []).length} records, ${Object.keys(state.localData.CL || {}).length} clients). <button class="btn sm" data-implocal="1">Import into the shared database</button> <button class="lk" data-impskip="1">Dismiss</button></div>`;
}

async function loadProfiles() {
  try {
    state.profiles = await OMB.listProfiles();
  } catch (e) {
    state.profiles = [];
    state.warning = "Could not load users: " + (e.message || e);
  }
  state.profilesLoading = false;
  render();
}
