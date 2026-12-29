"""Builds the ships of Loose Cannons: a sloop, a brig and a galleon, from one set of rules.

Run:  blender -b --factory-startup -P blender/ships.py -- <repo_root> [--preview] [--only=brig]
Origin: middle of the ship at the waterline, bow towards +z, left is +x. Sails are made at run time.
The numbers in CLASSES are repeated in games/pirates/sim/ships.ts.
"""
import sys
from pathlib import Path

exec(compile((Path(__file__).parent / "shapes.py").read_text(encoding="utf8"), "shapes.py", "exec"))
HULL, PLANK, WALE, IRON, GOLD, ROPE, LIT, STRIPE = PAINT, RIM, TRIM, METAL, AMBER, SEAL, GLASS, SECOND

# length, beam, draft, main deck height, rail height, quarterdeck rise, share of length under it, guns a side, masts (t, height)
CLASSES = dict(
    sloop=dict(L=20, B=6.2, D=1.7, deck=1.6, rail=.95, rise=.9, aft=.26, guns=4, masts=[(.56, 19)]),
    brig=dict(L=30, B=8.6, D=2.6, deck=2.5, rail=1.1, rise=1.9, aft=.27, guns=8, masts=[(.7, 23), (.4, 25)]),
    galleon=dict(L=42, B=11.6, D=3.6, deck=3.9, rail=1.2, rise=2.5, aft=.28, guns=13, masts=[(.77, 27), (.5, 31), (.23, 22)]),
)


def smooth(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Hull:
    def __init__(s, c):
        s.__dict__.update(c)
        s.top = s.deck + s.rail

    def plan(s, t):
        return lerp(.76, 1, smooth(0, .42, t)) if t < .5 else max(0.0, 1 - ((t - .5) / .5) ** 2.7) ** .85

    def rail_y(s, t):
        """Top of the side: steps up over the quarterdeck, sweeps up a little at the bow."""
        return s.top + s.rise * (1 - smooth(s.aft - .012, s.aft + .012, t)) + .55 * smooth(.72, 1, t) * s.rail

    def width(s, t, y):
        v = max(0, min(1, (y + s.D) / (s.deck + s.D)))
        # Finer below the water at both ends
        full = .28 + .5 * (1 - abs(t - .48) * 1.9) if y < 0 else .5
        body = (1 - (1 - v) ** (1.5 + 2.2 * max(.1, full))) ** .62
        tumble = 1 - .07 * smooth(s.deck * .4, s.top + s.rise, y)
        return s.B / 2 * s.plan(t) * body * tumble

    def z(s, t, y):
        rake = smooth(.8, 1, t) * max(0, y + s.D) * .34 - (1 - smooth(0, .1, t)) * max(0, y) * .12
        return -s.L / 2 + s.L * t + rake

    def at(s, t, y, out=0.0):
        return (s.width(t, y) + out, y, s.z(t, y))


def cannon(x, y, z, side, size=1.0, wheels=True):
    prof = [(.001, -.55), (.07, -.56), (.09, -.5), (.13, -.46), (.135, -.3), (.115, .1), (.1, .7), (.13, .74), (.12, .82), (.07, .82), (.065, .5)]
    revolve([(r * size, side * p * size * 1.15) for r, p in prof], IRON, 11, (x, y, z))
    face_out(PARTS[-1])
    if wheels:
        rbox((x - side * .12 * size, y - .16 * size, z), (.42 * size, .07 * size, .17 * size), .02, WALE)
        for dx in (-.3, .22):
            for dz in (-.2, .2):
                revolve([(.001, -.03), (.1 * size, -.03), (.1 * size, .03), (.001, .03)], WALE, 10, (x + dx * size, y - .28 * size, z + dz * size))
                o = PARTS[-1]
                for v in o.data.vertices:
                    # Wheels turn along the ship's side
                    p = v.co - V(x + dx * size, y - .28 * size, z + dz * size)
                    v.co = V(x + dx * size, y - .28 * size, z + dz * size) + Vector((p.x, p.y, p.z))
                face_out(o)


def build(name):
    c = CLASSES[name]
    h = Hull(c)
    L, B, deck, top = h.L, h.B, h.deck, h.top
    ts = [k / 46 for k in range(47)]
    # Outer planking, then the side above the deck with its inner face and a cap
    vs = span(0, 1, 16)
    skin = lambda t, v: h.at(t, lerp(-h.D, h.rail_y(t), v))
    grid(skin, ts, vs, HULL, both=True, angle=50)
    inner = lambda t, v: h.at(t, lerp(deck + (h.rise if t < h.aft else 0) - .1, h.rail_y(t), v), -.16)
    grid(inner, ts[:-1], [0, .5, 1], WALE, both=True)
    sweep([h.at(t, h.rail_y(t), -.08) for t in ts], [(-.13, -.05), (.13, -.05), (.13, .05), (-.13, .05)], WALE, both=True)
    # Rubbing strakes and the painted band the guns look out of
    for y, r in ((.25, .07), (deck * .52, .06), (deck + .06, .07)):
        tube([h.at(t, y, .03) for t in ts], r, WALE, 6, both=True)
    grid(lambda t, v: h.at(t, lerp(deck * .56, deck - .02, v), .025), ts[1:-2], [0, 1], STRIPE, both=True, angle=60)
    # Stem, keel and rudder
    tube([(0, y, h.z(1, y) + .05) for y in span(-h.D, h.rail_y(1) + .25, 9)], .15, WALE, 8)
    rbox((0, -h.D * .5, h.z(0, 0) - .28), (.09, h.D * .62 + .5, .34), .05, WALE)
    # Stern: flat, with a row of lit windows and gold round them
    back = lambda u, v: (u * h.width(0, lerp(-h.D, h.rail_y(0), v)), lerp(-h.D, h.rail_y(0), v), h.z(0, lerp(-h.D, h.rail_y(0), v)))
    grid(back, span(-1, 1, 13), vs, HULL)
    rows = [(deck + h.rise * .42, 5 if B > 7 else 3)] + ([(deck - .9, 5)] if name == "galleon" else [])
    for y, n in rows:
        w = h.width(0, y) * .84
        for k in range(n):
            x = lerp(-w, w, (k + .5) / n)
            zz = h.z(0, y) - .03
            hw = w / n * .74
            hh = .3 + h.rise * .13
            rbox((x, y, zz), (hw, hh, .05), .03, LIT)
            for a in (-1, 1):
                rbox((x + a * hw, y, zz - .03), (.05, hh + .08, .06), .02, GOLD)
            for a in (-1, 0, 1):
                rbox((x, y + a * hh, zz - .03), (hw + .05, .045 if a else .02, .06), .015, GOLD)
            rbox((x, y, zz - .05), (.02, hh, .03), .008, GOLD)
        rbox((0, y - hh - .2, zz - .1), (w * 1.12, .09, .2), .04, GOLD)
    rbox((0, h.rail_y(0) + .12, h.z(0, h.rail_y(0)) - .02), (h.width(0, h.rail_y(0)) * 1.04, .12, .12), .05, GOLD)
    for x in ((0,) if name == "sloop" else (-1, 0, 1)):
        x *= B * .3
        zz, y = h.z(0, top + h.rise) - .15, h.rail_y(0) + .15
        tube([(x, y, zz + .1), (x, y + .5, zz - .1)], .035, IRON, 6)
        rbox((x, y + .82, zz - .1), (.17, .26, .17), .05, LIT)
        rbox((x, y + 1.12, zz - .1), (.21, .05, .21), .03, GOLD)
        rbox((x, y + .54, zz - .1), (.21, .04, .21), .02, GOLD)
    # Decks: main, then the raised one at the stern with a cabin front, door and two ladders
    main = [t for t in ts if t >= h.aft - .001] + [1]
    grid(lambda t, u: (u * max(.01, h.width(min(t, .995), deck) - .1), deck, h.z(min(t, .985), deck)), [h.aft, *main], span(-1, 1, 7), PLANK)
    up = deck + h.rise
    aft = [t for t in ts if t < h.aft] + [h.aft]
    grid(lambda t, u: (u * (h.width(t, up) - .1), up, h.z(t, up)), aft, span(-1, 1, 7), PLANK)
    for o in PARTS[-2:]:
        face_out(o)
        if sum(p.normal.z * p.area for p in o.data.polygons) < 0:
            o.data.flip_normals()
    za = h.z(h.aft, deck)
    wa = h.width(h.aft, deck) - .1
    rbox((0, deck + h.rise / 2, za), (wa, h.rise / 2 + .04, .07), .02, HULL)
    rbox((0, up + .02, za + .06), (wa, .07, .1), .03, GOLD)
    if h.rise > 1.5:
        rbox((0, deck + .92, za + .06), (.46, .92, .06), .03, WALE)
        for x in (-1, 1):
            rbox((x * wa * .52, deck + 1.05, za + .06), (.36, .36, .05), .02, LIT)
            rbox((x * wa * .52, deck + 1.05, za + .1), (.02, .36, .02), .006, WALE)
    # A rail along the front edge of the raised deck, open at the ladders
    for x in span(-wa * .62, wa * .62, 9):
        tube([(x, up, za), (x, up + .85, za)], .035, WALE, 6)
    rbox((0, up + .88, za), (wa * .64, .05, .07), .03, WALE)
    n = max(3, round(h.rise / .3))
    for x in (-1, 1):
        for k in range(n):
            f = (k + .5) / n
            rbox((x * wa * .82, deck + h.rise * f, za + (1 - f) * h.rise * .75 + .05), (wa * .14, .035, .15), .01, PLANK)
        for q in (-1, 1):
            tube([(x * wa * .82 + q * wa * .14, deck, za + h.rise * .75 + .15), (x * wa * .82 + q * wa * .14, up, za)], .05, WALE, 6)
    # Guns: a barrel through each port with its lid up, and the carriage behind it on deck
    a, b = h.aft + .035, .86
    for k in range(h.guns):
        t = lerp(a, b, (k + .5) / h.guns)
        low = name == "galleon" and k % 2
        y = deck * .78 if name == "galleon" else deck + .42
        z = h.z(t, y)
        x = h.width(t, y)
        for s in (1, -1):
            rbox((s * (x + .01), y, z), (.05, .3, .32), .02, DARK)
            rbox((s * (x + .2), y + .42, z), (.2, .03, .32), .02, STRIPE, (0, 0, s * -24))
            if name == "galleon":
                cannon(s * (x + .1), y, z, s, 1.15, wheels=False)
                if not low:
                    yy = deck + .46
                    cannon(s * (h.width(t, yy) - .5), yy, z, s, 1.05)
            else:
                cannon(s * (x - .35), y, z, s, 1.05 if name == "brig" else .85)
    # Masts, yards, tops and the bowsprit
    for i, (t, high) in enumerate(h.masts):
        z = -L / 2 + L * t
        base = up if t < h.aft else deck
        r = .13 + high * .0085
        path = [(0, base - .3, z), (0, base + high * .5, z - .12), (0, base + high, z - .3)]
        sweep(path, [(math.cos(q / 12 * math.tau) * r, math.sin(q / 12 * math.tau) * r) for q in range(12)], WALE, scale=[1, .8, .42])
        for f in (.4, .41, .62):
            rbox((0, base + high * f, z - .1), (r * 1.25, .09, r * 1.25), .05, IRON)
        ty = base + high * .56
        revolve([(.001, -.06), (B * .13, -.06), (B * .15, .04), (.001, .04)], WALE, 18, (0, 0, 0))
        o = PARTS[-1]
        for v in o.data.vertices:
            x_, y_, z_ = v.co.x, v.co.z, -v.co.y
            v.co = V(y_, ty + x_, z - .12 + z_)
        o.data.update()
        fix(o)
        for f, w in ((.3, .98), (.53, .84), (.76, .62), (.94, .42)):
            yy, half = base + high * f, B * .78 * w * (1 if high > 20 else .92)
            yard = [(x, yy, z + .28) for x in span(-half, half, 7)]
            sweep(yard, [(math.cos(q / 8 * math.tau) * .11, math.sin(q / 8 * math.tau) * .11) for q in range(8)], WALE, scale=None)
        # Shrouds with ladder ropes, from the rail up to the top
        hw = h.width(t, top)
        for s in (1, -1):
            feet = [(s * (h.width(t + d, h.rail_y(t)) + .05), h.rail_y(t) - .1, z + d * L) for d in (-1.5 / L, -.5 / L, .5 / L, 1.5 / L)]
            head = (s * .16, ty, z - .12)
            for p in feet:
                tube([p, head], .022, ROPE, 4)
            for k in range(1, 15):
                f = k / 15.5
                tube([mix(feet[0], head, f), mix(feet[3], head, f)], .012, ROPE, 3)
        tip = (0, base + high * .97, z - .3)
        if i == 0:
            nose = (0, h.rail_y(1) + L * .075, h.z(1, h.rail_y(1)) + L * .15)
            tube([(0, h.rail_y(1) - .3, h.z(1, h.rail_y(1)) - L * .08), nose], .2 if name != "sloop" else .14, WALE, 10)
            for f, q in ((.97, 1), (.6, .72), (.6, .45)):
                tube([(0, base + high * f, z - .2), mix((0, h.rail_y(1), h.z(1, h.rail_y(1))), nose, q)], .02, ROPE, 4)
        else:
            t0, h0 = h.masts[i - 1]
            tube([tip, (0, deck + h0 * .56, -L / 2 + L * t0)], .018, ROPE, 4)
        if i == len(h.masts) - 1:
            tube([tip, (0, h.rail_y(0), h.z(0, top))], .018, ROPE, 4)
    # A lion-ish figurehead: a curled gold scroll with a face
    zf = h.z(1, h.rail_y(1) - .5) + .25
    for k in range(9):
        f = k / 8
        q = f * 4.2
        rr = lerp(.42, .12, f)
        rbox((0, h.rail_y(1) - .35 + math.sin(q) * rr * .9, zf + .2 + math.cos(q) * rr), (.13, .1, .12), .06, GOLD, (math.degrees(-q), 0, 0))
    # Wheel, compass box, hatches, capstan, barrels, ropes, a boat
    zw = -L / 2 + L * h.aft * .56
    for a in range(10):
        q = a / 10 * math.tau
        tube([(math.cos(q) * .1, up + 1.02 + math.sin(q) * .1, zw), (math.cos(q) * .66, up + 1.02 + math.sin(q) * .66, zw)], .022, WALE, 5)
    tube([(math.cos(q / 24 * math.tau) * .5, up + 1.02 + math.sin(q / 24 * math.tau) * .5, zw) for q in range(25)], .035, WALE, 6)
    rbox((0, up + .5, zw + .22), (.12, .52, .12), .04, WALE)
    hatch = [(.5, 1.0)] if name == "sloop" else [(.56, 1.2), (.82, .8)]
    if name == "sloop":
        hatch = [(.4, .8)]
    for t, s in hatch:
        z = -L / 2 + L * t
        rbox((0, deck + .1, z), (s, .12, s * .8), .04, WALE)
        rbox((0, deck + .19, z), (s * .86, .04, s * .66), .01, DARK)
        for k in span(-1, 1, 7):
            rbox((k * s * .8, deck + .23, z), (.03, .03, s * .66), .008, PLANK)
            rbox((0, deck + .23, z + k * s * .6), (s * .84, .025, .03), .008, PLANK)
    rnd = random.Random(len(name))
    for k in range(5 if name == "sloop" else 9):
        t = rnd.choice([h.aft + .03, .9, .88, h.aft + .05, h.masts[0][0] + .06])
        s = rnd.choice([1, -1])
        x = s * (h.width(t, deck) - .75 - rnd.random() * .5)
        z = -L / 2 + L * t + rnd.uniform(-.5, .5)
        prof = [(.001, 0), (.24, 0), (.3, .2), (.31, .4), (.3, .6), (.24, .8), (.001, .8)]
        revolve(prof, PLANK, 14, (0, 0, 0))
        o = PARTS[-1]
        for v in o.data.vertices:
            p = (v.co.x, v.co.z, -v.co.y)
            v.co = V(x + p[1], deck + p[0], z + p[2])
        o.data.update()
        face_out(o)
        for yb in (.18, .6):
            tube([(x + math.cos(q / 14 * math.tau) * .305, deck + yb, z + math.sin(q / 14 * math.tau) * .305) for q in range(15)], .022, IRON, 4)
    for s in (1, -1):
        zz = h.z(.93, deck)
        tube([(s * (h.width(.93, deck) + .25), deck + .9, zz), (s * (h.width(.93, deck) + .3), deck - .5, zz)], .07, IRON, 7)
        tube([(s * (h.width(.93, deck) + .3), deck - .3, zz - .5), (s * (h.width(.93, deck) + .3), deck - .62, zz), (s * (h.width(.93, deck) + .3), deck - .3, zz + .5)], .06, IRON, 7)


COL = {HULL: (.2, .1, .045), PLANK: (.5, .34, .18), WALE: (.09, .05, .03), IRON: (.03, .03, .035), GOLD: (.8, .5, .1), ROPE: (.12, .09, .05), LIT: (1, .6, .2), STRIPE: (.5, .06, .04), DARK: (.01, .01, .01)}


def look(name, body):
    scene = bpy.context.scene
    for k in range(15):
        m = bpy.data.materials.new(f"m{k}")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*COL.get(k, (1, 0, 1)), 1)
        body.data.materials.append(m)
    col = body.data.color_attributes["Color"]
    for poly in body.data.polygons:
        poly.material_index = round(col.data[poly.loop_indices[0]].color[0] * 16)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 4, (math.radians(50), 0, math.radians(35))
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.6, .7, .85, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.clip_end = 500
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = 12, True
    scene.render.resolution_x, scene.render.resolution_y = 760, 620
    L = CLASSES[name]["L"]
    for tag, at, aim in (("back", (.7, .5, -.95), .22), ("deck", (.32, .62, .38), .12)):
        cam.location = V(*(q * L * 1.15 for q in at))
        cam.rotation_euler = (V(0, L * aim, 0) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(ROOT / "test-results" / f"{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)


for name in CLASSES:
    if ONLY and ONLY != name:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS = []
    # The biggest ship would not fit in one file with soft bevels on every small block.
    if name == "galleon":
        rbox.__defaults__ = (*rbox.__defaults__[:-1], 1)
    build(name)
    body = join("body")
    tris = bake(body, False)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.car"
    pack((body,), path)
    print(f"BUILT {name}: {tris} triangles, {path.stat().st_size // 1024} KB")
    if PREVIEW:
        look(name, body)
