Swarmlord Inventory Avatar Neutral Pose + GLB Consistency Patch

Files:
- public/assets/js/avatarFactory.js
- public/assets/js/inventoryGearUi.js

Changes:
- Adds a static preview-pose helper using the humanoid asset's Rest_Pose clip.
- Applies the character coat tint to the inventory avatar preview.
- Passes the exact normalized objects catalog records to attachPlayerGear,
  ensuring the inventory avatar resolves the same custom GLB URL as the world.
- Keeps the existing shared avatarGear attachment path; does not add a second
  weapon renderer or create a second avatar instance.

Install:
1. Back up both destination files.
2. Extract this ZIP at the Swarmlord project root, preserving paths.
3. Hard refresh with Ctrl+F5.

Validation:
- Node ES-module syntax checks passed for both JavaScript files.
- Live browser/WebGL rendering has not been tested in the user's environment.
