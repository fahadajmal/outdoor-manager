/**
 * Clicks and inputs for the inventory views, site page, basket, proof tracker
 * and map. Registered in the capture phase so state is reset before the
 * general handler in events.js sees the same click (tabs, Edit).
 */
import { today } from "../core/calendar.js";
import { TRACKED_MONTHS, sitePhotos } from "../core/availability.js";
import { isOwnerView, roleCan } from "../core/roles.js";
import { hasBookingClash, siteById, siteInfo, siteName } from "../core/sites.js";
import { addEntry, logActivity, showWarning, updateEntry, updateSettings } from "../data/actions.js";
import { addToBasket, basket, setBasket, toggleBasket } from "../data/basket.js";
import { state } from "../state.js";
import { $, writeLocal } from "../utils/dom.js";
import { basketCheck, basketSummaryHtml } from "./inventory.js";
import { proofFor } from "./proof-tracker.js";
import { confirmDelete } from "./dialog.js";

const me = () => (state.currentUser && (state.currentUser.name || state.currentUser.email)) || "Me";
const top = () => scrollTo(0, 0);
const into = (sel) => {
  const el = document.querySelector(sel);
  if (el) el.scrollIntoView({ block: "start" });
};
const rateOf = (id) => state.settings.rates[id] ?? siteById(id).rate ?? 0;

export function installFeatureHandlers(render) {
  rerender = render;
  document.addEventListener(
    "click",
    async (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.tab) {
        state.siteDetail = null;
        state.quick = null;
        state.placing = null;
        return;
      }
      if (d.se) {
        // Edit from a site page: back to the inventory with the form on top.
        state.siteDetail = null;
        state.activeTab = "sites";
        return;
      }
      if (d.omview) {
        state.inventoryView = d.omview;
        writeLocal("om-inv-view", d.omview);
        render();
      } else if (d.omsite) {
        state.siteDetail = d.omsite;
        state.detailMonth = null;
        state.quick = null;
        render();
        top();
      } else if (d.omback) {
        state.siteDetail = null;
        render();
      } else if (d.ombsk) {
        toggleBasket(d.ombsk);
        render();
      } else if (d.ombsel) {
        addToBasket(state.selectedSites);
        render();
      } else if (d.ommore) {
        state.gridLimit += 24;
        render();
      } else if (d.omquick) {
        const [s, m] = d.omquick.split("|");
        state.quick = { s, m: +m };
        render();
        into("#om-quick");
      } else if (d.omqx) {
        state.quick = null;
        render();
      } else if (d.omqb || d.omqh) await quickSave(!!d.omqh);
      else if (d.ombopen) {
        state.basketOpen = !state.basketOpen;
        state.siteDetail = state.basketOpen ? null : state.siteDetail;
        if (state.basketOpen && !["sites", "map"].includes(state.activeTab)) state.activeTab = "sites";
        render();
        top();
      } else if (d.ombclose) {
        state.basketOpen = false;
        render();
      } else if (d.ombrm) {
        setBasket(basket().filter((x) => x !== d.ombrm));
        render();
      } else if (d.ombclr) {
        if (!(await confirmDelete("Empty the basket?", { ok: "Empty basket", detail: "Removes every site from your basket. Nothing in the database changes." }))) return;
        setBasket([]);
        render();
      } else if (d.ombq) await basketQuote();
      else if (d.ombb) await basketBookings();
      else if (d.omdm !== undefined) {
        state.detailMonth = Math.max(0, Math.min(TRACKED_MONTHS - 1, +d.omdm || 0));
        render();
      } else if (d.omgrm) await galleryRemove(d.omgrm);
      else if (d.omgcv) await galleryCover(d.omgcv);
      else if (d.ompick) {
        if (!roleCan("s")) return;
        state.placing = d.ompick;
        state.editingSite = null;
        state.siteDetail = null;
        state.activeTab = "map";
        render();
        top();
      } else if (d.omunpick) {
        state.placing = null;
        render();
      } else if (d.omms) {
        state.mapStatus = d.omms === "all" ? "" : d.omms;
        render();
      } else if (d.ommx) {
        state.mapSel = null;
        render();
      } else if (d.omday) {
        state.ptDay = d.omday;
        render();
      } else if (d.omvf) await verify(d.omvf);
    },
    true,
  );

  document.addEventListener("change", async (ev) => {
    const t = ev.target,
      d = t.dataset || {};
    if (d.ombk) {
      state.ptBooking = t.value;
      state.ptDay = null;
      render();
    } else if (d.ombd) basketInput(t);
    else if (d.omgup) await galleryUpload(d.omgup, t);
    else if (d.omup) await proofUpload(d.omup, t);
  });
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.dataset && t.dataset.ombd) basketInput(t);
  });
}

/** Map click while placing a site: save its coordinates. */
let rerender = () => {};
export async function savePick(id, lat, lng) {
  const q = state.entries.find((x) => x.t === "s" && x.id === id);
  if (!q || !roleCan("s")) return;
  state.placing = null;
  state.mapSel = id;
  await updateEntry(q, { lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
  logActivity("Placed " + siteName(id) + " on the map");
  rerender();
}

// ------------------------------------------------------------ quick book / hold
async function quickSave(hold) {
  const q = state.quick;
  if (!q || !roleCan("b")) return;
  const cl = $("#omq-cl").value.trim(),
    m = +$("#omq-m").value,
    n = Math.max(1, Math.floor(+$("#omq-n").value || 1)),
    a = +$("#omq-a").value,
    exp = $("#omq-exp").value;
  if (!cl) return showWarning("Enter the client's name.");
  if (m + n > TRACKED_MONTHS) return showWarning("Not added: it runs past " + state.monthLabels[TRACKED_MONTHS - 1] + ", the last month tracked.");
  if (hasBookingClash(q.s, m, n)) return showWarning("Not added: " + siteName(q.s) + " is already booked in those months.");
  if (hold) {
    if (!exp || exp < today) return showWarning("Pick a hold-until date from today on.");
    if (!(await addEntry({ t: "h", s: q.s, cl, m, n, exp }))) return;
    logActivity("Placed a hold on " + siteName(q.s) + " for " + cl);
  } else {
    if (!(a > 0) || a > 1e10) return showWarning("Enter a booking amount above 0 (PKR).");
    if (!(await addEntry({ t: "b", s: q.s, cl, m, n, a }))) return;
    logActivity("Booked " + siteName(q.s) + " for " + cl);
  }
  state.warning = "";
  state.quick = null;
  rerender();
}

// ------------------------------------------------------------ basket
function basketInput(t) {
  state.basketDraft[t.dataset.ombd] = ["cl", "ag", "br"].includes(t.dataset.ombd) ? t.value : +t.value;
  const el = document.getElementById("omb-sum");
  if (el) el.innerHTML = basketSummaryHtml();
  const c = basketCheck(),
    bb = document.querySelector("[data-ombb]");
  if (bb) bb.disabled = c.past || c.clashes.length > 0;
}
async function basketQuote() {
  const c = basketCheck(),
    cl = (state.basketDraft.cl || "").trim();
  if (!c.rows.length) return;
  if (!cl) return showWarning("Enter the client's name for the quote.");
  if (c.past) return showWarning("Quote not added: it runs past " + state.monthLabels[TRACKED_MONTHS - 1] + ", the last month tracked.");
  if (!(await addEntry({ t: "q", cl, ss: c.rows.map((x) => x.s.id), m: c.m, n: c.n, d: c.disc, price: Math.round(c.total), st: "Quoted", dt: today, why: "", ...agencyBrand() }))) return;
  logActivity("Created a quote for " + cl + " from the basket (" + c.rows.length + " sites)");
  finishBasket();
  state.activeTab = "pipe";
  rerender();
  top();
}
async function basketBookings() {
  const c = basketCheck(),
    cl = (state.basketDraft.cl || "").trim();
  if (!c.rows.length) return;
  if (!cl) return showWarning("Enter the client's name for the bookings.");
  if (c.past) return showWarning("Not added: the bookings run past " + state.monthLabels[TRACKED_MONTHS - 1] + ", the last month tracked.");
  if (c.clashes.length)
    return showWarning("Not added: " + c.clashes.map((x) => x.s.n).join(", ") + " already booked in those months. Remove them from the basket or change the dates.");
  for (const x of c.rows) {
    if (!(x.r > 0)) return showWarning(x.s.n + " has no monthly rate. Set one before booking.");
  }
  let ok = 0;
  for (const x of c.rows) if (await addEntry({ t: "b", s: x.s.id, cl, m: c.m, n: c.n, a: Math.round(x.r * (1 - c.disc / 100)), ...agencyBrand() })) ok++;
  if (!ok) return;
  logActivity("Booked " + ok + " sites for " + cl + " from the basket");
  finishBasket();
  state.activeTab = "book";
  rerender();
  top();
}
const agencyBrand = () =>
  Object.fromEntries(
    [
      ["ag", state.basketDraft.ag],
      ["br", state.basketDraft.br],
    ]
      .map(([k, v]) => [k, (v || "").trim()])
      .filter(([, v]) => v),
  );
function finishBasket() {
  setBasket([]);
  state.basketOpen = false;
  state.warning = "";
  state.basketDraft = { cl: "", m: state.basketDraft.m, n: 1, d: 0 };
}

// ------------------------------------------------------------ gallery
const saveGallery = (sid, list) =>
  updateSettings({ inv: { ...state.settings.inv, [sid]: { ...siteInfo(sid), photo: list[0] || "", photos: list.slice(1) } } });
async function galleryUpload(sid, input) {
  const f = input.files && input.files[0];
  if (!f || !state.assets || !roleCan("s")) return;
  try {
    const u = (await state.assets.upload(f)).url;
    await saveGallery(sid, [...sitePhotos(sid), u]);
    logActivity("Added a photo to " + siteName(sid));
  } catch (e) {
    showWarning("Could not upload the photo: " + (e.message || e));
  }
}
async function galleryRemove(v) {
  const [sid, n] = v.split("|");
  if (!isOwnerView()) return;
  if (!(await confirmDelete("Remove this photo from " + siteName(sid) + "?", { ok: "Remove photo", detail: "The photo is taken off this site. The file stays in storage." }))) return;
  const list = sitePhotos(sid);
  list.splice(+n, 1);
  await saveGallery(sid, list);
  logActivity("Removed a photo from " + siteName(sid));
}
async function galleryCover(v) {
  const [sid, n] = v.split("|");
  const list = sitePhotos(sid),
    [u] = list.splice(+n, 1);
  if (u) await saveGallery(sid, [u, ...list]);
}

// ------------------------------------------------------------ proofs
async function proofUpload(v, input) {
  const [s, d, sh] = v.split("|"),
    f = input.files && input.files[0];
  if (!f || !state.assets || !roleCan("p")) return;
  let url;
  try {
    url = (await state.assets.upload(f)).url;
  } catch (e) {
    return showWarning("Could not upload the photo: " + (e.message || e));
  }
  const p = proofFor(s, d, sh),
    stamp = { img: url, by: me(), up: new Date().toISOString() };
  if (p) await updateEntry(p, { ...stamp, ps: undefined, vby: undefined, vat: undefined });
  else await addEntry({ t: "p", s, d, sh, note: "", ...stamp });
  logActivity("Uploaded " + sh.toLowerCase() + " proof for " + siteName(s) + " on " + d);
}
async function verify(v) {
  const [id, st] = v.split("|"),
    p = state.entries.find((x) => x.id === id);
  if (!p || !isOwnerView() || !state.caps.proofReview) return;
  const box = [...document.querySelectorAll("[data-omrn]")].find((x) => x.dataset.omrn === id);
  const rn = st === "issue" ? ((box && box.value) || "").trim().slice(0, 300) : st === "pending" ? undefined : p.rn;
  const on = st !== "pending";
  await updateEntry(p, {
    ps: on ? st : undefined,
    vby: on ? (state.currentUser && state.currentUser.id) || undefined : undefined,
    vat: on ? new Date().toISOString() : undefined,
    rn: rn || undefined,
  });
}
