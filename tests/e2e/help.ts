import { test as base, expect, type Page } from '@playwright/test'
import type { Game } from '../../games/downhill/game'

declare global {
  interface Window {
    game: Game
  }
}
/** Every test also fails on any console error or crash. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const bad: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') bad.push(m.text())
    })
    page.on('pageerror', (e) => bad.push(String(e)))
    await use(page)
    expect(bad).toEqual([])
  },
})
export { expect }

export async function open(page: Page, save: Record<string, unknown> = {}) {
  await page.addInitScript(
    (s) => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('no-brakes', typeof s === 'string' ? s : JSON.stringify(s))
    },
    { settings: { quality: 'Low', muted: true }, ...save },
  )
  await page.goto('/downhill/')
  await ready(page)
}
export async function ready(page: Page) {
  await expect(page.locator('#start')).toBeEnabled({ timeout: 40000 })
  await expect(page.locator('#start')).toHaveText('Start')
  await expect.poll(() => phase(page)).toBe('menu')
}
export const phase = (page: Page) => page.evaluate(() => window.game.phase)
export async function ride(page: Page) {
  await page.locator('#start').click()
  await expect
    .poll(() => page.evaluate(() => window.game.ride!.phase), { timeout: 15000 })
    .toBe('riding')
}
/** Moves everyone to so many metres before the finish. */
export const jump = (page: Page, left: number, speed = 16) =>
  page.evaluate(
    ([l, v]) => {
      const r = window.game.ride!
      r.traffic.vehicles.length = r.traffic.animals.length = 0
      r.entries.forEach((e, k) => {
        e.rider.place(r.land, r.route, r.route.finish - l - (4 - k) * 5, k % 2 ? -1.5 : 1.5, v)
      })
    },
    [left, speed],
  )
export const me = (page: Page) =>
  page.evaluate(() => {
    const { speed, mood, skew, trick, tuck, spot } = window.game.ride!.player.rider
    return { speed, mood, skew: Math.abs(skew), trick, tuck, s: spot.s, side: spot.side }
  })
