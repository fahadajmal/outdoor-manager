/** Number, date, HTML and CSV formatting helpers (pure). */

export const formatDate = (d) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export const toCsv = (r) =>
  r
    .map((a) =>
      a
        .map((x) => {
          x = String(x);
          return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
        })
        .join(","),
    )
    .join("\n");

export function invoiceHash(id) {
  let x = 0;
  for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return x.toString(36).toUpperCase().padStart(4, "0").slice(-4);
}

export const sum = (a) => a.reduce((x, y) => x + y, 0);

export const formatNumber = (n) => Math.round(n).toLocaleString("en-US");

export const formatMillions = (n) => (n < 0 ? "−" : "") + (Math.abs(n) / 1e6).toFixed(1) + "M";

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const signClass = (n) => (n < 0 ? "neg" : "pos");
