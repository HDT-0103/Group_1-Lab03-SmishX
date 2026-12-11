import { expect, test } from '@playwright/test'
import { markInvestigationFixture, setupInvestigation } from './fixtures/investigation'

test('mobile current-page navigation returns focus to visible content', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/scanner')
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.focus(); await page.keyboard.press('Enter')
  const current = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Scanner', exact: true })
  await current.focus(); await page.keyboard.press('Enter')
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('main')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Kiểm tra lại kết nối' })).toBeFocused()
  await expect(page.locator(':focus-visible')).toHaveCSS('outline-style', 'solid')
})

test('live not-ready Scanner explains blocked action and links to the selected research', async ({ page }) => {
  const posts: string[] = []
  page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()) })
  await page.goto('/scanner')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  let submit = page.getByRole('button', { name: 'Phân tích SMS', exact: true })
  await expect(submit).toHaveAccessibleDescription('Chưa thể phân tích: engine được chọn chưa sẵn sàng.')
  for (const [mode, href] of [['Quick', '/research/viguard'], ['Deep', '/research/lab03'], ['Compare', '/research']]) {
    await page.getByRole('tab', { name: mode, exact: true }).click()
    submit = page.getByRole('button', { name: mode === 'Deep' ? 'Analyze SMS' : 'Phân tích SMS', exact: true })
    await expect(submit).toHaveAttribute('aria-disabled', 'true')
    await submit.focus(); await page.keyboard.press('Enter')
    await expect(page.getByRole('link', { name: mode === 'Deep' ? 'Read the research while you wait' : 'Tìm hiểu nghiên cứu trong lúc chờ' })).toHaveAttribute('href', href)
  }
  expect(posts).toEqual([])
})

test('research titles, keyboard contents and project navigation preserve context', async ({ page }) => {
  await page.goto('/research/viguard')
  await expect(page).toHaveTitle('ViGuard ML Research | ViGuard')
  const contents = page.getByRole('navigation', { name: 'Mục lục nghiên cứu' })
  await contents.getByRole('link', { name: 'Đánh giá', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#evaluation')).toBeFocused()
  await expect(page.locator('#evaluation')).toBeInViewport()
  await page.getByRole('navigation', { name: 'Hai nghiên cứu độc lập' }).getByRole('link', { name: 'SmishX Agent' }).click()
  await expect(page).toHaveTitle('SmishX Agent Research | ViGuard')
  await expect(page.locator('main')).toBeFocused()
  await page.goBack(); await expect(page).toHaveTitle('ViGuard ML Research | ViGuard')
})

test('all production areas reflow at narrow, tablet and desktop widths with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const route of ['/', '/scanner', '/investigation', '/research', '/research/viguard', '/research/lab03']) {
    await page.goto(route)
    await expect(page.locator('h1')).toHaveCount(1)
    for (const width of [320, 375, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${route} at ${width}`).toBe(true)
      await expect(page.locator('[data-motion="page"]')).toHaveCSS('transform', 'none')
    }
  }
})

test('TEST ONLY evidence inspector stays reachable on a short desktop and mobile list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await setupInvestigation(page)
  await expect(page.getByTestId('evidence-graph')).toBeVisible()
  await markInvestigationFixture(page)
  await page.screenshot({ path: 'test-results/p7-review/final/investigation-1280-TEST-ONLY.png', fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'List', exact: true }).click()
  const item = page.getByRole('list', { name: 'Evidence list' }).getByRole('button').nth(2)
  await item.focus(); await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Go to the selected evidence details' }).focus(); await page.keyboard.press('Enter')
  const heading = page.getByRole('heading', { name: 'Evidence details', exact: true })
  await expect(heading).toBeFocused(); await expect(heading).toBeInViewport()
  await expect(page.getByTestId('evidence-inspector-content')).toContainText('test-evidence-2')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // Capture at the top after focus assertions; avoid full-page capture relocating the fixed skip link.
  await page.evaluate(async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    scrollTo(0, 0)
    for (let frame = 0; frame < 8; frame++) await new Promise(requestAnimationFrame)
  })
  await page.screenshot({ path: 'test-results/p7-review/final/investigation-list-390-TEST-ONLY.png', fullPage: true, animations: 'disabled' })
})
