/** Excel / CSV import of sites, clients and receivable ageing reports. */
/* global XLSX */
import { HEADER_KEYS } from "../config/constants.js";
import { findDuplicateSite } from "../core/sites.js";
import { addEntry, saveClientRecord } from "./actions.js";
import { state } from "../state.js";
import { formatNumber } from "../utils/format.js";

const normalizeHeader = (h) =>
  String(h || "")
    .replace(/\s*\*\s*$/, "")
    .toLowerCase()
    .trim();

const firstValue = (r, ks) => {
  for (const k of ks) if (r[k] !== undefined && String(r[k]).trim() !== "") return r[k];
  return "";
};

const toDateString = (v) =>
  v instanceof Date
    ? new Date(v.getTime() + 432e5).toISOString().slice(0, 10)
    : typeof v === "number" && v > 30000 && v < 80000
      ? new Date((v - 25569) * 864e5).toISOString().slice(0, 10)
      : /^\d{4}-\d{2}-\d{2}/.test(String(v || ""))
        ? String(v).slice(0, 10)
        : String(v || "").trim();

function parseSize(t) {
  t = String(t || "")
    .toLowerCase()
    .replace(/×|\*/g, "x")
    .replace(/x/g, " x ");
  let faces = 1;
  t = t.replace(/(\d+)\s*(faces?|sides?)/, (m, a) => {
    faces = +a;
    return "";
  });
  const re =
      /(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in\b)?)?|(\d+(?:\.\d+)?)\s*(ft|feet|mtr|m|cm|inches|inch|in)?\b/g,
    T = [];
  let m;
  while ((m = re.exec(t)) && T.length < 3) T.push(m);
  if (T.length !== 2) return null;
  const g = /\d\s*(mtr|m)\b/.test(t)
    ? "m"
    : /\d\s*cm\b/.test(t)
      ? "cm"
      : /\b(in|inch|inches)\b/.test(t) && !/'/.test(t)
        ? "in"
        : "ft";
  const U = { ft: 1, feet: 1, m: 3.28084, mtr: 3.28084, cm: 1 / 30.48, in: 1 / 12, inch: 1 / 12, inches: 1 / 12 };
  const cv = (x) => (x[3] !== undefined ? +x[3] * U[x[4] || g] : +x[1] + (x[2] ? +x[2] / 12 : 0));
  return { w: cv(T[0]), h: cv(T[1]), faces };
}

function sheetRows(ws) {
  const a = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true }),
    hi = a
      .slice(0, 10)
      .findIndex(
        (r) => r.filter((x) => String(x).trim()).length >= 3 && r.some((x) => HEADER_KEYS.includes(normalizeHeader(x))),
      );
  if (hi < 0) return [];
  const H = a[hi].map(normalizeHeader);
  return a
    .slice(hi + 1)
    .filter((r) => {
      const f = String(r[0]).trim().toLowerCase();
      return r.some((x) => String(x).trim()) && f !== "sample" && !/^your (own )?unique/.test(f);
    })
    .map((r) => {
      const o = {};
      H.forEach((h, i) => {
        if (h) o[h] = r[i];
      });
      return o;
    });
}

function siteFromRow(r) {
  const g = (...k) => firstValue(r, k),
    num = (v) => +String(v).replace(/,/g, "") || 0,
    tx = (...k) => String(g(...k)).trim();
  let w = num(g("width")),
    h = num(g("height")),
    faces = num(g("number of faces", "faces")) || 1;
  const u = tx("size unit").toLowerCase() || "ft",
    cu = { ft: 1, m: 3.28084, in: 1 / 12, cm: 1 / 30.48 }[u] || 1;
  if (w && h) {
    w *= cu;
    h *= cu;
  } else {
    const q = parseSize(g("size as given by vendor", "size", "panel size", "dimensions", "frame size"));
    if (q) {
      w = q.w;
      h = q.h;
      if (q.faces > 1) faces = q.faces;
    }
  }
  const code = tx("site code", "site id", "code", "inv id", "panel no", "unit id", "face id", "frame id"),
    road = tx("road / street", "road", "street", "location", "intersection"),
    lm = tx("landmark / intersection"),
    area = tx("area / district", "area", "zone", "locality"),
    city = tx("city", "market", "town");
  const n =
    tx("name", "site name", "site") ||
    [code, [road || lm, area].filter(Boolean).join(", ")].filter(Boolean).join(" - ");
  const sh0 = num(g("company share %", "share %", "share", "company share")) || 100;
  return {
    n,
    code,
    vendor: tx("vendor / media owner", "vendor", "owner", "media owner", "supplier", "operator"),
    vcode: tx("vendor site code", "vendor code"),
    own: tx("ownership type"),
    city,
    area,
    cat: tx("media category", "media type", "type", "format", "panel type", "structure"),
    faces,
    sz: w && h ? `${+w.toFixed(1)} x ${+h.toFixed(1)} ft` : "",
    sh: sh0 > 1 ? sh0 / 100 : sh0,
    mc: num(g("monthly operating cost (pkr)", "monthly cost", "cost")) || num(g("buy rate (pkr / month)")),
    rate: num(
      g("list rate (pkr / month)", "list rate", "monthly rate", "rate", "rate card", "price", "monthly rent", "rental"),
    ),
    min: num(g("minimum acceptable rate (pkr / month)")),
    cl: tx("current client", "main client", "client") || "-",
    adr: tx("full address", "address") || [road || lm, area, city].filter(Boolean).join(", "),
    lat: num(g("latitude", "lat")),
    lng: num(g("longitude", "lng", "long")),
    imp: num(g("daily impressions", "impressions", "reach", "daily reach")),
    src: tx("traffic data source"),
    perm: toDateString(g("permit expiry date", "noc expiry", "license expiry", "valid till")),
  };
}

async function clientFromRow(r) {
  const g = (...k) => String(firstValue(r, k)).trim(),
    n = g("legal name", "client name", "name");
  if (!n) return 0;
  await saveClientRecord(n, {
    contact: g("primary contact name", "contact"),
    phone: g("mobile / whatsapp", "phone", "mobile"),
    email: g("email"),
    ntn: g("ntn"),
    strn: g("sales tax registration (strn / sntn)", "strn", "sntn"),
    address: g("registered address", "address"),
    city: g("city"),
    terms: g("payment terms (days after month-end)", "payment terms"),
    credit: g("credit limit (pkr)"),
    po: g("po required before posting"),
    type: g("client type"),
    status: g("status"),
  });
  return 1;
}

export async function importWorkbook(wk) {
  const ms = [];
  for (const sn of wk.SheetNames) {
    const raw = XLSX.utils.sheet_to_json(wk.Sheets[sn], { header: 1, defval: "", raw: true });
    if (raw.some((r) => /receivable aging/i.test(String(r[0])) && !/^s\.?\s*no/i.test(String(r[0])))) {
      ms.push(await importAgingReport(raw));
      continue;
    }
    const rows = sheetRows(wk.Sheets[sn]);
    if (!rows.length) continue;
    if (/client/i.test(sn) || rows[0]["legal name"] !== undefined) {
      let c = 0;
      for (const r of rows) c += await clientFromRow(r);
      ms.push("Clients: " + c + " imported");
    } else {
      let n = 0;
      const sk = [],
        seen = [];
      for (const r of rows) {
        const o = siteFromRow(r);
        if (!o.n) {
          sk.push("(no name)");
          continue;
        }
        if (findDuplicateSite(o, state.sites.concat(seen))) {
          sk.push(o.n);
          continue;
        }
        seen.push({ n: o.n, code: o.code, vcode: o.vcode, ven: o.vendor, lat: o.lat, lng: o.lng, sz: o.sz });
        await addEntry({ t: "s", ...o });
        n++;
      }
      ms.push(
        "Sites: " +
          n +
          " imported, " +
          sk.length +
          " skipped as duplicates or blank" +
          (sk.length ? " (" + sk.slice(0, 3).join(", ") + (sk.length > 3 ? ", ..." : "") + ")" : ""),
      );
    }
  }
  return (
    ms.join(". ") ||
    "No recognisable rows found. Use the template headers or Name, Size, Share %, Monthly cost, Monthly rate, Client, Address."
  );
}

function parseAging(a) {
  const out = [],
    diffs = [];
  let party = "",
    H = null;
  for (const r of a) {
    const c0 = String(r[0] ?? "").trim(),
      m = c0.match(/^(.*?)\s*(?:A\/c\s*)?Receivable Aging\s*(?:Report|Statement)/i);
    if (m) {
      party = m[1].trim();
      H = null;
      continue;
    }
    if (/^s\.?\s*no\.?$/i.test(c0)) {
      H = r.map(normalizeHeader);
      continue;
    }
    if (!H || !/^\d+$/.test(c0)) continue;
    const hi = (re, ex) => H.findIndex((h) => re.test(h) && !(ex && ex.test(h)));
    const iBr = hi(/^(client|campaign|campaign date)$/),
      iDs = hi(/^(description|site\/work done)$/),
      iInv = hi(/invoice (no|number)/),
      iAge = hi(/^invoice age/),
      iLast = hi(/^120\s*\+/);
    let iEnd = hi(/end date/, /age/);
    if (iEnd < 0) iEnd = hi(/invoice date/);
    const iAm = H.map((h, i) => (/amount/.test(h) && !/total/.test(h) ? i : -1))
      .filter((i) => i >= 0)
      .find((i) => typeof r[i] === "number" && r[i] > 0);
    if (iAm === undefined) continue;
    const inv = String(r[iInv] ?? "").trim(),
      amt = r[iAm],
      age = iAge >= 0 ? r[iAge] : null,
      lc = iLast >= 0 ? r[iLast] : null;
    if (typeof lc === "number" && typeof age === "number") diffs.push(Math.round(lc - (age > 120 ? amt : 0)));
    out.push({
      party,
      brand: String(iBr >= 0 ? r[iBr] : "").trim(),
      desc: String(iDs >= 0 ? r[iDs] : "").trim(),
      inv: /^po\b/i.test(inv) ? "" : inv,
      end: toDateString(r[iEnd]),
      amt,
      gst: /including/.test(H[iAm]) ? "inc" : /excluding/.test(H[iAm]) ? "ex" : "",
      status: /^po\b/i.test(inv) ? (/received/i.test(inv) ? "PO received" : "PO required") : "Invoiced",
    });
  }
  const same = diffs.length >= 3 && diffs.every((d) => d === diffs[0]) && diffs[0] !== 0;
  return {
    rows: out,
    warn: same
      ? `the sheet's 120+ column is ${formatNumber(Math.abs(diffs[0]))} ${diffs[0] < 0 ? "lower" : "higher"} than the invoice amount on every line, which looks like a formula error. The app recalculates ageing from invoice amount and display end date`
      : "",
  };
}

async function importAgingReport(a) {
  const { rows, warn } = parseAging(a),
    have = new Set(
      state.entries.filter((e) => e.t === "r").map((e) => [e.party, e.inv, e.amt, e.end, e.desc].join("|")),
    );
  let n = 0,
    sk = 0;
  for (const x of rows) {
    const k = [x.party, x.inv, x.amt, x.end, x.desc].join("|");
    if (have.has(k)) {
      sk++;
      continue;
    }
    have.add(k);
    await addEntry({ t: "r", ...x, rec: 0 });
    n++;
  }
  for (const p of new Set(rows.map((x) => x.party)))
    if (p && !state.clients[p]) await saveClientRecord(p, { type: "Payer (from aging report)", status: "Active" });
  return "Receivables: " + n + " imported, " + sk + " already present" + (warn ? ". Note: " + warn : "");
}
