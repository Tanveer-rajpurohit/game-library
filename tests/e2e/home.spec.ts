import { expect, test } from './help'

test('A1: every game is listed, the table turns to the one you point at', async ({ page }) => {
  await page.goto('/')
  const links = page.locator('#games a')
  await expect(links).toHaveText(['No Brakes', 'Loose Cannons', 'Opposite Lock', 'Low Sun'])
  await expect(page.locator('body')).toHaveAttribute('data-game', '0')
  await links.nth(1).hover()
  await expect(page.locator('body')).toHaveAttribute('data-game', '1')
  await expect(page.locator('#games li.on p')).toContainText('Sail, fire, board')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('body')).toHaveAttribute('data-game', '2')
  await expect(links.nth(2)).toBeFocused()
})
test('A2: both games here open, and lead back', async ({ page }) => {
  await page.goto('/')
  for (const [name, title] of [
    ['No Brakes', 'No Brakes'],
    ['Loose Cannons', 'Loose Cannons'],
  ]) {
    await page.locator('#games a', { hasText: name }).click()
    await expect(page).toHaveTitle(title)
    await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
    await page.locator('#menu a', { hasText: 'All games' }).click()
    await expect(page.locator('#games')).toBeVisible()
  }
})
test('A3: the list works without 3D and without scripts', async ({ browser }) => {
  const c = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 800 },
  })
  const page = await c.newPage()
  await page.goto('http://localhost:5231/')
  await expect(page.locator('#games a')).toHaveCount(4)
  for (const p of await page.locator('#games p').all()) await expect(p).toBeVisible()
  await c.close()
})
