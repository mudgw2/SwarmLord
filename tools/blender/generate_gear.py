import bpy
import sys
import os
import json
import math
from mathutils import Vector

# All authored dimensions are metres in a local Z-up design space. The glTF
# exporter converts to glTF's Y-up convention. Wearables are centred on their
# intended body region; weapons are authored with the palm grip at the origin.

def args_after_separator():
    values = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return {values[i].lstrip("-"): values[i + 1] for i in range(0, len(values) - 1, 2)}

def material(name, color, metallic=0.0, roughness=0.72):
    value = str(color or "#64748b").lstrip("#")
    if len(value) != 6: value = "64748b"
    rgb = tuple(int(value[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = roughness
    return mat

def finish(obj, mat, bevel=0.0):
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new("Hand-finished edges", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    return obj

def ellipsoid(name, location, dimensions, mat, segments=24, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, mat)

def plate(name, vertices, mat, thickness=0.025, bevel=0.008):
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(vertices, [], [tuple(range(len(vertices)))])
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    solid = obj.modifiers.new("Forged plate thickness", "SOLIDIFY")
    solid.thickness = thickness
    if bevel:
        mod = obj.modifiers.new("Rounded plate edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    return obj

def cylinder(name, location, radius, depth, mat, vertices=20, rotation=None, bevel=0.006):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location)
    obj = bpy.context.object
    obj.name = name
    if rotation: obj.rotation_euler = rotation
    return finish(obj, mat, bevel)

def create_helmet(metal, trim, key):
    # A fitted open-faced sallet: crown, brow, side cheeks and rear nape.
    verts, faces = [], []
    rings, segments = 14, 64
    for r in range(rings + 1):
        theta = (math.pi * 0.5) * r / rings
        radius = math.cos(theta)
        z = 0.015 + 0.235 * math.sin(theta)
        for s in range(segments):
            a = 2 * math.pi * s / segments
            verts.append((0.205 * radius * math.cos(a), 0.218 * radius * math.sin(a), z))
    for r in range(rings):
        for s in range(segments):
            a = r * segments + s
            b = r * segments + (s + 1) % segments
            # Leave a generous forward aperture (negative Y) through every ring.
            angle = 2 * math.pi * (s + 0.5) / segments
            if math.sin(angle) < -0.48:
                continue
            faces.append((a, b, b + segments, a + segments))
    mesh = bpy.data.meshes.new("Sallet crown shell")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(metal)
    mesh.update()
    obj = bpy.data.objects.new("Open faced iron sallet crown", mesh)
    bpy.context.collection.objects.link(obj)
    solid = obj.modifiers.new("Forged shell thickness", "SOLIDIFY")
    solid.thickness = 0.012
    obj.modifiers.new("Soft forged rim", "BEVEL").width = 0.006
    obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")

    # Brow follows the face aperture without crossing the eye line.
    cylinder("Brow rivet L", (-0.145, -0.174, 0.045), 0.012, 0.012, trim, 12, (math.pi/2,0,0))
    cylinder("Brow rivet R", (0.145, -0.174, 0.045), 0.012, 0.012, trim, 12, (math.pi/2,0,0))
    for side in (-1, 1):
        plate("Articulated cheek guard", [
            (side*0.155,-0.105,0.035),(side*0.205,-0.095,0.005),
            (side*0.178,-0.13,-0.185),(side*0.105,-0.16,-0.155),
            (side*0.112,-0.155,-0.015)
        ], metal, 0.018, 0.008)
        cylinder("Cheek rivet", (side*0.155,-0.17,-0.07), 0.012, 0.012, trim, 12, (math.pi/2,0,0))
    if "great" in key or "crest" in key:
        plate("Raised crown ridge", [(-0.025,0.02,0.16),(0,0.16,0.265),(0.025,0.02,0.16)], trim, 0.018, 0.006)

def create_torso(primary, accent, key):
    # Chest-centred, shaped cuirass with separate pectoral, waist and shoulder forms.
    ellipsoid("Contoured cuirass body", (0,0,0), (0.60,0.34,0.53), primary, 32, 20)
    ellipsoid("Upper chest plate", (0,-0.151,0.105), (0.48,0.075,0.255), primary, 24, 12)
    ellipsoid("Waist fauld", (0,0,-0.205), (0.49,0.32,0.19), primary, 24, 12)
    for side in (-1,1):
        ellipsoid("Shoulder pauldron", (side*0.305,0,0.205), (0.245,0.34,0.22), accent, 20, 12)
        cylinder("Shoulder rivet", (side*0.31,-0.177,0.20), 0.018, 0.014, primary, 12, (math.pi/2,0,0))
    if "plate" in key or "carapace" in key:
        for side in (-1,1):
            plate("Layered rib plate", [
                (side*0.10,-0.192,-0.04),(side*0.245,-0.15,-0.08),
                (side*0.22,-0.14,-0.19),(side*0.12,-0.17,-0.16)
            ], accent, 0.018, 0.008)
    else:
        # Tunic hem and restrained collar, not oversized shoulder blocks.
        cylinder("Tunic waist binding", (0,0,-0.22), 0.248, 0.035, accent, 32, None, 0.004)

def create_legs(primary, accent, key):
    # Two separate tapered trouser/greave forms, positioned as a paired garment.
    for side in (-1,1):
        x = side * 0.145
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.105, radius2=0.145, depth=0.78, location=(x,0,-0.035))
        leg = bpy.context.object
        leg.name = "Tailored trouser leg" if "cloth" in key or "trouser" in key else "Tapered leg greave"
        finish(leg, primary, 0.012)
        if "cloth" not in key and "trouser" not in key:
            ellipsoid("Knee cop", (x,-0.105,-0.015), (0.235,0.065,0.19), accent, 20, 12)
            cylinder("Greave lower binding", (x,0,-0.30), 0.112, 0.035, accent, 20, None, 0.004)

def create_weapon(primary, accent, key):
    if "staff" in key:
        # Grip centre is exactly (0,0,0); overall length is 1.10 m.
        cylinder("Hardwood staff shaft", (0,0,0.0), 0.026, 1.10, primary, 20, None, 0.008)
        cylinder("Lower iron ferrule", (0,0,-0.515), 0.037, 0.12, accent)
        cylinder("Upper iron socket", (0,0,0.49), 0.052, 0.12, accent)
        ellipsoid("Staff crown", (0,0,0.61), (0.12,0.11,0.16), accent, 16, 10)
    else:
        # Sword grip is at the origin, guard above the hand and blade extends upward.
        cylinder("Leather wrapped sword grip", (0,0,-0.005), 0.024, 0.19, accent, 16, None, 0.006)
        cylinder("Pommel", (0,0,-0.115), 0.042, 0.055, primary, 16)
        plate("Swept crossguard", [(-0.17,-0.025,0.105),(-0.14,-0.025,0.155),(0.14,-0.025,0.155),(0.17,-0.025,0.105)], accent, 0.035, 0.012)
        # Tapered double-edged blade with a raised central ridge.
        outline = [(-0.052,0.0,0.16),(0.052,0.0,0.16),(0.043,0.0,0.70),(0,0.0,0.91),(-0.043,0.0,0.70)]
        verts = outline + [(x,0.035,z) for x,y,z in outline]
        faces = [(0,1,2,3,4),(9,8,7,6,5)] + [(i,(i+1)%5,(i+1)%5+5,i+5) for i in range(5)]
        mesh = bpy.data.meshes.new("Tapered blade mesh")
        mesh.from_pydata(verts, [], faces)
        mesh.materials.append(primary)
        mesh.update()
        obj = bpy.data.objects.new("Forged tapered blade", mesh)
        bpy.context.collection.objects.link(obj)
        obj.modifiers.new("Blade edge bevel", "BEVEL").width = 0.006
        obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")

def main():
    options = args_after_separator()
    definition_path = os.path.abspath(options.get("definition", ""))
    output_path = os.path.abspath(options.get("output", ""))
    if not os.path.isfile(definition_path) or not output_path:
        raise RuntimeError("Both --definition and --output are required.")
    with open(definition_path, "r", encoding="utf-8") as handle:
        definition = json.load(handle)
    slot = str(definition.get("slot", "weapon")).lower()
    key = str(definition.get("model_key", "")).lower()
    if slot not in ("head", "torso", "legs", "weapon"):
        raise RuntimeError("Unsupported gear slot: " + slot)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    design = definition.get("design", {})
    material_type = str(definition.get("material_type", "custom")).lower()
    metallic = 0.82 if material_type == "metal" else (0.12 if material_type in ("bone","wood","leather") else 0.0)
    roughness = 0.42 if material_type == "metal" else 0.78
    primary = material("Primary " + material_type, design.get("material", "#64748b"), metallic, roughness)
    accent = material("Crafted accents", design.get("accent", "#cbd5e1"), 0.72 if slot in ("head","weapon","torso") else 0.18, 0.38)

    if slot == "head": create_helmet(primary, accent, key)
    elif slot == "torso": create_torso(primary, accent, key)
    elif slot == "legs": create_legs(primary, accent, key)
    else: create_weapon(primary, accent, key)

    # Apply scale only; preserve the designed origin (especially weapon grip).
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB", use_selection=False, export_apply=True)
    if not os.path.isfile(output_path) or os.path.getsize(output_path) < 256:
        raise RuntimeError("GLB export did not produce a valid output file.")
    print("SWARMLORD_GEAR_GENERATED=" + output_path)

if __name__ == "__main__":
    main()
