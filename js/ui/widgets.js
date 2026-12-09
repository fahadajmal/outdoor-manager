/** Small HTML building blocks: SVG line chart, <option> lists, planner hold cells. */
import { today } from "../core/calendar.js";
import { state } from "../state.js";
import { escapeHtml } from "../utils/format.js";

export const holdCell = (s, m) => {
  const h = state.entries.find((e) => e.t === "h" && e.s === s.id && m >= e.m && m < e.m + e.n && e.exp >= today);
  return h ? `<td class="o" title="Hold until ${h.exp}">Hold: ${escapeHtml(h.cl)}</td>` : '<td class="o">Open</td>';
};

export function chartSvg(lab, ser, h = 190) {
  const W = 640,
    pl = 30,
    pb = 20,
    pt = 8,
    ih = h - pb - pt,
    iw = W - pl - 6,
    clean = (v) => (Number.isFinite(+v) ? +v : 0),
    all = ser.flatMap((s) => s.d.map(clean));
  if (!lab.length) return '<div class="empty"><b>No data yet</b><span>The chart appears once there are sites.</span></div>';
  let hi = Math.max(0, ...all),
    lo = Math.min(0, ...all);
  if (hi === lo) hi = 1;
  const y = (v) => pt + ((hi - v) / (hi - lo)) * ih,
    g = iw / lab.length,
    bw = (g * 0.8) / ser.length;
  let o = `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="Chart">`;
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    o += `<line x1="${pl}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pl - 4}" y="${y(v) + 3}" text-anchor="end" font-size="9" fill="var(--mut)">${(v / 1e6).toFixed(0)}</text>`;
  }
  ser.forEach((s, k) =>
    s.d.map(clean).forEach((v, i) => {
      const x = pl + i * g + g * 0.1 + k * bw,
        a = y(0),
        b = y(v);
      o += `<rect x="${x}" y="${Math.min(a, b)}" width="${bw}" height="${Math.max(Math.abs(b - a), 0.5)}" fill="${typeof s.c === "function" ? s.c(v) : s.c}"/>`;
    }),
  );
  lab.forEach(
    (l, i) =>
      (o += `<text x="${pl + i * g + g / 2}" y="${h - 6}" text-anchor="middle" font-size="9" fill="var(--mut)">${escapeHtml(l)}</text>`),
  );
  return o + "</svg>";
}

/** Inline editor for one field of a record (handled by inlineEdit in events.js). */
export function ef(e, f, { k = "text", w = 120, label = f, req = false, ph = "", opts = null, min = null } = {}) {
  const v = e[f] === undefined || e[f] === null ? "" : e[f];
  const a = `data-ef="${escapeHtml(e.id)}" data-f="${f}" data-k="${k}"${req ? ' data-req="1"' : ""} aria-label="${escapeHtml(label)}"`;
  if (opts)
    return `<select ${a}>${opts.map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${escapeHtml(val)}"${String(val) === String(v) ? " selected" : ""}>${escapeHtml(lab)}</option>`; }).join("")}</select>`;
  const type = k === "num" || k === "int" ? "number" : k === "date" ? "date" : "text";
  return `<input type="${type}" ${a} value="${escapeHtml(v)}"${ph ? ` placeholder="${escapeHtml(ph)}"` : ""}${min !== null ? ` min="${min}"` : ""}${k === "date" ? "" : ` style="width:${w}px"`}>`;
}

export const siteOptions = () => state.sites.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.n)}</option>`).join("");

export const monthOptions = (n) =>
  state.monthLabels
    .slice(0, n)
    .map((m, i) => `<option value="${i}">${m}</option>`)
    .join("");
