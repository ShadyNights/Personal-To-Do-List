# Nightlist — Offline Android To-do PWA

A dependency-free, local-first Progressive Web App with an AMOLED-black interface. It uses IndexedDB for task data and a service worker to cache the complete app shell. It makes no analytics calls, has no account system, and loads no external scripts, stylesheets, fonts, images, or APIs.

## Included features

- Add tasks instantly or open the details form for notes, due date, priority, and a label.
- Complete, edit, delete, search, and filter tasks (All, Today, Upcoming, Done).
- Progress ring and task counts.
- Export a JSON backup and import a backup onto this device.
- Offline app shell after the first successful load / install.
- Android installable web app manifest with launcher shortcuts for **Add a task** and **Today's tasks**.
- Responsive layout and safe-area handling for Android phones.

## Run locally

A PWA must be served from HTTPS or `localhost`; opening `index.html` directly as a `file://` URL will not enable service workers or installation.

With Python installed:

```bash
cd amoled-todo-pwa
python -m http.server 8080
```

Then open `http://localhost:8080` in Chrome. Localhost is treated as a secure context for development.

## Deploy

Upload the **contents** of this folder to any static HTTPS host (for example Netlify, Cloudflare Pages, or GitHub Pages). There is no build step and no package installation. Keep `manifest.webmanifest`, `sw.js`, `app.js`, `styles.css`, and the `icons/` directory at the same relative path as `index.html`.

For GitHub Pages deployed under a repository sub-path, the relative asset paths and relative manifest scope are intentional. Make sure the site is served over HTTPS.

## Install on Android

1. Open the deployed HTTPS URL in **Chrome for Android**.
2. Open the browser menu (⋮) and choose **Install app** or **Add to Home screen**.
3. Launch Nightlist from its new home-screen icon. Open it once while online so the service worker can cache the app shell.
4. After the first successful load, turn on Airplane mode and reopen it to verify offline use.
5. Long-press the Nightlist launcher icon. On Android launchers that surface Web App Manifest shortcuts, choose **Add a task** or **Today**.

The shortcut entries are declared in `manifest.webmanifest`. Chrome / Android launcher versions vary in whether they expose these entries and whether they let you pin them individually.

## Offline and data behaviour

- Task records are stored in this browser profile's IndexedDB database (`nightlist-local`). They remain on the device and are not sent to a server.
- The service worker caches the app shell. The app does not require network access to create or manage tasks after it has been loaded and cached once.
- Clearing Chrome site data, uninstalling / clearing app storage, or resetting the browser profile can remove local tasks. Use **Export tasks** periodically for a portable backup.
- Import replaces the current task list after confirmation.

## Important Android widget limitation

A web PWA can provide a home-screen app icon and manifest launcher shortcuts, but it cannot create a live, glanceable Android home-screen widget. A true widget that displays tasks and refreshes from app data requires a native Android `AppWidget` / Jetpack Glance component (or an Android wrapper plus native widget). This project implements the PWA and its supported launcher shortcuts without pretending that a PWA shortcut is a native widget.
