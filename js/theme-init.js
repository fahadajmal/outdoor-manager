// Runs before first paint (classic script, no inline JS under the CSP):
// applies the remembered theme (light / dark / system) and the collapsed sidebar.
(function () {
  try {
    var t = localStorage.getItem("om-theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    if (localStorage.getItem("om-side") === "collapsed") document.documentElement.classList.add("side-collapsed");
  } catch (e) {}
})();
