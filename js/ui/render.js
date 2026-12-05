/** Draws the top bar and the active tab. */
import { ROLE_TABS, TABS } from "../config/constants.js";
import { calc } from "../core/calculations.js";
import { applyStart, today } from "../core/calendar.js";
import { effectiveRole } from "../core/roles.js";
import { state } from "../state.js";
import { renderView } from "./tabs.js";
import { $, readLocal } from "../utils/dom.js";
import { escapeHtml } from "../utils/format.js";
import { OMB } from "../backend/index.js";

export function render() {
  applyStart(state.settings.start);
  state.currentMonthIndex = (+today.slice(0, 4) - state.startYear) * 12 + (+today.slice(5, 7) - state.startMonth);
  const role = effectiveRole(),
    al = ROLE_TABS[role] || null;
  if (al && !al.includes(state.activeTab)) state.activeTab = al[0];
  $("#nav").innerHTML =
    "<b>Outdoor Manager</b>" +
    TABS.filter((t) =>
      t[0] === "users"
        ? state.mode === "cloud" && state.currentUser && state.currentUser.role === "Owner" && !al
        : !al || al.includes(t[0]),
    )
      .map((t) => `<button class="${t[0] === state.activeTab ? "on" : ""}" data-tab="${t[0]}">${t[1]}</button>`)
      .join("") +
    (state.mode === "local" || (state.currentUser && state.currentUser.role === "Owner")
      ? `<select id="role" aria-label="View as" style="margin-left:auto;padding:4px;font-size:12px">${Object.keys(
          ROLE_TABS,
        )
          .map((r) => `<option${r === role ? " selected" : ""}>${r}</option>`)
          .join("")}</select>`
      : `<span style="margin-left:auto;color:#d8efe6;font-size:12px;align-self:center">${escapeHtml(state.currentUser ? state.currentUser.role : "")}</span>`) +
    `<input id="who" value="${escapeHtml(state.mode === "cloud" && state.currentUser ? state.currentUser.name : readLocal("om-name", ""))}" placeholder="Your name" aria-label="Your name" style="width:110px;padding:4px;font-size:12px">` +
    (state.mode === "cloud"
      ? `<button data-signout="1" title="${escapeHtml(state.currentUser ? state.currentUser.email : "")}">Sign out</button>`
      : "");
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
  $("#main").innerHTML = w + renderView(calc());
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
  return `<div class="warn">Data from the old browser-only version was found in this browser (${(state.localData.E || []).length} records, ${Object.keys(state.localData.CL || {}).length} clients). <button class="btn" data-implocal="1" style="padding:4px 10px">Import into the shared database</button> <button class="lk" data-impskip="1">Dismiss</button></div>`;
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
