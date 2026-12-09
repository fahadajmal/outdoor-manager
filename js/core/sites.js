/** Site inventory: lookups, the merged site list, campaigns and booking clashes. */
import { builtInSites } from "../config/constants.js";
import { state } from "../state.js";
import { sum } from "../utils/format.js";
import { billedMonthly, bookingSpan, findClash } from "./bookings.js";

export const siteInfo = (id) => ({
  adr: siteById(id).adr || "",
  imp: siteById(id).imp || 0,
  src: siteById(id).src || "",
  ...(state.settings.inv[id] || {}),
});

export const clientAt = (s, m) => {
  const e = state.entries.find((e) => e.t === "b" && e.s === s.id && m >= e.m && m < e.m + e.n);
  return s.v[m] > 0 ? s.cl : e ? e.cl : "";
};

export function campaigns() {
  const o = [];
  state.sites.forEach((s) => {
    let i = 0;
    while (i < 9) {
      if (s.v[i] > 0) {
        let j = i;
        while (j + 1 < 9 && s.v[j + 1] > 0) j++;
        o.push({ s: s.id, cl: s.cl, a: i, b: j, v: sum(s.v.slice(i, j + 1)) * s.sh });
        i = j + 1;
      } else i++;
    }
  });
  state.entries
    .filter((e) => e.t === "b")
    .forEach((e) => {
      const b = Math.min(8, e.m + e.n - 1);
      o.push({ s: e.s, cl: e.cl, a: e.m, b, v: billedMonthly(e) * (b - e.m + 1) * siteById(e.s).sh });
    });
  return o;
}

/** Ownership as typed (free text from imports) -> Own | Vendor | Joint venture. */
export const ownKind = (v) =>
  /joint|\bjv\b|share/i.test(v || "") ? "Joint venture" : /vendor|rent|lease|third|hired/i.test(v || "") ? "Vendor" : "Own";

export function rebuildSites() {
  const X = state.settings.sx || {};
  state.sites = builtInSites
    .filter((s) => !(X[s.id] || {}).del)
    .map((s) => {
      const o = X[s.id] || {};
      return {
        ...s,
        ...(o.n ? { n: o.n } : {}),
        ...(o.sz ? { sz: o.sz } : {}),
        ...(o.sh ? { sh: o.sh } : {}),
        ...(o.cl ? { cl: o.cl } : {}),
        ...(o.mc ? { c: Array(9).fill(o.mc) } : {}),
        ...(o.lat && o.lng ? { lat: o.lat, lng: o.lng } : {}),
        ...(o.st ? { st: o.st } : {}),
      };
    })
    .concat(
      state.entries
        .filter((e) => e.t === "s")
        .map((e) => ({
          id: e.id,
          n: e.n,
          sz: e.sz || "",
          sh: e.sh || 1,
          cl: e.cl || "-",
          rate: +e.rate || 0,
          adr: e.adr || "",
          city: e.city || "",
          area: e.area || "",
          ven: e.vendor || "",
          own: ownKind(e.own),
          ownRaw: e.own || "",
          cat: e.cat || "",
          code: e.code || "",
          vcode: e.vcode || "",
          lat: +e.lat || 0,
          lng: +e.lng || 0,
          imp: +e.imp || 0,
          src: e.src || "",
          perm: e.perm || "",
          faces: e.faces || 1,
          st: e.st || "",
          c: Array(9).fill(+e.mc || 0),
          v: Array(9).fill(0),
        })),
    );
}

/** True when site id is booked on any day of months m .. m+n-1 (or of dates sd..ed when given). */
export function hasBookingClash(id, m, n, { sd, ed, except } = {}) {
  return !!findClash(id, bookingSpan(sd && ed ? { sd, ed } : { m, n }), except);
}

const isNearby = (a, b) => a.lat && b.lat && Math.abs(a.lat - b.lat) < 0.0003 && Math.abs(a.lng - b.lng) < 0.0003;

export const findDuplicateSite = (o, pool) =>
  pool.find(
    (x) =>
      (o.vcode && x.vcode === o.vcode && (x.ven || "") === o.vendor) ||
      (o.code && x.code === o.code) ||
      String(x.n).toLowerCase() === o.n.toLowerCase() ||
      (isNearby(o, x) && x.sz === o.sz),
  );

export function siteOf(d) {
  d = String(d || "");
  const id = /play\s*house|3\s*sword|3\s*talwar/i.test(d)
    ? "play"
    : /bukhari/i.test(d)
      ? "bukhari"
      : /bilawal/i.test(d)
        ? "bilawal"
        : "";
  return id && state.sites.some((x) => x.id === id) ? siteName(id) : "";
}

export const siteById = (id) =>
  state.sites.find((x) => x.id === id) || {
    id,
    n: "(removed site)",
    sz: "",
    sh: 1,
    cl: "-",
    rate: 0,
    c: Array(9).fill(0),
    v: Array(9).fill(0),
  };

export const siteName = (id) => siteById(id).n;
