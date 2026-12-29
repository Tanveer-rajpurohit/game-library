import { expect, me, open, phase, test } from './help'

test('D8: a phone can pick, lean by dragging, slide, jump and pause', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await open(page, { mode: 'free' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.locator('#start')).toBeInViewport({ ratio: 1 })
  await page.locator('#start').tap()
  await expect(page.locator('[data-hold=slide]')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.game.ride!.phase), { timeout: 15000 })
    .toBe('riding')
  // The rider tucks by itself, so a thumb is free to lean.
  await expect.poll(async () => (await me(page)).speed, { timeout: 12000 }).toBeGreaterThan(6)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: 500 }],
    })
  const steer = () => page.evaluate(() => window.game.input.controls.steer)
  await touch('touchStart', 120)
  await touch('touchMove', 184)
  await expect.poll(steer).toBeGreaterThan(0.7)
  await touch('touchEnd', 184)
  await expect.poll(steer).toBe(0)
  // Hold the two buttons like a thumb would.
  const hold = async (name: string, ms: number) => {
    const b = (await page.locator(`[data-hold=${name}]`).boundingBox())!
    const at = [{ x: b.x + 40, y: b.y + 40 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at })
    await page.waitForTimeout(ms)
    return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const letGo = await hold('slide', 250)
  expect(await page.evaluate(() => window.game.input.controls.slide)).toBe(true)
  await letGo()
  await page.evaluate(() => {
    const r = window.game.ride!
    r.traffic.vehicles.length = 0
    r.player.rider.place(r.land, r.route, 900, 0, 13)
  })
  await page.waitForTimeout(500)
  await (await hold('jump', 450))()
  await expect.poll(async () => (await me(page)).mood, { intervals: [20] }).toBe('air')
  await page.locator('#t-pause').tap()
  await expect(page.locator('#paused')).toBeVisible()
  await expect(page.locator('#resume')).toBeInViewport({ ratio: 1 })
  await page.locator('#p-reset').tap()
  expect(await phase(page)).toBe('riding')
})
