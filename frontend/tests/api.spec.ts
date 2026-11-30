import { expect, test } from '@playwright/test'

test('browser connects to real FastAPI and displays honest readiness', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto('/scanner')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await expect(page.getByTestId('availability-viguard-ml')).toContainText('Chưa sẵn sàng')
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await expect(page.getByTestId('availability-smishx-agent')).toContainText('Chưa sẵn sàng')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/api/client.ts'
    const { api } = await import(path)
    return { health: await api.health(), projects: await api.researchProjects(), overview: await api.researchOverview('lab03') }
  })
  expect(result.health).toEqual({ status: 'ok', api_version: 'v1' })
  expect(result.projects.projects).toHaveLength(2)
  expect(result.overview.status).toBe('not_ready')
  expect(errors).toEqual([])
})

test('typed client receives real analyze 503, compare errors and validation errors', async ({ page }) => {
  await page.goto('/scanner')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/api/client.ts'
    const { api } = await import(path)
    const errors = []
    for (const engine_id of ['viguard-ml', 'smishx-agent']) {
      try { await api.analyze({ engine_id, text: 'Tin nhắn hư cấu 😀' }) }
      catch (error) { const e = error as { code: string; status: number }; errors.push({ code: e.code, status: e.status }) }
    }
    let validation
    try { await api.compare({ text: '  ' }) }
    catch (error) { validation = (error as { code: string }).code }
    return { errors, validation, compare: await api.compare({ text: 'Tin nhắn hư cấu 😀' }) }
  })
  expect(result.errors).toEqual([{ code: 'MODEL_NOT_READY', status: 503 }, { code: 'MODEL_NOT_READY', status: 503 }])
  expect(result.validation).toBe('INVALID_REQUEST')
  expect(result.compare.status).toBe('error')
  expect(result.compare.engines).toHaveLength(2)
})

test('network failure recovers with keyboard retry; no stale loading', async ({ page }) => {
  await page.route('**/api/v1/health', route => route.abort('failed'))
  await page.goto('/scanner')
  await expect(page.getByText('Chưa kết nối được backend.', { exact: true })).toBeVisible()
  await page.unroute('**/api/v1/health')
  const retry = page.getByRole('button', { name: 'Kiểm tra lại kết nối' })
  await retry.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await expect(retry).toBeFocused()
})

test('deadline, user cancellation, network and malformed response remain distinct', async ({ page }) => {
  await page.goto('/scanner')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await page.route('**/api/v1/health', async route => {
    await new Promise(resolve => setTimeout(resolve, 300))
    await route.fulfill({ json: { status: 'ok', api_version: 'v1' } }).catch(() => {})
  })
  const delayed = await page.evaluate(async () => {
    const path = '/src/lib/api/client.ts'
    const { api } = await import(path)
    let timeout, cancelled
    try { await api.health({ timeoutMs: 20 }) }
    catch (error) { timeout = (error as { code: string }).code }
    const controller = new AbortController()
    const request = api.health({ signal: controller.signal })
    controller.abort()
    try { await request }
    catch (error) { cancelled = (error as { code: string }).code }
    return { timeout, cancelled }
  })
  expect(delayed).toEqual({ timeout: 'TIMEOUT', cancelled: 'CANCELLED' })
  await page.unroute('**/api/v1/health')
  for (const malformed of [false, true]) {
    await page.route('**/api/v1/health', route => malformed
      ? route.fulfill({ status: 200, contentType: 'text/html', body: '<html>not JSON</html>' })
      : route.abort('failed'))
    const code = await page.evaluate(async () => {
      const path = '/src/lib/api/client.ts'
      const { api } = await import(path)
      try { await api.health() } catch (error) { return (error as { code: string }).code }
    })
    expect(code).toBe(malformed ? 'INVALID_RESPONSE' : 'NETWORK_ERROR')
    await page.unroute('**/api/v1/health')
  }
})

test('compare client preserves partial response without remapping labels (TEST ONLY transport fixture)', async ({ page }) => {
  await page.goto('/scanner')
  const fixture = {
    status: 'partial', engines: [
      { engine_id: 'viguard-ml', status: 'error', error: { code: 'MODEL_NOT_READY', message: 'TEST ONLY' } },
      { engine_id: 'smishx-agent', status: 'completed', result: {
        analysis_id: 'test-only', engine_id: 'smishx-agent', engine_version: 'test', status: 'completed',
        prediction: { label: 'test-native-agent-label', scores: null, taxonomy_version: 'test' },
        explanation: null, evidence: [], execution_trace: [], latency_ms: 0, warnings: [],
      } },
    ],
  }
  await page.route('**/api/v1/compare', route => route.fulfill({ json: fixture }))
  const received = await page.evaluate(async () => {
    const path = '/src/lib/api/client.ts'
    const { api } = await import(path)
    return api.compare({ text: 'Fictional transport test' })
  })
  expect(received).toEqual(fixture)
})

test('foundation responsive and reduced-motion state; capture desktop/mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 })
    await page.goto('/scanner')
    await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/api-review/foundation-${width}.png`, fullPage: true, animations: 'disabled' })
  }
})
