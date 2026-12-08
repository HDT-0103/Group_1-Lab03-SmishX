// SMISHX_WORKER_TEST_ONLY — transport fixtures for the live/recorded UI; never imported by app source.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { engines, result } from './fixtures/scanner'
import { smishxDemos } from '../src/features/scanner/smishxDemo'

test.use({ viewport: { width: 1440, height: 1000 } })
const field = (page: Page) => page.getByRole('textbox', { name: 'Tin nhắn SMS' })
const submit = (page: Page) => page.getByRole('button', { name: 'Phân tích SMS', exact: true })
const connected = (page: Page) => expect(page.getByText('Đã kết nối API v1')).toBeVisible()

type Source = 'live' | 'recorded'
function agent(source: Source) {
  const value = result('smishx-agent', 'phishing_or_spam')
  value.prediction!.taxonomy_version = 'smishx-worker/binary-category-v1'
  value.explanation = { summary: 'TEST ONLY: giải thích từ model.', advice: [], method: 'LLM agent pipeline (test-model)' }
  value.warnings = source === 'recorded' ? ['Replayed from a recorded run; the live agent was not executed for this request.', 'Model is not GPT-4o.'] : ['Model is not GPT-4o.']
  value.execution_trace = [{ id: 'step-1', name: 'redirect_chain', source: 'requests.head', status: 'failed', summary: 'timeout', latency_ms: 10000, evidence_ids: ['ev1'] },
    { id: 'step-2', name: 'brand_search', source: 'google-custom-search', status: 'skipped', summary: 'skipped (no key)', latency_ms: 0, evidence_ids: [] }]
  value.evidence = [{ id: 'ev1', kind: 'redirect_chain', source: 'requests.head', status: 'error', summary: 'timeout' }]
  value.provenance = { source, model: 'test-model', endpoint_host: 'llm.test', code_commit: 'abc123', run_at: '2026-12-07T02:58:02Z', comparable_to_paper: false }
  return value
}
async function mock(page: Page, mode: 'live' | 'recorded') {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(false, true).map(item => item.engine_id === 'smishx-agent' ? { ...item, mode, labels: ['legitimate', 'phishing_or_spam'], max_text_codepoints: 1000 } : item) } }))
}
async function openDeep(page: Page) {
  await page.goto('/scanner'); await connected(page)
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
}

test('TEST ONLY live result shows Live agent badge, model, non-comparability and real trace statuses', async ({ page }) => {
  await mock(page, 'live')
  let body: unknown
  await page.route('**/api/v1/analyze', route => { body = route.request().postDataJSON(); return route.fulfill({ json: agent('live') }) })
  await openDeep(page)
  await expect(page.getByTestId('live-notice')).toContainText('Jina Reader')
  await expect(page.locator('.scanner-boundary')).toContainText('sandbox cô lập')
  await field(page).fill(smishxDemos[2].text); await submit(page).click()
  const badge = page.getByTestId('provenance')
  await expect(badge).toHaveAttribute('data-source', 'live')
  await expect(badge).toContainText('Live agent'); await expect(badge).toContainText('test-model')
  await expect(badge).toContainText('Không so sánh trực tiếp với kết quả trong paper.')
  await expect(badge).not.toContainText('Recorded')
  await expect(page.locator('.result-verdict')).toHaveText('phishing_or_spam')
  await expect(page.getByText('Nhãn gốc của engine, nghĩa là lừa đảo hoặc spam.')).toBeVisible()
  expect(body).toEqual({ engine_id: 'smishx-agent', text: smishxDemos[2].text })
  await page.getByRole('button', { name: 'Mở Investigation' }).click()
  await expect(page.getByTestId('provenance')).toContainText('Live agent')
  await expect(page.getByText('timeout').first()).toBeVisible()
})

test('TEST ONLY recorded result is labelled as a replay with model and recording date', async ({ page }) => {
  await mock(page, 'recorded')
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: agent('recorded') }))
  await openDeep(page)
  await expect(page.getByTestId('recorded-notice')).toContainText('offline')
  await expect(page.getByTestId('live-notice')).toHaveCount(0)
  await expect(page.locator('.scanner-boundary')).not.toContainText('sandbox cô lập')
  await smishxDemoButton(page, 0).click(); await submit(page).click()
  const badge = page.getByTestId('provenance')
  await expect(badge).toHaveAttribute('data-source', 'recorded')
  await expect(badge).toContainText('Recorded run'); await expect(badge).toContainText('test-model'); await expect(badge).toContainText('ghi ngày')
  await expect(badge).toContainText('không phải phân tích mới')
  await expect(badge).toContainText('Không so sánh trực tiếp với kết quả trong paper.')
  await expect(page.getByTestId('engine-notes')).toContainText('Replayed from a recorded run')
})

const smishxDemoButton = (page: Page, index: number) => page.locator('.scanner-demos button').nth(index)

test('TEST ONLY unknown message in recorded mode says no recorded result and keeps replay available', async ({ page }) => {
  await mock(page, 'recorded')
  let calls = 0
  await page.route('**/api/v1/analyze', route => { calls++; return route.fulfill({ status: 503, json: { error: { code: 'MODEL_NOT_READY', message: 'x' }, engine_id: 'smishx-agent' } }) })
  await openDeep(page)
  await field(page).fill('Tin nhắn lạ chưa từng được ghi'); await submit(page).click()
  await expect(page.getByRole('heading', { name: 'Chưa có kết quả recorded cho tin này' })).toBeVisible()
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await expect(page.getByTestId('recorded-notice')).toBeVisible()  // not downgraded to "not ready"
  await expect(page.locator('.scanner-demos button')).toHaveCount(smishxDemos.length)
  expect(calls).toBe(1)
})

test('TEST ONLY worker offline with no recordings is plain not-ready, without demos', async ({ page }) => {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(false, false) } }))
  await openDeep(page)
  await expect(page.locator('.scanner-demos')).toHaveCount(0)
  await expect(page.getByTestId('availability-smishx-agent')).toContainText('Chưa sẵn sàng')
})

test('TEST ONLY Quick mode does not show SmishX notices or demos', async ({ page }) => {
  await mock(page, 'live')
  await page.goto('/scanner'); await connected(page)
  await expect(page.getByTestId('live-notice')).toHaveCount(0)
  await expect(page.locator('.scanner-demos')).toHaveCount(0)
})

test('TEST ONLY invalid provenance in a response is rejected, not rendered', async ({ page }) => {
  await mock(page, 'live')
  const bad = agent('live') as unknown as { provenance: Record<string, unknown> }
  bad.provenance.comparable_to_paper = 'yes'
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: bad }))
  await openDeep(page)
  await field(page).fill(smishxDemos[1].text); await submit(page).click()
  await expect(page.getByRole('heading', { name: 'Phản hồi chưa đúng định dạng' })).toBeVisible()
})

test('demo samples are byte-identical to the committed reviewed recorded runs', async () => {
  const directory = join(process.cwd(), '..', 'backend', 'recorded_runs', 'smishx')
  const recorded = new Set<string>()
  for (const name of (await readdir(directory)).filter(file => file.endsWith('.json') && file !== 'manifest.json')) recorded.add(JSON.parse(await readFile(join(directory, name), 'utf8')).sms)
  for (const demo of smishxDemos) expect(recorded.has(demo.text), demo.name).toBe(true)
  expect(smishxDemos.length).toBe(recorded.size)
})

test('TEST ONLY demo list is grouped, tags agree/disagree with the team label and says it is not ground truth', async ({ page }) => {
  await mock(page, 'recorded')
  await openDeep(page)
  await expect(page.getByRole('group', { name: /Tiếng Anh/ })).toBeVisible()
  await expect(page.getByRole('group', { name: /Tiếng Việt.*ngoài paper/ })).toBeVisible()
  await expect(page.locator('.scanner-demos button')).toHaveCount(smishxDemos.length)
  await expect(page.getByText(/không phải ground truth/).first()).toBeVisible()
  const tags = await page.locator('.scanner-demos .demo-tag').allInnerTexts()
  expect(tags.length).toBe(smishxDemos.length)
  smishxDemos.forEach((demo, index) => expect(tags[index].startsWith(demo.recordedLabel === demo.expectedLabel ? 'khớp' : 'lệch')).toBe(true))
  expect(tags.every(tag => /^(khớp|lệch) kỳ vọng/.test(tag))).toBe(true)
})

test('TEST ONLY demo case result states expected vs returned label (agree and disagree)', async ({ page }) => {
  await mock(page, 'recorded')
  const demo = smishxDemos[2]
  const value = agent('recorded')
  value.prediction!.label = demo.expectedLabel === 'legitimate' ? 'phishing_or_spam' : 'legitimate'  // force a disagreement
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: value }))
  await openDeep(page)
  await field(page).fill(demo.text); await submit(page).click()
  await expect(page.getByTestId('demo-check')).toHaveAttribute('data-match', 'false')
  await expect(page.getByTestId('demo-check')).toContainText('lệch')
  await expect(page.getByTestId('demo-check')).toContainText('do nhóm soạn')
  value.prediction!.label = demo.expectedLabel
  await field(page).fill(demo.text + ' '); await field(page).fill(demo.text); await submit(page).click()
  await expect(page.getByTestId('demo-check')).toHaveAttribute('data-match', 'true')
})

test('TEST ONLY a message that is not a demo gets no expected-label claim', async ({ page }) => {
  await mock(page, 'recorded')
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: agent('recorded') }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  await expect(page.locator('.result-verdict')).toBeVisible()
  await expect(page.getByTestId('demo-check')).toHaveCount(0)
})

test('TEST ONLY engine notes: Vietnamese summary from provenance, original text collapsed by default', async ({ page }) => {
  await mock(page, 'recorded')
  const value = agent('recorded')
  value.provenance!.model = 'another-backend-model'
  value.warnings = ['TEST ONLY original note.', 'Brand search skipped (no Google key): TEST ONLY.']
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: value }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  const notes = page.getByTestId('engine-notes')
  await expect(notes).toContainText('Mô hình LLM: another-backend-model.')
  await expect(notes).toContainText('khác thiết lập của paper')
  await expect(notes).toContainText('brand search')
  const toggle = notes.getByRole('button', { name: 'Nguyên văn từ engine (2)' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(notes.getByRole('listitem')).toHaveCount(0)
  await toggle.focus(); await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(notes.getByRole('listitem')).toHaveText(value.warnings)
  await expect(page.getByTestId('result-smishx-agent')).not.toContainText('Gemini')
})

test('TEST ONLY engine notes claim nothing the response does not say', async ({ page }) => {
  await mock(page, 'live')
  const value = agent('live')
  value.provenance!.comparable_to_paper = true
  value.warnings = []; value.execution_trace = []
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: value }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  const notes = page.getByTestId('engine-notes')
  await expect(notes).toContainText('Mô hình LLM: test-model.')
  await expect(notes).not.toContainText('khác thiết lập')
  await expect(notes).not.toContainText('brand search')
  await expect(notes.getByRole('button')).toHaveCount(0)
})

test('TEST ONLY How it works is collapsed, only for agent modes, and states the boundaries', async ({ page }) => {
  await mock(page, 'recorded')
  await page.goto('/scanner'); await connected(page)
  await expect(page.getByTestId('how-it-works')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  const how = page.getByTestId('how-it-works')
  const toggle = how.getByRole('button', { name: 'Cách hoạt động' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(how).toContainText('Web không tự truy cập liên kết, tìm kiếm hay gọi LLM')
  await expect(how).toContainText('kế thừa từ paper SmishX')
  await expect(how).toContainText('do nhóm xây dựng')
  await expect(how).toContainText('không có phân tích mới')
})

for (const [code, status, title, action] of [
  ['UPSTREAM_TIMEOUT', 504, 'Engine xử lý quá thời gian', 'thử lại sau'],
  ['UPSTREAM_FAILURE', 502, 'Engine chưa hoàn tất phân tích', 'báo cho người vận hành'],
  ['RATE_LIMITED', 429, 'Engine đang bận', 'Đợi khoảng một phút'],
] as const) test(`TEST ONLY ${code} is explained in Vietnamese with a next action`, async ({ page }) => {
  await mock(page, 'live')
  await page.route('**/api/v1/analyze', route => route.fulfill({ status, json: { error: { code, message: 'English backend message' }, engine_id: 'smishx-agent' } }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.locator('.scanner-error')).toContainText(action)
  await expect(page.locator('.scanner-error')).not.toContainText('English backend message')
})

test('TEST ONLY offline status is Vietnamese; the backend wording stays available', async ({ page }) => {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(false, true).map(item => item.engine_id === 'smishx-agent' ? { ...item, mode: 'recorded', reason: 'TEST ONLY English reason' } : item) } }))
  await openDeep(page)
  const status = page.getByTestId('availability-smishx-agent')
  await expect(status).toContainText('chỉ phát lại được tin đã ghi')
  await expect(status).toContainText('Kiểm tra lại kết nối')
  await expect(status.locator('.scanner-original')).not.toHaveAttribute('open', '')
})

test('TEST ONLY trace keeps response order and explains failed and skipped steps', async ({ page }) => {
  await mock(page, 'recorded')
  const value = agent('recorded')
  value.execution_trace.push({ id: 'step-3', name: 'a_future_tool', source: 'other-backend', status: 'completed', summary: 'TEST ONLY done', latency_ms: 12, evidence_ids: [] })
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: value }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  await page.getByRole('button', { name: 'Mở Investigation' }).click()
  await expect(page.getByTestId('trace-counts')).toHaveText('3 bước: 1 hoàn tất · 1 không hoàn tất · 1 bỏ qua')
  const first = page.getByTestId('trace-step-0')
  await expect(first).toContainText('Theo chuỗi chuyển hướng'); await expect(first).toContainText('redirect_chain')
  await expect(first).toContainText('Lý do không hoàn tất: Quá thời gian chờ.'); await expect(first).toContainText('10.000 ms')
  await expect(page.getByTestId('trace-step-1')).toContainText('Lý do bỏ qua: Chưa cấu hình khóa API')
  await expect(page.getByTestId('trace-step-2').getByRole('heading')).toHaveText('a_future_tool')
  await expect(page.locator('.trace-step')).toHaveCount(3)
})
