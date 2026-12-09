/** Backup and list exports as CSV (opens in Excel). The JSON backup stays the one to restore from. */
import { ENTRY_TYPES } from "../backend/record-schema.js";
import { state } from "../state.js";
import { toCsv } from "../utils/format.js";

const TYPE_NAME = Object.fromEntries(Object.entries(ENTRY_TYPES).map(([t, d]) => [t, d.label]));
const cell = (v) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : v);

/** Records of any types -> CSV with one column per field (union of keys). */
export function recordsCsv(recs, lead = []) {
  const keys = [...new Set(recs.flatMap((r) => Object.keys(r)))].filter((k) => !["t", "id", ...lead].includes(k)).sort();
  const head = ["record type", "id", ...lead, ...keys];
  return toCsv([head, ...recs.map((r) => [TYPE_NAME[r.t] || r.t || "", r.id || "", ...lead.map((k) => cell(r[k])), ...keys.map((k) => cell(r[k]))])]);
}

/** Everything in one CSV: every record, every client and the settings row. */
export function backupCsv() {
  const clients = Object.values(state.clients).map((c) => ({ ...c, t: "client", id: c.name }));
  const settings = [{ ...state.settings, t: "settings", id: "cfg" }];
  return recordsCsv([...state.entries, ...clients, ...settings]);
}
