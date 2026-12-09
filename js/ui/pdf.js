/**
 * Branded PDFs, built in the browser with the self-hosted jsPDF
 * (vendor/jspdf/jspdf.umd.min.js, loaded on first use; no CDN, CSP-safe):
 *   quote / proposal, invoice, and the client-facing proof-of-display report.
 * Each is downloaded, or handed to the share sheet (WhatsApp, mail, ...) when
 * the browser can share files (Web Share API level 2).
 */
import { state } from "../state.js";
import { today } from "../core/calendar.js";
import { addDays, monthLast, monthStart, sitePhotos } from "../core/availability.js";
import { bookingSpan, focShare, spanDays } from "../core/bookings.js";
import { buildInvoices, calc } from "../core/calculations.js";
import { siteById, siteInfo } from "../core/sites.js";
import { fmtDay } from "../core/round3.js";
import { formatNumber } from "../utils/format.js";

let libPromise = null;
export function loadPdfLib() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (!libPromise)
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "vendor/jspdf/jspdf.umd.min.js";
      s.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error("PDF library did not load")));
      s.onerror = () => {
        libPromise = null;
        reject(new Error("PDF library could not be loaded"));
      };
      document.head.appendChild(s);
    });
  return libPromise;
}

// ------------------------------------------------------------------ helpers
/** Standard PDF fonts cover Latin-1 only: map common punctuation, mark the rest with "?". */
export const pdfText = (s) =>
  String(s == null ? "" : s)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u201a]/g, "'")
    .replace(/[\u201c\u201d\u201e]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[\u00b7\u2022]/g, "\u00b7")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
const money = (n) => "PKR " + formatNumber(n);
const fileSafe = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "x";
const imgCache = new Map();
/** Any image URL -> { data: JPEG data URL, w, h } (null when it cannot be read). */
export function loadImage(url, max = 1400) {
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url))
    imgCache.set(
      url,
      (async () => {
        try {
          const r = await fetch(url, { mode: "cors", credentials: "omit" });
          if (!r.ok) return null;
          const bmp = await createImageBitmap(await r.blob());
          const k = Math.min(1, max / Math.max(bmp.width, bmp.height)),
            c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(bmp.width * k));
          c.height = Math.max(1, Math.round(bmp.height * k));
          const g = c.getContext("2d");
          g.fillStyle = "#fff";
          g.fillRect(0, 0, c.width, c.height);
          g.drawImage(bmp, 0, 0, c.width, c.height);
          return { data: c.toDataURL("image/jpeg", 0.82), w: c.width, h: c.height };
        } catch (e) {
          return null;
        }
      })(),
    );
  return imgCache.get(url);
}
const mapUrl = (lat, lng) => `https://www.openstreetmap.org/?mlat=${(+lat).toFixed(6)}&mlon=${(+lng).toFixed(6)}#map=17/${(+lat).toFixed(5)}/${(+lng).toFixed(5)}`;

const BRAND = [29, 91, 191],
  INK = [28, 33, 38],
  MUTED = [110, 118, 125],
  LINE = [218, 223, 228],
  SOFT = [243, 246, 245];
const W = 210,
  H = 297,
  M = 14;

/** A page cursor around a jsPDF document. */
function sheet(JsPDF, title) {
  const doc = new JsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: pdfText(title), creator: "Outdoor Manager", author: pdfText(state.settings.co || "") });
  const P = {
    doc,
    y: M,
    font(size = 10, style = "normal", color = INK) {
      doc.setFont("helvetica", style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
    },
    text(s, x, y, o) {
      doc.text(pdfText(s), x, y, o);
    },
    ensure(h) {
      if (P.y + h > H - 18) {
        doc.addPage();
        P.y = M + 4;
        return true;
      }
      return false;
    },
    rule(y = P.y) {
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.3);
      doc.line(M, y, W - M, y);
    },
    wrap(s, w) {
      return doc.splitTextToSize(pdfText(s), w);
    },
  };
  return P;
}

async function header(P, title, meta) {
  const { doc } = P;
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 4, "F");
  let x = M;
  const logo = await loadImage(state.settings.logo, 600);
  if (logo) {
    const k = Math.min(34 / logo.w, 16 / logo.h);
    doc.addImage(logo.data, "JPEG", M, 10, logo.w * k, logo.h * k);
    x = M + logo.w * k + 4;
  }
  P.font(15, "bold", BRAND);
  P.text(state.settings.co || "Your company", x, 16);
  P.font(8.5, "normal", MUTED);
  const sub = [state.settings.strn ? "STRN / NTN " + state.settings.strn : "", state.settings.addr || "", state.settings.phone || ""].filter(Boolean);
  sub.forEach((l, i) => P.text(l, x, 21 + i * 4));
  P.font(17, "bold", INK);
  P.text(title, W - M, 16, { align: "right" });
  P.font(9, "normal", MUTED);
  meta.forEach((l, i) => P.text(l, W - M, 22 + i * 4.5, { align: "right" }));
  P.y = Math.max(32, 22 + meta.length * 4.5, 21 + sub.length * 4) + 3;
  P.rule();
  P.y += 6;
}

function footer(P, note) {
  const { doc } = P,
    n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    P.font(7.5, "normal", MUTED);
    doc.setDrawColor(...LINE);
    doc.line(M, H - 12, W - M, H - 12);
    P.text(note, M, H - 7.5);
    P.text("Page " + i + " of " + n, W - M, H - 7.5, { align: "right" });
  }
}

function keyValues(P, x, y, w, rows) {
  rows.forEach(([k, v, link]) => {
    P.font(7.5, "normal", MUTED);
    P.text(String(k).toUpperCase(), x, y);
    P.font(9.5, "bold", link ? BRAND : INK);
    const lines = P.wrap(v || "-", w).slice(0, 2);
    P.doc.text(lines, x, y + 4);
    if (link) P.doc.link(x, y, w, 6, { url: link });
    y += 5 + lines.length * 4.2;
  });
  return y;
}

/** Photo + location / size block for one site. Returns the new y. */
async function siteBlock(P, s, extraRows = []) {
  P.ensure(62);
  const { doc } = P,
    top = P.y,
    i = siteInfo(s.id),
    ph = await loadImage(sitePhotos(s.id)[0]);
  doc.setFillColor(...SOFT);
  doc.roundedRect(M, top, 74, 52, 2, 2, "F");
  if (ph) {
    const k = Math.min(74 / ph.w, 52 / ph.h),
      w = ph.w * k,
      h = ph.h * k;
    doc.addImage(ph.data, "JPEG", M + (74 - w) / 2, top + (52 - h) / 2, w, h);
  } else {
    P.font(8, "normal", MUTED);
    P.text("No site photo yet", M + 37, top + 27, { align: "center" });
  }
  const x = M + 80,
    colW = (W - M - x) / 2 - 2;
  P.font(12, "bold", INK);
  P.text(s.n + (s.code ? "  (" + s.code + ")" : ""), x, top + 4);
  const where = i.adr || [s.area, s.city].filter(Boolean).join(", ") || "-";
  const left = [
    ["Location", where],
    ["Map pin", s.lat && s.lng ? (+s.lat).toFixed(5) + ", " + (+s.lng).toFixed(5) + "  (open map)" : "Not pinned yet", s.lat && s.lng ? mapUrl(s.lat, s.lng) : null],
    ["Size", (s.sz || "-") + (s.cat ? " · " + s.cat : "")],
  ];
  const right = [["Faces", String(s.faces || 1)], ["Daily impressions", i.imp ? formatNumber(i.imp) + " (" + (i.src || "estimate").toLowerCase() + ")" : "-"], ...extraRows];
  const y1 = keyValues(P, x, top + 11, colW, left),
    y2 = keyValues(P, x + colW + 4, top + 11, colW, right);
  P.y = Math.max(top + 56, y1 + 2, y2 + 2);
}

/** Simple table with a header row (repeated on new pages). cols: [{ h, w, align }] */
function table(P, cols, rows, { foot = [], size = 9 } = {}) {
  const { doc } = P,
    rh = size * 0.55 + 2.4;
  const head = () => {
    doc.setFillColor(...BRAND);
    doc.rect(M, P.y, W - 2 * M, rh + 1, "F");
    P.font(size - 0.5, "bold", [255, 255, 255]);
    let x = M + 2;
    cols.forEach((c) => {
      P.text(c.h, c.align === "right" ? x + c.w - 4 : x, P.y + rh - 1.2, c.align === "right" ? { align: "right" } : undefined);
      x += c.w;
    });
    P.y += rh + 1;
  };
  head();
  const line = (r, bold, shade) => {
    const wrapped = r.map((v, j) => P.wrap(v, cols[j].w - 4).slice(0, 3)),
      h = Math.max(...wrapped.map((l) => l.length)) * (size * 0.42) + 2.6;
    if (P.ensure(h + 2)) head();
    if (shade) {
      doc.setFillColor(...SOFT);
      doc.rect(M, P.y, W - 2 * M, h, "F");
    }
    P.font(size, bold ? "bold" : "normal", INK);
    let x = M + 2;
    wrapped.forEach((l, j) => {
      const c = cols[j];
      doc.text(l, c.align === "right" ? x + c.w - 4 : x, P.y + size * 0.42 + 0.6, c.align === "right" ? { align: "right" } : undefined);
      x += c.w;
    });
    P.y += h;
    doc.setDrawColor(...LINE);
    doc.line(M, P.y, W - M, P.y);
  };
  rows.forEach((r, i) => line(r, false, i % 2 === 1));
  foot.forEach((r) => line(r, true, false));
  P.y += 4;
}

function para(P, s, size = 8.5, color = MUTED) {
  P.font(size, "normal", color);
  const l = P.wrap(s, W - 2 * M);
  P.ensure(l.length * 4 + 2);
  P.doc.text(l, M, P.y);
  P.y += l.length * 4 + 2;
}
function heading(P, s) {
  P.ensure(12);
  P.font(11, "bold", BRAND);
  P.text(s, M, P.y);
  P.y += 6;
}
const genNote = () => (state.settings.co || "Outdoor Manager") + " · generated " + fmtDay(today);

// ------------------------------------------------------------------ quote / proposal
export async function quotePdf(id) {
  const q = state.entries.find((x) => x.t === "q" && x.id === id);
  if (!q) throw new Error("Quote not found");
  const JsPDF = await loadPdfLib(),
    no = "Q-" + String(q.dt || today).replace(/-/g, "").slice(2) + "-" + String(q.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase(),
    P = sheet(JsPDF, "Quotation " + no),
    sp = bookingSpan(q),
    days = spanDays(sp),
    foc = +q.foc || 0;
  await header(P, "QUOTATION", ["No. " + no, "Date " + fmtDay(q.dt || today), "Valid until " + fmtDay(addDays(q.dt || today, 14))]);
  P.font(8, "normal", MUTED);
  P.text("PREPARED FOR", M, P.y);
  P.text("CAMPAIGN", W / 2, P.y);
  P.font(11, "bold", INK);
  P.text(q.cl || "-", M, P.y + 5);
  P.text(sp ? fmtDay(sp.from) + " - " + fmtDay(sp.to) : "-", W / 2, P.y + 5);
  P.font(9, "normal", INK);
  const cli = state.clients[q.cl] || {};
  [q.ag ? "Agency: " + q.ag : "", q.br ? "Brand: " + q.br : "", cli.contact || "", cli.phone || "", cli.email || ""].filter(Boolean).forEach((l, i) => P.text(l, M, P.y + 10 + i * 4.3));
  [q.n + " month" + (q.n === 1 ? "" : "s") + (days ? " · " + days + " days" : ""), foc ? foc + " FOC (free) days included" : "No FOC days", q.ss.length + " site" + (q.ss.length === 1 ? "" : "s")].forEach((l, i) => P.text(l, W / 2, P.y + 10 + i * 4.3));
  P.y += 26;
  heading(P, "Sites");
  const lines = [];
  let list = 0;
  for (const sid of q.ss) {
    const s = siteById(sid),
      r = state.settings.rates[sid] ?? s.rate ?? 0;
    list += r * q.n;
    lines.push([s.n, s.sz || "-", formatNumber(r), String(q.n), formatNumber(r * q.n)]);
    await siteBlock(P, s, [
      ["Dates", sp ? fmtDay(sp.from) + " - " + fmtDay(sp.to) : "-"],
      ["Price", money(r) + " / month" + (foc ? " · " + foc + " FOC days" : "")],
    ]);
  }
  const disc = (list * (+q.d || 0)) / 100,
    focAmt = (list - disc) * (foc && days ? Math.min(1, foc / days) : 0),
    calcTotal = list - disc - focAmt,
    total = +q.price || 0,
    tax = (total * (+state.settings.tax || 0)) / 100;
  heading(P, "Price summary");
  const foot = [["List total", "", "", "", formatNumber(list)]];
  if (disc) foot.push(["Discount " + q.d + "%", "", "", "", "-" + formatNumber(disc)]);
  if (focAmt) foot.push(["FOC " + foc + " of " + days + " days", "", "", "", "-" + formatNumber(focAmt)]);
  if (Math.abs(calcTotal - total) >= 1) foot.push(["Price adjustment", "", "", "", formatNumber(total - calcTotal)]);
  foot.push(["Total (excl. sales tax)", "", "", "", formatNumber(total)]);
  foot.push(["Sales tax " + (state.settings.tax || 0) + "%", "", "", "", formatNumber(tax)]);
  foot.push(["Total incl. sales tax", "", "", "", formatNumber(total + tax)]);
  table(
    P,
    [
      { h: "Site", w: 74 },
      { h: "Size", w: 30 },
      { h: "Rate / month", w: 30, align: "right" },
      { h: "Months", w: 18, align: "right" },
      { h: "Amount (PKR)", w: 30, align: "right" },
    ],
    lines,
    { foot },
  );
  para(P, "Amounts in PKR. Availability is confirmed when the booking is placed; sites are held for 14 days from the quote date. FOC (free of charge) days are inside the campaign period and are not billed. Sales tax is charged at the rate in force on the invoice date.");
  footer(P, genNote() + " · quotation " + no);
  return { blob: P.doc.output("blob"), filename: "Quotation-" + no + "-" + fileSafe(q.cl) + ".pdf", title: "Quotation " + no + " for " + (q.cl || "") };
}

// ------------------------------------------------------------------ invoice
export async function invoicePdf(key) {
  const x = buildInvoices(calc()).find((i) => i.key === key);
  if (!x) throw new Error("Invoice not found");
  const JsPDF = await loadPdfLib(),
    P = sheet(JsPDF, "Invoice " + x.no),
    from = monthStart(x.m),
    to = monthLast(x.m),
    b = state.entries.find((e) => e.t === "b" && e.s === x.s.id && x.m >= e.m && x.m < e.m + e.n && (!x.cl || e.cl === x.cl)),
    sp = b && bookingSpan(b),
    pFrom = sp && sp.from > from ? sp.from : from,
    pTo = sp && sp.to < to ? sp.to : to,
    cli = state.clients[x.cl] || {};
  await header(P, "TAX INVOICE", ["No. " + x.no + (x.prov ? " (provisional)" : ""), "Date " + fmtDay(to), "Due " + fmtDay(x.due.toLocaleDateString("en-CA")), "Status " + x.st]);
  P.font(8, "normal", MUTED);
  P.text("BILL TO", M, P.y);
  P.text("SERVICE PERIOD", W / 2, P.y);
  P.font(11, "bold", INK);
  P.text(x.cl || "-", M, P.y + 5);
  P.text(fmtDay(pFrom) + " - " + fmtDay(pTo), W / 2, P.y + 5);
  P.font(9, "normal", INK);
  ["NTN / SNTN / CNIC: " + (cli.ntn || "not recorded"), cli.strn ? "STRN: " + cli.strn : "", cli.address || "", [cli.city, cli.phone].filter(Boolean).join(" · ")].filter(Boolean).forEach((l, i) => P.text(l, M, P.y + 10 + i * 4.3));
  [b && b.ag ? "Agency: " + b.ag : "", b && b.br ? "Brand: " + b.br : "", b && +b.foc ? +b.foc + " FOC days in the campaign" : ""].filter(Boolean).forEach((l, i) => P.text(l, W / 2, P.y + 10 + i * 4.3));
  P.y += 28;
  heading(P, "Site");
  await siteBlock(P, x.s, [
    ["Campaign dates", sp ? fmtDay(sp.from) + " - " + fmtDay(sp.to) : state.monthLabels[x.m] || "-"],
    ["FOC days", b && +b.foc ? String(+b.foc) + " (" + Math.round(focShare(b) * 100) + "% of the period not billed)" : "None"],
  ]);
  table(
    P,
    [
      { h: "Description", w: 122 },
      { h: "Amount (PKR)", w: 60, align: "right" },
    ],
    [["Outdoor advertising, " + x.s.n + " (" + (x.s.sz || "-") + "), " + (state.monthLabels[x.m] || "") + (b && +b.foc ? ", less FOC days" : ""), formatNumber(x.sub)]],
    {
      foot: [
        ["Subtotal", formatNumber(x.sub)],
        ["Sindh sales tax " + state.settings.tax + "%", formatNumber(x.tax)],
        ["Total due", formatNumber(x.tot)],
      ],
    },
  );
  para(P, "Payable by " + fmtDay(x.due.toLocaleDateString("en-CA")) + ". Please quote invoice number " + x.no + " with your payment." + (x.prov ? " This invoice number is provisional until the invoice is issued." : ""));
  footer(P, genNote() + " · invoice " + x.no);
  return { blob: P.doc.output("blob"), filename: "Invoice-" + fileSafe(x.no) + ".pdf", title: "Invoice " + x.no + " for " + (x.cl || "") };
}

// ------------------------------------------------------------------ proof of display
/** Proof-of-display report for one booking ("b:<id>") or every booking of a client ("c:<name>"). */
export async function proofPdf(ref) {
  const [kind, val] = [ref.slice(0, 1), ref.slice(2)];
  const books = state.entries.filter((e) => e.t === "b" && (kind === "b" ? e.id === val : e.cl === val)).map((b) => ({ b, sp: bookingSpan(b) })).filter((x) => x.sp);
  if (!books.length) throw new Error("No bookings for this report");
  books.sort((a, b) => a.sp.from.localeCompare(b.sp.from));
  const cl = books[0].b.cl || "",
    JsPDF = await loadPdfLib(),
    P = sheet(JsPDF, "Proof of display " + cl),
    from = books[0].sp.from,
    to = books.reduce((a, x) => (x.sp.to > a ? x.sp.to : a), from);
  await header(P, "PROOF OF DISPLAY", ["Report date " + fmtDay(today), "Campaign " + fmtDay(from) + " - " + fmtDay(to)]);
  P.font(8, "normal", MUTED);
  P.text("CLIENT", M, P.y);
  P.font(12, "bold", INK);
  P.text(cl, M, P.y + 5);
  P.font(9, "normal", INK);
  const ab = [...new Set(books.map((x) => [x.b.ag ? "Agency: " + x.b.ag : "", x.b.br ? "Brand: " + x.b.br : ""].filter(Boolean).join(" · ")).filter(Boolean))];
  ab.slice(0, 2).forEach((l, i) => P.text(l, M, P.y + 10 + i * 4.3));
  P.y += 14 + Math.min(2, ab.length) * 4.3;
  // summary
  const summary = books.map(({ b, sp }) => {
    const s = siteById(b.s),
      last = sp.to < today ? sp.to : today,
      ps = state.entries.filter((p) => p.t === "p" && p.s === b.s && p.d >= sp.from && p.d <= sp.to && p.img),
      daysDone = last >= sp.from ? spanDays({ from: sp.from, to: last }) : 0,
      dayN = new Set(ps.filter((p) => p.sh === "Day").map((p) => p.d)).size,
      nightN = new Set(ps.filter((p) => p.sh === "Night").map((p) => p.d)).size;
    return { b, sp, s, ps, daysDone, dayN, nightN, ver: ps.filter((p) => p.ps === "verified").length };
  });
  heading(P, "Summary");
  table(
    P,
    [
      { h: "Site", w: 62 },
      { h: "Period", w: 48 },
      { h: "Days live", w: 20, align: "right" },
      { h: "Day proofs", w: 18, align: "right" },
      { h: "Night proofs", w: 18, align: "right" },
      { h: "Verified", w: 16, align: "right" },
    ],
    summary.map((r) => [r.s.n, fmtDay(r.sp.from) + " - " + fmtDay(r.sp.to), String(r.daysDone), String(r.dayN), String(r.nightN), String(r.ver)]),
  );
  for (const r of summary) {
    P.doc.addPage();
    P.y = M + 4;
    heading(P, r.s.n + " · " + fmtDay(r.sp.from) + " - " + fmtDay(r.sp.to));
    await siteBlock(P, r.s, [["Campaign", fmtDay(r.sp.from) + " - " + fmtDay(r.sp.to)], ["Proof coverage", r.daysDone ? Math.round(((r.dayN + r.nightN) / (2 * r.daysDone)) * 100) + "% of day / night slots to date" : "Campaign not started"]]);
    // day by day log
    const days = [];
    for (let d = r.sp.from; d <= r.sp.to && d <= today && days.length < 400; d = addDays(d, 1)) days.push(d);
    const st = (d, sh) => {
      const p = r.ps.filter((x) => x.d === d && x.sh === sh).sort((a, b) => (b.ps === "verified") - (a.ps === "verified"))[0];
      return p ? (p.ps === "verified" ? "Verified" : p.ps === "issue" ? "Issue" : "Uploaded") + (p.by ? " (" + p.by + ")" : "") : "-";
    };
    if (days.length) {
      heading(P, "Daily log");
      table(
        P,
        [
          { h: "Date", w: 42 },
          { h: "Day photo", w: 70 },
          { h: "Night photo", w: 70 },
        ],
        days.map((d) => [fmtDay(d), st(d, "Day"), st(d, "Night")]),
        { size: 8 },
      );
    }
    // photos, two per row
    if (r.ps.length) {
      heading(P, "Photos");
      const list = r.ps.slice().sort((a, b) => a.d.localeCompare(b.d) || (a.sh === "Day" ? -1 : 1)),
        cw = (W - 2 * M - 6) / 2,
        ih = 62;
      for (let i = 0; i < list.length; i += 2) {
        P.ensure(ih + 14);
        for (let j = 0; j < 2 && i + j < list.length; j++) {
          const p = list[i + j],
            x = M + j * (cw + 6),
            im = await loadImage(p.img, 1200);
          P.doc.setFillColor(...SOFT);
          P.doc.rect(x, P.y, cw, ih, "F");
          if (im) {
            const k = Math.min(cw / im.w, ih / im.h);
            P.doc.addImage(im.data, "JPEG", x + (cw - im.w * k) / 2, P.y + (ih - im.h * k) / 2, im.w * k, im.h * k);
          } else {
            P.font(8, "normal", MUTED);
            P.text("Photo unavailable", x + cw / 2, P.y + ih / 2, { align: "center" });
          }
          P.font(8.5, "bold", INK);
          P.text(fmtDay(p.d) + " · " + p.sh + (p.ps === "verified" ? " · Verified" : ""), x, P.y + ih + 4.5);
          P.font(7.5, "normal", MUTED);
          P.text([p.by ? "Uploaded by " + p.by : "", p.up ? new Date(p.up).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "", p.note || ""].filter(Boolean).join(" · ").slice(0, 70), x, P.y + ih + 8.5);
        }
        P.y += ih + 13;
      }
    } else para(P, "No proof photos uploaded for this site yet.");
  }
  footer(P, genNote() + " · proof of display for " + cl);
  const what = kind === "b" ? siteById(books[0].b.s).n : "all-sites";
  return { blob: P.doc.output("blob"), filename: "Proof-of-display-" + fileSafe(cl) + "-" + fileSafe(what) + "-" + today + ".pdf", title: "Proof of display: " + cl };
}

// ------------------------------------------------------------------ deliver
/** Share sheet with the file when supported (WhatsApp, mail, ...), otherwise a download. */
export async function deliver(job, share) {
  if (share && typeof File === "function" && navigator.share && navigator.canShare) {
    const file = new File([job.blob], job.filename, { type: "application/pdf" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: job.title, text: job.title });
        return "shared";
      } catch (e) {
        if (e && e.name === "AbortError") return "cancelled";
      }
    }
  }
  await state.downloads.save({ filename: job.filename, data: job.blob });
  return share ? "downloaded-no-share" : "downloaded";
}
