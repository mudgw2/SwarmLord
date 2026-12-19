# SwarmLord clothing authoring template

This is the first step of the standardized wearable-asset pipeline. It creates a Blender
scene from the authoritative `public/assets/models/core-humanoid.glb` without changing
that GLB or the game runtime.

## Requirements

- Blender 4.x with the glTF 2.0 importer enabled.
- A local checkout of this repository on
  `feature/training-dummy-combat-2026-12-17`.

## Create the template

Run from the repository root:

```bash
blender --python tools/blender/prepare_clothing_template.py -- \
  --input public/assets/models/core-humanoid.glb \
  --output tools/blender/output/SwarmLord_Clothing_Template.blend
```

Open `tools/blender/output/SwarmLord_Clothing_Template.blend` in Blender.

## Scene layout

- `01_REFERENCE_RIG`: imported 66-bone authoritative armature and reference body.
- `02_GARMENT_WORK`: workspace for garment meshes.
- `03_EXPORT_READY`: staging area for validated garment exports.

The reference body is displayed as a non-selectable wireframe and is explicitly marked
`DO_NOT_EXPORT`. The original armature and its imported animation actions are retained
for deformation testing.

## Garment rules

1. Model clothing against the imported character in its REST pose.
2. Bind clothing to `SwarmLord_Humanoid_Rig`; do not create a second, differently named rig.
3. Use vertex groups whose names exactly match existing bone names.
4. Paint and validate garment weights deliberately. No runtime nearest-vertex weight
   transfer should be used to manufacture production clothing weights.
5. Keep weights normalized and use at most four bone influences per vertex.
6. Test the garment with walk, run, crouch, roll and attack animations.
7. Never include `REFERENCE_BODY_DO_NOT_EXPORT` in the exported garment GLB.

**Important runtime requirement:** a separately exported garment GLB will normally contain
its own imported armature instance. The game loader must explicitly remap the garment
skin's bone references to the live avatar skeleton (by validated bone names and compatible
bind/rest transforms). Merely loading two GLBs with identical bone names does not make
them share one skeleton.

## Scope

This commit adds the repeatable Blender starting scene only. It does not modify
`core-humanoid.glb`, existing equipment assets, or the in-game equipment renderer.
The first garment should be a simple short-sleeved shirt/tunic, validated through the
existing animation set before robes or cloaks are attempted.
