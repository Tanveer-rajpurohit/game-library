import { open, play } from './chase.help'
import { expect, test } from './help'

test('C7: a phone can pick, run, jump, look and pause', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await open(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#start').scrollIntoViewIfNeeded()
  await page.locator('#start').tap()
  await expect(page.locator('[data-press=jump]')).toBeVisible()
  await play(page, (g) => {
    g.chase.cops.length = 0
  })
  await expect.poll(() => play(page, (g) => g.chase.phase), { timeout: 15000 }).toBe('run')
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    })
  await touch('touchStart', 90, 600)
  await touch('touchMove', 90, 540)
  await expect.poll(() => play(page, (g) => g.chase.me.speed)).toBeGreaterThan(3)
  await touch('touchEnd', 90, 540)
  const yaw = await play(page, (g) => g.yaw)
  await touch('touchStart', 300, 400)
  await touch('touchMove', 200, 400)
  await touch('touchEnd', 200, 400)
  await expect.poll(() => play(page, (g) => g.yaw)).not.toBeCloseTo(yaw, 1)
  await page.locator('[data-press=jump]').tap()
  await expect.poll(() => play(page, (g) => g.chase.me.mood), { intervals: [30] }).not.toBe('run')
  await page.locator('#t-pause').tap()
  await expect(page.locator('#resume')).toBeInViewport({ ratio: 1 })
})
