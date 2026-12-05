# Outdoor Manager

Billboard business app: plain HTML + vanilla JavaScript, **no build step**.
Hosted free on Netlify, with Supabase (free tier) for the shared database,
logins, roles and site photos.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app |
| `om-backend.js` | Supabase layer: sign-in screen, database + realtime, photo upload, downloads |
| `config.js` | **Your Supabase URL and public key** (the only file you edit) |
| `supabase/schema.sql` | Run once in Supabase: tables, security rules, photo bucket, realtime |
| `vendor/` | Local copies of supabase-js 2.120.0 and SheetJS (xlsx) 0.18.5 - no CDN needed |
| `netlify.toml` | Netlify settings (publish folder, security + cache headers) |
| `backup-claude-version/` | The original Claude-hosted version, kept for reference |

## One-time setup

### 1. Supabase

1. Create a free project at <https://supabase.com> (or use the one you already have).
2. **SQL Editor -> New query**, paste all of `supabase/schema.sql`, click **Run**. It is safe to run again.
3. **Project Settings -> API**: copy the *Project URL* and the *publishable* key (`sb_publishable_...`, or the legacy `anon` key).
   Paste them into `config.js` as `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
   These two values are public by design. Never paste the `service_role` / secret key anywhere in this project.

### 2. Netlify (pick one)

**Drag and drop (easiest):** go to <https://app.netlify.com/drop>, drag this whole folder in. You get a URL like `https://something.netlify.app` (rename it under Site configuration -> Change site name).

**Git:** push this folder to a GitHub repo, then Netlify -> *Add new site -> Import from Git*. Leave *Build command* empty and set *Publish directory* to `.` (the included `netlify.toml` already says this).

### 3. Tell Supabase your site address (needed for email links)

**Authentication -> URL Configuration**

* **Site URL:** your Netlify address, e.g. `https://outdoor-manager.netlify.app`
* **Redirect URLs:** add the same address (and `http://localhost:8080` if you test locally)

Without this, the "confirm your email" and "reset password" links point at `localhost` and will not work.

### 4. Create the accounts

1. Open your Netlify address, click **Create account**, and sign up with **your** email + a password.
   If email confirmation is on (the Supabase default), click the link in the confirmation email, then sign in.
   **The first account created becomes the Owner.** Do this yourself before sharing the link.
2. Anyone else signs up the same way. New accounts are **Pending** and see nothing until you open **Users** (Owner only) and give them a role.

   | Role | Can use |
   |---|---|
   | Owner | Everything, including **Users** |
   | Sales | Inventory, rate card, planner, clients, bookings, pipeline, insights |
   | Field | Dashboard and field proof (photos) |
   | Accounts | Expenses, invoices, receivables, financials, cash, reports |

   The role is enforced by the database (Row Level Security), not just by hiding tabs.
3. Optional once your team has signed up: Supabase -> Authentication -> Sign In / Providers -> turn off **Allow new users to sign up**, so strangers cannot create (Pending) accounts. You can add people later from Authentication -> Users.

## Moving your old browser-only data

If you used the old version outside Claude, its data lives in that browser's storage. Open the new site **in the same browser** and sign in as Owner: a banner offers **Import into the shared database**. Do it once. (The browser copy is kept under `om-local-imported` as a safety net.)

## Updating later

Edit the files, then drag the folder to Netlify again (Deploys -> *Drag and drop*) or `git push`.
Photos go to the public `photos` bucket in Supabase Storage (10 MB limit per file, images only; large photos are shrunk in the browser first).

## Running locally

`npx serve .` or `python3 -m http.server 8080` in this folder, then open <http://localhost:8080>.
(Add that address to the Supabase Redirect URLs.)

## Notes

* Free-tier Supabase projects pause after a week without activity; open the dashboard and click *Restore* if the app stops loading.
* Supabase's built-in email sender is rate-limited (a few emails per hour). If sign-ups or resets stop sending, set up your own SMTP under Authentication -> Emails -> SMTP Settings.
* `config.js` ships with the site and is public. If you ever see a `service_role` key in it, remove it and rotate that key.
