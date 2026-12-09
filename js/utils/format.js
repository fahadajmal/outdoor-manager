/** Number, date, HTML and CSV formatting helpers (pure). */

export const formatDate = (d) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export const toCsv = (r) =>
  r
    .map((a) =>
      a
        .map((x) => {
          // a text cell starting with = + - @ would run as a formula in Excel: prefix it with '
          if (typeof x === "string" && /^[=+\-@\t\r]/.test(x) && !/^-?\d+(\.\d+)?$/.test(x)) x = "'" + x;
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

/** Never prints NaN / Infinity: anything that is not a finite number shows as "n/a". */
export const formatNumber = (n) => (Number.isFinite(+n) ? Math.round(+n).toLocaleString("en-US") : "n/a");
/** a / b, or null when b is 0, missing or the result is not a finite number (no NaN% anywhere). */
export const ratio = (a, b) => (+b > 0 && Number.isFinite(+a / +b) ? +a / +b : null);
export const pctText = (a, b) => (ratio(a, b) === null ? "n/a" : Math.round(ratio(a, b) * 100) + "%");

export const formatMillions = (n) => (Number.isFinite(+n) ? (n < 0 ? "−" : "") + (Math.abs(n) / 1e6).toFixed(1) + "M" : "n/a");

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const signClass = (n) => (n < 0 ? "neg" : "pos");
