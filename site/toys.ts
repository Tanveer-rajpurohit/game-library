import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three'
import { rng } from '../engine/core/math'
import rally from '../engine/vehicles/rally.car?url'
import sloop from '../engine/vehicles/sloop.car?url'
import { unpack, unzip } from '../engine/vehicles/unpack'

/** One small scene on the table. `tick` moves it. */
export interface Toy {
  group: Group
  tick(t: number, dt: number): void
}
const colour = (c: string) => new Color().setStyle(c, SRGBColorSpace)
const paint = (c: string, rough = 0.62, metal = 0) =>
  new MeshStandardMaterial({
    color: colour(c),
    roughness: rough,
    metalness: metal,
    side: DoubleSide,
  })
function mesh(g: BufferGeometry, m: MeshStandardMaterial, to: Object3D, x = 0, y = 0, z = 0) {
  const o = new Mesh(g, m)
  o.position.set(x, y, z)
  o.castShadow = o.receiveShadow = true
  to.add(o)
  return o
}

/** A model file, each kind of material given one flat colour, like a painted miniature. */
async function model(url: string, paints: Record<number, string>, rough = 0.5) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Could not load a model (${res.status})`)
  return unpack(await unzip(res.body)).map((p) => {
    const n = p.position.length / 3
    const pos = new Float32Array(p.position.length)
    const col = new Float32Array(p.position.length)
    const c = new Map<number, Color>()
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 3; i++)
        pos[k * 3 + i] = (p.position[k * 3 + i] / 65535) * p.size + p.base[i]
      const m = p.extra[k * 4]
      if (!c.has(m)) c.set(m, colour(paints[m] ?? '#1b1b1f'))
      const shade = 0.45 + 0.55 * (p.extra[k * 4 + 1] / 255)
      const q = c.get(m)!
      col.set([q.r * shade, q.g * shade, q.b * shade], k * 3)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('normal', new BufferAttribute(p.normal, 4, true))
    g.setAttribute('color', new BufferAttribute(col, 3))
    g.setIndex(new BufferAttribute(p.index, 1))
    return new Mesh(
      g,
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: rough,
        metalness: 0,
        side: DoubleSide,
      }),
    )
  })
}
const solid = (o: Mesh) => {
  o.castShadow = o.receiveShadow = true
  return o
}
/** The round slab every scene stands on, with a turned edge. */
function slab(to: Object3D, top: string, side: string, high = 0.5) {
  const p = [
    [0, -high],
    [2.92, -high],
    [3, -high + 0.08],
    [3, -0.06],
    [2.94, 0],
  ].map(([x, y]) => new Vector2(x, y))
  mesh(new LatheGeometry(p, 72), paint(side, 0.7), to)
  mesh(new CylinderGeometry(2.95, 2.95, 0.02, 72), paint(top, 0.85), to)
}
function pine(
  to: Object3D,
  x: number,
  y: number,
  z: number,
  s: number,
  green: string,
  snow = false,
) {
  const g = new Group()
  g.position.set(x, y, z)
  g.scale.setScalar(s)
  to.add(g)
  mesh(new CylinderGeometry(0.06, 0.08, 0.3, 7), paint('#5b3a22'), g, 0, 0.12)
  const m = paint(green, 0.9)
  const w = paint('#f4f7fb', 0.95)
  for (let k = 0; k < 4; k++) {
    mesh(new ConeGeometry(0.44 - k * 0.09, 0.46, 9), m, g, 0, 0.42 + k * 0.25)
    if (snow) mesh(new ConeGeometry(0.31 - k * 0.07, 0.24, 9), w, g, 0, 0.54 + k * 0.25)
  }
}

/** A corner of the cliff road with somebody's board left rolling on it. */
function brakes(): Toy {
  const group = new Group()
  slab(group, '#ee7a26', '#c9540f')
  // Rock rising behind the road in rough steps
  const rand = rng(5)
  const rock = [paint('#ee7a26', 0.9), paint('#d9601a', 0.9), paint('#f39a4d', 0.9)]
  for (let k = 0; k < 15; k++) {
    const a = 2.3 + k * 0.155
    const r = 2.25 + (k % 2) * 0.24
    const h = 0.7 + rand() * 1.4 * Math.sin(((k + 1) / 16) * Math.PI) + 0.25
    const o = mesh(
      new BoxGeometry(0.62, h, 0.66),
      rock[k % 3],
      group,
      Math.sin(a) * r,
      h / 2,
      Math.cos(a) * r,
    )
    o.rotation.set((rand() - 0.5) * 0.12, a + rand() * 0.4, (rand() - 0.5) * 0.12)
    if (k % 2)
      pine(group, Math.sin(a) * r, h - 0.04, Math.cos(a) * r, 0.5 + rand() * 0.22, '#1f7a44')
  }
  // The road, a flat band cut off where it leaves the slab
  const band: number[] = []
  const N = 60
  const at = (k: number, w: number) => {
    const a = 0.72 + (k / N) * 2.3
    const [x, z] = [1.5 + Math.cos(a) * (3.1 + w), 2.1 - Math.sin(a) * (3.1 + w)]
    const r = Math.hypot(x, z)
    const c = r > 2.93 ? 2.93 / r : 1
    return [x * c, 0.028, z * c]
  }
  for (let k = 0; k < N; k++)
    for (const [a, w] of [
      [k, -0.62],
      [k + 1, 0.62],
      [k + 1, -0.62],
      [k, -0.62],
      [k, 0.62],
      [k + 1, 0.62],
    ])
      band.push(...at(a, w))
  const strip = new BufferGeometry()
  strip.setAttribute('position', new Float32BufferAttribute(band, 3))
  strip.setAttribute(
    'normal',
    new Float32BufferAttribute(
      band.map((_, k) => (k % 3 === 1 ? 1 : 0)),
      3,
    ),
  )
  mesh(strip, paint('#c9bfa8', 0.95), group).castShadow = false
  for (let k = 0; k < 9; k++) {
    const a = 0.98 + k * 0.2
    const d = mesh(
      new BoxGeometry(0.07, 0.012, 0.34),
      paint('#f4c21a'),
      group,
      1.5 + Math.cos(a) * 3.1,
      0.045,
      2.1 - Math.sin(a) * 3.1,
    )
    d.rotation.y = a
  }
  // The board, ten times too big, and a cat-eared helmet
  const board = new Group()
  board.position.set(-0.2, 0.45, 0.4)
  board.rotation.set(0, 0.95, 0)
  group.add(board)
  const deck = new CylinderGeometry(1, 1, 0.055, 48)
  const q = deck.getAttribute('position')
  for (let k = 0; k < q.count; k++) {
    const [x, z] = [q.getX(k), q.getZ(k)]
    q.setX(k, Math.sign(x) * Math.abs(x) ** 0.8 * 0.4)
    q.setZ(k, z * 1.5)
    q.setY(k, q.getY(k) + Math.max(0, Math.abs(z) - 0.72) ** 2 * 1.2)
  }
  deck.computeVertexNormals()
  mesh(deck, paint('#e0457b', 0.4), board)
  const grip = deck.clone().scale(0.97, 0.4, 0.985)
  mesh(grip, paint('#17181b', 0.95), board, 0, 0.022)
  const wheels: Mesh[] = []
  for (const z of [-0.95, 0.95]) {
    mesh(new BoxGeometry(0.62, 0.07, 0.12), paint('#c9ccd2', 0.3, 0.8), board, 0, -0.14, z)
    for (const x of [-0.36, 0.36]) {
      const w = mesh(
        new CylinderGeometry(0.17, 0.17, 0.18, 24),
        paint('#f28a1c', 0.45),
        board,
        x,
        -0.22,
        z,
      )
      w.rotation.z = Math.PI / 2
      wheels.push(w)
    }
  }
  const hat = new Group()
  hat.position.set(-0.05, 0.25, -0.15)
  hat.rotation.set(-0.06, -0.5, 0)
  board.add(hat)
  const teal = paint('#18b3a4', 0.3)
  mesh(
    new SphereGeometry(0.42, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.9, 1, 1.12),
    teal,
    hat,
  )
  for (const x of [-1, 1]) {
    const e = mesh(new ConeGeometry(0.15, 0.34, 4), teal, hat, x * 0.23, 0.42, 0.04)
    e.rotation.z = x * -0.32
  }
  return {
    group,
    tick(t) {
      board.position.y = 0.45 + Math.sin(t * 1.3) * 0.02
      board.rotation.z = Math.sin(t * 0.9) * 0.05
      board.position.x = -0.2 + Math.sin(t * 0.55) * 0.22
      board.position.z = 0.4 + Math.cos(t * 0.55 + 0.6) * 0.2
      for (const w of wheels) w.rotation.x = t * 3
    },
  }
}

/** The sloop in a dish of moving water. */
async function cannons(): Promise<Toy> {
  const group = new Group()
  slab(group, '#0d5a78', '#0a3f57')
  const [hull] = await model(sloop, {
    0: '#8a4a24',
    14: '#b3261e',
    8: '#d8a868',
    1: '#4a2a18',
    6: '#26262b',
    5: '#e0a83a',
    2: '#ffd98a',
    13: '#3b2a1c',
    10: '#0d0d10',
  })
  const ship = new Group()
  ship.scale.setScalar(0.185)
  ship.add(solid(hull))
  group.add(ship)
  const cloth = paint('#f3ead2', 0.95)
  const sails: { g: BufferGeometry; base: Float32Array }[] = []
  for (const [y0, y1, w0, w1] of [
    [7.6, 11.4, 4.6, 3.9],
    [11.9, 15.8, 3.9, 2.9],
    [16.3, 19, 2.8, 2],
  ]) {
    const g = new PlaneGeometry(1, 1, 14, 8)
    const p = g.getAttribute('position')
    for (let k = 0; k < p.count; k++) {
      const u = p.getX(k) + 0.5
      const v = p.getY(k) + 0.5
      const w = w0 + (w1 - w0) * v
      p.setXYZ(
        k,
        (u - 0.5) * 2 * w,
        y0 + (y1 - y0) * v,
        1.65 + Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v + 0.08)) * 1.5,
      )
    }
    g.computeVertexNormals()
    sails.push({ g, base: Float32Array.from(p.array) })
    mesh(g, cloth, ship)
  }
  const flag = mesh(new PlaneGeometry(2.6, 1.1, 8, 1), paint('#17181b', 0.9), ship, 0, 20.9, -0.7)
  flag.rotation.y = Math.PI / 2
  // Water: a round sheet whose corners move
  const water = new PlaneGeometry(6, 6, 60, 60).rotateX(-Math.PI / 2)
  const wp = water.getAttribute('position')
  const m = paint('#1583a3', 0.18)
  m.flatShading = true
  const sea = mesh(water, m, group, 0, 0.1)
  sea.castShadow = false
  const inside = new Float32Array(wp.count)
  for (let k = 0; k < wp.count; k++) {
    const [x, z] = [wp.getX(k), wp.getZ(k)]
    const r = Math.hypot(x, z)
    if (r > 2.93) {
      wp.setX(k, (x / r) * 2.93)
      wp.setZ(k, (z / r) * 2.93)
    }
    inside[k] = r > 2.7 ? 0.35 : 1
  }
  const wave = (x: number, z: number, t: number) =>
    Math.sin(x * 1.7 + t * 1.5) * 0.07 +
    Math.sin(z * 2.3 - t * 1.2 + x) * 0.05 +
    Math.sin((x + z) * 4.1 + t * 2.2) * 0.022
  // An islet with one palm
  const isle = new Group()
  isle.position.set(1.95, 0.05, -1.25)
  group.add(isle)
  mesh(new SphereGeometry(0.72, 20, 12).scale(1, 0.42, 1), paint('#e9d29a', 0.95), isle)
  const bark = paint('#8a6238')
  for (let k = 0; k < 6; k++) {
    const s = mesh(
      new CylinderGeometry(0.05, 0.065, 0.24, 7),
      bark,
      isle,
      0.012 * k * k,
      0.36 + k * 0.21,
      0,
    )
    s.rotation.z = -0.05 * k
  }
  const leaf = paint('#3f9a45', 0.85)
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2
    const f = mesh(
      new SphereGeometry(0.42, 8, 6).scale(1, 0.09, 0.26),
      leaf,
      isle,
      0.3 + Math.cos(a) * 0.33,
      1.52,
      Math.sin(a) * 0.33,
    )
    f.rotation.set(0, -a, 0)
    f.rotateZ(-0.42)
  }
  const v = new Vector3()
  return {
    group,
    tick(t) {
      for (let k = 0; k < wp.count; k++) wp.setY(k, wave(wp.getX(k), wp.getZ(k), t) * inside[k])
      wp.needsUpdate = true
      const a = -0.7 + Math.sin(t * 0.25) * 0.18
      const y = (q: number) => wave(-0.35 + Math.sin(a) * q, 0.2 + Math.cos(a) * q, t)
      ship.position.set(-0.35, 0.08 + (y(1.2) + y(-1.2)) / 2, 0.2)
      ship.rotation.set(-(y(1.2) - y(-1.2)) * 0.6, a, 0.05 + Math.sin(t * 0.8) * 0.05, 'YXZ')
      for (const s of sails) {
        const p = s.g.getAttribute('position')
        for (let k = 0; k < p.count; k++) {
          v.fromArray(s.base, k * 3)
          p.setZ(k, 1.65 + (v.z - 1.65) * (0.92 + Math.sin(t * 2 + v.y) * 0.1))
        }
        p.needsUpdate = true
      }
      const f = flag.geometry.getAttribute('position')
      for (let k = 0; k < f.count; k++)
        f.setZ(k, Math.sin(t * 7 + f.getX(k) * 2.4) * 0.22 * (0.5 + f.getX(k) / 2.6))
      f.needsUpdate = true
    },
  }
}

/** A rally car sideways in the snow. */
async function lock(): Promise<Toy> {
  const group = new Group()
  slab(group, '#eef3f8', '#b9c7d6')
  const parts = await model(
    rally,
    {
      0: '#e8551f',
      1: '#1a1b1f',
      2: '#20262e',
      3: '#d2212a',
      4: '#fff4d8',
      5: '#ffa92e',
      6: '#c8ccd2',
      7: '#141416',
      8: '#f2f2ee',
      9: '#f7f4ea',
      10: '#0f0f12',
      11: '#1a1b1f',
      12: '#7d8188',
      13: '#141416',
      14: '#f2f2ee',
    },
    0.32,
  )
  const car = new Group()
  car.scale.setScalar(0.74)
  car.add(solid(parts[0]))
  const wheels: Group[] = []
  if (parts[1])
    for (const [x, z] of [
      [0.72, 1.2],
      [-0.72, 1.2],
      [0.72, -1.2],
      [-0.72, -1.2],
    ]) {
      const g = new Group()
      const w = solid(parts[1].clone())
      if (x < 0) w.rotation.y = Math.PI
      g.position.set(x, 0.31, z)
      g.add(w)
      car.add(g)
      wheels.push(g)
    }
  group.add(car)
  const rand = rng(8)
  for (let k = 0; k < 11; k++) {
    const a = 1.7 + k * 0.29
    pine(
      group,
      Math.sin(a) * (2.1 + rand() * 0.55),
      0,
      Math.cos(a) * (2.1 + rand() * 0.55),
      0.75 + rand() * 0.75,
      '#2c5a49',
      true,
    )
  }
  const white = paint('#f7fafd', 0.95)
  for (let k = 0; k < 9; k++)
    mesh(
      new SphereGeometry(0.3 + rand() * 0.45, 14, 10).scale(1.4, 0.36, 1),
      white,
      group,
      Math.sin(k * 0.7) * 2.4,
      0,
      Math.cos(k * 0.7) * 2.4,
    )
  // Ruts, and snow thrown up behind
  for (const x of [-0.42, 0.42]) {
    const r = mesh(
      new TorusGeometry(2.6 + x, 0.075, 4, 60, 2.1),
      paint('#c3d0dc', 0.95),
      group,
      1.7,
      0,
      -1.3,
    )
    r.rotation.set(-Math.PI / 2, 0, 2.2)
  }
  const puffs = Array.from({ length: 16 }, () =>
    mesh(new IcosahedronGeometry(0.16, 1), white, group),
  )
  return {
    group,
    tick(t) {
      const slip = Math.sin(t * 0.8) * 0.16
      car.position.set(-0.1, 0.03 + Math.abs(Math.sin(t * 9)) * 0.008, 0.5)
      car.rotation.set(0, 1.0 + slip, Math.sin(t * 0.8) * 0.03)
      wheels.forEach((w, k) => {
        w.rotation.set(t * 11, k < 2 ? -0.5 - slip : 0, 0, 'YXZ')
      })
      puffs.forEach((p, k) => {
        const q = (t * 0.9 + k / 16) % 1
        const a = 1.0 + slip + Math.PI + ((k % 5) - 2) * 0.16
        p.position.set(
          -0.1 + Math.sin(a) * (1.1 + q * 1.3),
          0.12 + Math.sin(q * Math.PI) * 0.5,
          0.5 + Math.cos(a) * (1.1 + q * 1.3),
        )
        p.scale.setScalar(0.4 + q * 1.5 * (1 - q * 0.75))
      })
    },
  }
}

/** A jet banking over a floor of evening cloud. */
function sun(): Toy {
  const group = new Group()
  slab(group, '#f6b08a', '#d97a5a')
  const rand = rng(3)
  const cloud = paint('#ffe6d6', 0.98)
  for (let k = 0; k < 46; k++) {
    const a = rand() * 6.28
    const r = Math.sqrt(rand()) * 2.6
    mesh(
      new SphereGeometry(0.28 + rand() * 0.5, 16, 12).scale(1.3, 0.62, 1.1),
      cloud,
      group,
      Math.sin(a) * r,
      0.04 + rand() * 0.1,
      Math.cos(a) * r,
    )
  }
  const disc = mesh(
    new SphereGeometry(0.62, 32, 20),
    new MeshStandardMaterial({
      color: colour('#ff7a33'),
      emissive: colour('#ff6a1f'),
      emissiveIntensity: 1.1,
    }),
    group,
    -1.2,
    0.72,
    -1.9,
  )
  disc.castShadow = false
  const jet = new Group()
  group.add(jet)
  const body = paint('#eceff2', 0.35)
  const dark = paint('#2b3440', 0.4)
  const red = paint('#d8392b', 0.4)
  const tube = [
    [0, 1.75],
    [0.05, 1.5],
    [0.12, 1.15],
    [0.19, 0.6],
    [0.22, 0],
    [0.21, -0.7],
    [0.17, -1.15],
    [0.12, -1.2],
  ].map(([r, y]) => new Vector2(r, y))
  const f = mesh(new LatheGeometry(tube, 24), body, jet)
  f.rotation.x = Math.PI / 2
  const n = mesh(new ConeGeometry(0.055, 0.32, 16), red, jet, 0, 0, 1.68)
  n.rotation.x = Math.PI / 2
  mesh(new SphereGeometry(0.15, 20, 14).scale(0.85, 0.9, 2.5), dark, jet, 0, 0.17, 0.72)
  const wing = (pts: number[][], y: number, m: MeshStandardMaterial, up = false) => {
    const g = new BufferGeometry()
    const p: number[] = []
    for (const s of [0.018, -0.018])
      for (const [a, b] of pts) p.push(...(up ? [s, a, b] : [a, y + s, b]))
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.setIndex([
      0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3, 3, 6, 7,
    ])
    const flat = g.toNonIndexed()
    flat.computeVertexNormals()
    mesh(flat, m, jet)
  }
  for (const s of [1, -1]) {
    wing(
      [
        [s * 0.15, 0.55],
        [s * 1.35, -0.55],
        [s * 1.35, -0.8],
        [s * 0.15, -0.72],
      ],
      0,
      body,
    )
    wing(
      [
        [s * 1.2, -0.42],
        [s * 1.35, -0.55],
        [s * 1.35, -0.8],
        [s * 1.2, -0.79],
      ],
      0.004,
      red,
    )
    wing(
      [
        [s * 0.12, -0.82],
        [s * 0.66, -1.28],
        [s * 0.66, -1.42],
        [s * 0.12, -1.28],
      ],
      0.02,
      body,
    )
    const e = mesh(new CylinderGeometry(0.085, 0.075, 0.42, 16), dark, jet, s * 0.1, -0.02, -1.22)
    e.rotation.x = Math.PI / 2
  }
  wing(
    [
      [0.15, -0.55],
      [0.82, -1.18],
      [0.82, -1.38],
      [0.12, -1.24],
    ],
    0,
    body,
    true,
  )
  wing(
    [
      [0.66, -1.03],
      [0.82, -1.18],
      [0.82, -1.38],
      [0.66, -1.345],
    ],
    0,
    red,
    true,
  )
  const flame = mesh(
    new ConeGeometry(0.08, 0.7, 14),
    new MeshStandardMaterial({
      color: colour('#ffb257'),
      emissive: colour('#ff8a2b'),
      emissiveIntensity: 2.4,
    }),
    jet,
    0,
    -0.02,
    -1.75,
  )
  flame.rotation.x = -Math.PI / 2
  flame.castShadow = false
  return {
    group,
    tick(t) {
      jet.position.set(0.15 + Math.sin(t * 0.7) * 0.3, 1.55 + Math.sin(t * 1.1) * 0.12, 0.35)
      jet.rotation.set(
        -0.12 + Math.sin(t * 1.1) * 0.05,
        0.85 + Math.sin(t * 0.35) * 0.12,
        -0.5 - Math.cos(t * 0.7) * 0.3,
        'YXZ',
      )
      flame.scale.set(1, 0.8 + Math.random() * 0.4, 1)
    },
  }
}
export const TOYS: readonly (() => Toy | Promise<Toy>)[] = [brakes, cannons, lock, sun]
