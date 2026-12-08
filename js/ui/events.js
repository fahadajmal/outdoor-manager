/** All clicks and form changes, handled by delegation on document. */
/* global XLSX */
import { builtInSites } from "../config/constants.js";
import { buildInvoices, calc, reportRows } from "../core/calculations.js";
import { today } from "../core/calendar.js";
import { hasBookingClash, siteById, siteInfo, siteName } from "../core/sites.js";
import {
  addEntry,
  addRecord,
  confirmArmed,
  logActivity,
  saveClientField,
  showWarning,
  updateEntry,
  updateSettings,
} from "../data/actions.js";
import { importWorkbook } from "../data/importers.js";
import { state } from "../state.js";
import { render } from "./render.js";
import { $, writeLocal } from "../utils/dom.js";
import { formatMillions, sum, toCsv } from "../utils/format.js";
import { OMB } from "../backend/index.js";

async function handleClick(e) {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.signout) {
    OMB.signOut();
    return;
  }
  if (b.dataset.urefresh) {
    state.profiles = null;
    state.profilesLoading = false;
    render();
    return;
  }
  if (b.dataset.impskip) {
    writeLocal("om-import-dismissed", "1");
    render();
    return;
  }
  if (b.dataset.implocal) {
    if (
      !confirm(
        "Import the data saved in this browser into the shared database? Do this only once. Existing shared data is kept; imported records are added next to it.",
      )
    )
      return;
    b.disabled = true;
    try {
      const n = await OMB.importLocal(state.localData);
      try {
        localStorage.setItem("om-local-imported", localStorage.getItem("om-local"));
        localStorage.removeItem("om-local");
      } catch (e) {}
      state.localData = null;
      logActivity("Imported browser-only data: " + n.entries + " records, " + n.clients + " clients");
      state.warning = "Imported " + n.entries + " records and " + n.clients + " clients.";
      render();
    } catch (err) {
      b.disabled = false;
      showWarning("Import failed: " + (err.message || err));
    }
    return;
  }
  if (b.dataset.tab) {
    state.activeTab = b.dataset.tab;
    state.warning = "";
    render();
  } else if (b.dataset.add) addRecord(b.dataset.add);
  else if (b.dataset.hf) {
    state.historyFilter = b.dataset.hf;
    render();
  } else if (b.dataset.rp) {
    const q = state.entries.find((x) => x.id === b.dataset.rp);
    if (q) updateEntry(q, { rec: q.amt });
  } else if (b.dataset.cr) {
    state.reportClient = b.dataset.cr;
    render();
    scrollTo(0, 0);
  } else if (b.dataset.yp) {
    const q = state.entries.find((x) => x.id === b.dataset.yp);
    if (q) updateEntry(q, { paid: !q.paid });
  } else if (b.dataset.se) {
    state.editingSite = b.dataset.se;
    render();
    scrollTo(0, 0);
  } else if (b.dataset.ec) {
    state.editingSite = null;
    render();
  } else if (b.dataset.sr) {
    await updateSettings({
      sx: { ...state.settings.sx, [b.dataset.sr]: { ...(state.settings.sx[b.dataset.sr] || {}), del: false } },
    });
    logActivity("Restored a site");
  } else if (b.dataset.bke !== undefined) {
    const cl = $("#bkc").value.trim(),
      rt = $("#bkr").value,
      mc = $("#bkm").value,
      p = {};
    if (cl) p.cl = cl;
    if (rt !== "") p.rate = +rt;
    if (mc !== "") p.mc = +mc;
    if (!Object.keys(p).length) return showWarning("Fill at least one field to apply.");
    if ((p.rate !== undefined && !(p.rate >= 0)) || (p.mc !== undefined && !(p.mc >= 0)))
      return showWarning("Rate and cost must be 0 or more.");
    for (const id of state.selectedSites) {
      const q = state.entries.find((x) => x.id === id && x.t === "s");
      if (q) await updateEntry(q, p);
    }
    if (p.rate !== undefined)
      await updateSettings({
        rates: { ...state.settings.rates, ...Object.fromEntries(state.selectedSites.map((id) => [id, p.rate])) },
      });
    state.warning = "";
    render();
  } else if (b.dataset.bkd !== undefined) {
    const ok = state.selectedSites.filter((id) => !state.entries.some((e) => e.s === id && e.t !== "l")),
      blocked = state.selectedSites.filter((id) => !ok.includes(id));
    if (!ok.length) return showWarning("None can be deleted: all selected sites have linked records.");
    if (!confirmArmed("bkd" + ok.join()))
      return showWarning(
        'Click "Delete selected" again to confirm deleting ' +
          ok.length +
          " site(s)" +
          (blocked.length ? " (" + blocked.length + " skipped: they have linked records)" : "") +
          ".",
      );
    const names = ok.map(siteName).join(", ");
    for (const id of ok) {
      if (state.db && !id.startsWith("loc_"))
        try {
          await state.db.collection("entries").doc(id).delete();
        } catch (e) {}
      else state.entries = state.entries.filter((x) => x.id !== id);
    }
    logActivity("Deleted sites: " + names);
    state.selectedSites = state.selectedSites.filter((id) => !ok.includes(id));
    state.warning = blocked.length ? blocked.length + " site(s) kept: they have linked records." : "";
    render();
  } else if (b.dataset.bkp !== undefined) {
    try {
      await state.downloads.save({
        filename: "outdoor-manager-backup-" + today + ".json",
        data: JSON.stringify(
          { exported: today, entries: state.entries, clients: state.clients, settings: state.settings },
          null,
          1,
        ),
      });
      logActivity("Exported a full backup");
    } catch (e) {
      showWarning("Download failed.");
    }
  } else if (b.dataset.sd) {
    const id = b.dataset.sd,
      s0 = builtInSites.find((x) => x.id === id),
      used = state.entries.filter((e) => e.s === id && e.t !== "l").length;
    if (used)
      return showWarning(
        "Cannot delete " +
          siteName(id) +
          ": it has " +
          used +
          " linked record(s) (bookings, holds, expenses, payments or proof). Delete those first.",
      );
    if (!confirmArmed("sd" + id)) return showWarning("Click ✕ again to confirm deleting " + siteName(id) + ".");
    logActivity("Deleted site " + siteName(id));
    if (s0)
      await updateSettings({ sx: { ...state.settings.sx, [id]: { ...(state.settings.sx[id] || {}), del: true } } });
    else if (state.db && !id.startsWith("loc_"))
      try {
        await state.db.collection("entries").doc(id).delete();
      } catch (e) {}
    else {
      state.entries = state.entries.filter((x) => x.id !== id);
      render();
    }
  } else if (b.dataset.sv) {
    const n = $("#sn").value.trim();
    if (!n) return showWarning("Enter a site name.");
    const sz = $("#sz").value.trim(),
      sh = Math.min(100, Math.max(1, +$("#ssh").value || 100)) / 100,
      mc = +$("#smc").value || 0,
      rt = +$("#srt").value || 0,
      c2 = $("#scl").value.trim() || "-";
    if (mc < 0 || rt < 0) return showWarning("Monthly cost and rate cannot be negative.");
    const la = $("#slat") ? $("#slat").value.trim() : "",
      lo = $("#slng") ? $("#slng").value.trim() : "";
    if ((la === "") !== (lo === "")) return showWarning("Enter both latitude and longitude, or leave both empty.");
    if (la !== "" && !(+la >= -90 && +la <= 90 && +lo >= -180 && +lo <= 180 && (+la || +lo)))
      return showWarning("Latitude must be between -90 and 90 and longitude between -180 and 180.");
    const geo = la === "" ? { lat: undefined, lng: undefined } : { lat: +(+la).toFixed(6), lng: +(+lo).toFixed(6) };
    if ($("#sst")) geo.st = $("#sst").value || undefined;
    if (state.sites.some((x) => x.n.trim().toLowerCase() === n.toLowerCase() && x.id !== state.editingSite))
      return showWarning('A site named "' + n + '" already exists.');
    state.warning = "";
    if (state.editingSite) {
      const s0 = builtInSites.find((x) => x.id === state.editingSite);
      if (s0) {
        const X = { ...(state.settings.sx[state.editingSite] || {}), n, sz, sh, cl: c2 };
        if (mc && mc !== Math.round(sum(s0.c) / 9)) X.mc = mc;
        await updateSettings({
          sx: { ...state.settings.sx, [state.editingSite]: X },
          rates: { ...state.settings.rates, [state.editingSite]: rt },
        });
      } else {
        const q = state.entries.find((x) => x.id === state.editingSite);
        if (q) await updateEntry(q, { n, sz, sh, mc, rate: rt, cl: c2, ...geo });
        await updateSettings({ rates: { ...state.settings.rates, [state.editingSite]: rt } });
      }
      logActivity("Edited site " + n);
      state.editingSite = null;
      render();
    } else {
      const extra = Object.fromEntries(Object.entries(geo).filter(([, v]) => v !== undefined));
      await addEntry({ t: "s", n, sz, sh, mc, rate: rt, cl: c2, ...extra });
      logActivity("Added site " + n);
    }
  } else if (b.dataset.imp) {
    const fl0 = $("#xf") && $("#xf").files[0];
    if (!fl0) return;
    try {
      const wk = XLSX.read(await fl0.arrayBuffer(), { cellDates: true });
      state.importMessage = await importWorkbook(wk);
      logActivity("Imported from a file: " + state.importMessage);
    } catch (e) {
      state.importMessage = "Could not read that file.";
    }
    render();
  } else if (b.dataset.tpl) {
    try {
      await state.downloads.save({
        filename: "sites-template.csv",
        data: "Site code,Vendor / media owner,Vendor site code,Ownership type,Company share %,City,Area / district,Road / street,Landmark / intersection,Latitude,Longitude,Media category,Number of faces,Size as given by vendor,Width,Height,Size unit,List rate (PKR / month),Monthly operating cost (PKR),Current client,Daily impressions,Traffic data source,Permit expiry date\nKHI-0001,Own company,,Own,100,Karachi,Clifton,Example Road,Example Chowk,24.8138,67.0300,Billboard,1,40 x 15 ft,40,15,ft,800000,350000,,100000,Estimated,2027-06-30\n",
      });
    } catch (e) {}
  } else if (b.dataset.view) {
    state.viewedInvoice = b.dataset.view;
    render();
    scrollTo(0, 0);
  } else if (b.dataset.close) {
    state.viewedInvoice = state.viewedQuote = state.rateCardSite = state.reportClient = null;
    render();
  } else if (b.dataset.qv) {
    state.viewedQuote = b.dataset.qv;
    render();
    scrollTo(0, 0);
  } else if (b.dataset.ss) {
    state.rateCardSite = b.dataset.ss;
    render();
    scrollTo(0, 0);
  } else if (b.dataset.win) {
    const q = state.entries.find((e) => e.id === b.dataset.win);
    if (!q || q.st === "Won") return;
    const bad = q.ss.filter((id) => hasBookingClash(id, q.m, q.n));
    if (bad.length) return showWarning("Not won: already booked in those months - " + bad.map(siteName).join(", "));
    state.warning = "";
    for (const id of q.ss) {
      const o = {
        t: "b",
        s: id,
        cl: q.cl,
        m: q.m,
        n: q.n,
        a: Math.round((state.settings.rates[id] ?? siteById(id).rate) * (1 - q.d / 100)),
      };
      if (state.db)
        try {
          await state.db.collection("entries").add(o);
        } catch (e) {
          state.entries.push({ ...o, id: "loc_" + Math.random() });
        }
      else state.entries.push({ ...o, id: "loc_" + Math.random() });
    }
    await updateEntry(q, { st: "Won" });
    render();
  } else if (b.dataset.print) {
    if (b.dataset.print === "fin") {
      state.activeTab = "fin";
      render();
    }
    setTimeout(() => print(), 60);
  } else if (b.dataset.rep) {
    try {
      await state.downloads.save({
        filename: "outdoor-" + b.dataset.rep + ".csv",
        data: toCsv(reportRows(b.dataset.rep, calc())),
      });
    } catch (e) {}
  } else if (b.dataset.pay) {
    const x = buildInvoices(calc()).find((i) => i.key === b.dataset.pay);
    if (!x) return;
    if (x.paid) {
      if (state.db && !x.pid.startsWith("loc_"))
        try {
          await state.db.collection("entries").doc(x.pid).delete();
        } catch (e) {}
      else {
        state.entries = state.entries.filter((e) => e.id !== x.pid);
        render();
      }
    } else {
      const o = { t: "i", k: x.key, d: today };
      if (state.db)
        try {
          await state.db.collection("entries").add(o);
        } catch (e) {
          state.entries.push({ ...o, id: "loc_" + Date.now() + Math.random().toString(36).slice(2, 7) });
          render();
        }
      else {
        state.entries.push({ ...o, id: "loc_" + Date.now() + Math.random().toString(36).slice(2, 7) });
        render();
      }
    }
  } else if (b.dataset.del) {
    const id = b.dataset.del;
    if (!confirmArmed("del" + id)) return showWarning("Click ✕ again to confirm the delete.");
    const dr = state.entries.find((x) => x.id === id);
    logActivity(
      "Deleted " +
        (dr
          ? ({ b: "booking", x: "expense" }[dr.t] || dr.t) +
            " " +
            (dr.s ? siteName(dr.s) : "") +
            " " +
            (dr.cl || dr.cat || "") +
            " " +
            (dr.a != null ? formatMillions(dr.a) : "")
          : "a record"),
    );
    if (state.db && !id.startsWith("loc_"))
      try {
        await state.db.collection("entries").doc(id).delete();
      } catch (e) {}
    else {
      state.entries = state.entries.filter((x) => x.id !== id);
      render();
    }
  }
}

async function handleChange(e) {
  const t = e.target;
  if (t.dataset.q) {
    state.search[t.dataset.q] = t.value;
    render();
    return;
  }
  if (t.dataset.eb) {
    const q = state.entries.find((x) => x.id === t.dataset.eb);
    if (!q) return;
    const fld = t.dataset.f;
    let v = t.value;
    if (fld === "cl") {
      v = v.trim();
      if (!v) return showWarning("Client name cannot be empty.");
    } else if (fld === "n") {
      v = Math.floor(+v);
      if (!(v >= 1) || q.m + v > 9)
        return showWarning("Months must be between 1 and " + (9 - q.m) + " for this start month.");
      if (state.entries.some((x) => x !== q && x.t === "b" && x.s === q.s && q.m < x.m + x.n && x.m < q.m + v))
        return showWarning("Not changed: it would overlap another booking of this site.");
    } else {
      v = +v;
      if (!(v > 0) || v > 1e10) return showWarning("Enter an amount above 0 (PKR).");
    }
    state.warning = "";
    await updateEntry(q, { [fld]: v });
    return;
  }
  if (t.dataset.sel) {
    state.selectedSites = t.checked
      ? [...new Set([...state.selectedSites, t.dataset.sel])]
      : state.selectedSites.filter((x) => x !== t.dataset.sel);
    render();
    return;
  }
  if (t.dataset.selall !== undefined) {
    state.selectedSites = t.checked ? state.visibleSites.slice() : [];
    render();
    return;
  }
  if (t.id === "lag") updateSettings({ lag: Math.min(12, Math.max(0, Math.round(+t.value || 0))) });
  else if (t.id === "ard") {
    state.receivablesFilter.d = t.value;
    render();
  } else if (t.id === "arp") {
    state.receivablesFilter.p = t.value;
    render();
  } else if (t.dataset.art) updateSettings({ arT: Math.max(0, Math.round(+t.value || 0)) });
  else if (t.dataset.ra) {
    const q = state.entries.find((x) => x.id === t.dataset.ra);
    if (q) updateEntry(q, { rec: Math.max(0, +t.value || 0) });
  } else if (t.id === "role") {
    writeLocal("om-role", t.value);
    render();
  } else if (t.id === "who") {
    writeLocal("om-name", t.value.trim());
    if (state.mode === "cloud" && state.currentUser && t.value.trim()) OMB.updateName(t.value.trim());
  } else if (t.dataset.urole) {
    try {
      await OMB.setRole(t.dataset.urole, t.value);
      logActivity(
        "Changed role of " +
          ((state.profiles || []).find((u) => u.id === t.dataset.urole) || {}).email +
          " to " +
          t.value,
      );
      state.warning = "";
      state.profiles = null;
      state.profilesLoading = false;
      if (state.currentUser && t.dataset.urole === state.currentUser.id) state.currentUser.role = t.value;
    } catch (err) {
      showWarning("Could not change role: " + (err.message || err));
      state.profiles = null;
      state.profilesLoading = false;
    }
    render();
  } else if (t.dataset.rate)
    updateSettings({ rates: { ...state.settings.rates, [t.dataset.rate]: Math.max(0, +t.value || 0) } });
  else if (t.dataset.pe) updateSettings({ permits: { ...state.settings.permits, [t.dataset.pe]: { exp: t.value } } });
  else if (t.dataset.ci) saveClientField(t.dataset.ci, t.dataset.f, t.value);
  else if (t.dataset.fl) {
    state.inventoryFilter[t.dataset.fl] = t.value;
    render();
  } else if (t.dataset.iv)
    updateSettings({
      inv: {
        ...state.settings.inv,
        [t.dataset.iv]: {
          ...siteInfo(t.dataset.iv),
          [t.dataset.f]: t.dataset.f === "imp" ? Math.max(0, +t.value || 0) : t.value,
        },
      },
    });
  else if (t.dataset.pk) {
    const w = t.dataset.pk;
    if (w === "s")
      state.packageDraft.s = t.checked
        ? [...state.packageDraft.s, t.value]
        : state.packageDraft.s.filter((x) => x !== t.value);
    else state.packageDraft[w] = Math.max(0, +t.value || 0);
    render();
  } else if (t.dataset.cf)
    updateSettings({
      [t.dataset.cf]: ["tax", "tm"].includes(t.dataset.cf) ? Math.min(100, Math.max(0, +t.value || 0)) : t.value,
    });
  else if (t.dataset.qs) {
    const q = state.entries.find((x) => x.id === t.dataset.qs);
    if (q) updateEntry(q, { st: t.value });
  } else if (t.dataset.qr) {
    const q = state.entries.find((x) => x.id === t.dataset.qr);
    if (q) updateEntry(q, { why: t.value });
  } else if (t.dataset.ph) {
    const fl = t.files[0];
    if (fl && state.assets)
      try {
        const u = (await state.assets.upload(fl)).url;
        updateSettings({ inv: { ...state.settings.inv, [t.dataset.ph]: { ...siteInfo(t.dataset.ph), photo: u } } });
      } catch (e) {}
  }
}

export function installEventHandlers() {
  document.addEventListener("click", handleClick);
  document.addEventListener("change", handleChange);
}
