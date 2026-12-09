/**
 * Outdoor Manager - how app records map onto typed database columns.
 *
 * The app keeps its records as small objects with short keys (for example a
 * booking is { t: 'b', s: siteId, cl: 'Client', m: 0, n: 3, a: 50000 }).
 * In the database each record type has its own table with readable, typed
 * columns. This file is the single source of truth for that mapping:
 *   - js/backend/cloud-store.js uses it to convert rows <-> app records
 *   - tools/generate-sql.mjs uses it to generate the SQL in supabase/
 *
 * Any key the app sends that is not listed here, or a value that does not fit
 * its column type (for example a date typed as free text), is kept as-is in
 * the row's `extra` jsonb column, so nothing is ever silently dropped.
 *
 * Pure module: no browser or Supabase dependencies.
 */

/** Column kinds and the Postgres type each one becomes. */
export const PG_TYPES = {
  text: "text",
  numeric: "numeric",
  integer: "integer",
  boolean: "boolean",
  date: "date",
  timestamptz: "timestamptz",
  uuid: "uuid",
  textArray: "text[]",
  object: "jsonb",
};

/** Entry record types ("t" in the app) -> table + [appKey, column, kind]. */
export const ENTRY_TYPES = {
  s: {
    table: "sites",
    label: "site",
    fields: [
      ["n", "name", "text"],
      ["code", "site_code", "text"],
      ["vendor", "vendor", "text"],
      ["vcode", "vendor_site_code", "text"],
      ["own", "ownership", "text"],
      ["city", "city", "text"],
      ["area", "area", "text"],
      ["cat", "media_category", "text"],
      ["faces", "faces", "integer"],
      ["sz", "size_label", "text"],
      ["sh", "company_share", "numeric"],
      ["mc", "monthly_cost", "numeric"],
      ["rate", "list_rate", "numeric"],
      ["min", "min_rate", "numeric"],
      ["cl", "main_client", "text"],
      ["adr", "address", "text"],
      ["lat", "latitude", "numeric"],
      ["lng", "longitude", "numeric"],
      ["imp", "daily_impressions", "numeric"],
      ["src", "traffic_source", "text"],
      ["perm", "permit_expiry", "date"],
      // added by supabase/migrations/20261208000000_features.sql (4th item = migration tag)
      ["st", "site_status", "text", "features"],
    ],
  },
  b: {
    table: "bookings",
    label: "booking",
    fields: [
      ["s", "site_id", "text"],
      ["cl", "client_name", "text"],
      ["m", "start_month_index", "integer"],
      ["n", "months", "integer"],
      ["a", "monthly_amount", "numeric"],
      // added by supabase/migrations/20261209000000_round2.sql (4th item = migration tag)
      ["ag", "agency", "text", "round2"],
      ["br", "brand", "text", "round2"],
      ["sd", "start_date", "date", "round2"],
      ["ed", "end_date", "date", "round2"],
      ["foc", "foc_days", "integer", "round2"],
    ],
  },
  h: {
    table: "holds",
    label: "hold",
    fields: [
      ["s", "site_id", "text"],
      ["cl", "client_name", "text"],
      ["m", "start_month_index", "integer"],
      ["n", "months", "integer"],
      ["exp", "expires_on", "date"],
    ],
  },
  q: {
    table: "quotes",
    label: "quote",
    fields: [
      ["cl", "client_name", "text"],
      ["ss", "site_ids", "textArray"],
      ["m", "start_month_index", "integer"],
      ["n", "months", "integer"],
      ["d", "discount_pct", "numeric"],
      ["price", "total_price", "numeric"],
      ["st", "status", "text"],
      ["dt", "quoted_on", "date"],
      ["why", "lost_reason", "text"],
      // added by supabase/migrations/20261209000000_round2.sql (4th item = migration tag)
      ["ag", "agency", "text", "round2"],
      ["br", "brand", "text", "round2"],
      ["sd", "start_date", "date", "round2"],
      ["ed", "end_date", "date", "round2"],
      ["foc", "foc_days", "integer", "round2"],
    ],
  },
  y: {
    table: "payments",
    label: "payment",
    fields: [
      ["s", "site_id", "text"],
      ["cat", "category", "text"],
      ["due", "due_on", "date"],
      ["a", "amount", "numeric"],
      ["paid", "is_paid", "boolean"],
    ],
  },
  x: {
    table: "expenses",
    label: "expense",
    fields: [
      ["s", "site_id", "text"],
      ["m", "month_index", "integer"],
      ["cat", "category", "text"],
      ["a", "amount", "numeric"],
    ],
  },
  r: {
    table: "receivables",
    label: "receivable",
    fields: [
      ["party", "party", "text"],
      ["brand", "brand", "text"],
      ["desc", "description", "text"],
      ["inv", "invoice_no", "text"],
      ["end", "display_end", "date"],
      ["amt", "amount", "numeric"],
      ["gst", "gst_basis", "text"],
      ["status", "status", "text"],
      ["rec", "received", "numeric"],
    ],
  },
  i: {
    table: "invoice_payments",
    label: "invoice payment",
    fields: [
      ["k", "invoice_key", "text"],
      ["d", "paid_on", "date"],
    ],
  },
  p: {
    table: "field_proofs",
    label: "field proof",
    fields: [
      ["s", "site_id", "text"],
      ["d", "proof_date", "date"],
      ["sh", "shift", "text"],
      ["note", "note", "text"],
      ["img", "photo_url", "text"],
      // added by supabase/migrations/20261208000000_features.sql (4th item = migration tag)
      ["ps", "status", "text", "features"],
      ["vby", "verified_by", "uuid", "features"],
      ["vat", "verified_at", "timestamptz", "features"],
      ["rn", "review_note", "text", "features"],
      ["by", "uploader_name", "text", "features"],
      ["up", "uploaded_at", "timestamptz", "features"],
    ],
  },
  l: {
    table: "activity_log",
    label: "activity log entry",
    fields: [
      ["who", "actor_name", "text"],
      ["uid", "actor_id", "uuid"],
      ["what", "action", "text"],
      ["at", "logged_at", "timestamptz"],
    ],
  },
  // ---- tables added by supabase/migrations/20261210000000_round3.sql (type-level tag)
  k: {
    table: "permits",
    label: "permit",
    tag: "round3",
    fields: [
      ["s", "site_id", "text"],
      ["kind", "kind", "text"],
      ["no", "permit_no", "text"],
      ["auth", "authority", "text"],
      ["sd", "start_date", "date"],
      ["ed", "expiry_date", "date"],
      ["fee", "fee", "numeric"],
      ["doc", "document_url", "text"],
      ["note", "note", "text"],
    ],
  },
  v: {
    table: "vendor_contracts",
    label: "vendor contract",
    tag: "round3",
    fields: [
      ["s", "site_id", "text"],
      ["ven", "vendor", "text"],
      ["sd", "start_date", "date"],
      ["ed", "end_date", "date"],
      ["rent", "rent_amount", "numeric"],
      ["fq", "rent_frequency", "text"],
      ["esc", "escalation_pct", "numeric"],
      ["escm", "escalation_every_months", "integer"],
      ["doc", "document_url", "text"],
      ["note", "note", "text"],
    ],
  },
  z: {
    table: "rent_payments",
    label: "rent payment",
    tag: "round3",
    fields: [
      ["c", "contract_id", "text"],
      ["s", "site_id", "text"],
      ["due", "due_on", "date"],
      ["d", "paid_on", "date"],
      ["a", "amount", "numeric"],
      ["ref", "reference", "text"],
      ["note", "note", "text"],
    ],
  },
  w: {
    table: "work_orders",
    label: "work order",
    tag: "round3",
    fields: [
      ["s", "site_id", "text"],
      ["kind", "kind", "text"],
      ["ti", "title", "text"],
      ["to", "assignee_id", "uuid"],
      ["ton", "assignee_name", "text"],
      ["due", "due_date", "date"],
      ["st", "status", "text"],
      ["note", "notes", "text"],
      ["bf", "before_url", "text"],
      ["af", "after_url", "text"],
      ["done", "done_at", "timestamptz"],
    ],
  },
};

/** Clients: one row per client, id = slug of the name. */
export const CLIENT_SCHEMA = {
  table: "clients",
  fields: [
    ["name", "name", "text"],
    ["contact", "contact", "text"],
    ["phone", "phone", "text"],
    ["email", "email", "text"],
    ["ntn", "ntn", "text"],
    ["strn", "strn", "text"],
    ["address", "address", "text"],
    ["city", "city", "text"],
    ["terms", "payment_terms", "text"],
    ["credit", "credit_limit", "text"],
    ["po", "po_required", "text"],
    ["type", "client_type", "text"],
    ["status", "status", "text"],
  ],
};

/** App settings: a single row with id 'cfg'. Per-site maps stay jsonb. */
export const SETTINGS_SCHEMA = {
  table: "settings",
  fields: [
    ["co", "company_name", "text"],
    ["strn", "strn", "text"],
    ["tax", "tax_pct", "numeric"],
    ["tm", "target_margin_pct", "numeric"],
    ["lag", "payment_lag_months", "numeric"],
    ["arT", "overdue_after_days", "numeric"],
    ["start", "start_month", "text"],
    ["rates", "site_rates", "object"],
    ["permits", "permits", "object"],
    ["inv", "site_info", "object"],
    ["sx", "site_overrides", "object"],
    // added by supabase/migrations/20261209000000_round2.sql
    ["fy", "fiscal_year_start", "integer", "round2"],
  ],
};

/**
 * Columns added by a later migration carry a tag as 4th item. When the
 * database has not had that migration yet, the app drops those fields from the
 * mapping (they then travel in "extra", or the UI hides them).
 */
const ALL_SCHEMAS = () => [...Object.values(ENTRY_TYPES), CLIENT_SCHEMA, SETTINGS_SCHEMA];
export const taggedColumns = (tag) =>
  Object.fromEntries(
    ALL_SCHEMAS()
      .map((d) => [d.table, d.fields.filter((f) => f[3] === tag).map((f) => f[1])])
      .filter(([, c]) => c.length),
  );
export function dropTaggedFields(tag, table) {
  for (const d of ALL_SCHEMAS()) if (!table || d.table === table) d.fields = d.fields.filter((f) => f[3] !== tag);
}

// "let" exports are live bindings: dropEntryTypes() updates them for every importer.
export let TABLE_TO_TYPE = Object.fromEntries(Object.entries(ENTRY_TYPES).map(([t, d]) => [d.table, t]));
export let ENTRY_TABLES = Object.values(ENTRY_TYPES).map((d) => d.table);
/** Whole tables added by a later migration (type-level tag): their types and tables. */
export const taggedTypes = (tag) => Object.entries(ENTRY_TYPES).filter(([, d]) => d.tag === tag);
/** The database has no such tables yet: stop loading / listening to them. */
export function dropEntryTypes(tag) {
  for (const [t, d] of Object.entries(ENTRY_TYPES)) if (d.tag === tag) delete ENTRY_TYPES[t];
  TABLE_TO_TYPE = Object.fromEntries(Object.entries(ENTRY_TYPES).map(([t, d]) => [d.table, t]));
  ENTRY_TABLES = Object.values(ENTRY_TYPES).map((d) => d.table);
}

// ------------------------------------------------------------------ value checks
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function isValidDate(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === v;
}

/** True when `v` can be stored in a column of `kind` and read back unchanged. */
export function fitsColumn(kind, v) {
  switch (kind) {
    case "text":
      return typeof v === "string";
    case "numeric":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
      return Number.isInteger(v) && Math.abs(v) <= 2147483647;
    case "boolean":
      return typeof v === "boolean";
    case "date":
      return isValidDate(v);
    case "timestamptz": {
      if (typeof v !== "string") return false;
      const d = new Date(v);
      return !isNaN(d) && d.toISOString() === v;
    }
    case "uuid":
      return typeof v === "string" && UUID_RE.test(v);
    case "textArray":
      return Array.isArray(v) && v.every((x) => typeof x === "string");
    case "object":
      return isPlainObject(v);
    default:
      return false;
  }
}

/** Normalises a value read from PostgREST or a realtime payload back to app form. */
function readColumn(kind, v) {
  if (v === null || v === undefined) return undefined;
  switch (kind) {
    case "numeric":
    case "integer":
      return typeof v === "string" ? Number(v) : v;
    case "boolean":
      return typeof v === "string" ? v === "t" || v === "true" : v;
    case "date":
      return String(v).slice(0, 10);
    case "timestamptz": {
      // PostgREST: 2026-12-05T10:00:00.123+00:00, realtime may use a space.
      let s = String(v).replace(" ", "T");
      if (/[+-]\d{2}$/.test(s)) s += ":00";
      const d = new Date(s);
      return isNaN(d) ? String(v) : d.toISOString();
    }
    case "textArray":
      if (typeof v === "string") {
        // realtime can send arrays in Postgres text form: {a,b}
        try {
          return JSON.parse(v);
        } catch (e) {
          return v
            .replace(/^\{|\}$/g, "")
            .split(",")
            .filter(Boolean)
            .map((x) => x.replace(/^"|"$/g, ""));
        }
      }
      return v;
    case "object":
      if (typeof v === "string") {
        try {
          return JSON.parse(v);
        } catch (e) {
          return v;
        }
      }
      return v;
    default:
      return v;
  }
}

/**
 * App object -> database row (without id / bookkeeping columns).
 * Every mapped column is always present (null when absent) so an update
 * replaces the whole record, exactly like the old JSON "set" did.
 */
export function toRow(schema, obj, skipKeys = ["t", "id"]) {
  const row = {},
    extra = {},
    mapped = new Set();
  for (const [key, col, kind] of schema.fields) {
    mapped.add(key);
    const v = obj ? obj[key] : undefined;
    if (v === undefined || v === null) row[col] = null;
    else if (fitsColumn(kind, v)) row[col] = v;
    else {
      row[col] = null;
      extra[key] = v;
    }
  }
  for (const k of Object.keys(obj || {})) {
    if (!mapped.has(k) && !skipKeys.includes(k) && obj[k] !== undefined) extra[k] = obj[k];
  }
  row.extra = extra;
  return row;
}

/** Database row -> app object (keys absent when the column is null). */
export function fromRow(schema, row) {
  const out = {};
  let extra = row && row.extra;
  if (typeof extra === "string") {
    try {
      extra = JSON.parse(extra);
    } catch (e) {
      extra = {};
    }
  }
  Object.assign(out, isPlainObject(extra) ? extra : {});
  for (const [key, col, kind] of schema.fields) {
    const v = readColumn(kind, row ? row[col] : undefined);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

export const entryToRow = (o) => toRow(ENTRY_TYPES[o.t], o);
export const rowToEntry = (t, row) => ({ ...fromRow(ENTRY_TYPES[t], row), t });

/**
 * Client row id: a slug of the name ("Brand A" -> "brand-a"). Names with no
 * Latin letters or digits (for example Urdu-only names) would all slug to "-",
 * so those use "c-" + the hex of the name's UTF-8 bytes instead (the SQL
 * restore in supabase/ computes exactly the same id).
 */
export function clientIdFor(name) {
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  if (/[a-z0-9]/.test(slug)) return slug;
  return "c-" + Array.from(new TextEncoder().encode(String(name)), (b) => b.toString(16).padStart(2, "0")).join("");
}
