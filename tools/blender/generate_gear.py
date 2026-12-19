import bpy
import sys
import os
import json
import math
from mathutils import Vector

def args_after_separator():
    values = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    result = {}
    for i in range(0, len(values), 2):
        if i + 1 < len(values):
            result[values[i].lstrip("-")] = values[i + 1]
    return result

def material(name, hex_color, metallic=0.0, roughness=0.65):
    value = str(hex_color or "#64748b").lstrip("#")
    if len(value) != 6:
        value = "64748b"
    rgb = tuple(int(value[i:i+2], 16) / 255.0 for i in (0, 2, 4))
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1.0)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*rgb, 1.0)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = roughness
    return mat

def finish_mesh(obj, mat, bevel=0.0):
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new("Crafted edge bevels", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod = obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    return obj

def mesh_object(name, verts, faces, mat, bevel=0.0):
    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if bevel:
        mod = obj.modifiers.new("Soft forged edges", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    return obj

def cube_part(name, loc, scale, mat, bevel=0.04, rotation=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = scale
    if rotation:
        obj.rotation_euler = rotation
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish_mesh(obj, mat, bevel)

def cylinder_part(name, loc, radius, depth, mat, vertices=32, rotation=None, bevel=0.015):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc)
    obj = bpy.context.object
    obj.name = name
    if rotation:
        obj.rotation_euler = rotation
    return finish_mesh(obj, mat, bevel)

def create_helmet(primary, accent):
    # A hollow-looking forged bowl built as a dense lathed shell, with an open face.
    verts, faces = [], []
    rings, segments = 18, 64
    for ri in range(rings + 1):
        phi = (math.pi / 2) * (ri / rings)
        radius = 0.49 * math.cos(phi)
        z = 0.48 + 0.56 * math.sin(phi)
        for si in range(segments):
            a = (2 * math.pi * si / segments)
            verts.append((radius * math.cos(a), radius * math.sin(a) * 0.88, z))
    for ri in range(rings):
        for si in range(segments):
            a = ri * segments + si
            b = ri * segments + (si + 1) % segments
            faces.append((a, b, b + segments, a + segments))
    mesh_object("Forged helmet crown", verts, faces, primary, 0.008)
    # Lower rim: segmented band, leaving the front face open.
    for i in range(40):
        a = math.radians(35 + i * (290 / 39))
        x, y = 0.485 * math.cos(a), 0.425 * math.sin(a)
        cylinder_part("Crown rim rivet", (x, y, 0.49), 0.018, 0.018, accent, 12, (math.pi/2, 0, 0), 0.003)
    # Reinforced brow arc across the open face.
    curve = bpy.data.curves.new("Brow reinforcement", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.035
    curve.bevel_resolution = 3
    spline = curve.splines.new("POLY")
    spline.points.add(24)
    for i, p in enumerate(spline.points):
        a = math.radians(205 + i * (130 / 24))
        p.co = (0.49 * math.cos(a), 0.44 * math.sin(a), 0.51, 1)
    brow = bpy.data.objects.new("Reinforced brow band", curve)
    bpy.context.collection.objects.link(brow)
    brow.data.materials.append(accent)
    # Sculpted cheek plates, angled inward toward the jaw.
    for side in (-1, 1):
        verts = [
            (side*0.43,-0.12,0.56),(side*0.49,-0.20,0.50),(side*0.39,-0.30,0.10),
            (side*0.27,-0.34,0.15),(side*0.32,-0.26,0.52),(side*0.39,-0.10,0.59)
        ]
        mesh_object("Flared cheek guard", verts, [(0,1,2,3,4,5)], primary, 0.025)
        for z in (0.48,0.32):
            cylinder_part("Cheek guard rivet", (side*0.39,-0.315,z), 0.025, 0.025, accent, 16, (math.pi/2,0,0), 0.004)
    # Narrow nasal guard: tapered forged plate.
    mesh_object("Tapered nasal guard",
        [(-0.07,-0.455,0.53),(0.07,-0.455,0.53),(0.045,-0.49,0.12),(-0.045,-0.49,0.12)],
        [(0,1,2,3)], accent, 0.018)
    # Subtle raised crown ridge.
    cube_part("Crown ridge", (0,-0.015,1.025), (0.075,0.68,0.045), accent, 0.018)

def create_weapon(primary, accent, key):
    if "staff" in key:
        cylinder_part("Tapered hardwood haft", (0,0,0), 0.055, 1.75, primary, 20, (0,0,0), 0.018)
        cylinder_part("Iron ferrule", (0,0,-0.82), 0.068, 0.16, accent)
        cylinder_part("Iron crown socket", (0,0,0.82), 0.09, 0.18, accent)
        for z in (-0.55,-0.48,0.48,0.55):
            cylinder_part("Leather grip wrap", (0,0,z), 0.061, 0.035, accent, 20, None, 0.006)
    else:
        # Faceted blade profile with a real tapered point and central ridge.
        outline = [(-0.10,-0.08,-0.05),(0.10,-0.08,-0.05),(0.085,-0.08,0.78),(0,-0.08,1.10),(-0.085,-0.08,0.78)]
        verts = outline + [(x, y+0.045, z) for x,y,z in outline]
        faces = [(0,1,2,3,4),(9,8,7,6,5)] + [(i,(i+1)%5,(i+1)%5+5,i+5) for i in range(5)]
        mesh_object("Tapered forged blade", verts, faces, primary, 0.012)
        cube_part("Crossguard", (0,0,0.0), (0.42,0.10,0.075), accent, 0.025)
        cylinder_part("Leather-bound grip", (0,0,-0.25), 0.055, 0.42, accent, 20, None, 0.012)
        cylinder_part("Pommel", (0,0,-0.49), 0.09, 0.12, accent, 24)

def create_armor(primary, accent, slot):
    if slot == "head":
        create_helmet(primary, accent)
    elif slot == "weapon":
        create_weapon(primary, accent, MODEL_KEY)
    elif slot == "legs":
        for side in (-1,1):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1, location=(side*0.19,0,-0.05))
            obj=bpy.context.object; obj.name="Tailored trouser leg"; obj.scale=(0.19,0.22,0.66)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); finish_mesh(obj,primary)
            cube_part("Knee reinforcement",(side*0.19,-0.205,-0.02),(0.22,0.07,0.18),accent,0.035)
    else:
        # Torso armor: tapered, ring-built body shell with shoulder and waist shaping.
        rings = [(-0.62,0.31,0.19),(-0.42,0.39,0.23),(0.12,0.46,0.25),(0.48,0.34,0.20)]
        verts=[]; faces=[]; seg=48
        for z,rx,ry in rings:
            for j in range(seg):
                a=2*math.pi*j/seg; verts.append((rx*math.cos(a),ry*math.sin(a),z))
        for r in range(len(rings)-1):
            for j in range(seg):
                a=r*seg+j;b=r*seg+(j+1)%seg
                faces.append((a,b,b+seg,a+seg))
        mesh_object("Contoured torso cuirass",verts,faces,primary,0.012)
        for side in (-1,1):
            cube_part("Shoulder plate",(side*0.43,0,0.39),(0.32,0.40,0.20),accent,0.075,(0,side*0.15,0))
            for z in (-0.35,-0.18):
                cylinder_part("Belt rivet",(side*0.30,-0.235,z),0.025,0.025,accent,12,(math.pi/2,0,0),0.003)

def main():
    global MODEL_KEY
    options=args_after_separator()
    definition_path=os.path.abspath(options.get("definition",""))
    output_path=os.path.abspath(options.get("output",""))
    if not os.path.isfile(definition_path) or not output_path:
        raise RuntimeError("Both --definition and --output are required.")
    with open(definition_path,"r",encoding="utf-8") as handle:
        definition=json.load(handle)
    MODEL_KEY=str(definition.get("model_key","")).lower()
    slot=str(definition.get("slot","weapon")).lower()
    if slot not in ("head","torso","legs","weapon"):
        raise RuntimeError("Unsupported gear slot: "+slot)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    design=definition.get("design",{})
    primary=material("Forged primary",design.get("material","#64748b"),0.72 if slot in ("head","weapon") else 0.25,0.38)
    accent=material("Crafted accents",design.get("accent","#d4a84f"),0.78,0.32)
    create_armor(primary,accent,slot)
    # Normalize object origin and keep a useful scale for Three.js.
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    os.makedirs(os.path.dirname(output_path),exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=output_path,export_format="GLB",use_selection=False,export_apply=True)
    if not os.path.isfile(output_path) or os.path.getsize(output_path)<256:
        raise RuntimeError("GLB export did not produce a valid output file.")
    print("SWARMLORD_GEAR_GENERATED="+output_path)

if __name__=="__main__":
    main()
