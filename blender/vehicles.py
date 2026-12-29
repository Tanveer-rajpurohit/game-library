"""Builds the traffic of the mountain roads: a painted lorry, a hill bus, an auto-rickshaw and a jeep.

Run:  blender -b --factory-startup -P blender/vehicles.py -- <repo_root> [--preview] [--only=truck]
All original designs. Pictures (lettering, truck art) are painted at run time, see view/vehicles.ts.
"""
import sys
from pathlib import Path

exec(compile((Path(__file__).parent / "shapes.py").read_text(encoding="utf8"), "shapes.py", "exec"))

# Picture boxes: u0, v0, u1, v1
BACK, SIDE_ART, CROWN, PLATE_ = (0, 0, .5, .5), (0, .5, 1, 1), (.5, .25, 1, .5), (.5, 0, 1, .25)


def panel(c, hw, hh, box, face, mat=DECAL):
    """Flat picture: face 1 front, -1 back, 2 left, -2 right."""
    u0, v0, u1, v1 = box
    if abs(face) == 1:
        plate(c, hw, hh, box, face)
        return
    s = 1 if face > 0 else -1

    def f(a, b):
        return (c[0], c[1] + lerp(-hh, hh, b), c[2] + lerp(-hw, hw, a))
    o = grid(f, [0, 1], [0, 1], mat, uvs=lambda a, b: (lerp(u0, u1, 1 - a if s > 0 else a), lerp(v0, v1, b)))
    if o.data.polygons[0].normal.x * s < 0:
        o.data.flip_normals()


def tyre(x, r, z, w, both=True, twin=False):
    """Plain road wheel with a dished hub."""
    for sx in ((1, -1) if both else (1,)):
        prof = [(r * .55, -w), (r * .9, -w * 1.04), (r, -w * .8), (r, w * .8), (r * .9, w * 1.04), (r * .55, w)]
        revolve([(q, sx * p) for q, p in prof], TYRE, 28, (sx * x, r, z))
        fix(PARTS[-1])
        revolve([(r * .56, sx * w * .95), (r * .5, sx * w * .55), (r * .26, sx * w * .5), (r * .22, sx * w * 1.0), (.001, sx * w * 1.02)], RIM, 20, (sx * x, r, z))
        o = PARTS[-1]
        if sum(p.normal.x * p.area for p in o.data.polygons) * sx < 0:
            o.data.flip_normals()


def glass(c, h, turn=(0, 0, 0), both=False):
    rbox(c, h, min(h) * .6, GLASS, turn, both=both)


def truck():
    """Seven metres of painted steel and wood."""
    # Cab: flat face, rounded top corners, a painted crown over the glass
    rbox((0, 1.55, 2.72), (1.1, .78, .82), .16, PAINT, seg=3)
    rbox((0, 1.08, 2.8), (1.12, .34, .84), .1, SECOND, seg=3)
    rbox((0, 2.52, 2.86), (1.13, .24, .72), .16, PAINT, (4, 0, 0), seg=3)
    panel((0, 2.52, 3.62), 1.0, .19, CROWN, 1)
    glass((0, 1.86, 3.5), (.94, .3, .04), (-4, 0, 0))
    rbox((0, 1.86, 3.545), (.018, .3, .012), .004, SEAL)
    glass((1.09, 1.84, 2.86), (.02, .27, .42), both=True)
    for y in span(.98, 1.3, 6):
        rbox((0, y, 3.63), (.62, .014, .02), .006, METAL)
    rbox((0, 1.14, 3.61), (.7, .24, .02), .03, DARK)
    round_lamp(.86, 1.12, 3.63, .11)
    rbox((.86, .92, 3.62), (.1, .04, .02), .012, AMBER, both=True)
    rbox((0, .66, 3.62), (1.13, .13, .1), .05, METAL)
    for x in span(-.9, .9, 7):
        rbox((x, .66, 3.725), (.05, .1, .006), .003, SECOND)
    mirrors_ = [(1.12, 2.1, 3.42), (1.34, 2.12, 3.5), (1.36, 1.86, 3.5)]
    tube(mirrors_, .016, METAL, 6, both=True)
    rbox((1.36, 1.84, 3.48), (.03, .17, .1), .02, TRIM, both=True)
    # Black tassels against the evil eye
    for x in (-1.0, 1.0):
        tube([(x, .55, 3.7), (x * 1.01, .3, 3.72)], .022, DARK, 5)
    # Chassis and load body: planks between steel posts, both sides painted
    rbox((0, .72, -.7), (.42, .12, 2.85), .03, DARK)
    rbox((0, .98, -.92), (1.14, .06, 2.62), .02, TRIM)
    for sx in (1, -1):
        for k in range(5):
            rbox((sx * 1.12, 1.2 + k * .29, -.92), (.035, .125, 2.6), .018, SECOND if k % 2 else PAINT)
        for z in span(-3.45, 1.62, 6):
            rbox((sx * 1.165, 1.78, z), (.025, .82, .045), .012, METAL)
        panel((sx * 1.195, 1.78, -.92), 2.5, .6, SIDE_ART, 2 * sx)
    for k in range(5):
        rbox((0, 1.2 + k * .29, 1.68), (1.1, .125, .035), .018, PAINT)
    rbox((0, 1.72, -3.5), (1.12, .72, .035), .02, PAINT)
    panel((0, 1.72, -3.545), 1.04, .66, BACK, -1)
    # Load under a tarpaulin
    def tarp(u, v):
        x = lerp(-1.08, 1.08, u)
        z = lerp(-3.45, 1.6, v)
        e = 1 - max(abs(u * 2 - 1), 0) ** 6
        return (x, 2.5 + .42 * e * (1 - (abs(v * 2 - 1)) ** 8) + .05 * math.sin(v * 21 + u * 5) * e + .04 * math.sin(u * 17), z)
    grid(tarp, span(0, 1, 22), span(0, 1, 34), FLAP, flip=True)
    face_out(PARTS[-1])
    for z in span(-3, 1.2, 6):
        tube([(1.17, 2.2, z), (1.1, 2.58, z), (.6, 2.93, z), (0, 2.97, z), (-.6, 2.93, z), (-1.1, 2.58, z), (-1.17, 2.2, z)], .012, RIM, 5)
    # Back: lamps, bumper, chains, mud flaps
    rbox((.92, .93, -3.55), (.13, .07, .03), .015, RED, both=True)
    rbox((0, .66, -3.52), (1.1, .1, .06), .03, METAL)
    plate((0, .92, -3.56), .3, .075, PLATE_, -1)
    rbox((.86, .42, -3.12), (.26, .24, .008), .004, DARK, both=True)
    for z, x in ((2.72, .93), (-1.75, .9), (-2.75, .9)):
        tyre(x, .5, z, .16)
    for z in (-1.75, -2.75):
        tyre(.62, .5, z, .12)
    rbox((.82, .72, .75), (.3, .24, .5), .05, METAL, both=True)
    return 0xe08a12


def bus():
    """A hill bus: tall, upright, luggage on the roof."""
    rbox((0, 1.62, 0), (1.18, 1.12, 4.55), .16, PAINT, seg=3)
    rbox((0, 1.02, 0), (1.195, .16, 4.56), .05, SECOND, seg=2)
    glass((0, 1.95, 4.5), (1.02, .46, .07), (-3, 0, 0))
    rbox((0, 1.95, 4.58), (.02, .46, .012), .004, SEAL)
    panel((0, 2.58, 4.57), .8, .1, CROWN, 1)
    for k in range(7):
        glass((1.172, 2.0, 3.15 - k * 1.05), (.022, .33, .45), both=True)
        for y in (1.78, 1.92):
            tube([(1.21, y, 3.56 - k * 1.05), (1.21, y, 2.74 - k * 1.05)], .008, METAL, 5, both=True)
    glass((0, 2.0, -4.53), (.92, .36, .04))
    panel((0, 1.24, -4.575), .9, .22, (0, 0, .5, .22), -1)
    for sx in (1, -1):
        panel((sx * 1.2, 1.38, -.3), 3.3, .13, SIDE_ART, 2 * sx)
    rbox((0, .62, 4.55), (1.18, .13, .12), .05, TRIM)
    rbox((0, .62, -4.55), (1.18, .13, .1), .05, TRIM)
    rbox((0, 1.05, 4.56), (.5, .16, .02), .02, DARK)
    round_lamp(.82, 1.04, 4.58, .12)
    rbox((1.0, .86, 4.56), (.08, .05, .02), .01, AMBER, both=True)
    rbox((1.0, 1.05, -4.57), (.09, .17, .02), .015, RED, both=True)
    plate((0, .8, -4.58), .3, .075, PLATE_, -1)
    # Roof rack with trunks, sacks and a rolled mattress
    for z in span(-3.6, 1.8, 7):
        tube([(1.0, 2.74, z), (1.0, 2.98, z)], .014, METAL, 5, both=True)
    tube([(1.0, 2.98, -3.6), (1.0, 2.98, 1.8)], .014, METAL, 5, both=True)
    rnd = random.Random(4)
    for k in range(13):
        z = -3.3 + k * .4
        x = rnd.uniform(-.5, .5)
        h = rnd.uniform(.13, .27)
        rbox((x, 2.76 + h, z), (rnd.uniform(.25, .45), h, rnd.uniform(.16, .24)), .06, rnd.choice([SECOND, FLAP, DARK, RIM]), (0, rnd.uniform(-20, 20), 0))
    tube([(1.18, 2.3, 4.4), (1.45, 2.3, 4.62), (1.46, 2.0, 4.62)], .016, TRIM, 6, both=True)
    rbox((1.46, 1.98, 4.6), (.03, .2, .11), .02, TRIM, both=True)
    for z in (2.95, -2.7):
        tyre(1.0, .48, z, .15)
        for sx in (1, -1):
            f = lambda t, q, z=z, sx=sx: (sx * (1.19 + q), .48 + (.58) * math.sin(t), z + .58 * math.cos(t))
            grid(f, span(0, math.pi, 14), [-.2, .012], DARK)
            face_out(PARTS[-1])
    return 0xe9e6da


def auto():
    """Three wheels, one headlamp, a canvas roof."""
    b = []
    def shell(z, v):
        # Section grows from the pointed nose to the bench at the back
        t = (z + 1.3) / 2.5
        w = .62 * min(1, (1.22 - z) / .5 + .12) ** .55 if z > .2 else .62
        y0, y1 = .3, lerp(.98, .92, t) if z < .55 else lerp(.92, .72, (z - .55) / .65)
        a = v * math.pi / 2
        k = 3.2
        x = w * abs(math.cos(a)) ** (2 / k)
        y = y0 + (y1 - y0) * abs(math.sin(a)) ** (2 / k)
        return (x, y, z)
    zs = span(-1.3, 1.2, 40)
    keep = lambda z, v: not (-.42 < z < .52 and v > .28)
    grid(shell, zs, span(0, 1, 14), PAINT, keep=keep, both=True)
    for o in PARTS[-2:]:
        face_out(o)
    for z in (-1.3, 1.2):
        half = [shell(z, v) for v in span(0, 1, 14)]
        grid(lambda u, v, z=z: (shell(z, v)[0] * u, shell(z, v)[1], z), span(-1, 1, 8), span(0, 1, 14), PAINT)
        o = PARTS[-1]
        if (V(0, 0, z).y * sum(p.normal.y * p.area for p in o.data.polygons)) < 0:
            o.data.flip_normals()
    rbox((0, .36, .05), (.6, .05, .55), .02, TRIM)
    rbox((0, .66, -.5), (.56, .1, .2), .06, DARK)
    rbox((0, .95, -.68), (.56, .24, .07), .06, DARK)
    rbox((0, .62, .3), (.24, .08, .15), .05, DARK)
    # Windscreen frame and canvas roof
    glass((0, 1.2, .8), (.5, .27, .012), (-14, 0, 0))
    tube([(.56, .9, .92), (.55, 1.52, .72), (.55, 1.62, .5), (.56, 1.62, -.9), (.56, .95, -1.2)], .018, TRIM, 6, both=True)
    tube([(.55, 1.52, .72), (-.55, 1.52, .72)], .018, TRIM, 6)
    def roof(u, v):
        x = lerp(-.6, .6, u)
        e = 1 - abs(u * 2 - 1) ** 4
        if v < .72:
            return (x, 1.56 + .13 * e, lerp(.8, -.95, v / .72))
        q = (v - .72) / .28
        return (x, lerp(1.56 + .13 * e, .95, q ** 1.6), lerp(-.95, -1.24, q ** .7))
    grid(roof, span(0, 1, 14), span(0, 1, 26), SECOND)
    face_out(PARTS[-1])
    rbox((0, 1.32, -1.16), (.26, .1, .012), .02, GLASS, (12, 0, 0))
    round_lamp(0, .74, 1.215, .085, both=False)
    rbox((.3, .66, 1.12), (.05, .035, .03), .012, AMBER, (0, 20, 0), both=True)
    rbox((.46, .62, -1.31), (.06, .08, .015), .012, RED, both=True)
    panel((0, .7, -1.312), .3, .12, (0, 0, .5, .2), -1)
    rbox((0, .34, -1.3), (.55, .05, .04), .02, TRIM)
    tyre(.54, .22, -.88, .055)
    revolve([(.12, -.05), (.2, -.052), (.22, -.04), (.22, .04), (.2, .052), (.12, .05)], TYRE, 24, (0, .22, .98))
    fix(PARTS[-1])
    rbox((0, .5, 1.0), (.09, .03, .2), .025, PAINT)
    tube([(.5, 1.25, .78), (.68, 1.28, .84)], .01, TRIM, 5, both=True)
    rbox((.72, 1.27, .84), (.05, .07, .012), .012, TRIM, both=True)
    return 0xe8b90a


def jeep():
    """Square four-by-four with a spare wheel on the door."""
    b = Body(dict(z0=-1.9, z1=1.9, crease=.8, shoulder=.05, round=.12, crown=.02,
                  top=[(-1.9, 1.08), (.5, 1.08), (1.2, 1.05), (1.9, 1.0)],
                  wide=[(-1.9, .78), (0, .8), (1.9, .76)], sill=[(-1.9, .46), (0, .4), (1.9, .46)]))
    b.build()
    c = Cabin(dict(base=(.72, -1.88, .765, 1.06), roof=(.42, -1.8, .7, 1.78), dome=.03, bow=.05, rbow=.02))
    c.build()
    for z in (FRONT, REAR):
        arch(b, z, .86, .13, square=.5, mat=TRIM)
    c.pane(0, .94, .1, .9, r=.1)
    c.pane(4.09, 5, .2, .88, r=.12)
    c.pane(2.05, 2.42, .1, .88, r=.1)
    c.pane(2.48, 2.76, .1, .88, r=.1)
    c.pane(2.8, 2.96, .1, .88, r=.12)
    for x in span(-.36, .36, 6):
        rbox((x, .82, 1.93), (.035, .13, .02), .012, DARK)
    round_lamp(.58, .84, 1.935, .1)
    rbox((0, .52, 1.96), (.8, .09, .09), .03, TRIM)
    rbox((0, .52, -1.96), (.8, .09, .08), .03, TRIM)
    rbox((.68, .84, -1.93), (.05, .12, .02), .012, RED, both=True)
    plate((.42, .72, -1.945), .2, .06, PLATE_, -1)
    n = len(PARTS)
    tyre(0, .33, 0, .1, both=False)
    for o in PARTS[n:]:
        for v in o.data.vertices:
            # Lay the spare wheel flat against the back door
            x, y, z = v.co.x, v.co.z - .33, -v.co.y
            v.co = V(z - .1, y + 1.05, -2.0 - x)
        o.data.update()
        fix(o)
    for z in (FRONT, REAR):
        tyre(.76, .36, z, .115)
    b.line([(.62, .12), (.62, .56)])
    b.line([(-.36, .12), (-.36, .56)])
    mirrors(c, mat=TRIM)
    tube([(.62, 1.86, -1.5), (.62, 1.86, .2)], .012, TRIM, 5, both=True)
    for z in span(-1.4, .1, 4):
        tube([(.62, 1.86, z), (-.62, 1.86, z)], .009, TRIM, 5)
    rbox((0, 1.94, -.75), (.42, .08, .36), .05, SECOND)
    return 0x7a1f16


LOOKUP = {PAINT: None, TRIM: (.03, .03, .032, .5, 0), GLASS: (.01, .012, .014, .05, 0), RED: (.5, .01, .008, .2, 0), WHITE: (.85, .87, .9, .1, 0), AMBER: (.9, .3, .02, .2, 0),
          METAL: (.6, .6, .62, .3, 1), TYRE: (.015, .015, .016, .9, 0), RIM: (.6, .5, .3, .5, 0), DECAL: (.9, .85, .3, .5, 0), DARK: (.01, .01, .011, .9, 0),
          FLAP: (.12, .16, .1, .8, 0), DISC: (.3, .3, .3, .4, 1), SEAL: (.01, .01, .01, .4, 0), SECOND: (.1, .25, .5, .5, 0)}


def look(name, body, paint):
    scene = bpy.context.scene
    for k in range(15):
        m = bpy.data.materials.new(f"m{k}")
        m.use_nodes = True
        p = m.node_tree.nodes["Principled BSDF"]
        r, g, bl, ro, me = LOOKUP[k] or (*[((paint >> s & 255) / 255) ** 2.2 for s in (16, 8, 0)], .35, 0)
        p.inputs["Base Color"].default_value = (r, g, bl, 1)
        p.inputs["Roughness"].default_value = ro
        p.inputs["Metallic"].default_value = me
        body.data.materials.append(m)
    col = body.data.color_attributes["Color"]
    for poly in body.data.polygons:
        poly.material_index = round(col.data[poly.loop_indices[0]].color[0] * 16)
    bpy.ops.mesh.primitive_plane_add(size=80)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 4, (math.radians(50), 0, math.radians(35))
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.6, .7, .85, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = 16, True
    scene.render.resolution_x, scene.render.resolution_y = 640, 420
    d = max(body.dimensions) * 1.35
    for tag, at in (("back", (.62, .5, -.95)), ("front", (.75, .4, .9))):
        cam.location = V(*(q * d for q in at))
        cam.rotation_euler = (V(0, body.dimensions.z * .45, 0) - cam.location).to_track_quat("-Z", "Y").to_euler()
        (ROOT / "test-results").mkdir(exist_ok=True)
        scene.render.filepath = str(ROOT / "test-results" / f"{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)


for build in (truck, bus, auto, jeep):
    name = build.__name__
    if ONLY and ONLY != name:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS = []
    paint = build()
    body = join("body")
    tris = bake(body, True)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.car"
    pack((body,), path)
    print(f"BUILT {name}: {tris} triangles, {path.stat().st_size // 1024} KB")
    if PREVIEW:
        look(name, body, paint)
