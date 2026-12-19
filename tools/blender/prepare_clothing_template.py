"""Build the SwarmLord Blender clothing-authoring template.

Run from the repository root:
  blender --python tools/blender/prepare_clothing_template.py -- \
    --input public/assets/models/core-humanoid.glb \
    --output tools/blender/output/SwarmLord_Clothing_Template.blend

This creates a Blender scene; it does not modify the source GLB.
"""
import argparse
import os
import sys
import bpy

EXPECTED_BONE_COUNT = 66
REFERENCE_COLLECTION = "01_REFERENCE_RIG"
GARMENT_COLLECTION = "02_GARMENT_WORK"
EXPORT_COLLECTION = "03_EXPORT_READY"


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="public/assets/models/core-humanoid.glb")
    parser.add_argument("--output", default="tools/blender/output/SwarmLord_Clothing_Template.blend")
    return parser.parse_args(argv)


def move_to_collection(obj, collection):
    for old_collection in list(obj.users_collection):
        old_collection.objects.unlink(obj)
    collection.objects.link(obj)


def get_or_create_collection(name):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(collection)
    return collection


def main():
    args = arguments()
    source = os.path.abspath(args.input)
    output = os.path.abspath(args.output)
    if not os.path.isfile(source):
        raise FileNotFoundError("Humanoid GLB not found: " + source)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in list(bpy.data.collections):
        if collection.users == 0:
            bpy.data.collections.remove(collection)

    bpy.ops.import_scene.gltf(filepath=source, import_pack_images=True)

    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError("Expected exactly one imported armature; found %d" % len(armatures))
    rig = armatures[0]
    bone_names = {bone.name for bone in rig.data.bones}
    if len(bone_names) != EXPECTED_BONE_COUNT:
        raise RuntimeError("Expected %d bones; imported %d" % (EXPECTED_BONE_COUNT, len(bone_names)))

    weighted_meshes = []
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        modifiers = [m for m in obj.modifiers if m.type == "ARMATURE" and m.object == rig]
        if modifiers:
            weighted_meshes.append(obj)
    if len(weighted_meshes) != 1:
        raise RuntimeError("Expected one mesh skinned to the humanoid armature; found %d" % len(weighted_meshes))
    body = weighted_meshes[0]

    # Keep the imported reference mesh and rig intact; only rename and organize them.
    rig.name = "SwarmLord_Humanoid_Rig"
    rig.data.name = "SwarmLord_Humanoid_Skeleton"
    body.name = "REFERENCE_BODY_DO_NOT_EXPORT"
    body.data.name = "REFERENCE_BODY_MESH"
    rig.data.pose_position = "REST"
    rig.show_in_front = True
    rig.data.display_type = "STICK"

    reference = get_or_create_collection(REFERENCE_COLLECTION)
    garment = get_or_create_collection(GARMENT_COLLECTION)
    export_ready = get_or_create_collection(EXPORT_COLLECTION)
    for obj in list(bpy.context.scene.objects):
        if obj == rig or obj == body:
            move_to_collection(obj, reference)
        else:
            # Preserve any imported helper objects with the reference rig.
            move_to_collection(obj, reference)

    body.display_type = "WIRE"
    body.hide_select = True
    body["swarm_role"] = "reference_only"
    body["export_this_object"] = False
    rig["swarm_role"] = "authoritative_humanoid_rig"
    rig["expected_bone_count"] = EXPECTED_BONE_COUNT

    # Create a clean garment mesh workspace and an empty export collection.
    garment["instructions"] = "Model/f​​it garments in the reference rest pose. Bind each garment to SwarmLord_Humanoid_Rig using its existing bones; do not create a new armature."
    export_ready["instructions"] = "Only validated garment mesh(es) and the compatible armature belong here when exporting."

    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.frame_set(1)
    scene.render.fps = 30

    # Store a concise workflow note inside the .blend for future sessions.
    note = bpy.data.texts.get("SWARMLORD_CLOTHING_WORKFLOW") or bpy.data.texts.new("SWARMLORD_CLOTHING_WORKFLOW")
    note.clear()
    note.write(
        "SWARMLORD CLOTHING TEMPLATE\n"
        "============================\n\n"
        "REFERENCE RIG: SwarmLord_Humanoid_Rig (66 bones). Do not edit or replace it.\n"
        "REFERENCE BODY: REFERENCE_BODY_DO_NOT_EXPORT. Wireframe, non-selectable, never export.\n\n"
        "GARMENT WORKFLOW\n"
        "1. Model clothing over the reference body in its imported REST pose.\n"
        "2. Keep the garment's transforms consistent with the reference character.\n"
        "3. Add an Armature modifier targeting SwarmLord_Humanoid_Rig.\n"
        "4. Create vertex groups named exactly after the existing rig bones.\n"
        "5. Weight-paint the garment deliberately; do not copy weights by nearest-body-vertex.\n"
        "6. Keep weights normalized, with no more than four influences per vertex.\n"
        "7. Test deformation against the imported walk, run, crouch, roll and attack actions.\n"
        "8. Put only the garment and required armature in 03_EXPORT_READY before GLB export.\n\n"
        "Do not export REFERENCE_BODY_DO_NOT_EXPORT. Do not add or rename skeleton bones.\n"
        "The game-side loader must map the garment's bone names to the live avatar skeleton;\n"
        "matching names alone do not make two independently imported skeletons the same rig.\n"
    )

    # Leave the reference rig selected and frame the character for immediate inspection.
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    if bpy.context.screen is not None:
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_distance = 4.5
                area.spaces.active.region_3d.view_location = (0.0, 0.9, 0.0)

    os.makedirs(os.path.dirname(output), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=output)
    print("SwarmLord clothing template created:", output)
    print("Rig bones:", len(bone_names))
    print("Reference mesh vertices:", len(body.data.vertices))
    print("Imported actions:", len(bpy.data.actions))
    print("Garment workspace collection:", garment.name)
    print("Export collection:", export_ready.name)


if __name__ == "__main__":
    main()
