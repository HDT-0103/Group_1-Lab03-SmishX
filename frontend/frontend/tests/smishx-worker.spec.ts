// SMISHX_WORKER_TEST_ONLY — transport fixtures for the live/recorded UI; never imported by app source.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { engines, result, openTechnical } from './fixtures/scanner'

test.use({ viewport: { width: 1440, height: 1000 } })
const sms = 'TEST ONLY tin nhắn hư cấu'
const field = (page: Page) => page.getByRole('textbox', { name: 'SMS message' })
const submit = (page: Page) => page.getByRole('button', { name: 'Analyze SMS', exact: true })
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
  await expect(page.locator('.scanner-boundary')).toContainText('isolated sandbox')
  await field(page).fill(sms); await submit(page).click()
  const badge = page.getByTestId('provenance')
  await expect(badge).toHaveAttribute('data-source', 'live')
  await expect(badge).toContainText('Live agent'); await expect(badge).toContainText('test-model')
  await expect(badge).toContainText('Not comparable to the paper.')
  await expect(badge).not.toContainText('Recorded')
  await expect(page.locator('.result-verdict')).toHaveText('Phishing or spam')
  await expect(page.locator('.result-label-gloss')).toHaveText('Original engine label: phishing_or_spam')
  expect(body).toEqual({ engine_id: 'smishx-agent', text: sms })
  await openTechnical(page)
  await page.getByRole('button', { name: 'Open Investigation' }).click()
  await expect(page.getByTestId('provenance')).toContainText('Live agent')
  await expect(page.getByText('timeout').first()).toBeVisible()
})

test('TEST ONLY recorded result is labelled as a replay with model and recording date', async ({ page }) => {
  await mock(page, 'recorded')
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: agent('recorded') }))
  await openDeep(page)
  await expect(page.getByTestId('recorded-notice')).toContainText('offline')
  await expect(page.getByTestId('live-notice')).toHaveCount(0)
  await expect(page.locator('.scanner-boundary')).not.toContainText('isolated sandbox')
  await field(page).fill(sms); await submit(page).click()
  const badge = page.getByTestId('provenance')
  await expect(badge).toHaveAttribute('data-source', 'recorded')
  await expect(badge).toContainText('Recorded run'); await expect(badge).toContainText('test-model'); await expect(badge).toContainText('· recorded ')
  await expect(badge).toContainText('not a new analysis')
  await expect(badge).toContainText('Not comparable to the paper.')
  await expect(page.getByTestId('engine-notes')).toContainText('Replayed from a recorded run')
})

test('TEST ONLY unknown message in recorded mode says no recorded result and keeps replay available', async ({ page }) => {
  await mock(page, 'recorded')
  let calls = 0
  await page.route('**/api/v1/analyze', route => { calls++; return route.fulfill({ status: 503, json: { error: { code: 'MODEL_NOT_READY', message: 'x' }, engine_id: 'smishx-agent' } }) })
  await openDeep(page)
  await field(page).fill('Tin nhắn lạ chưa từng được ghi'); await submit(page).click()
  await expect(page.getByRole('heading', { name: 'No recorded result for this message' })).toBeVisible()
  await expect(page.locator('.result-verdict')).toHaveCount(0)
  await expect(page.getByTestId('recorded-notice')).toBeVisible()  // not downgraded to "not ready"
  expect(calls).toBe(1)
})

test('TEST ONLY worker offline with no recordings is plain not-ready', async ({ page }) => {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(false, false) } }))
  await openDeep(page)
  await expect(page.getByTestId('availability-smishx-agent')).toContainText('Not ready')
})

test('TEST ONLY Quick mode does not show SmishX notices', async ({ page }) => {
  await mock(page, 'live')
  await page.goto('/scanner'); await connected(page)
  await expect(page.getByTestId('live-notice')).toHaveCount(0)
})

test('TEST ONLY invalid provenance in a response is rejected, not rendered', async ({ page }) => {
  await mock(page, 'live')
  const bad = agent('live') as unknown as { provenance: Record<string, unknown> }
  bad.provenance.comparable_to_paper = 'yes'
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: bad }))
  await openDeep(page)
  await field(page).fill(sms); await submit(page).click()
  await expect(page.getByRole('heading', { name: 'The response had an unexpected format' })).toBeVisible()
})

test('TEST ONLY engine notes: summary from provenance, original text collapsed by default', async ({ page }) => {
  await mock(page, 'recorded')
  const value = agent('recorded')
  value.provenance!.model = 'another-backend-model'
  value.warnings = ['TEST ONLY original note.', 'Brand search skipped (no Google key): TEST ONLY.']
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: value }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  const notes = page.getByTestId('engine-notes')
  await expect(notes).toContainText('LLM model: another-backend-model.')
  await expect(notes).toContainText('differ from the paper’s setup')
  await expect(notes).toContainText('brand search')
  await openTechnical(page)
  const toggle = notes.getByRole('button', { name: 'Verbatim from the engine (2)' })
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
  await expect(notes).toContainText('LLM model: test-model.')
  await expect(notes).not.toContainText('differ from the paper')
  await expect(notes).not.toContainText('brand search')
  await openTechnical(page)
  await expect(notes.getByRole('button')).toHaveCount(0)
})

test('TEST ONLY How it works is collapsed, only for agent modes, and states the boundaries', async ({ page }) => {
  await mock(page, 'recorded')
  await page.goto('/scanner'); await connected(page)
  await expect(page.getByTestId('how-it-works')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  const how = page.getByTestId('how-it-works')
  const toggle = how.getByRole('button', { name: 'How it works' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(how).toContainText('The web does not open links, search or call an LLM itself')
  await expect(how).toContainText('inherited from the SmishX paper')
  await expect(how).toContainText('built by the team')
  await expect(how).toContainText('there is no new analysis')
})

for (const [code, status, title, action] of [
  ['UPSTREAM_TIMEOUT', 504, 'The engine took too long', 'retry later'],
  ['UPSTREAM_FAILURE', 502, 'The engine did not finish the analysis', 'tell the operator'],
  ['RATE_LIMITED', 429, 'Engine is busy', 'Wait about a minute'],
] as const) test(`TEST ONLY ${code} is explained in English with a next action`, async ({ page }) => {
  await mock(page, 'live')
  await page.route('**/api/v1/analyze', route => route.fulfill({ status, json: { error: { code, message: 'English backend message' }, engine_id: 'smishx-agent' } }))
  await openDeep(page)
  await field(page).fill('Any other message'); await submit(page).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.locator('.scanner-error')).toContainText(action)
  await expect(page.locator('.scanner-error')).not.toContainText('English backend message')
})

test('TEST ONLY offline status is English; the backend wording stays available', async ({ page }) => {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(false, true).map(item => item.engine_id === 'smishx-agent' ? { ...item, mode: 'recorded', reason: 'TEST ONLY English reason' } : item) } }))
  await openDeep(page)
  const status = page.getByTestId('availability-smishx-agent')
  await expect(status).toContainText('only reviewed recorded messages can be replayed')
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
  await openTechnical(page)
  await page.getByRole('button', { name: 'Open Investigation' }).click()
  await expect(page.getByTestId('trace-counts')).toHaveText('3 steps: 1 completed · 1 not completed · 1 skipped')
  const first = page.getByTestId('trace-step-0')
  await expect(first).toContainText('Follow the redirect chain'); await expect(first).toContainText('redirect_chain')
  await expect(first).toContainText('Reason not completed: Timed out.'); await expect(first).toContainText('10,000 ms')
  await expect(page.getByTestId('trace-step-1')).toContainText('Reason skipped: No API key is configured')
  await expect(page.getByTestId('trace-step-2').getByRole('heading')).toHaveText('a_future_tool')
  await expect(page.locator('.trace-step')).toHaveCount(3)
})

function extracted(urls: string[], brands: string[]) {
  const value = agent('live')
  value.evidence = [{ id: 'ev0', kind: 'sms_extraction', source: 'llm', status: 'available', summary: 'TEST ONLY', fed_to_model: true, data: { urls, brands } }]
  value.prediction!.urls = urls
  value.execution_trace = ['extract_urls_brands', 'final_decision', 'user_explanation', 'a_future_tool'].map((name, index) => ({ id: `step-${index + 1}`, name, source: 'llm', status: index === 2 ? 'failed' : 'completed', summary: 'TEST ONLY', latency_ms: 1064, evidence_ids: [] }))
  return value
}
for (const [title, urls, links] of [
  ['without links', [], 'Links: none found in this message'],
  ['with links', ['https://example.test/a'], 'https://example.test/a'],
] as const) test(`TEST ONLY plain "What we found" ${title}`, async ({ page }) => {
  await mock(page, 'live')
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: extracted([...urls], ['Zalo']) }))
  await openDeep(page)
  await field(page).fill(sms); await submit(page).click()
  const more = page.getByTestId('more-details')
  const found = page.getByTestId('plain-found')
  await expect(more).not.toHaveAttribute('open', '')
  await expect(found).toBeHidden()
  await more.locator('> summary').focus(); await page.keyboard.press('Enter')
  await expect(found).toBeVisible()
  await expect(found).toContainText(links)
  await expect(found).toContainText('Companies or brands mentioned: Zalo')
  await expect(found.locator('a')).toHaveCount(0)
  await expect(page.getByTestId('decision-urls')).toHaveCount(urls.length ? 1 : 0)  // no empty section
})

test('TEST ONLY plain numbered steps; technical details stay in the DOM inside a collapsed section', async ({ page }) => {
  await mock(page, 'live')
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: extracted([], []) }))
  await openDeep(page)
  await field(page).fill(sms); await submit(page).click()
  const technical = page.getByTestId('technical-details')
  await expect(technical).not.toHaveAttribute('open', '')
  for (const id of ['engine-notes', 'evidence-list', 'trace-list']) await expect(technical.getByTestId(id)).toHaveCount(1)
  await page.getByTestId('more-details').locator('> summary').click()
  const steps = page.getByTestId('plain-steps').locator('ol > li')
  await expect(steps).toHaveText([
    /^Looked for links and company names in the message\s*Completed$/, /^Decided whether it looks like a scam\s*Completed$/,
    /^Wrote the explanation\s*Failed$/, /^a_future_tool\s*Completed$/,
  ])
  await expect(steps.first().locator('svg')).toHaveCount(1)
  await expect(page.getByTestId('plain-steps')).not.toContainText('ms')
  await expect(page.getByTestId('engine-notes')).toBeHidden()
  await technical.locator('> summary').click()
  await expect(page.getByTestId('engine-notes')).toBeVisible()
})
