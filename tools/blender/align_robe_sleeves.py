"""Correct an A-pose robe's sleeves to the SwarmLord humanoid REST/T-pose.

Run inside the open robe-rigging .blend:
  exec(compile(open(r"tools/blender/align_robe_sleeves.py", encoding="utf-8").read(),
               "align_robe_sleeves.py", "exec"))

The script duplicates the robe first, keeps the original untouched, and uses the
existing humanoid rig's REST bone axes. It does not regenerate weights or edit
the authoritative avatar skeleton.
"""
import bpy
from mathutils import Vector, Quaternion
import os

RIG_NAME = "SwarmLord_Humanoid_Rig"
ROBE_NAME = "Mesh_0"
BACKUP_SUFFIX = "_PRE_TPOSE_ALIGNMENT"
OUTPUT_SUFFIX = "_TPOSE_ALIGNED"

rig = bpy.data.objects.get(RIG_NAME)
robe = bpy.data.objects.get(ROBE_NAME)
if rig is None or rig.type != "ARMATURE":
    raise RuntimeError("Cannot find armature: " + RIG_NAME)
if robe is None or robe.type != "MESH":
    candidates = [o for o in bpy.context.scene.objects if o.type == "MESH"
                  and any(g.name in {"upperarm_l", "upperarm_r"} for g in o.vertex_groups)]
    if len(candidates) != 1:
        raise RuntimeError("Could not uniquely identify the robe mesh. Expected Mesh_0 or one skinned mesh.")
    robe = candidates[0]

# Always work from REST matrices. The existing rig's animation/pose is not modified.
old_pose_position = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()

# Preserve the source mesh as a hidden, named backup; never overwrite an earlier backup.
backup_name = robe.name + BACKUP_SUFFIX
if bpy.data.objects.get(backup_name) is None:
    backup = robe.copy()
    backup.data = robe.data.copy()
    backup.name = backup_name
    bpy.context.collection.objects.link(backup)
    backup.hide_viewport = True
    backup.hide_render = True
    backup["swarm_role"] = "unaltered_robe_backup"

# Work on a duplicate so the original and its data remain recoverable.
aligned_name = robe.name + OUTPUT_SUFFIX
existing = bpy.data.objects.get(aligned_name)
if existing:
    raise RuntimeError("Aligned output already exists: " + aligned_name + ". Rename/delete it before rerunning.")
work = robe.copy()
work.data = robe.data.copy()
work.name = aligned_name
bpy.context.collection.objects.link(work)
work["swarm_role"] = "robe_tpose_geometry_corrected"
work["source_object"] = robe.name

def group_weight(vertex, name):
    group = work.vertex_groups.get(name)
    if group is None:
        return 0.0
    try:
        return group.weight(vertex.index)
    except RuntimeError:
        return 0.0

world = work.matrix_world.copy()
inv_world = world.inverted()
changed = 0
report = []

for side in ("l", "r"):
    upper_name = "upperarm_" + side
    lower_name = "lowerarm_" + side
    upper_bone = rig.data.bones.get(upper_name)
    lower_bone = rig.data.bones.get(lower_name)
    if upper_bone is None or lower_bone is None:
        raise RuntimeError("Rig is missing expected arm bone(s) for side " + side)

    # Determine the garment's sleeve direction from vertices predominantly
    # weighted to that arm, measured from the actual shoulder joint.
    shoulder_local = upper_bone.head_local.copy()
    shoulder_world = rig.matrix_world @ shoulder_local
    arm_vertices = []
    total = 0.0
    weighted_center = Vector((0.0, 0.0, 0.0))
    for vertex in work.data.vertices:
        w = max(group_weight(vertex, upper_name), group_weight(vertex, lower_name))
        if w >= 0.20:
            p = world @ vertex.co
            arm_vertices.append((vertex.index, w, p))
            weighted_center += p * w
            total += w
    if total <= 1e-8:
        raise RuntimeError("No usable robe vertices weighted to " + upper_name + "/" + lower_name)

    sleeve_center = weighted_center / total
    source_axis = sleeve_center - shoulder_world
    if source_axis.length < 1e-5:
        raise RuntimeError("Cannot determine sleeve direction for side " + side)

    target_axis = (rig.matrix_world.to_3x3() @ (upper_bone.tail_local - upper_bone.head_local)).normalized()
    source_axis.normalize()
    rotation = source_axis.rotation_difference(target_axis)

    # Avoid accidental large flips: this garment's observed A-pose-to-T-pose
    # correction should be a modest shoulder-plane rotation.
    angle = rotation.angle
    if angle > 1.35:
        raise RuntimeError("Computed sleeve correction is unexpectedly large (%.1f degrees) on %s"
                           % (angle * 57.2958, side))

    # Rotate arm-influenced sleeve vertices around the shoulder, with a smooth
    # influence blend so the torso/neckline remain stationary.
    for vertex in work.data.vertices:
        wu = group_weight(vertex, upper_name)
        wl = group_weight(vertex, lower_name)
        influence = max(wu, wl)
        if influence <= 0.05:
            continue
        p_world = world @ vertex.co
        offset = p_world - shoulder_world
        rotated = shoulder_world + (rotation @ offset)
        # Blend correction by arm influence; torso transition stays gradual.
        factor = min(1.0, influence / 0.65)
        corrected = p_world.lerp(rotated, factor)
        vertex.co = inv_world @ corrected
        changed += 1

    report.append("%s: rotated sleeve axis %.1f degrees; %d arm-weighted verts"
                  % (side.upper(), angle * 57.2958, len(arm_vertices)))

# Restore the rig display state; the geometry correction is now in the robe mesh itself.
rig.data.pose_position = old_pose_position
bpy.context.view_layer.update()

# Keep source visible for comparison, aligned duplicate selected.
bpy.ops.object.select_all(action="DESELECT")
robe.hide_set(True)
work.hide_set(False)
work.select_set(True)
bpy.context.view_layer.objects.active = work

print("ROBE T-POSE ALIGNMENT CREATED:", work.name)
print("Original preserved:", robe.name)
print("Backup preserved:", backup_name)
for line in report:
    print(line)
print("Vertices adjusted:", changed)
print("Inspect front and side views before exporting. Do not delete the source until verified.")
