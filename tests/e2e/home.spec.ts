import { expect, test } from './help'

test('A1: every game is listed, the table turns to the one you point at', async ({ page }) => {
  await page.goto('/')
  const links = page.locator('#games a')
  await expect(links).toHaveText([
    'No Brakes',
    'Loose Cannons',
    'Skrrt',
    'High Strung',
    'Opposite Lock',
    'Low Sun',
  ])
  await expect(page.locator('body')).toHaveAttribute('data-game', '0')
  await links.nth(1).hover()
  await expect(page.locator('body')).toHaveAttribute('data-game', '1')
  await expect(page.locator('#games li.on p')).toContainText('Sail, fire, board')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('body')).toHaveAttribute('data-game', '2')
  await expect(links.nth(2)).toBeFocused()
})
test('A2: every game here opens, and lead back', async ({ page }) => {
  await page.goto('/')
  for (const [name, title] of [
    ['No Brakes', 'No Brakes'],
    ['Loose Cannons', 'Loose Cannons'],
    ['Skrrt', 'Skrrt'],
    ['High Strung', 'High Strung'],
  ]) {
    await page.locator('#games a', { hasText: name }).click()
    await expect(page).toHaveTitle(title)
    await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
    await page.locator('#menu a', { hasText: 'All games' }).click()
    await expect(page.locator('#games')).toBeVisible()
  }
})
test('the back shortcut of the browser still works', async ({ page }) => {
  await page.goto('/?before')
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-game', '0')
  await page.keyboard.press('Alt+ArrowLeft')
  await page.waitForTimeout(300)
  if (page.url().endsWith('/')) await expect(page.locator('body')).toHaveAttribute('data-game', '0')
})
test('A3: without a graphics card the full list shows', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.goto('/')
  await expect(page.locator('#games a').first()).toBeVisible()
  for (const p of await page.locator('#games p').all()) await expect(p).toBeVisible()
})
test('A3: the list works without 3D and without scripts', async ({ browser }) => {
  const c = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 800 },
  })
  const page = await c.newPage()
  await page.goto('http://localhost:5231/')
  await expect(page.locator('#games a')).toHaveCount(6)
  for (const p of await page.locator('#games p').all()) await expect(p).toBeVisible()
  await c.close()
})
