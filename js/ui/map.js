/**
 * Map view: every site with coordinates as a pin coloured by today's status.
 * Leaflet is self-hosted under vendor/leaflet and loaded only when this tab
 * opens. Tiles: OpenStreetMap standard tiles with the required attribution
 * (https://operations.osmfoundation.org/policies/tiles/).
 */
/* global L */
import { STATUS_LABEL, siteStatus, sitePhotos } from "../core/availability.js";
import { today } from "../core/calendar.js";
import { roleCan } from "../core/roles.js";
import { siteInfo } from "../core/sites.js";
import { state } from "../state.js";
import { escapeHtml as e, formatNumber } from "../utils/format.js";
import { icon } from "./icons.js";
import { basketButton, basketView, siteDetailView } from "./inventory.js";
import { statusOn } from "../core/availability.js";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const DEFAULT_VIEW = [[24.8607, 67.0011], 11]; // Karachi
const COLORS = { available: "#16a34a", booked: "#2563eb", held: "#d97706", maintenance: "#dc2626" };

let mapEl = null,
  map = null,
  layer = null,
  loading = null,
  onPick = null,
  fitted = false,
  failed = false;

export const placed = (s) => !!(s.lat && s.lng);

export function renderMapTab(k) {
  if (state.siteDetail && state.sites.some((x) => x.id === state.siteDetail)) return basketView() + siteDetailView(k);
  state.siteDetail = null;
  const f = state.inventoryFilter;
  const base = state.sites.filter((s) => (!f.c || s.city === f.c) && (!f.a || s.area === f.a));
  const counts = { available: 0, booked: 0, held: 0, maintenance: 0 };
  base.filter(placed).forEach((s) => counts[siteStatus(s)]++);
  const cities = [...new Set(state.sites.map((x) => x.city).filter(Boolean))].sort();
  const chips = ["", "available", "booked", "held", "maintenance"]
    .filter((x) => x !== "maintenance" || state.caps.siteStatus || counts.maintenance)
    .map(
      (x) =>
        `<button type="button" class="mchip${state.mapStatus === x ? " on" : ""}" data-omms="${x || "all"}" aria-pressed="${state.mapStatus === x}">${x ? `<i style="background:${COLORS[x]}"></i>${STATUS_LABEL[x]} <b>${counts[x]}</b>` : `All <b>${base.filter(placed).length}</b>`}</button>`,
    )
    .join("");
  const unplaced = base.filter((s) => !placed(s));
  const sel = state.sites.find((s) => s.id === state.mapSel);
  const canPlace = roleCan("s");
  const placing = state.placing && state.sites.find((s) => s.id === state.placing);
  return `${basketView()}<section class="mapwrap"><div class="mbar"><div class="mchips">${chips}</div><select data-fl="c" aria-label="City"><option value="">All cities</option>${cities.map((c) => `<option${c === f.c ? " selected" : ""}>${e(c)}</option>`).join("")}</select></div>${placing ? `<div class="warn placing">${icon("target", "ic sm")} Click the map where <b>${e(placing.n)}</b> stands to save its location. <button type="button" class="lk" data-omunpick="1">Cancel</button></div>` : ""}<div class="mgrid"><div id="map-slot" class="map-slot${placing ? " picking" : ""}">${failed ? '<div class="empty">' + icon("map", "ic lg") + "<b>The map could not load</b><span>Check your connection and open this tab again.</span></div>" : ""}</div>${sel ? mapPanel(sel) : `<aside class="mpanel hint">${icon("pin", "ic lg")}<b>Click a pin</b><span>See the site's status, rate and photo, and open its page.</span></aside>`}</div></section>
  <section><h2>Not on map yet <span class="cnt-pill">${unplaced.length}</span></h2>${unplaced.length ? `<div class="sc"><table><thead><tr><th>Site</th><th>Address</th><th>Status</th><th></th></tr></thead><tbody>${unplaced
    .map(
      (s) =>
        `<tr><td><button type="button" class="site-lk" data-omsite="${e(s.id)}">${s.code ? `<code class="tag">${e(s.code)}</code>` : ""}<span><b>${e(s.n)}</b></span></button></td><td>${e(siteInfo(s.id).adr || [s.area, s.city].filter(Boolean).join(", ") || "—")}</td><td><span class="badge ${{ available: "ok", booked: "info", held: "warn", maintenance: "bad" }[siteStatus(s)]}">${STATUS_LABEL[siteStatus(s)]}</span></td><td>${canPlace ? `<button type="button" class="btn-ghost sm" data-ompick="${e(s.id)}">${icon("pin", "ic sm")}<span>Place on map</span></button>` : ""}</td></tr>`,
    )
    .join("")}</tbody></table></div>` : '<p class="note">Every site has a location.</p>'}${canPlace ? '<p class="note">You can also type latitude and longitude on the site form in Inventory.</p>' : ""}</section>`;
}

function mapPanel(s) {
  const st = siteStatus(s),
    ph = sitePhotos(s.id)[0],
    r = state.settings.rates[s.id] ?? s.rate,
    now = statusOn(s.id, today);
  return `<aside class="mpanel" id="om-mpanel"><button type="button" class="icon-btn mp-x" data-ommx="1" aria-label="Close panel">${icon("close", "ic sm")}</button>${ph ? `<img class="mp-img" src="${e(ph)}" alt="">` : `<div class="mp-img none">${icon("image", "ic lg")}</div>`}<div class="mp-b"><div class="dmeta">${s.code ? `<code class="tag">${e(s.code)}</code>` : ""}<span class="badge ${{ available: "ok", booked: "info", held: "warn", maintenance: "bad" }[st]}">${STATUS_LABEL[st]}</span></div><h3>${e(s.n)}</h3><p class="note">${e(siteInfo(s.id).adr || [s.area, s.city].filter(Boolean).join(", "))}</p><dl><div><dt>Size</dt><dd class="mono">${e(s.sz || "—")}</dd></div><div><dt>Type</dt><dd>${e(s.cat || "—")}</dd></div><div><dt>Monthly rate</dt><dd class="mono">${r ? "PKR " + formatNumber(r) : "—"}</dd></div><div><dt>${now.k === "held" ? "Held for" : "Client now"}</dt><dd>${e(now.k === "booked" || now.k === "held" ? now.cl : "—")}</dd></div></dl><div class="mp-acts"><button type="button" class="btn" data-omsite="${e(s.id)}">Open site details</button>${basketButton(s.id, "btn-ghost")}</div></div></aside>`;
}

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "vendor/leaflet/leaflet.css";
    document.head.appendChild(css);
    const sc = document.createElement("script");
    sc.src = "vendor/leaflet/leaflet.js";
    sc.onload = () => res(window.L);
    sc.onerror = () => {
      loading = null;
      rej(new Error("Leaflet failed to load"));
    };
    document.head.appendChild(sc);
  });
  return loading;
}

/** Called after every render: re-attaches the live map to the new #map-slot. */
export function mountMap(rerender, savePick) {
  const slot = document.getElementById("map-slot");
  if (!slot || failed) return;
  onPick = savePick;
  loadLeaflet()
    .then(() => {
      const slot2 = document.getElementById("map-slot");
      if (!slot2) return;
      if (!mapEl) {
        mapEl = document.createElement("div");
        mapEl.className = "leaf";
        mapEl.id = "om-map";
        slot2.appendChild(mapEl);
        map = L.map(mapEl, { zoomControl: true, attributionControl: true }).setView(DEFAULT_VIEW[0], DEFAULT_VIEW[1]);
        L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
        map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
        layer = L.layerGroup().addTo(map);
        map.on("click", (ev) => {
          if (state.placing && onPick) onPick(state.placing, ev.latlng.lat, ev.latlng.lng);
        });
      } else if (mapEl.parentNode !== slot2) slot2.appendChild(mapEl);
      map.invalidateSize();
      drawPins(rerender);
    })
    .catch(() => {
      failed = true;
      rerender();
    });
}

function drawPins(rerender) {
  layer.clearLayers();
  const f = state.inventoryFilter;
  const pins = state.sites.filter((s) => placed(s) && (!f.c || s.city === f.c) && (!f.a || s.area === f.a) && (!state.mapStatus || siteStatus(s) === state.mapStatus));
  pins.forEach((s) => {
    const st = siteStatus(s),
      on = s.id === state.mapSel;
    const m = L.circleMarker([s.lat, s.lng], {
      radius: on ? 11 : 8,
      color: on ? "#111827" : "#ffffff",
      weight: on ? 3 : 2,
      fillColor: COLORS[st],
      fillOpacity: 0.95,
      className: "pin pin-" + st,
    }).addTo(layer);
    // Leaflet puts string content in with innerHTML, so pass a text-only element.
    const tip = document.createElement("span");
    tip.textContent = s.n + " · " + STATUS_LABEL[st];
    m.bindTooltip(tip);
    m.on("click", () => {
      state.mapSel = s.id;
      rerender();
    });
    m.getElement && m.getElement() && m.getElement().setAttribute("data-site", s.id);
  });
  if (!fitted && pins.length) {
    fitted = true;
    map.fitBounds(L.latLngBounds(pins.map((s) => [s.lat, s.lng])).pad(0.2), { maxZoom: 15 });
  }
}
