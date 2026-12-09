/** Entry point: signs in through the backend, wires live data into state, first render. */
import { applyStart } from "./core/calendar.js";
import { showWarning } from "./data/actions.js";
import { state } from "./state.js";
import { installEventHandlers } from "./ui/events.js";
import { installShellHandlers } from "./ui/shell.js";
import { render } from "./ui/render.js";
import { $ } from "./utils/dom.js";
import { escapeHtml } from "./utils/format.js";
import { OMB } from "./backend/index.js";

applyStart();

installEventHandlers();
installShellHandlers(() => render());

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
