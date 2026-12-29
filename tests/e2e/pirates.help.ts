import type { Page } from '@playwright/test'
import type { Game } from '../../games/pirates/game'
import { expect } from './help'

/** The pirate game as the page exposes it */
type Win = { game: Game }
export async function open(page: Page, save: Record<string, unknown> = {}) {
  await page.addInitScript(
    (s) => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('loose-cannons', JSON.stringify(s))
    },
    { settings: { quality: 'Low', muted: true }, ...save },
  )
  await page.goto('/pirates/')
  await ready(page)
}
export async function ready(page: Page) {
  await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
}
/** Runs in the page with the game and the voyage at hand. */
export const play = <T, A>(
  page: Page,
  f: (g: Game, a: A) => T,
  a: A = null as A,
): Promise<Awaited<T>> =>
  page.evaluate(
    ([src, arg]) =>
      new Function('g', 'a', `return (${src})(g, a)`)((window as unknown as Win).game, arg),
    [f.toString(), a] as const,
  ) as Promise<Awaited<T>>
export const mode = (page: Page) => play(page, (g) => g.voyage.mode)
export async function sail(page: Page) {
  await page.locator('#start').click()
  await expect.poll(() => play(page, (g) => g.phase)).toBe('playing')
}
