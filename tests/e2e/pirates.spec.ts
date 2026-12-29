import { expect, test } from './help'
import { mode, open, play, ready, sail } from './pirates.help'

const saved = (more: Record<string, unknown> = {}) => ({
  voyage: {
    captain: 'crow',
    crew: ['marrow', 'tom'],
    ship: 'sloop',
    gold: 900,
    hull: 1,
    pieces: [],
    dug: [],
    x: -60,
    z: -140,
    yaw: -0.9,
    ...more,
  },
})

test('P1: choose a captain, set sail, steer, change sail and shot', async ({ page }) => {
  await open(page)
  await page.locator('#cast label', { hasText: 'Red Marrow' }).click()
  await expect(page.locator('#perk')).toContainText('Gunner')
  await sail(page)
  expect(await play(page, (g) => g.voyage.progress.captain)).toBe('marrow')
  await expect(page.locator('#goal')).toContainText('Hog Isle')
  await page.keyboard.press('KeyW')
  await page.keyboard.press('KeyW')
  await expect(page.locator('#sails i.on')).toHaveCount(3)
  await expect
    .poll(() => play(page, (g) => g.voyage.ship.speed), { timeout: 15000 })
    .toBeGreaterThan(3)
  const yaw = await play(page, (g) => g.voyage.ship.yaw)
  await page.keyboard.down('KeyD')
  await expect.poll(() => play(page, (g, y) => g.voyage.ship.yaw - y, yaw)).toBeLessThan(-0.15)
  await page.keyboard.up('KeyD')
  await page.keyboard.press('KeyF')
  await expect(page.locator('#shot')).toContainText('Chain')
})

test('P2: a broadside leaves the guns, hits, and has to be reloaded', async ({ page }) => {
  await open(page, saved({ gunLevel: 3 }))
  await page.locator('#continue').click()
  await play(page, (g) => {
    const v = g.voyage
    v.spawnIn = 1e9
    v.captains.length = 0
    const y = v.ship.yaw
    const e = v.enlist(
      'brig',
      'trader',
      v.ship.x + Math.cos(y) * 60,
      v.ship.z - Math.sin(y) * 60,
      { x: 0, z: 0 },
      0.2,
    )
    e.ship.yaw = y
  })
  // The left guns say they have a target.
  await expect(page.locator('#gunL')).toHaveClass(/aim/)
  await page.keyboard.press('KeyQ')
  await expect(page.locator('#gunL')).not.toHaveClass(/ready/)
  await expect
    .poll(
      () => play(page, (g) => g.voyage.captains[0].ship.hull / g.voyage.captains[0].ship.most),
      { timeout: 8000 },
    )
    .toBeLessThan(0.95)
  await expect(page.locator('#gunL')).toHaveClass(/ready/, { timeout: 12000 })
})

test('P3: board a beaten ship, win the fight, take the gold', async ({ page }) => {
  await open(page, saved())
  await page.locator('#continue').click()
  await play(page, (g) => {
    const v = g.voyage
    v.spawnIn = 1e9
    v.captains.length = 0
    const e = v.enlist('sloop', 'raider', v.ship.x + 11, v.ship.z + 6, { x: 0, z: 0 }, 0.2)
    e.ship.hull = 20
    e.ship.yaw = v.ship.yaw
  })
  await expect(page.locator('#use')).toContainText('Board', { timeout: 8000 })
  await page.keyboard.press('Space')
  await expect.poll(() => mode(page)).toBe('fight')
  await expect(page.locator('#goal')).toHaveText('4 left on deck')
  await expect(page.locator('#me')).toBeVisible()
  // One real blow by hand, the rest quickly.
  await play(page, (g) => {
    const f = g.voyage.fight!
    for (const o of f.all) if (o.team === 1) o.health = 1
    const o = f.all.find((q) => q.team === 1)!
    f.me.x = o.x + 0.9
    f.me.z = o.z
  })
  await page.keyboard.press('KeyJ')
  await expect
    .poll(() => play(page, (g) => g.voyage.fight?.left(1) ?? 0), { timeout: 5000 })
    .toBeLessThan(4)
  await play(page, (g) => {
    for (const o of g.voyage.fight?.all ?? []) if (o.team === 1 && o.up) o.set('out')
  })
  await expect.poll(() => mode(page), { timeout: 8000 }).toBe('sail')
  expect(await play(page, (g) => g.voyage.progress.gold)).toBeGreaterThan(900)
  expect(await play(page, (g) => g.voyage.progress.boarded)).toBe(1)
})

test('P4: land, walk, dig up the first chart piece and row back', async ({ page }) => {
  await open(page, saved({ x: -222, z: 62 }))
  await page.locator('#continue').click()
  await expect(page.locator('#use')).toContainText('Land on Hog Isle', { timeout: 15000 })
  await page.keyboard.press('Space')
  await expect.poll(() => mode(page)).toBe('ashore')
  const from = await play(page, (g) => [g.voyage.fight!.me.x, g.voyage.fight!.me.z])
  await page.keyboard.down('KeyW')
  await expect
    .poll(() =>
      play(
        page,
        (g, a) => Math.hypot(g.voyage.fight!.me.x - a[0], g.voyage.fight!.me.z - a[1]),
        from,
      ),
    )
    .toBeGreaterThan(2)
  await page.keyboard.up('KeyW')
  await play(page, (g) => Object.assign(g.voyage.fight!.me, g.voyage.cross()))
  await expect(page.locator('#use')).toContainText('Dig')
  await page.keyboard.down('Space')
  await expect
    .poll(() => play(page, (g) => g.voyage.progress.pieces.length), { timeout: 8000 })
    .toBe(1)
  await page.keyboard.up('Space')
  await play(page, (g) =>
    Object.assign(g.voyage.fight!.me, { x: g.voyage.shore!.x, z: g.voyage.shore!.z }),
  )
  await expect(page.locator('#use')).toContainText('Row back')
  await page.keyboard.press('Space')
  await expect.poll(() => mode(page)).toBe('sail')
  await expect(page.locator('#goal')).toContainText('Vixen')
})

test('P5: buy in port, and everything is still there after a reload', async ({ page }) => {
  await open(page, saved({ x: 60, z: -330, hull: 0.5 }))
  await page.locator('#continue').click()
  await expect(page.locator('#use')).toContainText('Enter Lantern Bay', { timeout: 15000 })
  await page.keyboard.press('Space')
  await expect(page.locator('#port')).toBeVisible()
  await expect(page.locator('#port-title')).toHaveText('Lantern Bay')
  await page.getByRole('button', { name: /^Buy Repairs/ }).click()
  await page.getByRole('button', { name: /^Buy Better guns/ }).click()
  await page.getByRole('button', { name: /^Buy Ash Vane/ }).click()
  const after = await play(page, (g) => ({
    gold: g.voyage.progress.gold,
    crew: g.voyage.progress.crew.length,
    hull: g.voyage.ship.hull / g.voyage.ship.most,
  }))
  expect(after.hull).toBeCloseTo(1, 1)
  expect(after.crew).toBe(3)
  await page.locator('#leave').click()
  await expect.poll(() => mode(page)).toBe('sail')
  await page.reload()
  await ready(page)
  await expect(page.locator('#carry-line')).toContainText(`${after.gold} gold`)
  await page.locator('#continue').click()
  expect(
    await play(page, (g) => [g.voyage.progress.gunLevel, g.voyage.progress.crew.length]),
  ).toEqual([1, 3])
})

test('P6: pause, chart and settings; a damaged save does no harm', async ({ page }) => {
  await open(page, {
    voyage: {
      captain: 'nobody',
      crew: 'x',
      gold: -5,
      ship: 'raft',
      x: 'a',
      pieces: ['moon', 'hog'],
      hull: 9,
    },
  })
  await expect(page.locator('#carry-line')).toContainText('Silas Crow, 0 gold')
  await page.locator('#continue').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#paused')).toBeVisible()
  const t = await play(page, (g) => g.voyage.time)
  await page.waitForTimeout(400)
  expect(await play(page, (g) => g.voyage.time)).toBe(t)
  await page.locator('#p-map').click()
  await expect(page.locator('#chart')).toBeVisible()
  await expect(page.locator('#chart-title')).toBeInViewport()
  await page.keyboard.press('KeyM')
  await expect(page.locator('#chart')).toBeHidden()
  await expect.poll(() => play(page, (g) => g.phase)).toBe('playing')
  await page.keyboard.press('Escape')
  await page.locator('#paused [data-settings]').click()
  await page.locator('#shake').uncheck()
  await page.locator('#settings .main').click()
  await page.locator('#quit').click()
  await expect(page.locator('#menu')).toBeVisible()
  expect(await play(page, (g) => g.save.settings.shake)).toBe(false)
})

test('P7: the last fight ends the story', async ({ page }) => {
  await open(
    page,
    saved({ pieces: ['hog', 'vixen', 'salt', 'bone'], ship: 'brig', x: -1000, z: 1000 }),
  )
  await page.locator('#continue').click()
  await play(page, (g) => {
    const v = g.voyage
    v.spawnIn = 1e9
    const b = v.captains.find((c) => c.role === 'boss')!
    b.ship.hull = 50
    v.board(b)
    for (const o of v.fight!.all) if (o.team === 1) o.set('out')
  })
  await expect(page.locator('#won')).toBeVisible({ timeout: 10000 })
  await expect(page.locator('#won-line')).toContainText('Silas Crow took the Old Regret')
  await page.locator('#sail-on').click()
  await expect.poll(() => mode(page)).toBe('sail')
})
