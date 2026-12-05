# Outdoor Manager - Role Permissions Matrix

This document describes exactly what each role can see and do in the application. The permissions are enforced at the database level via Row Level Security (RLS), not just by hiding UI elements.

## Roles Overview

- **Owner** - Full access to everything, including user management
- **Sales** - Inventory, planning, clients, bookings, pipeline, analytics
- **Field** - Dashboard and field proof logging only
- **Accounts** - Financial tracking: expenses, invoices, receivables, reports
- **Pending** - No access; waiting for Owner to assign a role

---

## Tab Access Matrix

| Tab | Owner | Sales | Field | Accounts | Description |
|-----|-------|-------|-------|----------|-------------|
| Dashboard | ✅ | ✅ | ✅ | ✅ | Key metrics, needs attention, cash flow |
| Inventory | ✅ | ✅ | ❌ | ❌ | Site list, rates, permits, details |
| Rate card | ✅ | ✅ | ❌ | ❌ | Pricing, minimum rates, site sheets |
| Planner | ✅ | ✅ | ❌ | ❌ | Monthly booking grid, holds |
| Clients | ✅ | ✅ | ❌ | ❌ | Client directory, contacts, terms |
| Bookings | ✅ | ✅ | ❌ | ❌ | Add/edit bookings, campaign history |
| Pipeline | ✅ | ✅ | ❌ | ❌ | Quotes, win/loss tracking |
| Field proof | ✅ | ✅ | ✅ | ❌ | Photo proof logging, proof log |
| Expenses | ✅ | ❌ | ❌ | ✅ | Log additional expenses, payment schedule |
| Invoices | ✅ | ❌ | ❌ | ✅ | Invoice register, mark paid, settings |
| Receivables | ✅ | ❌ | ❌ | ✅ | Aging report, import aging, add receivables |
| Financials | ✅ | ❌ | ❌ | ✅ | P&L, cost analysis, JV statements |
| Insights | ✅ | ✅ | ❌ | ❌ | Analytics, pricing intelligence, trends |
| Cash | ✅ | ❌ | ❌ | ✅ | Cash flow, payment timing |
| Reports | ✅ | ❌ | ❌ | ✅ | CSV exports, full backup, activity log |
| Users | ✅ | ❌ | ❌ | ❌ | User management, role assignment (Owner only) |

---

## Record Type Permissions

This table shows which roles can **CREATE** and **MODIFY/DELETE** each type of record:

| Record Type | Description | Owner | Sales | Field | Accounts | Notes |
|-------------|-------------|-------|-------|-------|----------|-------|
| **Sites** (s) | Billboard inventory | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ✅ / ✅ | Delete: Owner only |
| **Bookings** (b) | Client bookings | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | |
| **Holds** (h) | Prospective holds | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | |
| **Quotes** (q) | Sales pipeline | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | |
| **Payments** (y) | Scheduled payments | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | Rent, tax, PR |
| **Expenses** (x) | Extra costs | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | ✅ / ✅ | Beyond budget |
| **Receivables** (r) | Aging report items | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | ✅ / ✅ | |
| **Invoice Payments** (i) | Mark invoice paid | ✅ / ✅ | ❌ / ❌ | ❌ / ❌ | ✅ / ✅ | |
| **Field Proofs** (p) | Site photos | ✅ / ✅ | ✅ / ✅ | ✅ / ❌ | ❌ / ❌ | Field can create, not delete |
| **Audit Log** (l) | Activity log | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ | ✅ / ❌ | Everyone logs, Owner deletes |
| **Clients** | Client directory | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ✅ / ✅ | |
| **Settings** | App config | ✅ / ✅ | ✅ / ✅ | ❌ / ❌ | ✅ / ✅ | Delete: Owner only |

### Legend
- ✅ / ✅ = Can CREATE / Can MODIFY or DELETE
- ✅ / ❌ = Can CREATE / Cannot MODIFY or DELETE
- ❌ / ❌ = No access

---

## Detailed Permission Rules

### Database-Level Enforcement (RLS)

All permissions are enforced by PostgreSQL Row Level Security policies in `supabase/schema.sql`:

```sql
-- Function: can_write_entry(t)
-- Returns true if the user's role can create/modify records of type t
Owner:    all types (b, h, q, s, y, x, r, i, p, l)
Sales:    b, h, q, s, y, l  (bookings, holds, quotes, sites, payments, log)
Field:    p, l              (proofs, log)
Accounts: x, r, i, l        (expenses, receivables, invoice-paid, log)

-- Function: can_modify_entry(t)
-- Returns true if the user's role can modify/delete records of type t
-- Same as can_write_entry EXCEPT:
Audit Log (l): Only Owner can modify or delete

-- Function: can_write_config()
-- Returns true for: Owner, Sales, Accounts
-- Controls: clients table, settings table, site records
```

### UI-Level Restrictions

The UI hides tabs and actions based on role, but the database prevents unauthorized actions even if someone bypasses the UI.

### Photo Upload

- **Sites tab**: Owner, Sales, Accounts can upload site photos
- **Field Proof tab**: Anyone with access to the tab can upload proof photos (Owner, Sales, Field)
- Photos are stored in Supabase Storage bucket `photos` (public read, authenticated write with RLS)

### Special Cases

1. **Audit Log**
   - Everyone can append to the log (every action is logged with the user's name)
   - Only Owner can delete log entries (to prevent tampering)

2. **Sites**
   - Owner, Sales, Accounts can add/edit sites
   - Only Owner can permanently delete sites (to prevent accidental data loss)

3. **Settings**
   - Owner, Sales, Accounts can update settings
   - Only Owner can delete settings records

4. **User Management**
   - Only Owner can see the Users tab
   - Only Owner can change user roles
   - The last Owner cannot be demoted (enforced by database trigger)

---

## Workflow Examples

### Booking Workflow
1. **Sales** creates a quote in Pipeline
2. **Sales** marks quote as "Won" → automatically creates bookings
3. **Field** logs proof photos daily for live sites
4. **Accounts** receives payment, marks invoice paid in Invoices tab

### Financial Workflow
1. **Sales** books campaigns → revenue shows in Financials
2. **Accounts** logs extra expenses in Expenses tab
3. **Accounts** imports aging report in Receivables
4. **Accounts** downloads CSV reports or full backup
5. **Owner** reviews everything via Dashboard and Insights

---

## Security Notes

1. **RLS is Mandatory**: Even if the UI is modified, the database will reject unauthorized operations
2. **Service Role Key**: Never expose the `service_role` key in `config.js` - it bypasses RLS
3. **Publishable Key**: The `anon`/`publishable` key in `config.js` is safe to expose - all security is via RLS
4. **Pending Users**: New signups are `Pending` by default and cannot see anything until Owner assigns a role

---

## Testing Permissions

To verify permissions are correctly enforced:

1. Create test users with each role
2. Attempt to access restricted tabs (should redirect)
3. Attempt to modify records via browser console (should fail with RLS error)
4. Check the activity log shows all actions with correct user attribution

---

## Changes for Multi-Company Setup

If running multiple companies in one Supabase project:
- Add a `company_id` column to all tables
- Update RLS policies to filter by `company_id`
- Add company selection to the sign-in flow
- Current setup assumes single company (all users see all data)
