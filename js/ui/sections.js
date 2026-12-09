/** Reusable page sections shown inside several tabs (holds, payments, receivables, reports...). */
import { AGE_BUCKETS, EXPENSE_CATEGORIES, costCategoriesBySite } from "../config/constants.js";
import { rateCardMetrics, receivableRows, receivablesAsOf } from "../core/calculations.js";
import { monthEnd, today } from "../core/calendar.js";
import { campaigns, clientAt, siteById, siteInfo, siteName, siteOf } from "../core/sites.js";
import { state } from "../state.js";
import { ef, monthOptions, siteOptions } from "./widgets.js";
import { escapeHtml, formatDate, formatMillions, formatNumber, signClass, sum } from "../utils/format.js";
import { pdfButtons } from "./round3.js";

export function campaignHistoryView() {
  const st = (c) =>
      c.b < state.currentMonthIndex ? "Completed" : c.a > state.currentMonthIndex ? "Scheduled" : "Live",
    all = campaigns().map((c) => ({ ...c, st: st(c) })),
    L = all.filter((c) => state.historyFilter === "all" || c.st === state.historyFilter),
    count = (x) => (x === "all" ? all.length : all.filter((c) => c.st === x).length);
  return `<section><h2>Campaign history</h2><div class="chips" role="group" aria-label="Filter campaigns">${["all", "Live", "Scheduled", "Completed"].map((x) => `<button class="chip${x === state.historyFilter ? " on" : ""}" data-hf="${x}" aria-pressed="${x === state.historyFilter}">${x === "all" ? "All" : x}<span class="cnt">${count(x)}</span></button>`).join("")}</div><div class="sc"><table><thead><tr><th>Site</th><th>Client</th><th>Period</th><th>Value (company share)</th><th>Status</th></tr></thead><tbody>${L.map((c) => `<tr><td>${escapeHtml(siteName(c.s))}</td><td>${escapeHtml(c.cl)}</td><td>${state.monthLabels[c.a]} to ${state.monthLabels[c.b]}</td><td>${formatNumber(c.v)}</td><td>${c.st}</td></tr>`).join("") || '<tr><td colspan="5" class="note">None.</td></tr>'}</tbody></table></div><p class="note">Built from the monthly bookings, so exact start and end dates are not tracked yet.</p></section>`;
}

export function packageBuilderView() {
  const rt = (s) => state.settings.rates[s.id] ?? s.rate,
    sel = state.sites.filter((s) => state.packageDraft.s.includes(s.id));
  const R = sel.map((s) => {
    let open = 0;
    for (let i = 0; i < state.packageDraft.n; i++) {
      const m = state.packageDraft.m + i;
      if (m >= 9 || !clientAt(s, m)) open++;
    }
    return { s, open, price: rt(s) * state.packageDraft.n, im: (siteInfo(s.id).imp || 0) * 30 * state.packageDraft.n };
  });
  const price = sum(R.map((r) => r.price)) * (1 - state.packageDraft.d / 100),
    im = sum(R.map((r) => r.im)),
    ok = R.length && R.every((r) => r.im);
  const rows = R.map(
    (r) =>
      `<tr><td>${escapeHtml(r.s.n)}</td><td>${r.open} of ${state.packageDraft.n}</td><td>${formatNumber(r.price)}</td><td>${r.im ? formatNumber(r.im) : "n/a"}</td></tr>`,
  ).join("");
  return `<section><h2>Package builder</h2><div class="f">${state.sites.map((s) => `<label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" data-pk="s" value="${s.id}"${state.packageDraft.s.includes(s.id) ? " checked" : ""}>${escapeHtml(s.n)}</label>`).join("")}</div><div class="f" style="margin-top:8px"><label>From<select data-pk="m">${state.monthLabels
    .slice(0, 9)
    .map((m, i) => `<option value="${i}"${i === state.packageDraft.m ? " selected" : ""}>${m}</option>`)
    .join(
      "",
    )}</select></label><label>Months<input data-pk="n" type="number" min="1" max="9" value="${state.packageDraft.n}" style="width:70px"></label><label>Discount %<input data-pk="d" type="number" min="0" max="90" value="${state.packageDraft.d}" style="width:80px"></label><label>Start date<input id="qsd" data-pk="sd" type="date" value="${escapeHtml(state.packageDraft.sd || "")}"></label><label>End date<input id="qed" data-pk="ed" type="date" value="${escapeHtml(state.packageDraft.ed || "")}"></label><label>FOC days<input id="qfoc" data-pk="foc" type="number" min="0" value="${state.packageDraft.foc || ""}" style="width:80px"></label></div>${R.length ? `<div class="sc"><table><thead><tr><th>Site</th><th>Open months</th><th>List price</th><th>Impressions</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>Package</td><td></td><td>${formatNumber(price)}</td><td>${ok ? formatNumber(im) : "n/a"}</td></tr></tfoot></table></div><div class="f"><label>Client<input id="qc" placeholder="Client or prospect"></label><label>Agency<input id="qag" data-pk="ag" value="${escapeHtml(state.packageDraft.ag || "")}" placeholder="optional"></label><label>Brand<input id="qbr" data-pk="br" value="${escapeHtml(state.packageDraft.br || "")}" placeholder="optional"></label><button class="btn" data-add="q">Save as quote</button></div><p class="note">Package price after discount is shown in the Package row. ${ok ? "Cost per 1,000 impressions: PKR " + formatNumber(price / (im / 1000)) + "." : "Enter daily impressions on Inventory to see cost per 1,000 impressions."} Prices use the full-site monthly rates on Inventory.</p>` : '<p class="note">Tick the sites to build a quote.</p>'}</section>`;
}

export function holdsView() {
  const H = state.entries.filter((e) => e.t === "h").sort((a, b) => a.exp.localeCompare(b.exp)),
    d7 = new Date(Date.now() + 7 * 864e5).toLocaleDateString("en-CA");
  return `<section><h2>Holds</h2><div class="f"><label>Site<select id="hs">${siteOptions()}</select></label><label>Client<input id="hc" placeholder="Prospect"></label><label>From<select id="hm">${monthOptions(9)}</select></label><label>Months<input id="hn" type="number" min="1" max="9" value="1" style="width:70px"></label><label>Hold until<input id="he" type="date" value="${d7}"></label><button class="btn" data-add="h">Place hold</button></div><div class="sc"><table><thead><tr><th>Site</th><th>Client</th><th>Period</th><th>Until</th><th>Status</th><th></th></tr></thead><tbody>${H.map((e) => `<tr><td>${escapeHtml(siteName(e.s))}</td><td>${ef(e, "cl", { w: 130, label: "Client", req: true })}</td><td>${state.monthLabels[e.m]}, ${e.n} mo</td><td>${ef(e, "exp", { k: "date", label: "Hold until" })}</td><td class="${e.exp < today ? "neg" : ""}">${e.exp < today ? "Expired" : "Active"}</td><td><button class="x" data-del="${e.id}" aria-label="Delete hold">✕</button></td></tr>`).join("") || '<tr><td colspan="6" class="note">No holds.</td></tr>'}</tbody></table></div><p class="note">An active hold shows in the grid above and lapses on its date.</p></section>`;
}

export function paymentsView() {
  const now = new Date(today + "T00:00:00"),
    Y = state.entries.filter((e) => e.t === "y").sort((a, b) => a.due.localeCompare(b.due)),
    dl = (d) => Math.round((new Date(d + "T00:00:00") - now) / 864e5);
  const d30 = sum(Y.filter((e) => !e.paid && dl(e.due) <= 30).map((e) => e.a * siteById(e.s).sh));
  const rows =
    Y.map((e) => {
      const d = dl(e.due);
      return `<tr><td>${ef(e, "due", { k: "date", label: "Due date", req: true })}</td><td>${escapeHtml(siteName(e.s))}</td><td>${escapeHtml(e.cat)}</td><td>${ef(e, "a", { k: "num", w: 110, label: "Amount", req: true, min: 0 })}</td><td class="${e.paid ? "pos" : d < 0 ? "neg" : ""}">${e.paid ? "Paid" : d < 0 ? "Overdue " + -d + "d" : "Due in " + d + "d"}</td><td><button class="lk" data-yp="${e.id}">${e.paid ? "Undo" : "Mark paid"}</button><button class="x" data-del="${e.id}" aria-label="Delete payment">✕</button></td></tr>`;
    }).join("") || '<tr><td colspan="6" class="note">No payments scheduled.</td></tr>';
  return `<section><h2>Payment schedule</h2><div class="f"><label>Site<select id="ys">${siteOptions()}</select></label><label>Category<select id="yc">${EXPENSE_CATEGORIES.map((c) => `<option>${c}</option>`).join("")}</select></label><label>Due date<input id="yd" type="date" value="${today}"></label><label>Amount (full site, PKR)<input id="ya" type="number" min="0" step="1000"></label><button class="btn" data-add="y">Schedule payment</button></div><p class="note">Due in the next 30 days (your share): <b>${formatNumber(d30)}</b>. Use this for rent, tax and PR paid in advance. It does not change the profit figures; it shows when cash actually leaves.</p><div class="sc"><table><thead><tr><th>Due</th><th>Site</th><th>Category</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

export function pricingIntelligenceView(k) {
  const ar = (s) => {
      const m = s.sz.match(/(\d+)\s*x\s*(\d+)/i);
      return m ? m[1] * m[2] : 0;
    },
    P = k.rows.map((r) => ({ r, a: ar(r.s), q: rateCardMetrics(r) })).filter((x) => x.a && x.q.list);
  const so = P.map((x) => x.q.list / x.a).sort((a, b) => a - b),
    med = so.length ? so[Math.floor(so.length / 2)] : 0,
    cl = {};
  k.rows.forEach((r) => {
    const q = rateCardMetrics(r);
    if (q.disc != null && r.s.cl !== "-") {
      const o = cl[r.s.cl] || (cl[r.s.cl] = { w: 0, d: 0 });
      o.w += r.rev;
      o.d += q.disc * r.rev;
    }
  });
  const a = P.map(
    (x) =>
      `<tr><td>${escapeHtml(x.r.s.n)}</td><td>${formatNumber(x.q.list / x.a)}</td><td class="${x.q.list / x.a < med ? "neg" : "pos"}">${med ? Math.round((x.q.list / x.a / med - 1) * 100) + "%" : "-"}</td><td>${x.q.ach ? formatNumber(x.q.ach / x.a) : "-"}</td></tr>`,
  ).join("");
  const c = Object.entries(cl)
    .map(([n, o]) => `<tr><td>${escapeHtml(n)}</td><td>${o.w ? Math.round((o.d / o.w) * 100) + "%" : "-"}</td></tr>`)
    .join("");
  return `<section class="noprint"><h2>Pricing intelligence</h2><div class="sc"><table><thead><tr><th>Site</th><th>List rate / sq ft / month</th><th>Against median</th><th>Achieved / sq ft / month</th></tr></thead><tbody>${a}</tbody></table></div><p class="note">Sites priced below the median per square foot may be underpriced; compare with their audience before raising rates.</p><div class="sc"><table><thead><tr><th>Client</th><th>Average discount vs list</th></tr></thead><tbody>${c || '<tr><td colspan="2" class="note">No discounts to show.</td></tr>'}</tbody></table></div></section>`;
}

export function costBreakdownView(k) {
  const cats = {},
    ex = {};
  k.rows.forEach((r) =>
    Object.entries(costCategoriesBySite[r.s.id] || {}).forEach(([n, v]) => (cats[n] = (cats[n] || 0) + v * r.s.sh)),
  );
  state.entries.filter((e) => e.t === "x").forEach((e) => (ex[e.cat] = (ex[e.cat] || 0) + e.a * siteById(e.s).sh));
  const names = [...new Set([...Object.keys(cats), ...Object.keys(ex)])],
    pc = (x, b) => (b ? Math.round((x / b) * 100) + "%" : "-");
  const c1 = names
    .map(
      (n) =>
        `<tr><td>${escapeHtml(n)}</td><td>${formatNumber(cats[n] || 0)}</td><td>${formatNumber(ex[n] || 0)}</td><td>${pc(ex[n] || 0, cats[n] || 0)}</td></tr>`,
    )
    .join("");
  const c2 = k.rows
    .map((r) => {
      const b = sum(r.s.c) * r.s.sh,
        x = r.cost - b;
      return `<tr><td>${escapeHtml(r.s.n)}</td><td>${formatNumber(b)}</td><td>${formatNumber(x)}</td><td>${pc(x, b)}</td></tr>`;
    })
    .join("");
  const jv = k.rows
    .filter((r) => r.s.sh < 1)
    .map((r) => {
      const p = 1 - r.s.sh,
        rv = (r.rev / r.s.sh) * p,
        cs = (r.cost / r.s.sh) * p;
      return `<tr><td>${escapeHtml(r.s.n)}</td><td>${Math.round(p * 100)}%</td><td>${formatNumber(rv)}</td><td>${formatNumber(cs)}</td><td class="${signClass(rv - cs)}">${formatNumber(rv - cs)}</td></tr>`;
    })
    .join("");
  return `<section><h2>Cost by category (company share)</h2><div class="sc"><table><thead><tr><th>Category</th><th>Budget (sheets)</th><th>Extra logged</th><th>Over budget</th></tr></thead><tbody>${c1}</tbody></table></div><div class="sc" style="margin-top:10px"><table><thead><tr><th>Site</th><th>Budget (sheets)</th><th>Extra logged</th><th>Over budget</th></tr></thead><tbody>${c2}</tbody></table></div><p class="note">Budget is the cost in your expense sheets. Extra is whatever you log on the Expenses tab. Categories cover the original sheets only.</p></section>
  <section><h2>Joint-venture partner statements</h2><div class="sc"><table><thead><tr><th>Site</th><th>Partner share</th><th>Partner revenue</th><th>Partner cost</th><th>Partner net</th></tr></thead><tbody>${jv || '<tr><td colspan="5" class="note">No joint-venture sites.</td></tr>'}</tbody></table></div><p class="note">Partner share is the part of full-site revenue and cost that is not yours. Check amounts against your joint-venture agreements.</p></section>`;
}

export function campaignReportView() {
  if (!state.reportClient) return "";
  const cs = campaigns().filter((c) => c.cl === state.reportClient),
    pr = state.entries.filter((e) => e.t === "p"),
    mi2 = (d) => (+d.slice(0, 4) - state.startYear) * 12 + (+d.slice(5, 7) - state.startMonth);
  const rows = cs.map((c) => {
    const ps = pr.filter((e) => e.s === c.s && mi2(e.d) >= c.a && mi2(e.d) <= c.b);
    return { c, ps, first: ps.map((e) => e.d).sort()[0], im: (siteInfo(c.s).imp || 0) * 30 * (c.b - c.a + 1) };
  });
  const ph = rows.flatMap((r) => r.ps.filter((e) => e.img)).slice(0, 12);
  return `<section class="inv"><h2>Campaign report: ${escapeHtml(state.reportClient)}</h2><div class="note">${escapeHtml(state.settings.co || "Your company")}, ${formatDate(new Date(today + "T00:00:00"))}</div><div class="sc"><table><thead><tr><th>Site</th><th>Period</th><th>Posted (first proof)</th><th>Proof logs (day / night)</th><th>Est. impressions</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${escapeHtml(siteName(r.c.s))}</td><td>${state.monthLabels[r.c.a]} to ${state.monthLabels[r.c.b]}</td><td>${r.first || "-"}</td><td>${r.ps.filter((e) => e.sh === "Day").length} / ${r.ps.filter((e) => e.sh === "Night").length}</td><td>${r.im ? formatNumber(r.im) + " (" + (siteInfo(r.c.s).src || "Estimate").toLowerCase() + ")" : "-"}</td></tr>`).join("") || '<tr><td colspan="5" class="note">No campaigns.</td></tr>'}</tbody></table></div>${ph.length ? `<div class="f">${ph.map((e) => `<img class="th" style="width:90px;height:90px;margin:0" src="${escapeHtml(e.img)}" alt="Proof ${escapeHtml(e.d)}">`).join("")}</div>` : '<p class="note">No proof photos logged for these campaigns.</p>'}<div class="f noprint">${state.entries.some((x) => x.t === "b" && x.cl === state.reportClient) ? pdfButtons("proofc:" + state.reportClient, "Proof report PDF") : ""}<button class="btn" data-print="1">Print</button><button class="btn" data-close="1" style="background:var(--mut)">Close</button></div></section>`;
}

export function activityLogView() {
  const L = state.entries
    .filter((e) => e.t === "l")
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
    .slice(0, 40);
  return `<section><h2>Activity log</h2><div class="sc"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${L.map((e) => `<tr><td>${escapeHtml(String(e.at || "").slice(0, 16).replace("T", " "))}</td><td>${escapeHtml(e.who)}</td><td style="text-align:left">${escapeHtml(e.what)}</td></tr>`).join("") || '<tr><td colspan="3" class="note">Nothing logged yet.</td></tr>'}</tbody></table></div><p class="note">Names are typed in the top bar by each person, so they are not verified. The View as selector only changes what a person sees; use the page's sharing settings to control who can change data.</p></section>`;
}

export function receivablesView() {
  const R0 = receivableRows(),
    R = R0.filter((x) => !state.receivablesFilter.p || x.e.party === state.receivablesFilter.p),
    I = R.filter((x) => x.inv && x.out > 0),
    NI = R.filter((x) => !x.inv && x.out > 0);
  const tot = sum(I.map((x) => x.out)),
    od = sum(I.filter((x) => x.od).map((x) => x.out)),
    old = sum(I.filter((x) => x.b === "120+").map((x) => x.out)),
    ni = sum(NI.map((x) => x.out));
  const parties = [...new Set(R0.map((x) => x.e.party))].sort();
  const rem = (p, xs) => {
    let d = ((state.clients[p] || {}).phone || "").replace(/\D/g, "");
    const o = xs.filter((x) => x.od);
    if (!o.length) return "";
    if (!d) return '<span class="note">Add phone in Clients</span>';
    if (d[0] === "0") d = "92" + d.slice(1);
    const msg =
      `Dear ${p}, a reminder from ${state.settings.co || "our team"}: these invoices are overdue: ` +
      o.map((x) => `${x.e.inv || x.e.brand || "invoice"} PKR ${formatNumber(x.out)} (${x.age} days)`).join("; ") +
      `. Total PKR ${formatNumber(sum(o.map((x) => x.out)))}. Please confirm the payment date.`;
    return `<a class="lk" target="_blank" rel="noopener" href="https://wa.me/${d}?text=${encodeURIComponent(msg)}">WhatsApp reminder</a>`;
  };
  const pr = parties
    .filter((p) => !state.receivablesFilter.p || p === state.receivablesFilter.p)
    .map((p) => {
      const xs = I.filter((x) => x.e.party === p);
      if (!xs.length) return "";
      const c = AGE_BUCKETS.map((b) => sum(xs.filter((x) => x.b === b[0]).map((x) => x.out)));
      return `<tr><td style="white-space:normal">${escapeHtml(p)}</td>${c.map((v) => `<td>${formatNumber(v)}</td>`).join("")}<td><b>${formatNumber(sum(c))}</b></td><td>${rem(p, xs)}</td></tr>`;
    })
    .join("");
  const tr = AGE_BUCKETS.map((b) => sum(I.filter((x) => x.b === b[0]).map((x) => x.out)));
  const lst =
    [...R]
      .sort((a, b) => b.age - a.age)
      .map(
        (x) =>
          `<tr><td style="white-space:normal">${ef(x.e, "party", { w: 130, label: "Party", req: true })}</td><td style="text-align:left;white-space:normal">${ef(x.e, "brand", { w: 130, label: "Brand", ph: "Brand" })}<br><span class="note">${escapeHtml((x.e.desc || "").slice(0, 90))}</span></td><td>${ef(x.e, "inv", { w: 100, label: "Invoice number", ph: "-" })}</td><td>${escapeHtml(x.e.end || "-")}</td><td>${ef(x.e, "amt", { k: "num", w: 110, label: "Amount", req: true, min: 0 })}${x.e.gst ? '<br><span class="note">' + (x.e.gst === "inc" ? "incl. GST" : "excl. GST") + "</span>" : ""}</td><td><input type="number" min="0" data-ra="${x.e.id}" value="${+x.e.rec || ""}" placeholder="0" style="width:90px" aria-label="Received"></td><td>${formatNumber(x.out)}</td><td class="${x.od ? "neg" : ""}">${x.inv ? x.age + " (" + x.b + ")" : "Not invoiced"}</td><td style="white-space:normal">${escapeHtml(x.e.status && x.e.status !== "Invoiced" ? x.e.status : "")}${siteOf(x.e.desc) ? '<br><span class="note">' + escapeHtml(siteOf(x.e.desc)) + "</span>" : ""}</td><td>${x.out > 0 ? `<button class="lk" data-rp="${x.e.id}">Paid</button>` : ""}<button class="x" data-del="${x.e.id}" aria-label="Delete receivable">✕</button></td></tr>`,
      )
      .join("") ||
    '<tr><td colspan="10" class="note">No receivables yet. Import the aging sheet or add one below.</td></tr>';
  return `<div class="row"><div class="k"><small>Outstanding (invoiced)</small><b>${formatMillions(tot)}</b></div><div class="k"><small>Overdue (over ${state.settings.arT} days)</small><b class="${od ? "neg" : ""}">${formatMillions(od)}</b></div><div class="k"><small>Older than 120 days</small><b class="${old ? "neg" : ""}">${formatMillions(old)}</b></div><div class="k"><small>Not yet invoiced (PO)</small><b>${formatMillions(ni)}</b></div></div>
  <section><h2>Receivables ageing</h2><div class="f"><label>As of<input id="ard" type="date" value="${receivablesAsOf()}"></label><label>Overdue after (days)<input data-art="1" type="number" min="0" value="${state.settings.arT}" style="width:90px"></label><label>Party<select id="arp"><option value="">All</option>${parties.map((p) => `<option${p === state.receivablesFilter.p ? " selected" : ""}>${escapeHtml(p)}</option>`).join("")}</select></label></div>
  <div class="sc"><table style="min-width:760px"><thead><tr><th>Party</th>${AGE_BUCKETS.map((b) => `<th>${b[0]}</th>`).join("")}<th>Total</th><th></th></tr></thead><tbody>${pr || '<tr><td colspan="8" class="note">Nothing outstanding.</td></tr>'}</tbody><tfoot><tr><td>Total</td>${tr.map((v) => `<td>${formatNumber(v)}</td>`).join("")}<td>${formatNumber(sum(tr))}</td><td></td></tr></tfoot></table></div><p class="note">Age is days since the display end date. Amounts are as shown on each invoice (some include GST, some do not). Items waiting for a PO are not counted in the ageing. The reminder link appears once the party has a phone number on the Clients tab.</p></section>
  <section><h2>Import or add</h2><div class="f"><label>Aging sheet (.xls, .xlsx or CSV)<input type="file" id="xf" accept=".xlsx,.xls,.csv"></label><button class="btn" data-imp="1">Import</button></div><p class="note">${escapeHtml(state.importMessage)}</p>
  <div class="f"><label>Party<input id="rpty" placeholder="Agency or client"></label><label>Brand or campaign<input id="rbr"></label><label>Invoice no.<input id="rin" style="width:110px"></label><label>Display end date<input id="rdt" type="date" value="${today}"></label><label>Amount (PKR)<input id="ram" type="number" min="0" style="width:120px"></label><button class="btn" data-add="r">Add receivable</button></div></section>
  <section><h2>Invoices</h2><div class="sc"><table style="min-width:1000px"><thead><tr><th>Party</th><th>Brand / description</th><th>Invoice</th><th>Display end</th><th>Amount</th><th>Received</th><th>Outstanding</th><th>Age</th><th>Status</th><th></th></tr></thead><tbody>${lst}</tbody></table></div></section>`;
}

export function todayView(k) {
  const now = new Date(today + "T00:00:00"),
    cs = campaigns().filter((c) => c.a <= state.currentMonthIndex && state.currentMonthIndex <= c.b),
    live = [...new Set(cs.map((c) => c.s))];
  const end = (b) => monthEnd(b),
    dl = (d) => Math.round((d - now) / 864e5);
  const ending = cs.map((c) => ({ c, d: dl(end(c.b)) })).filter((x) => x.d >= 0 && x.d <= 30);
  const perm = state.sites
    .map((s) => ({ s, e: (state.settings.permits[s.id] || {}).exp || s.perm }))
    .filter((x) => x.e)
    .map((x) => ({ ...x, d: dl(new Date(x.e + "T00:00:00")) }))
    .filter((x) => x.d <= 30);
  const miss = [];
  live.forEach((id) =>
    ["Day", "Night"].forEach((sh) => {
      if (!state.entries.some((e) => e.t === "p" && e.s === id && e.d === today && e.sh === sh))
        miss.push(escapeHtml(siteName(id)) + " (" + sh + ")");
    }),
  );
  const pay = state.entries
      .filter((e) => e.t === "y" && !e.paid)
      .map((e) => ({ e, d: dl(new Date(e.due + "T00:00:00")) }))
      .filter((x) => x.d <= 14),
    hl = state.entries
      .filter((e) => e.t === "h")
      .map((e) => ({ e, d: dl(new Date(e.exp + "T00:00:00")) }))
      .filter((x) => x.d <= 3);
  const arb = {};
  receivableRows()
    .filter((x) => x.inv && x.out > 0 && x.b === "120+")
    .forEach((x) => (arb[x.e.party] = (arb[x.e.party] || 0) + x.out));
  const li = (a, t) => (a.length ? `<ul>${a.map((x) => `<li>${x}</li>`).join("")}</ul>` : `<p class="note">${t}</p>`);
  return `<div class="row"><div class="k"><small>Sites</small><b>${state.sites.length}</b></div><div class="k"><small>Live campaigns</small><b>${cs.length}</b></div><div class="k"><small>Occupancy today</small><b>${state.sites.length ? Math.round((live.length / state.sites.length) * 100) : 0}%</b></div><div class="k"><small>Booked value (PKR)</small><b>${formatMillions(k.rev)}</b></div></div>
  <section><h2>Needs attention</h2><h3>Proof missing today (${miss.length})</h3>${li(miss, "All live sites have proof.")}<h3>Campaigns ending within 30 days (renewal calls)</h3>${li(
    ending.map((x) => escapeHtml(siteName(x.c.s)) + ", " + escapeHtml(x.c.cl) + ": ends in " + x.d + " days"),
    "None.",
  )}<h3>Permits expiring within 30 days</h3>${li(
    perm.map(
      (x) => escapeHtml(x.s.n) + (x.d < 0 ? ": expired " + -x.d + " days ago" : ": expires in " + x.d + " days"),
    ),
    Object.keys(state.settings.permits).length
      ? "None."
      : "No permit dates entered yet. Add them on the Inventory tab.",
  )}<h3>Payments due within 14 days</h3>${li(
    pay.map(
      (x) =>
        escapeHtml(siteName(x.e.s)) +
        ", " +
        escapeHtml(x.e.cat) +
        ": " +
        formatNumber(x.e.a) +
        (x.d < 0 ? " (overdue)" : " due in " + x.d + " days"),
    ),
    "None.",
  )}<h3>Receivables older than 120 days</h3>${li(
    Object.entries(arb).map(([p, v]) => escapeHtml(p) + ": " + formatNumber(v)),
    "None.",
  )}<h3>Holds expiring within 3 days</h3>${li(
    hl.map(
      (x) =>
        escapeHtml(siteName(x.e.s)) +
        ", " +
        escapeHtml(x.e.cl) +
        (x.d < 0 ? ": expired" : ": ends in " + x.d + " days"),
    ),
    "None.",
  )}<p class="note">Campaign end dates are taken as the end of the last booked month. A site needs both Day and Night proof each day.</p></section>`;
}
