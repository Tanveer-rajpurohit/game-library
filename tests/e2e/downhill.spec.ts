import type { Mesh } from 'three'
import { expect, jump, me, open, phase, ready, ride, test } from './help'

test('D1: countdown, race, finish, time card, saved best, next road', async ({ page }) => {
  await open(page, { level: 'Easy' })
  await page.locator('#start').click()
  await expect(page.locator('#count')).toHaveText('3')
  await expect(page.locator('#count')).toHaveText('Go', { timeout: 8000 })
  await page.keyboard.down('KeyW')
  await expect(page.locator('#speed')).toHaveText(/^[1-9]\d$/, { timeout: 12000 })
  await expect(page.locator('#gap')).toHaveText(/^P[1-5], \w+ \d+ m (ahead|behind)$/)
  await jump(page, 40)
  await expect(page.locator('#results')).toBeVisible({ timeout: 20000 })
  await page.keyboard.up('KeyW')
  await expect(page.locator('#card tr')).toHaveCount(5)
  await expect(page.locator('#card tr.me')).toContainText('You')
  await expect(page.locator('#results-line')).toContainText('Your best on this road')
  expect(await page.evaluate(() => window.game.save.best['coast/race'].time)).toBeGreaterThan(1)
  await page.locator('#next').click()
  await ready(page)
  expect(await page.evaluate(() => window.game.save.map)).toBe('tokyo')
})

test('D2: lean, tuck, slide, jump and kickflip answer the keys', async ({ page }) => {
  await open(page, { mode: 'free' })
  await ride(page)
  await jump(page, 1500, 15)
  const before = (await me(page)).side
  await page.keyboard.down('KeyW')
  await expect.poll(async () => (await me(page)).tuck).toBeGreaterThan(0.7)
  await page.keyboard.up('KeyW')
  await page.keyboard.down('KeyD')
  await page.keyboard.down('Space')
  await expect.poll(async () => (await me(page)).skew).toBeGreaterThan(0.5)
  await page.keyboard.up('Space')
  await page.keyboard.up('KeyD')
  expect((await me(page)).side).toBeLessThan(before)
  await jump(page, 1500, 13)
  await page.waitForTimeout(500)
  await page.keyboard.down('ShiftLeft')
  await page.waitForTimeout(450)
  await page.keyboard.up('ShiftLeft')
  await expect.poll(async () => (await me(page)).mood, { intervals: [20] }).toBe('air')
  await page.keyboard.down('KeyE')
  await expect(page.locator('#shout')).toHaveText('Kickflip', { timeout: 4000 })
  await page.keyboard.up('KeyE')
})

test('D3: free ride has no rivals and keeps the best score', async ({ page }) => {
  await open(page, { mode: 'free' })
  await expect(page.locator('#level')).toBeHidden()
  await ride(page)
  expect(await page.evaluate(() => window.game.ride!.entries.length)).toBe(1)
  await expect(page.locator('#gap')).toHaveText('Free ride')
  await jump(page, 30)
  await page.evaluate(() => {
    window.game.ride!.score = 1234
  })
  await expect(page.locator('#results')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('#results-title')).toContainText('points')
  const shown = await page.locator('#results-title').textContent()
  await expect(page.locator('#finishers')).toBeHidden()
  await page.locator('#home').click()
  // What was shown is what was kept, to the point.
  const kept = await page.evaluate(() => window.game.save.best['coast/free'].score)
  expect(`${kept} points`).toBe(shown)
  await expect(page.locator('#map-line')).toContainText(shown!)
})

test('D4: rider, helmet and board are chosen, shown and remembered', async ({ page }) => {
  await open(page)
  await page.locator('#cast label', { hasText: 'Ines' }).click()
  await page.locator('#helmet label', { hasText: 'Blue' }).click()
  await page.locator('#deck label', { hasText: 'Pink' }).click()
  await page.locator('#hat label', { hasText: 'Mushroom' }).click()
  expect(await page.evaluate(() => window.game.ride!.player.who)).toBe(3)
  // The chosen paint is really on the model: blue on the helmet, pink on the board.
  const paint = await page.evaluate(() => {
    const me = (window.game as unknown as { riders: { helmet: Mesh; board: Mesh }[] }).riders.at(
      -1,
    )!
    const has = (m: Mesh, c: number[]) => {
      const t = m.geometry.getAttribute('tint').array as Float32Array
      for (let k = 0; k < t.length; k += 4)
        if (c.every((v, i) => Math.abs(t[k + i] - v) < 1e-3)) return true
      return false
    }
    return [has(me.helmet, [0.03, 0.11, 0.42]), has(me.board, [0.66, 0.1, 0.3])]
  })
  expect(paint).toEqual([true, true])
  await page.reload()
  await ready(page)
  await expect(page.locator('#cast input:checked')).toHaveValue('3')
  await expect(page.locator('#helmet input:checked')).toHaveValue('5')
  await expect(page.locator('#deck input:checked')).toHaveValue('6')
  await expect(page.locator('#hat input:checked')).toHaveValue('2')
})

test('D5: all four roads load, and quick changes end on the last one', async ({ page }) => {
  await open(page)
  for (const [name, key] of [
    ['Tokyo Hill', 'tokyo'],
    ['Night Shift', 'desert'],
    ['Himalaya', 'himalaya'],
  ]) {
    await page.locator('#maps label', { hasText: name }).click()
    await ready(page)
    expect(await page.evaluate(() => window.game.stage.world!.key)).toBe(key)
  }
  await page.locator('#maps label', { hasText: 'Cliff Road' }).click()
  await page.locator('#maps label', { hasText: 'Night Shift' }).click()
  await page.locator('#maps label', { hasText: 'Himalaya' }).click()
  await ready(page)
  expect(await page.evaluate(() => window.game.stage.world!.key)).toBe('himalaya')
})

test('D6: pause stops the clock; camera, reset, restart and leave work', async ({ page }) => {
  await open(page)
  await ride(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('#paused')).toBeVisible()
  const clock = () => page.evaluate(() => window.game.ride!.clock)
  const then = await clock()
  await page.waitForTimeout(400)
  expect(await clock()).toBe(then)
  await page.locator('#p-camera').click()
  expect(await page.evaluate(() => window.game.view)).toBe(1)
  await page.keyboard.press('Escape')
  await page.locator('#again').click()
  expect(await clock()).toBeLessThan(0)
  await expect
    .poll(() => page.evaluate(() => window.game.ride!.phase), { timeout: 8000 })
    .toBe('riding')
  await page.evaluate(() => {
    const r = window.game.ride!
    r.player.rider.place(r.land, r.route, 500, r.route.half + 5, 0)
  })
  await page.keyboard.press('KeyR')
  expect(Math.abs((await me(page)).side)).toBeLessThan(3)
  await page.keyboard.press('Escape')
  await page.locator('#quit').click()
  expect(await phase(page)).toBe('menu')
})

test('D7: settings are kept, and a damaged save does no harm', async ({ page }) => {
  await open(page, { map: 'moon', who: 99, helmet: -4, best: { 'coast/race': 'x' }, level: 7 })
  await expect(page.locator('#maps input:checked')).toHaveValue('coast')
  await page.locator('#menu [data-settings]').click()
  await page.locator('#quality label', { hasText: 'Medium' }).click()
  await page.locator('#shake').uncheck()
  await page.locator('#settings button').click()
  await page.reload()
  await ready(page)
  const s = await page.evaluate(() => window.game.save.settings)
  expect(s.quality).toBe('Medium')
  expect(s.shake).toBe(false)
})

test('D9: a fall takes its time, keys survive a pause, credits are there', async ({ page }) => {
  await open(page, { mode: 'free' })
  await ride(page)
  await jump(page, 1500, 14)
  await page.evaluate(() => window.game.ride!.player.rider.fall(9))
  await page.keyboard.press('KeyR')
  expect((await me(page)).mood).toBe('fall')
  await expect.poll(async () => (await me(page)).mood, { timeout: 5000 }).toBe('ride')
  await page.keyboard.down('KeyW')
  await expect.poll(async () => (await me(page)).tuck).toBeGreaterThan(0.7)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  expect((await me(page)).tuck).toBeGreaterThan(0.7)
  await page.keyboard.up('KeyW')
  const credits = await page.request.get('/credits.txt')
  expect(await credits.text()).toContain('Rocketbox')
})
