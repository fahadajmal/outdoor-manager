/** Confirmation dialog for every delete (built with DOM APIs, no inline script or HTML from data). */
import { siteName } from "../core/sites.js";

const LABEL = { s: "site", b: "booking", h: "hold", q: "quote", y: "payment", x: "expense", r: "receivable", i: "payment record", p: "field proof", l: "log entry", k: "permit", v: "vendor contract", g: "rent payment", w: "work order" };
export const describeRecord = (r) =>
  (LABEL[r.t] || "record") + [r.s ? " of " + siteName(r.s) : "", r.cl ? " for " + r.cl : r.party ? " for " + r.party : r.cat ? " (" + r.cat + ")" : ""].join("");

let open = null;
/** Resolves true when the person confirms. One dialog at a time. */
export function confirmDelete(message, { ok = "Delete", detail = "This cannot be undone from the app." } = {}) {
  if (open) open(false);
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "omdlg";
    d.setAttribute("aria-labelledby", "omdlg-t");
    const h = document.createElement("h3");
    h.id = "omdlg-t";
    h.textContent = message;
    const p = document.createElement("p");
    p.className = "note";
    p.textContent = detail;
    const row = document.createElement("div");
    row.className = "omdlg-acts";
    const no = document.createElement("button");
    no.type = "button";
    no.className = "btn-ghost";
    no.id = "omdlg-no";
    no.textContent = "Cancel";
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "btn danger";
    yes.id = "omdlg-ok";
    yes.textContent = ok;
    row.append(no, yes);
    d.append(h, p, row);
    document.body.appendChild(d);
    const done = (v) => {
      open = null;
      try {
        d.close();
      } catch (e) {}
      d.remove();
      resolve(v);
    };
    open = done;
    no.addEventListener("click", () => done(false));
    yes.addEventListener("click", () => done(true));
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      done(false);
    });
    d.showModal();
    no.focus();
  });
}
