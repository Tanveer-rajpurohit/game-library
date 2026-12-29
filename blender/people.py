"""Turns Microsoft Rocketbox people, animals and motion clips (MIT) into small files for the games.

Run:  blender -b --factory-startup -P blender/people.py -- <rocketbox files dir> <out dir> body|animal|clip name=path ...
Axes out: x left, y up, z forward, metres, feet at y = 0. Every bone rests with no rotation; a pose is
"how far each bone has turned from the standing pose", so any clip fits any person.
"""
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, KIND = Path(args[0]), Path(args[1]), args[2]
JOBS = [a.split("=", 1) for a in args[3:]]

SIDE = lambda s: [f"{s} Clavicle", f"{s} UpperArm", f"{s} Forearm", f"{s} Hand", f"{s} Finger0", f"{s} Finger2", f"{s} Finger21"]
LEG = lambda s: [f"{s} Thigh", f"{s} Calf", f"{s} Foot", f"{s} Toe0"]
HUMAN = ["Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head", *SIDE("L"), *SIDE("R"), *LEG("L"), *LEG("R")]


def short(name):
    return name.split(" ", 1)[1] if " " in name else name


def merged(name):
    """Which kept bone a detailed one belongs to."""
    n = short(name)
    if n in HUMAN:
        return n
    for s in ("L", "R"):
        if n.startswith(f"{s} Finger"):
            d = n[len(s) + 7:]
            return f"{s} Finger0" if d[0] == "0" else f"{s} Finger2" if len(d) == 1 else f"{s} Finger21"
    return None


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path))
    return next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")


# Blender (z up) to game (y up, facing +z, left is +x)
def turn(front):
    """Rotation that brings the model's front to +z."""
    a = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
    f = a @ front
    return Matrix.Rotation(-math.atan2(f.x, f.z), 3, "Y") @ a


def facing(world, L, R):
    """Front from the hips: left cross up."""
    left = (world[L] - world[R]).normalized()
    return left.cross(Vector((0, 0, 1))).normalized()


def wide(a):
    last, low, high = 0, bytearray(), bytearray()
    for v in a:
        d = ((v - last + 32768) & 65535) - 32768
        last = v
        z = d << 1 if d >= 0 else (-d << 1) - 1
        low.append(z & 255)
        high.append(z >> 8)
    return bytes(low + high)


def narrow(a):
    last, out = 0, bytearray()
    for v in a:
        out.append((v - last) & 255)
        last = v
    return bytes(out)


def write(path, head, blobs):
    h = json.dumps(head, separators=(",", ":")).encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(struct.pack("<I", len(h)) + h + b"".join(blobs), 9, mtime=0))
    print("WROTE", path.name, path.stat().st_size // 1024, "KB", {k: v for k, v in head.items() if isinstance(v, (int, float, str))})


def rests(arm, keep, name_of):
    """Rest place of each kept bone in game axes, with the front found from the hips."""
    pos = {}
    for b in arm.data.bones:
        n = name_of(b.name)
        if n and n not in pos and short(b.name) == n:
            pos[n] = arm.matrix_world @ b.head_local
    f = facing(pos, "L Thigh", "R Thigh")
    return pos, turn(f)


def body(name, path, animal):
    arm = load(path)
    if animal:
        kept = [short(b.name) for b in arm.data.bones if not any(x in b.name for x in ("Xtra", "Finger", "Toe"))]
        up = {}
        for b in arm.data.bones:
            p = b
            while short(p.name) not in kept:
                p = p.parent
            up[b.name] = short(p.name)
        name_of = lambda n: up[n]
    else:
        kept, name_of = HUMAN, merged
    pos, T = rests(arm, kept, name_of)
    parents = []
    for k in kept:
        b = next(x for x in arm.data.bones if short(x.name) == k).parent
        while b and name_of(b.name) not in kept:
            b = b.parent
        parents.append(kept.index(name_of(b.name)) if b else -1)
    me = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    rest = {k: T @ pos[k] for k in kept}
    data = me.data
    data.calc_loop_triangles()
    W = T @ me.matrix_world.to_3x3()
    o = T @ me.matrix_world.translation
    co = [W @ v.co + o for v in data.vertices]
    floor = min(c.y for c in co)
    mid = (rest["L Thigh"] + rest["R Thigh"]) / 2
    move = Vector((-mid.x, -floor, -mid.z))
    co = [c + move for c in co]
    rest = {k: v + move for k, v in rest.items()}
    groups = {g.index: g.name for g in me.vertex_groups}
    skin = []
    for v in data.vertices:
        w = {}
        for g in v.groups:
            n = name_of(groups[g.group]) if groups[g.group] in arm.data.bones else None
            k = kept.index(n if n in kept else "Head")
            w[k] = w.get(k, 0) + g.weight
        top = sorted(w.items(), key=lambda x: -x[1])[:4] or [(0, 1)]
        s = sum(x[1] for x in top) or 1
        q = [round(x[1] / s * 255) for x in top]
        q[0] += 255 - sum(q)
        skin.append(([x[0] for x in top] + [0] * 4, q + [0] * 4))
    lo = Vector([min(c[i] for c in co) for i in range(3)])
    size = max(max(c[i] for c in co) - lo[i] for i in range(3))
    uv, nor, mats = data.uv_layers.active.data, data.corner_normals, len(data.materials)
    seen, idx, cols = {}, [], [[] for _ in range(3 + 3 + 2 + 4 + 4)]
    N = W.to_3x3().normalized()
    for t in data.loop_triangles:
        for li in t.loops:
            vi = data.loops[li].vertex_index
            u = uv[li].uv
            # Materials sit side by side in one picture
            x = (t.material_index + min(1, max(0, u.x % 1 if not 0 <= u.x <= 1 else u.x))) / mats
            y = u.y % 1 if not 0 <= u.y <= 1 else u.y
            n = (N @ nor[li].vector).normalized()
            key = (vi, round(x * 65535), round(y * 65535), *(max(-127, min(127, round(c * 127))) for c in n))
            if key not in seen:
                seen[key] = len(seen)
                for i in range(3):
                    cols[i].append(round((co[vi][i] - lo[i]) / size * 65535))
                    cols[3 + i].append(key[3 + i])
                cols[6].append(key[1])
                cols[7].append(key[2])
                for i in range(4):
                    cols[8 + i].append(skin[vi][0][i])
                    cols[12 + i].append(skin[vi][1][i])
            idx.append(seen[key])
    head = dict(kind="body", name=name, bones=kept, parents=parents, rest=[[round(c, 4) for c in rest[k]] for k in kept],
                base=list(lo), size=size, corners=len(seen), index=len(idx), pictures=mats, height=round(max(c.y for c in co), 3),
                materials=[m.name for m in data.materials])
    write(OUT / f"{name}.body", head, [wide(c) for c in cols[:3]] + [narrow(c) for c in cols[3:6]] + [wide(c) for c in cols[6:8]]
          + [narrow(c) for c in cols[8:]] + [wide(idx)])


def clip(name, path, ref):
    """How far every bone is turned from standing, 15 times a second."""
    arm = load(ref)
    pos, T = rests(arm, HUMAN, merged)
    q0 = {}
    for b in arm.data.bones:
        if short(b.name) in HUMAN:
            q0[short(b.name)] = (T @ (arm.matrix_world @ b.matrix_local).to_3x3().normalized()).to_quaternion()
    hip0 = (T @ pos["Pelvis"]).y - min((T @ pos["L Foot"]).y, (T @ pos["R Foot"]).y)
    arm = load(path)
    a, b = (int(v) for v in arm.animation_data.action.frame_range)
    scene = bpy.context.scene
    pb = {short(p.name): p for p in arm.pose.bones if short(p.name) in HUMAN}
    scene.frame_set(a)
    now = {k: arm.matrix_world @ p.head for k, p in pb.items()}
    T2 = turn(facing(now, "L Thigh", "R Thigh"))
    rows, hips = [], []
    for f in range(a, b + 1, 2):
        scene.frame_set(f)
        row = []
        for k in HUMAN:
            q = (T2 @ (arm.matrix_world @ pb[k].matrix).to_3x3().normalized()).to_quaternion() @ q0[k].inverted()
            if q.w < 0:
                q = -q
            row.append([max(-32767, min(32767, round(c * 32767))) for c in (q.x, q.y, q.z, q.w)])
        rows.append(row)
        feet = min((T2 @ (arm.matrix_world @ pb[x].head)).y for x in ("L Foot", "R Foot"))
        h = T2 @ (arm.matrix_world @ pb["Pelvis"].head)
        hips.append((h.x, h.y - feet, h.z))
    x0, z0 = hips[0][0], hips[0][2]
    cols = [[rows[f][k][c] & 65535 for f in range(len(rows))] for k in range(len(HUMAN)) for c in range(4)]
    cols += [[round((h[i] - (x0 if i == 0 else z0 if i == 2 else 0)) * 4000) & 65535 for h in hips] for i in range(3)]
    write(OUT / f"{name}.clip", dict(kind="clip", name=name, frames=len(rows), rate=15, hip=round(hip0, 4)), [wide(c) for c in cols])


for name, path in JOBS:
    if KIND == "clip":
        clip(name, SRC / path, next(SRC.glob("Assets/Avatars/Adults/Male_Adult_17/Export/Male_Adult_17.fbx")))
    else:
        body(name, SRC / path, KIND == "animal")
