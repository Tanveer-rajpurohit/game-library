import { expect, test } from './help'
import { open, play } from './kites.help'

test('K7: a phone can pick a kite, take off, let run, lean and pause', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await open(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#kite label').nth(3).tap()
  await page.locator('#start').scrollIntoViewIfNeeded()
  await page.locator('#start').tap()
  await expect(page.locator('[data-press=pull]')).toBeVisible()
  expect(await play(page, (g) => g.kind.paint)).toBe(3)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    })
  const b = (await page.locator('[data-press=pull]').boundingBox())!
  await touch('touchStart', b.x + b.width / 2, b.y + b.height / 2)
  await expect.poll(() => play(page, (g) => g.fest.me.state)).toBe('fly')
  await touch('touchEnd')
  await touch('touchStart', 200, 300)
  await touch('touchMove', 130, 300)
  await expect.poll(() => play(page, (g) => g.input.hands.lean)).toBeGreaterThan(0.7)
  // Pausing works with the other finger still down.
  const q = (await page.locator('#t-pause').boundingBox())!
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: 130, y: 300, id: 0 },
      { x: q.x + q.width / 2, y: q.y + q.height / 2, id: 1 },
    ],
  })
  await touch('touchEnd')
  await expect(page.locator('#resume')).toBeInViewport({ ratio: 1 })
})
