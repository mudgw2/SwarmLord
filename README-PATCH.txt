SWARMLORD APPLICATION FIX PATCH
Baseline: uploaded admin.zip (2026-12-17)

Install:
1. Back up the current project.
2. Extract this ZIP into the project root, preserving the folder structure and allowing overwrite.
3. Hard-refresh the browser (Ctrl+F5). Clear any service-worker/browser cache only if your deployment has one.

Key corrections:
- Replaced includes/objects.php's accidental admin-page execution with a safe object-catalog compatibility include.
- Added includes/object_catalog.php for normalized object load/save/defaults, GLB URL validation and GLB discovery.
- Removed public roster/world inclusion of the old admin page controller.
- Corrected admin/objects.php to load the real shared auth helper (the archive referenced a missing admin/auth.php) and the catalog library.
- Removed duplicate Three.js import maps from pages already using the shared layout. The shared layout is now the single import-map source for those pages; world.php retains its own single map because it renders a standalone document.
- Added a UTF-8 substring fallback so missing ext-mbstring does not break character/minion hydration.

Validation performed:
- PHP syntax check: all PHP files pass.
- JavaScript syntax check: all public/assets/js/*.js pass Node syntax parsing.
- Runtime smoke test: includes/objects.php produces zero output and exposes a 7-object catalog.
- Runtime roster smoke test: renders Character Selection, 4 character-card markers, exactly one import map, and no roster error banner.

Notes:
- The MIME error for adminObjectPreview.js was caused by the legacy include/controller being executed as a page during another page's request; after this patch, public pages no longer execute it and the legacy include is now a safe library shim.
- This is a code-level validation against the supplied archive. A live Apache/Cloudflare test is still needed to confirm deployment-specific rewrite rules, MIME configuration and cached responses.
