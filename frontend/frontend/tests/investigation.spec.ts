import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readdir, readFile } from 'node:fs/promises'
import { ready, openTechnical } from './fixtures/scanner'
import { investigationResult, investigationSms, markInvestigationFixture, setupInvestigation } from './fixtures/investigation'

test.use({ viewport: { width: 1440, height: 1000 } })
const inspector = (page: Page) => page.getByTestId('evidence-inspector-content')
const node = (page: Page, index: number) => page.locator(`.react-flow__node[data-id="evidence-${index}"]`)
async function capture(page: Page, name: string) {
  await page.evaluate(() => scrollTo(0, 0))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(async () => {
    let previous = 0, stable = 0
    for (let frame = 0; frame < 90 && stable < 8; frame++) {
      await new Promise(requestAnimationFrame)
      const height = document.documentElement.scrollHeight
      stable = height === previous ? stable + 1 : 0; previous = height
    }
  })
  await page.screenshot({ path: `test-results/investigation-review/${name}.png`, fullPage: true, animations: 'disabled' })
}

test('live direct entry has honest empty state, no inference, and responsive layout', async ({ page }) => {
  const errors: string[] = []; const api: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (request.url().includes('/api/v1/')) api.push(request.url()) })
  await page.goto('/investigation')
  await expect(page.getByTestId('investigation-empty')).toBeVisible()
  await expect(page.getByText('Chưa có kết quả để điều tra')).toBeVisible()
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await capture(page, `live-empty-${width}`)
  }
  expect(api).toEqual([])
  await page.getByRole('link', { name: 'Mở Scanner', exact: true }).click()
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await expect(page.getByText('Engine chưa sẵn sàng để phân tích')).toBeVisible()
  expect(api.every(url => !/\/(analyze|compare)$/.test(url))).toBe(true)
  expect(errors).toEqual([])
})

test('TEST ONLY structural graph, selection, keyboard, list and inspector stay synchronized', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await setupInvestigation(page)
  await expect(page.locator('.react-flow__node')).toHaveCount(5)
  await expect(page.locator('.react-flow__edge')).toHaveCount(4)
  await node(page, 1).click()
  await expect(inspector(page)).toContainText('test-evidence-1')
  await expect(inspector(page)).toContainText('Unavailable')
  await expect(inspector(page)).toContainText('The engine gave no description')
  await node(page, 2).focus(); await page.keyboard.press('Enter')
  await expect(inspector(page)).toContainText('test-evidence-2')
  await expect(inspector(page)).toContainText('Collection error')
  await page.keyboard.press('Delete'); await expect(page.locator('.react-flow__node')).toHaveCount(5)
  await page.getByRole('button', { name: 'Go to the selected evidence details' }).click()
  await expect(page.getByRole('heading', { name: 'Evidence details', exact: true })).toBeFocused()
  await markInvestigationFixture(page); await capture(page, 'graph-desktop-TEST-ONLY')
  await page.getByRole('button', { name: 'List', exact: true }).click()
  const list = page.getByRole('list', { name: 'Evidence list' })
  await expect(list.getByRole('button').nth(2)).toHaveAttribute('aria-pressed', 'true')
  await list.getByRole('button').nth(3).focus(); await page.keyboard.press('Space')
  await expect(inspector(page)).toContainText('test-evidence-3')
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  await expect(node(page, 3)).toHaveClass(/selected/)
  expect(errors).toEqual([])
})

test('TEST ONLY graph zoom, fit and pan are read-only structural controls', async ({ page }) => {
  await setupInvestigation(page)
  await expect(page.locator('.react-flow__edge')).toHaveCount(4)
  const viewport = page.locator('.react-flow__viewport')
  const transform = () => viewport.getAttribute('style')
  const initial = await transform()
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect.poll(transform).not.toBe(initial)
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click()
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  const fitted = await transform()
  const box = await page.getByTestId('evidence-graph').boundingBox()
  if (!box) throw new Error('Missing graph')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 60)
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height - 40, { steps: 8 }); await page.mouse.up()
  await expect.poll(transform).not.toBe(fitted)
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  await expect(page.locator('.react-flow__edge')).toHaveCount(4)
  expect(await page.locator('.react-flow__edge').evaluateAll(edges => edges.every(edge => edge.getAttribute('data-id')?.startsWith('association-')))).toBe(true)
})

test('TEST ONLY public trace uses response order, nullable latency and exact evidence references', async ({ page }) => {
  await setupInvestigation(page)
  await expect(page.getByText('Order as returned by the engine;', { exact: false })).toBeVisible()
  const steps = page.locator('.trace-list > li')
  await expect(steps).toHaveCount(4)
  for (const [index, status] of ['Completed', 'Failed', 'Skipped', 'Timed out'].entries()) await expect(steps.nth(index)).toContainText(status)
  await expect(steps.nth(0)).toContainText('0 ms')
  await expect(steps.nth(1)).toContainText('Not provided')
  await expect(steps.nth(1)).toContainText('not in the response')
  await page.getByRole('button', { name: 'View evidence test-evidence-2', exact: true }).click()
  await expect(inspector(page)).toContainText('test-evidence-2')
  await expect(page.getByRole('heading', { name: 'Evidence details', exact: true })).toBeFocused()
  await markInvestigationFixture(page); await capture(page, 'trace-desktop-TEST-ONLY')
})

test('TEST ONLY mobile defaults to native list and supports long safe text with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' })
  const response = investigationResult(12)
  response.evidence[1].kind = 'Tiếng Việt rất dài — TEST ONLY '.repeat(10)
  response.evidence[1].source = '<img src="https://untrusted.example/tracker" onerror="alert(1)">' + 'a'.repeat(400)
  response.evidence[1].summary = '<script>window.injected=true</script> TEST ONLY: văn bản thuần.'
  const graphRequests: string[] = []
  page.on('request', request => { if (/EvidenceGraph/.test(request.url())) graphRequests.push(request.url()) })
  await setupInvestigation(page, response)
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(graphRequests).toEqual([])
  await page.getByRole('list', { name: 'Evidence list' }).getByRole('button').nth(1).click()
  await expect(inspector(page)).toContainText(response.evidence[1].source)
  await expect(inspector(page)).toContainText(response.evidence[1].summary!)
  await expect(inspector(page).locator('script, img, a')).toHaveCount(0)
  for (const width of [375, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await markInvestigationFixture(page); await capture(page, 'list-mobile-long-text-TEST-ONLY')
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  await expect(page.locator('.react-flow__node')).toHaveCount(13)
  await capture(page, 'graph-mobile-TEST-ONLY')
})

test('TEST ONLY Compare partial handoff restores input and independent outcomes without rerunning', async ({ page }) => {
  let posts = 0
  await ready(page)
  const response = investigationResult(); response.status = 'partial'
  await page.route('**/api/v1/compare', route => { posts++; return route.fulfill({ json: { status: 'partial', engines: [
    { engine_id: 'viguard-ml', status: 'error', error: { code: 'MODEL_NOT_READY', message: 'TEST ONLY not ready' } },
    { engine_id: 'smishx-agent', status: 'partial', result: response },
  ] } }) })
  await page.goto('/scanner'); await page.getByText('Đã kết nối API v1').waitFor()
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await page.getByRole('textbox', { name: 'Tin nhắn SMS' }).fill(investigationSms)
  await page.getByRole('button', { name: 'Phân tích SMS', exact: true }).click()
  await openTechnical(page)
  await page.getByRole('button', { name: /Open Investigation/ }).click()
  await expect(page.getByText('You are viewing one engine from Compare.', { exact: false })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Scanner', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Tin nhắn SMS' })).toHaveValue(investigationSms)
  await expect(page.getByRole('tab', { name: 'Compare', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('result-viguard-ml')).toContainText('Engine chưa sẵn sàng')
  await openTechnical(page)
  await expect(page.getByRole('button', { name: /Open Investigation/ })).toHaveCount(1)
  expect(posts).toBe(1)
  await page.getByRole('textbox', { name: 'Tin nhắn SMS' }).fill('TEST ONLY: nội dung đã đổi')
  await page.goBack()
  await expect(page.getByTestId('investigation-empty')).toBeVisible()
})

test('TEST ONLY context stays out of URL/history/storage and refresh loses it without inference', async ({ page }) => {
  let posts = 0
  page.on('request', request => { if (/\/(analyze|compare)$/.test(request.url())) posts++ })
  await setupInvestigation(page)
  const state = await page.evaluate(() => ({ history: JSON.stringify(history.state), local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage), url: location.href }))
  for (const value of Object.values(state)) {
    expect(value).not.toContain(investigationSms); expect(value).not.toContain('INVESTIGATION_TEST_ONLY_2026-response')
  }
  expect(Object.keys(JSON.parse(state.history).usr)).toEqual(['investigationKey'])
  await page.reload()
  await expect(page.getByTestId('investigation-empty')).toBeVisible()
  expect(posts).toBe(1)
})

test('TEST ONLY browser Back restores Scanner and mobile list remains usable by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
  await setupInvestigation(page)
  const buttons = page.getByRole('list', { name: 'Evidence list' }).getByRole('button')
  await buttons.nth(1).focus(); await page.keyboard.press('Enter')
  await expect(inspector(page)).toContainText('test-evidence-1')
  await expect(buttons.nth(1)).toHaveCSS('outline-style', 'solid')
  await page.emulateMedia({ forcedColors: 'none' })
  await markInvestigationFixture(page); await capture(page, 'list-mobile-TEST-ONLY')
  await page.goBack()
  await expect(page.getByRole('textbox', { name: 'SMS message' })).toHaveValue(investigationSms)
  await expect(page.getByRole('tab', { name: 'Deep', exact: true })).toHaveAttribute('aria-selected', 'true')
  await openTechnical(page)
  await expect(page.getByRole('button', { name: /Open Investigation/ })).toBeVisible()
})

test('TEST ONLY expiry removes context while route is open', async ({ page }) => {
  await page.clock.install()
  await setupInvestigation(page)
  await expect(inspector(page)).toBeVisible()
  await page.clock.fastForward(15 * 60 * 1000 + 1)
  await expect(page.getByRole('heading', { name: 'The context has expired' })).toBeVisible()
  await expect(inspector(page)).toHaveCount(0)
  const state = await page.evaluate(async () => {
    const path = '/src/features/investigation/context.ts'; const { readInvestigation } = await import(path)
    return readInvestigation(history.state.usr.investigationKey)
  })
  expect(state).toEqual({ status: 'expired' })
})

test('TEST ONLY mismatched key and invalid handoffs never expose another response', async ({ page }) => {
  await setupInvestigation(page)
  const states = await page.evaluate(async () => {
    const path = '/src/features/investigation/context.ts'; const { readInvestigation, prepareInvestigation } = await import(path)
    const original = readInvestigation(history.state.usr.investigationKey)
    if (original.status !== 'ready') throw new Error('Fixture context missing')
    const { text, analysis } = original.context
    return [readInvestigation('unrelated-key'), prepareInvestigation(text, 'quick', analysis, 'smishx-agent'), prepareInvestigation('', 'deep', analysis, 'smishx-agent')]
  })
  expect(states).toEqual([{ status: 'stale' }, null, null])
  await expect(inspector(page)).toBeVisible()
  await page.getByRole('button', { name: 'Clear context', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No result to investigate yet' })).toBeVisible()
  await expect(page.getByTestId('investigation-empty')).toBeVisible()
})

test('TEST ONLY empty evidence/trace stay empty and do not load graph code', async ({ page }) => {
  const response = investigationResult(0); response.execution_trace = []
  const graphRequests: string[] = []
  page.on('request', request => { if (/EvidenceGraph/.test(request.url())) graphRequests.push(request.url()) })
  await setupInvestigation(page, response)
  await expect(page.getByText('No evidence in the response', { exact: true })).toBeVisible()
  await expect(page.getByText('No execution trace', { exact: true })).toBeVisible()
  await expect(page.getByTestId('evidence-graph')).toHaveCount(0)
  expect(graphRequests).toEqual([])
  await markInvestigationFixture(page); await capture(page, 'empty-response-TEST-ONLY')
})

test('TEST ONLY duplicate evidence IDs keep distinct nodes and ambiguous references unresolved', async ({ page }) => {
  const response = investigationResult(3)
  response.evidence[1].id = response.evidence[0].id
  response.evidence[2] = { id: '', kind: '', source: '', status: 'available', summary: null }
  await setupInvestigation(page, response)
  await expect(page.locator('.react-flow__node')).toHaveCount(4)
  await expect(page.getByTestId('trace-step-0')).toContainText('duplicate ID, a single item cannot be identified')
  await expect(page.getByTestId('trace-step-0').getByRole('button')).toHaveCount(0)
  await node(page, 2).click()
  await expect(inspector(page)).toContainText('Not provided')
  await expect(inspector(page)).toContainText('The engine gave no description')
})

for (const count of [1, 12]) test(`TEST ONLY deterministic structural layout for ${count} evidence items`, async ({ page }) => {
  await setupInvestigation(page, investigationResult(count))
  await expect(page.locator('.react-flow__node')).toHaveCount(count + 1)
  await expect(page.locator('.react-flow__edge')).toHaveCount(count)
  const positions = await page.evaluate(async count => {
    const path = '/src/features/investigation/model.ts'; const { evidenceLayout } = await import(path)
    return [evidenceLayout(count), evidenceLayout(count)]
  }, count)
  expect(positions[0]).toEqual(positions[1])
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Evidence list' }).getByRole('button')).toHaveCount(count)
})

test('TEST ONLY graph loading failure preserves accessible evidence list', async ({ page }) => {
  await page.route('**/EvidenceGraph.tsx*', route => route.abort())
  await setupInvestigation(page)
  await expect(page.getByRole('heading', { name: 'The graph could not be opened', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Use the list', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Evidence list' }).getByRole('button')).toHaveCount(4)
  await expect(inspector(page)).toBeVisible()
})

test('production Home excludes graph/workspace chunks and fixtures remain outside dist', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('http://127.0.0.1:4173/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(requests.some(url => /(?:EvidenceGraph|Investigation)-.*\.js/.test(url))).toBe(false)
  await page.goto('http://127.0.0.1:4173/investigation')
  await expect(page.getByTestId('investigation-empty')).toBeVisible()
  expect(requests.some(url => /Investigation-.*\.js/.test(url))).toBe(true)
  expect(requests.some(url => /EvidenceGraph-.*\.js/.test(url))).toBe(false)
  for (const file of await readdir('dist/assets')) if (file.endsWith('.js')) {
    const source = await readFile(`dist/assets/${file}`, 'utf8')
    expect(source).not.toContain('INVESTIGATION_TEST_ONLY_2026')
    expect(source).not.toContain('SCANNER_TEST_ONLY_2026')
  }
})

test('TEST ONLY recorded graph/list/trace interaction for motion review', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:5173', viewport: { width: 1440, height: 1000 }, recordVideo: { dir: 'test-results/investigation-review/video', size: { width: 1440, height: 1000 } } })
  const page = await context.newPage()
  await setupInvestigation(page); await markInvestigationFixture(page)
  await expect(page.locator('.react-flow__node')).toHaveCount(5)
  await node(page, 1).click(); await node(page, 2).click()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await page.getByRole('list', { name: 'Evidence list' }).getByRole('button').nth(3).click()
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await page.getByRole('button', { name: 'Fit view', exact: true }).click()
  await page.getByRole('button', { name: 'View evidence test-evidence-2', exact: true }).click()
  await expect(inspector(page)).toContainText('test-evidence-2')
  const video = page.video()
  await context.close()
  await video?.saveAs('test-results/investigation-review/interaction-TEST-ONLY.webm')
})
