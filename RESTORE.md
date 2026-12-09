# Backups and restoring

There are three layers. Use the newest one that has what you need.

| Layer | Where | How often | Survives losing the project? |
|---|---|---|---|
| Owner download (`outdoor-manager-backup-YYYY-MM-DD.json`) | Your computer / Drive | When you click it (at least monthly; weekly is safer) | **Yes** |
| In-database snapshots (`backups.snapshots`) | Same Supabase database, not reachable from the app or API | At most every 30 days via the keep-alive; only the newest scheduled copy is kept | No |
| Legacy JSON tables (`legacy.*`) | Same database | Frozen at the moment of the columns migration | No |

The free plan has no Supabase-managed backups you can restore yourself, so the
Owner download is the only off-site copy. All commands below are run in
**Supabase -> SQL Editor** (which runs as the database owner; none of these
functions can be called from the app or with the public key).

## Taking a backup

* App: **Reports -> Export all data (backup)** (Owner or Accounts).
* Snapshot now: `select backups.take_snapshot('before big import');`
* See snapshots:
  ```sql
  select id, taken_at, reason, counts from backups.snapshots order by id desc;
  ```

## Restoring from a snapshot

```sql
-- everything (every record table, clients, settings; profile names/roles)
select backups.restore_snapshot(42);
-- only some tables
select backups.restore_snapshot(42, array['bookings','holds']);
```

A safety snapshot (`reason` starts with `before restore`) is taken first, so a
restore can itself be undone by restoring that snapshot. The safety copy is kept
until the next monthly scheduled copy succeeds; it is not deleted at once.
Sign-in accounts are never deleted; profiles only get their name and role put
back. Open apps pick up the change after a reload.

## Restoring from the Owner download file

```sql
select backups.restore_app_backup($json$ PASTE THE WHOLE FILE CONTENT HERE $json$::jsonb);
```

This **replaces** all records, clients and settings with the file's contents
(safety snapshot first). It returns the number of rows restored per table. The
file works whether it was downloaded before or after the columns migration. Profiles
and photos are not in the file; photos stay in Storage and their links keep working.

For a brand-new project: run `supabase/schema.sql` and the backups migration,
create the Owner account by signing up, then run the command above.

## Undoing the columns migration

```sql
-- paste and run supabase/rollback/20261205000000_columns_down.sql
```

It writes the current contents of the new tables (including anything added,
changed or deleted since the migration) back into the old JSON tables, moves them
back to `public`, re-enables realtime on them, and drops the new tables. Then
redeploy the **previous** site version (the one with `om-backend.js`). Snapshots
pause until you apply the migrations again. Take an Owner download first.

Note: the rollback keeps the new rule that Accounts may edit the payment schedule
and the old rule that the Owner may edit or delete log rows.

## The project is paused

Free projects pause after about 7 days without activity (for example if the
keep-alive workflow was disabled). Data is kept. Open the Supabase dashboard,
choose the project and click **Restore project**; it takes a few minutes. Then
re-enable the workflow: GitHub -> Actions -> "Supabase keep-alive" -> Enable,
and click **Run workflow** once to check it goes green.

## Checking the keep-alive

GitHub -> Actions -> "Supabase keep-alive". Each run prints the reply, e.g.
`{"ok": true, "snapshot_taken": false, "last_snapshot": "..."}`. A red run means
the project did not answer (paused or misconfigured); GitHub emails the repository
owner about failed runs.

## Undo the features migration (map, proof review, site status)

Run `supabase/rollback/20261208000000_features_down.sql` in the SQL Editor. It copies
`site_status` and the proof review values (status, verifier, review note, uploader, upload
time) back into each row's `extra`, then drops those columns, the trigger and the index.
Latitude / longitude stay. Running the migration again later moves the values back.

## Undo the round-2 migration (change history, checks, invoice numbers, agency / brand / dates / FOC)

Undo migrations newest first: if the round-3 migration is installed, run its rollback (below)
before this one, because the round-3 tables use the round-2 change-history trigger.

Take a backup first (Reports -> Backup). Then run
`supabase/rollback/20261209000000_round2_down.sql` in the SQL Editor. It copies agency, brand,
start / end dates and FOC days of bookings and quotes, and the financial-year month, back into
each row's `extra` (where the app keeps them without the migration), then drops the change
history (`audit_log`), the issued invoice numbers (`invoice_numbers`), the input-check and
overlap triggers and the new columns. **The change history and the issued numbers are lost**;
export them first if you need them:
`select * from audit_log order by at;` and `select * from invoice_numbers order by invoice_no;`.
Running the migration again later moves the values back into the columns (numbers restart
after the highest one only if you reinsert the exported rows).

Restoring a backup file after the round-2 migration works as before. The restore deletes and
re-inserts every record, so the change history records those deletions (with the old rows).

## Undo the round-3 migration (permits, vendor contracts, rent payments, work orders)

Take a backup first (Reports -> Backup: the JSON file includes the round-3 records). Then run
`supabase/rollback/20261210000000_round3_down.sql` in the SQL Editor. It puts the original
`backups.restore_snapshot` / `backups.restore_app_backup` back, removes the snapshot hook and the
`docs` upload policies, and **drops the four tables with their data**. Files already uploaded to
the `docs` bucket stay. The app keeps working and hides the two tabs.

After the round-3 migration, snapshots include the four tables, and both restore functions
restore them (restoring a single table works too:
`select backups.restore_snapshot(<id>, array['work_orders']);`). A backup file restored with
`backups.restore_app_backup` brings back permits, contracts, rent payments and work orders
(including assignee, done time and photos). Re-applying the migration after a rollback and
restoring a snapshot taken before the rollback brings the round-3 data back.
