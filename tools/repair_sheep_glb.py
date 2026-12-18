#!/usr/bin/env python3
"""Remove the extra central leg from the supplied sheep GLB and sync runtime copy."""
import json
import math
import shutil
import struct
from pathlib import Path

SOURCE = Path("model_samples/sheep.glb")
RUNTIME = Path("public/assets/models/livestock/sheep.glb")

data = SOURCE.read_bytes()
if data[:4] != b"glTF":
    raise SystemExit("Not a GLB file")
version, total_length = struct.unpack_from("<II", data, 4)
if version != 2 or total_length != len(data):
    raise SystemExit("Unexpected GLB version/length")

json_length, json_type = struct.unpack_from("<II", data, 12)
if json_type != 0x4E4F534A:
    raise SystemExit("Missing GLB JSON chunk")
gltf = json.loads(data[20:20 + json_length].decode("utf-8").rstrip(" \\0"))
bin_header = 20 + json_length
bin_length, bin_type = struct.unpack_from("<II", data, bin_header)
if bin_type != 0x004E4942:
    raise SystemExit("Missing GLB BIN chunk")
bin_start = bin_header + 8
binary = data[bin_start:bin_start + bin_length]

primitive = gltf["meshes"][0]["primitives"][0]
indices_accessor = gltf["accessors"][primitive["indices"]]
positions_accessor = gltf["accessors"][primitive["attributes"]["POSITION"]]
index_view = gltf["bufferViews"][indices_accessor["bufferView"]]
position_view = gltf["bufferViews"][positions_accessor["bufferView"]]
if indices_accessor["componentType"] != 5125 or positions_accessor["componentType"] != 5126:
    raise SystemExit("Unexpected sheep mesh accessor format")

index_offset = index_view.get("byteOffset", 0)
position_offset = position_view.get("byteOffset", 0)
index_count = indices_accessor["count"]
kept = []
removed_triangles = 0
for i in range(0, index_count, 3):
    ids = struct.unpack_from("<III", binary, index_offset + i * 4)
    points = [
        struct.unpack_from("<3f", binary, position_offset + vertex * 12)
        for vertex in ids
    ]
    cx = sum(p[0] for p in points) / 3.0
    cy = sum(p[1] for p in points) / 3.0
    cz = sum(p[2] for p in points) / 3.0
    # This is the isolated fifth-limb cluster identified in the source mesh.
    if cy < -0.34 and math.hypot(cx - 0.01, cz + 0.49) < 0.12:
        removed_triangles += 1
    else:
        kept.extend(ids)

if not 3000 <= removed_triangles <= 6000:
    raise SystemExit(f"Safety check failed: selected {removed_triangles} triangles")

new_indices = struct.pack("<" + "I" * len(kept), *kept)
old_index_length = index_view["byteLength"]
delta = old_index_length - len(new_indices)
new_binary = bytearray()
new_binary.extend(new_indices)
new_binary.extend(binary[index_offset + old_index_length:])

index_view["byteLength"] = len(new_indices)
indices_accessor["count"] = len(kept)
for view in gltf["bufferViews"]:
    if view is not index_view and view.get("byteOffset", 0) > index_offset:
        view["byteOffset"] -= delta
gltf["buffers"][0]["byteLength"] = len(new_binary)

json_chunk = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
json_chunk += b" " * ((-len(json_chunk)) % 4)
new_binary.extend(b"\0" * ((-len(new_binary)) % 4))
out = bytearray()
out.extend(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(json_chunk) + 8 + len(new_binary)))
out.extend(struct.pack("<II", len(json_chunk), 0x4E4F534A))
out.extend(json_chunk)
out.extend(struct.pack("<II", len(new_binary), 0x004E4942))
out.extend(new_binary)

SOURCE.write_bytes(out)
RUNTIME.parent.mkdir(parents=True, exist_ok=True)
shutil.copyfile(SOURCE, RUNTIME)
print(f"Removed {removed_triangles} extra-leg triangles; kept {len(kept) // 3} triangles.")
print(f"Updated {SOURCE} and {RUNTIME} ({len(out)} bytes).")

# Trigger repair workflow.
