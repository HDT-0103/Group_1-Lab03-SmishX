// SMISHX_BACKEND_TEST_ONLY — the /check page against the fake backend. Nothing here is a real model result.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1366, height: 768 } })
const MOCK = 'http://127.0.0.1:8765'
const shots = '../tmp/check-screens'
const root = (page: Page) => page.getByTestId('check-page')
const verdict = (page: Page) => page.getByTestId('check-verdict')
const advice = (page: Page) => page.getByTestId('check-advice').locator('li')
const field = (page: Page) => page.getByRole('textbox', { name: 'Your message' })
const check = (page: Page) => page.getByRole('button', { name: 'Check this message', exact: true })
const jargon = /\b(llm|quota|evidence|trace|json|id|token|model|engine|smishx|whois)\b/i

async function open(page: Page) {
  await expect.poll(async () => {
    const body = await (await page.request.get('http://127.0.0.1:8001/api/v1/engines')).json()
    return body.engines.find((engine: { engine_id: string }) => engine.engine_id === 'smishx-agent')?.ready
  }).toBe(true)
  await page.goto('/check')
  await expect(check(page)).toHaveAttribute('aria-disabled', 'false')
}
async function run(page: Page, scenario: string) {
  await field(page).fill(`TEST ONLY [scenario:${scenario}] Your parcel is held, visit https://dik.si/postal`)
  await check(page).click()
}
type Job = { status: string; prediction: { label: string } | null; explanation: { advice: string[] } | null; provenance: { source: string } | null }
async function reshape(page: Page, change: (job: Job) => void) {
  await page.route('**/api/v1/analyses/*', async route => {
    if (route.request().method() !== 'GET') { await route.continue(); return }
    const response = await route.fetch()
    const body: Job = await response.json()
    if (body.status === 'completed' || body.status === 'partial') change(body)
    await route.fulfill({ response, json: body })
  })
}
test.afterEach(async ({ request }) => { await request.post(`${MOCK}/__admin/mode/online`) })

test('Home has a large button that leads to /check, and keeps the scanner link', async ({ page }) => {
  await page.goto('/')
  const button = page.getByRole('link', { name: 'Check a suspicious message' })
  await expect(button).toBeInViewport()
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(56)
  await expect(page.getByRole('link', { name: 'Open the full scanner' })).toHaveAttribute('href', '/scanner')
  await button.click()
  await expect(page).toHaveURL(/\/check$/)
})

test('one box, one button above the fold, no picker and no jargon', async ({ page }) => {
  await open(page)
  await expect(root(page)).toContainText('Paste the message you received into the box below.')
  await expect(page.getByTestId('model-picker')).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(check(page)).toBeInViewport({ ratio: 1 })
  expect((await check(page).boundingBox())!.height).toBeGreaterThanOrEqual(56)
  for (const target of [field(page), check(page)]) expect(await target.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(20)
  await expect(page.getByTestId('check-data-notice')).toContainText('Google')
  expect(await root(page).innerText()).not.toMatch(jargon)
  await field(page).focus()
  await page.keyboard.press('Tab')
  await expect(check(page)).toBeFocused()
  await page.screenshot({ path: `${shots}/1-input.png` })
})

test('running shows only the steps the job reports', async ({ page }) => {
  await open(page)
  await run(page, 'hold_running')
  const progress = page.getByTestId('check-progress')
  await expect(progress.locator('li')).toHaveText([/Reading your message\s*Done/, /Checking the link\s*Done/, /website can be trusted\s*Checking now/, /Deciding the result\s*Waiting/])
  await expect(progress).toContainText('This can take a few minutes.')
  expect(await root(page).innerText()).not.toMatch(jargon)
  await page.screenshot({ path: `${shots}/2-running.png`, fullPage: true })
  await page.getByRole('button', { name: 'Stop checking' }).click()
  await expect(page.getByTestId('check-failed')).toContainText('You stopped the check')
  await expect(verdict(page)).toHaveCount(0)
})

test('verdict matches the backend label; the model text stays in technical details', async ({ page }) => {
  const labels: string[] = []
  page.on('response', async response => {
    if (!/\/api\/v1\/analyses\/an_/.test(response.url()) || response.request().method() !== 'GET') return
    const body: Job = await response.json()
    if (body.prediction) labels.push(body.prediction.label)
  })
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'danger')
  await expect(verdict(page).getByRole('heading')).toHaveText('This message looks like a scam')
  expect(labels).toContain('phishing_or_spam')
  await expect(page.getByTestId('check-advice-source')).toHaveText('General advice from this site')
  await expect(advice(page)).toHaveText([/^Do not tap/, /^Do not give/, /^Call /])
  expect(await root(page).innerText()).not.toContain('Do not respond to this message')
  expect(await root(page).innerText()).not.toMatch(jargon)
  expect(await root(page).innerText()).not.toContain('Live agent')
  await page.screenshot({ path: `${shots}/3-result.png`, fullPage: true })

  const technical = page.getByTestId('check-technical')
  await technical.getByText('Technical details', { exact: true }).click()
  await expect(technical.getByTestId('check-by-model')).toBeVisible()
  await expect(technical).toContainText('Do not respond to this message or access the link.')
  await expect(technical.getByTestId('provenance')).toContainText('gemini-3.5-flash')
  await expect(technical.getByTestId('provenance')).toContainText('Live agent')
  await technical.getByText('More details', { exact: true }).click()
  await technical.getByText('Technical details (for researchers)', { exact: true }).click()
  await expect(technical.getByText(/^Show evidence \(/)).toBeVisible()
  await expect(technical.getByText(/^Execution trace \(/)).toBeVisible()
  await technical.getByText('Full response (JSON)').click()
  await expect(technical.getByTestId('check-raw')).toContainText('"analysis_id": "an_')
  await page.screenshot({ path: `${shots}/4-technical.png`, fullPage: true })

  await page.getByRole('button', { name: 'Check another message' }).click()
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).toBeFocused()
})

test('green only when every check ran; recorded results say so; advice follows the verdict', async ({ page }) => {
  await reshape(page, job => { job.prediction!.label = 'legitimate'; job.provenance!.source = 'recorded' })
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'safe')
  await expect(verdict(page)).toContainText('We found no signs of a scam')
  await expect(page.getByTestId('check-recorded')).toBeVisible()
  await expect(advice(page)).toHaveText([/^Check who/, /^Do not give/, /^Call /])
  await run(page, 'partial')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'unsure')
  await expect(verdict(page)).toContainText('We are not sure. Be careful')
  await expect(advice(page)).toHaveText([/^Wait /, /^Do not give/, /^Ask /])
})

test('a failed check gives a plain message, no verdict, and can be retried', async ({ page }) => {
  await open(page)
  await run(page, 'error_quota')
  const failed = page.getByTestId('check-failed')
  await expect(failed).toContainText('We could not check this message')
  await expect(failed).toContainText('reached its limit')
  await expect(verdict(page)).toHaveCount(0)
  await expect(page.getByTestId('check-advice')).toHaveCount(0)
  expect(await failed.innerText()).not.toContain('LLM_')
  await page.screenshot({ path: `${shots}/5-error.png`, fullPage: true })
  const again = page.waitForRequest(request => request.method() === 'POST' && /\/api\/v1\/analyses$/.test(request.url()))
  await failed.getByRole('button', { name: 'Try again' }).click()
  await again
})

test('offline is said in plain words with a way to retry', async ({ page }) => {
  await page.route('**/api/v1/health', route => route.abort())
  await page.goto('/check')
  await expect(page.getByTestId('check-service')).toContainText('We cannot reach the checking service.')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(check(page)).toHaveAttribute('aria-disabled', 'true')
})

test('7:1 contrast on the plain layer and no sideways scrolling at 200% zoom', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toBeVisible()
  const lowest = await root(page).evaluate(node => {
    const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number)
    const background = (element: Element | null): number[] => {
      if (!element) return [255, 255, 255]
      const [r, g, b, a = 1] = rgb(getComputedStyle(element).backgroundColor)
      return a > 0 ? [r, g, b] : background(element.parentElement)
    }
    const luminance = (c: number[]) => c.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
    return Math.min(...Array.from(node.querySelectorAll<HTMLElement>('*'))
      .filter(element => element.checkVisibility() && !element.closest('.check-announcer') && Array.from(element.childNodes).some(child => child.nodeType === 3 && child.textContent!.trim()))
      .map(element => { const [hi, lo] = [luminance(rgb(getComputedStyle(element).color)), luminance(background(element))].sort((x, y) => y - x); return (hi + .05) / (lo + .05) }))
  })
  expect(lowest).toBeGreaterThanOrEqual(7)
  // 200% browser zoom of a 1366px window is a 683 CSS px viewport.
  for (const width of [683, 390]) {
    await page.setViewportSize({ width, height: 768 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true)
  }
})

test('Home says the server is off only when the checker cannot run', async ({ page, browser }) => {
  const line = page.getByText('The analysis server is off. Please try again later.')
  // The default test backend has no engine at all.
  await page.goto('http://127.0.0.1:5173/')
  await expect(line).toBeVisible()
  const ready = await browser.newPage({ baseURL: 'http://127.0.0.1:5174' })
  const engines = ready.waitForResponse('**/api/v1/engines')
  await ready.goto('/')
  await engines
  await expect(ready.getByRole('link', { name: 'Check a suspicious message' })).toBeVisible()
  await expect(ready.getByText('The analysis server is off.')).toHaveCount(0)
  await ready.close()
})
