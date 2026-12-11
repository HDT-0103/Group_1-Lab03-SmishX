import { test, expect } from '@playwright/test'

// Real production transport only. No model, research or response fixtures.
for (const width of [1440, 390]) {
  test(`production navigation, refresh, resources and privacy at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 960 })
    const errors: string[] = []
    const requests: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('request', request => requests.push(request.url()))
    for (const route of ['/', '/scanner', '/check', '/investigation', '/research', '/research/viguard', '/research/lab03']) {
      const response = await page.goto(route)
      expect(response?.status()).toBe(200)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('main')).toBeVisible()
      await expect(page.locator('h1')).toHaveCount(1)
      expect((await page.reload())?.status()).toBe(200)
      await page.waitForLoadState('networkidle')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: info.outputPath(`${route.replaceAll('/', '-') || 'home'}-${width}.png`), fullPage: true })
    }
    await page.goto('/scanner')
    await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
    const input = page.getByRole('textbox', { name: 'Tin nhắn SMS' })
    await input.focus()
    await expect(input).toBeFocused()
    await expect(input).toHaveAccessibleDescription(/Không gửi OTP.*tài chính nhạy cảm/)
    await page.keyboard.type('TEST ONLY synthetic message')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Phân tích SMS', exact: true })).toHaveAttribute('aria-disabled', 'true')
    expect(requests.filter(url => new URL(url).origin !== new URL(page.url()).origin)).toEqual([])
    expect(requests.some(url => /\/api\/v1\/engines$/.test(url))).toBe(true)
    expect(requests.some(url => /\/api\/v1\/(analyze|compare)$/.test(url))).toBe(false)
    expect(errors).toEqual([])
  })
}

test('production mobile keyboard navigation and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByTestId('hero-art')).toHaveAttribute('data-scene-state', 'static')
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Home', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
})

test('production API contracts, asset errors and private endpoints', async ({ request }) => {
  await expect.poll(async () => (await request.get('/api/v1/health')).status()).toBe(200)
  const engines = await (await request.get('/api/v1/engines')).json()
  expect(engines.engines.map((engine: { ready: boolean }) => engine.ready)).toEqual([false, false])
  for (const path of ['/api/v1/unknown', '/assets/missing.js', '/docs', '/redoc', '/openapi.json', '/.env', '/__motion']) {
    const response = await request.get(path)
    expect(response.status()).toBe(404)
    expect((await response.json()).error.code).toBe('NOT_FOUND')
  }
  for (const engine_id of ['viguard-ml', 'smishx-agent']) {
    const response = await request.post('/api/v1/analyze', { data: { engine_id, text: 'TEST ONLY synthetic message' } })
    expect(response.status()).toBe(503)
    expect((await response.json()).error.code).toBe('MODEL_NOT_READY')
  }
  const comparison = await request.post('/api/v1/compare', { data: { text: 'TEST ONLY synthetic message' } })
  expect(comparison.status()).toBe(503)
  expect((await comparison.json()).engines).toHaveLength(2)
  // Same environment as render.yaml (RESEARCH_ARTIFACT_PATH=/app/research_release): Lab03 serves the reviewed aggregate, ViGuard has none.
  expect((await (await request.get('/api/v1/research/viguard/report')).json()).status).toBe('not_ready')
  const lab03 = await (await request.get('/api/v1/research/lab03/report')).json()
  expect(lab03.status).toBe('available')
  expect(lab03.artifact.project_id).toBe('lab03')
  expect(lab03.artifact.evaluations.length).toBeGreaterThan(0)
  const oversized = await request.post('/api/v1/compare', { data: 'x'.repeat(65537) })
  expect(oversized.status()).toBe(413)
})
