/** Every change to data goes through here: add / update / delete records, settings, clients, activity log. */
import { today } from "../core/calendar.js";
import { can } from "../core/roles.js";
import { hasBookingClash, siteById, siteName } from "../core/sites.js";
import { state } from "../state.js";
import { render } from "../ui/render.js";
import { $, readLocal } from "../utils/dom.js";
import { clientIdFor } from "../backend/record-schema.js";
import { validateRecord, validateSettings } from "../core/validate.js";
import { bookingSpan, clashMessage, findClash, isDate, monthsFromDates } from "../core/bookings.js";

const LABEL = { s: "site", b: "booking", h: "hold", q: "quote", y: "payment", x: "expense", r: "receivable", i: "invoice payment", p: "field proof", k: "permit", v: "vendor contract", z: "rent payment", w: "work order" };
const show = (v) => (v === undefined || v === null || v === "" ? "-" : typeof v === "object" ? JSON.stringify(v) : String(v));
const recordName = (q) =>
  (LABEL[q.t] || "record") + " " + [q.s ? siteName(q.s) : "", q.cl || q.cat || q.n || q.party || ""].filter(Boolean).join(" ");
const SKIP = ["id", "t", "uid"];
/** Every field of a record, for the activity log when the database keeps no change history. */
const recordDetail = (q) =>
  Object.entries(q)
    .filter(([k, v]) => !SKIP.includes(k) && v !== "" && v !== undefined && v !== null)
    .map(([k, v]) => k + "=" + show(v))
    .join(", ")
    .slice(0, 600);

/** Booking periods may not overlap (same rule as the database trigger). */
function bookingClash(o, exceptId) {
  if (o.t !== "b") return "";
  const c = findClash(o.s, bookingSpan(o), exceptId);
  return c ? "Not saved: " + clashMessage(siteName(o.s), c) : "";
}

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
  // an old record that already had the same problem stays editable (same rule as the database)
  const v = validateRecord(n),
    bad = (v && v !== validateRecord(q) ? v : "") || (keys.some((k) => ["s", "m", "n", "sd", "ed"].includes(k)) ? bookingClash(n, q.id) : "");
  if (bad) {
    showWarning(bad);
    return false;
  }
  delete n.id;
  if (state.db) {
    try {
      await state.db.collection("entries").doc(q.id).set(n);
      staleHistory();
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
  const bad = validateRecord(o) || bookingClash(o);
  if (bad) {
    showWarning(bad);
    return false;
  }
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
      staleHistory();
    } catch (e) {
      return false;
    }
  } else {
    state.entries = state.entries.filter((x) => x.id !== id);
    render();
  }
  // the database change history keeps the whole deleted row for the Owner; without it the log keeps the fields
  if (log && dr) logActivity("Deleted " + recordName(dr) + (state.caps.audit ? "" : " (" + recordDetail(dr) + ")"));
  return true;
}

function staleHistory() {
  if (state.caps.audit) {
    state.audit = null;
    state.auditStatus = "";
  }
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
    } catch (e) {
      /* the store already reported it; realtime puts the saved value back */
    }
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
  const bad = validateSettings(p);
  if (bad) return showWarning(bad);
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
  const before = (state.clients[n] && state.clients[n][fl]) || "-";
  state.clients[n] = { ...(state.clients[n] || {}), name: n, [fl]: val };
  if (state.db)
    try {
      await state.db.collection("clients").doc(clientIdFor(n)).set(state.clients[n]);
    } catch (e) {
      render();
      return;
    }
  logActivity("Client " + n + ": " + fl + (state.caps.audit ? "" : " " + before + " → " + (val || "-")));
  render();
}

export async function addRecord(t) {
  let o;
  if (t === "b") {
    const a = +$("#ba").value;
    if (!(a > 0) || a > 1e10) return showWarning("Enter a booking amount above 0 (PKR).");
    const bs = $("#bs").value,
      cl = $("#bc").value.trim(),
      ex = periodFields("#bsd", "#bed", "#bfoc");
    if (typeof ex === "string") return showWarning(ex);
    let bm = +$("#bm").value,
      bn = Math.floor(+$("#bn").value);
    if (ex.sd) ({ m: bm, n: bn } = monthsFromDates(ex.sd, ex.ed));
    if (!bs) return showWarning("Choose a site.");
    if (!cl) return showWarning("Enter the client's name.");
    if (!(bn >= 1)) return showWarning("Months must be at least 1.");
    if (bm < 0) return showWarning("Not added: the start date is before " + state.monthLabels[0] + ", the first month tracked.");
    if (bm + bn > 9)
      return showWarning(
        "Not added: the booking runs past " + state.monthLabels[8] + ", the last month tracked. Reduce the months.",
      );
    o = { t, s: bs, cl, m: bm, n: bn, a, ...ex, ...textFields({ ag: "#bag", br: "#bbr" }) };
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
    const ex = periodFields("#qsd", "#qed", "#qfoc");
    if (typeof ex === "string") return showWarning(ex);
    let m = state.packageDraft.m,
      n = state.packageDraft.n;
    if (ex.sd) ({ m, n } = monthsFromDates(ex.sd, ex.ed));
    o = {
      t,
      cl: $("#qc").value.trim() || "Prospect",
      ss: state.packageDraft.s.slice(),
      m,
      n,
      d: state.packageDraft.d,
      price: 0,
      st: "Quoted",
      dt: today,
      why: "",
      ...ex,
      ...textFields({ ag: "#qag", br: "#qbr" }),
    };
    // FOC days are free: the quoted price drops by the same share of the period
    o.price = Math.round(quoteListPrice(o) * (1 - (+o.d || 0) / 100) * (1 - focShareOf(o)));
    void pr;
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
  if (!(await addEntry(o))) return;
  logActivity("Added " + recordName(o));
}

/** Optional exact dates + FOC days from a form: {} | { sd, ed, foc? } | error sentence. */
export function periodFields(sdSel, edSel, focSel) {
  const sd = $(sdSel) ? $(sdSel).value : "",
    ed = $(edSel) ? $(edSel).value : "",
    fv = $(focSel) ? $(focSel).value.trim() : "";
  if (!sd && !ed) {
    if (fv === "" || +fv === 0) return {};
    if (!Number.isInteger(+fv) || +fv < 0) return "FOC days must be a whole number, 0 or more.";
    return { foc: +fv }; // counted against the booked months
  }
  if (!sd || !ed) return "Enter both a start and an end date, or neither.";
  if (!isDate(sd) || !isDate(ed)) return "Enter valid dates.";
  if (ed < sd) return "The end date is before the start date.";
  const o = { sd, ed };
  if (fv !== "") {
    const f = +fv;
    if (!Number.isInteger(f) || f < 0) return "FOC days must be a whole number, 0 or more.";
    if (f) o.foc = f;
  }
  return o;
}
const textFields = (map) =>
  Object.fromEntries(
    Object.entries(map)
      .map(([k, sel]) => [k, $(sel) ? $(sel).value.trim() : ""])
      .filter(([, v]) => v),
  );
const quoteListPrice = (q) => q.ss.reduce((a, id) => a + (state.settings.rates[id] ?? siteById(id).rate) * q.n, 0);
function focShareOf(q) {
  const sp = bookingSpan(q);
  if (!sp || !(+q.foc > 0)) return 0;
  const d = Math.round((new Date(sp.to + "T00:00:00") - new Date(sp.from + "T00:00:00")) / 864e5) + 1;
  return d > 0 ? Math.min(1, +q.foc / d) : 0;
}

/**
 * Move the first tracked month and keep every month-based record on its
 * calendar month (bookings, holds, quotes and expenses store a month position).
 * Returns an error sentence, or "" when done.
 */
export async function moveFirstMonth(newStart) {
  const bad = validateSettings({ start: newStart });
  if (bad) return bad;
  const cur = state.startYear + "-" + String(state.startMonth).padStart(2, "0");
  if (newStart === cur) return "";
  const delta = (+cur.slice(0, 4) - +newStart.slice(0, 4)) * 12 + (+cur.slice(5, 7) - +newStart.slice(5, 7));
  const moved = state.entries.filter((e) => ["b", "h", "q", "x"].includes(e.t) && Number.isInteger(+e.m));
  const out = moved.filter((e) => +e.m + delta < 0 || +e.m + delta + (e.t === "x" ? 1 : +e.n || 1) > 9);
  if (out.length)
    return (
      "Not changed: " +
      out.length +
      " record(s) would fall outside the new 9-month window (" +
      out
        .slice(0, 5)
        .map((e) => recordName(e))
        .join("; ") +
      (out.length > 5 ? "; ..." : "") +
      "). Move or delete them first."
    );
  await updateSettings({ start: newStart });
  // move the records furthest along first, so a moved booking never lands on one not yet moved
  moved.sort((a, b) => (delta > 0 ? b.m - a.m : a.m - b.m));
  for (const e of moved) {
    const q = state.entries.find((x) => x.id === e.id);
    if (q) await updateEntry(q, { m: +q.m + delta });
  }
  logActivity("Moved the first tracked month from " + cur + " to " + newStart + " (" + moved.length + " records kept on their months)");
  return "";
}
