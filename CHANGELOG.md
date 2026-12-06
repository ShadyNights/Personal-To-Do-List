# Changelog

## 2.0.0

- Rebuilt the interface around an AMOLED-black visual system with refined typography, spacing, icons, mobile breakpoints, and motion.
- Split domain rules and IndexedDB persistence into focused modules.
- Upgraded IndexedDB schema to version 2 with task indexes and safe version-change handling.
- Made backup replacement atomic; added schema validation, duplicate-ID repair, import limits, and legacy v1 support.
- Added Undo for task completion, deletion, and clearing completed tasks.
- Added sort modes and incremental task rendering for larger task sets.
- Added same-device multi-tab refresh, persistent-storage request, and offline-state feedback.
- Reworked service-worker cache versioning and app-shell-first offline navigation.
- Added a restrictive same-origin Content Security Policy and privacy-oriented Permissions Policy.
- Added architecture documentation and a dependency-free automated test suite.
