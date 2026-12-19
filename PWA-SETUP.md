# Offline install and setup

## Serve the app

Progressive Web App installation and service workers require a secure origin. Deploy the contents of this folder to an HTTPS static host, or use `http://localhost` for local testing. Opening `index.html` directly with `file://` still runs the local app, but cannot register the service worker.

The service worker caches the app shell and static icons. Your financial records are saved in this browser and remain available offline. Export a JSON backup before changing devices or clearing browser data.

## Install

After visiting the deployed HTTPS URL once, use the browser's **Install app** / **Add to Home Screen** option. The app shell remains available offline after it has been cached. In supported browsers, the app also offers an install button under **Settings → App & offline**.

## Android Chrome troubleshooting

If Chrome does not offer **Install app**, verify the deployed `/manifest.json` returns `Content-Type: application/json`, and that the manifest, service worker, and icon URLs return successfully. The `.json` manifest filename is intentional for static hosts that do not serve `.webmanifest` with a browser-compatible content type. Redeploy after changing these files, then revisit the HTTPS URL.
