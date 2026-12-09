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
| `supabase/rollback/` | Undo scripts for the columns, features and round-2 migrations |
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
| `backend/files.js` | Photo shrinking + upload, document upload (`docs` bucket), CSV/JSON/PDF downloads |
| `core/round3.js` | Rent schedules (escalation, payments applied oldest first), permit status, reminders + per-user snooze |
| `ui/round3.js` | Reminders centre (bell + dashboard panel), Permits & leases tab, Work orders tab, site-page section |
| `ui/pdf.js` | Branded PDFs (quote, invoice, proof of display) with self-hosted jsPDF (`vendor/jspdf`), share / download |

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
2. **SQL Editor**: run `supabase/schema.sql`, then `supabase/migrations/20261205000001_backups.sql`, then `supabase/migrations/20261205000002_monthly_backups.sql`, then `supabase/migrations/20261208000000_features.sql`, then `supabase/migrations/20261209000000_round2.sql`, then `supabase/migrations/20261210000000_round3.sql`.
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

### Round-2 upgrade (change history, checks, overlaps, invoice numbers, agency / brand / dates / FOC)

`supabase/migrations/20261209000000_round2.sql` (one transaction, safe to run twice; run it after
the features migration) adds:

* **Change history** (`audit_log`): a database trigger on every data table records each update
  Entries older than **12 months** are deleted automatically, at most once a day, without pg_cron:
  whenever a new history row is written (someone changes or deletes a record) and whenever a monthly
  snapshot is taken (keep-alive). The last trim is remembered in `private.audit_maintenance`; a failed
  trim never blocks a save. To see or export the history before it ages out, use Reports -> Change history.
  as `{"column": {"old": .., "new": ..}}` and keeps the whole row of every deleted record, with
  who and when. Only the Owner can read it (Reports -> Change history); nobody can write, edit
  or delete it through the API. Changes from the SQL editor / scheduled jobs are not recorded.
* **Input checks** on sites, bookings, holds, quotes, payments, expenses, receivables and
  settings (required site / client / amount, months 1-120, no negative money, end date not
  before start date, FOC days not more than the days booked, discount 0-100%, share 1-100%,
  tax and margin ranges). An edit is refused only when it introduces a problem, so old rows
  with gaps stay editable. Backup restores and the SQL editor skip the checks.
* **Overlap blocking**: two bookings of the same site cannot share a day (exact dates when set,
  otherwise the whole booked months). Locked per site, so two people booking at once cannot
  both win. Existing overlaps are not touched; the query at the end of the file lists them.
* **Invoice numbers**: `invoice_numbers` + `om_assign_invoice_numbers(keys)` (Owner, Accounts)
  issue `INV-YYMM-00001` style numbers that never repeat and never reuse a receivable's number;
  a receivable cannot reuse another receivable's or an issued number (case / space-insensitive).
* `bookings` / `quotes`: `agency`, `brand`, `start_date`, `end_date`, `foc_days`;
  `settings.fiscal_year_start` (1-12).

The new site works **before** the migration: it checks what exists at sign-in, keeps agency /
brand / dates / FOC / financial-year values in `extra` (the migration moves them into the
columns), shows invoice numbers as provisional, and the activity log keeps old -> new values and
the fields of deleted records in its text instead of the change history.

Order: take a backup, run the migration, then merge and deploy. Undo:
`supabase/rollback/20261209000000_round2_down.sql` (copies the new values back into `extra`,
then drops the change history, invoice numbers, checks and columns).

How the app uses it: **Bookings** take agency, brand, optional start / end dates (they set the
months) and FOC days. FOC days are inside the booked period: occupancy counts them, billing does
not (billed per month = monthly amount x (1 - FOC days / days in the period)). Quotes (Planner,
basket) carry the same fields, and *Win* copies them into the bookings. **Reports -> Reporting
settings** has the first tracked month (moving it keeps every record on its calendar month) and
the month the financial year starts (Financials and Insights group by it; default July). Every
list has a search box; lists with delete buttons get tick boxes for bulk delete / CSV export;
every delete asks in a dialog. Sites have an ownership (Own / Vendor / Joint venture) with the
vendor name and the monthly cost as the vendor rent; vendor sites carry a badge and an
Inventory filter. Owner: **Reports -> Backup** downloads JSON (to restore) or CSV (for Excel).

### Round-3 upgrade (permits, vendor contracts, rent log, work orders, documents)

`supabase/migrations/20261210000000_round3.sql` (safe to run twice; run it after the round-2
migration) adds four tables with row-level security, input checks, change history and realtime:

* `permits` (k): per site authority permit / ad-tax records: kind, number, authority, start,
  expiry, fee, document. Every member reads; Owner, Sales and Accounts write.
* `vendor_contracts` (v): lease of a vendor / JV site: vendor, term, rent and frequency
  (monthly / quarterly / half-yearly / yearly), escalation % every N months, document.
  `rent_payments` (g): rent paid against a contract. Owner, Sales, Accounts read; Owner and
  Accounts write. Field sees neither.
* `work_orders` (w): flex change / repair / install / inspection with site, title, assignee
  (a Field user), due date, status (Open / In progress / Done / Cancelled), notes, before /
  after photo. Owner and Sales create, assign and delete; a Field user sees **only their own**
  orders and can change only the status (not to Cancelled), notes and photos. The assignee
  name and the done time are set by the database. `om_field_users()` lists Field users for the
  assignee picker (Owner, Sales).
* Storage bucket `docs` (PDF, JPEG, PNG, WebP, 10 MB, public URL with an unguessable name):
  Owner, Sales and Accounts upload into their own folder; only the Owner manages files.
* Backups: snapshots include the new tables; `backups.restore_snapshot` and
  `backups.restore_app_backup` restore them too (the originals are kept as `*_base`).

Without the migration the app hides the Permits & leases and Work orders tabs and their
reminders; everything else (including the PDFs) works. Undo:
`supabase/rollback/20261210000000_round3_down.sql` (drops the four tables: take a backup first).

What else round 3 adds in the app (no database change needed):

* **Branded PDFs** (self-hosted jsPDF in `vendor/jspdf`, loaded on first use; no CDN):
  *Pipeline* -> PDF / Share on every quote (company logo / name / STRN / address / phone,
  each site's photo, location, map pin with an OpenStreetMap link, size, dates, FOC days,
  price, totals with sales tax); *Invoices* -> PDF / Share (invoice number, bill-to, service
  period, site block, FOC, tax, total, due date); **proof of display** from *Bookings* ->
  Proof, the Field proof tracker, or a client's campaign report (all their bookings): summary,
  site details, day-by-day day / night log and every proof photo with date, shift, uploader
  and verification, dated in the file name. *Share* opens the phone's share sheet (WhatsApp,
  email...) with the PDF where the browser can share files; otherwise it downloads it.
  Logo, address and phone for the letterhead: *Invoices -> Invoice settings*.
  The standard PDF fonts cover Latin-1 only: Urdu text prints as "?".
* **Reminders** (bell with a count in the top bar, the full list under it, and a panel on the
  Dashboard), computed in the browser from the data, nothing is emailed: campaigns ending
  (renewal), sites going vacant, overdue invoices and receivables, vendor rent (one per
  contract) and site payments due, permits / ad tax expiring, work orders due or overdue. Each
  role sees its own kinds (Field: work orders; Accounts: invoices, rent, permits; Sales:
  renewals, vacancies, permits, work orders). Days-ahead per kind are shared settings (in the
  reminders centre). Snooze (3 days) and dismiss are per person, in that browser.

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
