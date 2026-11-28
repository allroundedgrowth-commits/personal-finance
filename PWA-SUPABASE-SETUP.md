# Offline install and private sync setup

## Serve the app

Progressive Web App installation and service workers require a secure origin. Deploy the contents of this folder to an HTTPS static host, or use `http://localhost` for local testing. Opening `index.html` directly with `file://` still runs the local-only app, but cannot register the service worker or sign in.

The service worker caches only the app shell and static icons. Supabase requests are never cached. Local changes continue to work offline and are queued in browser storage until the device reconnects.

## Configure Supabase

1. Create a Supabase project.
2. Open the project SQL editor and run [`supabase-schema.sql`](./supabase-schema.sql). It creates a private per-user sync row and row-level security policies.
3. In **Authentication → URL Configuration**, set the Site URL to the deployed app URL and allow the exact app URL (for example `https://example.com/index.html`) as a redirect URL. Add your localhost URL while testing.
4. Ensure email magic links are enabled and the email template uses Supabase's default confirmation URL flow.
5. In the app, open **Settings → Cloud sync**, enter the project URL and the project's publishable/anon key, then request an email magic link.

Use only a Supabase **publishable** key (or legacy **anon** key) in the app. Never put a `service_role` or secret key in browser code. The key is public; database access is restricted by the SQL's authenticated-user RLS policies.

## Data and conflict behavior

The app remains local-first: signing in is required before any records are uploaded. When signed in, saves and reconnection trigger sync. Independent edits from multiple devices are merged by record ID. If the same field or record was changed differently on both devices, sync pauses and asks which conflicting version to keep; it does not silently overwrite that conflict.

Records remain in browser storage after sign-out. Export a JSON backup before changing accounts or clearing browser data. Avoid sharing devices while signed in.

## Install

After visiting the deployed HTTPS URL once, use the browser's **Install app** / **Add to Home Screen** option. The app shell remains available offline after it has been cached. Cloud sign-in and sync naturally require an internet connection.
