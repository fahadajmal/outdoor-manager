/**
 * Outdoor Manager - Supabase backend.
 *
 *   OMB.boot()        sign-in flow; resolves { mode: 'cloud', me } or { mode: 'local' }
 *   OMB.db            Firestore-style data API over the typed tables (cloud-store.js)
 *   OMB.assets        photo uploads to the 'photos' storage bucket
 *   OMB.downloads     browser downloads (CSV / JSON)
 *   OMB.listProfiles / setRole / updateName   Users tab (Owner)
 *   OMB.importLocal   one-time import of the old browser-only data
 *
 * Needs vendor/supabase.min.js (window.supabase) and config.js (window.OM_CONFIG).
 */
import { authScreen, pendingScreen, hideAuthScreen } from "./auth-screens.js";
import { createCloudStore } from "./cloud-store.js";
import { dropEntryTypes, dropTaggedFields, taggedColumns, taggedTypes } from "./record-schema.js";
import { createPhotoStore, downloads } from "./files.js";

const CFG = window.OM_CONFIG || {};
const SUPABASE_URL = String(CFG.SUPABASE_URL || ""),
  SUPABASE_KEY = String(CFG.SUPABASE_ANON_KEY || "");
const configured =
  /^https?:\/\//i.test(SUPABASE_URL) &&
  SUPABASE_KEY.length > 20 &&
  !/YOUR_|PLACEHOLDER|example\.supabase/i.test(SUPABASE_URL + SUPABASE_KEY);
const ROLES = ["Owner", "Sales", "Field", "Accounts"];

let sb = null,
  me = null,
  store = null;

/** Shows a message in the app's warning bar. */
function report(msg) {
  try {
    window.dispatchEvent(new CustomEvent("omb-error", { detail: String(msg) }));
  } catch (e) {
    /* ignore */
  }
}
/** Connection status line ('' clears it). */
function status(msg) {
  try {
    window.dispatchEvent(new CustomEvent("omb-status", { detail: String(msg) }));
  } catch (e) {
    /* ignore */
  }
}

async function loadProfile() {
  const r = await sb.auth.getUser();
  const user = r && r.data && r.data.user;
  if (!user) return null;
  for (let i = 0; i < 4; i++) {
    // the signup trigger may take a moment
    const p = await sb.from("profiles").select("id,email,name,role").eq("id", user.id).maybeSingle();
    if (p.data) return p.data;
    await new Promise((ok) => setTimeout(ok, 400));
  }
  return null;
}

async function signOut() {
  try {
    await sb.auth.signOut();
  } catch (e) {
    /* ignore */
  }
  location.reload();
}

async function boot() {
  if (!configured) {
    await authScreen({ sb: null, configured }); // only resolves through "Use offline"
    hideAuthScreen();
    return { mode: "local" };
  }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  let recovery = /type=recovery/.test(location.hash);
  sb.auth.onAuthStateChange((ev) => {
    if (ev === "PASSWORD_RECOVERY") recovery = true;
    if (ev === "SIGNED_OUT" && me) location.reload();
  });
  let session = (await sb.auth.getSession()).data.session;
  if (recovery && session) {
    await authScreen({ sb, configured, recovery: true });
    session = (await sb.auth.getSession()).data.session;
  }
  if (!session) session = (await authScreen({ sb, configured })).session;
  let profile = await loadProfile();
  if (!profile) {
    await sb.auth.signOut();
    throw new Error("Your account has no profile yet. Run supabase/schema.sql, then sign up again.");
  }
  if (!ROLES.includes(profile.role)) {
    profile = await pendingScreen({ profile, loadProfile, isApproved: (p) => ROLES.includes(p.role), signOut });
  }
  hideAuthScreen();
  me = {
    id: profile.id,
    email: profile.email,
    name: profile.name || (profile.email || "").split("@")[0],
    role: profile.role,
  };
  // Columns from a newer migration may not exist yet: use them only when they do.
  OMB.caps = {};
  // only "column / table does not exist" means the upgrade is missing; other errors surface later as usual
  const isMissing = (r) =>
    !!r.error && (["42703", "42P01", "PGRST205", "PGRST204"].includes(r.error.code) || /does not exist|could not find/i.test(r.error.message || ""));
  for (const [table, cols] of Object.entries(taggedColumns("features"))) {
    const missing = isMissing(await sb.from(table).select(cols.join(",")).limit(1));
    OMB.caps[table] = !missing;
    if (missing) dropTaggedFields("features", table);
  }
  // round 2 (20261209000000_round2.sql): new columns, change history, invoice numbers
  let round2 = true;
  for (const [table, cols] of Object.entries(taggedColumns("round2"))) {
    if (isMissing(await sb.from(table).select(cols.join(",")).limit(1))) {
      round2 = false;
      dropTaggedFields("round2", table); // values then travel in "extra" and move into the columns when the migration runs
    }
  }
  OMB.caps.round2 = round2;
  OMB.caps.audit = !isMissing(await sb.from("audit_log").select("id").limit(1));
  OMB.caps.invoices = !isMissing(await sb.from("invoice_numbers").select("invoice_key").limit(1));
  // round 3 (20261210000000_round3.sql): permits, vendor contracts, rent payments, work orders
  let round3 = true;
  for (const [, d] of taggedTypes("round3"))
    if (isMissing(await sb.from(d.table).select("id").limit(1))) {
      round3 = false;
      break;
    }
  OMB.caps.round3 = round3;
  if (!round3) dropEntryTypes("round3"); // the tabs and their reminders are hidden
  store = createCloudStore(sb, { report, status });
  OMB.db = store.db;
  await store.loadAll();
  store.startRealtime();
  return { mode: "cloud", me };
}

/** Change history (Owner only; RLS returns nothing to other roles). */
async function auditList(limit = 200) {
  const r = await sb.from("audit_log").select("*").order("at", { ascending: false }).limit(limit);
  if (r.error) throw r.error;
  return r.data;
}
/** Issued invoice numbers: key '<site id>|YYYY-MM' -> number. */
async function invoiceNumbers() {
  const r = await sb.from("invoice_numbers").select("invoice_key,invoice_no").limit(10000);
  if (r.error) throw r.error;
  return Object.fromEntries(r.data.map((x) => [x.invoice_key, x.invoice_no]));
}
async function assignInvoiceNumbers(keys) {
  const r = await sb.rpc("om_assign_invoice_numbers", { p_keys: keys });
  if (r.error) throw r.error;
  return Object.fromEntries(r.data.map((x) => [x.invoice_key, x.invoice_no]));
}

/** Field users for the work-order assignee picker (Owner / Sales; round 3). */
async function fieldUsers() {
  const r = await sb.rpc("om_field_users");
  if (r.error) throw r.error;
  return r.data || [];
}

async function listProfiles() {
  const r = await sb.from("profiles").select("id,email,name,role,created_at").order("created_at", { ascending: true });
  if (r.error) throw r.error;
  return r.data;
}
async function setRole(id, role) {
  const r = await sb.from("profiles").update({ role }).eq("id", id).select("id,role");
  if (r.error) throw r.error;
  if (!r.data.length || r.data[0].role !== role) throw new Error("not permitted");
}
async function updateName(name) {
  if (!me || !sb) return;
  me.name = name || me.name;
  await sb.from("profiles").update({ name }).eq("id", me.id);
}

export const OMB = {
  configured,
  ROLES,
  boot,
  db: null,
  assets: createPhotoStore(
    () => sb,
    () => me,
    report,
  ),
  downloads,
  signOut,
  listProfiles,
  setRole,
  updateName,
  importLocal: (local) => store.importLocal(local),
  auditList,
  invoiceNumbers,
  assignInvoiceNumbers,
  fieldUsers,
};
