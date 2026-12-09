/** One render function per tab; renderView picks the active one. */
/* global XLSX */
import { EXPENSE_CATEGORIES, builtInSites } from "../config/constants.js";
import {
  bookedValueByClient,
  buildInvoices,
  groupRows,
  rateCardMetrics,
  receivableRows,
} from "../core/calculations.js";
import { monthEnd, today } from "../core/calendar.js";
import { clientAt, siteById, siteInfo, siteName } from "../core/sites.js";
import { state } from "../state.js";
import {
  activityLogView,
  campaignHistoryView,
  campaignReportView,
  costBreakdownView,
  holdsView,
  packageBuilderView,
  paymentsView,
  pricingIntelligenceView,
  receivablesView,
  todayView,
} from "./sections.js";
import { chartSvg, ef, holdCell, monthOptions, siteOptions } from "./widgets.js";
import { billedMonthly, bookingSpan, focShare } from "../core/bookings.js";
import { fiscalYears, FY_MONTHS } from "../core/fiscal.js";
import { effectiveRole, isOwnerView, roleCanSettings } from "../core/roles.js";
import { changeHistoryView } from "./history.js";
import { escapeHtml, formatDate, formatMillions, formatNumber, ratio, signClass, sum } from "../utils/format.js";
import { OMB } from "../backend/index.js";
import { STATUS_BADGE, STATUS_LABEL, siteStatus } from "../core/availability.js";
import { basketButton, basketView, calendarView, canBook, filterBar, gridView, quickPanel, siteDetailView, siteMatches } from "./inventory.js";
import { proofTrackerView } from "./proof-tracker.js";
import { renderMapTab } from "./map.js";
import { icon } from "./icons.js";
import { brandingFields, dashboardReminders, pdfButtons, renderPermitsTab, renderWorkOrdersTab } from "./round3.js";

function renderUsersTab(k) {
  const rows = (state.profiles || [])
    .map(
      (u) =>
        `<tr><td>${escapeHtml(u.name || "")}</td><td>${escapeHtml(u.email || "")}</td><td><select data-urole="${u.id}"${state.currentUser && u.id === state.currentUser.id ? ' title="That is you"' : ""}>${["Pending", ...OMB.ROLES].map((r) => `<option${r === u.role ? " selected" : ""}>${r}</option>`).join("")}</select></td></tr>`,
    )
    .join("");
  return `<section><h2>Users</h2><p class="note">New accounts start as <b>Pending</b> and see nothing until you give them a role. Owner: everything. Sales: inventory, map, rates, planner, clients, bookings, pipeline. Field: dashboard, field proof and the map (read only). Accounts: expenses, invoices, receivables, financials, cash, reports.</p>${state.profiles === null ? '<p class="note">Loading...</p>' : `<div class="sc"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead><tbody>${rows}</tbody></table></div>`}<div class="f" style="margin-top:8px"><button class="btn" data-urefresh="1">Refresh</button></div></section>`;
}

function renderDashboardTab(k) {
  const tb = k.rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.s.n)}</td><td>${r.s.sh < 1 ? (r.s.sh * 100).toFixed(0) + "%" : "Own"}</td><td>${formatNumber(r.rev)}</td><td>${formatNumber(r.cost)}</td><td class="${signClass(r.net)}">${formatNumber(r.net)}</td><td>${r.occ === null ? "n/a" : Math.round(r.occ * 100) + "%"}</td></tr>`,
    )
    .join("");
  return (
    dashboardReminders(k) +
    todayView(k) +
    `<div class="hero"><div class="lbl">Peak funding needed (company share, customers pay ${state.settings.lag} months after each revenue month)</div><div class="big">PKR ${formatMillions(k.peak)}</div><div class="note">Lowest cash point ${k.lowM}. First customer payment ${k.fr}. Cash turns positive ${k.be}.</div></div>
    <div class="row"><div class="k"><small>Revenue booked</small><b>${formatMillions(k.rev)}</b></div><div class="k"><small>Operating cost</small><b>${formatMillions(k.cost)}</b></div><div class="k"><small>Net result</small><b class="${signClass(k.rev - k.cost)}">${formatMillions(k.rev - k.cost)}</b></div><div class="k"><small>Net margin</small><b>${k.rev ? (((k.rev - k.cost) / k.rev) * 100).toFixed(1) : 0}%</b></div></div>
    <section><h2>Cumulative cash by month</h2>${chartSvg(state.monthLabels, [{ d: k.cu, c: (v) => (v < 0 ? "var(--r)" : "var(--g)") }])}</section>
    <section><h2>Revenue and cost by month</h2><div class="leg note"><i style="background:var(--g)"></i>Revenue<i style="background:var(--b)"></i>Cost</div>${chartSvg(
      state.monthLabels.slice(0, 9),
      [
        { d: k.mrev, c: "var(--g)" },
        { d: k.mcost, c: "var(--b)" },
      ],
    )}</section>
    <section><h2>Results by site</h2><div class="sc"><table><thead><tr><th>Site</th><th>Share</th><th>Revenue</th><th>Cost</th><th>Net</th><th>Occupancy</th></tr></thead><tbody>${tb}</tbody><tfoot><tr><td>Total</td><td></td><td>${formatNumber(k.rev)}</td><td>${formatNumber(k.cost)}</td><td class="${signClass(k.rev - k.cost)}">${formatNumber(k.rev - k.cost)}</td><td></td></tr></tfoot></table></div><p class="note">PKR, company share. Occupancy is booked revenue against the monthly rate on the Sites tab.</p></section>`
  );
}

function renderInventoryTab(k) {
  if (state.siteDetail && state.sites.some((x) => x.id === state.siteDetail)) return basketView() + siteDetailView(k);
  state.siteDetail = null;
  const e0 = state.editingSite && k.rows.find((r) => r.s.id === state.editingSite),
    hid = builtInSites.filter((x) => (state.settings.sx[x.id] || {}).del);
  state.selectedSites = state.selectedSites.filter((id) => state.sites.some((x) => x.id === id));
  const rows = k.rows.filter((r) => siteMatches(r.s));
  state.visibleSites = rows.map((r) => r.s.id);
  const tb = rows
    .map((r) => {
      const i = siteInfo(r.s.id);
      return `<tr><td><input type="checkbox" data-sel="${r.s.id}"${state.selectedSites.includes(r.s.id) ? " checked" : ""} aria-label="Select ${escapeHtml(r.s.n)}"></td><td><button type="button" class="site-lk" data-omsite="${escapeHtml(r.s.id)}">${r.s.code ? `<code class="tag">${escapeHtml(r.s.code)}</code>` : ""}<span><b>${escapeHtml(r.s.n)}</b>${r.s.own === "Vendor" ? ' <span class="badge vend">Vendor</span>' : r.s.own === "Joint venture" ? ' <span class="badge vend">JV</span>' : ""}<small class="note">${escapeHtml(r.s.sz)}, ${escapeHtml(r.s.cl)}${[r.s.cat, r.s.city, r.s.area, r.s.ven].filter(Boolean).length ? " | " + [r.s.cat, r.s.city, r.s.area, r.s.ven].filter(Boolean).map(escapeHtml).join(" | ") : ""}</small></span></button></td><td><span class="badge ${STATUS_BADGE[siteStatus(r.s)]}">${STATUS_LABEL[siteStatus(r.s)]}</span></td><td>${r.s.sh < 1 ? (r.s.sh * 100).toFixed(1) + "%" : "Own"}</td><td><input type="number" min="0" step="1000" value="${r.rate}" data-rate="${r.s.id}" style="width:110px" aria-label="Monthly rate ${escapeHtml(r.s.n)}"></td><td><input type="date" value="${(state.settings.permits[r.s.id] || {}).exp || r.s.perm || ""}" data-pe="${r.s.id}" aria-label="Permit expiry ${escapeHtml(r.s.n)}"></td><td><input data-iv="${r.s.id}" data-f="adr" value="${escapeHtml(i.adr || "")}" placeholder="Address" style="width:170px" aria-label="Address ${escapeHtml(r.s.n)}"> <a class="lk" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.adr || r.s.n + " Karachi")}">Map</a></td><td><input type="number" min="0" data-iv="${r.s.id}" data-f="imp" value="${i.imp || ""}" placeholder="per day" style="width:90px" aria-label="Daily impressions ${escapeHtml(r.s.n)}"><br><select data-iv="${r.s.id}" data-f="src" aria-label="Impressions source">${["Estimate", "Counted", "Vendor data"].map((o) => `<option${(i.src || "Estimate") === o ? " selected" : ""}>${o}</option>`).join("")}</select></td><td>${formatNumber(r.cost / 9)}</td><td class="acts">${basketButton(r.s.id, "icon-btn bsk")}<button class="lk" data-se="${r.s.id}">Edit</button><button class="x" data-sd="${r.s.id}" aria-label="Delete site">✕</button></td></tr>`;
    })
    .join("");
  const ll = (v) => (v ? String(+(+v).toFixed(6)) : "");
  const stSel = state.caps.siteStatus
    ? `<label>Status<select id="sst"><option value="">Active</option><option value="maintenance"${e0 && e0.s.st === "maintenance" ? " selected" : ""}>Under maintenance</option></select></label>`
    : "";
  const form = `<section id="om-site-form"><h2>${state.editingSite ? "Edit site" : "Add a site"}</h2><div class="f"><label>Name<input id="sn" value="${escapeHtml(e0 ? e0.s.n : "")}"></label><label>Size<input id="sz" placeholder="40 x 15 ft" value="${escapeHtml(e0 ? e0.s.sz : "")}" style="width:110px"></label><label>Company share %<input id="ssh" type="number" min="1" max="100" value="${e0 ? +(e0.s.sh * 100).toFixed(2) : 100}" style="width:90px"></label><label>Monthly cost / vendor rent (full site)<input id="smc" type="number" min="0" value="${e0 ? Math.round(sum(e0.s.c) / 9) : ""}" style="width:120px"></label><label>Monthly rate (full site)<input id="srt" type="number" min="0" value="${e0 ? e0.rate : ""}" style="width:120px"></label><label>Ownership<select id="sown">${["Own", "Vendor", "Joint venture"].map((o) => `<option${(e0 ? e0.s.own || "Own" : "Own") === o ? " selected" : ""}>${o}</option>`).join("")}</select></label><label>Vendor / media owner<input id="sven" value="${escapeHtml(e0 ? e0.s.ven || "" : "")}" placeholder="for vendor sites" style="width:150px"></label><label>Main client<input id="scl" value="${escapeHtml(e0 && e0.s.cl !== "-" ? e0.s.cl : "")}" style="width:120px"></label><label>Latitude<input id="slat" type="number" step="0.000001" min="-90" max="90" placeholder="24.8607" value="${e0 ? ll(e0.s.lat) : ""}" style="width:120px"></label><label>Longitude<input id="slng" type="number" step="0.000001" min="-180" max="180" placeholder="67.0011" value="${e0 ? ll(e0.s.lng) : ""}" style="width:120px"></label>${stSel}<button class="btn" data-sv="1">${state.editingSite ? "Save changes" : "Add site"}</button>${state.editingSite ? `<button class="btn-ghost" data-ompick="${escapeHtml(state.editingSite)}">${icon("pin", "ic sm")}<span>Pick on map</span></button><button class="btn" data-ec="1" style="background:var(--mut)">Cancel</button>` : ""}</div><p class="note">New sites start with no bookings. Latitude and longitude put the site on the map; leave them empty if you do not know them yet, or use “Pick on map” after saving.${state.caps.siteStatus ? "" : " Maintenance status turns on after the database upgrade."}</p></section>`;
  const imp = `<section><h2>Import sites from Excel or CSV</h2><div class="f"><label>File<input type="file" id="xf" accept=".xlsx,.xls,.csv"></label><button class="btn" data-imp="1">Import</button>${state.downloads ? '<button class="btn" data-tpl="1" style="background:var(--b)">Download template</button>' : ""}</div><p class="note">Columns: Name, Size, Share %, Monthly cost, Monthly rate, Client, Address. A site whose name already exists is skipped. ${window.XLSX ? "" : "Excel reading is not available in this view; save the sheet as CSV."}</p><p class="note">${escapeHtml(state.importMessage)}</p></section>`;
  const table = `<section><h2>Inventory table</h2><p class="note">Set each site's full-site monthly rate, permit expiry, address and daily impressions with their source.</p>${state.selectedSites.length ? `<div class="f noprint"><b>${state.selectedSites.length} selected</b>${canBook() ? `<button type="button" class="btn-ghost" data-ombsel="1">${icon("basket", "ic sm")}<span>Add selected to basket</span></button>` : ""}<label>Client<input id="bkc" placeholder="leave blank to keep"></label><label>Monthly rate<input id="bkr" type="number" min="0" style="width:110px"></label><label>Monthly cost<input id="bkm" type="number" min="0" style="width:110px"></label><button class="btn" data-bke>Apply to selected</button><button class="x" data-bkd style="width:auto;padding:0 10px">Delete selected</button></div>` : ""}<div class="sc"><table style="min-width:1100px"><thead><tr><th><input type="checkbox" data-selall aria-label="Select all"${state.visibleSites.length && state.visibleSites.every((id) => state.selectedSites.includes(id)) ? " checked" : ""}></th><th>Site</th><th>Status</th><th>Share</th><th>Monthly rate (full site)</th><th>Permit expiry</th><th>Address</th><th>Daily impressions</th><th>Avg cost / month</th><th></th></tr></thead><tbody>${tb}</tbody></table></div>${hid.length ? `<p class="note">Hidden sites: ${hid.map((h) => `${escapeHtml(h.n)} <button class="lk" data-sr="${h.id}">Restore</button>`).join(" ")}</p>` : ""}</section>`;
  const sites = rows.map((r) => r.s);
  const view = state.inventoryView === "table" ? table : state.inventoryView === "cal" ? calendarView(sites) : gridView(sites);
  return basketView() + (e0 ? form : "") + quickPanel() + filterBar(sites.length) + view + (e0 ? "" : form) + imp;
}

function renderPlannerTab(k) {
  const cc = (s, m) => {
    const e = state.entries.find((e) => e.t === "b" && e.s === s.id && m >= e.m && m < e.m + e.n);
    return s.v[m] > 0 ? s.cl : e ? e.cl : "";
  };
  const rows = state.sites
    .map(
      (s) =>
        `<tr><td style="text-align:left">${escapeHtml(s.n)}</td>${state.monthLabels
          .slice(0, 9)
          .map((_, m) => {
            const c = cc(s, m);
            return c ? `<td class="b">${escapeHtml(c)}</td>` : holdCell(s, m);
          })
          .join("")}</tr>`,
    )
    .join("");
  return `<section><h2>Planner</h2><div class="sc"><table class="pl" style="min-width:900px"><thead><tr><th>Site</th>${state.monthLabels
    .slice(0, 9)
    .map((m, i) => `<th${i === state.currentMonthIndex ? ' style="color:var(--g)"' : ""}>${m}</th>`)
    .join(
      "",
    )}</tr></thead><tbody>${rows}</tbody></table></div><p class="note">Green is booked, amber is open for sale. Use the Bookings tab to fill an open month.</p></section>${packageBuilderView()}${holdsView()}`;
}

function renderClientsTab(k) {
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
  const names = [...new Set([...Object.keys(bv), ...Object.keys(state.clients)])].sort();
  const sites = (n) =>
    [
      ...new Set(
        state.sites
          .filter((s) => s.cl === n)
          .map((s) => s.n)
          .concat(state.entries.filter((e) => e.t === "b" && e.cl === n).map((e) => siteName(e.s))),
      ),
    ].join(", ");
  const inp = (n, fl, ph) =>
    `<input data-ci="${escapeHtml(n)}" data-f="${fl}" value="${escapeHtml((state.clients[n] || {})[fl] || "")}" placeholder="${ph}" aria-label="${ph} ${escapeHtml(n)}">`;
  const rows = names
    .map(
      (n) =>
        `<tr><td>${escapeHtml(n)}</td><td style="text-align:left;white-space:normal">${escapeHtml(sites(n))}</td><td>${inp(n, "contact", "Contact person")}</td><td>${inp(n, "phone", "Phone")}</td><td>${inp(n, "ntn", "NTN")}</td><td>${inp(n, "terms", "Days")}</td><td>${escapeHtml((state.clients[n] || {}).status || "")}</td><td>${formatNumber(bv[n] || 0)}</td><td><button class="lk" data-cr="${escapeHtml(n)}">Report</button></td></tr>`,
    )
    .join("");
  return (
    campaignReportView() +
    `<section><h2>Clients</h2><div class="f"><label>New client<input id="cn" placeholder="Client name"></label><button class="btn" data-add="c">Add client</button></div></section><section><div class="sc"><table><thead><tr><th>Client</th><th>Sites</th><th>Contact</th><th>Phone</th><th>NTN</th><th>Terms (days)</th><th>Status</th><th>Booked (company share)</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Payment terms: customers pay ${state.settings.lag} months after each revenue month.</p></section>`
  );
}

function renderFieldProofTab(k) {
  const li =
    state.entries
      .filter((e) => e.t === "p")
      .sort((a, b) => b.d.localeCompare(a.d))
      .map(
        (e) =>
          `<tr><td>${e.d}</td><td>${escapeHtml(siteName(e.s))}</td><td>${e.sh}</td><td style="text-align:left;white-space:normal">${ef(e, "note", { w: 200, label: "Note", ph: "Note" })}</td><td>${e.img ? `<img class="th" src="${escapeHtml(e.img)}" alt="Proof photo">` : ""}</td><td><button class="x" data-del="${e.id}" aria-label="Delete proof">✕</button></td></tr>`,
      )
      .join("") || '<tr><td colspan="6" class="note">No proof logged yet.</td></tr>';
  return `${proofTrackerView()}<section><h2>Log field proof</h2><div class="f"><label>Site<select id="ps">${siteOptions()}</select></label><label>Date<input id="pd" type="date" value="${today}"></label><label>Shift<select id="psh"><option>Day</option><option>Night</option></select></label><label>Note<input id="pn" placeholder="Condition, issues"></label>${state.assets ? '<label>Photo<input id="pf" type="file" accept="image/*"></label>' : ""}<button class="btn" data-add="p">Log proof</button></div>${state.assets ? "" : '<p class="note">Photo upload is available to editors; others can log notes.</p>'}</section><section><h2>Proof log</h2><div class="sc"><table><thead><tr><th>Date</th><th>Site</th><th>Shift</th><th>Note</th><th>Photo</th><th></th></tr></thead><tbody>${li}</tbody></table></div></section>`;
}

let numbering = false;
/** Owner / Accounts: ask the database for numbers of issued invoices that have none yet. */
function numberIssued(L) {
  if (numbering || !state.caps.invoices || !["Owner", "Accounts"].includes(state.currentUser && state.currentUser.role)) return;
  const keys = L.filter((x) => x.issued && x.prov).map((x) => x.nk);
  if (!keys.length) return;
  numbering = true;
  OMB.assignInvoiceNumbers(keys)
    .then((m) => {
      state.invoiceNos = { ...state.invoiceNos, ...m };
      import("./render.js").then((r) => r.render());
    })
    .catch((err) => console.warn("invoice numbers", err && err.message))
    .finally(() => setTimeout(() => (numbering = false), 3000));
}
function renderInvoicesTab(k) {
  const L = buildInvoices(k);
  numberIssued(L);
  const out = sum(L.filter((x) => x.issued && !x.paid).map((x) => x.tot)),
    od = sum(L.filter((x) => x.st === "Overdue").map((x) => x.tot)),
    x = state.viewedInvoice && L.find((i) => i.key === state.viewedInvoice);
  const card = x
    ? `<section class="inv"><div class="f" style="justify-content:space-between"><div><h2>${escapeHtml(state.settings.co || "Your company name")}</h2><div class="note">STRN / NTN: ${escapeHtml(state.settings.strn || "enter below")}</div></div><div style="text-align:right"><h2>Invoice ${escapeHtml(x.no)}</h2><div class="note">Date ${formatDate(monthEnd(x.m))}</div></div></div><p><b>Bill to:</b> ${escapeHtml(x.cl)}<br><span class="note">NTN / SNTN / CNIC: ${escapeHtml((state.clients[x.cl] || {}).ntn || "not recorded")}${(state.clients[x.cl] || {}).address ? ", " + escapeHtml(state.clients[x.cl].address) : ""}</span></p><div class="sc"><table><thead><tr><th>Description</th><th>Amount (PKR)</th></tr></thead><tbody><tr><td>Outdoor advertising, ${escapeHtml(x.s.n)} (${x.s.sz}), ${state.monthLabels[x.m]}</td><td>${formatNumber(x.sub)}</td></tr><tr><td>Sindh sales tax ${state.settings.tax}%</td><td>${formatNumber(x.tax)}</td></tr></tbody><tfoot><tr><td>Total due</td><td>${formatNumber(x.tot)}</td></tr></tfoot></table></div><p class="note">Payable by ${formatDate(x.due)}, ${state.settings.lag} months after the revenue month. Draft for review: confirm the tax treatment and wording with your tax advisor.</p><div class="f noprint">${pdfButtons("inv:" + x.key, "Download PDF")}<button class="btn" data-print="1">Print</button><button class="btn" data-close="1" style="background:var(--mut)">Close</button></div></section>`
    : "";
  const rows = L.map(
    (x) =>
      `<tr><td>${escapeHtml(x.no)}${x.prov && x.issued ? '<small class="note"> (provisional)</small>' : ""}</td><td>${state.monthLabels[x.m]}</td><td>${escapeHtml(x.s.n)}</td><td>${escapeHtml(x.cl)}</td><td>${formatNumber(x.sub)}</td><td>${formatNumber(x.tax)}</td><td>${formatNumber(x.tot)}</td><td>${formatDate(x.due)}</td><td class="${x.st === "Overdue" ? "neg" : x.st === "Paid" ? "pos" : ""}">${x.st}</td><td><button class="lk" data-view="${x.key}">View</button>${pdfButtons("inv:" + x.key)}${x.issued ? `<button class="lk" data-pay="${x.key}">${x.paid ? "Undo" : "Mark paid"}</button>` : ""}</td></tr>`,
  ).join("");
  const tx = state.monthLabels
    .slice(0, 9)
    .map((m, i) => {
      const a = sum(L.filter((y) => y.m === i).map((y) => y.sub));
      return a
        ? `<tr><td>${m}</td><td>${formatNumber(a)}</td><td>${formatNumber((a * state.settings.tax) / 100)}</td><td>${formatNumber(a * (1 + state.settings.tax / 100))}</td></tr>`
        : "";
    })
    .join("");
  return (
    card +
    `<section class="noprint"><h2>Invoice settings</h2><div class="f"><label>Company name<input data-cf="co" value="${escapeHtml(state.settings.co)}" placeholder="Your company"></label><label>STRN / NTN<input data-cf="strn" value="${escapeHtml(state.settings.strn)}"></label><label>First month tracked<input data-cfs="1" type="month" value="${escapeHtml(state.startYear + "-" + String(state.startMonth).padStart(2, "0"))}"></label><label>Sales tax rate %<input data-cf="tax" type="number" min="0" step="0.5" value="${state.settings.tax}" style="width:90px"></label></div>${brandingFields()}<p class="note">Changing the first month keeps every record on its calendar month (also in Reports, Reporting settings). Default 15% is the Sindh rate notified for most advertisement services in 2024-25. Check the current rate. Invoice amounts are your revenue figures with sales tax added on top.</p></section>
    <div class="row noprint"><div class="k"><small>Outstanding (issued, unpaid)</small><b>${formatMillions(out)}</b></div><div class="k"><small>Overdue</small><b class="${od ? "neg" : ""}">${formatMillions(od)}</b></div><div class="k"><small>Invoices</small><b>${L.length}</b></div></div>
    <section><h2>Invoice register</h2><div class="sc"><table style="min-width:900px"><thead><tr><th>No.</th><th>Month</th><th>Site</th><th>Client</th><th>Amount</th><th>Sales tax</th><th>Total</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">One invoice per site per month, issued at month end. Joint-venture sites show the company share. ${state.caps.invoices ? "Invoice numbers are issued by the database when an invoice is issued and never repeat." : "Numbers marked provisional are worked out on screen; after the database upgrade each issued invoice gets a permanent number that never repeats."}</p></section>
    <section><h2>Sales tax by month</h2><div class="sc"><table><thead><tr><th>Month</th><th>Taxable amount</th><th>Sales tax @ ${state.settings.tax}%</th><th>Total billed</th></tr></thead><tbody>${tx}</tbody></table></div><p class="note">Tax is shown in the month invoiced. Filing dates, withholding and income tax are not covered here.</p></section>`
  );
}

function renderFinancialsTab(k) {
  const m9 = state.monthLabels.slice(0, 9),
    net = k.mrev.map((v, i) => v - k.mcost[i]),
    e9 = state.currentMonthIndex < 0 ? 0 : Math.min(state.currentMonthIndex, 8) + 1,
    r9 = state.currentMonthIndex < 0 ? 0 : Math.min(state.currentMonthIndex, 11) + 1;
  const AR = sum(k.mrev.slice(0, e9)) - sum(k.rec.slice(0, r9)),
    cash = state.currentMonthIndex < 0 ? 0 : k.cu[Math.min(state.currentMonthIndex, 11)],
    pot = sum(k.rows.map((r) => r.rate * r.s.sh * 9));
  const row = (n, a, c) =>
    `<tr><td>${n}</td>${a.map((v) => `<td${c ? ` class="${signClass(v)}"` : ""}>${formatNumber(v)}</td>`).join("")}<td>${formatNumber(sum(a))}</td></tr>`;
  const ar = (s) => {
    const m = s.sz.match(/(\d+) x (\d+)/);
    return m ? m[1] * m[2] : 0;
  };
  const an = k.rows
    .map((r) => {
      const a = ar(r.s),
        fr = r.rev / r.s.sh / 9,
        fc = r.cost / r.s.sh / 9;
      return `<tr><td>${escapeHtml(r.s.n)}</td><td>${formatNumber(a)}</td><td>${a ? formatNumber(fr / a) : "n/a"}</td><td>${a ? formatNumber(fc / a) : "n/a"}</td><td>${formatNumber(fc)}</td><td>${r.rate ? Math.round((fc / r.rate) * 100) + "%" : "n/a"}</td><td>${r.occ === null ? "n/a" : Math.round(r.occ * 100) + "%"}</td></tr>`;
    })
    .join("");
  const bv = bookedValueByClient(),
    tot = sum(Object.values(bv)) || 1,
    cr = Object.entries(bv)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([n, v]) =>
          `<tr><td>${escapeHtml(n)}</td><td>${formatNumber(v)}</td><td>${Math.round((v / tot) * 100)}%</td><td style="width:40%"><div class="bar" style="width:${(v / tot) * 100}%"></div></td></tr>`,
      )
      .join("");
  return `<div class="row"><div class="k"><small>Receivable today (earned, not yet paid)</small><b>${formatMillions(AR)}</b></div><div class="k"><small>Cash position today</small><b class="${signClass(cash)}">${formatMillions(cash)}</b></div><div class="k"><small>Net margin</small><b>${k.rev ? (((k.rev - k.cost) / k.rev) * 100).toFixed(1) : 0}%</b></div><div class="k"><small>Break-even occupancy</small><b>${pot ? Math.round((k.cost / pot) * 100) + "%" : "n/a"}</b></div></div>
    ${fyTable(k)}
    <section><h2>Profit and loss by month</h2><div class="sc"><table style="min-width:900px"><thead><tr><th>PKR</th>${m9.map((m) => `<th>${m}</th>`).join("")}<th>Total</th></tr></thead><tbody>${row("Revenue", k.mrev)}${row("Operating cost", k.mcost)}${row("Net", net, 1)}</tbody></table></div><p class="note">Company share of each site, revenue counted when earned. Cash timing is on the Cash tab.</p></section>
    <section><h2>Site analytics</h2><div class="sc"><table style="min-width:760px"><thead><tr><th>Site</th><th>Area (sq ft)</th><th>Revenue / sq ft / month</th><th>Cost / sq ft / month</th><th>Break-even rate / month</th><th>Break-even occupancy</th><th>Occupancy</th></tr></thead><tbody>${an}</tbody></table></div><p class="note">Full-site figures. Break-even rate is the monthly rent that covers the site's average monthly cost; break-even occupancy compares that cost with the rate set on Inventory.</p></section>
    <section><h2>Revenue by client</h2><div class="sc"><table><thead><tr><th>Client</th><th>Booked</th><th>Share</th><th></th></tr></thead><tbody>${cr}</tbody></table></div></section>${costBreakdownView(k)}`;
}

function fyTable(k) {
  const F = fiscalYears(k);
  return `<section id="om-fy"><h2>By financial year</h2><div class="sc"><table><thead><tr><th>Year</th><th>Tracked months</th><th>Revenue</th><th>Operating cost</th><th>Net</th><th>Net margin</th></tr></thead><tbody>${F.map((g) => `<tr><td>${escapeHtml(g.label)}</td><td>${escapeHtml(state.monthLabels[g.months[0]] + (g.months.length > 1 ? " to " + state.monthLabels[g.months[g.months.length - 1]] : ""))} (${g.months.length})</td><td>${formatNumber(g.rev)}</td><td>${formatNumber(g.cost)}</td><td class="${signClass(g.net)}">${formatNumber(g.net)}</td><td>${g.rev ? ((g.net / g.rev) * 100).toFixed(1) + "%" : "n/a"}</td></tr>`).join("")}</tbody></table></div><p class="note">Financial year starts in ${FY_MONTHS[(+state.settings.fy || 7) - 1]} (Reports, Reporting settings). Only the tracked months are counted.</p></section>`;
}
function renderInsightsTab(k) {
  const R = k.rows,
    pot = (r) => r.rate * r.s.sh * 9,
    gap = (r) => Math.max(0, pot(r) - r.rev),
    tg = sum(R.map(gap)),
    L = buildInvoices(k),
    bv = bookedValueByClient(),
    tot = sum(Object.values(bv)) || 1;
  const tb = Object.entries(bv).sort((a, b) => b[1] - a[1])[0],
    top = [...R].sort((a, b) => b.rev - a.rev)[0],
    neg = R.filter((r) => r.net < 0),
    nr = R.filter((r) => !r.rate),
    g = [...R].sort((a, b) => gap(b) - gap(a))[0];
  const od = sum(L.filter((x) => x.st === "Overdue").map((x) => x.tot)),
    own = R.filter((r) => r.s.sh === 1),
    jv = R.filter((r) => r.s.sh < 1),
    net = k.rev - k.cost;
  const B = [
    top ? `${escapeHtml(top.s.n)} brings in ${Math.round((top.rev / (k.rev || 1)) * 100)}% of revenue.` : "",
    tb
      ? `${escapeHtml(tb[0])} is ${Math.round((tb[1] / tot) * 100)}% of booked revenue, so losing this client would hit cash hard.`
      : "",
    neg.length
      ? `${neg.length} of ${R.length} sites lose money on booked revenue (${formatMillions(sum(neg.map((r) => r.net)))} in total): ${neg.map((r) => escapeHtml(r.s.n)).join(", ")}.`
      : R.length
        ? "Every site is profitable on booked revenue."
        : "",
    tg
      ? `Unsold capacity is worth about PKR ${formatMillions(tg)} at your assumed rates. The biggest gap is ${escapeHtml(g.s.n)} (${formatMillions(gap(g))}).`
      : "",
    nr.length
      ? `No monthly rate is set for ${nr.map((r) => escapeHtml(r.s.n)).join(" and ")}, so their potential is not counted.`
      : "",
    `Owned sites net ${formatMillions(sum(own.map((r) => r.net)))}; joint-venture sites net ${formatMillions(sum(jv.map((r) => r.net)))}.`,
    k.peak
      ? `Peak funding of ${formatMillions(k.peak)} is needed before customers pay, ${net > 0 ? Math.round((k.peak / net) * 100) + "% of the net result" : "while the net result is negative"}.`
      : "",
    od ? `Overdue receivables: ${formatMillions(od)}.` : "",
    ...fiscalYears(k)
      .filter((g) => g.rev || g.cost)
      .map((g) => `${escapeHtml(g.label)} (${g.months.length} tracked month${g.months.length > 1 ? "s" : ""}): revenue ${formatMillions(g.rev)}, net ${formatMillions(g.net)}.`),
    (() => {
      const A = receivableRows().filter((x) => x.inv && x.out > 0),
        t = sum(A.map((x) => x.out)),
        o = sum(A.filter((x) => x.b === "120+").map((x) => x.out));
      return t
        ? `Receivables from the ageing report total PKR ${formatMillions(t)}, and ${Math.round((o / t) * 100)}% is older than 120 days.`
        : "";
    })(),
  ].filter(Boolean);
  const lab = R.map((r) => String(r.s.n || "").split(" ")[0]),
    occ = state.monthLabels
      .slice(0, 9)
      .map((_, m) => (ratio(state.sites.filter((s) => clientAt(s, m)).length, state.sites.length) || 0) * 100e6);
  const cp = R.map((r) => {
    const im = (siteInfo(r.s.id).imp || 0) * 30,
      fm = r.rev / r.s.sh / 9;
    return `<tr><td>${escapeHtml(r.s.n)}</td><td>${im ? formatNumber(im) : "n/a"}</td><td>${im ? escapeHtml(siteInfo(r.s.id).src || "Estimate") : "-"}</td><td>${r.rate ? formatNumber(r.rate) : "n/a"}</td><td>${im && r.rate ? formatNumber(r.rate / (im / 1000)) : "n/a"}</td><td>${im ? formatNumber(fm / (im / 1000)) : "n/a"}</td></tr>`;
  }).join("");
  return `<section><h2>What the numbers say</h2><ul>${B.map((x) => `<li>${x}</li>`).join("")}</ul></section>
    <section><h2>Unsold capacity by site (PKR M)</h2>${chartSvg(lab, [{ d: R.map(gap), c: "var(--a)" }])}<p class="note">Potential at the assumed monthly rate minus booked revenue, company share.</p></section>
    <section><h2>Sites booked by month (%)</h2>${chartSvg(state.monthLabels.slice(0, 9), [{ d: occ, c: "var(--g)" }])}</section>
    <section><h2>By city</h2><div class="sc"><table><thead><tr><th>City</th><th>Sites</th><th>Revenue</th><th>Net</th><th>Unsold capacity</th></tr></thead><tbody>${groupRows(R, "city", gap)}</tbody></table></div><h2 style="margin-top:12px">By vendor</h2><div class="sc"><table><thead><tr><th>Vendor</th><th>Sites</th><th>Revenue</th><th>Net</th><th>Unsold capacity</th></tr></thead><tbody>${groupRows(R, "ven", gap)}</tbody></table></div><p class="note">Sites without a city or vendor show as Not set. Import the template to fill them in.</p></section>
    <section><h2>Audience cost</h2><div class="sc"><table><thead><tr><th>Site</th><th>Impressions / month</th><th>Source</th><th>Monthly rate</th><th>Rate per 1,000 impressions</th><th>Realised per 1,000</th></tr></thead><tbody>${cp}</tbody></table></div><p class="note">Enter each site's daily impressions on the Inventory tab. Live traffic and audience data are not connected, so these use your own estimates (30-day month).</p></section>`;
}

function renderRateCardTab(k) {
  const x = state.rateCardSite && k.rows.find((r) => r.s.id === state.rateCardSite);
  const card = x
    ? (() => {
        const q = rateCardMetrics(x),
          i = siteInfo(x.s.id),
          im = (i.imp || 0) * 30,
          om = state.monthLabels.slice(0, 9).filter((_, m) => !clientAt(x.s, m));
        return `<section class="inv"><div class="f" style="justify-content:space-between"><h2>${escapeHtml(x.s.n)}</h2><div class="note">${escapeHtml(state.settings.co || "Your company")}</div></div>${i.photo ? `<img src="${escapeHtml(i.photo)}" alt="Site photo" style="max-width:100%;max-height:260px;border-radius:6px">` : ""}<div class="sc"><table><tbody><tr><td>Size</td><td>${x.s.sz}</td></tr><tr><td>Address</td><td>${escapeHtml(i.adr || "-")}</td></tr><tr><td>Details</td><td style="white-space:normal">${escapeHtml(i.spec || "-")}</td></tr><tr><td>Daily impressions (estimate)</td><td>${i.imp ? formatNumber(i.imp) : "-"}</td></tr><tr><td>Monthly rate</td><td>${q.list ? "PKR " + formatNumber(q.list) : "On request"}</td></tr><tr><td>Rate per 1,000 impressions</td><td>${im && q.list ? "PKR " + formatNumber(q.list / (im / 1000)) : "-"}</td></tr><tr><td>Available months</td><td style="white-space:normal">${om.length ? om.join(", ") : "Fully booked in this period"}</td></tr></tbody></table></div><div class="f noprint"><label>Details (lighting, facing, landmark)<input data-iv="${x.s.id}" data-f="spec" value="${escapeHtml(i.spec || "")}" style="width:280px"></label>${state.assets ? `<label>Photo<input type="file" accept="image/*" data-ph="${x.s.id}"></label>` : ""}<button class="btn" data-print="1">Print</button><button class="btn" data-close="1" style="background:var(--mut)">Close</button></div></section>`;
      })()
    : "";
  const rows = k.rows
    .map((r) => {
      const q = rateCardMetrics(r);
      return `<tr><td>${escapeHtml(r.s.n)}</td><td>${q.list ? formatNumber(q.list) : "n/a"}</td><td>${formatNumber(q.floor)}</td><td>${q.ach ? formatNumber(q.ach) : "-"}</td><td class="${q.disc > 0.001 ? "neg" : ""}">${q.disc == null ? "-" : Math.round(q.disc * 100) + "%"}</td><td>${q.open}</td><td>${formatNumber(q.vac)} (${formatNumber(q.vac / 30)}/day)</td><td><button class="lk" data-ss="${r.s.id}">Site sheet</button></td></tr>`;
    })
    .join("");
  return (
    card +
    `<section class="noprint"><h2>Rate card</h2><div class="f"><label>Target margin %<input data-cf="tm" type="number" min="0" max="90" value="${state.settings.tm}" style="width:90px"></label></div><div class="sc"><table style="min-width:820px"><thead><tr><th>Site</th><th>List rate</th><th>Minimum rate</th><th>Achieved average</th><th>Discount vs list</th><th>Open months</th><th>Cost per empty month</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Full-site monthly figures except cost per empty month, which is your share. Minimum rate is the average monthly cost divided by (1 minus the target margin): quote below it and the site earns less than your target. The site sheet is client-facing and leaves out cost and minimum rate.</p></section>${pricingIntelligenceView(k)}`
  );
}

function renderPipelineTab(k) {
  const Q = state.entries.filter((e) => e.t === "q"),
    op = Q.filter((q) => ["Lead", "Quoted", "Negotiating"].includes(q.st)),
    wn = Q.filter((q) => q.st === "Won"),
    ls = Q.filter((q) => q.st === "Lost"),
    q0 = state.viewedQuote && Q.find((e) => e.id === state.viewedQuote);
  const wr = wn.length + ls.length ? Math.round((wn.length / (wn.length + ls.length)) * 100) + "%" : "n/a",
    ad = Q.length ? Math.round(sum(Q.map((q) => q.d)) / Q.length) + "%" : "n/a";
  const card = q0
    ? `<section class="inv"><h2>Quote for ${escapeHtml(q0.cl)}</h2><div class="note">${escapeHtml(state.settings.co || "Your company")}, ${formatDate(new Date(q0.dt + "T00:00:00"))}</div><div class="sc"><table><thead><tr><th>Site</th><th>Size</th><th>Monthly rate</th><th>Months</th><th>Amount</th></tr></thead><tbody>${q0.ss
        .map((id) => {
          const s = siteById(id),
            r = state.settings.rates[id] ?? s.rate;
          return `<tr><td>${escapeHtml(s.n)}</td><td>${s.sz}</td><td>${formatNumber(r)}</td><td>${q0.n}</td><td>${formatNumber(r * q0.n)}</td></tr>`;
        })
        .join(
          "",
        )}</tbody><tfoot><tr><td>Discount ${q0.d}%</td><td></td><td></td><td></td><td>−${formatNumber((q0.ss.reduce((a, id) => a + (state.settings.rates[id] ?? siteById(id).rate) * q0.n, 0) * q0.d) / 100)}</td></tr><tr><td>Total</td><td></td><td></td><td></td><td>${formatNumber(q0.price)}</td></tr></tfoot></table></div><p class="note">${q0.ag || q0.br ? "Agency: " + escapeHtml(q0.ag || "-") + ". Brand: " + escapeHtml(q0.br || "-") + ". " : ""}${q0.sd && q0.ed ? "From " + escapeHtml(formatDate(new Date(q0.sd + "T00:00:00"))) + " to " + escapeHtml(formatDate(new Date(q0.ed + "T00:00:00"))) : "Starting " + state.monthLabels[q0.m] + " for " + q0.n + " month(s)"}${+q0.foc ? ", including " + +q0.foc + " free (FOC) days" : ""}. Amounts in PKR, excluding sales tax.</p><div class="f noprint">${pdfButtons("quote:" + q0.id, "Download PDF")}<button class="btn" data-print="1">Print</button><button class="btn" data-close="1" style="background:var(--mut)">Close</button></div></section>`
    : "";
  const rows =
    Q.map(
      (q) =>
        `<tr><td>${ef(q, "cl", { w: 130, label: "Client", req: true })}</td><td>${ef(q, "ag", { w: 100, label: "Agency", ph: "Agency" })}<br>${ef(q, "br", { w: 100, label: "Brand", ph: "Brand" })}</td><td style="white-space:normal">${q.ss.map((id) => escapeHtml(siteName(id))).join(", ")}</td><td class="dates">${ef(q, "sd", { k: "date", label: "Start date" })}${ef(q, "ed", { k: "date", label: "End date" })}<small class="note">${escapeHtml(state.monthLabels[q.m] || "")}, ${q.n} mo${+q.foc ? ", " + +q.foc + " FOC days" : ""}</small></td><td>${ef(q, "price", { k: "num", w: 110, label: "Price", min: 0 })}</td><td>${ef(q, "d", { k: "num", w: 60, label: "Discount %", min: 0 })}%<br>${ef(q, "foc", { k: "int", w: 60, label: "FOC days", ph: "FOC", min: 0 })}</td><td><select data-qs="${q.id}">${["Lead", "Quoted", "Negotiating", "Won", "Lost"].map((x) => `<option${x === q.st ? " selected" : ""}>${x}</option>`).join("")}</select></td><td><input data-qr="${q.id}" value="${escapeHtml(q.why || "")}" placeholder="Note or lost reason" style="width:150px"></td><td><button class="lk" data-qv="${q.id}">Quote</button>${pdfButtons("quote:" + q.id)}${q.st !== "Won" ? `<button class="lk" data-win="${q.id}">Win</button>` : ""}<button class="x" data-del="${q.id}" aria-label="Delete quote">✕</button></td></tr>`,
    ).join("") ||
    '<tr><td colspan="9" class="note">No quotes yet. Build one in the Planner and press Save as quote.</td></tr>';
  return (
    card +
    `<div class="row noprint"><div class="k"><small>Open pipeline</small><b>${formatMillions(sum(op.map((q) => q.price)))}</b></div><div class="k"><small>Open quotes</small><b>${op.length}</b></div><div class="k"><small>Win rate</small><b>${wr}</b></div><div class="k"><small>Average discount</small><b>${ad}</b></div></div><section class="noprint"><h2>Sales pipeline</h2><div class="sc"><table style="min-width:1150px"><thead><tr><th>Client</th><th>Agency / brand</th><th>Sites</th><th>Period</th><th>Price</th><th>Discount / FOC days</th><th>Stage</th><th>Note</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Win turns the quote into bookings, one per site at the discounted rate, so revenue, invoices and cash update. Quote prices use the full-site monthly rates on Inventory.</p></section>`
  );
}

function renderReceivablesTab(k) {
  return receivablesView();
}

function renderReportsTab(k) {
  return `<section><h2>Reports</h2><p class="note">Download as CSV files that open in Excel, or print the financial report to PDF.</p><div class="f">${
    state.downloads
      ? [
          ["pl", "Profit and loss"],
          ["site", "Site summary"],
          ["inv", "Invoice register"],
          ["tax", "Sales tax summary"],
          ["cash", "Cash flow"],
          ["ar", "Receivables ageing"],
        ]
          .map((x) => `<button class="btn" data-rep="${x[0]}">${x[1]}</button>`)
          .join("")
      : '<span class="note">CSV download is not available in this view.</span>'
  }<button class="btn" data-print="fin" style="background:var(--b)">Print financial report</button></div></section>${backupSection()}${settingsSection()}${activityLogView()}${changeHistoryView()}`;
}
/** Owner: download a backup on demand (JSON restores; CSV opens in Excel). */
function backupSection() {
  if (!isOwnerView() || (state.mode === "cloud" && !(state.currentUser && state.currentUser.role === "Owner"))) return "";
  return `<section id="om-backup"><h2>Backup</h2><div class="f">${
    state.downloads
      ? '<button class="btn" data-bkp>Download backup (JSON)</button><button class="btn" data-bkcsv>Download backup (CSV)</button>'
      : '<span class="note">Downloads are not available in this view.</span>'
  }</div><p class="note">JSON is the file to restore from (see RESTORE.md). CSV has one row per record, client and the settings, for Excel. Both include every record you can see.</p></section>`;
}
/** First tracked month and financial-year start, used by every report. */
function settingsSection() {
  if (!roleCanSettings()) return "";
  const cur = state.startYear + "-" + String(state.startMonth).padStart(2, "0"),
    fy = +state.settings.fy || 7;
  return `<section id="om-settings"><h2>Reporting settings</h2><div class="f"><label>First tracked month<input type="month" data-cfs="1" value="${escapeHtml(cur)}"></label><label>Financial year starts in<select data-cfy="1">${FY_MONTHS.map((m, i) => `<option value="${i + 1}"${i + 1 === fy ? " selected" : ""}>${m}</option>`).join("")}</select></label></div><p class="note">The app tracks 9 months from the first tracked month. Changing it keeps bookings, holds, quotes and expenses on their calendar months (it is refused when a record would fall outside the new window). The financial year groups the Financials and Insights totals${state.settings.fy ? "" : " (not set yet: July, Pakistan's tax year, is used)"}.</p></section>`;
}

function renderBookingsTab(k) {
  const li =
    state.entries
      .filter(
        (e) =>
          e.t === "b" &&
          (!state.search.book ||
            [siteName(e.s), e.cl, e.ag, e.br].join(" ").toLowerCase().includes(state.search.book.toLowerCase())),
      )
      .map((e) => {
        const id = escapeHtml(e.id),
          dated = !!(e.sd && e.ed);
        return `<tr><td>${escapeHtml(siteName(e.s))}</td><td><input data-eb="${id}" data-f="cl" value="${escapeHtml(e.cl)}" style="width:140px" aria-label="Client"></td><td>${ef(e, "ag", { w: 110, label: "Agency", ph: "Agency" })}</td><td>${ef(e, "br", { w: 110, label: "Brand", ph: "Brand" })}</td><td class="dates">${ef(e, "sd", { k: "date", label: "Start date" })}${ef(e, "ed", { k: "date", label: "End date" })}<small class="note">${escapeHtml(state.monthLabels[e.m] || "")}${dated ? "" : " (whole months)"}</small></td><td>${dated ? escapeHtml(String(e.n)) : `<input type="number" min="1" max="9" data-eb="${id}" data-f="n" value="${e.n}" style="width:60px" aria-label="Months">`}</td><td>${ef(e, "foc", { k: "int", w: 60, min: 0, label: "FOC days", ph: "0" })}</td><td><input type="number" min="1" step="1000" data-eb="${id}" data-f="a" value="${e.a}" style="width:110px" aria-label="Monthly amount"></td><td>${formatNumber(billedMonthly(e) * Math.min(e.n, 9 - e.m))}${focShare(e) ? `<br><small class="note">FOC −${Math.round(focShare(e) * 100)}%</small>` : ""}</td><td><button class="lk" data-r3pdf="proof:${id}" title="Proof-of-display report (PDF)">${icon("pdf", "ic xs")} Proof</button><button class="x" data-del="${id}" aria-label="Delete booking">✕</button></td></tr>`;
      })
      .join("") || '<tr><td colspan="10" class="note">No bookings added yet.</td></tr>';
  return `<section><h2>Add a booking</h2><div class="f"><label>Site<select id="bs">${siteOptions()}</select></label><label>Client<input id="bc" placeholder="Client" required></label><label>Agency<input id="bag" placeholder="Agency (optional)"></label><label>Brand<input id="bbr" placeholder="Brand (optional)"></label><label>From<select id="bm">${monthOptions(9)}</select></label><label>Months<input id="bn" type="number" min="1" max="9" value="1" style="width:70px"></label><label>Start date<input id="bsd" type="date"></label><label>End date<input id="bed" type="date"></label><label>FOC days<input id="bfoc" type="number" min="0" step="1" style="width:80px" placeholder="0"></label><label>Monthly amount (full site, PKR)<input id="ba" type="number" min="0" step="1000" required></label><button class="btn" data-add="b">Add booking</button></div><p class="note">Dates are optional: when you give them they set the months and two bookings of a site cannot share a day. FOC (free of charge) days are inside the booked period: the site counts as occupied but those days are not billed, so the billed amount is the monthly amount less the FOC share of the period.</p></section>
    <section><h2>Bookings added here</h2><div class="f noprint"><label>Search<input data-q="book" value="${escapeHtml(state.search.book)}" placeholder="site, client, agency or brand, then Enter"></label></div><div class="sc"><table style="min-width:1150px"><thead><tr><th>Site</th><th>Client</th><th>Agency</th><th>Brand</th><th>Dates</th><th>Months</th><th>FOC days</th><th>Monthly</th><th>Billed total</th><th></th></tr></thead><tbody>${li}</tbody></table></div><p class="note">These are on top of the bookings already loaded from your sales sheets. Change any cell and it saves.</p></section>${campaignHistoryView()}`;
}

function renderExpensesTab(k) {
  const li =
    state.entries
      .filter((e) => e.t === "x")
      .map(
        (e) =>
          `<tr><td>${escapeHtml(siteName(e.s))}</td><td>${ef(e, "m", { k: "int", label: "Month", opts: state.monthLabels.slice(0, 9).map((l, i) => [i, l]) })}</td><td>${ef(e, "cat", { label: "Category", opts: [...new Set([...EXPENSE_CATEGORIES, e.cat].filter(Boolean))] })}</td><td><input type="number" min="1" step="100" data-eb="${escapeHtml(e.id)}" data-f="a" value="${e.a}" style="width:120px" aria-label="Expense amount"></td><td><button class="x" data-del="${escapeHtml(e.id)}" aria-label="Delete expense">✕</button></td></tr>`,
      )
      .join("") || '<tr><td colspan="5" class="note">No expenses added yet.</td></tr>';
  return `<section><h2>Add an expense</h2><div class="f"><label>Site<select id="xs">${siteOptions()}</select></label><label>Month<select id="xm">${monthOptions(9)}</select></label><label>Category<select id="xc">${EXPENSE_CATEGORIES.map((c) => `<option>${c}</option>`).join("")}</select></label><label>Amount (full site, PKR)<input id="xa" type="number" min="0" step="100"></label><button class="btn" data-add="x">Add expense</button></div></section>
    <section><h2>Expenses added here</h2><div class="sc"><table><thead><tr><th>Site</th><th>Month</th><th>Category</th><th>Amount</th><th></th></tr></thead><tbody>${li}</tbody></table></div><p class="note">Added on top of the costs already loaded from your expense sheets. Joint-venture shares apply automatically.</p></section>${paymentsView()}`;
}

function renderCashTab(k) {
  const tb = state.monthLabels
    .map(
      (m, i) =>
        `<tr><td>${m}</td><td>${formatNumber(k.rec[i])}</td><td>${formatNumber(k.paid[i])}</td><td class="${signClass(k.rec[i] - k.paid[i])}">${formatNumber(k.rec[i] - k.paid[i])}</td><td class="${signClass(k.cu[i])}">${formatNumber(k.cu[i])}</td></tr>`,
    )
    .join("");
  return `<section><h2>Cash flow</h2><div class="f"><label>Customers pay after (months)<select id="lag">${[0, 1, 2, 3].map((n) => `<option ${n === state.settings.lag ? "selected" : ""}>${n}</option>`).join("")}</select></label><span class="note">60 days after month-end is about 3 months (${state.monthLabels[0]} revenue arrives ${formatDate(new Date(state.startYear, state.startMonth - 1 + state.settings.lag, 1))}).</span></div><div class="sc"><table><thead><tr><th>Month</th><th>Received</th><th>Paid</th><th>Net</th><th>Cumulative</th></tr></thead><tbody>${tb}</tbody></table></div><p class="note">Costs run to ${state.monthLabels[8]}, so ${state.monthLabels[9]} to ${state.monthLabels[11]} only show late payments arriving. Rent, tax and PR are spread evenly by month here; if you pay them in advance, the real funding need is higher.</p></section>`;
}

const TAB_VIEWS = {
  users: renderUsersTab,
  dash: renderDashboardTab,
  sites: renderInventoryTab,
  plan: renderPlannerTab,
  cli: renderClientsTab,
  proof: renderFieldProofTab,
  inv: renderInvoicesTab,
  fin: renderFinancialsTab,
  ins: renderInsightsTab,
  rate: renderRateCardTab,
  pipe: renderPipelineTab,
  ar: renderReceivablesTab,
  rep: renderReportsTab,
  book: renderBookingsTab,
  exp: renderExpensesTab,
  map: renderMapTab,
  wo: renderWorkOrdersTab,
  perm: renderPermitsTab,
};

export function renderView(k) {
  return (TAB_VIEWS[state.activeTab] || renderCashTab)(k);
}
