import { expect, test } from './help'
import { open, play } from './pirates.help'

test('P8: a phone can sail, fire and fight', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await open(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.locator('#start').scrollIntoViewIfNeeded()
  await page.locator('#start').tap()
  await expect(page.locator('[data-press=fireR]')).toBeVisible()
  await page.locator('[data-press=raise]').tap()
  await expect(page.locator('#sails i.on')).toHaveCount(2)
  await page.locator('[data-press=fireR]').tap()
  await expect.poll(() => play(page, (g) => g.voyage.guns.wait.right)).toBeGreaterThan(1)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: 500 }],
    })
  await touch('touchStart', 90)
  await touch('touchMove', 150)
  await expect.poll(() => play(page, (g) => g.input.commands.steer)).toBeGreaterThan(0.7)
  await touch('touchEnd', 150)
  await play(page, (g) => {
    const v = g.voyage
    v.captains.length = 0
    v.board(v.enlist('sloop', 'trader', v.ship.x + 10, v.ship.z, { x: 0, z: 0 }, 0.2))
  })
  await expect(page.locator('[data-press=light]')).toBeVisible()
  await expect(page.locator('[data-press=fireR]')).toBeHidden()
  await page.locator('[data-press=dodge]').tap()
  await page.locator('#t-pause').tap()
  await expect(page.locator('#resume')).toBeInViewport({ ratio: 1 })
})
