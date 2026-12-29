import { expect, test } from './help'
import { fly, open, play, ready } from './kites.help'

for (const [id, name, kites] of [
  ['jaipur', 'Jaipur', 6],
  ['weifang', 'Weifang', 5],
  ['bali', 'Bali', 5],
] as const)
  test(`K1: ${name} opens, and holding W takes a kite up`, async ({ page }) => {
    await open(page)
    await page.locator('#place label', { hasText: name }).click()
    await expect(page.locator('body')).toHaveAttribute('data-place', id, { timeout: 30000 })
    await expect(page.locator('#kite label')).toHaveCount(kites)
    await fly(page)
    await expect(page.locator('#help')).toContainText('Hold W to take off')
    await page.keyboard.down('KeyW')
    await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('fly')
    await expect
      .poll(() => play(page, (g) => g.fest.me.p.y - g.fest.me.hand.y), { timeout: 15000 })
      .toBeGreaterThan(4)
    await page.keyboard.up('KeyW')
  })

test('K2: letting run gives line, leaning turns the nose, the mouse does both', async ({
  page,
}) => {
  await open(page, { pick: { place: 'jaipur', mode: 'free' } })
  await fly(page)
  await page.keyboard.down('KeyW')
  await expect.poll(() => play(page, (g) => g.fest.me.p.y), { timeout: 15000 }).toBeGreaterThan(20)
  await page.keyboard.up('KeyW')
  const line = await play(page, (g) => g.fest.me.line)
  await page.mouse.move(640, 300)
  await page.mouse.down({ button: 'right' })
  await expect.poll(() => play(page, (g) => g.fest.me.line)).toBeGreaterThan(line + 2)
  await page.keyboard.down('KeyA')
  await expect.poll(() => play(page, (g) => g.input.hands.lean)).toBe(1)
  await page.keyboard.up('KeyA')
  await page.mouse.up({ button: 'right' })
  await expect.poll(() => play(page, (g) => g.input.hands.give)).toBe(0)
  await page.mouse.down()
  await expect.poll(() => play(page, (g) => g.input.hands.pull)).toBe(1)
  await page.mouse.up()
})

test('K3: Jaipur: crossed lines show, a worn line is cut, and it counts', async ({ page }) => {
  await open(page)
  await fly(page)
  await page.keyboard.down('KeyW')
  await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('fly')
  await page.keyboard.up('KeyW')
  await play(page, (g) => {
    const f = g.fest
    f.rivals.length = 1
    f.clashes.length = 0
    f.clashes.push({ a: f.me, b: f.rivals[0].kite, at: { x: 0, y: 20, z: 8 }, t: 0 })
    const m = f as unknown as { rub(): void }
    const rub = m.rub
    // Holds the two lines together until one gives.
    m.rub = () => {
      if (f.rivals[0].kite.life <= 0) m.rub = rub
    }
  })
  await expect(page.locator('#duel')).toBeVisible()
  await play(page, (g) => {
    g.fest.rivals[0].kite.life = 0
  })
  await expect(page.locator('#task')).toContainText('1 cut')
  expect(await play(page, (g) => g.fest.score)).toBeGreaterThanOrEqual(150)
})

test('K4: Weifang: through the lanterns, a figure is finished', async ({ page }) => {
  await open(page, { pick: { place: 'weifang' } })
  await fly(page)
  await play(page, (g) => {
    let wait = 0
    g.auto = (f) => {
      const n = f.lanterns.find((l) => !l.lit)
      const m = f.me
      if (m.state === 'ready') return { pull: 1, give: 0, lean: 0, jerk: false }
      if (n && ++wait > 30) {
        wait = 0
        // Carried from lantern to lantern
        const c = Math.cos(n.up) * m.line
        Object.assign(m.p, {
          x: m.hand.x + Math.sin(n.side) * c,
          y: m.hand.y + Math.sin(n.up) * m.line,
          z: m.hand.z + Math.cos(n.side) * c,
        })
      }
      return { pull: 0.5, give: 0, lean: 0, jerk: false }
    }
  })
  await expect.poll(() => play(page, (g) => g.fest.figures), { timeout: 15000 }).toBeGreaterThan(0)
  await expect(page.locator('#medal')).toBeVisible({ timeout: 20000 })
})

test('K5: Bali: the time in the ring counts, medals and best scores are kept', async ({ page }) => {
  await open(page, { pick: { place: 'bali', kite: { bali: { kind: 'bebean', paint: 1 } } } })
  await fly(page)
  await expect(page.locator('#crew')).toBeVisible()
  await play(page, (g) => {
    g.auto = (f) => {
      const { me, window: w } = f
      if (me.state === 'ready') return { pull: 1, give: 0, lean: 0, jerk: false }
      me.line = 80
      const c = Math.cos(w.up) * 80
      Object.assign(me.p, {
        x: me.hand.x + Math.sin(w.side) * c,
        y: me.hand.y + Math.sin(w.up) * 80,
        z: me.hand.z + Math.cos(w.side) * c,
      })
      return { pull: 0, give: 0, lean: 0, jerk: false }
    }
  })
  await expect.poll(() => play(page, (g) => g.fest.score), { timeout: 15000 }).toBeGreaterThan(40)
  await play(page, (g) => {
    g.fest.score = 900
    g.fest.clock = g.fest.place.time - 0.2
  })
  await expect(page.locator('#done-title')).toHaveText('Bronze', { timeout: 8000 })
  await page.locator('#home').click()
  await page.reload()
  await ready(page)
  await expect(page.locator('#place-line')).toContainText('bronze')
})

test('K6: pause stops the wind, a damaged save does no harm, R starts over', async ({ page }) => {
  await open(page, { pick: { place: 'moon', kite: 7, level: 'Storm', who: 'x' }, best: [] })
  await fly(page)
  await page.keyboard.press('KeyP')
  await expect(page.locator('#paused')).toBeVisible()
  const t = await play(page, (g) => g.fest.wind.time)
  await page.waitForTimeout(300)
  expect(await play(page, (g) => g.fest.wind.time)).toBe(t)
  await page.locator('#resume').click()
  await page.keyboard.down('KeyW')
  await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('fly')
  await page.keyboard.up('KeyW')
  await page.keyboard.press('KeyR')
  await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('ready')
})

test('K6: gamepad: triggers pull and let run, the stick leans, Start pauses', async ({ page }) => {
  type Pad = { pad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } }
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
    Object.assign(window, { pad })
    navigator.getGamepads = () => [pad] as unknown as (Gamepad | null)[]
  })
  const hold = (k: number, v: number) =>
    page.evaluate(
      ([i, x]) => {
        ;(window as unknown as Pad).pad.buttons[i] = { pressed: x > 0, value: x }
      },
      [k, v] as const,
    )
  await open(page)
  await fly(page)
  await hold(7, 0.8)
  await expect.poll(() => play(page, (g) => g.input.hands.pull)).toBeCloseTo(0.8)
  await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('fly')
  await hold(7, 0)
  await hold(6, 0.5)
  await expect.poll(() => play(page, (g) => g.input.hands.give)).toBeCloseTo(0.5)
  await hold(6, 0)
  await page.evaluate(() => {
    ;(window as unknown as Pad).pad.axes[0] = -1
  })
  await expect.poll(() => play(page, (g) => g.input.hands.lean)).toBe(1)
  await hold(9, 1)
  await expect(page.locator('#paused')).toBeVisible()
  await hold(9, 0)
})
