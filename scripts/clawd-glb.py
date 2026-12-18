# /// script
# dependencies = ["trimesh", "numpy", "scipy", "networkx", "fast-simplification", "embreex"]
# ///
# Rebuild public/models/clawd.glb and clawd-hi.glb from Ikhsan's print STLs (needs uv and npx):
#   uv run scripts/clawd-glb.py /mnt/d/OneDrive/Desktop/MixoCreative/clawd
import subprocess
import sys
import tempfile
from pathlib import Path

import fast_simplification
import numpy as np
import trimesh

TRIANGLES = 4000
HEIGHT_MM = 16.0  # both poses are 16 mm tall; one scale keeps them the same size
BODY = "#d77757"
EYES = "#1a1a1a"
OUT = Path(__file__).resolve().parent.parent / "public" / "models"


def linear(hex_color):
    # glTF base colors are linear; the hex values are sRGB.
    c = np.array([int(hex_color[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return [*np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4), 1.0]


def visible_from_above(m):
    """Faces a camera at or above the ground can see. The print model is a hollow shell open
    underneath, so this drops the cavity, the pillar inside it and the soles."""
    k = np.arange(96) + 0.5
    z = 1 - k / 48  # Fibonacci sphere, then keep the upper half plus a little below the horizon
    r = np.sqrt(1 - z * z)
    dirs = np.c_[r * np.cos(np.pi * (1 + 5**0.5) * k), r * np.sin(np.pi * (1 + 5**0.5) * k), z]
    dirs = dirs[dirs[:, 2] > -0.25]
    centers, normals = m.triangles_center, m.face_normals
    seen = np.zeros(len(m.faces), bool)
    for d in dirs:
        out = (normals @ d > 0.05) & ~seen
        if out.any():
            hit = m.ray.intersects_any(centers[out] + normals[out] * 1e-3, np.tile(d, (out.sum(), 1)))
            seen[np.flatnonzero(out)[~hit]] = True
    return seen


def convert(stl, name):
    m = trimesh.load(stl)
    m.merge_vertices()
    m.update_faces(visible_from_above(m))
    m.remove_unreferenced_vertices()
    v, f = fast_simplification.simplify(m.vertices, m.faces, target_count=TRIANGLES)
    m = trimesh.Trimesh(v, f)

    # The eyes (and the wink) are bumps standing 1 mm proud of the face plane at y = -8.
    c = m.triangles_center
    eyes = (np.abs(c[:, 0]) > 2.3) & (np.abs(c[:, 0]) < 6.2) & (c[:, 2] > 9.9) & (c[:, 2] < 14.6)
    eyes &= (c[:, 1] > -9.3) & (c[:, 1] < -8.2)

    # STL: mm, Z up, face toward -Y, origin between the feet. three.js: Y up, face toward +Z, 1 unit tall.
    to_three = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, HEIGHT_MM]]) / HEIGHT_MM
    to_three[3, 3] = 1
    scene = trimesh.Scene()
    for part, mask, color, rough in (("body", ~eyes, BODY, 0.55), ("eyes", eyes, EYES, 0.35)):
        sub = m.submesh([np.flatnonzero(mask)], append=True)
        sub.apply_transform(to_three)
        material = trimesh.visual.material.PBRMaterial(
            name=part, baseColorFactor=linear(color), metallicFactor=0.0, roughnessFactor=rough
        )
        sub.visual = trimesh.visual.TextureVisuals(material=material)
        scene.add_geometry(sub, node_name=part, geom_name=part)
        print(f"{name}: {part} {len(sub.faces)} triangles")

    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "raw.glb"
        raw.write_bytes(scene.export(file_type="glb", include_normals=True))
        out = OUT / f"{name}.glb"
        # Quantize + EXT_meshopt_compression; three's MeshoptDecoder reads it, no Draco.
        subprocess.run(["npx", "-y", "@gltf-transform/cli@4", "meshopt", str(raw), str(out)], check=True)
        print(f"{name}: {out.stat().st_size / 1024:.0f} KB")


src = Path(sys.argv[1] if len(sys.argv) > 1 else "/mnt/d/OneDrive/Desktop/MixoCreative/clawd")
OUT.mkdir(parents=True, exist_ok=True)
convert(src / "claude_v2.stl", "clawd")
convert(src / "claude-hi_v2.stl", "clawd-hi")
