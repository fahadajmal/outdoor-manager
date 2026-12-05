/**
 * Shared data store on Supabase.
 *
 * Gives the app the small Firestore-style API it was written against
 * (collection('entries').add / doc(id).set / doc(id).delete / onSnapshot and
 * doc('settings/cfg')), backed by one typed table per record type.
 * Rows are converted to and from app records with record-schema.js.
 * Realtime keeps every open browser in sync.
 */
import {
  ENTRY_TYPES,
  ENTRY_TABLES,
  TABLE_TO_TYPE,
  CLIENT_SCHEMA,
  SETTINGS_SCHEMA,
  toRow,
  fromRow,
  entryToRow,
  rowToEntry,
  clientIdFor,
} from "./record-schema.js";

const PAGE = 1000;
const describeError = (e) => (e && (e.message || e.error_description || e.msg)) || String(e);
const deepCopy = (v) => (v ? JSON.parse(JSON.stringify(v)) : undefined);

export function createCloudStore(sb, { report, status }) {
  // entries: id -> app record ({ t, ...fields }); order = created_at, id
  let cache = { entries: new Map(), clients: new Map(), cfg: null };
  const listeners = { entries: [], clients: [], cfg: [] };
  let emitPending = false,
    channel = null;

  // ---------------------------------------------------------------- snapshots
  function snapshot(kind) {
    if (kind === "cfg") {
      const v = cache.cfg;
      return { data: () => deepCopy(v) };
    }
    const docs = [];
    cache[kind].forEach((data, id) => docs.push({ id, data: () => data }));
    return { docs };
  }
  function emit(kind) {
    listeners[kind].forEach((cb) => {
      try {
        cb(snapshot(kind));
      } catch (e) {
        console.error(e);
      }
    });
  }
  function emitAll() {
    emit("entries");
    emit("clients");
    emit("cfg");
  }
  function emitSoon() {
    if (emitPending) return;
    emitPending = true;
    setTimeout(() => {
      emitPending = false;
      emitAll();
    }, 40);
  }
  function subscribe(kind, cb) {
    listeners[kind].push(cb);
    setTimeout(() => cb(snapshot(kind)), 0);
    return () => {
      listeners[kind] = listeners[kind].filter((x) => x !== cb);
    };
  }

  // ---------------------------------------------------------------- loading
  async function fetchAll(table) {
    let out = [];
    for (let from = 0; ; from += PAGE) {
      const r = await sb
        .from(table)
        .select("*")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data);
      if (r.data.length < PAGE) break;
    }
    return out;
  }
  async function loadAll() {
    const [entryLists, clients, settings] = await Promise.all([
      Promise.all(
        ENTRY_TABLES.map((t) => fetchAll(t).then((rows) => rows.map((row) => ({ row, t: TABLE_TO_TYPE[t] })))),
      ),
      fetchAll("clients"),
      sb.from("settings").select("*").eq("id", "cfg").maybeSingle(),
    ]);
    if (settings.error) throw settings.error;
    // one list in creation order, like the old single "entries" table
    const all = entryLists
      .flat()
      .sort((a, b) =>
        a.row.created_at < b.row.created_at
          ? -1
          : a.row.created_at > b.row.created_at
            ? 1
            : a.row.id < b.row.id
              ? -1
              : a.row.id > b.row.id
                ? 1
                : 0,
      );
    cache = {
      entries: new Map(all.map(({ row, t }) => [row.id, rowToEntry(t, row)])),
      clients: new Map(clients.map((row) => [row.id, fromRow(CLIENT_SCHEMA, row)])),
      cfg: settings.data ? fromRow(SETTINGS_SCHEMA, settings.data) : null,
    };
  }

  // ---------------------------------------------------------------- realtime
  function applyChange(table, p) {
    if (table === "settings") {
      if (p.eventType !== "DELETE" && p.new && p.new.id === "cfg") cache.cfg = fromRow(SETTINGS_SCHEMA, p.new);
    } else if (table === "clients") {
      if (p.eventType === "DELETE") cache.clients.delete(p.old.id);
      else cache.clients.set(p.new.id, fromRow(CLIENT_SCHEMA, p.new));
    } else {
      if (p.eventType === "DELETE") cache.entries.delete(p.old.id);
      else cache.entries.set(p.new.id, rowToEntry(TABLE_TO_TYPE[table], p.new));
    }
    emitSoon();
  }
  function catchUp() {
    loadAll()
      .then(emitAll)
      .catch(() => {});
  }
  function startRealtime() {
    let first = true,
      dropped = false;
    channel = sb.channel("omb-data");
    [...ENTRY_TABLES, "clients", "settings"].forEach((table) => {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, (p) => applyChange(table, p));
    });
    channel.subscribe((state) => {
      if (state === "SUBSCRIBED") {
        if (dropped) {
          dropped = false;
          status("");
        }
        if (first) {
          first = false;
          return;
        } // initial data was loaded before subscribing
        catchUp(); // reconnected: pick up anything missed
      } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
        if (!dropped && !first)
          status(
            "Live updates paused (connection lost). Reconnecting; changes from others will appear when it is back.",
          );
        dropped = true;
      }
    });
    window.addEventListener("online", catchUp);
  }

  // ---------------------------------------------------------------- writes
  function fail(e) {
    report("Could not save: " + describeError(e));
    setTimeout(emitAll, 0);
    throw e;
  }
  const tableForType = (t) => (ENTRY_TYPES[t] || {}).table;

  const db = {
    collection(name) {
      const kind = name === "clients" ? "clients" : "entries";
      return {
        onSnapshot: (cb) => subscribe(kind, cb),
        async add(o) {
          const table = tableForType(o && o.t);
          if (!table) fail(new Error('unknown record type "' + (o && o.t) + '"'));
          const r = await sb.from(table).insert(entryToRow(o)).select("*").single();
          if (r.error) fail(r.error);
          cache.entries.set(r.data.id, rowToEntry(o.t, r.data));
          emit("entries");
          return { id: r.data.id };
        },
        doc(id) {
          return {
            async set(o) {
              if (kind === "clients") {
                const r = await sb
                  .from("clients")
                  .upsert({ id, ...toRow(CLIENT_SCHEMA, o) })
                  .select("*")
                  .single();
                if (r.error) fail(r.error);
                cache.clients.set(id, fromRow(CLIENT_SCHEMA, r.data));
              } else {
                const t = (o && o.t) || (cache.entries.get(id) || {}).t,
                  table = tableForType(t);
                if (!table) fail(new Error("the record no longer exists"));
                const r = await sb
                  .from(table)
                  .update(entryToRow({ ...o, t }))
                  .eq("id", id)
                  .select("*");
                if (r.error) fail(r.error);
                if (!r.data.length) fail(new Error("not permitted for your role, or the record no longer exists"));
                cache.entries.set(id, rowToEntry(t, r.data[0]));
              }
              emit(kind);
            },
            async delete() {
              const table = kind === "clients" ? "clients" : tableForType((cache.entries.get(id) || {}).t);
              if (!table) fail(new Error("the record no longer exists"));
              const r = await sb.from(table).delete().eq("id", id).select("id");
              if (r.error) fail(r.error);
              if (!r.data.length) fail(new Error("not permitted for your role, or the record no longer exists"));
              cache[kind].delete(id);
              emit(kind);
            },
          };
        },
      };
    },
    doc() {
      // only 'settings/cfg' is used
      return {
        onSnapshot: (cb) => subscribe("cfg", cb),
        async set(o) {
          const r = await sb
            .from("settings")
            .upsert({ id: "cfg", ...toRow(SETTINGS_SCHEMA, o) })
            .select("*")
            .single();
          if (r.error) fail(r.error);
          cache.cfg = fromRow(SETTINGS_SCHEMA, r.data);
          emit("cfg");
        },
      };
    },
  };

  // ---------------------------------------------------------------- one-time import of 'om-local'
  /** Imports the old browser-only data ({ E, CL, cfg }). Owner only. */
  async function importLocal(local) {
    const newId = () =>
      crypto.randomUUID ? crypto.randomUUID() : "i" + Date.now() + Math.random().toString(36).slice(2);
    const idMap = {};
    (local.E || []).forEach((e) => {
      if (e && e.t === "s") idMap[e.id] = newId();
    });
    const mapKeys = (o) => {
      const r = {};
      Object.keys(o || {}).forEach((k) => {
        r[idMap[k] || k] = o[k];
      });
      return r;
    };

    const byTable = {};
    let skipped = 0;
    (local.E || []).forEach((e) => {
      if (!e || !e.t) return;
      const table = tableForType(e.t);
      if (!table) {
        skipped++;
        return;
      }
      const d = { ...e };
      delete d.id;
      if (d.s && idMap[d.s]) d.s = idMap[d.s];
      if (Array.isArray(d.ss)) d.ss = d.ss.map((x) => idMap[x] || x);
      if (d.t === "i" && typeof d.k === "string") {
        const m = /^(.*)-(\d+)$/.exec(d.k);
        if (m && idMap[m[1]]) d.k = idMap[m[1]] + "-" + m[2];
      }
      (byTable[table] = byTable[table] || []).push({ id: idMap[e.id] || newId(), ...entryToRow(d) });
    });
    let entries = 0;
    for (const [table, rows] of Object.entries(byTable)) {
      for (let i = 0; i < rows.length; i += 200) {
        const r = await sb.from(table).insert(rows.slice(i, i + 200));
        if (r.error) throw r.error;
        entries += Math.min(200, rows.length - i);
      }
    }
    const clients = Object.keys(local.CL || {}).map((name) => ({
      id: clientIdFor(name),
      ...toRow(CLIENT_SCHEMA, { ...local.CL[name], name }),
    }));
    if (clients.length) {
      const r = await sb.from("clients").upsert(clients);
      if (r.error) throw r.error;
    }

    const lc = local.cfg || {},
      cur = cache.cfg || {};
    const merged = { ...cur, ...lc };
    ["rates", "permits", "inv", "sx"].forEach((k) => {
      merged[k] = { ...(cur[k] || {}), ...mapKeys(lc[k]) };
    });
    const rs = await sb.from("settings").upsert({ id: "cfg", ...toRow(SETTINGS_SCHEMA, merged) });
    if (rs.error) throw rs.error;
    await loadAll();
    emitAll();
    return { entries, clients: clients.length, skipped };
  }

  return { db, loadAll, startRealtime, importLocal };
}
