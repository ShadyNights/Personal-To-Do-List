# Nightlist architecture

Nightlist is a static, dependency-free Progressive Web App. There is no backend, account, telemetry SDK, remote font, remote icon library, or third-party runtime dependency.

## Runtime layers

```text
index.html + styles.css
        |
        v
app.js  (UI state, events, rendering, PWA integration)
   |                         |
   v                         v
src/domain.js            src/storage.js
(task rules, validation,  (IndexedDB repository,
filtering, backup schema) atomic bulk operations)
   |                         |
   +------------+------------+
                v
          IndexedDB
       nightlist-local
```

## Responsibilities

- `src/domain.js` is a pure domain layer. It owns task creation/update/completion rules, calendar-date validation, sorting/filtering, statistics, and backup parsing. It does not access the DOM or IndexedDB.
- `src/storage.js` owns the IndexedDB lifecycle and repository operations. Version 2 adds non-unique indexes for creation date, due date, and completion state. Backup replacement and bulk actions use a single read/write transaction.
- `app.js` owns application state, DOM rendering, keyboard shortcuts, undo affordances, install prompts, same-device multi-tab refresh, and service-worker registration.
- `sw.js` precaches all runtime modules and static assets. It serves cached navigation and static files first, with same-origin network fallback for a missing cache entry. It never proxies API requests or contacts a third-party origin.
- `tests/` contains Node's built-in test-runner coverage for domain rules and offline/static integration contracts.

## Persistence and consistency

Task records are stored in IndexedDB (`nightlist-local`, object store `tasks`). An IndexedDB transaction is the commit boundary: UI state is changed only after the write transaction completes. Import replacement is atomic, so a failed import transaction does not first erase the existing list. A `BroadcastChannel` message asks other Nightlist tabs in the same browser profile to reload their local records after a mutation.

The app asks the browser for persistent storage using the Storage API. This is a request, not a guarantee; users should export periodic JSON backups. Clearing browser/app data or uninstalling can still erase locally stored tasks.

## Offline contract

- After the first successful HTTPS/localhost visit and service-worker installation, the complete app shell is available from the service-worker cache.
- All runtime assets are same-origin and locally bundled. No runtime functionality relies on a network API.
- Tasks are read and written locally. The app does not sync task data to a server.
- The first installation/cache fill necessarily requires the app files to be delivered once. A PWA cannot install itself on a device that has never received its files.
- Service-worker updates are delivered when the browser next checks the hosted worker. The current installed app continues to run from its cached shell while offline.

## Deliberate platform boundary

A Web App Manifest can expose launcher shortcuts such as **Add task** and **Today** on supported Android launchers. A PWA cannot create a native, glanceable Android home-screen widget. That requires an Android `AppWidget` / Jetpack Glance host component.
