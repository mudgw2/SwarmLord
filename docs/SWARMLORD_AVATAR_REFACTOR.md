# Swarmlord Avatar & Equipment Refactor

## Scope

This refactor consolidates the humanoid and equipment pipeline used by the inventory preview and live world player. It preserves the existing Three.js 0.170 import map, GLB assets, character records, and save format.

## Architecture

- `rigNormalizer.js` owns URL-keyed humanoid GLB loading, normalized rig creation, bone lookup, and animation mixer setup.
- `avatarFactory.js` owns one humanoid instance: cloned materials, appearance, animation, static preview pose, transforms, update, and instance cleanup.
- `avatarGear.js` is the single equipment implementation for GLB attachment, item catalog resolution, procedural fallback, replacement, cancellation, and cleanup.
- `inventoryGearUi.js` owns inventory/equipment interaction and renders a dedicated avatar instance through the same `avatarFactory.js` + `avatarGear.js` services.
- `world/swarm-sim.js` owns the live player instance and exposes `refreshPlayerGear()`; `world3d.js` publishes the explicit bridge consumed by the inventory UI.
- `world/player-rig.js` is now a thin adapter over the same shared avatar/equipment services. It no longer contains a second procedural equipment renderer.

## Refactor corrections

1. Removed the duplicate player-rig equipment implementation.
2. Made humanoid template caching URL-aware and retryable after a failed load. Previously, the first requested GLB URL could be reused for every later URL.
3. Stopped disposing shared GLB template geometries when an individual avatar is disposed. `SkeletonUtils.clone()` shares geometry; disposing it per instance can break other avatars using the cached template.
4. Made equipment replacement cancellation-aware so a slower previous GLB load cannot attach stale gear after a newer equipment change.
5. Added cleanup for generated procedural gear geometry/materials while leaving cache-owned GLB resources intact.
6. Kept complete leg-gear GLBs attached once to the pelvis/hips, not duplicated across four leg bones.
7. Preserved authored weapon origins by default; weapon bounding-box centering is disabled unless an item explicitly requests it.
8. Normalized snake_case catalog fit fields (`center_bounds`, `target_height`) into the gear loader's runtime options.
9. Corrected the world player's asynchronous creation token so disposing the simulation while the humanoid is still loading cannot add a late avatar back into a disposed scene.
10. Retained the explicit inventory-to-world equipment refresh bridge and the `swarmlord:player-gear-updated` event.
11. Kept the inventory preview on the humanoid's verified `Idle_Subtle` animation rather than the arms-out rest/bind pose.

## Installation

1. Back up the listed destination files, especially `public/assets/js/` and `data/objects.json`.
2. Extract this ZIP directly into the Swarmlord project root. The archive paths begin with `public/`, `data/`, and `docs/`; do not extract into an extra nested folder.
3. Allow the listed files to overwrite their existing counterparts.
4. Hard-refresh the world page with `Ctrl+F5`.
5. Open Inventory & Gear and equip/unequip an item. Confirm the preview and world avatar both update and that only one copy of each item appears.

No character, account, progress, or audit-log records are changed. `data/objects.json` is the object catalog and includes the Iron Sword GLB entry and fit settings used by this build. If you have added custom catalog entries since the supplied `admin.zip`, merge those entries into the included catalog before replacing your live file.

## Validation performed

- JavaScript ES-module syntax: all 19 files under `public/assets/js/` pass Node syntax checking.
- PHP syntax: all 15 PHP files in the supplied project pass `php -l`.
- Relative JavaScript imports: all local module imports resolve to existing files.
- JSON: all data JSON files parse successfully.
- Asset inspection: `core-humanoid.glb` contains the `Idle_Subtle` clip and the expected humanoid bone hierarchy; `iron_sword.glb` is a valid GLB asset.

## Not claimed as verified

A live browser/WebGL session was not available. The patch has not been visually verified against your running server, so exact sword grip rotation/offset and final rendered fit still require an in-game check. The patch addresses the duplicated code paths, stale async attachment, shared-geometry disposal, and catalog-fit handling that can be verified statically; it does not claim that every avatar visual issue is solved without that runtime check.
