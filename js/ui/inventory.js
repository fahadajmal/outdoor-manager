/**
 * Inventory views (photo grid, table filters, weekly calendar), the quick
 * book / hold panel, the booking basket and the site detail page.
 * Every value from the database or the user goes through escapeHtml.
 */
import { today } from "../core/calendar.js";
import { hasBookingClash, siteById, siteInfo } from "../core/sites.js";
import {
  STATUS_BADGE,
  STATUS_LABEL,
  TRACKED_MONTHS,
  addDays,
  holdAt,
  monthIndexOf,
  monthLast,
  monthStart,
  parseDate,
  shortDate,
  siteBookings,
  sitePhotos,
  siteStatus,
  statusOn,
  weekStarts,
  weekStatus,
} from "../core/availability.js";
import { isOwnerView, roleCan } from "../core/roles.js";
import { basket, inBasket } from "../data/basket.js";
import { state } from "../state.js";
import { escapeHtml, formatNumber } from "../utils/format.js";
import { icon } from "./icons.js";
import { siteRound3Section } from "./round3.js";

const e = escapeHtml;
const rateOf = (id) => state.settings.rates[id] ?? siteById(id).rate ?? 0;
const code = (s) => (s.code ? `<code class="tag">${e(s.code)}</code>` : "");
const badge = (st) => `<span class="badge ${STATUS_BADGE[st]}">${STATUS_LABEL[st]}</span>`;
export const canBook = () => roleCan("b");

// ------------------------------------------------------------------ filters
/** Shared filter test for every inventory view and the map. */
export function siteMatches(s) {
  const f = state.inventoryFilter,
    q = (state.search.sites || "").toLowerCase();
  return (
    (!f.c || s.city === f.c) &&
    (!f.a || s.area === f.a) &&
    (!f.v || s.ven === f.v) &&
    (!f.o || (s.own || "Own") === f.o) &&
    (!f.k || s.cat === f.k) &&
    (!f.st || siteStatus(s) === f.st) &&
    (!q || [s.n, s.cl, s.code, s.city, s.area, s.ven, siteInfo(s.id).adr].join(" ").toLowerCase().includes(q))
  );
}

export function filterBar(count) {
  const f = state.inventoryFilter,
    dst = (key) => [...new Set(state.sites.map((x) => x[key]).filter(Boolean))].sort(),
    sel = (fl, key, all, cur) =>
      `<select data-fl="${fl}" aria-label="${all}"><option value="">${all}</option>${dst(key)
        .map((x) => `<option${x === cur ? " selected" : ""}>${e(x)}</option>`)
        .join("")}</select>`,
    views = [
      ["grid", "grid", "Photo grid"],
      ["table", "list", "Table"],
      ["cal", "plan", "Availability calendar"],
    ];
  const stOpts = ["available", "booked", "held", ...(state.caps.siteStatus ? ["maintenance"] : [])];
  return `<section class="fbar noprint"><div class="fbar-row"><input class="fsearch" data-q="sites" value="${e(state.search.sites)}" placeholder="Search by name, code, client, road or city" aria-label="Search sites">${sel("c", "city", "All cities", f.c)}${sel("a", "area", "All areas", f.a)}${sel("k", "cat", "All types", f.k)}${sel("v", "ven", "All vendors", f.v)}<select data-fl="o" aria-label="Ownership"><option value="">Own and vendor</option>${["Own", "Vendor", "Joint venture"].map((o) => `<option${f.o === o ? " selected" : ""}>${o}</option>`).join("")}</select><select data-fl="st" aria-label="Status"><option value="">All statuses</option>${stOpts
    .map((x) => `<option value="${x}"${x === f.st ? " selected" : ""}>${STATUS_LABEL[x]}</option>`)
    .join("")}</select><div class="vsw" role="group" aria-label="View">${views
    .map(
      ([v, ic, lab]) =>
        `<button type="button" data-omview="${v}" class="${state.inventoryView === v ? "on" : ""}" aria-pressed="${state.inventoryView === v}" title="${lab}" aria-label="${lab}">${icon(ic, "ic sm")}</button>`,
    )
    .join("")}</div></div><div class="fbar-foot note">Showing <b>${count}</b> of ${state.sites.length} sites${basket().length ? ` · <b>${basket().length}</b> in basket` : ""}</div></section>`;
}

// ------------------------------------------------------------------ grid
export function basketButton(id, cls = "btn sm") {
  if (!canBook()) return "";
  const on = inBasket(id);
  return `<button type="button" class="${cls}${on ? " in" : ""}" data-ombsk="${e(id)}" aria-pressed="${on}">${icon(on ? "check" : "basket", "ic sm")}<span>${on ? "In basket" : "Basket"}</span></button>`;
}

export function gridView(sites) {
  if (!sites.length) return emptyCard("No sites match these filters.");
  const shown = sites.slice(0, state.gridLimit);
  const cards = shown
    .map((s) => {
      const st = siteStatus(s),
        ph = sitePhotos(s.id)[0],
        i = siteInfo(s.id),
        r = rateOf(s.id);
      return `<article class="scard"><button type="button" class="scard-img" data-omsite="${e(s.id)}" aria-label="Open ${e(s.n)}">${ph ? `<img src="${e(ph)}" alt="" loading="lazy">` : `<span class="noimg">${icon("image", "ic lg")}<small>No photo yet</small></span>`}<span class="scard-tl">${code(s)}</span><span class="scard-tr">${badge(st)}</span><span class="scard-bl">${s.cat ? `<span class="chip-s">${e(s.cat)}</span>` : ""}</span><span class="scard-br">${s.sz ? `<span class="chip-s mono">${e(s.sz)}</span>` : ""}</span></button><div class="scard-b"><h3>${e(s.n)}${s.own === "Vendor" ? ' <span class="badge vend" title="Rented from ' + e(s.ven || "a vendor") + '">Vendor</span>' : ""}</h3><p class="note one">${icon("pin", "ic xs")}${e(i.adr || [s.area, s.city].filter(Boolean).join(", ") || "No address yet")}</p><div class="scard-stats"><div><small>Daily reach</small><b class="mono">${i.imp ? formatNumber(i.imp) : "—"}</b></div><div><small>Client now</small><b>${e(st === "booked" ? statusOn(s.id, today).cl : "—")}</b></div></div><div class="scard-f"><div><small>Monthly rate</small><b class="mono rate">${r ? "PKR " + formatNumber(r) : "On request"}</b></div><div class="scard-acts"><button type="button" class="icon-btn" data-omsite="${e(s.id)}" aria-label="View details" title="View details">${icon("eye", "ic sm")}</button>${basketButton(s.id)}</div></div></div></article>`;
    })
    .join("");
  return `<div class="sgrid">${cards}</div>${sites.length > shown.length ? `<div class="more"><button type="button" class="btn-ghost" data-ommore="1">Show more (${sites.length - shown.length} left)</button></div>` : ""}`;
}

const emptyCard = (msg) => `<section><div class="empty">${icon("inbox", "ic lg")}<b>Nothing to show</b><span>${e(msg)}</span></div></section>`;

// ------------------------------------------------------------------ weekly calendar
export function calendarView(sites) {
  if (!sites.length) return emptyCard("No sites match these filters.");
  const W = weekStarts(6);
  const head = W.map((w, i) => `<th>W${i + 1}<br><span class="note">${shortDate(w)} – ${shortDate(addDays(w, 6))}</span></th>`).join("");
  const rows = sites
    .map((s) => {
      const cells = W.map((w) => {
        const r = weekStatus(s.id, w);
        if (r.k === "booked") return `<td><span class="cpill bk" title="Booked: ${e(r.cl)}">${e(r.cl)}</span></td>`;
        if (r.k === "held") return `<td><span class="cpill hd" title="On hold for ${e(r.cl)} until ${e(r.e.exp)}">Hold: ${e(r.cl)}</span></td>`;
        if (r.k === "out") return '<td><span class="cpill out" title="Outside the months tracked">—</span></td>';
        if (s.st === "maintenance") return '<td><span class="cpill mt">Maintenance</span></td>';
        return canBook()
          ? `<td><button type="button" class="cpill fr" data-omquick="${e(s.id)}|${r.m}" title="Book or hold from ${e(state.monthLabels[r.m])}">+ Available</button></td>`
          : '<td><span class="cpill fr">Available</span></td>';
      }).join("");
      return `<tr><td><button type="button" class="site-lk" data-omsite="${e(s.id)}">${code(s)}<span><b>${e(s.n)}</b><small class="note">${rateOf(s.id) ? "PKR " + formatNumber(rateOf(s.id)) + "/mo" : ""}</small></span></button></td>${cells}</tr>`;
    })
    .join("");
  return `<section><h2>Availability, next 6 weeks</h2><p class="note">Bookings and holds are monthly, so a week shows as booked when its month is booked. Click an available week to book or hold that site.</p><div class="sc"><table class="cal"><thead><tr><th>Site</th>${head}</tr></thead><tbody>${rows}</tbody></table></div><div class="leg-row note"><span class="cpill bk">Booked</span><span class="cpill hd">On hold</span><span class="cpill fr">Available</span>${state.caps.siteStatus ? '<span class="cpill mt">Maintenance</span>' : ""}</div></section>`;
}

// ------------------------------------------------------------------ quick book / hold
export function quickPanel() {
  const q = state.quick;
  if (!q || !canBook()) return "";
  const s = siteById(q.s),
    max = TRACKED_MONTHS - q.m;
  return `<section class="quick" id="om-quick"><div class="quick-h"><h2>Book or hold ${e(s.n)}</h2><button type="button" class="icon-btn" data-omqx="1" aria-label="Close">${icon("close", "ic sm")}</button></div><div class="f"><label>Client<input id="omq-cl" list="om-clients" placeholder="Client name"></label><label>From<select id="omq-m">${state.monthLabels
    .slice(0, TRACKED_MONTHS)
    .map((l, i) => `<option value="${i}"${i === q.m ? " selected" : ""}>${l}</option>`)
    .join("")}</select></label><label>Months<input id="omq-n" type="number" min="1" max="${max}" value="1" style="width:80px"></label><label>Monthly amount (full site, PKR)<input id="omq-a" type="number" min="0" step="1000" value="${rateOf(q.s) || ""}"></label><label>Hold until<input id="omq-exp" type="date" value="${addDays(today, 7)}"></label><button type="button" class="btn" data-omqb="1">Add booking</button><button type="button" class="btn-ghost" data-omqh="1">Place hold</button></div>${clientDatalist()}</section>`;
}
export const clientDatalist = () =>
  `<datalist id="om-clients">${Object.keys(state.clients)
    .sort()
    .map((n) => `<option value="${e(n)}">`)
    .join("")}</datalist>`;

// ------------------------------------------------------------------ basket
export function basketCheck() {
  const d = state.basketDraft,
    ids = basket(),
    m = Math.max(0, Math.min(TRACKED_MONTHS - 1, +d.m || 0)),
    n = Math.max(1, Math.floor(+d.n || 1)),
    disc = Math.max(0, Math.min(90, +d.d || 0));
  const rows = ids.map((id) => {
    const s = siteById(id),
      r = rateOf(id),
      clash = hasBookingClash(id, m, n),
      hold = Array.from({ length: n }, (_, i) => holdAt(id, m + i)).find(Boolean);
    return { s, r, clash, hold, amount: r * n };
  });
  const sub = rows.reduce((a, x) => a + x.amount, 0);
  return { rows, m, n, disc, sub, total: sub * (1 - disc / 100), past: m + n > TRACKED_MONTHS, clashes: rows.filter((x) => x.clash) };
}

export function basketSummaryHtml() {
  const c = basketCheck();
  const lines = c.rows
    .map(
      (x) =>
        `<tr><td>${code(x.s)} ${e(x.s.n)}</td><td class="num">${x.r ? formatNumber(x.r) : "—"}</td><td class="num">${formatNumber(x.amount)}</td><td>${x.clash ? '<span class="badge bad">Booked in these months</span>' : x.hold ? `<span class="badge warn">Held for ${e(x.hold.cl)}</span>` : '<span class="badge ok">Available</span>'}</td><td><button type="button" class="x" data-ombrm="${e(x.s.id)}" aria-label="Remove ${e(x.s.n)} from basket">✕</button></td></tr>`,
    )
    .join("");
  const warn = c.past
    ? `<div class="warn">The range runs past ${e(state.monthLabels[TRACKED_MONTHS - 1])}, the last month tracked. Shorten it.</div>`
    : c.clashes.length
      ? `<div class="warn">${c.clashes.length} site${c.clashes.length > 1 ? "s are" : " is"} already booked in ${e(state.monthLabels[c.m])}${c.n > 1 ? " – " + e(state.monthLabels[Math.min(TRACKED_MONTHS - 1, c.m + c.n - 1)]) : ""}. Remove ${c.clashes.length > 1 ? "them" : "it"} or change the dates to create bookings; a quote is still possible.</div>`
      : "";
  return `<div class="sc"><table><thead><tr><th>Site</th><th>Monthly rate</th><th>For ${c.n} month${c.n > 1 ? "s" : ""}</th><th>Availability</th><th></th></tr></thead><tbody>${lines}</tbody></table></div>${warn}<div class="btotal"><span>Subtotal <b class="mono">PKR ${formatNumber(c.sub)}</b></span><span>Discount <b class="mono">${c.disc}%</b></span><span class="grand">Total <b class="mono" id="omb-total">PKR ${formatNumber(c.total)}</b></span></div>`;
}

export function basketView() {
  if (!state.basketOpen || !canBook()) return "";
  const ids = basket(),
    d = state.basketDraft;
  if (!ids.length)
    return `<section class="basket" id="om-basket"><div class="quick-h"><h2>${icon("basket", "ic")} Booking basket</h2><button type="button" class="icon-btn" data-ombclose="1" aria-label="Close basket">${icon("close", "ic sm")}</button></div><div class="empty">${icon("basket", "ic lg")}<b>Your basket is empty</b><span>Add sites from the grid, the table or a site's page.</span></div></section>`;
  return `<section class="basket" id="om-basket"><div class="quick-h"><h2>${icon("basket", "ic")} Booking basket <span class="cnt-pill">${ids.length}</span></h2><button type="button" class="icon-btn" data-ombclose="1" aria-label="Close basket">${icon("close", "ic sm")}</button></div><div class="f"><label>Client<input id="omb-cl" data-ombd="cl" list="om-clients" value="${e(d.cl)}" placeholder="Client name"></label><label>Agency<input id="omb-ag" data-ombd="ag" value="${e(d.ag || "")}" placeholder="optional"></label><label>Brand<input id="omb-br" data-ombd="br" value="${e(d.br || "")}" placeholder="optional"></label><label>From<select id="omb-m" data-ombd="m">${state.monthLabels
    .slice(0, TRACKED_MONTHS)
    .map((l, i) => `<option value="${i}"${i === +d.m ? " selected" : ""}>${l}</option>`)
    .join("")}</select></label><label>Months<input id="omb-n" data-ombd="n" type="number" min="1" max="9" value="${+d.n || 1}" style="width:80px"></label><label>Discount %<input id="omb-d" data-ombd="d" type="number" min="0" max="90" value="${+d.d || 0}" style="width:90px"></label></div><div id="omb-sum">${basketSummaryHtml()}</div><div class="f bacts"><button type="button" class="btn-cta" data-ombq="1">${icon("inv", "ic sm")}<span>Create one quote</span></button><button type="button" class="btn" data-ombb="1"${basketCheck().clashes.length || basketCheck().past ? " disabled" : ""}>${icon("book", "ic sm")}<span>Create ${ids.length} booking${ids.length > 1 ? "s" : ""}</span></button><button type="button" class="lk" data-ombclr="1">Empty basket</button></div>${clientDatalist()}</section>`;
}

// ------------------------------------------------------------------ site detail
export function siteDetailView(k) {
  const s = state.sites.find((x) => x.id === state.siteDetail);
  if (!s) return "";
  const row = k.rows.find((r) => r.s.id === s.id) || {},
    i = siteInfo(s.id),
    st = siteStatus(s),
    photos = sitePhotos(s.id),
    editable = roleCan("s") && state.entries.some((x) => x.t === "s" && x.id === s.id),
    r = rateOf(s.id);
  const gal = photos.length
    ? `<a class="gal-main" href="${e(photos[0])}" target="_blank" rel="noopener"><img src="${e(photos[0])}" alt="${e(s.n)}"></a><div class="gal-thumbs">${photos
        .map(
          (u, n) =>
            `<div class="gal-t${n === 0 ? " cover" : ""}"><a href="${e(u)}" target="_blank" rel="noopener"><img src="${e(u)}" alt="Photo ${n + 1}" loading="lazy"></a>${n === 0 ? '<span class="cover-tag">Cover</span>' : ""}${isOwnerView() ? `<button type="button" class="gal-rm" data-omgrm="${e(s.id)}|${n}" aria-label="Remove photo ${n + 1}" title="Remove photo (Owner)">${icon("trash", "ic xs")}</button>` : ""}${n > 0 && editable ? `<button type="button" class="gal-cv" data-omgcv="${e(s.id)}|${n}" title="Make cover">Cover</button>` : ""}</div>`,
        )
        .join("")}</div>`
    : `<div class="gal-main empty-ph">${icon("image", "ic lg")}<span>No photos yet</span></div>`;
  const spec = [
    ["Monthly rate (full site)", r ? "PKR " + formatNumber(r) : "On request", "mono hi"],
    ["Size", s.sz || "—", "mono"],
    ["Type / format", s.cat || "—"],
    ["Company share", s.sh < 1 ? (s.sh * 100).toFixed(1) + "%" : "Own"],
    ["Ownership", s.own || "Own"],
    ["Vendor / media owner", s.ven || "—"],
    ...(s.own === "Vendor" ? [["Vendor rent / month", row.cost != null ? "PKR " + formatNumber(row.cost / 9 / (s.sh || 1)) : "—", "mono"]] : []),
    ["City / area", [s.city, s.area].filter(Boolean).join(", ") || "—"],
    ["Faces", s.faces || 1, "mono"],
    ["Daily impressions", i.imp ? formatNumber(i.imp) + " (" + (i.src || "Estimate") + ")" : "—", "mono"],
    ["Permit expiry", (state.settings.permits[s.id] || {}).exp || s.perm || "—", "mono"],
    ["Coordinates", s.lat && s.lng ? s.lat.toFixed(5) + ", " + s.lng.toFixed(5) : "Not on map yet", "mono"],
    ["Avg cost / month", row.cost != null ? "PKR " + formatNumber(row.cost / 9) : "—", "mono"],
  ];
  const B = siteBookings(s.id),
    H = state.entries.filter((x) => x.t === "h" && x.s === s.id && (x.exp || "") >= today);
  const brows =
    B.map(
      ({ e: b, st: bs }) =>
        `<tr><td>${e(b.cl)}</td><td>${e(state.monthLabels[b.m] || "")} – ${e(state.monthLabels[Math.min(11, b.m + b.n - 1)] || "")}</td><td class="num">${formatNumber(b.a)}</td><td>${bs}</td></tr>`,
    ).join("") +
    H.map(
      (h) =>
        `<tr><td>${e(h.cl)}</td><td>${e(state.monthLabels[h.m] || "")} – ${e(state.monthLabels[Math.min(11, h.m + h.n - 1)] || "")}</td><td class="note">until ${e(h.exp)}</td><td>Hold</td></tr>`,
    ).join("");
  return `<div class="dhead"><button type="button" class="icon-btn" data-omback="1" aria-label="Back to inventory" title="Back">${icon("left", "ic sm")}</button><div class="dhead-t"><div class="dmeta">${code(s)}${badge(st)}<span class="note">${photos.length} photo${photos.length === 1 ? "" : "s"} in gallery</span></div><h2 class="dtitle">${e(s.n)}</h2><p class="note">${icon("pin", "ic xs")} ${e(i.adr || [s.area, s.city].filter(Boolean).join(", ") || "No address yet")}</p></div><div class="ph-acts">${basketButton(s.id, "btn-ghost")}${editable ? `<button type="button" class="btn" data-se="${e(s.id)}">${icon("edit", "ic sm")}<span>Edit</span></button>` : ""}</div></div>
  <div class="dgrid"><section class="gal"><h2>Photo gallery</h2>${gal}${editable && state.assets ? `<label class="upl">${icon("upload", "ic sm")}<span>Add photo</span><input type="file" accept="image/*" data-omgup="${e(s.id)}"></label>` : ""}${isOwnerView() && photos.length ? '<p class="note">Removing a photo takes it off this site; only the Owner can do this.</p>' : ""}</section>
  <section class="specs"><h2>Specifications</h2><dl>${spec.map(([a, b, c]) => `<div><dt>${a}</dt><dd class="${c || ""}">${e(b)}</dd></div>`).join("")}</dl>${i.spec ? `<p class="note">${e(i.spec)}</p>` : ""}</section></div>
  ${monthCalendar(s)}
  ${siteRound3Section(s.id)}
  <section><h2>Bookings and holds</h2><div class="sc"><table><thead><tr><th>Client</th><th>Months</th><th>Monthly (full site)</th><th>Status</th></tr></thead><tbody>${brows}</tbody></table></div></section>`;
}

function monthCalendar(s) {
  const m = Math.max(0, Math.min(TRACKED_MONTHS - 1, state.detailMonth ?? Math.max(0, state.currentMonthIndex)));
  const first = monthStart(m),
    last = monthLast(m),
    lead = (parseDate(first).getDay() + 6) % 7;
  let cells = "",
    cnt = { booked: 0, held: 0, free: 0 };
  for (let i = 0; i < lead; i++) cells += '<span class="dc pad"></span>';
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const r = statusOn(s.id, d),
      k = s.st === "maintenance" && r.k === "free" ? "mt" : r.k;
    if (cnt[r.k] != null) cnt[r.k]++;
    cells += `<span class="dc ${k}${d === today ? " now" : ""}" title="${e(d)}: ${r.k === "booked" ? "Booked, " + e(r.cl) : r.k === "held" ? "On hold, " + e(r.cl) : k === "mt" ? "Maintenance" : "Available"}"><b>${+d.slice(8)}</b>${r.k === "booked" || r.k === "held" ? `<i>${e(r.cl)}</i>` : ""}</span>`;
  }
  return `<section><div class="quick-h"><h2>Availability, ${e(state.monthLabels[m])}</h2><div class="mnav"><button type="button" class="pg" data-omdm="${m - 1}" aria-label="Previous month" ${m <= 0 ? "disabled" : ""}>${icon("left", "ic sm")}</button><button type="button" class="pg" data-omdm="${m + 1}" aria-label="Next month" ${m >= TRACKED_MONTHS - 1 ? "disabled" : ""}>${icon("chevron", "ic sm")}</button></div></div><div class="mcal"><span class="dh">Mon</span><span class="dh">Tue</span><span class="dh">Wed</span><span class="dh">Thu</span><span class="dh">Fri</span><span class="dh">Sat</span><span class="dh">Sun</span>${cells}</div><div class="leg-row note"><span class="cpill bk">Booked ${cnt.booked}</span><span class="cpill hd">On hold ${cnt.held}</span><span class="cpill fr">Free ${cnt.free}</span></div></section>`;
}

export const monthOfToday = () => monthIndexOf(today);
