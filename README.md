# Outdoor Manager

Billboard business app: plain HTML and native ES modules, **no build step**.
Hosted free on Netlify, with Supabase (free plan) for the shared database,
sign-in, roles, realtime updates and site photos.

* [PERMISSIONS.md](PERMISSIONS.md) - who can read and change what
* [RESTORE.md](RESTORE.md) - backups, restoring, rolling back, un-pausing

## Files

| Path | What it is |
|---|---|
| `index.html` | Page shell. Loads the vendored libraries, `config.js`, `styles.css`, then `js/app.js` |
| `config.js` | Your Supabase URL and **publishable** key (the only file you normally edit) |
| `styles.css` | All styles |
| `js/` | The app, as native ES modules (see the map below) |
| `vendor/` | Local copies of supabase-js 2.120.0 and SheetJS (xlsx) 0.18.5 - no CDN |
| `supabase/schema.sql` | Complete database for a **new** project (safe to re-run) |
| `supabase/migrations/` | Upgrades for the existing project, applied in file-name order |
| `supabase/rollback/` | Undo scripts for the columns and features migrations |
| `tools/generate-sql.mjs` | Regenerates every SQL file from `js/backend/record-schema.js` |
| `netlify.toml` | Publish folder, security headers (CSP, HSTS...), cache rules |
| `.github/workflows/supabase-keepalive.yml` | Twice-weekly ping that keeps the free project awake and drives snapshots |

### Module map (`js/`)

| Module | Responsibility |
|---|---|
| `app.js` | Entry point: boots the backend, subscribes to data, first render |
| `state.js` | The single mutable app state object |
| `config/constants.js` | Tabs, roles to tabs, categories, month labels, defaults |
| `utils/format.js`, `utils/dom.js` | Number/date formatting, HTML escaping, small DOM helpers |
| `core/calendar.js`, `core/roles.js`, `core/sites.js`, `core/calculations.js` | Month maths, role/tab rules, site lookups, all P&L / occupancy / cash numbers |
| `data/actions.js` | Add / edit / delete records (goes through `OMB.db`) |
| `data/importers.js` | Excel/CSV import and export, the Owner backup download, local-data import |
| `ui/render.js`, `ui/tabs.js`, `ui/sections.js`, `ui/widgets.js` | Rendering: shell + nav, one function per tab, shared sections, form widgets |
| `ui/events.js` | Click/change handlers (event delegation) |
| `core/availability.js` | Day / week / month availability, today's site status, site photos and bookings |
| `data/basket.js` | Booking basket (site ids in `localStorage`, one list per signed-in user) |
| `ui/inventory.js` | Inventory photo grid, table filters, weekly availability calendar, quick book/hold, basket, site page |
| `ui/proof-tracker.js` | Daily day / night proof tracker on the Field proof tab |
| `ui/map.js` | Map view (self-hosted Leaflet in `vendor/leaflet`, OpenStreetMap tiles) |
| `ui/feature-events.js` | Clicks and inputs for the five features above |
| `backend/index.js` | `OMB`: boot, auth, profiles/roles, photo + download helpers |
| `backend/auth-screens.js` | Sign-in / sign-up / reset / "waiting for approval" screens |
| `backend/cloud-store.js` | Typed tables <-> app records, realtime, catch-up after a drop, local import |
| `backend/record-schema.js` | **Single source of truth** mapping app fields to table columns |
| `backend/files.js` | Photo shrinking + upload, CSV/JSON downloads |

## Database design

One table per record type (`sites`, `bookings`, `holds`, `quotes`, `payments`,
`expenses`, `receivables`, `invoice_payments`, `field_proofs`, `activity_log`)
plus `clients`, `settings` and `profiles`. Every app field has a real, typed
column (dates are `date`, money is `numeric`, ...). Each table also has an
`extra jsonb` column: any value that does not fit its column (for example an
amount typed as `"1,234"`) or any future field is kept there instead of being
lost, and the app reads it back unchanged.

The database stamps `created_by`, `created_at` and `updated_at` itself, and
activity-log rows get the real signed-in user and server time (they cannot be
forged or edited, even by the Owner). Row Level Security enforces the roles in
[PERMISSIONS.md](PERMISSIONS.md).

To add or change a field: edit `js/backend/record-schema.js`, run
`node tools/generate-sql.mjs`, and add a new migration for the existing project.

## Setting up a brand-new project

1. Create a free project at <https://supabase.com>.
2. **SQL Editor**: run `supabase/schema.sql`, then `supabase/migrations/20261205000001_backups.sql`, then `supabase/migrations/20261205000002_monthly_backups.sql`, then `supabase/migrations/20261208000000_features.sql`.
   (You do **not** need `20261205000000_columns.sql` on a new project; it does nothing there.)
3. **Project Settings -> API**: put the Project URL and the *publishable* key in `config.js`.
   Both are public by design (see "Keys" below). Never put the secret / `service_role` key anywhere in this repo.
4. **Authentication -> URL Configuration**: set *Site URL* and *Redirect URLs* to your Netlify address.
5. **Authentication -> email**: see "Email" below before inviting anyone.
6. Deploy to Netlify (Git import or drag-and-drop; no build command, publish directory `.`).
7. Open the site and **create your own account first: the first account becomes the Owner.**
   Everyone after that is *Pending* until the Owner gives them a role on the **Users** tab.

## Upgrading the existing project (pfbuvvikttyfmolufcla)

The live project still has the first version (all records as JSON in one
`entries` table). Do this **before entering real data**, in this order, in one sitting:

1. Owner: **Reports -> Export all data (backup)** and keep the file (it is your undo of last resort).
2. SQL Editor: run `supabase/migrations/20261205000000_columns.sql`.
   It runs in one transaction, copies every record into the new tables, checks that
   nothing is missing (and aborts if anything is), and moves the old tables into a
   `legacy` schema the API cannot reach. Running it twice is harmless.
3. SQL Editor: run `supabase/migrations/20261205000001_backups.sql`.
4. Deploy this version of the site **straight away**. The old site cannot save once
   step 2 has run (its `entries` table is gone from the API).

Undo: `supabase/rollback/20261205000000_columns_down.sql` (see RESTORE.md).

### Features upgrade (map, proof review, site status)

`supabase/migrations/20261208000000_features.sql` adds, all nullable:

* `sites.site_status` (`active` / `maintenance`) and a range check on `latitude` / `longitude`
  (those two columns already exist; it adds them only if missing);
* `field_proofs.status` (`pending` / `verified` / `issue`, empty = pending), `verified_by`,
  `verified_at`, `review_note`, `uploader_name`, `uploaded_at`, plus an index on site + date;
* a trigger that stamps uploader name and upload time on the server, lets **only the Owner**
  verify or flag a proof, and puts a proof back to pending when its photo is replaced.

It is one transaction, safe to run twice, and does not change any existing value.
Order: run it in the SQL Editor, **then** merge and deploy the site. The current site keeps
working before and after (it does not use the new columns). The new site also works
**before** the migration: it checks which columns exist when it starts, hides maintenance
status and proof verification until they do, and keeps uploader / time in `extra`, which the
migration then moves into the new columns.

Undo: `supabase/rollback/20261208000000_features_down.sql` (copies the values back into
`extra`, then drops the new columns; keeps latitude / longitude).

Map tiles come from OpenStreetMap (`tile.openstreetmap.org`, allowed in the CSP `img-src`
only), with the required attribution. That service is free for light use under the
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/); if the team grows
into heavy use, switch `TILE_URL` in `js/ui/map.js` to a provider with a free plan and add its
host to `img-src`.

## Keys

`config.js` holds the publishable key. That is fine: it only identifies the
project and gives the rights of an anonymous visitor, which here is nothing
except signing up/in and calling the keep-alive. Every table refuses `anon`,
and signed-in users only get what their role allows. The secret key is never used.

## Email

Supabase's built-in mailer only delivers to members of your Supabase organisation
and only a few emails per hour. That is not enough for staff sign-up confirmations
or password resets. Either:

* set up free custom SMTP (for example Brevo: 300 emails/day) under
  **Authentication -> Emails -> SMTP settings**, or
* turn off **Confirm email** (Authentication -> Sign In / Providers -> Email). New
  accounts are still *Pending* and see nothing until the Owner approves them.

Once the team has signed up you can also turn off **Allow new users to sign up**.

## Keep-alive and backups

Free projects pause after about a week without activity. The GitHub workflow calls
`om_keepalive()` on Mondays and Thursdays; it reads the URL and key from `config.js`
(no secrets) and fails visibly if the project does not answer. The same call takes
an in-database snapshot when the last scheduled copy is over 30 days old. Only the newest scheduled copy is kept; a pre-restore safety copy is kept until the next monthly copy succeeds.
GitHub stops scheduled workflows after 60 days without repository activity: re-enable
it from the Actions tab if GitHub emails you. Details and restore steps: [RESTORE.md](RESTORE.md).

Snapshots live inside the same database. **Download the Owner backup file at least monthly**
(weekly is safer) and keep it off-site; that is the only copy that survives losing the project.

## Running locally

`python3 -m http.server 8080` in this folder, open <http://localhost:8080>, and add
that address to the Supabase Redirect URLs. Without a configured `config.js` the app
offers a browser-only offline mode.

## Free-plan limits

500 MB database, 1 GB file storage, 5 GB egress/month, 50,000 monthly active users.
The app's data is tiny (the live database is 12 MB, mostly Supabase's own tables);
photos are shrunk in the browser before upload (10 MB hard limit per file), so
storage is the first limit you are likely to reach: thousands of proof photos.
