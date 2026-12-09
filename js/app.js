/** Entry point: signs in through the backend, wires live data into state, first render. */
import { applyStart } from "./core/calendar.js";
import { showWarning } from "./data/actions.js";
import { state } from "./state.js";
import { installEventHandlers } from "./ui/events.js";
import { installShellHandlers } from "./ui/shell.js";
import { installFeatureHandlers } from "./ui/feature-events.js";
import { installRound3Handlers } from "./ui/round3.js";
import { render } from "./ui/render.js";
import { $, readLocal } from "./utils/dom.js";
import { escapeHtml } from "./utils/format.js";
import { OMB } from "./backend/index.js";

applyStart();
state.inventoryView = ["grid", "table", "cal"].includes(readLocal("om-inv-view", "")) ? readLocal("om-inv-view", "") : "grid";

installEventHandlers();
installShellHandlers(() => render());
installFeatureHandlers(() => render());
installRound3Handlers(() => render());

try {
  state.localData = JSON.parse(localStorage.getItem("om-local") || "null");
} catch (e) {
  state.localData = null;
}

window.addEventListener("omb-error", (e) => showWarning(e.detail));
// Live-update connection status from the backend ("" = connected again).
window.addEventListener("omb-status", (e) => {
  state.connectionStatus = e.detail;
  render();
});

(async () => {
  let r;
  try {
    r = await OMB.boot();
  } catch (e) {
    document.body.classList.remove("omauth");
    $("#main").innerHTML = '<div class="warn">' + escapeHtml(e.message || String(e)) + "</div>";
    return;
  }
  state.downloads = OMB.downloads;
  state.mode = r.mode;
  if (r.mode === "local") {
    const Lc = state.localData;
    if (Lc) {
      state.entries = Lc.E || [];
      state.clients = Lc.CL || {};
      state.settings = { ...state.settings, ...Lc.cfg };
    }
    render();
    return;
  }
  state.assets = OMB.assets;
  state.db = OMB.db;
  state.currentUser = r.me;
  const caps = OMB.caps || {};
  state.caps = { siteStatus: caps.sites !== false, proofReview: caps.field_proofs !== false, audit: caps.audit === true, invoices: caps.invoices === true, round2: caps.round2 === true, round3: caps.round3 === true };
  if (state.caps.invoices)
    OMB.invoiceNumbers()
      .then((m) => {
        state.invoiceNos = m;
        render();
      })
      .catch(() => {});
  state.db.collection("entries").onSnapshot(
    (q) => {
      state.entries = q.docs.map((d) => ({ id: d.id, ...d.data() }));
      render();
    },
    () => {},
  );
  state.db.collection("clients").onSnapshot(
    (q) => {
      state.clients = {};
      q.docs.forEach((d) => {
        const v = d.data();
        if (v && v.name) state.clients[v.name] = v;
      });
      render();
    },
    () => {},
  );
  state.db.doc("settings/cfg").onSnapshot(
    (d) => {
      const v = d.data();
      if (v)
        state.settings = {
          ...v,
          lag: v.lag ?? 3,
          rates: v.rates || {},
          permits: v.permits || {},
          tax: v.tax ?? 15,
          co: v.co || "",
          strn: v.strn || "",
          inv: v.inv || {},
          tm: v.tm ?? 25,
          sx: v.sx || {},
          arT: v.arT ?? 60,
        };
      render();
    },
    () => {},
  );
  render();
})();
