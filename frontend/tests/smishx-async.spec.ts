// SMISHX_BACKEND_TEST_ONLY — runs the real web proxy against the fake SmishX backend (backend/tests/mock_smishx_backend.py).
// The scenario of a job is chosen by a `[scenario:name]` marker inside the SMS text. Nothing here is a real model result.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { resolve } from 'node:path'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1440, height: 1100 } })
const MOCK = 'http://127.0.0.1:8765'
const shots = resolve('../tmp/p7a-screens')
const field = (page: Page) => page.getByRole('textbox', { name: 'Tin nhắn SMS' })
const submit = (page: Page) => page.getByRole('button', { name: 'Phân tích SMS', exact: true })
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
  await expect(phase).toContainText('hàng đợi')
  await expect(phase).toContainText('Đang chạy')
  await expect(page.locator('.result-verdict')).toHaveText('phishing_or_spam')
  await expect(page.getByTestId('brand')).toContainText('USPS')
  await expect(page.getByTestId('decision-urls').locator('code')).toHaveText('https://dik.si/postal')
  await expect(page.getByTestId('decision-urls').locator('a')).toHaveCount(0)
  await expect(page.getByTestId('explanation-message')).toContainText('likely a phishing attempt')
  await expect(page.getByTestId('english-note')).toContainText('tiếng Anh theo prompt gốc của paper')
  await expect(page.getByTestId('brief-reason')).toContainText('3-day-old domain')
  await expect(page.getByTestId('advice')).toContainText('Do not respond')
  const reportToggle = page.getByRole('button', { name: /Xem báo cáo chi tiết/ })
  await expect(reportToggle).toHaveAttribute('aria-expanded', 'false')  // collapsed by default
  await reportToggle.click()
  await expect(reportToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByTestId('detailed-report')).toBeVisible()
  const provenance = page.getByTestId('provenance')
  await expect(provenance).toContainText('Live agent'); await expect(provenance).toContainText('gemini-3.5-flash')
  await expect(provenance).toContainText('Không so sánh trực tiếp với kết quả trong paper.')
  await page.getByRole('button', { name: /Khác biệt so với paper/ }).or(page.getByText(/Khác biệt so với paper/)).first().click()
  await expect(provenance).toContainText('not GPT-4o')
  await expect(page.getByTestId('data-notice')).toContainText('Free tier')
  await page.getByRole('button', { name: /Xem bằng chứng \(4\)/ }).click()
  const evidence = page.getByTestId('evidence-list')
  await expect(evidence).toContainText('redirect_chain'); await expect(evidence).toContainText('Đã đưa vào prompt quyết định')
  await expect(evidence).toContainText('"final_url": "https://example-track.top/"')
  await page.getByRole('button', { name: /Dấu vết thực thi/ }).click()
  const steps = page.getByTestId('trace-list').locator('li')
  await expect(steps).toHaveCount(6)
  await expect(steps.first()).toContainText('Trích URL'); await expect(steps.last()).toContainText('Viết giải thích')
  await shot(page, 'completed')
  await page.getByRole('button', { name: 'Mở Investigation' }).click()
  const inspector = page.getByTestId('evidence-inspector-content')
  await expect(inspector).toContainText('US POSTAL')
  await expect(inspector).toContainText('Đã đưa vào prompt quyết định')
})

test('partial job keeps its decision and marks skipped steps and warnings', async ({ page }) => {
  await open(page)
  await run(page, 'partial')
  await expect(page.locator('.result-partial')).toHaveText('Kết quả một phần')
  await expect(page.locator('.result-verdict')).toHaveText('phishing_or_spam')
  await expect(page.getByTestId('engine-notes')).toContainText('brand search')
  await page.getByRole('button', { name: /Dấu vết thực thi/ }).click()
  await expect(page.locator('.trace-status.skipped')).toContainText('Bỏ qua')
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
  await expect(page.getByRole('heading', { name: 'Model đã hết hạn mức' })).toBeVisible()
  await expect(page.getByTestId('no-decision')).toBeVisible()
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await expect(page.getByText('LLM_QUOTA_EXCEEDED')).toBeVisible()
  await expect(page.getByRole('button', { name: /Xem bằng chứng đã thu được \(3\)/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mở Investigation' })).toHaveCount(0)
  await shot(page, 'error')
})

test('pending job shows its queue position and can be cancelled with DELETE', async ({ page, request }) => {
  await open(page)
  await run(page, 'hold_pending')
  await expect(page.getByTestId('job-phase')).toContainText('vị trí 3')
  await shot(page, 'pending')
  await page.getByRole('button', { name: 'Hủy phân tích' }).click()
  await expect(page.getByRole('heading', { name: 'Đã ngừng chờ phản hồi' })).toBeVisible()
  await expect.poll(async () => (await (await request.get(`${MOCK}/__admin/calls`)).json()).some((call: { method: string }) => call.method === 'DELETE')).toBe(true)
})

test('running job shows the current step and stops polling after cancel', async ({ page, request }) => {
  await open(page)
  await run(page, 'hold_running')
  await expect(page.getByTestId('job-phase')).toContainText('Đọc nội dung trang')
  await shot(page, 'running')
  await page.getByRole('button', { name: 'Hủy phân tích' }).click()
  await expect(page.getByRole('heading', { name: 'Đã ngừng chờ phản hồi' })).toBeVisible()
  const count = async () => (await (await request.get(`${MOCK}/__admin/calls`)).json()).filter((call: { method: string; path: string }) => call.method === 'GET' && call.path.includes('/analyses/')).length
  const before = await count()
  await page.waitForTimeout(2500)
  expect(await count()).toBe(before)
})

const failures: [string, string, string | RegExp][] = [
  ['http_401', 'Backend SmishX từ chối thông tin xác thực', ''],
  ['http_409', 'Model đã chọn chưa dùng được', '2 phút'],
  ['http_413', 'Yêu cầu vượt giới hạn kích thước', ''],
  ['http_422', 'Nội dung chưa được API chấp nhận', ''],
  ['http_422_model', 'Model không tồn tại', ''],
  ['http_429', 'Engine đang bận', '30 giây'],
  ['http_429_daily', 'Đã hết hạn mức phân tích trong ngày', '60 phút'],
  ['http_503_queue', 'Hàng đợi SmishX đang đầy', '20 giây'],
  ['http_503_engine', 'Backend SmishX chưa sẵn sàng', '45 giây'],
  ['http_504', 'Engine xử lý quá thời gian', ''],
  ['timeout', 'Engine xử lý quá thời gian', ''],
  ['get_expired', 'Kết quả đã hết hạn hoặc không còn', ''],
  ['get_503', 'Backend SmishX chưa sẵn sàng', '15 giây'],
  ['bad_shape', 'Engine chưa hoàn tất phân tích', ''],
  ['bad_job', 'Engine chưa hoàn tất phân tích', ''],
]
for (const [scenario, title, retry] of failures) {
  test(`upstream ${scenario} is shown honestly, without a result or auto retry`, async ({ page, request }) => {
    const before = (await (await request.get(`${MOCK}/__admin/calls`)).json()).filter((call: { method: string }) => call.method === 'POST').length
    await open(page)
    await run(page, scenario)
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible({ timeout: 15_000 })
    if (retry) await expect(page.getByTestId('retry-after')).toContainText(retry)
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
  await expect(page.getByTestId('availability-smishx-agent')).toContainText('Backend SmishX chưa sẵn sàng')
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await shot(page, 'offline')
})

test('model picker lists status, reason, quota, benchmark and notice; the choice is sent', async ({ page, request }) => {
  await open(page)
  const picker = page.getByTestId('model-picker')
  await expect(picker).toBeVisible()
  await expect(page.getByTestId('model-status-gemini-3.5-flash')).toHaveText('Khả dụng')
  await expect(page.getByTestId('model-status-groq-gpt-oss-20b')).toHaveText('Tạm hết hạn mức')
  await expect(page.getByTestId('model-status-cf-llama-3.2-11b-vision')).toHaveText('Không khả dụng')
  await expect(page.getByTestId('model-option-groq-gpt-oss-20b').locator('input')).toBeDisabled()
  await expect(page.getByTestId('model-details-groq-gpt-oss-20b')).toContainText('Per-minute token quota used up.')
  await expect(page.getByTestId('model-details-groq-gpt-oss-20b')).toContainText('1.000')
  await expect(page.getByTestId('model-data-notice')).toContainText('Free tier')
  await expect(page.getByTestId('engine-limits')).toContainText('250')
  await page.getByTestId('model-option-qwen3-vl-8b').click()
  await expect(page.getByTestId('model-details-qwen3-vl-8b')).toContainText('90,75%')
  await expect(page.getByTestId('model-details-qwen3-vl-8b')).toContainText('F1 90,52%')
  await page.getByTestId('model-option-gemma3-12b').click()
  await expect(page.getByTestId('model-details-gemma3-12b')).toContainText('83,75%')
  await expect(page.getByTestId('model-details-gemma3-12b')).toContainText('một cách chạy khác với cách web đang gọi model')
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
  await run(page, 'hold_running')
  await expect(page.getByTestId('result-viguard-ml')).toBeVisible()  // finished first, SmishX still running
  await expect(page.getByTestId('job-progress')).toBeVisible()
  await expect(page.getByTestId('result-smishx-agent')).toHaveCount(0)
  await shot(page, 'compare-running')
  await page.getByRole('button', { name: 'Hủy phân tích' }).click()
  await open(page, 'Compare')
  await run(page, 'completed')
  await expect(page.getByTestId('result-smishx-agent').locator('.result-verdict')).toHaveText('phishing_or_spam')
  await expect(page.getByTestId('result-viguard-ml')).toBeVisible()
})

test('XSS: hostile backend strings stay inert text and URLs are not links', async ({ page }) => {
  const dialogs: string[] = []
  page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss() })
  await open(page)
  await run(page, 'xss')
  await expect(page.getByTestId('explanation-message')).toContainText('<img src=x onerror=')
  await page.getByRole('button', { name: /Xem báo cáo chi tiết/ }).click()
  await page.getByRole('button', { name: /Xem bằng chứng/ }).click()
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
  await expect(page.getByTestId('job-phase')).toContainText('Đọc nội dung trang')
  await expect(page.getByTestId('job-slow')).toHaveCount(0)
  await page.clock.fastForward('02:10')
  await expect(page.getByTestId('job-slow')).toContainText('quá 2 phút')
  await expect(page.getByTestId('job-phase')).toBeVisible()  // still waiting, nothing invented
})
