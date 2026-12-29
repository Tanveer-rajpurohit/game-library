"""Shape helpers for vehicles, shared with the rally cars of Opposite Lock.


Written in the game's axes: x left, y up, z forward, metres, ground at y = 0, halfway between
the axles roughly at z = 0. V() turns that into Blender axes, and pack() turns it back.
Vertex colour: red is the material number / 16, green is baked shade, blue is a free random value.
Every design is original; none copies a real maker's car.
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
ROOT = Path(args[0]).resolve()
PREVIEW = "--preview" in args
ONLY = next((a.split("=")[1] for a in args if a.startswith("--only=")), None)
OUT = ROOT / "engine" / "vehicles"

PAINT, TRIM, GLASS, RED, WHITE, AMBER, METAL, TYRE, RIM, DECAL, DARK, FLAP, DISC, SEAL, SECOND = range(15)
FRONT, REAR, TRACK, WHEEL_R = 1.27, -1.23, .78, .33


def V(x, y, z):
    return Vector((x, -z, y))


def lerp(a, b, t):
    return a + (b - a) * t


def mix(p, q, t):
    return tuple(lerp(a, b, t) for a, b in zip(p, q))


def curve(points):
    """Smooth curve through (z, value) points that never overshoots them."""
    pts = sorted(points)
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = next(k for k in range(n - 1) if x <= xs[k + 1])
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h * m[i]
                + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h * m[i + 1])
    return f


PARTS = []


def mesh(verts, faces, mat, uvs=None, angle=35, flip=False):
    """verts in game axes; mat is a number or one per face."""
    me = bpy.data.meshes.new("part")
    me.from_pydata([V(*v) for v in verts], [], [f[::-1] for f in faces] if flip else faces)
    uv = me.uv_layers.new(name="UVMap")
    col = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for k, poly in enumerate(me.polygons):
        poly.use_smooth = True
        m = mat[k] if isinstance(mat, list) else mat
        for li in poly.loop_indices:
            col.data[li].color = (m / 16, 1, 0, 1)
            if uvs:
                uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.set_sharp_from_angle(angle=math.radians(angle))
    o = bpy.data.objects.new("part", me)
    bpy.context.scene.collection.objects.link(o)
    PARTS.append(o)
    return o


def grid(f, us, vs, mat, uvs=None, keep=None, angle=35, flip=False, both=False):
    """Sheet from f(u, v). keep(u, v) drops faces."""
    verts = [f(u, v) for v in vs for u in us]
    uv = [uvs(u, v) for v in vs for u in us] if uvs else None
    n = len(us)
    faces = []
    for j in range(len(vs) - 1):
        for i in range(n - 1):
            if keep and not keep((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2):
                continue
            faces.append((j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i))
    o = mesh(verts, faces, mat, uv, angle, flip)
    if both:
        mesh([(-x, y, z) for x, y, z in verts], faces, mat, uv, angle, not flip)
    return o


def span(a, b, n):
    return [lerp(a, b, i / n) for i in range(n + 1)]


def rbox(c, h, r, mat, turn=(0, 0, 0), both=False, seg=2):
    """Rounded box: centre, half sizes, edge radius, optional tilt in degrees about x, y, z."""
    for sx in ((1, -1) if both else (1,)):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2)
        for v in bm.verts:
            v.co = Vector((v.co.x * h[0], v.co.y * h[1], v.co.z * h[2]))
        if r > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=.5, affect="EDGES")
        from mathutils import Euler
        e = Euler([math.radians(a) for a in turn]).to_matrix()
        vs = [e @ v.co for v in bm.verts]
        bm.verts.index_update()
        fs = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        # Game axes are right-handed, as is Blender's cube, so faces keep their direction.
        mesh([(sx * (c[0] + v.x), c[1] + v.y, c[2] + v.z) for v in vs], fs, mat, angle=30, flip=sx < 0)


def sweep(path, prof, mat, both=False, caps=True, angle=35, scale=None):
    """Pulls a closed profile (out, up) along a path; out is to the right-hand side of travel, level."""
    n, m = len(path), len(prof)
    verts = []
    for i, p in enumerate(path):
        a, b = path[max(0, i - 1)], path[min(n - 1, i + 1)]
        d = Vector((b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalized()
        out = Vector((-d.z, 0, d.x))
        out = out.normalized() if out.length > 1e-4 else Vector((1, 0, 0))
        up = d.cross(out) * -1
        if up.y < 0:
            up = -up
        k = scale[i] if scale else 1
        # Keep the width true round corners.
        if 0 < i < n - 1:
            d0 = Vector([p[q] - a[q] for q in range(3)]).normalized()
            c = max(.5, d0.dot(d))
        else:
            c = 1
        for o, u in prof:
            q = Vector(p) + out * (o * k / c) + up * (u * k)
            verts.append(tuple(q))
    faces = []
    for i in range(n - 1):
        for j in range(m):
            k = (j + 1) % m
            faces.append((i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j))
    if caps:
        faces.append(tuple(range(m))[::-1])
        faces.append(tuple((n - 1) * m + j for j in range(m)))
    o = mesh(verts, faces, mat, angle=angle)
    fix(o)
    if both:
        o = mesh([(-x, y, z) for x, y, z in verts], faces, mat, angle=angle)
        fix(o)


def fix(o):
    """Make every face look outwards."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()


def tube(path, r, mat, sides=8, both=False):
    prof = [(math.cos(a / sides * math.tau) * r, math.sin(a / sides * math.tau) * r) for a in range(sides)]
    sweep(path, prof, mat, both)


def revolve(prof, mat, n=40, axis=(0, 0, 0), angle=30):
    """prof: (radius, x) pairs spun round the x axis."""
    m = len(prof)
    verts = [(axis[0] + x, axis[1] + r * math.cos(a), axis[2] + r * math.sin(a))
             for a in (k / n * math.tau for k in range(n)) for r, x in prof]
    faces = [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)]
    return mesh(verts, faces, mat, angle=angle)


class Body:
    """Lower shell: a section (sill, side, shoulder, deck) carried from tail to nose."""

    def __init__(s, c):
        s.c = c
        s.top, s.wide, s.sill = curve(c["top"]), curve(c["wide"]), curve(c["sill"])
        s.z0, s.z1 = c["z0"], c["z1"]
        s.belt = c.get("crease", .62)
        # Section stations 0..1: 0 under the sill, .55 at the shoulder, 1 at the middle of the deck
        s.vs = [0, .03, .06, .1] + span(.14, .5, 14)[0:] + span(.52, .62, 6) + span(.66, 1, 7)

    def half(s, z):
        w = s.wide(z)
        r = s.c.get("round", .16)
        for end, sign in ((s.z1, 1), (s.z0, -1)):
            d = r - (end - z) * sign
            if d > 0:
                w -= r * .8 * (1 - math.sqrt(max(0, 1 - (d / r) ** 2)))
        return w

    def at(s, z, v):
        w, y1, y0 = s.half(z), s.top(z), s.sill(z)
        crown = s.c.get("crown", .025)
        rad = s.c.get("shoulder", .06)
        if v < .1:
            t = v / .1
            return (w - .07 * (1 - t) ** 1.6, y0 + .055 * t, z)
        if v <= .5:
            t = (v - .1) / .4
            y = lerp(y0 + .055, y1 - rad, t)
            # Fullest at the crease, leaning in above it and tucked under below
            k = (y - s.belt)
            x = w - (k * k * .22 if k > 0 else k * k * .13) - .008 * max(0, min(1, k / .012))
            return (x, y, z)
        top = s.at(z, .5)
        if v <= .62:
            a = (v - .5) / .12 * math.pi / 2
            return (top[0] - rad * (1 - math.cos(a)), y1 - rad + rad * math.sin(a), z)
        t = (v - .62) / .38
        x = (top[0] - rad) * (1 - t)
        return (x, y1 + crown * (1 - (1 - t) ** 2), z)

    def cap(s, z, u, v):
        """Point on the flat nose or tail; u runs -1 to 1 across."""
        x, y, _ = s.at(z, v)
        t = max(0, min(1, (v - .44) / .18))
        out = .03 * (1 if z > 0 else -1) * (1 - t * t)
        crown = s.c.get("crown", .025) * (1 - abs(u)) * (2 - (1 - abs(u))) * (1 if v > .61 else 0)
        return (x * u, y + crown, z + out * (1 - u * u))

    def cap_z(s, z, x, y):
        """How far out the nose or tail stands at x, y"""
        v = s.side_v(z, y)
        return s.cap(z, x / s.at(z, v)[0], v)[2]

    def cap_line(s, z, path, r=.0035, mat=DARK):
        """A gap drawn across the nose or tail through (x, y) points."""
        pts = []
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            pts += [(lerp(x0, x1, k / 8), lerp(y0, y1, k / 8)) for k in range(8)]
        pts.append(path[-1])
        tube([(x, y, s.cap_z(z, x, y)) for x, y in pts], r, mat, 6)

    def normal(s, z, v):
        e = .004
        a, b = Vector(s.at(z + e, v)), Vector(s.at(z - e, v))
        c, d = Vector(s.at(z, min(1, v + e))), Vector(s.at(z, max(0, v - e)))
        n = (a - b).cross(c - d)
        if n.length < 1e-9:
            return Vector((0, 1, 0))
        n.normalize()
        return n if n.x + n.y > 0 else -n

    def side_v(s, z, y):
        """Station on the side at height y"""
        y1, y0 = s.top(z) - s.c.get("shoulder", .06), s.sill(z) + .055
        return .1 + .4 * max(0, min(1, (y - y0) / (y1 - y0)))

    def build(s):
        n = 96
        zs = sorted({round(z, 4) for z in span(s.z0, s.z1, n)}
                    | {s.z0 + d for d in (.004, .012, .025, .045, .07, .1)}
                    | {s.z1 - d for d in (.004, .012, .025, .045, .07, .1)})

        def keep(z, v):
            x, y, _ = s.at(z, v)
            if v > .52:
                return True
            return all(math.hypot(z - a, y - WHEEL_R) > .392 for a in (FRONT, REAR))
        grid(s.at, zs, s.vs, PAINT, keep=keep, both=True, angle=28)
        for z in (s.z0, s.z1):
            # Flat ends, a shallow dome so light rolls across them
            grid(lambda u, v, z=z: s.cap(z, u, v), span(-1, 1, 20), [v for v in s.vs if v <= .62], PAINT, flip=z > 0, angle=28)
        # Floor and wheel wells
        grid(lambda x, z: (x * (s.half(z) - .06), s.sill(z) + .01, z), [-1, 1], span(s.z0 + .02, s.z1 - .02, 24), DARK,
             keep=lambda x, z: all(abs(z - a) > .4 for a in (FRONT, REAR)))
        for a in (FRONT, REAR):
            f = lambda t, x, a=a: (x, WHEEL_R + .4 * math.sin(t), a + .4 * math.cos(t))
            for sx in (1, -1):
                grid(lambda t, x: f(t, sx * x), span(-.3, math.pi + .3, 18), [.36, .84], DARK, flip=sx > 0)
                grid(lambda t, k: (sx * .36, WHEEL_R + .4 * k * math.sin(t), a + .4 * k * math.cos(t)), span(-.3, math.pi + .3, 18), [0, 1], DARK, flip=sx < 0)

    def line(s, path, width=.007, off=.0022, mat=DARK):
        """A panel gap along (z, station) points."""
        pts = []
        for (z0, v0), (z1, v1) in zip(path, path[1:]):
            n = max(2, int(math.hypot(z1 - z0, (v1 - v0) * 1.5) / .03))
            pts += [(lerp(z0, z1, k / n), lerp(v0, v1, k / n)) for k in range(n)]
        pts.append(path[-1])
        for sx in (1, -1):
            verts = []
            for k, (z, v) in enumerate(pts):
                p = Vector(s.at(z, v))
                nn = s.normal(z, v)
                a, b = pts[max(0, k - 1)], pts[min(len(pts) - 1, k + 1)]
                d = Vector(s.at(*b)) - Vector(s.at(*a))
                r = d.cross(nn).normalized() * width / 2
                for q in (p - r + nn * off, p + r + nn * off):
                    verts.append((sx * q.x, q.y, q.z))
            o = mesh(verts, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(pts) - 1)], mat)
            face_out(o)

    def decal(s, z0, z1, y0, y1, box, off=.004):
        """Flat picture laid on both flanks."""
        u0, v0, u1, v1 = box
        for sx in (1, -1):
            def f(a, b):
                z = lerp(z0, z1, a)
                p = Vector(s.at(z, s.side_v(z, lerp(y0, y1, b)))) + s.normal(z, .3) * off
                return (sx * p.x, p.y, p.z)
            o = grid(f, span(0, 1, 8), span(0, 1, 8), DECAL,
                     uvs=lambda a, b: (lerp(u0, u1, 1 - a if sx > 0 else a), lerp(v0, v1, b)))
            face_out(o)


def face_out(o):
    """Turn loose sheets so they look away from the middle of the car."""
    me = o.data
    c = Vector((0, 0, .55))
    s = sum((p.center - Vector((0, p.center.y * .6, .55))).dot(p.normal) * p.area for p in me.polygons)
    if s < 0:
        me.flip_normals()


class Cabin:
    """Greenhouse: windscreen, sides and rear carried up from the belt line to the roof."""

    def __init__(s, c):
        s.c = c

    def frame(s, t):
        a, b = s.c["base"], s.c["roof"]
        e = t ** 1.18
        zf, zr = lerp(a[0], b[0], t), lerp(a[1], b[1], t)
        w = lerp(a[2], b[2], e)
        y = lerp(a[3], b[3], t)
        return zf, zr, w, y, lerp(.12, .1, t)

    def ring(s, k, t):
        """k: 0 middle of the windscreen, 1 its edge, 2 start of the side, 3 its end, 4 edge of the rear glass, 5 its middle"""
        zf, zr, w, y, r = s.frame(t)
        bow, rbow = s.c.get("bow", .1), s.c.get("rbow", .05)
        if k <= 1:
            return ((w - r) * k, y, zf - bow * k * k)
        if k < 2:
            q = k - 1
            p0, p1, p2 = (w - r, zf - bow), (w, zf - bow - r * .35), (w, zf - bow - r * 1.4)
        elif k <= 3:
            q = k - 2
            z0, z1 = zf - bow - r * 1.4, zr + rbow + r * 1.2
            bulge = 1 + .012 * math.sin(q * math.pi)
            return (w * bulge, y, lerp(z0, z1, q))
        elif k < 4:
            q = k - 3
            p0, p1, p2 = (w, zr + rbow + r * 1.2), (w, zr + rbow + r * .3), (w - r, zr + rbow)
        else:
            q = k - 4
            return ((w - r) * (1 - q), y, zr + rbow * (1 - q) ** 2)
        x = (1 - q) ** 2 * p0[0] + 2 * q * (1 - q) * p1[0] + q * q * p2[0]
        z = (1 - q) ** 2 * p0[1] + 2 * q * (1 - q) * p1[1] + q * q * p2[1]
        return (x, y, z)

    def normal(s, k, t):
        e = .01
        a, b = Vector(s.ring(max(0, k - e), t)), Vector(s.ring(min(5, k + e), t))
        c, d = Vector(s.ring(k, t + e)), Vector(s.ring(k, t - e))
        n = (a - b).cross(c - d)
        n.normalize()
        zf, zr, *_ = s.frame(t)
        mid = Vector((0, s.ring(k, t)[1], (zf + zr) / 2))
        return n if n.dot(Vector(s.ring(k, t)) - mid) > 0 else -n

    def build(s):
        ks = span(0, 1, 8) + span(1, 2, 6)[1:] + span(2, 3, 14)[1:] + span(3, 4, 6)[1:] + span(4, 5, 8)[1:]
        grid(s.ring, ks, span(0, 1, 12), PAINT, both=True, angle=40, flip=True)
        # Roof: the last ring drawn in towards the middle with a soft edge
        zf, zr, w, y, _ = s.frame(1)
        zc = (zf + zr) / 2
        dome = s.c.get("dome", .05)

        def roof(k, q):
            x, yy, z = s.ring(k, 1)
            f = 1 - q
            lift = dome * (1 - f ** 3.2)
            return (x * f, yy + lift, zc + (z - zc) * f)
        grid(roof, ks, [0, .012, .03, .055, .09, .14, .22, .34, .5, .7, .9, .995], PAINT, both=True, angle=40, flip=True)
        s.roof_y = y + dome

    def pane(s, k0, k1, t0, t1, slant=(0, 0), r=.16, both=True, mat=GLASS):
        lo_open, hi_open = k0 == 0, k1 == 5
        """Glass with rounded corners and a raised rubber seal. slant moves the lower and upper ends of k."""
        def spot(a, b):
            # a, b in -1..1; corners cut round
            t = lerp(t0, t1, b * .5 + .5)
            lo, hi = k0 + slant[0] * (1 - (b * .5 + .5)), k1 + slant[1] * (1 - (b * .5 + .5))
            return lerp(lo, hi, a * .5 + .5), t

        def lim(b):
            d = max(0, (abs(b) - (1 - r)) / r)
            return 1 - r * .8 * (1 - math.sqrt(max(0, 1 - d * d)))

        def cut(a, b):
            # The middle of the car is not an edge: the two halves meet there
            return a if (lo_open and a < 0) or (hi_open and a > 0) else a * lim(b)

        def f(a, b, off=.003):
            k, t = spot(cut(a, b), b)
            p = Vector(s.ring(k, t)) + s.normal(k, t) * off
            return tuple(p)
        bs = sorted(set(span(-1, 1, 10) + [-.99, -.97, -.93, .93, .97, .99]))
        o = grid(f, span(-1, 1, 14), bs, mat, uvs=lambda a, b: (a * .5 + .5, b * .5 + .5))
        face_out(o)
        if both:
            verts = [tuple(v.co) for v in o.data.vertices]
            m = mesh([(-x, z, -y) for x, y, z in verts], [tuple(p.vertices) for p in o.data.polygons], mat,
                     [(a * .5 + .5, b * .5 + .5) for b in bs for a in span(-1, 1, 14)])
            face_out(m)
        # Seal: a thin bead round the edge
        left = [(cut(-1, b), b) for b in bs]
        top = [(cut(a, 1), 1) for a in span(-1, 1, 14)[1:-1]]
        right = [(cut(1, b), b) for b in bs[::-1]]
        low = [(cut(a, -1), -1) for a in span(1, -1, 14)[1:-1]]
        if lo_open:
            loop = [(-1, 1)] + top + right + low + [(-1, -1)]
        elif hi_open:
            loop = [(1, -1)] + low + left + top + [(1, 1)]
        else:
            loop = left + top + right + low
        n = len(loop)
        closed = not (lo_open or hi_open)
        for sx in ((1, -1) if both else (1,)):
            verts = []
            for i, (a, b) in enumerate(loop):
                k, t = spot(a, b)
                p, nn = Vector(s.ring(k, t)), s.normal(k, t)
                k1_, t1_ = spot(*loop[(i + 1) % n if closed else min(n - 1, i + 1)])
                k2_, t2_ = spot(*loop[i - 1 if closed else max(0, i - 1)])
                d = Vector(s.ring(k1_, t1_)) - Vector(s.ring(k2_, t2_))
                r_ = d.cross(nn).normalized()
                for o_, h in ((-.013, .001), (-.009, .008), (.009, .008), (.013, .001)):
                    q = p + r_ * o_ + nn * h
                    verts.append((sx * q.x, q.y, q.z))
            m = mesh(verts, [(i * 4 + j, i * 4 + j + 1, ((i + 1) % n) * 4 + j + 1, ((i + 1) % n) * 4 + j)
                             for i in range(n if closed else n - 1) for j in range(3)], SEAL)
            face_out(m)


def arch(body, zc, wide, soft=.13, square=0.0, mat=PAINT):
    """Wide arch over a wheel: a lip, a flat outer face and a blend back into the side."""
    R = .372
    ends = (-.16, math.pi + .16)

    def f(t, q):
        a = lerp(ends[0], ends[1], t)
        prof = [(-.004, wide - .15), (-.004, wide - .012), (.006, wide), (.05, wide + .002), (.075, wide - .004), (.09, wide - .02), (soft, None)]
        i = min(int(q), len(prof) - 2)
        k = q - i
        r0, x0 = prof[i]
        r1, x1 = prof[i + 1]
        c, s_ = math.cos(a), math.sin(a)
        # square > 0 pushes the shape towards a box
        m = max(abs(c), abs(s_))
        g = 1 + square * (1 / m - 1)

        def place(r):
            rr = (R + r) * (1 + (g - 1) * min(1, max(0, r) / .05))
            z, y = zc + rr * c, WHEEL_R + rr * s_
            return y, z
        ya, za = place(r0)
        yb, zb = place(r1)
        y, z = lerp(ya, yb, k), lerp(za, zb, k)
        if x1 is None:
            zz = max(body.z0 + .03, min(body.z1 - .03, zb))
            shoulder = body.top(zz) - body.c.get("shoulder", .06)
            yy = max(body.sill(zz) + .06, min(yb, shoulder))
            xe = body.at(zz, body.side_v(zz, yy))[0] - .004
            if yb > shoulder:
                # The arch is taller than the wing: finish on top of it instead
                over = min(1, (yb - shoulder) / .12)
                xe, yy = xe - .1 * over, body.top(zz) + .006 * over - (1 - over) * .05
            x, y, z = lerp(x0, xe, k ** .7), lerp(ya, yy, k), lerp(za, zz, k)
        else:
            x = lerp(x0, x1, k)
        return (x, max(.235, y), z)
    qs = [0, 1, 1.5, 2, 2.5, 3, 4, 4.5, 5, 5.3, 5.6, 5.8, 6]
    grid(f, span(0, 1, 40), qs, mat, both=True, angle=32)
    for o in PARTS[-2:]:
        face_out(o)


def wing(y, z, half, chord, tilt, stands, ends=.11, mat=PAINT, thick=.022):
    """Blade with end plates on slim stands. stands: list of (x, foot y, foot z)."""
    prof = []
    for k in range(18):
        a = k / 18 * math.tau
        u = math.cos(a) * .5
        h = math.sin(a) * thick * (1 if math.sin(a) > 0 else .55) * (1.25 - (u + .5) * .9)
        c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        # Front edge forward, back edge raised
        p, q = -u * chord, h
        prof.append((p * c - q * s, -p * s + q * c))
    verts, n = [], len(prof)
    xs = span(-half, half, 10)
    for x in xs:
        for dz, dy in prof:
            verts.append((x, y + dy, z + dz))
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(xs) - 1) for j in range(n)]
    fix(mesh(verts, faces, mat))
    if ends:
        rbox((half + .008, y - .01, z), (.009, ends, chord * .62), .008, mat, both=True)
    for x, fy, fz in stands:
        o = [(x, fy, fz), (x, lerp(fy, y, .5), lerp(fz, z, .4)), (x, y - .004, z + chord * .05)]
        sweep([(p[0], p[1], p[2]) for p in o], [(-.007, -.045), (.007, -.045), (.007, .045), (-.007, .045)], TRIM, both=x > 0)


def lamp(c, h, glass, turn=(0, 0, 0), rim=TRIM):
    rbox(c, (h[0] + .012, h[1] + .012, h[2]), .01, rim, turn, both=True)
    rbox((c[0], c[1], c[2] + math.copysign(h[2] * .45, c[2])), h, .012, glass, turn, both=True)


def round_lamp(x, y, z, r, both=True, deep=.05, glass=WHITE):
    for sx in ((1, -1) if both else (1,)):
        def spin(prof, mat):
            m = len(prof)
            n = 24
            v = [(sx * x + q * math.cos(a), y + q * math.sin(a), z + d) for a in (k / n * math.tau for k in range(n)) for q, d in prof]
            o = mesh(v, [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)], mat, angle=30)
            fix(o)
        spin([(.001, -deep), (r * .6, -deep), (r, -deep * .2), (r + .006, .012), (r - .004, .016), (r - .01, .002)], TRIM)
        o = [(r - .009, .004), (r * .8, .014), (r * .5, .022), (.001, .026)]
        spin(o, glass)
        for q in PARTS[-1:]:
            if sum(p.normal.y * p.area for p in q.data.polygons) > 0:
                q.data.flip_normals()


def plate(c, hw, hh, box, face, tilt=0, mat=DECAL):
    """Small flat picture facing forwards (1), back (-1) or up (0)."""
    u0, v0, u1, v1 = box

    def f(a, b):
        x, y = lerp(-hw, hw, a), lerp(-hh, hh, b)
        t = math.radians(tilt)
        if face == 0:
            return (c[0] + x, c[1], c[2] + y)
        return (c[0] + x, c[1] + y * math.cos(t), c[2] + y * math.sin(t))
    o = grid(f, [0, 1], [0, 1], mat, uvs=lambda a, b: (lerp(u0, u1, a if face > 0 else 1 - a), lerp(v0, v1, b)))
    n = o.data.polygons[0].normal
    want = {1: V(0, 0, 1), -1: V(0, 0, -1), 0: V(0, 1, 0)}[face]
    if n.dot(want) < 0:
        o.data.flip_normals()


NUMBER, PLATE, BANNER = (0, 0, .5, .5), (.5, 0, 1, .25), (0, .75, 1, 1)


def bumper(body, front, y, h, out=.05, back=.42, mat=TRIM, w_add=.012):
    """Wraps round the end of the car."""
    z = body.z1 if front else body.z0
    s = 1 if front else -1
    path = []
    w = body.wide(z - s * .2) + w_add
    for k in range(5):
        path.append((w, y, z - s * lerp(back, .16, k / 4)))
    for k in range(1, 7):
        a = k / 7 * math.pi / 2
        path.append((w - .15 * (1 - math.cos(a)), y, z - s * .16 + s * (.16 + out - .03) * math.sin(a)))
    for k in range(5):
        x = lerp(w - .15, 0, k / 4)
        path.append((x, y, z + s * (out - .03 + .03 * (1 - (x / (w - .15)) ** 2))))
    full = path + [(-x, q, r) for x, q, r in path[-2::-1]]
    d = .045
    prof = [(-d, -h), (d * .7, -h), (d, -h * .72), (d, -.006), (d * .72, 0), (d, .006), (d, h * .72), (d * .7, h), (-d, h)]
    if front:
        prof = [(-a, b) for a, b in prof]
    sweep(full, prof, mat, angle=28)


def mirrors(cab, k=2.03, t=.12, mat=PAINT):
    p = Vector(cab.ring(k, t))
    rbox((p.x + .1, p.y + .045, p.z - .03), (.075, .05, .038), .02, mat, (0, -10, 0), both=True, seg=3)
    rbox((p.x + .1, p.y + .045, p.z - .069), (.062, .038, .003), .002, METAL, (0, -10, 0), both=True)
    rbox((p.x + .02, p.y + .018, p.z - .02), (.04, .012, .02), .006, TRIM, both=True)


def flaps(body, wide=.79):
    for z in (FRONT, REAR):
        rbox((wide - .035, .215, z - .43), (.115, .155, .006), .004, FLAP, (4, 0, 0), both=True)


def exhaust(x, y, z, r=.036, twin=True):
    for dx in ((-.048, .048) if twin else (0,)):
        n = 18
        prof = [(r - .006, .12), (r - .005, 0), (r, -.004), (r + .001, .02), (r, .25)]
        m = len(prof)
        v = [(x + dx + q * math.cos(a), y + q * math.sin(a), z + d) for a in (k / n * math.tau for k in range(n)) for q, d in prof]
        mesh(v, [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)], METAL)
        v = [(x + dx + (r - .006) * math.cos(k / n * math.tau), y + (r - .006) * math.sin(k / n * math.tau), z + .06) for k in range(n)]
        o = mesh(v, [tuple(range(n))], DARK)
        if o.data.polygons[0].normal.y < 0:
            o.data.flip_normals()


def wiper(cab, k, t0, t1, side=1):
    a, b = Vector(cab.ring(4.95, t0)), Vector(cab.ring(k, t1))
    na, nb = cab.normal(4.95, t0), cab.normal(k, t1)
    tube([tuple(a + na * .02), tuple(a.lerp(b, .5) + na * .024), tuple(b + nb * .014)], .006, TRIM, 6)


def antenna(x, y, z, h=.62):
    tube([(x, y - .01, z), (x, y + h * .5, z - .05), (x, y + h, z - .16)], .0035, TRIM, 5)
    rbox((x, y + .008, z), (.02, .012, .02), .008, TRIM)


def bolts(points, r=.011):
    for x, y, z in points:
        rbox((x, y, z), (r, .005, r), .003, METAL, both=True)


def join(name):
    global PARTS
    bpy.ops.object.select_all(action="DESELECT")
    for o in PARTS:
        o.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    PARTS = []
    return o


def bake(o, ground):
    """Soft shade in every corner, worked out by sending rays from each corner of each face."""
    me = o.data
    vs = [v.co.copy() for v in me.vertices]
    fs = [tuple(p.vertices) for p in me.polygons]
    if ground:
        k = len(vs)
        vs += [Vector((-9, -9, 0)), Vector((9, -9, 0)), Vector((9, 9, 0)), Vector((-9, 9, 0))]
        fs.append((k, k + 1, k + 2, k + 3))
    tree = BVHTree.FromPolygons(vs, fs)
    rnd = random.Random(5)
    fan = []
    while len(fan) < 40:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if .1 < v.length < 1:
            fan.append(v.normalized())
    col = me.color_attributes["Color"]
    seen = {}
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            key = (vi, tuple(round(c, 1) for c in poly.normal))
            if key not in seen:
                n = poly.normal
                p = vs[vi].lerp(poly.center, .1) + n * .008
                open_, all_ = 0, 0
                for v in fan:
                    d = v.dot(n)
                    if d < 0:
                        v, d = -v, -d
                    all_ += d
                    hit = tree.ray_cast(p, v, 1.1)
                    if not hit[0]:
                        open_ += d
                    else:
                        open_ += d * min(1, hit[3] / 1.1) * .8
                seen[key] = open_ / all_
            c = col.data[li].color
            col.data[li].color = (c[0], seen[key], 0, 1)
    me.color_attributes.active_color = col
    return sum(len(p.vertices) - 2 for p in me.polygons)


def pack(objs, path):
    """Zipped binary: per mesh a header, then positions (16 bit), normals (8 bit), material, shade and
    picture spot. Each kind of number is stored on its own as differences, which zips far smaller.
    src/car/unpack.ts reads it back."""
    import gzip
    import struct

    def wide(a):
        """16-bit differences, small ones near zero either way; low bytes first, then high bytes."""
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
    from array import array
    blob = b"OLK2" + struct.pack("<I", len(objs))
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        col, uv, nor = me.color_attributes["Color"].data, me.uv_layers[0].data, me.corner_normals
        co = [v.co for v in me.vertices]
        lo = [min(c[i] for c in co) for i in range(3)]
        hi = [max(c[i] for c in co) for i in range(3)]
        size = max(hi[i] - lo[i] for i in range(3))
        # Blender to game axes: x, z, -y
        base = (lo[0], lo[2], -hi[1])
        seen, idx = {}, array("H")
        pos, rest = array("H"), array("b")
        extra = array("B")
        for t in me.loop_triangles:
            for li in t.loops:
                c = co[me.loops[li].vertex_index]
                g = (c.x, c.z, -c.y)
                p = tuple(round((g[i] - base[i]) / size * 65535) for i in range(3))
                n = nor[li].vector
                q = tuple(max(-127, min(127, round(k * 127))) for k in (n.x, n.z, -n.y))
                k = col[li].color
                m = round(k[0] * 16)
                u = uv[li].uv if m in (DECAL, GLASS) else (0, 0)
                e = (m, round(max(0, min(1, k[1])) * 255), round(max(0, min(1, u[0])) * 255), round(max(0, min(1, u[1])) * 255))
                key = p + q + e
                if key not in seen:
                    seen[key] = len(seen)
                    pos.extend(p + (0,))
                    rest.extend(q + (0,))
                    extra.extend(e)
                idx.append(seen[key])
        if len(seen) > 65535:
            raise SystemExit(f"{o.name}: too many corners ({len(seen)})")
        blob += struct.pack("<II4f", len(seen), len(me.loop_triangles) * 3, *base, size)
        for c in range(3):
            blob += wide(pos[c::4])
        for c in range(3):
            blob += narrow(rest[c::4])
        for c in range(4):
            blob += narrow(extra[c::4])
        blob += wide(idx)
    path.write_bytes(gzip.compress(blob, 9, mtime=0))
