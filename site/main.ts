import './style.css'
import {
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
} from 'three'
import { damp, wrapAngle } from '../engine/core/math'
import { leaveCleanly } from '../engine/leave'
import { TOYS, type Toy } from './toys'

/** Room, sunlight and sky for each game, and where its light comes from. */
const MOODS = [
  { ground: '#f7dc6b', sun: '#fff1cf', sky: '#fff6d8', from: [-4, 7, 5], power: 3.1 },
  { ground: '#9fd3dc', sun: '#fff3dc', sky: '#d7f2f7', from: [5, 7, 4], power: 3 },
  { ground: '#f7a8c4', sun: '#fff0dc', sky: '#ffdce8', from: [-5, 7, 4], power: 3 },
  { ground: '#8fc9f0', sun: '#ffe6bd', sky: '#dcefff', from: [4, 8, 5], power: 3.1 },
  { ground: '#c9d6e6', sun: '#f3f7ff', sky: '#e6eefb', from: [-5, 8, 2], power: 2.9 },
  { ground: '#f3a184', sun: '#ffc08a', sky: '#ffd6c2', from: [-5, 6, 5], power: 3.3 },
] as const
const items = [...document.querySelectorAll<HTMLLIElement>('#games li')]
const links = items.map((li) => li.querySelector('a')!)
const still = matchMedia('(prefers-reduced-motion: reduce)')
let now = 0
/** How far from the middle of the table each scene stands */
const RING = 6.3

function choose(k: number) {
  now = (k + items.length) % items.length
  document.body.dataset.game = String(now)
  items.forEach((li, i) => {
    li.classList.toggle('on', i === now)
  })
}

function table(canvas: HTMLCanvasElement) {
  // Asked for here, so that a computer without 3D gets the plain list and no error.
  const context = canvas.getContext('webgl2', {
    antialias: true,
    powerPreference: 'high-performance',
  })
  if (!context) {
    canvas.hidden = true
    return
  }
  const gl = new WebGLRenderer({ canvas, context })
  gl.outputColorSpace = SRGBColorSpace
  gl.toneMapping = NeutralToneMapping
  gl.shadowMap.enabled = true
  gl.shadowMap.type = PCFShadowMap
  leaveCleanly(gl)
  const scene = new Scene()

  const room = new Color(MOODS[0].ground)
  scene.background = room
  const cam = new PerspectiveCamera(30, 1, 0.1, 80)
  const sky = new HemisphereLight(MOODS[0].sky, '#a08870', 1.5)
  const sun = new DirectionalLight(MOODS[0].sun, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 24 })
  sun.shadow.radius = 5
  sun.shadow.normalBias = 0.03
  sun.target.position.set(0, 0, RING - 0.3)
  scene.add(sky, sun, sun.target)
  // The table: a wide disc that turns, with the scenes spread evenly round it
  const disc = new Group()
  scene.add(disc)
  const wood = new Mesh(
    new CylinderGeometry(RING + 3.7, RING + 3.7, 0.3, 140),
    new MeshStandardMaterial({ color: new Color('#ffffff'), roughness: 0.6 }),
  )
  wood.position.y = -0.66
  wood.receiveShadow = true
  disc.add(wood)
  const floor = new Mesh(new PlaneGeometry(80, 80), new ShadowMaterial({ opacity: 0.14 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -2.2
  floor.receiveShadow = true
  scene.add(floor)
  const toys: (Toy | null)[] = TOYS.map(() => null)
  const holders = TOYS.map((_, k) => {
    const g = new Group()
    const a = (k / TOYS.length) * Math.PI * 2
    g.position.set(Math.sin(a) * RING, 0, Math.cos(a) * RING)
    g.rotation.y = a
    disc.add(g)
    return g
  })
  TOYS.forEach(async (make, k) => {
    try {
      const t = await make()
      toys[k] = t
      t.group.scale.setScalar(0.001)
      holders[k].add(t.group)
    } catch (e) {
      // One missing model must not take the page down: the list still works.
      console.error(e)
    }
  })

  let turn = 0
  let spin = 0
  let drag: { id: number; x: number; from: number; moved: number } | null = null
  let tip = { x: 0, y: 0 }
  const size = () => {
    gl.setPixelRatio(Math.min(devicePixelRatio, 2))
    gl.setSize(innerWidth, innerHeight, false)
    cam.aspect = innerWidth / innerHeight
    const tall = innerHeight > innerWidth
    // Leave room for the card: beside it on wide screens, above it on phones
    const w = innerWidth
    const h = innerHeight
    if (tall) cam.setViewOffset(w, h, 0, h * 0.24, w, h)
    else cam.setViewOffset(w, h, -Math.min(212, w * 0.2), 0, w, h)
    cam.updateProjectionMatrix()
  }
  size()
  addEventListener('resize', size)
  const quarter = (Math.PI * 2) / TOYS.length
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, from: turn, moved: 0 }
  })
  canvas.addEventListener('pointermove', (e) => {
    tip = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }
    if (drag?.id !== e.pointerId) return
    drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x))
    turn = drag.from + ((e.clientX - drag.x) / innerWidth) * 3.4
    const k = Math.round(-turn / quarter)
    const n = TOYS.length
    const at = ((k % n) + n) % n
    if (at !== now) choose(at)
  })
  const ray = new Raycaster()
  const end = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return
    const tap = drag.moved < 6
    drag = null
    if (!tap || e.type !== 'pointerup') return
    ray.setFromCamera(
      new Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
      cam,
    )
    const hit = holders.findIndex((h) => ray.intersectObject(h, true).length > 0)
    if (hit === now) links[now].click()
    else if (hit >= 0) choose(hit)
  }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)

  let last = performance.now()
  let t = 0
  const mix = new Color()
  const pos = [...MOODS[0].from] as number[]
  let raf = 0
  const frame = (at: number) => {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.05, Math.max(0, at - last) / 1000)
    last = at
    t += still.matches ? 0 : dt
    if (!drag) {
      const off = wrapAngle(-now * quarter - turn)
      if (still.matches) turn += off
      else {
        spin += (off * 46 - spin * 11.5) * dt
        turn += spin * dt
      }
    } else spin = 0
    disc.rotation.y = turn
    const m = MOODS[now]
    const k = still.matches ? 1 : 1 - Math.exp(-dt * 4.5)
    room.lerp(mix.set(m.ground), k)
    sun.color.lerp(mix.set(m.sun), k)
    sky.color.lerp(mix.set(m.sky), k)
    sun.intensity = damp(sun.intensity, m.power, 4, dt)
    for (let i = 0; i < 3; i++) pos[i] += (m.from[i] - pos[i]) * k
    sun.position.set(pos[0], pos[1], pos[2] + RING - 0.3)
    toys.forEach((toy, i) => {
      if (!toy) return
      const s = damp(toy.group.scale.x, i === now ? 1.08 : 0.86, 5, dt)
      toy.group.scale.setScalar(still.matches ? 1 : s)
      // Scenes at the back only need to move when they come round.
      if (Math.abs(wrapAngle(turn + i * quarter)) < 2 || toy.group.scale.x < 0.5)
        toy.tick(t + i * 7, dt)
    })
    const tall = innerHeight > innerWidth
    const far = tall ? 19 : 14.2
    const [px, py] = still.matches || drag ? [0, 0] : [tip.x, tip.y]
    cam.position.x = damp(cam.position.x, px * 1.1, 3, dt)
    cam.position.y = damp(cam.position.y || 5.6, (tall ? 7.4 : 5.4) - py * 0.7, 3, dt)
    cam.position.z = RING + far * 0.93
    cam.lookAt(0, 0.75, RING - 0.5)
    gl.render(scene, cam)
  }
  raf = requestAnimationFrame(frame)
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf)
    if (!document.hidden) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  })
  canvas.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(raf)
    canvas.hidden = true
    document.body.classList.remove('live')
  })
  document.body.classList.add('live')
}

items.forEach((li, k) => {
  li.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') choose(k)
  })
  links[k].addEventListener('focus', () => choose(k))
})
addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  if (!step || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  choose(now + step)
  links[now].focus()
})
choose(0)
try {
  table(document.getElementById('table') as HTMLCanvasElement)
} catch {
  // No 3D here: the list is a complete page by itself.
  document.getElementById('table')!.hidden = true
}
