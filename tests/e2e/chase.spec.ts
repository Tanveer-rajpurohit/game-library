import { open, play, ready, run } from './chase.help'
import { expect, test } from './help'

for (const [city, name] of [
  ['delhi', 'Old Delhi'],
  ['neon', 'Neon Quarter'],
  ['hill', 'Cerro Alegría'],
])
  test(`C1: ${name} opens, and running there moves you`, async ({ page }) => {
    await open(page)
    await page.locator('#city label', { hasText: name }).click()
    await expect(page.locator('body')).toHaveAttribute('data-city', city, { timeout: 30000 })
    await run(page)
    const at = () => play(page, (g) => [g.chase.me.x, g.chase.me.z])
    const [x, z] = await at()
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(700)
    await page.keyboard.up('KeyW')
    const [x1, z1] = await at()
    expect(Math.hypot(x1 - x, z1 - z)).toBeGreaterThan(1.5)
  })

test('C2: jump, slide, and turn with the mouse', async ({ page }) => {
  await open(page)
  await run(page)
  await page.keyboard.press('Space')
  await expect.poll(() => play(page, (g) => g.chase.me.mood)).toBe('air')
  await expect.poll(() => play(page, (g) => g.chase.me.mood)).toBe('run')
  // Room to run in the middle of the roof
  await play(page, (g) => {
    const { city, me } = g.chase
    const s = city.start
    me.place(s.x, s.y, s.z, s.yaw)
    g.yaw = s.yaw
  })
  await page.keyboard.down('KeyW')
  await expect.poll(() => play(page, (g) => g.chase.me.speed)).toBeGreaterThan(4.6)
  await page.keyboard.down('ShiftLeft')
  await expect.poll(() => play(page, (g) => g.chase.me.mood), { intervals: [30] }).not.toBe('run')
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.up('KeyW')
  const yaw = await play(page, (g) => g.yaw)
  await page.mouse.move(700, 400)
  await page.mouse.move(900, 400, { steps: 5 })
  await expect.poll(() => play(page, (g) => g.yaw)).not.toBeCloseTo(yaw, 1)
})

test('C3: stickers go up, the party opens, and the time is kept', async ({ page }) => {
  await open(page)
  await run(page)
  await expect(page.locator('#stickers li')).toHaveCount(6)
  for (let k = 0; k < 6; k++) {
    await play(
      page,
      (g, i) => {
        const s = g.chase.stickers[i]
        g.chase.me.place(s.x + Math.sin(s.yaw) * 0.7, s.y - 1.1, s.z + Math.cos(s.yaw) * 0.7, s.yaw)
      },
      k,
    )
    await expect(page.locator('#stickers li.on')).toHaveCount(k + 1)
  }
  await expect(page.locator('#goal')).toHaveText('Get to the party')
  await play(page, (g) => {
    const e = g.chase.city.exit
    g.chase.me.place(e.x, e.y, e.z, e.yaw)
  })
  await expect(page.locator('#done')).toBeVisible({ timeout: 8000 })
  await expect(page.locator('#done-title')).toHaveText('You made it')
  await expect(page.locator('#done-line')).toHaveText('Your best yet.')
  await page.locator('#home').click()
  await expect(page.locator('#mode-line')).toContainText('Your best: 0:')
  await page.reload()
  await ready(page)
  await expect(page.locator('#mode-line')).toContainText('Your best: 0:')
})

test('C4: three tags end the run, and R starts over', async ({ page }) => {
  await open(page, { pick: { city: 'delhi', mode: 'stick', level: 'Wild' } })
  await run(page, false)
  expect(await play(page, (g) => g.chase.cops.length)).toBe(4)
  for (const left of [2, 1, 0]) {
    // Somebody comes right up and holds on.
    await play(page, (g) => {
      const c = g.chase
      c.safe = -1
      const o = c.cops[0]
      o.wait = 0
      o.body.place(c.me.x + 0.5, c.me.y, c.me.z, 0)
    })
    await expect(page.locator('#lives .gone')).toHaveCount(3 - left, { timeout: 8000 })
  }
  await expect(page.locator('#done-title')).toHaveText('Caught', { timeout: 8000 })
  await page.keyboard.press('KeyR')
  await expect.poll(() => play(page, (g) => g.phase)).toBe('playing')
  await expect(page.locator('#lives .gone')).toHaveCount(0)
})

test('C5: pause, settings, a damaged save; free run has nobody in it', async ({ page }) => {
  await open(page, { pick: { city: 'atlantis', mode: 'free', level: 7, who: 99 }, best: 'x' })
  await expect(page.locator('#level')).toBeHidden()
  await run(page, false)
  expect(await play(page, (g) => g.chase.cops.length)).toBe(0)
  await page.keyboard.press('KeyP')
  await expect(page.locator('#paused')).toBeVisible()
  const t = await play(page, (g) => g.chase.clock)
  await page.waitForTimeout(300)
  expect(await play(page, (g) => g.chase.clock)).toBe(t)
  await page.locator('#paused [data-settings]').click()
  await page.locator('#flip').check()
  await page.locator('#settings .main').click()
  await page.locator('#resume').click()
  await expect.poll(() => play(page, (g) => g.phase)).toBe('playing')
  await page.keyboard.press('KeyP')
  await page.locator('#quit').click()
  await expect(page.locator('#menu')).toBeVisible()
  expect(await play(page, (g) => g.save.settings.flip)).toBe(true)
})

test('C6: gamepad runs, jumps, and closes what is open', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    }
    Object.assign(window, { pad })
    navigator.getGamepads = () => [pad] as unknown as (Gamepad | null)[]
  })
  type Pad = { pad: { axes: number[]; buttons: { pressed: boolean }[] } }
  const hold = (k: number, on: boolean) =>
    page.evaluate(
      ([i, v]) => {
        ;(window as unknown as Pad).pad.buttons[i as number].pressed = v as boolean
      },
      [k, on] as const,
    )
  const tap = async (k: number) => {
    await hold(k, true)
    await page.waitForTimeout(120)
    await hold(k, false)
    await page.waitForTimeout(120)
  }
  await open(page)
  await run(page)
  await page.evaluate(() => {
    ;(window as unknown as Pad).pad.axes[1] = -1
  })
  await expect.poll(() => play(page, (g) => g.chase.me.speed)).toBeGreaterThan(3)
  await page.evaluate(() => {
    ;(window as unknown as Pad).pad.axes[1] = 0
  })
  await tap(0)
  await expect.poll(() => play(page, (g) => g.chase.me.mood), { intervals: [30] }).toBe('run')
  await play(page, (g) => {
    const w = window as unknown as { jumps: number }
    w.jumps = 0
    const was = g.onEvent
    g.onEvent = (e) => {
      if (e.kind === 'feat' && e.mine && e.feat.kind === 'jump') w.jumps++
      was(e)
    }
  })
  const jumps = () => page.evaluate(() => (window as unknown as { jumps: number }).jumps)
  await tap(0)
  await expect.poll(jumps).toBe(1)
  await expect.poll(() => play(page, (g) => g.chase.me.mood)).toBe('run')
  // The press that closes the pause card is not a jump.
  await tap(9)
  await expect(page.locator('#paused')).toBeVisible()
  await tap(0)
  await expect.poll(() => play(page, (g) => g.phase)).toBe('playing')
  await page.waitForTimeout(300)
  expect(await jumps()).toBe(1)
  await tap(9)
  await expect(page.locator('#paused')).toBeVisible()
  await page.locator('#paused [data-settings]').click()
  await tap(1)
  await expect(page.locator('#settings')).toBeHidden()
  await expect(page.locator('#paused')).toBeVisible()
})

test('the view stays out of the wall on either side of you', async ({ page }) => {
  await open(page)
  await run(page)
  for (const side of [1, -1]) {
    // In a street, right beside a long wall with room behind
    await play(
      page,
      (g, s) => {
        const { city, me } = g.chase
        for (const h of city.houses) {
          const x = s > 0 ? h.x1 + 0.36 : h.x0 - 0.36
          const z = (h.z0 + h.z1) / 2 + 2
          if (h.z1 - h.z0 < 10 || city.near(x - 0.3, x + 0.3, z - 8, z + 1).length) continue
          if (city.near(x + s, x + s * 1.2, z - 8, z + 1).length) continue
          me.place(x, city.ground(x, z), z, 0)
          g.yaw = 0
          return
        }
        throw new Error('no such street')
      },
      side,
    )
    await page.waitForTimeout(900)
    const back = await play(page, (g) => {
      const c = g.stage.camera.position
      return Math.hypot(c.x - g.chase.me.x, c.z - g.chase.me.z)
    })
    expect(back, side > 0 ? 'wall on the right' : 'wall on the left').toBeGreaterThan(2.5)
  }
})
