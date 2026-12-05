/* Outdoor Manager - Supabase backend layer.
 * Replaces the four services of the original Claude-hosted version:
 *   database service        -> OMB.db         (Firestore-style shim over Postgres tables + realtime)
 *   user identity service  -> OMB.boot().me  (Supabase Auth + profiles table with a role)
 *   asset upload service   -> OMB.assets     (Supabase Storage bucket 'photos')
 *   download service       -> OMB.downloads  (plain browser download)
 * Depends on vendor/supabase.min.js and config.js.
 */
(function () {
  'use strict';
  var CFG = window.OM_CONFIG || {};
  var URL_ = String(CFG.SUPABASE_URL || ''), KEY = String(CFG.SUPABASE_ANON_KEY || '');
  var configured = /^https?:\/\//i.test(URL_) && KEY.length > 20 && !/YOUR_|PLACEHOLDER|example\.supabase/i.test(URL_ + KEY);
  var sb = null, me = null;
  var ROLES = ['Owner', 'Sales', 'Field', 'Accounts'];

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function report(msg) { try { window.dispatchEvent(new CustomEvent('omb-error', { detail: String(msg) })); } catch (e) {} }
  function nice(e) { return (e && (e.message || e.error_description || e.msg)) || String(e); }

  // ------------------------------------------------------------------ sign-in UI
  var CSS = '#omauth{position:fixed;inset:0;z-index:100;background:var(--bg,#f4f6f7);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}' +
    '#omauth .card{background:var(--pan,#fff);border:1px solid var(--line,#d9e0e5);border-top:6px solid var(--g,#0f6b4f);border-radius:8px;padding:22px 22px 18px;width:100%;max-width:380px}' +
    '#omauth h1{font-size:30px;margin:0 0 2px;color:var(--ink,#14212b)}#omauth p{margin:6px 0}' +
    '#omauth form{display:flex;flex-direction:column;gap:10px;margin-top:12px}#omauth .btn{width:100%}' +
    '#omauth .lk{font-size:13px}#omauth .err{color:var(--r,#b83a24);font-size:13px;min-height:1em}' +
    '#omauth .ok{color:var(--g,#0f6b4f);font-size:13px}#omauth .links{display:flex;justify-content:space-between;gap:8px;margin-top:10px;flex-wrap:wrap}' +
    'body.omauth nav,body.omauth main{display:none}';
  function ensureUI() {
    if (document.getElementById('omauth')) return document.getElementById('omauth');
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var d = document.createElement('div'); d.id = 'omauth'; document.body.appendChild(d);
    document.body.classList.add('omauth');
    return d;
  }
  function hideUI() { var d = document.getElementById('omauth'); if (d) d.remove(); document.body.classList.remove('omauth'); }

  // Shows one screen; resolves with whatever `done(value)` is called with.
  function screen(build) {
    return new Promise(function (resolve) { build(ensureUI(), resolve); });
  }

  function authScreen(opts) {
    opts = opts || {};
    return screen(function (root, done) {
      var mode = opts.recovery ? 'recovery' : 'signin', note = '', err = '';
      function draw() {
        var title = { signin: 'Sign in', signup: 'Create account', reset: 'Reset password', recovery: 'Choose a new password' }[mode];
        var pw = mode !== 'reset';
        root.innerHTML = '<div class="card"><h1>Outdoor Manager</h1><div class="note">' + title + '</div>' +
          (!configured ? '<div class="warn" style="margin-top:12px">Supabase is not configured yet. Put your project URL and public key in <b>config.js</b> (see README). Until then you can only use the app offline, in this browser.</div>' : '') +
          '<form id="omf" novalidate>' +
          (mode !== 'recovery' ? '<label>Email<input id="ome" type="email" autocomplete="username" required></label>' : '') +
          (pw ? '<label>' + (mode === 'recovery' ? 'New password' : 'Password') + '<input id="omp" type="password" autocomplete="' + (mode === 'signin' ? 'current-password' : 'new-password') + '" minlength="6" required></label>' : '') +
          '<div class="err" id="omerr" role="alert">' + esc(err) + '</div><div class="ok">' + esc(note) + '</div>' +
          '<button class="btn" type="submit">' + { signin: 'Sign in', signup: 'Create account', reset: 'Email me a reset link', recovery: 'Save password' }[mode] + '</button></form>' +
          '<div class="links">' +
          (mode === 'signin' ? '<button class="lk" data-m="signup">Create account</button><button class="lk" data-m="reset">Forgot password?</button>' : mode === 'recovery' ? '' : '<button class="lk" data-m="signin">Back to sign in</button>') +
          '</div>' +
          (!configured ? '<div class="links"><button class="lk" id="omoff">Use offline (this browser only)</button></div>' : '') +
          (mode === 'signup' ? '<p class="note">The first account created becomes the Owner. Later accounts wait for the Owner to approve them and assign a role.</p>' : '') + '</div>';
        root.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { mode = b.dataset.m; err = note = ''; draw(); }; });
        var off = root.querySelector('#omoff'); if (off) off.onclick = function () { done({ offline: true }); };
        root.querySelector('#omf').onsubmit = submit;
        var f = root.querySelector('#ome') || root.querySelector('#omp'); if (f) f.focus();
      }
      async function submit(ev) {
        ev.preventDefault(); err = note = '';
        var email = ((root.querySelector('#ome') || {}).value || '').trim(), pass = (root.querySelector('#omp') || {}).value || '';
        if (!configured) { err = 'Supabase is not configured (see config.js).'; return draw(); }
        var btn = root.querySelector('button[type=submit]'); btn.disabled = true;
        try {
          if (mode === 'signin') {
            var r = await sb.auth.signInWithPassword({ email: email, password: pass });
            if (r.error) throw r.error;
            return done({ session: r.data.session });
          } else if (mode === 'signup') {
            var s = await sb.auth.signUp({ email: email, password: pass, options: { emailRedirectTo: location.origin + location.pathname } });
            if (s.error) throw s.error;
            if (s.data.session) return done({ session: s.data.session });
            note = 'Check your email and click the confirmation link, then sign in.'; mode = 'signin';
          } else if (mode === 'reset') {
            var q = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
            if (q.error) throw q.error;
            note = 'If that address has an account, a reset link is on its way.'; mode = 'signin';
          } else if (mode === 'recovery') {
            var u = await sb.auth.updateUser({ password: pass });
            if (u.error) throw u.error;
            history.replaceState(null, '', location.pathname);
            var g = await sb.auth.getSession();
            return done({ session: g.data.session });
          }
        } catch (e) { err = nice(e); }
        draw();
      }
      draw();
    });
  }

  function pendingScreen(profile) {
    return screen(function (root, done) {
      root.innerHTML = '<div class="card"><h1>Outdoor Manager</h1><div class="note">Signed in as ' + esc(profile.email) + '</div>' +
        '<p>Your account is waiting for approval. Ask the Owner to open <b>Users</b> and give you a role (Sales, Field or Accounts).</p>' +
        '<form><button class="btn" type="button" id="omchk">Check again</button></form>' +
        '<div class="links"><button class="lk" id="omout">Sign out</button></div></div>';
      var timer = null;
      var finish = function (v) { clearInterval(timer); done(v); };
      async function check() {
        try { var p = await loadProfile(); if (p && ROLES.indexOf(p.role) >= 0) finish(p); } catch (e) {}
      }
      root.querySelector('#omchk').onclick = check;
      root.querySelector('#omout').onclick = function () { signOut(); };
      timer = setInterval(check, 5000);   // picks up the Owner's approval automatically
    });
  }

  // ------------------------------------------------------------------ auth / profile
  async function loadProfile() {
    var r = await sb.auth.getUser();
    var u = r && r.data && r.data.user; if (!u) return null;
    for (var i = 0; i < 4; i++) {            // the signup trigger may take a moment
      var p = await sb.from('profiles').select('id,email,name,role').eq('id', u.id).maybeSingle();
      if (p.data) return p.data;
      await new Promise(function (ok) { setTimeout(ok, 400); });
    }
    return null;
  }
  async function signOut() { try { await sb.auth.signOut(); } catch (e) {} location.reload(); }

  // ------------------------------------------------------------------ Firestore-style db shim
  var cache, listeners, pending = false, channel = null;
  function resetState() { cache = { entries: new Map(), clients: new Map(), cfg: null }; listeners = { entries: [], clients: [], cfg: [] }; }
  resetState();

  function snap(kind) {
    if (kind === 'cfg') { var v = cache.cfg; return { data: function () { return v ? JSON.parse(JSON.stringify(v)) : undefined; } }; }
    var docs = []; cache[kind].forEach(function (data, id) { docs.push({ id: id, data: function () { return data; } }); });
    return { docs: docs };
  }
  function emit(kind) { listeners[kind].forEach(function (cb) { try { cb(snap(kind)); } catch (e) { console.error(e); } }); }
  function emitAll() { emit('entries'); emit('clients'); emit('cfg'); }
  function emitSoon() { if (pending) return; pending = true; setTimeout(function () { pending = false; emitAll(); }, 40); }

  async function fetchAll(table) {
    var out = [], from = 0, step = 1000;
    for (;;) {
      var q = sb.from(table).select('*').order(table === 'entries' ? 'created_at' : 'id', { ascending: true }).order('id', { ascending: true }).range(from, from + step - 1);
      var r = await q; if (r.error) throw r.error;
      out = out.concat(r.data); if (r.data.length < step) break; from += step;
    }
    return out;
  }
  async function loadAll() {
    var res = await Promise.all([fetchAll('entries'), fetchAll('clients'), sb.from('settings').select('*').eq('id', 'cfg').maybeSingle()]);
    cache.entries = new Map(res[0].map(function (r) { return [r.id, r.data || {}]; }));
    cache.clients = new Map(res[1].map(function (r) { return [r.id, r.data || {}]; }));
    cache.cfg = res[2].data ? (res[2].data.data || {}) : null;
  }
  function startRealtime() {
    var first = true;
    channel = sb.channel('omb-data');
    ['entries', 'clients', 'settings'].forEach(function (t) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, function (p) {
        if (t === 'settings') { if (p.eventType !== 'DELETE' && p.new && p.new.id === 'cfg') cache.cfg = p.new.data || {}; }
        else {
          var m = cache[t];
          if (p.eventType === 'DELETE') m.delete(p.old.id); else m.set(p.new.id, p.new.data || {});
        }
        emitSoon();
      });
    });
    channel.subscribe(function (status) {
      if (status === 'SUBSCRIBED') {
        if (first) { first = false; return; }          // initial data was loaded before subscribing
        loadAll().then(emitAll).catch(function () {}); // reconnected: catch up on anything missed
      }
    });
  }
  function fail(e) { report('Could not save: ' + nice(e)); setTimeout(emitAll, 0); throw e; }

  var db = {
    collection: function (name) {
      var tbl = name === 'clients' ? 'clients' : 'entries';
      return {
        onSnapshot: function (cb) { listeners[tbl].push(cb); setTimeout(function () { cb(snap(tbl)); }, 0); return function () { listeners[tbl] = listeners[tbl].filter(function (x) { return x !== cb; }); }; },
        add: async function (o) {
          var r = await sb.from('entries').insert({ data: o }).select('id,data').single();
          if (r.error) fail(r.error);
          cache.entries.set(r.data.id, r.data.data); emit('entries'); return { id: r.data.id };
        },
        doc: function (id) {
          return {
            set: async function (o) {
              if (tbl === 'clients') {
                var c = await sb.from('clients').upsert({ id: id, data: o }).select('id').single();
                if (c.error) fail(c.error);
                cache.clients.set(id, o);
              } else {
                var r = await sb.from('entries').update({ data: o }).eq('id', id).select('id');
                if (r.error) fail(r.error);
                if (!r.data.length) fail(new Error('not permitted for your role, or the record no longer exists'));
                cache.entries.set(id, o);
              }
              emit(tbl);
            },
            delete: async function () {
              var r = await sb.from(tbl).delete().eq('id', id).select('id');
              if (r.error) fail(r.error);
              if (!r.data.length) fail(new Error('not permitted for your role, or the record no longer exists'));
              cache[tbl].delete(id); emit(tbl);
            }
          };
        }
      };
    },
    doc: function (path) {           // only 'settings/cfg' is used
      return {
        onSnapshot: function (cb) { listeners.cfg.push(cb); setTimeout(function () { cb(snap('cfg')); }, 0); return function () { listeners.cfg = listeners.cfg.filter(function (x) { return x !== cb; }); }; },
        set: async function (o) {
          var r = await sb.from('settings').upsert({ id: 'cfg', data: o }).select('id').single();
          if (r.error) fail(r.error);
          cache.cfg = o; emit('cfg');
        }
      };
    }
  };

  // ------------------------------------------------------------------ photos
  function shrink(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return resolve(file);
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(u); resolve(file); };
      img.src = u;
    });
  }
  var assets = {
    upload: async function (file) {
      try {
        var blob = await shrink(file), type = blob.type || file.type || 'image/jpeg';
        var ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' })[type] || 'jpg';
        var path = (me ? me.id : 'anon') + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
        var r = await sb.storage.from('photos').upload(path, blob, { contentType: type, cacheControl: '31536000' });
        if (r.error) throw r.error;
        return { url: sb.storage.from('photos').getPublicUrl(path).data.publicUrl };
      } catch (e) { report('Photo upload failed: ' + nice(e)); throw e; }
    }
  };

  // ------------------------------------------------------------------ downloads
  var downloads = {
    save: async function (o) {
      var name = o.filename || 'download.txt', data = o.data == null ? '' : o.data;
      var type = /\.csv$/i.test(name) ? 'text/csv;charset=utf-8' : /\.json$/i.test(name) ? 'application/json' : 'application/octet-stream';
      var parts = /\.csv$/i.test(name) && typeof data === 'string' ? ['\ufeff', data] : [data];   // BOM so Excel reads UTF-8
      var url = URL.createObjectURL(new Blob(parts, { type: type })), a = document.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
  };

  // ------------------------------------------------------------------ boot
  async function boot() {
    if (!configured) {
      await authScreen();          // only resolves through "Use offline"
      hideUI(); return { mode: 'local' };
    }
    sb = window.supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    var recovery = /type=recovery/.test(location.hash);
    sb.auth.onAuthStateChange(function (ev) { if (ev === 'PASSWORD_RECOVERY') recovery = true; if (ev === 'SIGNED_OUT' && me) location.reload(); });
    var g = await sb.auth.getSession(), session = g.data && g.data.session;
    if (recovery && session) { await authScreen({ recovery: true }); session = (await sb.auth.getSession()).data.session; }
    if (!session) { var a = await authScreen(); session = a.session; }
    var p = await loadProfile();
    if (!p) { await sb.auth.signOut(); throw new Error('Your account has no profile yet. Run supabase/schema.sql, then sign up again.'); }
    if (ROLES.indexOf(p.role) < 0) p = await pendingScreen(p);
    hideUI();
    me = { id: p.id, email: p.email, name: p.name || (p.email || '').split('@')[0], role: p.role };
    await loadAll();
    startRealtime();
    return { mode: 'cloud', me: me };
  }

  // ------------------------------------------------------------------ users (Owner) + local import
  async function listProfiles() {
    var r = await sb.from('profiles').select('id,email,name,role,created_at').order('created_at', { ascending: true });
    if (r.error) throw r.error; return r.data;
  }
  async function setRole(id, role) {
    var r = await sb.from('profiles').update({ role: role }).eq('id', id).select('id');
    if (r.error) throw r.error;
    if (!r.data.length) throw new Error('not permitted');
  }
  async function updateName(name) {
    if (!me || !sb) return;
    me.name = name || me.name;
    await sb.from('profiles').update({ name: name }).eq('id', me.id);
  }

  // One-time import of the old browser-only data ('om-local' = {E, CL, cfg}). Owner only.
  async function importLocal(L) {
    var idMap = {}, n = 0, newId = function () { return (crypto.randomUUID ? crypto.randomUUID() : 'i' + Date.now() + Math.random().toString(36).slice(2)); };
    (L.E || []).forEach(function (e) { if (e && e.t === 's') idMap[e.id] = newId(); });
    var mapCfgKeys = function (o) { var r = {}; Object.keys(o || {}).forEach(function (k) { r[idMap[k] || k] = o[k]; }); return r; };
    var rows = [];
    (L.E || []).forEach(function (e) {
      if (!e || !e.t) return;
      var d = Object.assign({}, e), id = idMap[e.id] || null; delete d.id;
      if (d.s && idMap[d.s]) d.s = idMap[d.s];
      if (Array.isArray(d.ss)) d.ss = d.ss.map(function (x) { return idMap[x] || x; });
      if (d.t === 'i' && typeof d.k === 'string') { var m = /^(.*)-(\d+)$/.exec(d.k); if (m && idMap[m[1]]) d.k = idMap[m[1]] + '-' + m[2]; }
      rows.push({ id: id || newId(), data: d });
    });
    for (var i = 0; i < rows.length; i += 200) {
      var r = await sb.from('entries').insert(rows.slice(i, i + 200)); if (r.error) throw r.error; n += Math.min(200, rows.length - i);
    }
    var cl = Object.keys(L.CL || {}).map(function (name) { return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), data: L.CL[name] }; });
    if (cl.length) { var rc = await sb.from('clients').upsert(cl); if (rc.error) throw rc.error; }
    var lc = L.cfg || {}, cur = cache.cfg || {};
    var merged = Object.assign({}, cur, lc);
    ['rates', 'permits', 'inv', 'sx'].forEach(function (k) { merged[k] = Object.assign({}, cur[k] || {}, mapCfgKeys(lc[k])); });
    var rs = await sb.from('settings').upsert({ id: 'cfg', data: merged }); if (rs.error) throw rs.error;
    await loadAll(); emitAll();
    return { entries: n, clients: cl.length };
  }

  window.OMB = { configured: configured, boot: boot, db: db, assets: assets, downloads: downloads, signOut: signOut,
    listProfiles: listProfiles, setRole: setRole, updateName: updateName, importLocal: importLocal, ROLES: ROLES };
})();
