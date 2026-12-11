// SMISHX_BACKEND_TEST_ONLY — simple /check page, run against the fake backend. Nothing here is a real model result.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:5174', viewport: { width: 1280, height: 900 } })
const MOCK = 'http://127.0.0.1:8765'
const shots = '../tmp/check-screens'
const simple = (page: Page) => page.getByTestId('check-page')
const verdict = (page: Page) => page.getByTestId('simple-verdict')
const field = (page: Page) => page.getByRole('textbox', { name: 'Your message' })
const check = (page: Page) => page.getByRole('button', { name: 'Check this message', exact: true })
const jargon = /verdict|phishing_or_spam|engine|provenance|partial result|trace|whois|json|token|model|quota|smishx|compare/i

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
type Job = { status: string; prediction: { label: string } | null; provenance: { source: string } | null }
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

test('one box, one button, no picker; the link leads to the technical page', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Is this message a scam?')
  await expect(page.getByTestId('model-picker')).toHaveCount(0)
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(simple(page)).toContainText('Do not include passwords or codes.')
  await page.getByRole('link', { name: 'Technical details (for researchers)' }).click()
  await expect(page).toHaveURL(/\/scanner$/)
})

test('the free-tier line follows the default model data notice', async ({ page }) => {
  await open(page)
  const line = page.getByTestId('check-data-notice')
  await expect(line).toHaveText('This service uses a free Google AI tier. Google may use what you send to improve its products.')
  expect(await line.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(18)
  await page.route('**/api/v1/engines', async route => {
    const response = await route.fetch()
    const body: { engines: { models?: { data_notice: string | null }[] | null }[] } = await response.json()
    for (const engine of body.engines) for (const model of engine.models ?? []) model.data_notice = null
    await route.fulfill({ response, json: body })
  })
  await page.reload()
  await expect(check(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(line).toHaveCount(0)
})

test('offline is said in plain words with a way to retry', async ({ page }) => {
  await page.route('**/api/v1/health', route => route.abort())
  await page.goto('/check')
  await expect(page.getByTestId('simple-service')).toContainText('We cannot reach the checking service.')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(check(page)).toHaveAttribute('aria-disabled', 'true')
  await page.screenshot({ path: `${shots}/offline-1280.png`, fullPage: true })
})

test('loading steps are plain words, ticked only when reported, with no timings', async ({ page }) => {
  await open(page)
  await run(page, 'hold_running')
  const steps = page.getByTestId('simple-progress').locator('li')
  await expect(steps).toHaveText([/Reading your message\s*Done/, /Checking the link\s*Done/, /website can be trusted\s*Checking now/, /Writing the explanation\s*Waiting/])
  await expect(page.getByTestId('simple-progress')).toContainText('Please keep this page open.')
  expect(await simple(page).innerText()).not.toMatch(/\d+\s*(ms|s)\b|Elapsed/)
  expect(await simple(page).innerText()).not.toMatch(jargon)
  await page.screenshot({ path: `${shots}/running-1280.png`, fullPage: true })
  await page.getByRole('button', { name: 'Stop checking' }).click()
  await expect(verdict(page)).toContainText('You stopped the check')
})

test('danger result: short reason, three verb-first tips, plain source label, no jargon', async ({ page }) => {
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'danger')
  await expect(verdict(page).getByRole('heading')).toHaveText('This may be a scam message')
  await expect(page.getByTestId('simple-reason')).toContainText('3-day-old domain')
  await expect(page.getByTestId('simple-advice').locator('li')).toHaveText([/^Do not click/, /^Do not tell/, /^Call /])
  await expect(page.getByTestId('simple-source')).toHaveText('Result from the analysis service')
  const label = page.getByTestId('simple-source-label')
  await expect(label).toHaveText('Live agent')
  await expect(label.locator('svg')).toHaveCount(1)
  expect(await label.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(18)
  expect(await simple(page).innerText()).not.toMatch(jargon)
  await expect(simple(page).locator('img, iframe')).toHaveCount(0)
  await expect(simple(page).locator('a')).toHaveCount(1)
})

test('legitimate is green only when every check ran; a recorded result says it is saved', async ({ page }) => {
  await reshape(page, job => { job.prediction!.label = 'legitimate'; job.provenance!.source = 'recorded' })
  await open(page)
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'safe')
  await expect(verdict(page)).toContainText('We found no clear signs of a scam')
  await expect(page.getByTestId('simple-source')).toHaveText('Saved example, not a new check')
  await expect(page.getByTestId('simple-source-label')).toHaveText('Recorded run')
  await run(page, 'partial')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'unsure')
  await expect(verdict(page)).toContainText('Some checks did not finish.')
})

test('a failed check gives no verdict and no code', async ({ page }) => {
  await open(page)
  await run(page, 'error_quota')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'failed')
  await expect(verdict(page)).toContainText('We could not check this message')
  expect(await simple(page).innerText()).not.toMatch(jargon)
  expect(await simple(page).innerText()).not.toContain('LLM_')
})

// Rendered sizes, button heights and text contrast of the plain layer.
function measure(page: Page) {
  return simple(page).evaluate(root => {
    const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number)
    const background = (element: Element | null): number[] => {
      if (!element) return [242, 246, 247]
      const [r, g, b, a = 1] = rgb(getComputedStyle(element).backgroundColor)
      return a > 0 ? [r, g, b] : background(element.parentElement)
    }
    const luminance = (c: number[]) => c.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
    const ratio = (a: number[], b: number[]) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return Math.round((hi + .05) / (lo + .05) * 100) / 100 }
    const colours: Record<string, number> = {}
    let smallest = 99
    for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      if (!element.checkVisibility() || element.closest('.simple-announcer') || !Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent!.trim())) continue
      const style = getComputedStyle(element)
      smallest = Math.min(smallest, parseFloat(style.fontSize))
      colours[`${style.color} on rgb(${background(element).join(', ')})`] = ratio(rgb(style.color), background(element))
    }
    const heights = Array.from(root.querySelectorAll<HTMLElement>('button, textarea, a')).map(element => element.getBoundingClientRect().height)
    const title = root.querySelector('.simple-verdict h2')
    return { smallest, lowestButton: Math.min(...heights), title: title ? parseFloat(getComputedStyle(title).fontSize) : null, colours }
  })
}

test('readable sizes and 7:1 contrast; no overflow at narrow width or 200% zoom', async ({ page }) => {
  await open(page)
  for (const [scenario, tone] of [['completed', 'danger'], ['partial', 'danger'], ['error_quota', 'failed']] as const) {
    await run(page, scenario)
    await expect(verdict(page)).toHaveAttribute('data-tone', tone)
    const measured = await measure(page)
    console.log(scenario, JSON.stringify(measured))
    expect(measured.smallest).toBeGreaterThanOrEqual(18)
    expect(measured.title).toBeGreaterThanOrEqual(32)
    expect(measured.lowestButton).toBeGreaterThanOrEqual(48)
    expect(Math.min(...Object.values(measured.colours))).toBeGreaterThanOrEqual(7)
  }
  await run(page, 'completed')
  await expect(verdict(page)).toHaveAttribute('data-tone', 'danger')
  for (const width of [1280, 640, 390]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await simple(page).evaluate(root => Array.from(root.querySelectorAll<HTMLElement>('*')).filter(element => element.getBoundingClientRect().right > root.getBoundingClientRect().right + 1).map(element => element.className))).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px`).toBe(true)
    await page.screenshot({ path: `${shots}/result-${width}.png`, fullPage: true })
  }
})

test('reduced motion stops the spinners', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await run(page, 'hold_running')
  await expect(page.locator('.simple-spinner')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: 'Stop checking' }).click()
})
