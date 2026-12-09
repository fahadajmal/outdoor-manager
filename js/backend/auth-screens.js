/**
 * Sign-in, sign-up, password reset and "waiting for approval" screens.
 * Styles live in styles.css (#omauth).
 */
import { icon } from "../ui/icons.js";
import { themeSwitch } from "../ui/shell.js";

const esc = (s) =>
  String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const SUBTITLES = {
  signin: "Welcome back. Sign in to manage your sites.",
  signup: "Create your account to get started.",
  reset: "We will email you a link to choose a new password.",
  recovery: "Choose a new password for your account.",
};

/** Split screen: branded hero on the left, the form card on the right. All static text. */
function frame(card) {
  return (
    '<div class="auth">' +
    '<aside class="auth-hero"><div class="auth-brand"><span class="logo">' +
    icon("logo") +
    '</span><span class="brand-name">Outdoor <em>Manager</em></span></div>' +
    '<div class="auth-pitch"><span class="eyebrow dark">Billboard business, organised</span>' +
    "<h2>Run every billboard site from one place.</h2>" +
    "<p>Inventory, bookings, invoices, field proof and cash flow for your outdoor advertising sites, shared with your team in real time.</p>" +
    '<ul class="auth-feat">' +
    ["sites:Sites, rates and permits", "plan:Bookings, holds and the availability planner", "inv:Invoices, receivables and cash flow", "proof:Day and night field proof"]
      .map((x) => {
        const [i, t] = x.split(":");
        return "<li>" + icon(i, "ic sm") + "<span>" + t + "</span></li>";
      })
      .join("") +
    "</ul></div>" +
    '<div class="auth-foot">Your data is private to your team. Each person sees only what their role allows.</div></aside>' +
    '<div class="auth-main"><div class="auth-top">' +
    themeSwitch() +
    "</div>" +
    card +
    "</div></div>"
  );
}

const describeError = (e) => (e && (e.message || e.error_description || e.msg)) || String(e);

function ensureRoot() {
  let root = document.getElementById("omauth");
  if (!root) {
    root = document.createElement("div");
    root.id = "omauth";
    document.body.appendChild(root);
  }
  document.body.classList.add("omauth");
  return root;
}

export function hideAuthScreen() {
  const root = document.getElementById("omauth");
  if (root) root.remove();
  document.body.classList.remove("omauth");
}

/** Shows one screen; resolves with whatever `done(value)` is called with. */
function showScreen(build) {
  return new Promise((resolve) => build(ensureRoot(), resolve));
}

const TITLES = {
  signin: "Sign in",
  signup: "Create account",
  reset: "Reset password",
  recovery: "Choose a new password",
};
const SUBMIT_LABELS = {
  signin: "Sign in",
  signup: "Create account",
  reset: "Email me a reset link",
  recovery: "Save password",
};

/**
 * @param {object} opts
 * @param {object|null} opts.sb        Supabase client (null when not configured)
 * @param {boolean} opts.configured    whether config.js has real values
 * @param {boolean} [opts.recovery]    show the "choose a new password" form
 * @returns {Promise<{session?: object, offline?: true}>}
 */
export function authScreen({ sb, configured, recovery = false }) {
  return showScreen((root, done) => {
    let mode = recovery ? "recovery" : "signin",
      note = "",
      err = "";

    function draw() {
      const needsPassword = mode !== "reset";
      root.innerHTML = frame(
        '<div class="card"><div class="card-brand">' +
        icon("logo", "ic") +
        "<span>Outdoor Manager</span></div><h1>" +
        TITLES[mode] +
        '</h1><div class="note">' +
        SUBTITLES[mode] +
        "</div>" +
        (!configured
          ? '<div class="warn" style="margin-top:12px">Supabase is not configured yet. Put your project URL and public key in <b>config.js</b> (see README). Until then you can only use the app offline, in this browser.</div>'
          : "") +
        '<form id="omf" novalidate>' +
        (mode !== "recovery"
          ? '<label>Email<input id="ome" type="email" autocomplete="username" required></label>'
          : "") +
        (needsPassword
          ? "<label>" +
            (mode === "recovery" ? "New password" : "Password") +
            '<input id="omp" type="password" autocomplete="' +
            (mode === "signin" ? "current-password" : "new-password") +
            '" minlength="6" required></label>'
          : "") +
        '<div class="err" id="omerr" role="alert">' +
        esc(err) +
        '</div><div class="ok">' +
        esc(note) +
        "</div>" +
        '<button class="btn" type="submit">' +
        SUBMIT_LABELS[mode] +
        "</button></form>" +
        '<div class="links">' +
        (mode === "signin"
          ? '<button class="lk" data-m="signup">Create account</button><button class="lk" data-m="reset">Forgot password?</button>'
          : mode === "recovery"
            ? ""
            : '<button class="lk" data-m="signin">Back to sign in</button>') +
        "</div>" +
        (!configured
          ? '<div class="links"><button class="lk" id="omoff">Use offline (this browser only)</button></div>'
          : "") +
        (mode === "signup"
          ? '<p class="note">The first account created becomes the Owner. Later accounts wait for the Owner to approve them and assign a role.</p>'
          : "") +
        "</div>",
      );
      root.querySelectorAll("[data-m]").forEach((b) => {
        b.onclick = () => {
          mode = b.dataset.m;
          err = note = "";
          draw();
        };
      });
      const offline = root.querySelector("#omoff");
      if (offline) offline.onclick = () => done({ offline: true });
      root.querySelector("#omf").onsubmit = submit;
      const first = root.querySelector("#ome") || root.querySelector("#omp");
      if (first) first.focus();
    }

    async function submit(ev) {
      ev.preventDefault();
      err = note = "";
      const email = ((root.querySelector("#ome") || {}).value || "").trim();
      const pass = (root.querySelector("#omp") || {}).value || "";
      if (!configured) {
        err = "Supabase is not configured (see config.js).";
        return draw();
      }
      const btn = root.querySelector("button[type=submit]");
      btn.disabled = true;
      const backTo = location.origin + location.pathname;
      try {
        if (mode === "signin") {
          const r = await sb.auth.signInWithPassword({ email, password: pass });
          if (r.error) throw r.error;
          return done({ session: r.data.session });
        } else if (mode === "signup") {
          const r = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: backTo } });
          if (r.error) throw r.error;
          if (r.data.session) return done({ session: r.data.session });
          note = "Check your email and click the confirmation link, then sign in.";
          mode = "signin";
        } else if (mode === "reset") {
          const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: backTo });
          if (r.error) throw r.error;
          note = "If that address has an account, a reset link is on its way.";
          mode = "signin";
        } else if (mode === "recovery") {
          const r = await sb.auth.updateUser({ password: pass });
          if (r.error) throw r.error;
          history.replaceState(null, "", location.pathname);
          const g = await sb.auth.getSession();
          return done({ session: g.data.session });
        }
      } catch (e) {
        err = describeError(e);
      }
      draw();
    }

    draw();
  });
}

/** Shown to signed-in users whose role is still Pending; polls until approved. */
export function pendingScreen({ profile, loadProfile, isApproved, signOut }) {
  return showScreen((root, done) => {
    root.innerHTML = frame(
      '<div class="card"><div class="card-brand">' +
      icon("logo", "ic") +
      "<span>Outdoor Manager</span></div><h1>Almost there</h1><div class=\"note\">Signed in as " +
      esc(profile.email) +
      "</div>" +
      "<p>Your account is waiting for approval. Ask the Owner to open <b>Users</b> and give you a role (Sales, Field or Accounts).</p>" +
      '<form><button class="btn" type="button" id="omchk">Check again</button></form>' +
      '<div class="links"><button class="lk" id="omout">Sign out</button></div></div>',
    );
    let timer = null;
    const finish = (p) => {
      clearInterval(timer);
      done(p);
    };
    async function check() {
      try {
        const p = await loadProfile();
        if (p && isApproved(p)) finish(p);
      } catch (e) {
        /* keep waiting */
      }
    }
    root.querySelector("#omchk").onclick = check;
    root.querySelector("#omout").onclick = () => signOut();
    timer = setInterval(check, 5000); // picks up the Owner's approval automatically
  });
}
