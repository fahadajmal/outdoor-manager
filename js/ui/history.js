/** Owner's change history: what changed (old -> new) and the full contents of deleted records. */
import { OMB } from "../backend/index.js";
import { ENTRY_TYPES, CLIENT_SCHEMA, SETTINGS_SCHEMA } from "../backend/record-schema.js";
import { siteName } from "../core/sites.js";
import { state } from "../state.js";
import { escapeHtml as e } from "../utils/format.js";

const TABLE_LABEL = { ...Object.fromEntries(Object.values(ENTRY_TYPES).map((d) => [d.table, d.label])), clients: "client", settings: "settings" };
const COLUMN_LABEL = (() => {
  const o = {};
  [...Object.values(ENTRY_TYPES), CLIENT_SCHEMA, SETTINGS_SCHEMA].forEach((d) => d.fields.forEach((f) => (o[f[1]] = f[1].replace(/_/g, " "))));
  return o;
})();
const val = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
const short = (s, n = 140) => (s.length > n ? s.slice(0, n) + "…" : s);

function rowName(r) {
  const o = r.old_row || {},
    c = r.changes || {};
  const pick = (k) => o[k] ?? (c[k] && (c[k].new ?? c[k].old));
  const site = pick("site_id");
  return [site ? siteName(site) : "", pick("client_name") || pick("name") || pick("party") || pick("category") || ""].filter(Boolean).join(", ");
}

function changeCell(r) {
  if (r.op === "DELETE") {
    const o = r.old_row || {};
    const fields = Object.entries(o)
      .filter(([k, v]) => k !== "id" && k !== "extra" && v !== null && v !== "")
      .concat(Object.entries(o.extra || {}).map(([k, v]) => ["extra." + k, v]));
    return `<details><summary><b>Deleted</b> (${fields.length} fields)</summary><dl class="kv">${fields.map(([k, v]) => `<dt>${e(COLUMN_LABEL[k] || k)}</dt><dd>${e(short(val(v), 400))}</dd>`).join("")}</dl></details>`;
  }
  return Object.entries(r.changes || {})
    .map(([k, d]) => `<div><b>${e(COLUMN_LABEL[k] || k)}</b>: <s>${e(short(val(d.old)))}</s> → ${e(short(val(d.new)))}</div>`)
    .join("");
}

export function changeHistoryView() {
  if (!isOwner()) return "";
  if (!state.caps.audit)
    return `<section><h2>Change history</h2><p class="note">Field-by-field history (old → new) and the contents of deleted records are kept by the database after the upgrade <code>20261209000000_round2.sql</code> is applied. Until then the activity log above records old → new values and deleted record fields in its text.</p></section>`;
  if (state.audit === null && !state.auditStatus) load();
  const rows = (state.audit || [])
    .map(
      (r) =>
        `<tr><td>${e(new Date(r.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }))}</td><td>${e(r.actor_name || "—")}</td><td>${e(TABLE_LABEL[r.table_name] || r.table_name)}${rowName(r) ? "<br><small class='note'>" + e(rowName(r)) + "</small>" : ""}</td><td>${r.op === "DELETE" ? "Deleted" : "Changed"}</td><td class="chg">${changeCell(r)}</td></tr>`,
    )
    .join("");
  return `<section id="om-history"><h2>Change history</h2><p class="note">Only the Owner sees this. Every change made in the app or through the API is recorded by the database: old → new for each field, and every field of a deleted record.</p><div class="f noprint"><button type="button" class="btn-ghost" data-omaud="1">Refresh</button><span class="note">${e(state.auditStatus)}</span></div><div class="sc"><table style="min-width:900px"><thead><tr><th>When</th><th>Who</th><th>Record</th><th>Action</th><th>What changed</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="note">' + (state.audit ? "No changes recorded yet." : "Loading…") + "</td></tr>"}</tbody></table></div></section>`;
}

const isOwner = () => !!(state.currentUser && state.currentUser.role === "Owner");

async function load() {
  state.auditStatus = "Loading…";
  try {
    state.audit = await OMB.auditList(200);
    state.auditStatus = state.audit.length >= 200 ? "Latest 200 changes." : "";
  } catch (err) {
    state.audit = [];
    state.auditStatus = "Could not load the history: " + (err.message || err);
  }
  const { render } = await import("./render.js");
  render();
}
