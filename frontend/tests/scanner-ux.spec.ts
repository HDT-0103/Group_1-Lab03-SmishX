// SMISHX_BACKEND_TEST_ONLY — P8 requirements checklist for the SmishX Deep result, run against the fake backend.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { openTechnical } from './fixtures/scanner'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1440, height: 900 } })
const MOCK = 'http://127.0.0.1:8765'
const results = (page: Page) => page.locator('.scanner-results')
const result = (page: Page) => page.getByTestId('result-smishx-agent')
const banner = (page: Page) => page.getByTestId('verdict-banner')
const sms = (scenario: string) => `TEST ONLY [scenario:${scenario}] Your parcel is held, visit https://dik.si/postal`

async function open(page: Page) {
  await expect.poll(async () => {
    const body = await (await page.request.get('http://127.0.0.1:8001/api/v1/engines')).json()
    return body.engines.find((engine: { engine_id: string }) => engine.engine_id === 'smishx-agent')?.ready
  }).toBe(true)
  await page.goto('/scanner')
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await expect(page.getByTestId('model-picker')).toBeVisible()
}
async function run(page: Page, scenario: string) {
  await page.getByRole('textbox', { name: 'SMS message' }).fill(sms(scenario))
  await page.getByRole('button', { name: 'Analyze SMS', exact: true }).click()
}
test.afterEach(async ({ request }) => { await request.post(`${MOCK}/__admin/mode/online`) })

// R7: backend text never becomes a link, an image or a frame.
async function expectInert(page: Page) {
  await expect(results(page).locator('a[href^="http"], a[href^="javascript"], img, iframe, script')).toHaveCount(0)
}

for (const [scenario, tone] of [['completed', 'danger'], ['partial', 'danger']] as const) {
  test(`${scenario}: verdict, reason, advice, provenance, evidence and trace (R1-R4, R7, U1, U2)`, async ({ page }) => {
    await open(page)
    await run(page, scenario)
    await expect(banner(page)).toHaveAttribute('data-tone', tone)
    await expect(banner(page).locator('.result-verdict')).toHaveText('Phishing or spam')
    await expect(banner(page).locator('.result-verdict svg')).toHaveCount(1)  // icon + text, not colour alone
    await expect(banner(page).locator('.result-verdict')).toHaveCSS('font-size', '32px')  // the verdict leads the hierarchy
    await expect(banner(page)).toContainText('Result of the check')
    await expect(page.getByTestId('technical-details')).toContainText('Original engine label: phishing_or_spam')
    await expect(page.getByTestId('technical-details').getByTestId('brand')).toContainText('USPS')
    await expect(banner(page).getByTestId('brief-reason')).toContainText('3-day-old domain')
    await expect(page.getByTestId('advice')).toContainText('Do not respond')
    await expect(page.getByTestId('decision-urls').locator('code')).toHaveText('https://dik.si/postal')
    await expect(page.getByTestId('explanation-message')).toContainText('likely a phishing attempt')
    if (scenario === 'partial') await expect(banner(page).locator('.result-partial')).toHaveText('Partial result')

    // U1: the answer fits in one screenful of the result, with nothing expanded.
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => scrollTo(0, 0))  // measure the unscrolled layout: the sticky result body follows the scroll
      const top = (await results(page).boundingBox())!.y
      const advice = (await page.getByTestId('advice').boundingBox())!
      expect(advice.y + advice.height - top).toBeLessThanOrEqual(height)
    }
    await page.setViewportSize({ width: 1440, height: 900 })

    const provenance = page.getByTestId('provenance')
    for (const text of ['Live agent', 'gemini-3.5-flash', 'google-ai-studio', 'Not comparable to the paper.']) await expect(provenance).toContainText(text)
    await provenance.getByText(/Deviations from the paper/).click()
    await expect(provenance).toContainText('not GPT-4o')
    await openTechnical(page)
    await page.getByRole('button', { name: 'Response details' }).click()
    for (const text of ['1.0.0+1261e6a0b2c3', 'Analysis ID', '18,432 ms']) await expect(result(page)).toContainText(text)

    const evidenceToggle = page.getByRole('button', { name: /Show evidence \(4\)/ })
    await expect(evidenceToggle).toHaveAttribute('aria-expanded', 'false')
    await evidenceToggle.click()
    const cards = page.getByTestId('evidence-list').locator('> li')
    await expect(cards).toHaveCount(4)
    await expect(cards.filter({ hasText: 'redirect_chain' })).toContainText('https://example-track.top/')
    await expect(cards.filter({ hasText: 'domain_info' }).locator('dl')).toContainText('Example Registrar')
    await expect(cards.filter({ hasText: 'domain_info' }).locator('dl')).toContainText('2026-12-06')
    if (scenario === 'completed') await expect(cards.filter({ hasText: 'brand_search' }).locator('dl')).toContainText('usps.com')
    else await expect(cards.filter({ hasText: 'brand_search' }).locator('dl')).toHaveCount(0)  // nothing invented
    for (const raw of await page.getByTestId('evidence-list').locator('details').all()) await expect(raw).not.toHaveAttribute('open', '')
    await page.getByRole('button', { name: /Execution trace/ }).click()
    const steps = page.getByTestId('trace-list').locator('li')
    await expect(steps).toHaveCount(6)
    for (const text of ['requests.head', '200 ms', 'Completed']) await expect(page.getByTestId('trace-list')).toContainText(text)
    await expectInert(page)
  })
}

const failures: [string, string, string, string][] = [
  ['http_429_daily', 'Daily analysis limit reached', 'DAILY_LIMIT_REACHED', 'caution'],
  ['http_429', 'Engine is busy', 'RATE_LIMITED', 'caution'],
  ['http_409', 'The selected model cannot be used', 'MODEL_UNAVAILABLE', 'caution'],
  ['http_503_engine', 'The SmishX backend is not ready', 'MODEL_NOT_READY', 'neutral'],
  ['get_expired', 'The result has expired or is gone', 'NOT_FOUND', 'neutral'],
]
for (const [scenario, title, code, tone] of failures) {
  test(`${scenario}: a distinct, actionable state without a verdict (R5, U3, U7)`, async ({ page }) => {
    await open(page)
    await run(page, scenario)
    const box = results(page).locator('.scanner-error')
    await expect(box.getByRole('heading', { name: title })).toBeVisible({ timeout: 15_000 })
    await expect(box).toHaveAttribute('data-tone', tone)
    await expect(box.locator('svg')).toHaveCount(1)
    await expect(box.getByTestId('error-code')).toContainText(code)
    await expect(banner(page)).toHaveCount(0)
    await expectInert(page)
  })
}

test('error job: coded caution state that keeps the collected evidence (R5)', async ({ page }) => {
  await open(page)
  await run(page, 'error_quota')
  await expect(results(page).locator('.scanner-error')).toHaveAttribute('data-tone', 'caution')
  await expect(page.getByText('LLM_QUOTA_EXCEEDED')).toBeVisible()
  await expect(page.getByRole('button', { name: /Show evidence collected \(3\)/ })).toBeVisible()
  await page.getByRole('button', { name: 'Response details' }).click()  // R4 also holds for a job that failed
  for (const text of ['1.0.0+1261e6a0b2c3', 'Analysis ID', '4,200 ms']) await expect(result(page)).toContainText(text)
  await expect(banner(page)).toHaveCount(0)
})

test('engine not ready: neutral state with text, never a verdict (R5)', async ({ page, request }) => {
  await request.post(`${MOCK}/__admin/mode/offline`)
  await page.waitForTimeout(1300)
  await page.goto('/scanner')
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  const state = page.getByTestId('availability-smishx-agent')
  await expect(state).toHaveAttribute('data-ready', 'false')
  await expect(state).toContainText('Not ready')
  await expect(state.locator('svg')).toHaveCount(1)
  await expect(banner(page)).toHaveCount(0)
})

test('running: finished steps are checked, elapsed time counts and is not announced (U6, U9, R5)', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await run(page, 'hold_running')
  const done = page.getByTestId('job-steps').locator('li[data-state="completed"]')
  await expect(done).toHaveCount(2)
  await expect(done.first().locator('svg')).toHaveCount(1)
  await expect(page.getByTestId('job-steps').locator('li[data-state="current"]')).toHaveAttribute('aria-current', 'step')
  const elapsed = page.getByTestId('job-elapsed')
  const seconds = async () => Number(/(\d+)/.exec(await elapsed.innerText())![1])
  const before = await seconds()
  await page.clock.fastForward('00:07')
  await expect.poll(seconds).toBeGreaterThanOrEqual(before + 7)
  await expect(page.locator('[aria-live="polite"]').filter({ has: page.getByTestId('job-phase') })).toHaveCount(1)
  await expect(page.locator('[aria-live] [data-testid="job-elapsed"]')).toHaveCount(0)
  await page.clock.fastForward('02:10')
  await expect(page.getByTestId('job-slow')).toContainText('Taking longer than expected')
  await expect(page.getByTestId('job-slow').locator('svg')).toHaveCount(1)  // its own state: icon + words
  await page.getByRole('button', { name: 'Cancel analysis' }).click()
})

test('sample messages are fictional English with reserved domains and fill with one click (R6, R8)', async ({ page }) => {
  await open(page)
  const field = page.getByRole('textbox', { name: 'SMS message' })
  const sent: string[] = []
  page.on('request', request => { if (request.method() === 'POST') sent.push(request.url()) })
  for (const name of ['Note', 'Offer', 'Verification request']) {
    await page.getByRole('button', { name, exact: true }).click()
    const text = await field.inputValue()
    expect(text).toMatch(/^Fictional example:/)
    expect(text).not.toMatch(/[À-ỹ]/)
    for (const host of text.match(/https?:\/\/[^\s/]+/g) ?? []) expect(host).toMatch(/\.(example|test)$/)
  }
  expect(sent).toEqual([])
})

test('model picker: one status chip per model with icon and text, details only where needed (U3, U11)', async ({ page }) => {
  await open(page)
  const picker = page.getByTestId('model-picker')
  for (const [id, label, tone] of [['gemini-3.5-flash', 'Available', 'safe'], ['groq-gpt-oss-20b', 'Rate limited', 'caution'], ['cf-llama-3.2-11b-vision', 'Unavailable', 'neutral']]) {
    const chip = page.getByTestId(`model-status-${id}`)
    await expect(chip).toHaveText(label)
    await expect(chip).toHaveAttribute('data-tone', tone)
    await expect(chip.locator('svg')).toHaveCount(1)
  }
  await expect(picker.getByTestId('model-details-qwen3-vl-8b')).toBeHidden()
  await expect(picker.getByTestId('model-details-groq-gpt-oss-20b').locator('meter')).toHaveAttribute('max', '1000')
})

test('responsive: no horizontal scroll, 44px touch targets on mobile (U8)', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  await expect(banner(page)).toBeVisible()
  await openTechnical(page)
  await page.getByRole('button', { name: /Show evidence/ }).click()
  await page.getByRole('button', { name: /Execution trace/ }).click()
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  const small = await page.locator('.scanner-workspace').evaluate(root => Array.from(root.querySelectorAll<HTMLElement>('button, summary, .model-option'))
    .filter(element => element.checkVisibility() && !element.closest('[inert]'))
    .map(element => ({ text: element.textContent?.trim().slice(0, 40), height: Math.round(element.getBoundingClientRect().height) }))
    .filter(item => item.height < 44))
  expect(small).toEqual([])
})

// U4 and U5, measured on the rendered page.
async function measure(page: Page) {
  return results(page).evaluate(root => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (color: string) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const background = (element: Element | null): number[] => {
      if (!element) return [255, 255, 255, 1]
      const [r, g, b, a] = rgba(getComputedStyle(element).backgroundColor)
      if (a >= .999) return [r, g, b, 1]
      const under = background(element.parentElement)
      return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1]
    }
    const luminance = ([r, g, b]: number[]) => [r, g, b].map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
    const ratio = (a: number[], b: number[]) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05) }
    const sizes = new Set<number>(); let lowest = 99
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      if (!element.checkVisibility() || element.closest('[inert]') || !Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent!.trim())) continue
      const style = getComputedStyle(element)
      sizes.add(Math.round(parseFloat(style.fontSize) * 10) / 10)
      lowest = Math.min(lowest, ratio(rgba(style.color), background(element)))
    }
    const borders = Array.from(root.querySelectorAll<HTMLElement>('.verdict-banner, .scanner-error')).map(element => ratio(rgba(getComputedStyle(element).borderTopColor), background(element.parentElement)))
    return { sizes: [...sizes].sort((a, b) => a - b), text: Math.round(lowest * 100) / 100, border: borders.length ? Math.round(Math.min(...borders) * 100) / 100 : null }
  })
}

test('contrast of text and state borders, and at most four type sizes (U4, U5)', async ({ page }, info) => {
  await open(page)
  const report: Record<string, Awaited<ReturnType<typeof measure>>> = {}
  for (const scenario of ['completed', 'partial', 'error_quota', 'http_429_daily']) {
    await run(page, scenario)
    await expect(scenario === 'completed' || scenario === 'partial' ? banner(page) : results(page).locator('.scanner-error')).toBeVisible()
    await page.waitForTimeout(500)
    report[scenario] = await measure(page)
  }
  console.log('measured', JSON.stringify(report))
  await info.attach('measured', { body: JSON.stringify(report), contentType: 'application/json' })
  for (const item of Object.values(report)) {
    expect(item.text).toBeGreaterThanOrEqual(4.5)
    if (item.border !== null) expect(item.border).toBeGreaterThanOrEqual(3)
    expect(item.sizes.length).toBeLessThanOrEqual(4)
  }
})

// The mock has no scenario for these three, so the finished job is reshaped on its way to the browser.
type Job = { status: string; prediction: { label: string } | null; provenance: { source: string } | null; execution_trace: { status: string }[] }
async function reshape(page: Page, change: (job: Job) => void) {
  await page.route('**/api/v1/analyses/*', async route => {
    if (route.request().method() !== 'GET') { await route.continue(); return }
    const response = await route.fetch()
    const body: Job = await response.json()
    if (body.status === 'completed' || body.status === 'partial') change(body)
    await route.fulfill({ response, json: body })
  })
}

test('a partial "legitimate" result is caution, not a green all-clear (U3)', async ({ page }) => {
  await reshape(page, job => { job.prediction!.label = 'legitimate' })
  await open(page)
  await run(page, 'partial')
  await expect(banner(page).locator('.result-verdict')).toHaveText('Legitimate')
  await expect(banner(page)).toHaveAttribute('data-tone', 'caution')
  await page.unroute('**/api/v1/analyses/*')
  await reshape(page, job => { job.prediction!.label = 'legitimate' })
  await run(page, 'completed')
  await expect(banner(page)).toHaveAttribute('data-tone', 'safe')
})

test('a replayed result says so inside the verdict banner (R4)', async ({ page }) => {
  await reshape(page, job => { job.provenance!.source = 'recorded' })
  await open(page)
  await run(page, 'completed')
  await expect(banner(page).getByTestId('verdict-source')).toHaveText('Recorded run')
})

test('a failed step is caution; red stays reserved for the verdict (U3)', async ({ page }) => {
  await reshape(page, job => { job.execution_trace[0].status = 'failed' })
  await open(page)
  await run(page, 'completed')
  await expect(banner(page).getByTestId('verdict-source')).toHaveCount(0)
  await openTechnical(page)
  await page.getByRole('button', { name: /Execution trace/ }).click()
  await expect(page.getByTestId('trace-list').locator('.trace-status.failed')).toHaveCSS('color', 'rgb(133, 80, 12)')
})

test('the result panel is light in both Deep and Quick; the site header stays navy', async ({ page }) => {
  await open(page)
  for (const tab of ['Deep', 'Quick']) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await expect(results(page)).toHaveCSS('background-color', 'rgb(246, 249, 250)')
    await expect(results(page)).toHaveCSS('color', 'rgb(24, 47, 57)')
  }
  await expect(page.locator('.site-header')).toHaveCSS('background-color', 'rgb(11, 29, 38)')
})
