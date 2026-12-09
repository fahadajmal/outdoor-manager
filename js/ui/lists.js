/**
 * List helpers added to every table after render (DOM only, no inline HTML):
 *   - a search box on each list (filters rows as you type, kept per list);
 *   - multi-select: a tick box on every row that has a delete button, with a
 *     bar for bulk delete (one confirmation dialog) and bulk CSV export.
 * Inventory and Bookings keep their own search; the Inventory table keeps
 * its own selection (bulk edit).
 */
import { state } from "../state.js";

const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "dataset") Object.assign(n.dataset, v);
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  kids.forEach((c) => n.appendChild(c));
  return n;
};

/** Visible text of a row: cell text without the unchosen <option>s, plus the values typed in its inputs. */
function rowText(tr) {
  const c = tr.cloneNode(true);
  c.querySelectorAll("select").forEach((x) => x.remove());
  return (
    c.textContent +
    " " +
    [...tr.querySelectorAll("input:not([type=checkbox]),select")]
      .map((i) => (i.tagName === "SELECT" ? (i.selectedOptions[0] || {}).textContent || "" : i.value))
      .join(" ")
  ).toLowerCase();
}

export function applySearch(table, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0,
    all = 0;
  for (const tr of table.tBodies[0].rows) {
    if (tr.classList.contains("empty-row") || tr.cells.length < 2) continue;
    all++;
    const ok = !words.length || words.every((w) => rowText(tr).includes(w));
    tr.hidden = !ok;
    if (ok) shown++;
  }
  const c = table.closest("section") && table.closest("section").querySelector(".tsearch-n");
  if (c) c.textContent = words.length ? shown + " of " + all + " shown" : "";
  // while searching, every match shows (the pager is hidden); clearing the search brings paging back
  const wrap = table.closest(".sc") || table,
    pager = wrap.nextElementSibling;
  if (pager && pager.classList.contains("pager")) pager.hidden = words.length > 0;
}

export function enhanceLists(root) {
  const ids = new Set(state.entries.map((e) => e.id));
  state.bulk = state.bulk.filter((id) => ids.has(id));
  let n = 0;
  root.querySelectorAll("section").forEach((sec) => {
    if (sec.classList.contains("inv") || sec.classList.contains("basket")) return;
    const t = sec.querySelector("table");
    if (!t || !t.tBodies[0] || t.closest("section") !== sec) return;
    const h = sec.querySelector("h2"),
      key = state.activeTab + ":" + ((h && h.textContent.trim()) || "list" + n++);
    const rows = [...t.tBodies[0].rows].filter((r) => !r.classList.contains("empty-row") && r.cells.length > 1);
    const wrap = t.closest(".sc") || t;
    const selectable = !t.querySelector("[data-sel]") && rows.some((r) => r.querySelector("button[data-del]"));
    if (selectable) {
      const head = t.tHead && t.tHead.rows[0];
      if (head) head.insertBefore(el("th", {}, [el("input", { type: "checkbox", "aria-label": "Select all", dataset: { omsa: key } })]), head.cells[0] || null);
      if (t.tFoot) [...t.tFoot.rows].forEach((r) => r.insertBefore(el("td"), r.cells[0] || null));
      for (const r of t.tBodies[0].rows) {
        const d = r.querySelector("button[data-del]");
        if (r.classList.contains("empty-row") || r.cells.length < 2) {
          if (r.cells[0]) r.cells[0].colSpan = (r.cells[0].colSpan || 1) + 1;
          continue;
        }
        const td = el("td", { class: "selc" });
        if (d) {
          const cb = el("input", { type: "checkbox", "aria-label": "Select row", dataset: { omsel: d.dataset.del } });
          cb.checked = state.bulk.includes(d.dataset.del);
          td.appendChild(cb);
        }
        r.insertBefore(td, r.cells[0]);
      }
      const picked = rows.map((r) => r.querySelector("button[data-del]")).filter((b) => b && state.bulk.includes(b.dataset.del)).length;
      if (picked) {
        const bar = el("div", { class: "bulkbar noprint", role: "region", "aria-label": "Bulk actions" }, [
          el("b", { text: picked + " selected" }),
          el("button", { type: "button", class: "btn danger", dataset: { ombulk: "del" }, text: "Delete selected" }),
          el("button", { type: "button", class: "btn-ghost", dataset: { ombulk: "csv" }, text: "Export selected (CSV)" }),
          el("button", { type: "button", class: "btn-ghost", dataset: { ombulk: "clr" }, text: "Clear selection" }),
        ]);
        wrap.parentNode.insertBefore(bar, wrap);
      }
    }
    const searchable = rows.length >= 3 && !sec.querySelector("[data-q], .fsearch, [data-omtq]");
    if (searchable) {
      const inp = el("input", { type: "search", class: "tsearch", placeholder: "Search this list", "aria-label": "Search " + (h ? h.textContent.trim() : "list"), dataset: { omtq: key } });
      inp.value = state.tableQ[key] || "";
      const box = el("div", { class: "tsearch-row noprint" }, [inp, el("span", { class: "note tsearch-n" })]);
      wrap.parentNode.insertBefore(box, wrap);
      if (inp.value) applySearch(t, inp.value);
    }
  });
}
