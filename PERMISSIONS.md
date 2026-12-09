# Permissions

Roles are enforced **in the database** with Row Level Security (see
`supabase/schema.sql`, functions `private.can_write_entry`, `private.can_modify_entry`,
`private.can_write_config`). Hiding a tab in the app is only convenience; the
matrix below is what the database actually allows, and it is covered by an
automated test that tries every action as every role.

R = read, W = create / edit / delete, A = create only (append), - = nothing.

| Table (app code) | Tab(s) where it is edited | Owner | Sales | Field | Accounts | Pending | Not signed in |
|---|---|---|---|---|---|---|---|
| `sites` (s) | Inventory | W | W | R | R | - | - |
| `bookings` (b) | Bookings, Planner | W | W | R | R | - | - |
| `holds` (h) | Planner | W | W | R | R | - | - |
| `quotes` (q) | Planner, Pipeline | W | W | R | R | - | - |
| `payments` (y) - payment schedule | Expenses | W | W | R | W | - | - |
| `expenses` (x) | Expenses | W | R | R | W | - | - |
| `receivables` (r) | Receivables | W | R | R | W | - | - |
| `invoice_payments` (i) | Invoices | W | R | R | W | - | - |
| `field_proofs` (p) | Field proof | W | R | W | R | - | - |
| `activity_log` (l) | (written automatically) | A | A | A | A | - | - |
| `clients` | Clients | W | W | R | W | - | - |
| `settings` (company, tax, rates, permits...) | Rate card, Financials, Cash... | W (+delete) | W | R | W | - | - |
| `profiles` | Users | R/W all; only one who changes roles | own row: R, edit name | own row: R, edit name | own row: R, edit name | own row: R, edit name | - |
| `permits` (k) - round 3 | Permits & leases | W | W | R | W | - | - |
| `vendor_contracts` (v) - round 3 | Permits & leases | W | R | - | W | - | - |
| `rent_payments` (z) - round 3 | Permits & leases (rent log) | W | R | - | W | - | - |
| `work_orders` (w) - round 3 | Work orders | W | W | own orders: R, edit status / notes / photos | R | - | - |
| Storage `docs` (upload) - round 3 | Permits & leases | any folder, manage all | own folder | - | own folder | - | - |
| Storage `photos` (upload) | Field proof, Inventory | any folder, manage all | own folder | own folder | own folder | - | - |
| Storage `photos` (view) | | public URL | public URL | public URL | public URL | public URL | public URL |

Extra rules the database enforces:

* The first account ever created becomes Owner; every later account starts as **Pending**.
* Only the Owner can change roles or anyone's email. Nobody can promote themselves.
  There must always be at least one Owner (the last Owner cannot be demoted).
* `created_by`, `created_at`, `id` are set by the database and cannot be changed or faked.
* Activity-log rows are stamped with the real user id, their profile name and server time,
  and **cannot be edited or deleted by anyone, including the Owner** (append-only).
* Photos: members can only upload into a folder named after their own user id, images only,
  10 MB max. Only the Owner can delete or replace photos.
* Not-signed-in visitors can only sign up / sign in and call `om_keepalive()`.
* Field proofs (features migration): Field and Owner add proofs, but **only the Owner can verify
  a proof or flag an issue** (`status`, `verified_by`, `verified_at`, `review_note`). A proof from
  anyone else is always saved as pending; `uploader_name` and `uploaded_at` are stamped by the
  database and cannot be faked; replacing a proof's photo puts it back to pending.
  `verified_by` is always the Owner who changed the status.
* Change history (round-2 migration, `audit_log`): written only by database triggers; **only the
  Owner can read it**; nobody can insert, edit or delete rows through the API.
* Invoice numbers (`invoice_numbers`): every member reads them; only the Owner and Accounts can
  issue them, and only through `om_assign_invoice_numbers()` (the table cannot be written directly).
* Input checks and booking-overlap blocking apply to every role (Owner included) on the API;
  the backup restore functions and the SQL editor skip them.
* Backup download (Reports -> Backup, JSON / CSV): Owner only in the app.
* Work orders (round 3): a Field user reads only rows where they are the assignee, cannot create
  or delete orders, and an update that changes the site, type, title, assignee or due date, or
  sets "Cancelled", is refused by a trigger. `assignee_name` and `done_at` are always set by the
  database. Sales and Owner create, reassign and delete; Accounts reads.
* `om_field_users()` returns Field users' id and name to Owner and Sales only (empty for others).
* Reminders: nothing is stored on the server; they are computed from what the role can read.
  Snooze / dismiss live in the browser per user. The days-ahead settings are part of `settings`
  (Owner, Sales, Accounts).
* Site status (`active` / `maintenance`) and coordinates follow the `sites` row: Owner and Sales.
* Site photo gallery: Owner and Sales add photos to a site (stored in the shared settings);
  only the Owner sees the remove button. Removing takes the photo off the site; the file stays
  in storage (deleting stored files stays Owner-only, as before).
* Booking basket: kept in each browser per user (`localStorage`), not in the database.
  Turning it into a quote or bookings uses the normal `quotes` / `bookings` rules (Owner, Sales).

## Tabs per role (app)

| Role | Tabs |
|---|---|
| Owner | all, plus Users and "View as" |
| Sales | Dashboard, Inventory, Map view, Rate card, Planner, Clients, Bookings, Pipeline, Insights, Work orders, Permits & leases |
| Field | Dashboard, Map view (read only), Field proof, Work orders (own) |
| Accounts | Dashboard, Expenses, Invoices, Receivables, Financials, Cash, Reports, Permits & leases |
| Pending | "Waiting for approval" screen only |

## Ambiguities and decisions to confirm

1. **Every member can read everything.** Field staff can read financials, invoices and
   client data through the API even though their tabs hide them. Splitting reads per
   role is possible but means some dashboards would show partial numbers. Decide if
   this matters for your team.
2. **Payments (payment schedule).** It lives on the Expenses tab, which Sales does not see,
   yet the original rules let Sales write it and did **not** let Accounts write it (so
   Accounts got an error). Changed: Accounts can now write it; Sales keeps write access.
   Confirm whether Sales should lose it.
3. **Sales can edit sites and settings** (rates, permits, company details) and **Accounts can
   edit clients and settings**. Settings is one shared record, so any of Owner/Sales/Accounts
   can change tax %, target margin etc. Only the Owner can delete it.
4. **Field cannot edit clients or settings**, only add proof photos.
5. **Activity log is now append-only for everyone.** Before, the Owner could edit or delete
   log rows. Logs are now trustworthy, but mistakes in them cannot be removed.
6. **"View as" is cosmetic.** When the Owner views as another role, the screen changes but the
   database still applies Owner rights.
7. **Backup download.** "Export all data (backup)" is on the Reports tab, so Accounts can
   download it as well as the Owner. It only contains data they can already read.
8. **Photos are public.** Anyone with a photo's link can open it (links contain a random
   UUID, so they cannot be guessed or listed). Do not upload anything you would not want
   seen if a link were forwarded.
