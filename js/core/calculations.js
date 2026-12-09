/** Revenue, cost, cash, invoice, receivable and report calculations (no DOM). */
import { AGE_BUCKETS } from "../config/constants.js";
import { monthEnd, today } from "./calendar.js";
import { clientAt, rebuildSites, siteById } from "./sites.js";
import { state } from "../state.js";
import { escapeHtml, formatNumber, invoiceHash, ratio, signClass, sum } from "../utils/format.js";
import { billedMonthly } from "./bookings.js";

/** Calendar key of a tracked month: 'YYYY-MM'. */
export const monthKey = (m) => {
  const d = new Date(state.startYear, state.startMonth - 1 + m, 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
};
/** Key the database numbers invoices by: '<site id>|YYYY-MM' (survives a change of first month). */
export const invoiceKey = (sid, m) => sid + "|" + monthKey(m);

export function buildInvoices(k) {
  const now = new Date(today + "T00:00:00"),
    o = [],
    used = new Set(Object.values(state.invoiceNos || {}));
  k.rows.forEach((r) => {
    for (let m = 0; m < 9; m++) {
      const sub = r.V[m];
      if (sub <= 0) continue;
      const key = r.s.id + "-" + m,
        pd = state.entries.find((e) => e.t === "i" && e.k === key),
        due = new Date(state.startYear, state.startMonth - 1 + m + state.settings.lag, 1),
        iss = monthEnd(m) <= now,
        tax = (sub * state.settings.tax) / 100;
      o.push({
        key,
        m,
        s: r.s,
        cl: clientAt(r.s, m) || r.s.cl,
        sub,
        tax,
        tot: sub + tax,
        due,
        issued: iss,
        paid: !!pd,
        pid: pd && pd.id,
        st: pd ? "Paid" : !iss ? "Scheduled" : due < now ? "Overdue" : "Issued",
        nk: invoiceKey(r.s.id, m),
        no: state.invoiceNos[invoiceKey(r.s.id, m)] || "",
      });
    }
  });
  // No number from the database yet (upgrade not applied, or not issued yet): a provisional
  // number that is still unique on this screen (two sites can share a hash).
  o.forEach((x) => {
    if (x.no) return;
    let no = "INV-" + monthKey(x.m).slice(2, 4) + monthKey(x.m).slice(5, 7) + "-" + invoiceHash(x.s.id),
      i = 2;
    while (used.has(no)) no = no.replace(/(-\d+)?$/, "") + "-" + i++;
    used.add(no);
    x.no = no;
    x.prov = true;
  });
  return o;
}

export function bookedValueByClient() {
  const bv = {};
  state.sites.forEach((s) => {
    if (s.cl !== "-") bv[s.cl] = (bv[s.cl] || 0) + sum(s.v) * s.sh;
  });
  state.entries
    .filter((e) => e.t === "b")
    .forEach((e) => {
      const s = siteById(e.s);
      bv[e.cl] = (bv[e.cl] || 0) + billedMonthly(e) * Math.min(e.n, 9 - e.m) * s.sh;
    });
  return bv;
}

export function reportRows(w, k) {
  const L = buildInvoices(k),
    m9 = state.monthLabels.slice(0, 9),
    R = Math.round;
  if (w === "ar")
    return [
      [
        "Party",
        "Brand / campaign",
        "Invoice",
        "Display end",
        "Amount",
        "Received",
        "Outstanding",
        "Age (days)",
        "Bucket",
        "Status",
      ],
      ...receivableRows().map((x) => [
        x.e.party,
        x.e.brand || "",
        x.e.inv || "",
        x.e.end || "",
        Math.round(+x.e.amt || 0),
        Math.round(+x.e.rec || 0),
        Math.round(x.out),
        x.age,
        x.b,
        x.e.status || "Invoiced",
      ]),
    ];
  if (w === "pl")
    return [
      ["Month", ...m9, "Total"],
      ["Revenue", ...k.mrev.map(R), R(k.rev)],
      ["Operating cost", ...k.mcost.map(R), R(k.cost)],
      ["Net", ...k.mrev.map((v, i) => R(v - k.mcost[i])), R(k.rev - k.cost)],
    ];
  if (w === "site")
    return [
      ["Site", "Share", "Revenue", "Cost", "Net", "Occupancy"],
      ...k.rows.map((r) => [r.s.n, r.s.sh, R(r.rev), R(r.cost), R(r.net), r.occ == null ? "" : R(r.occ * 100) + "%"]),
    ];
  if (w === "inv")
    return [
      ["Invoice", "Month", "Site", "Client", "Amount", "Sales tax", "Total", "Due", "Status"],
      ...L.map((x) => [
        x.no,
        state.monthLabels[x.m],
        x.s.n,
        x.cl,
        R(x.sub),
        R(x.tax),
        R(x.tot),
        x.due.toLocaleDateString("en-CA"),
        x.st,
      ]),
    ];
  if (w === "tax")
    return [
      ["Month", "Taxable amount", "Sales tax @" + state.settings.tax + "%", "Total billed"],
      ...m9.map((m, i) => {
        const a = sum(L.filter((x) => x.m === i).map((x) => x.sub));
        return [m, R(a), R((a * state.settings.tax) / 100), R(a * (1 + state.settings.tax / 100))];
      }),
    ];
  return [
    ["Month", "Received", "Paid", "Net", "Cumulative"],
    ...state.monthLabels.map((m, i) => [m, R(k.rec[i]), R(k.paid[i]), R(k.rec[i] - k.paid[i]), R(k.cu[i])]),
  ];
}

export function rateCardMetrics(r) {
  const c = r.cost / r.s.sh / 9,
    list = r.rate,
    sold = r.V.filter((x) => x > 0).length,
    ach = sold ? r.rev / r.s.sh / sold : 0;
  return {
    c,
    list,
    floor: state.settings.tm < 100 ? c / (1 - state.settings.tm / 100) : null,
    ach,
    open: 9 - sold,
    disc: list && ach ? 1 - ach / list : null,
    vac: c * r.s.sh,
  };
}

export function groupRows(R, key, gap) {
  const m = {};
  R.forEach((r) => {
    const k = r.s[key] || "Not set",
      o = m[k] || (m[k] = { n: 0, rev: 0, net: 0, gap: 0 });
    o.n++;
    o.rev += r.rev;
    o.net += r.net;
    o.gap += gap(r);
  });
  return Object.entries(m)
    .map(
      ([n, o]) =>
        `<tr><td>${escapeHtml(n)}</td><td>${o.n}</td><td>${formatNumber(o.rev)}</td><td class="${signClass(o.net)}">${formatNumber(o.net)}</td><td>${formatNumber(o.gap)}</td></tr>`,
    )
    .join("");
}

const ageBucket = (a) => AGE_BUCKETS.find((b) => a <= b[1])[0];

export const receivablesAsOf = () => state.receivablesFilter.d || today;

export function receivableRows() {
  const now = new Date(receivablesAsOf() + "T00:00:00");
  return state.entries
    .filter((e) => e.t === "r")
    .map((e) => {
      const age = e.end ? Math.floor((now - new Date(e.end + "T00:00:00")) / 864e5) : 0,
        out = Math.max(0, (+e.amt || 0) - (+e.rec || 0)),
        inv = !/^po/i.test(e.status || "");
      return { e, age, out, inv, b: ageBucket(Math.max(0, age)), od: inv && age > state.settings.arT && out > 0 };
    });
}

export function calc() {
  rebuildSites();
  const lag = state.settings.lag,
    rec = Array(12).fill(0),
    paid = Array(12).fill(0);
  const rows = state.sites.map((s) => {
    const c = s.c.slice(),
      v = s.v.slice();
    state.entries
      .filter((e) => e.s === s.id && e.t === "x")
      .forEach((e) => {
        if (e.m >= 0 && e.m < 9) c[e.m] += +e.a;
      });
    let foc = 0;
    state.entries
      .filter((e) => e.s === s.id && e.t === "b")
      .forEach((e) => {
        foc += ((+e.a || 0) - billedMonthly(e)) * Math.max(0, Math.min(e.n, 9 - e.m)) * s.sh;
        for (let i = 0; i < e.n; i++) {
          const m = e.m + i;
          if (m < 9) v[m] += billedMonthly(e); // FOC days are occupied but not billed
        }
      });
    const C = c.map((x) => x * s.sh),
      V = v.map((x) => x * s.sh),
      rate = state.settings.rates[s.id] ?? s.rate;
    for (let t = 0; t < 9; t++) {
      paid[t] += C[t];
      if (t + lag < 12) rec[t + lag] += V[t];
    }
    const rev = sum(V),
      cost = sum(C);
    // occupancy counts FOC days as occupied (they are booked, just not billed)
    return { s, C, V, rate, rev, cost, net: rev - cost, foc, occ: ratio(rev + foc, rate * s.sh * 9) };
  });
  let cum = 0;
  const cu = rec.map((x, i) => (cum += x - paid[i]));
  const mrev = state.monthLabels.slice(0, 9).map((_, t) => sum(rows.map((r) => r.V[t]))),
    mcost = state.monthLabels.slice(0, 9).map((_, t) => sum(rows.map((r) => r.C[t])));
  const low = Math.min(...cu),
    be = cu.findIndex((x) => x >= 0),
    fr = rec.findIndex((x) => x > 0);
  return {
    rows,
    rec,
    paid,
    cu,
    mrev,
    mcost,
    rev: sum(rows.map((r) => r.rev)),
    cost: sum(rows.map((r) => r.cost)),
    peak: Math.max(0, -low),
    lowM: state.monthLabels[cu.indexOf(low)],
    be: be < 0 ? "Beyond Sep-27" : state.monthLabels[be],
    fr: fr < 0 ? "None" : state.monthLabels[fr],
  };
}
