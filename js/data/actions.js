/** Every change to data goes through here: add / update / delete records, settings, clients, activity log. */
import { today } from "../core/calendar.js";
import { can } from "../core/roles.js";
import { hasBookingClash, siteById, siteName } from "../core/sites.js";
import { state } from "../state.js";
import { render } from "../ui/render.js";
import { $, readLocal } from "../utils/dom.js";
import { clientIdFor } from "../backend/record-schema.js";

const LABEL = { s: "site", b: "booking", h: "hold", q: "quote", y: "payment", x: "expense", r: "receivable", i: "invoice payment", p: "field proof" };
const show = (v) => (v === undefined || v === null || v === "" ? "-" : typeof v === "object" ? JSON.stringify(v) : String(v));
const recordName = (q) =>
  (LABEL[q.t] || "record") + " " + [q.s ? siteName(q.s) : "", q.cl || q.cat || q.n || q.party || ""].filter(Boolean).join(" ");

/*
 * Whether a record lives in the database is decided by the mode (state.db),
 * never by its id. Ids are whatever the database or a restored backup gave
 * them (an id restored from an offline backup starts with "loc_"), and a
 * failed cloud write never becomes a local-only record.
 */
export async function updateEntry(q, p) {
  const keys = Object.keys(p).filter((k) => JSON.stringify(q[k]) !== JSON.stringify(p[k]));
  if (!keys.length) return true;
  const before = Object.fromEntries(keys.map((k) => [k, q[k]]));
  const n = { ...q, ...p };
  delete n.id;
  if (state.db) {
    try {
      await state.db.collection("entries").doc(q.id).set(n);
    } catch (e) {
      return false;
    }
  } else {
    Object.assign(q, p);
    render();
  }
  // With the audit trail installed the database keeps old -> new for the Owner;
  // the shared activity log then only names the fields.
  logActivity(
    "Changed " +
      recordName(q) +
      ": " +
      (state.caps.audit
        ? keys.join(", ")
        : keys.map((k) => k + " " + show(before[k]) + " → " + show(p[k])).join("; ")),
  );
  return true;
}

export async function addEntry(o) {
  if (state.db) {
    try {
      await state.db.collection("entries").add(o);
      return true;
    } catch (e) {
      return false;
    }
  }
  state.entries.push({ ...o, id: "loc_" + Date.now() + Math.random().toString(36).slice(2, 7) });
  render();
  return true;
}

export async function deleteEntry(id, { log = true } = {}) {
  const dr = state.entries.find((x) => x.id === id);
  if (state.db) {
    try {
      await state.db.collection("entries").doc(id).delete();
    } catch (e) {
      return false;
    }
  } else {
    state.entries = state.entries.filter((x) => x.id !== id);
    render();
  }
  if (log && dr) logActivity("Deleted " + recordName(dr) + (dr.a != null ? " " + Math.round(dr.a).toLocaleString("en-US") : ""));
  return true;
}

export function confirmArmed(k) {
  if (state.armedKey === k && Date.now() - state.armedAt < 8000) {
    state.armedKey = null;
    return true;
  }
  state.armedKey = k;
  state.armedAt = Date.now();
  return false;
}

export function showWarning(m) {
  state.warning = m;
  render();
}

export function logActivity(w) {
  addEntry({
    t: "l",
    who: (state.currentUser && state.currentUser.name) || readLocal("om-name", "Someone"),
    uid: (state.currentUser && state.currentUser.id) || null,
    what: w,
    at: new Date().toISOString(),
  });
}

export async function saveClientRecord(n, o) {
  state.clients[n] = { ...(state.clients[n] || {}), ...o, name: n };
  if (state.db)
    try {
      await state.db.collection("clients").doc(clientIdFor(n)).set(state.clients[n]);
    } catch (e) {}
  render();
}

async function commitChange(a, what, ref, data, diff) {
  if (!can(a)) {
    alert("Not permitted: " + a + " " + what);
    return false;
  }
  if (state.db && ref)
    try {
      if (a === "delete") await ref.delete();
      else await ref.set(data);
    } catch (e) {
      return false;
    }
  logActivity(a[0].toUpperCase() + a.slice(1) + " " + what + (diff ? ": " + String(diff).slice(0, 300) : ""));
  return true;
}

export async function updateSettings(p) {
  const old = state.settings,
    nx = { ...state.settings, ...p };
  if (Object.keys(p).every((k) => JSON.stringify(old[k]) === JSON.stringify(p[k]))) return;
  const d = Object.keys(p)
    .map((k) => k + " " + (JSON.stringify(old[k]) ?? "-") + " → " + JSON.stringify(p[k]))
    .join("; ");
  state.settings = nx;
  render();
  if (!(await commitChange("update", "settings", state.db && state.db.doc("settings/cfg"), nx, d))) {
    state.settings = old;
    render();
  }
}

export async function saveClientField(n, fl, val) {
  logActivity(
    "Client " + n + ": " + fl + " " + ((state.clients[n] && state.clients[n][fl]) || "-") + " → " + (val || "-"),
  );
  state.clients[n] = { ...(state.clients[n] || {}), name: n, [fl]: val };
  if (state.db)
    try {
      await state.db.collection("clients").doc(clientIdFor(n)).set(state.clients[n]);
    } catch (e) {}
  render();
}

export async function addRecord(t) {
  let o;
  if (t === "b") {
    const a = +$("#ba").value;
    if (!(a > 0) || a > 1e10) return showWarning("Enter a booking amount above 0 (PKR).");
    const bs = $("#bs").value,
      bm = +$("#bm").value,
      bn = Math.max(1, Math.min(9, Math.floor(+$("#bn").value) || 1));
    if (bm + bn > 9)
      return showWarning(
        "Not added: the booking runs past " + state.monthLabels[8] + ", the last month tracked. Reduce the months.",
      );
    if (hasBookingClash(bs, bm, bn))
      return showWarning("Not added: " + siteName(bs) + " is already booked in those months.");
    o = { t, s: bs, cl: $("#bc").value.trim() || "Client", m: bm, n: bn, a };
  } else if (t === "r") {
    const a = +$("#ram").value,
      pt = $("#rpty").value.trim();
    if (!(a > 0) || !pt) return showWarning("Enter the party name and an amount above 0.");
    o = {
      t,
      party: pt,
      brand: $("#rbr").value.trim(),
      desc: "",
      inv: $("#rin").value.trim(),
      end: $("#rdt").value || today,
      amt: a,
      gst: "",
      status: "Invoiced",
      rec: 0,
    };
  } else if (t === "h") {
    const hs = $("#hs").value,
      hm = +$("#hm").value,
      hn = Math.max(1, Math.min(9, Math.floor(+$("#hn").value) || 1));
    if (hm + hn > 9)
      return showWarning("Hold not added: it runs past " + state.monthLabels[8] + ", the last month tracked.");
    if (hasBookingClash(hs, hm, hn))
      return showWarning("Hold not added: " + siteName(hs) + " is already booked in those months.");
    o = { t, s: hs, cl: $("#hc").value.trim() || "Prospect", m: hm, n: hn, exp: $("#he").value || today };
  } else if (t === "y") {
    const a = +$("#ya").value,
      d = $("#yd").value;
    if (!(a > 0) || !d) return showWarning("Enter a payment amount above 0 and a due date.");
    o = { t, s: $("#ys").value, cat: $("#yc").value, due: d, a, paid: false };
  } else if (t === "q") {
    if (!state.packageDraft.s.length) return showWarning("Select at least one site for the quote.");
    if (state.packageDraft.m + state.packageDraft.n > 9)
      return showWarning("Quote not added: it runs past " + state.monthLabels[8] + ", the last month tracked.");
    const pr =
      state.packageDraft.s.reduce(
        (a, id) => a + (state.settings.rates[id] ?? siteById(id).rate) * state.packageDraft.n,
        0,
      ) *
      (1 - state.packageDraft.d / 100);
    o = {
      t,
      cl: $("#qc").value.trim() || "Prospect",
      ss: state.packageDraft.s.slice(),
      m: state.packageDraft.m,
      n: state.packageDraft.n,
      d: state.packageDraft.d,
      price: pr,
      st: "Quoted",
      dt: today,
      why: "",
    };
    state.activeTab = "pipe";
  } else if (t === "c") {
    const n = $("#cn").value.trim();
    if (n) saveClientField(n, "contact", "");
    return;
  } else if (t === "p") {
    const fi = $("#pf");
    let img = "";
    if (fi && fi.files[0] && state.assets) {
      try {
        img = (await state.assets.upload(fi.files[0])).url;
      } catch (e) {}
    }
    o = { t, s: $("#ps").value, d: $("#pd").value || today, sh: $("#psh").value, note: $("#pn").value.trim(), img };
  } else {
    const a = +$("#xa").value;
    if (!(a > 0)) return showWarning("Enter an expense amount above 0 (PKR).");
    o = { t, s: $("#xs").value, m: +$("#xm").value, cat: $("#xc").value, a };
  }
  state.warning = "";
  logActivity(
    "Added " +
      ({ b: "booking", x: "expense", p: "proof", q: "quote", h: "hold", y: "payment", r: "receivable" }[t] || t),
  );
  await addEntry(o);
}
