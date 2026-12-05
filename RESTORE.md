# Outdoor Manager - Data Restore Procedures

This document explains how to restore your data from various backup sources.

---

## Restore from Client-Side JSON Backup

If you have a JSON backup file from the **Reports** tab (e.g., `outdoor-manager-backup-2026-12-05.json`):

### Option 1: Via SQL Editor (Recommended)

1. Open your JSON backup file in a text editor
2. Go to Supabase Dashboard → SQL Editor → New Query
3. Use this restore script:

```sql
-- WARNING: This will DELETE all existing data and replace it with the backup!
-- Make a backup of current data first if unsure.

do $$
declare
  v_backup jsonb;
begin
  -- Paste your backup JSON here (replace 'YOUR_BACKUP_JSON_HERE' with the entire content of your backup file)
  v_backup := 'YOUR_BACKUP_JSON_HERE'::jsonb;
  
  -- Clear existing data
  delete from public.entries;
  delete from public.clients;
  delete from public.settings;
  
  -- Restore entries
  insert into public.entries (id, data, created_at, updated_at)
  select 
    value->>'id',
    value - 'id' - 'created_at' - 'updated_at',
    coalesce((value->>'created_at')::timestamptz, now()),
    coalesce((value->>'updated_at')::timestamptz, now())
  from jsonb_array_elements(v_backup->'entries');
  
  -- Restore clients
  insert into public.clients (id, data, updated_at)
  select 
    key,
    value,
    now()
  from jsonb_each(v_backup->'clients');
  
  -- Restore settings
  insert into public.settings (id, data, updated_at)
  values ('cfg', v_backup->'settings', now());
  
  raise notice 'Restore complete!';
end $$;
```

4. Replace `'YOUR_BACKUP_JSON_HERE'` with the **entire content** of your backup file (including the outer braces)
5. Click **Run**
6. Refresh the app - your data should be restored

### Option 2: Via Import Feature (Future)

The app will have a built-in restore feature in a future update. For now, use Option 1.

---

## Restore from Server-Side Backup

If you have a weekly backup in the `backups` schema:

### 1. List available backups

```sql
select * from backups.list_backups();
```

This shows:
- `backup_id`: ID to use for restore
- `backup_date`: When the backup was taken
- `record_count`: How many records
- `size_mb`: Backup size
- `created_by_email`: Who created it
- `notes`: Description

### 2. Restore from a backup

```sql
-- Replace 123 with the backup_id from step 1
select backups.restore_backup(123);
```

**Warning**: This will DELETE all current data and replace it with the backup!

### 3. Restore only specific tables

```sql
-- Restore only entries
select backups.restore_backup(123, 'entries');

-- Restore only clients
select backups.restore_backup(123, 'clients');

-- Restore only settings
select backups.restore_backup(123, 'settings');
```

---

## Restore from Supabase Project Backup

If your project was deleted or you need to roll back:

### Free Tier
No automatic backups - use your JSON backups or server-side backups from above.

### Pro/Paid Tier with Point-in-Time Recovery

1. Go to Supabase Dashboard → Database → Backups
2. Select the restore point (time or backup)
3. Click **Restore**
4. Choose to restore to a new project or in-place

---

## Emergency Recovery: Supabase Project Paused or Deleted

### If Paused (Free Tier)
1. Go to Supabase Dashboard
2. Find your project (shows as "Paused")
3. Click **Restore**
4. Wait 2-3 minutes for database to wake up
5. Refresh the app

### If Deleted
1. If you have a JSON backup: Create a new Supabase project and run the restore script above
2. If you have server-side backups: They're gone (backups are in the same database)
3. If you have neither: Data cannot be recovered

**Prevention**: Always keep at least one recent JSON backup file downloaded locally or in cloud storage.

---

## Restore from Excel/CSV Import

If you only have CSV exports from the Reports tab, you can rebuild:

### Sites
1. Create a CSV with headers: `Name, Size, Share %, Monthly cost, Monthly rate, Client, Address`
2. Go to **Inventory** tab → **Import sites from Excel or CSV**
3. Upload the file

### Clients
1. Create a CSV with headers: `Legal name, Primary contact name, Mobile / WhatsApp, Email, NTN, Sales tax registration (STRN / SNTN), Registered address, City, Payment terms (days after month-end), Credit limit (PKR), PO required before posting, Client type, Status`
2. Go to **Clients** tab
3. Add each client manually (no bulk import for clients yet)

### Receivables
1. Create aging report CSV (or Excel) with standard format
2. Go to **Receivables** tab → **Import aging sheet**
3. Upload the file

**Note**: CSV exports don't include bookings, holds, quotes, expenses, or proof photos. For complete backup, use JSON exports.

---

## Best Practices

1. **Weekly JSON Backup**: Owner should download a JSON backup every week from Reports tab
2. **Store Offsite**: Keep backups in Google Drive, Dropbox, or similar (not on the same server)
3. **Test Restores**: Periodically create a test Supabase project and practice restoring from your backups
4. **Multiple Copies**: Keep at least 3 recent backups (3 weeks worth)
5. **Before Major Changes**: Always download a backup before:
   - Running database migrations
   - Bulk deleting records
   - Changing Supabase settings
   - Upgrading Supabase plan

---

## Troubleshooting

### "Cannot read property of null" errors after restore
- Clear browser cache and reload
- Sign out and sign back in
- Check that all three tables (entries, clients, settings) were restored

### "RLS policy violation" errors after restore
- Make sure you're signed in as Owner
- Check that your user still exists in `auth.users`
- Run: `select * from public.profiles where email = 'your@email.com'`

### Backup file is too large to paste into SQL Editor
- Use a text editor to split into smaller files
- Restore entries, clients, and settings separately
- Or increase the SQL Editor limit in Supabase Dashboard → SQL Editor → Settings

### "Backup not found" error
- Server-side backups are auto-deleted after 8 weeks
- If backup was deleted, use a JSON backup instead

---

## Support

For help with restore procedures:
1. Check this document first
2. Review the backup file to ensure it's valid JSON
3. Test restore on a fresh Supabase project before touching production
4. Post in GitHub Issues if you encounter problems not covered here
