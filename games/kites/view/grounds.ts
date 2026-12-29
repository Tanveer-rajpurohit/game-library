import {
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh as M,
  type Mesh,
  type Object3D,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import { rng } from '../../../engine/core/math'
import { U } from '../../../engine/render/uniforms'
import {
  Bricks,
  CLOTH,
  hex,
  meshes,
  PLAIN,
  type RGB,
  ROOF,
  townCast,
  townFirst,
  townMaterial,
  WALL,
} from '../../chase/view/bricks'
import { castMaterial, Hard, hardMaterial, mat, picture } from '../../downhill/view/board'
import type { PlaceId } from '../sim/festival'
import { ROOFS } from '../sim/ground'

const P = (...h: string[]) => h.map(hex)
const rod = new CylinderGeometry(1, 1, 1, 10)
const cone = new ConeGeometry(1, 1, 12)
const ball = new SphereGeometry(1, 12, 8)
const dome = new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)
const ring = new TorusGeometry(1, 0.05, 4, 16)
const cloth = P('#e4262c', '#f59a00', '#c2185b', '#0f7a6c', '#fff4dc', '#5a2a9c', '#1668c7')

/** Everything that stands on the ground of a festival, apart from land, sea and trees. */
export class Grounds {
  readonly group = new Group()
  readonly casts: Object3D[] = []
  private readonly trash: { dispose(): void }[] = []
  private readonly rand = rng(9)
  private readonly wall: ShaderMaterial
  private readonly shade = townCast()
  private readonly first = townFirst()

  constructor(id: PlaceId, height: (x: number, z: number) => number) {
    this.wall = townMaterial(
      id === 'jaipur' ? 3 : 2,
      3.1,
      2.2,
      picture(4, 4, () => {}),
    )
    this.trash.push(this.wall, this.shade, this.first)
    if (id === 'jaipur') this.jaipur(height)
    if (id === 'weifang') this.weifang(height)
    if (id === 'bali') this.bali(height)
  }
  private add(b: Bricks) {
    const g = b.build()
    const [m, c] = meshes(g, this.wall, this.shade)
    const [d] = meshes(g, this.first, this.first)
    d.renderOrder = -2
    m.renderOrder = -1
    this.group.add(d, m)
    this.casts.push(c)
    this.trash.push(g)
  }
  private pick<T>(a: readonly T[]) {
    return a[Math.floor(this.rand() * a.length)]
  }
  private sheet(
    b: Bricks,
    a: readonly [number, number, number],
    c: readonly [number, number, number],
    h: number,
    tint: RGB,
    seed = this.rand(),
  ) {
    const n = [c[2] - a[2], a[0] - c[0]]
    const l = Math.hypot(n[0], n[1]) || 1
    for (let k = 0; k < 3; k++) {
      const [t, u] = [k / 3, (k + 1) / 3]
      b.quad(
        [
          [a[0], a[1] - u * h, a[2]],
          [c[0], c[1] - u * h, c[2]],
          [c[0], c[1] - t * h, c[2]],
          [a[0], a[1] - t * h, a[2]],
        ],
        [-n[0] / l, 0, -n[1] / l],
        tint,
        0.05,
        CLOTH,
        seed,
        [0, 1 - u, 1, 1 - t],
      )
    }
  }
  private bunting(
    b: Bricks,
    a: readonly [number, number, number],
    c: readonly [number, number, number],
    sag: number,
    size: number,
  ) {
    const l = Math.hypot(c[0] - a[0], c[2] - a[2])
    const n = Math.max(3, Math.round(l / (size * 1.25)))
    const p = (t: number) =>
      [
        a[0] + (c[0] - a[0]) * t,
        a[1] + (c[1] - a[1]) * t - Math.sin(Math.PI * t) * sag,
        a[2] + (c[2] - a[2]) * t,
      ] as const
    for (let k = 0; k < n; k++) {
      b.bar(p(k / n), p((k + 1) / n), 0.012, hex('#3a2f2a'))
      this.sheet(b, p((k + 0.1) / n), p((k + 0.9) / n), size, cloth[k % 5])
    }
  }

  // --- Jaipur ---
  private jaipur(height: (x: number, z: number) => number) {
    const parts = new Map<number, Bricks>()
    const walls = P('#d98a72', '#cf7d66', '#e09a80', '#c97460', '#dc9478', '#d4866c')
    const white = hex('#f0dcc4')
    for (const [key, o] of ROOFS) {
      const k = Math.floor(o.x / 60) * 100 + Math.floor(o.z / 60)
      let b = parts.get(k)
      if (!b) {
        b = new Bricks()
        parts.set(k, b)
      }
      const [x0, x1, z0, z1] = [o.x - o.w / 2, o.x + o.w / 2, o.z - o.d / 2, o.z + o.d / 2]
      const wall = walls[Math.floor(o.mix * walls.length)]
      const foot = o.y - Math.max(1, Math.round(o.y / 3.1)) * 3.1
      const f = (
        a: readonly [number, number],
        c: readonly [number, number],
        n: readonly [number, number, number],
        l: number,
      ) =>
        b!.quad(
          [
            [a[0], -1, a[1]],
            [c[0], -1, c[1]],
            [c[0], o.y, c[1]],
            [a[0], o.y, a[1]],
          ],
          n,
          wall,
          0.08,
          WALL,
          o.mix,
          [0, -1 - foot, l, o.y - foot],
          [l, o.y - foot],
        )
      f([x0, z1], [x1, z1], [0, 0, 1], o.w)
      f([x1, z0], [x0, z0], [0, 0, -1], o.w)
      f([x1, z1], [x1, z0], [1, 0, 0], o.d)
      f([x0, z0], [x0, z1], [-1, 0, 0], o.d)
      b.quad(
        [
          [x0, o.y, z1],
          [x1, o.y, z1],
          [x1, o.y, z0],
          [x0, o.y, z0],
        ],
        [0, 1, 0],
        this.pick(P('#c9a184', '#b98d72', '#d2ae92')),
        0.1,
        ROOF,
        o.mix,
        [0, 0, o.w, o.d],
        [o.w, o.d],
      )
      const near = Math.hypot(o.x, o.z) < 75
      // A low parapet, pierced where it can be seen up close
      for (const [sx, sz] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        const l = sx ? o.d : o.w
        const [px, pz] = [o.x + sx * (o.w / 2 - 0.1), o.z + sz * (o.d / 2 - 0.1)]
        b.box(px, o.y + 0.12, pz, sx ? 0.2 : l, 0.24, sx ? l : 0.2, wall)
        b.box(px, o.y + 0.86, pz, sx ? 0.26 : l, 0.1, sx ? l : 0.26, white)
        const n = near ? Math.round(l / 0.42) : Math.hypot(o.x, o.z) < 170 ? Math.round(l / 1.6) : 0
        if (!n) b.box(px, o.y + 0.52, pz, sx ? 0.2 : l, 0.58, sx ? l : 0.2, wall)
        for (let i = 0; n && i <= n; i++) {
          const t = (i / n - 0.5) * (l - 0.2)
          b.box(
            px + (sx ? 0 : t),
            o.y + 0.52,
            pz + (sx ? t : 0),
            near ? 0.14 : 0.5,
            0.58,
            near ? 0.14 : 0.5,
            i % 4 ? wall : white,
          )
        }
      }
      if (key === '0,0') continue
      const r = this.rand()
      if (r < 0.42) this.chhatri(b, x0 + 1.7, o.y, z1 - 1.7, 1.15, wall, white)
      if (r > 0.3 && r < 0.75) {
        const [sx, sz] = [o.x + (this.rand() - 0.5) * 4, o.z + (this.rand() - 0.5) * 4]
        b.box(sx, o.y + 1.2, sz, 2.6, 2.4, 3, wall)
        b.box(sx, o.y + 2.45, sz, 2.9, 0.12, 3.3, white)
      }
      if (r > 0.7) {
        b.shape(rod, mat(o.x + 3, o.y + 0.9, o.z + 2, 0.62, 1.2, 0.62), hex('#1c1c20'), 0.4)
        b.shape(dome, mat(o.x + 3, o.y + 1.5, o.z + 2, 0.62, 0.2, 0.62), hex('#1c1c20'), 0.4)
      }
      if (near && this.rand() < 0.6)
        this.bunting(b, [x0, o.y + 1.7, z0], [x1, o.y + 1.7, z1], 0.5, 0.3)
    }
    // Your own roof: strings of flags, speakers, a mat, sweets, spare kites
    const own = parts.get(0)!
    const y = 12
    const posts = [
      [-5.5, -5.5],
      [5.5, -5.5],
      [5.5, 5.5],
      [-5.5, 5.5],
    ] as const
    posts.forEach(([x, z], k) => {
      own.box(x, y + 1.5, z, 0.08, 3, 0.08, hex('#7a4a2c'))
      if (k !== 2)
        this.bunting(
          own,
          [x, y + 2.95, z],
          [posts[(k + 1) % 4][0], y + 2.95, posts[(k + 1) % 4][1]],
          0.45,
          0.32,
        )
    })
    for (const s of [-1, 1]) {
      own.box(s * 4.3, y + 0.75, 4.4, 0.75, 1.5, 0.6, hex('#1b1a1f'), 0.2, s * -0.4)
      for (const [h, r] of [
        [0.45, 0.27],
        [1.08, 0.18],
      ])
        own.shape(
          rod,
          mat(s * 4.3 - s * 0.1, y + h, 4.1, r, 0.04, r, s * -0.4, Math.PI / 2),
          hex('#565064'),
          0.5,
        )
    }
    own.box(-2.7, y + 0.02, -1.4, 2.4, 0.03, 3.2, hex('#a3182e'))
    own.box(-2.7, y + 0.03, -1.4, 2.0, 0.03, 2.8, hex('#e0a63a'))
    own.box(-2.7, y + 0.04, -1.4, 1.7, 0.03, 2.5, hex('#7a1026'))
    for (let k = 0; k < 9; k++)
      own.shape(
        ball,
        mat(
          -2.9 + (k % 3) * 0.13,
          y + 0.12 + Math.floor(k / 6) * 0.08,
          -1.5 + Math.floor((k % 6) / 3) * 0.13,
          0.055,
          0.045,
          0.055,
        ),
        hex('#c98a3a'),
        0.2,
      )
    own.shape(rod, mat(-2.76, y + 0.07, -1.42, 0.3, 0.03, 0.3), hex('#d8c27a'), 0.8)
    for (let k = 0; k < 3; k++)
      this.reel(own, 2.7 + k * 0.42, y + 0.13, -2.2 - k * 0.3, k * 0.8, cloth[k])
    // The fort on its hill
    const fort = new Bricks()
    const amber = hex('#d8a468')
    for (let k = -9; k <= 9; k++) {
      const [x, z] = [k * 34 - 60, 640 + Math.abs(k) * 9 + Math.sin(k) * 18]
      const h = height(x, z)
      fort.box(x, h + 8, z, 36, 24, 9, amber, 0.05, 0.06 * Math.sin(k))
      for (let i = 0; i < 6; i++) fort.box(x - 15 + i * 6, h + 21, z, 3.2, 3, 9, amber)
      if (k % 2 === 0) {
        fort.shape(rod, mat(x + 17, h + 12, z - 3, 8, 36, 8), amber, 0.05)
        this.chhatri(fort, x + 17, h + 30, z - 3, 6, amber, hex('#e8cfa8'))
      }
    }
    for (let k = 0; k < 4; k++) {
      const [x, z] = [-90 + k * 46, 668]
      const h = height(x, z) + 26
      fort.box(x, h + 12, z, 38, 34 + (k % 2) * 12, 26, amber)
      this.chhatri(fort, x - 10, h + 29 + (k % 2) * 6, z - 6, 6, amber, hex('#e8cfa8'))
      this.chhatri(fort, x + 10, h + 29 + (k % 2) * 6, z - 6, 6, amber, hex('#e8cfa8'))
    }
    this.add(fort)
    // The palace of winds: a wall that is nearly all windows
    const hawa = new Bricks()
    const [hx, hz] = [58, 118]
    for (let f = 0; f < 5; f++) {
      const n = 13 - f * 2
      for (let k = 0; k < n; k++) {
        const x = hx + (k - (n - 1) / 2) * 3.1
        const h = 9 + f * 3.6
        hawa.box(x, h, hz, 3.1, 3.6, 3, hex('#d9836a'))
        hawa.shape(rod, mat(x, h, hz - 1.6, 1.05, 3.1, 1.05), hex('#e0937a'), 0.05)
        hawa.box(x, h + 0.1, hz - 2.62, 0.72, 1.7, 0.1, hex('#3a1c18'))
        hawa.shape(dome, mat(x, h + 1.55, hz - 1.6, 1.2, 0.9, 1.2), hex('#e8a890'), 0.05)
        hawa.shape(ring, mat(x, h + 1.5, hz - 1.6, 1.1, 1.1, 1.6, 0, Math.PI / 2), white, 0.05)
      }
    }
    hawa.box(hx, 3.6, hz, 41, 7.4, 4, hex('#d9836a'))
    this.add(hawa)
    for (const b of parts.values()) this.add(b)
  }
  /** A little domed pavilion on four posts */
  private chhatri(b: Bricks, x: number, y: number, z: number, r: number, wall: RGB, trim: RGB) {
    for (const [i, j] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ])
      b.shape(
        rod,
        mat(x + i * r * 0.72, y + r * 0.8, z + j * r * 0.72, r * 0.1, r * 1.6, r * 0.1),
        trim,
        0.1,
      )
    b.box(x, y + r * 1.66, z, r * 2.3, r * 0.13, r * 2.3, trim)
    b.shape(dome, mat(x, y + r * 1.72, z, r * 0.98, r * 0.95, r * 0.98), wall, 0.12)
    b.shape(cone, mat(x, y + r * 2.85, z, r * 0.08, r * 0.5, r * 0.08), hex('#d8a83a'), 0.7)
  }
  private reel(b: Bricks, x: number, y: number, z: number, yaw: number, c: RGB) {
    b.shape(rod, mat(x, y, z, 0.1, 0.2, 0.1, yaw, 0, Math.PI / 2), c, 0.3)
    b.shape(rod, mat(x, y, z, 0.018, 0.62, 0.018, yaw, 0, Math.PI / 2), hex('#8a5a30'), 0.3)
    for (const s of [-1, 1])
      b.shape(
        rod,
        mat(
          x + Math.cos(yaw) * s * 0.1,
          y,
          z - Math.sin(yaw) * s * 0.1,
          0.13,
          0.012,
          0.13,
          yaw,
          0,
          Math.PI / 2,
        ),
        hex('#b8793f'),
        0.3,
      )
  }

  // --- Weifang ---
  private weifang(height: (x: number, z: number) => number) {
    const b = new Bricks()
    const red = hex('#b8171f')
    const tile = hex('#3a4644')
    const pavilion = (x: number, z: number, k: number, floors: number) => {
      const y = height(x, z)
      b.box(x, y + 0.4 * k, z, 9 * k, 1.2 * k, 9 * k, hex('#a9a493'))
      for (let f = 0; f < floors; f++) {
        const w = (6.4 - f * 1.3) * k
        const h = y + (1 + f * 4.4) * k
        for (const [i, j] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ])
          b.shape(
            rod,
            mat(x + (i * w) / 2, h + 1.5 * k, z + (j * w) / 2, 0.16 * k, 3 * k, 0.16 * k),
            red,
            0.3,
          )
        b.box(x, h + 1.4 * k, z, w * 0.72, 2.8 * k, w * 0.72, hex('#d8c9a4'))
        b.box(x, h + 3.05 * k, z, w * 1.12, 0.28 * k, w * 1.12, red)
        // Roof with corners that turn up
        const r = w * 0.98
        const n = 10
        for (let s = 0; s < 4; s++)
          for (let i = 0; i < n; i++) {
            const edge = (t: number, q: number) => {
              const across = (t - 0.5) * 2
              const lift = Math.abs(across) ** 3 * 0.9 * k * q
              const out = r * (0.16 + 0.84 * q)
              const up = h + 3.2 * k + 1.7 * k * (1 - q) ** 1.7 + lift
              const [a, c] = [across * out, out]
              const [px, pz] = [
                [a, c],
                [c, -a],
                [-a, -c],
                [-c, a],
              ][s]
              return [x + px * 0.72, up, z + pz * 0.72] as [number, number, number]
            }
            for (let q = 0; q < 3; q++) {
              const [t0, t1, q0, q1] = [i / n, (i + 1) / n, (q + 1) / 3, q / 3]
              const nx = [
                [0, 1],
                [1, 0],
                [0, -1],
                [-1, 0],
              ][s]
              b.quad(
                [edge(t0, q0), edge(t1, q0), edge(t1, q1), edge(t0, q1)],
                [nx[0] * 0.5, 0.85, nx[1] * 0.5],
                tile,
                0.2,
                PLAIN,
                0,
                [0, 0, 1, 1],
              )
            }
          }
      }
      b.shape(
        ball,
        mat(x, y + (1 + floors * 4.4 + 1.1) * k, z, 0.4 * k, 0.6 * k, 0.4 * k),
        hex('#c9942e'),
        0.7,
      )
    }
    pavilion(-62, 96, 1.5, 3)
    pavilion(88, 140, 1.1, 1)
    // An arched bridge
    const [bx, bz] = [26, 178]
    for (let k = 0; k < 26; k++) {
      const t = k / 25 - 0.5
      b.box(bx, Math.cos(t * 2.6) * 8 - 1.6, bz + t * 60, 6, 1.2, 2.7, hex('#8f8d80'))
      for (const s of [-1, 1])
        b.box(bx + s * 2.8, Math.cos(t * 2.6) * 8 - 0.4, bz + t * 60, 0.3, 1.5, 0.4, hex('#a8a698'))
    }
    // Rows of banners and stalls on both sides of the field
    for (const s of [-1, 1])
      for (let k = 0; k < 9; k++) {
        const [x, z] = [s * (17 + k * 3.4), 14 + k * 8.5]
        const y = height(x, z)
        b.shape(rod, mat(x, y + 4, z, 0.07, 8, 0.07), hex('#5a4a38'), 0.2)
        this.sheet(
          b,
          [x, y + 7.8, z],
          [x + s * 1.3, y + 7.8, z + 0.3],
          5.2,
          k % 3 === 1 ? hex('#e8a51c') : red,
          k,
        )
        if (k % 2) {
          const [sx, sz] = [x + s * 6, z + 2]
          b.box(sx, y + 0.9, sz, 3.4, 0.1, 2, hex('#8a6a48'))
          for (const [i, j] of [
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
          ])
            b.shape(rod, mat(sx + i * 1.6, y + 1.2, sz + j, 0.05, 2.4, 0.05), hex('#5a4a38'))
          b.shape(cone, mat(sx, y + 2.9, sz, 2.6, 1.1, 2), k % 4 === 1 ? red : hex('#d8d0b8'), 0.05)
        }
      }
    this.add(b)
  }

  // --- Bali ---
  private bali(height: (x: number, z: number) => number) {
    const b = new Bricks()
    const stone = hex('#6a5a52')
    const brick = hex('#b0482c')
    const put = (x: number, z: number) => [x, height(x, z), z] as const
    // A split gate: one tower cut down the middle
    const [gx, gy, gz] = put(-27, 17)
    for (const s of [-1, 1])
      for (let k = 0; k < 9; k++) {
        const w = 3.6 - k * 0.36
        b.box(
          gx + s * (1.5 + w / 2),
          gy + 0.7 + k * 1.05,
          gz,
          w,
          1.08,
          2.6 - k * 0.2,
          k % 2 ? brick : stone,
        )
        b.box(gx + s * (1.5 + w - 0.1), gy + 1.3 + k * 1.05, gz, 0.6, 0.5, 2.9 - k * 0.2, stone)
      }
    // Bent bamboo poles with hanging palm leaf
    for (const [x, z, s] of [
      [-12, 13, 1],
      [12, 11, -1],
      [-19, 24, 1],
      [22, 21, -1],
      [-34, 8, 1],
      [31, 9, -1],
      [40, 20, -1],
    ] as const) {
      const [px, py, pz] = put(x, z)
      const p = (t: number) =>
        [
          px + s * Math.max(0, t - 0.45) ** 2 * 8.4,
          py + Math.sin(Math.min(1, t * 0.86) * 1.72) * 8.6,
          pz,
        ] as const
      for (let k = 0; k < 14; k++) {
        b.bar(p(k / 14), p((k + 1) / 14), 0.07 - k * 0.003, hex('#c9a94a'), 0.2)
        if (k > 2) {
          const q = p(k / 14)
          this.sheet(
            b,
            [q[0] - 0.22, q[1], q[2]],
            [q[0] + 0.22, q[1], q[2]],
            0.6,
            k % 2 ? hex('#e8d27a') : hex('#8aa63a'),
            k,
          )
        }
      }
      const e = p(1)
      this.sheet(b, [e[0] - 0.3, e[1], e[2]], [e[0] + 0.3, e[1], e[2]], 2.1, hex('#f0dc8c'), 3)
      b.shape(ball, mat(e[0], e[1] - 2.2, e[2], 0.26, 0.34, 0.26), hex('#e8c23a'), 0.1)
    }
    // Tall umbrellas with fringes, and flags along the beach
    for (let k = 0; k < 9; k++) {
      const [x, y, z] = put(
        -24 + k * 6.6 + this.rand() * 2,
        5 + this.rand() * 13 + Math.abs(k - 4) * 1.4,
      )
      if (Math.abs(x) < 7) continue
      const c = [hex('#ffd23e'), hex('#fff4dc'), hex('#e4262c')][k % 3]
      b.shape(rod, mat(x, y + 1.5, z, 0.035, 3, 0.035), hex('#8a5a30'))
      for (let i = 0; i < 2; i++) {
        b.shape(
          new ConeGeometry(1, 1, 16, 1, true),
          mat(x, y + 2.8 + i * 0.75, z, 1.05 - i * 0.42, 0.42, 1.05 - i * 0.42),
          c,
          0.05,
        )
        b.shape(
          new CylinderGeometry(1, 1, 1, 16, 1, true),
          mat(x, y + 2.52 + i * 0.75, z, 1.05 - i * 0.42, 0.16, 1.05 - i * 0.42),
          hex('#c2185b'),
          0.05,
        )
      }
    }
    // Two painted boats
    for (const [x, z, a, c] of [
      [34, 40, 0.5, '#1668c7'],
      [44, 43, 0.35, '#e4262c'],
    ] as const) {
      const [px, , pz] = put(x, z)
      const y = Math.max(height(x, z), -0.4) + 0.5
      b.box(px, y, pz, 0.9, 0.6, 5.4, hex(c), 0.3, a)
      b.box(px, y + 0.32, pz, 1, 0.08, 5.6, hex('#fff4dc'), 0.3, a)
      for (const s of [-1, 1]) {
        b.box(
          px + Math.cos(a) * s * 1.7,
          y - 0.1,
          pz - Math.sin(a) * s * 1.7,
          0.14,
          0.14,
          4.6,
          hex('#fff4dc'),
          0.2,
          a,
        )
        for (const e of [-1.3, 1.3])
          b.bar(
            [px + Math.sin(a) * e, y + 0.3, pz + Math.cos(a) * e],
            [
              px + Math.cos(a) * s * 1.7 + Math.sin(a) * e,
              y,
              pz - Math.sin(a) * s * 1.7 + Math.cos(a) * e,
            ],
            0.05,
            hex('#c9a94a'),
          )
      }
    }
    this.add(b)
  }
  dispose() {
    for (const t of this.trash) t.dispose()
  }
}

/** People seen from afar, a few hundred at once. */
export class Crowd {
  readonly meshes: M[] = []
  readonly casts: M[] = []
  constructor(spots: readonly (readonly [number, number, number, number])[]) {
    const skins = P('#8a5a3c', '#6a4028', '#b8805a', '#d8a884')
    const mt = hardMaterial({ many: true })
    const mc = castMaterial(true)
    const kinds = 12
    for (let k = 0; k < kinds; k++) {
      const mine = spots.filter((_, i) => i % kinds === k)
      if (!mine.length) continue
      const h = new Hard()
      const skin = skins[k % 4]
      const top = cloth[k % cloth.length]
      const low = P('#2a3348', '#c9b48a', '#3a2a2c', '#e8dcc4')[k % 4]
      const arms = k % 3
      for (const s of [-1, 1]) {
        h.add(rod, mat(s * 0.09, 0.42, 0, 0.075, 0.84, 0.085), low, 0.1)
        const up = arms === 0 ? 1 : arms === 1 && s > 0 ? 1 : 0
        h.add(
          rod,
          mat(
            s * (up ? 0.3 : 0.25),
            up ? 1.58 : 1.1,
            up ? 0.1 : 0,
            0.045,
            0.6,
            0.045,
            0,
            up ? 0.35 : 0,
            up ? s * -0.45 : s * 0.12,
          ),
          up ? skin : top,
          0.1,
        )
      }
      h.add(ball, mat(0, 1.12, 0, 0.21, 0.36, 0.14), top, 0.1)
      if (k % 4 === 1) h.add(cone, mat(0, 0.62, 0, 0.32, 1, 0.3), top, 0.1)
      h.add(ball, mat(0, 1.6, 0.01, 0.1, 0.13, 0.115), skin, 0.3)
      h.add(
        ball,
        mat(0, 1.65, -0.02, 0.108, 0.115, 0.115),
        k % 5 === 2 ? hex('#d8d2c8') : [0.012, 0.01, 0.01],
        0.2,
      )
      const base = h.build()
      const g = new InstancedBufferGeometry()
      for (const n of ['position', 'normal', 'tint', 'uv']) g.setAttribute(n, base.getAttribute(n))
      g.setIndex(base.index)
      g.setAttribute(
        'place',
        new InstancedBufferAttribute(
          new Float32Array(mine.flatMap(([x, y, z], i) => [x, y, z, 0.92 + ((i * 7) % 5) * 0.035])),
          4,
        ),
      )
      g.setAttribute(
        'more',
        new InstancedBufferAttribute(new Float32Array(mine.flatMap(([, , , a]) => [a, 0])), 2),
      )
      g.instanceCount = mine.length
      const [m, c] = [new M(g, mt), new M(g, mc)]
      m.frustumCulled = c.frustumCulled = false
      this.meshes.push(m)
      this.casts.push(c)
    }
  }
  dispose() {
    for (const m of [...this.meshes, ...this.casts]) {
      m.geometry.dispose()
      ;(m.material as ShaderMaterial).dispose()
    }
  }
}

const FAR_V = /* glsl */ `
attribute vec4 home;
attribute vec4 way;
attribute vec3 paint;
uniform float uTime;
varying vec3 vCol;
varying float vLit;
uniform vec3 uCam, uSun;
void main() {
  // Far kites: tug, drift, tug again
  float t = uTime * way.w + way.x * 40.;
  vec3 c = home.xyz + vec3(sin(t * .31) * 6. + sin(t * .9) * 1.6, sin(t * .43 + 1.) * 4. + max(0., sin(t * .23)) * 5., cos(t * .27) * 6.);
  float a = sin(t * .7) * .5 + sin(t * 1.9) * .2;
  vec3 p = position * home.w;
  p = vec3(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a), 0.);
  vec3 z = normalize(uCam - c), x = normalize(cross(vec3(0., 1., 0.), z)), y = cross(z, x);
  vec3 w = c + x * p.x + y * p.y;
  vCol = position.x > 0. ? paint : mix(paint, vec3(.95, .8, .5), way.y);
  vLit = .32 + .5 * max(dot(-z, uSun), 0.);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
}`
const FAR_F = /* glsl */ `
precision highp float;
varying vec3 vCol;
varying float vLit;
uniform vec3 uSunCol;
void main() { gl_FragColor = vec4(vCol * uSunCol * vLit, 0.); }`
/** The rest of the sky: hundreds of kites that nobody here is flying. */
export function farKites(
  n: number,
  seed: number,
  low: number,
  high: number,
  near: number,
  far: number,
): Mesh {
  const base = new BufferGeometry()
  const pos = [
    0, 0.6, 0, -0.55, 0.06, 0, 0, 0.06, 0, 0.55, 0.06, 0, 0, -0.55, 0, -0.12, -0.72, 0, 0.12, -0.72,
    0, 0, -0.5, 0,
  ]
  base.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', base.getAttribute('position'))
  g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3, 7, 5, 6])
  const r = rng(seed)
  const paints = P('#e4262c', '#f59a00', '#c2185b', '#13966b', '#1668c7', '#8a2be2', '#fff4dc')
  const home: number[] = []
  const way: number[] = []
  const paint: number[] = []
  for (let k = 0; k < n; k++) {
    const a = (r() - 0.5) * 3.4
    const d = near + r() ** 0.7 * (far - near)
    home.push(
      Math.sin(a) * d,
      low + r() * (high - low),
      Math.cos(a) * d,
      1.5 + r() * 1.6 + d * 0.006,
    )
    way.push(r(), r() < 0.5 ? 0.7 : 0, 0, 0.7 + r() * 0.7)
    paint.push(...paints[Math.floor(r() * paints.length)])
  }
  g.setAttribute('home', new InstancedBufferAttribute(new Float32Array(home), 4))
  g.setAttribute('way', new InstancedBufferAttribute(new Float32Array(way), 4))
  g.setAttribute('paint', new InstancedBufferAttribute(new Float32Array(paint), 3))
  g.instanceCount = n
  const m = new M(
    g,
    new ShaderMaterial({
      uniforms: { uTime: U.uTime, uCam: U.uCam, uSun: U.uSun, uSunCol: U.uSunCol },
      vertexShader: FAR_V,
      fragmentShader: FAR_F,
      side: 2,
    }),
  )
  m.frustumCulled = false
  return m
}
