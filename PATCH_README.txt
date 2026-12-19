SWARMLORD — AVATAR / EQUIPMENT SYNCHRONIZATION CORRECTION

This patch is intended to be installed over the previously supplied
swarmlord_avatar_foundation_equipment_sync_patch. It corrects verified
integration and attachment defects in that implementation.

FILES INCLUDED
- public/world.php
- public/assets/js/world3d.js
- public/assets/js/world/swarm-sim.js
- public/assets/js/avatarGear.js
- public/assets/js/inventoryGearUi.js

FIXES
1. Adds an explicit SWARMLORD_REFRESH_PLAYER_GEAR bridge from the live
   world simulation to the Inventory & Gear UI. The UI no longer depends
   on legacy global names or guessing which simulation alias is available.
2. Logs a clear console error if the bridge is not ready or gear refresh
   fails, rather than silently leaving the world avatar stale.
3. Keeps the live simulation's equipment/inventory configuration updated
   before and after the humanoid GLB finishes loading.
4. Emits a swarmlord:player-gear-updated event after a successful world
   avatar gear refresh.
5. Fixes a confirmed duplicate-model defect: a complete leg-gear GLB was
   being attached independently to both thighs and both calves (four copies).
   It is now attached once to the pelvis/hips, with a model-root fallback.
6. Stops centering weapon GLBs by their overall bounding box by default.
   For the Iron Sword, that moved the grip away from the hand because the
   model's origin is at the crossguard and the grip extends below it.
   Explicit per-item centerBounds values still override this default.
7. Uses the humanoid's embedded Idle_Subtle clip for the inventory preview
   rather than the previous Idle_A sample. Idle_Subtle was verified to exist
   in core-humanoid.glb.

INSTALLATION
1. Back up the five destination files listed above.
2. Extract this ZIP into the Swarmlord project root, allowing overwrite.
3. Hard-refresh the world page with Ctrl+F5.
4. Open Inventory & Gear and equip/unequip a weapon.
5. Check the browser console. A successful live refresh dispatches
   'swarmlord:player-gear-updated'. If the bridge is unavailable, an explicit
   [Swarmlord] error is logged.

VALIDATION PERFORMED
- Node ES-module syntax checks passed for every included JavaScript file.
- PHP syntax check passed for public/world.php.
- Confirmed Idle_Subtle is present in the supplied core-humanoid.glb.
- Confirmed the supplied iron_sword.glb has its grip below the crossguard;
  preserving its authored origin is necessary for a hand attachment.

LIMITATIONS
- Exact weapon rotation and hand offset remain dependent on the humanoid's
  hand-bone local axes. This patch preserves the sword's authored grip origin
  and removes the known bounding-box shift, but final orientation must be
  visually checked in the running game.
- No browser/WebGL session is available here, so live rendering is not
  claimed as verified.
