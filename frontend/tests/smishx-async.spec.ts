// SMISHX_BACKEND_TEST_ONLY — runs the real web proxy against the fake SmishX backend (backend/tests/mock_smishx_backend.py).
// The scenario of a job is chosen by a `[scenario:name]` marker inside the SMS text. Nothing here is a real model result.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { resolve } from 'node:path'
import { openTechnical } from './fixtures/scanner'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1440, height: 1100 } })
const MOCK = 'http://127.0.0.1:8765'
const shots = resolve('../tmp/p7a-screens')
const field = (page: Page) => page.getByRole('textbox', { name: 'SMS message' })
const submit = (page: Page) => page.getByRole('button', { name: 'Analyze SMS', exact: true })
const compareField = (page: Page) => page.getByRole('textbox', { name: 'Tin nhắn SMS' })
const compareSubmit = (page: Page) => page.getByRole('button', { name: 'Phân tích SMS', exact: true })
async function runCompare(page: Page, scenario: string) {
  await compareField(page).fill(sms(scenario))
  await compareSubmit(page).click()
}
const sms = (scenario: string) => `TEST ONLY [scenario:${scenario}] Your package is held, visit https://dik.si/postal`

async function open(page: Page, tab: 'Deep' | 'Compare' = 'Deep') {
  // The web backend caches discovery for 1 s; after the offline test it may still say not-ready.
  await expect.poll(async () => {
    const body = await (await page.request.get('http://127.0.0.1:8001/api/v1/engines')).json()
    return body.engines.find((engine: { engine_id: string }) => engine.engine_id === 'smishx-agent')?.ready
  }).toBe(true)
  await page.goto('/scanner')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await page.getByRole('tab', { name: tab, exact: true }).click()
}
async function run(page: Page, scenario: string) {
  await field(page).fill(sms(scenario))
  await submit(page).click()
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })

test.afterEach(async ({ request }) => { await request.post(`${MOCK}/__admin/mode/online`) })

test('completed job shows queue, step, then the three parts and the evidence', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  const phase = page.getByTestId('job-phase')
  await expect(phase).toContainText('queue')
  await expect(phase).toContainText('Running')
  await expect(page.locator('.result-verdict')).toHaveText('Phishing or spam')
  await expect(page.getByTestId('brand')).toContainText('USPS')
  await expect(page.getByTestId('decision-urls').locator('code')).toHaveText('https://dik.si/postal')
  await expect(page.getByTestId('decision-urls').locator('a')).toHaveCount(0)
  await expect(page.getByTestId('explanation-message')).toContainText('likely a phishing attempt')
  await expect(page.getByTestId('english-note')).toContainText('in English, following the paper’s original prompt')
  await expect(page.getByTestId('brief-reason')).toContainText('3-day-old domain')
  await expect(page.getByTestId('advice')).toContainText('Do not respond')
  await openTechnical(page)
  const reportToggle = page.getByRole('button', { name: /Show detailed report/ })
  await expect(reportToggle).toHaveAttribute('aria-expanded', 'false')  // collapsed by default
  await reportToggle.click()
  await expect(reportToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('detailed-report')).toBeVisible()
  const provenance = page.getByTestId('provenance')
  await expect(provenance).toContainText('Live agent'); await expect(provenance).toContainText('gemini-3.5-flash')
  await expect(provenance).toContainText('Not comparable to the paper.')
  await page.getByRole('button', { name: /Deviations from the paper/ }).or(page.getByText(/Deviations from the paper/)).first().click()
  await expect(provenance).toContainText('not GPT-4o')
  await expect(page.getByTestId('model-data-notice')).toContainText('Free tier')
  await expect(page.getByTestId('data-notice')).toHaveCount(0)
  await expect(page.getByTestId('engine-notes')).toContainText('differ from the paper')
  await page.getByRole('button', { name: /Show evidence \(4\)/ }).click()
  const evidence = page.getByTestId('evidence-list')
  await expect(evidence).toContainText('redirect_chain'); await expect(evidence).toContainText('Fed to the decision prompt')
  await expect(evidence).toContainText('"final_url": "https://example-track.top/"')
  await page.getByRole('button', { name: /Execution trace/ }).click()
  const steps = page.getByTestId('trace-list').locator('li')
  await expect(steps).toHaveCount(6)
  await expect(steps.first()).toContainText('Extract URLs'); await expect(steps.last()).toContainText('Write the explanation')
  await shot(page, 'completed')
  await page.getByRole('button', { name: 'Open Investigation' }).click()
  const inspector = page.getByTestId('evidence-inspector-content')
  await expect(inspector).toContainText('US POSTAL')
  await expect(inspector).toContainText('Fed to the model’s decision prompt')
})

test('partial job keeps its decision and marks skipped steps and warnings', async ({ page }) => {
  await open(page)
  await run(page, 'partial')
  await expect(page.locator('.result-partial')).toHaveText('Partial result')
  await expect(page.locator('.result-verdict')).toHaveText('Phishing or spam')
  await expect(page.getByTestId('engine-notes')).toContainText('brand search')
  await openTechnical(page)
  await page.getByRole('button', { name: /Execution trace/ }).click()
  await expect(page.locator('.trace-status.skipped')).toContainText('Skipped')
  await shot(page, 'partial')
})

test('a missing explanation message is stated, never replaced', async ({ page }) => {
  await open(page)
  await run(page, 'no_explanation')
  await expect(page.getByTestId('explanation-missing')).toBeVisible()
  await expect(page.getByTestId('english-note')).toHaveCount(0)
  await expect(page.getByTestId('advice')).toContainText('Do not respond')
})

test('error job: no decision, collected evidence kept', async ({ page }) => {
  await open(page)
  await run(page, 'error_quota')
  await expect(page.getByRole('heading', { name: 'Model quota exhausted' })).toBeVisible()
  await expect(page.getByTestId('no-decision')).toBeVisible()
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await expect(page.getByText('LLM_QUOTA_EXCEEDED')).toBeVisible()
  await expect(page.getByRole('button', { name: /Show evidence collected \(3\)/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Investigation' })).toHaveCount(0)
  await shot(page, 'error')
})

test('pending job shows its queue position and can be cancelled with DELETE', async ({ page, request }) => {
  await open(page)
  await run(page, 'hold_pending')
  await expect(page.getByTestId('job-phase')).toContainText('position 3')
  await shot(page, 'pending')
  await page.getByRole('button', { name: 'Cancel analysis' }).click()
  await expect(page.getByRole('heading', { name: 'Stopped waiting for a response' })).toBeVisible()
  await expect.poll(async () => (await (await request.get(`${MOCK}/__admin/calls`)).json()).some((call: { method: string }) => call.method === 'DELETE')).toBe(true)
})

test('running job shows the current step and stops polling after cancel', async ({ page, request }) => {
  await open(page)
  await run(page, 'hold_running')
  await expect(page.getByTestId('job-phase')).toContainText('Read the page text')
  await shot(page, 'running')
  await page.getByRole('button', { name: 'Cancel analysis' }).click()
  await expect(page.getByRole('heading', { name: 'Stopped waiting for a response' })).toBeVisible()
  const count = async () => (await (await request.get(`${MOCK}/__admin/calls`)).json()).filter((call: { method: string; path: string }) => call.method === 'GET' && call.path.includes('/analyses/')).length
  const before = await count()
  await page.waitForTimeout(2500)
  expect(await count()).toBe(before)
})

const failures: [string, string, string | RegExp][] = [
  ['http_401', 'The SmishX backend rejected the credentials', ''],
  ['http_409', 'The selected model cannot be used', '2 minutes'],
  ['http_413', 'The request is too large', ''],
  ['http_422', 'The API did not accept this input', ''],
  ['http_422_model', 'Unknown model', ''],
  ['http_429', 'Engine is busy', '30 seconds'],
  ['http_429_daily', 'Daily analysis limit reached', '60 minutes'],
  ['http_503_queue', 'The SmishX queue is full', '20 seconds'],
  ['http_503_engine', 'The SmishX backend is not ready', '45 seconds'],
  ['http_504', 'The engine took too long', ''],
  ['timeout', 'The engine took too long', ''],
  ['get_expired', 'The result has expired or is gone', ''],
  ['get_503', 'The SmishX backend is not ready', '15 seconds'],
  ['bad_shape', 'The engine did not finish the analysis', ''],
  ['bad_job', 'The engine did not finish the analysis', ''],
]
const errorCodes: Record<string, string> = { http_409: 'MODEL_UNAVAILABLE', http_429: 'RATE_LIMITED', http_429_daily: 'DAILY_LIMIT_REACHED', http_503_queue: 'QUEUE_FULL' }
for (const [scenario, title, retry] of failures) {
  test(`upstream ${scenario} is shown honestly, without a result or auto retry`, async ({ page, request }) => {
    const before = (await (await request.get(`${MOCK}/__admin/calls`)).json()).filter((call: { method: string }) => call.method === 'POST').length
    await open(page)
    await run(page, scenario)
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible({ timeout: 15_000 })
    if (retry) await expect(page.getByTestId('retry-after')).toContainText(retry)
    if (errorCodes[scenario]) await expect(page.getByTestId('error-code').first()).toHaveText(`Error code: ${errorCodes[scenario]}`)
    await expect(page.locator('.result-verdict')).toHaveCount(0)
    await page.waitForTimeout(1200)
    const posts = (await (await request.get(`${MOCK}/__admin/calls`)).json()).filter((call: { method: string }) => call.method === 'POST').length
    expect(posts - before).toBe(1)
  })
}

test('offline backend: not ready, analysis disabled, no invented result', async ({ page, request }) => {
  await request.post(`${MOCK}/__admin/mode/offline`)
  await page.waitForTimeout(1300)
  await page.goto('/scanner')
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await field(page).fill(sms('completed'))
  await expect(page.getByTestId('availability-smishx-agent')).toContainText('The SmishX backend is not ready')
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await shot(page, 'offline')
})

test('model picker lists status, reason, quota, benchmark and notice; the choice is sent', async ({ page, request }) => {
  await open(page)
  const picker = page.getByTestId('model-picker')
  await expect(picker).toBeVisible()
  await expect(page.getByTestId('model-status-gemini-3.5-flash')).toHaveText('Available')
  await expect(page.getByTestId('model-status-groq-gpt-oss-20b')).toHaveText('Rate limited')
  await expect(page.getByTestId('model-status-cf-llama-3.2-11b-vision')).toHaveText('Unavailable')
  await expect(page.getByTestId('model-option-groq-gpt-oss-20b').locator('input')).toBeDisabled()
  await expect(page.getByTestId('model-details-groq-gpt-oss-20b')).toContainText('Per-minute token quota used up.')
  await expect(page.getByTestId('model-details-groq-gpt-oss-20b')).toContainText('1,000')
  await expect(page.getByTestId('model-data-notice')).toContainText('Free tier')
  await expect(page.getByTestId('engine-limits')).toContainText('250')
  await page.getByTestId('model-option-qwen3-vl-8b').click()
  await expect(page.getByTestId('model-details-qwen3-vl-8b')).toContainText('90.75%')
  await expect(page.getByTestId('model-details-qwen3-vl-8b')).toContainText('F1 90.52%')
  await page.getByTestId('model-option-gemma3-12b').click()
  await expect(page.getByTestId('model-details-gemma3-12b')).toContainText('83.75%')
  await expect(page.getByTestId('model-details-gemma3-12b')).toContainText('a different setup than the one the web calls')
  await page.getByTestId('model-option-qwen3-vl-8b').click()
  await shot(page, 'model-picker')
  await run(page, 'completed')
  await expect(page.locator('.result-verdict')).toBeVisible()
  const calls: { method: string; body?: { model?: string } }[] = await (await request.get(`${MOCK}/__admin/calls`)).json()
  expect(calls.filter(call => call.method === 'POST').at(-1)?.body?.model).toBe('qwen3-vl-8b')
})

test('compare shows each engine as soon as it finishes and never merges labels', async ({ page }) => {
  await open(page, 'Compare')
  await expect(page.getByTestId('compare-model-note')).toContainText('gemini-3.5-flash')
  await runCompare(page, 'hold_running')
  await expect(page.getByTestId('result-viguard-ml')).toBeVisible()  // finished first, SmishX still running
  await expect(page.getByTestId('job-progress')).toBeVisible()
  await expect(page.getByTestId('result-smishx-agent')).toHaveCount(0)
  await shot(page, 'compare-running')
  await page.getByRole('button', { name: 'Hủy phân tích' }).click()
  await open(page, 'Compare')
  await runCompare(page, 'completed')
  await expect(page.getByTestId('result-smishx-agent').locator('.result-verdict')).toHaveText('Phishing or spam')
  await expect(page.getByTestId('result-viguard-ml')).toBeVisible()
})

test('XSS: hostile backend strings stay inert text and URLs are not links', async ({ page }) => {
  const dialogs: string[] = []
  page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss() })
  await open(page)
  await run(page, 'xss')
  await expect(page.getByTestId('explanation-message')).toContainText('<img src=x onerror=')
  await openTechnical(page)
  await page.getByRole('button', { name: /Show detailed report/ }).click()
  await page.getByRole('button', { name: /Show evidence/ }).click()
  await expect(page.getByTestId('evidence-list')).toContainText('<script>window.__pwned=1</script>')
  await expect(page.getByTestId('decision-urls')).toContainText('javascript:alert(1)')
  const results = page.getByTestId('result-smishx-agent')
  await expect(results.locator('a, img, script, iframe, svg[onload]')).toHaveCount(0)
  await expect(results.locator('[onerror], [onclick], [href^="javascript"]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  expect(dialogs).toEqual([])
  await shot(page, 'xss')
})

test('no secret reaches the browser: no token, backend URL or SMS in storage or API bodies', async ({ page }) => {
  const bodies: string[] = []
  page.on('response', async response => { if (response.url().includes('/api/v1')) bodies.push(await response.text().catch(() => '')) })
  await open(page)
  await run(page, 'completed')
  await expect(page.locator('.result-verdict')).toBeVisible()
  const all = bodies.join('\n')
  expect(all).not.toContain('TEST-ONLY-BACKEND-TOKEN'); expect(all).not.toContain('8765'); expect(all).not.toContain('test-only-salt')
  const storage = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
  expect(storage).not.toContain('TEST ONLY'); expect(storage).not.toContain('an_')
  expect(page.url()).not.toContain('an_')
})

test('a slow job gets a "taking long" notice after 2 minutes (API) and keeps polling; 404 means expired', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await run(page, 'hold_running')
  await expect(page.getByTestId('job-phase')).toContainText('Read the page text')
  await expect(page.getByTestId('job-slow')).toHaveCount(0)
  await page.clock.fastForward('02:10')
  await expect(page.getByTestId('job-slow')).toContainText('over 2 minutes')
  await expect(page.getByTestId('job-phase')).toBeVisible()  // still waiting, nothing invented
})

const footer = (page: Page) => page.getByTestId('footer-engines')

test('footer reports the real state of the selected engines, never a fixed sentence', async ({ page }) => {
  await open(page)
  await expect(footer(page)).toHaveText('SmishX Agent: Ready · Live agent')
  await expect(footer(page).locator('[lang="en"]')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Quick', exact: true }).click()
  await expect(footer(page)).toHaveText('ViGuard ML: Chưa sẵn sàng')
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await expect(footer(page)).toContainText('ViGuard ML: Chưa sẵn sàng')
  await expect(footer(page)).toContainText('SmishX Agent: Ready · Live agent')
  await expect(page.locator('footer')).not.toContainText('Chưa kết nối engine')
  // No engine is selected away from the Scanner, so the footer claims nothing about one.
  await page.getByRole('link', { name: 'Home', exact: true }).first().click()
  await expect(footer(page)).toHaveCount(0)
  await expect(page.locator('footer')).toContainText('Bản phát triển')
  await expect(page.locator('footer')).not.toContainText(/engine|Ready|sẵn sàng/i)
})

test('footer never says ready when the engine is not, or when the API cannot be reached', async ({ page, request }) => {
  await request.post(`${MOCK}/__admin/mode/offline`)
  await page.waitForTimeout(1300)
  await page.goto('/scanner')
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await expect(footer(page)).toHaveText('SmishX Agent: Not ready')
  await page.route('**/api/v1/engines', route => route.abort())
  await page.reload()
  await expect(footer(page)).toHaveText('Engine: chưa xác định (mất kết nối)')
  // The footer must not repeat the Scanner's own sentences, or the page states the same thing twice.
  await expect(page.getByText('Chưa kết nối được backend.', { exact: true })).toHaveCount(1)
})

test('a running job lists reported steps, marks the current one and dims the unreported ones', async ({ page }) => {
  await open(page)
  await run(page, 'hold_running')
  const rows = page.getByTestId('job-steps').locator('li')
  const done = page.getByTestId('job-steps').locator('li[data-state="completed"]')
  await expect(done).toHaveCount(2)
  await expect(done.first()).toContainText('Extract URLs and brands from the message')
  await expect(done.first()).toContainText('Completed')
  await expect(done.first()).toContainText('100 ms')
  const current = page.getByTestId('job-steps').locator('li[data-state="current"]')
  await expect(current).toHaveCount(1)
  await expect(current).toContainText('Read the page text')
  await expect(current).toContainText('Running')
  const waiting = page.getByTestId('job-steps').locator('li[data-state="unreported"]')
  await expect(waiting.filter({ hasText: 'Write the explanation' })).toHaveCount(1)
  await expect(waiting.filter({ hasText: 'Follow the redirect chain' })).toHaveCount(0)
  await expect(page.getByTestId('job-progress')).toContainText('some may not run for this message')
  await expect(rows).toHaveCount(10)
  await expect(page.getByTestId('job-steps').locator('a')).toHaveCount(0)
  await shot(page, 'running-steps')
  await page.getByRole('button', { name: 'Cancel analysis' }).click()
})

test('step names from the backend stay inert plain text while the job runs', async ({ page }) => {
  const hostile = '<img src=x onerror="window.__pwned=1">'
  await page.route('**/api/v1/analyses/*', async route => {
    if (route.request().method() !== 'GET') { await route.continue(); return }
    const response = await route.fetch()
    const body = await response.json()
    for (const step of body.execution_trace ?? []) { step.name = hostile; step.latency_ms = null }
    await route.fulfill({ response, json: body })
  })
  await open(page)
  await run(page, 'hold_running')
  const done = page.getByTestId('job-steps').locator('li[data-state="completed"]')
  await expect(done.first()).toContainText(hostile)
  await expect(done.first()).not.toContainText('ms')
  await expect(page.getByTestId('job-steps').locator('img, a')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  await page.getByRole('button', { name: 'Cancel analysis' }).click()
})

test('the provider data notice returns to the result when the picker no longer shows it', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  await expect(page.locator('.result-verdict')).toBeVisible()
  await expect(page.getByText('Free tier: the provider may use inputs')).toHaveCount(1)
  await page.getByTestId('model-option-qwen3-vl-8b').click()
  await expect(page.getByTestId('data-notice')).toContainText('Free tier')
  await expect(page.getByText('Free tier: the provider may use inputs')).toHaveCount(1)
})

test('compare has no picker, so the result carries the data notice', async ({ page }) => {
  await open(page, 'Compare')
  await runCompare(page, 'completed')
  await expect(page.getByTestId('result-smishx-agent').getByTestId('data-notice')).toContainText('Free tier')
})
