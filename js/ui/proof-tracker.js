/**
 * Daily day / night proof tracker: for one booking, a strip of days from its
 * first to last day, and for the selected day a Day and a Night photo slot.
 * Field and Owner upload; only the Owner verifies (enforced by the database).
 */
import { today } from "../core/calendar.js";
import { TRACKED_MONTHS, addDays, monthLast, monthStart, parseDate } from "../core/availability.js";
import { isOwnerView, roleCan } from "../core/roles.js";
import { siteById } from "../core/sites.js";
import { state } from "../state.js";
import { escapeHtml as e, formatNumber, ratio } from "../utils/format.js";
import { icon } from "./icons.js";
import { pdfButtons } from "./round3.js";

export const SHIFTS = ["Day", "Night"];
export const proofFor = (sid, d, sh) =>
  state.entries.filter((x) => x.t === "p" && x.s === sid && x.d === d && x.sh === sh).sort((a, b) => (b.img ? 1 : 0) - (a.img ? 1 : 0))[0];
export const proofStatus = (p) => (!p ? "missing" : p.ps === "verified" ? "verified" : p.ps === "issue" ? "issue" : "pending");
const LABEL = { missing: "Not uploaded", pending: "Pending", verified: "Verified", issue: "Issue" };
const BADGE = { missing: "mut", pending: "warn", verified: "ok", issue: "bad" };

export function trackerBookings() {
  return state.entries
    .filter((x) => x.t === "b" && x.m < TRACKED_MONTHS)
    .sort((a, b) => a.m - b.m || String(a.cl).localeCompare(String(b.cl)));
}
export function bookingDays(b) {
  const a = monthStart(b.m),
    z = monthLast(Math.min(TRACKED_MONTHS - 1, b.m + b.n - 1)),
    out = [];
  for (let d = a; d <= z && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
function currentBooking(list) {
  const cur = list.find((b) => b.id === state.ptBooking);
  if (cur) return cur;
  const live = list.find((b) => state.currentMonthIndex >= b.m && state.currentMonthIndex < b.m + b.n);
  return live || list[0];
}
const fmtTime = (s) => {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d) ? "" : d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function proofTrackerView() {
  const list = trackerBookings();
  if (!list.length)
    return '<section class="pt"><h2>Daily proof tracker</h2><div class="empty">' + icon("proof", "ic lg") + "<b>No bookings to track</b><span>Bookings show here so the field team can upload a day and a night photo for every day of a campaign.</span></div></section>";
  const b = currentBooking(list);
  state.ptBooking = b.id;
  const s = siteById(b.s),
    days = bookingDays(b);
  if (!days.includes(state.ptDay)) state.ptDay = days.includes(today) ? today : days[0];
  let uploaded = 0,
    verified = 0,
    issues = 0;
  const chips = days
    .map((d) => {
      const st = SHIFTS.map((sh) => proofStatus(proofFor(b.s, d, sh)));
      st.forEach((x) => {
        if (x !== "missing") uploaded++;
        if (x === "verified") verified++;
        if (x === "issue") issues++;
      });
      const cls = st.includes("issue") ? "bad" : st.every((x) => x === "verified") ? "ok" : st.every((x) => x !== "missing") ? "info" : st.some((x) => x !== "missing") ? "warn" : d < today ? "late" : "";
      const dt = parseDate(d);
      return `<button type="button" class="dchip ${cls}${d === state.ptDay ? " on" : ""}${d > today ? " fut" : ""}${d === today ? " now" : ""}" data-omday="${d}" aria-pressed="${d === state.ptDay}" title="${d}: Day ${LABEL[st[0]]}, Night ${LABEL[st[1]]}"><small>${dt.toLocaleDateString("en-GB", { weekday: "short" })}</small><b>${dt.getDate()}</b><span class="dots">${st.map((x, i) => `<i class="${BADGE[x]}" aria-hidden="true">${i ? "N" : "D"}</i>`).join("")}</span></button>`;
    })
    .join("");
  const total = days.length * 2,
    pctU = Math.round((ratio(uploaded, total) || 0) * 100),
    pctV = Math.round((ratio(verified, total) || 0) * 100);
  const canUp = roleCan("p") && !!state.assets,
    canVf = isOwnerView() && state.caps.proofReview;
  const slots = SHIFTS.map((sh) => {
    const p = proofFor(b.s, state.ptDay, sh),
      st = proofStatus(p);
    const ph = p && p.img ? `<a href="${e(p.img)}" target="_blank" rel="noopener" class="slot-img"><img src="${e(p.img)}" alt="${sh} proof ${e(state.ptDay)}"></a>` : `<div class="slot-img none">${icon(sh === "Day" ? "sun" : "moon", "ic lg")}<span>${p ? "No photo, note only" : "No photo yet"}</span></div>`;
    const meta = p
      ? `<dl class="slot-meta"><div><dt>Uploaded</dt><dd>${e(fmtTime(p.up) || p.d)}</dd></div><div><dt>By</dt><dd>${e(p.by || "—")}</dd></div>${p.note ? `<div><dt>Note</dt><dd>${e(p.note)}</dd></div>` : ""}${p.rn ? `<div><dt>Review</dt><dd>${e(p.rn)}</dd></div>` : ""}</dl>`
      : "";
    const up = canUp
      ? `<label class="upl">${icon("upload", "ic sm")}<span>${p && p.img ? "Replace photo" : "Upload " + sh.toLowerCase() + " photo"}</span><input type="file" accept="image/*" data-omup="${e(b.s)}|${state.ptDay}|${sh}" aria-label="Upload ${sh} photo for ${e(state.ptDay)}"></label>`
      : "";
    const vf =
      canVf && p
        ? `<div class="slot-vf"><button type="button" class="btn sm" data-omvf="${e(p.id)}|verified"${st === "verified" ? " disabled" : ""}>${icon("check", "ic sm")}<span>Verify</span></button><input class="rn" data-omrn="${e(p.id)}" placeholder="Issue note (optional)" aria-label="Issue note" value="${e(p.rn || "")}"><button type="button" class="btn-ghost sm" data-omvf="${e(p.id)}|issue"${st === "issue" ? " disabled" : ""}>${icon("alert", "ic sm")}<span>Flag issue</span></button>${st !== "pending" ? `<button type="button" class="lk" data-omvf="${e(p.id)}|pending">Undo</button>` : ""}</div>`
        : "";
    return `<div class="slot ${BADGE[st]}"><div class="slot-h">${icon(sh === "Day" ? "sun" : "moon", "ic sm")}<b>${sh}</b><span class="badge ${BADGE[st]}">${LABEL[st]}</span></div>${ph}${meta}${up}${vf}</div>`;
  }).join("");
  return `<section class="pt"><div class="quick-h"><h2>Daily proof tracker</h2><label class="pt-sel">Booking<select data-ombk="1" aria-label="Booking">${list
    .map((x) => `<option value="${e(x.id)}"${x.id === b.id ? " selected" : ""}>${e(siteById(x.s).n)} · ${e(x.cl)} · ${e(state.monthLabels[x.m] || "")}${x.n > 1 ? " – " + e(state.monthLabels[Math.min(TRACKED_MONTHS - 1, x.m + x.n - 1)] || "") : ""}</option>`)
    .join("")}</select></label><span class="pt-pdf">${pdfButtons("proof:" + b.id, "Proof report")}</span></div>
  <div class="pt-prog"><div class="pt-nums"><span><b>${verified}</b> of ${total} photos verified</span><span><b>${uploaded}</b> uploaded</span>${issues ? `<span class="neg"><b>${issues}</b> with issues</span>` : ""}<span class="note">${days.length} days × day and night · ${e(s.n)}</span></div><div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctV}" aria-label="Verified"><i class="v" style="width:${pctV}%"></i><i class="u" style="width:${Math.max(0, pctU - pctV)}%"></i></div></div>
  <div class="dstrip" id="om-dstrip">${chips}</div>
  <h3 class="pt-day">${e(parseDate(state.ptDay).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</h3>
  <div class="slots">${slots}</div>
  ${isOwnerView() && !state.caps.proofReview ? '<p class="note">Verifying photos turns on after the database upgrade (migration 20261208000000_features.sql).</p>' : ""}${!canUp && !isOwnerView() ? '<p class="note">The field team uploads photos here; the Owner verifies them.</p>' : ""}<p class="note">Progress: ${formatNumber(pctU)}% uploaded, ${formatNumber(pctV)}% verified.</p></section>`;
}

/** After a render: bring the selected day into view inside the strip (not the page). */
export function scrollStrip() {
  const strip = document.getElementById("om-dstrip"),
    on = strip && strip.querySelector(".dchip.on");
  if (on) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2);
}
