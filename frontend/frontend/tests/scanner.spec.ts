/// <reference lib="es2024.promise" />
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { fictionalSms, labelFixture, ready, result, openTechnical } from './fixtures/scanner'

const field = (page: Page) => page.getByRole('textbox', { name: 'Tin nhắn SMS' })
const submit = (page: Page) => page.getByRole('button', { name: 'Phân tích SMS', exact: true })
const deepField = (page: Page) => page.getByRole('textbox', { name: 'SMS message' })
const deepSubmit = (page: Page) => page.getByRole('button', { name: 'Analyze SMS', exact: true })
const connected = (page: Page) => expect(page.getByText('Đã kết nối API v1')).toBeVisible()
test.use({ viewport: { width: 1440, height: 1000 } })
const capture = async (page: Page, name: string) => {
  // Full-page Chromium capture can include an offscreen fixed skip link after autoscroll.
  await page.evaluate(() => { scrollTo(0, 0) })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(async () => {
    let previous = 0, stable = 0
    for (let frame = 0; frame < 90 && stable < 8; frame++) {
      await new Promise(requestAnimationFrame)
      const height = document.documentElement.scrollHeight
      stable = height === previous ? stable + 1 : 0
      previous = height
    }
  })
  return page.screenshot({ path: `test-results/scanner-review/${name}.png`, fullPage: true, animations: 'disabled' })
}

test('live backend: Quick/Deep/Compare show real not-ready and never send gated SMS', async ({ page }) => {
  const errors: string[] = []; let analyses = 0
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('request', request => { if (/\/api\/v1\/(analyze|compare)$/.test(request.url())) analyses++ })
  await page.goto('/scanner'); await connected(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const mode of ['Quick', 'Deep', 'Compare']) {
    await page.getByRole('tab', { name: mode, exact: true }).click()
    const button = mode === 'Deep' ? deepSubmit(page) : submit(page)
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    await page.getByRole('button', { name: mode === 'Deep' ? 'Note' : 'Lời nhắn', exact: true }).click()
    await button.click({ force: true })
    await expect(page.locator('.scanner-readiness .scanner-availability')).toHaveCount(mode === 'Compare' ? 2 : 1)
    await expect(page.getByText(mode === 'Deep' ? 'The engine is not ready to analyze' : 'Engine chưa sẵn sàng để phân tích')).toBeVisible()
    await capture(page, `${mode.toLowerCase()}-not-ready-desktop`)
  }
  expect(analyses).toBe(0); expect(errors).toEqual([])
})

test('Unicode codepoints, exact contract limits and contextual validation', async ({ page }) => {
  await ready(page); await page.goto('/scanner'); await connected(page)
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false')
  await submit(page).click()
  await expect(field(page)).toBeFocused()
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true')
  await field(page).fill('e\u0301👨‍👩‍👧‍👦😀')
  await expect(page.getByTestId('character-count')).toHaveText('10 / 5.000 ký tự Unicode')
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false')
  await field(page).fill('😀'.repeat(5000)); await expect(field(page)).toHaveAttribute('aria-invalid', 'false')
  await field(page).fill('😀'.repeat(5001)); await expect(field(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(/Tin nhắn vượt giới hạn/)).toBeVisible()
  const check = await page.evaluate(async () => {
    const path = '/src/features/scanner/model.ts'
    const { validateMessage, messageLimits } = await import(path)
    return { bom: validateMessage('\uFEFF', 5000), pythonSpace: validateMessage('\u0085\u001c', 5000), surrogate: validateMessage('\ud800', 5000), limits: messageLimits }
  })
  expect(check.bom).toBeNull(); expect(check.pythonSpace).toBeTruthy(); expect(check.surrogate).toBeTruthy()
  const contract = JSON.parse(await readFile('../backend/openapi.json', 'utf8'))
  expect(check.limits).toEqual({ min: contract.components.schemas.MessageRequest.properties.text.minLength, max: contract.components.schemas.MessageRequest.properties.text.maxLength })
})

test('sample selection, clear, keyboard modes and shared indicator preserve one textarea', async ({ page }) => {
  await page.goto('/scanner'); await connected(page)
  await page.getByRole('button', { name: 'Yêu cầu xác minh', exact: true }).click()
  await expect(field(page)).toHaveValue(/Ví dụ hư cấu:/)
  const text = await field(page).inputValue()
  await page.evaluate(() => { Object.assign(window, { scannerInputNode: document.querySelector('textarea') }) })
  await page.getByRole('tab', { name: 'Quick', exact: true }).focus()
  for (const key of ['ArrowRight', 'End', 'Home', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key)
    const deep = await page.getByRole('tab', { name: 'Deep', exact: true }).getAttribute('aria-selected') === 'true'
    await expect((deep ? deepField : field)(page)).toHaveValue(text)
  }
  expect(await page.evaluate(() => (window as unknown as { scannerInputNode: Element }).scannerInputNode === document.querySelector('textarea'))).toBe(true)
  await expect(page.locator('textarea')).toHaveCount(1)
  await expect(page.locator('.tab-indicator')).toHaveCount(1)
  const selected = page.getByRole('tab', { selected: true }); await expect(selected).toBeFocused()
  await expect.poll(async () => {
    const marker = await page.locator('.tab-indicator').boundingBox(); const tab = await selected.boundingBox()
    return Math.abs(marker!.x - tab!.x)
  }).toBeLessThan(1)
  await page.getByRole('button', { name: 'Xóa nội dung' }).click()
  await expect(field(page)).toHaveValue(''); await expect(field(page)).toBeFocused()
  expect(await page.locator('.scanner a[href*="example"]').count()).toBe(0)
})

for (const label of ['Safe', 'Advertisement', 'Scam']) test(`TEST ONLY Quick renders native ${label}, with no invented scores`, async ({ page }) => {
  await ready(page)
  let received: unknown
  await page.route('**/api/v1/analyze', route => { received = route.request().postDataJSON(); return route.fulfill({ json: result('viguard-ml', label) }) })
  await page.goto('/scanner'); await connected(page)
  await field(page).fill(fictionalSms); await submit(page).click()
  await expect(page.locator('.result-verdict')).toHaveText(label)
  await expect(page.getByText('Engine không cung cấp giải thích')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Điểm số từ model' })).toHaveCount(0)
  expect(received).toEqual({ text: fictionalSms, engine_id: 'viguard-ml' })
  if (label === 'Scam') { await labelFixture(page); await capture(page, 'quick-success-TEST-ONLY') }
})

test('TEST ONLY Deep retains native verdict, inert evidence, explanation and raw model scores', async ({ page }) => {
  await ready(page)
  const agent = result('smishx-agent', 'Phishing verdict (test)')
  agent.explanation = { summary: 'TEST ONLY: <img src=x onerror=alert(1)> không được thực thi.', advice: ['TEST ONLY: xác minh qua kênh chính thức.'], method: 'test-only-explanation' }
  agent.evidence = [{ id: 'test-ev', kind: 'Tên miền kiểm thử', source: 'https://untrusted.example/path', status: 'available', summary: 'TEST ONLY: bằng chứng minh họa, không có URL nào được truy cập.' }]
  agent.prediction!.scores = { 'native-score': 0.314159 }
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: agent }))
  await page.goto('/scanner'); await connected(page)
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await deepField(page).fill(fictionalSms); await deepSubmit(page).click()
  await expect(page.locator('.result-verdict')).toHaveText('Phishing verdict (test)')
  await expect(page.locator('.result-verdict')).toHaveClass(/neutral/)
  await openTechnical(page)
  await page.getByRole('button', { name: 'Evidence (1)' }).click()
  await expect(page.getByText('https://untrusted.example/path', { exact: true })).toBeVisible()
  expect(await page.locator('.engine-result a,.engine-result img').count()).toBe(0)
  await page.getByRole('button', { name: 'Model scores' }).click()
  await expect(page.getByText('0.314159', { exact: true })).toBeVisible()
  await expect(page.getByText(/not assumed to be probabilities/)).toBeVisible()
  await labelFixture(page); await capture(page, 'deep-success-evidence-TEST-ONLY')
  await page.setViewportSize({ width: 390, height: 1000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await capture(page, 'deep-success-mobile-TEST-ONLY')
  expect(await page.evaluate(sms => [...Object.values(localStorage), ...Object.values(sessionStorage)].some(value => value.includes(sms)), fictionalSms)).toBe(false)
})

test('TEST ONLY Compare keeps successful partial results with one ready engine', async ({ page }) => {
  await ready(page, true, false)
  await page.route('**/api/v1/compare', route => route.fulfill({ json: {
    status: 'partial', engines: [
      { engine_id: 'viguard-ml', status: 'completed', result: result('viguard-ml', 'Advertisement') },
      { engine_id: 'smishx-agent', status: 'error', error: { code: 'MODEL_NOT_READY', message: 'TEST ONLY' } },
    ],
  } }))
  await page.goto('/scanner'); await connected(page)
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await field(page).fill(fictionalSms); await expect(submit(page)).toHaveAttribute('aria-disabled', 'false')
  await submit(page).click(); await expect(page.getByText('Đã nhận kết quả một phần', { exact: true })).toBeVisible()
  await expect(page.getByTestId('result-viguard-ml')).toContainText('Advertisement')
  await expect(page.getByTestId('result-smishx-agent')).toContainText('Engine not ready')
  await page.getByRole('button', { name: 'Chi tiết phản hồi' }).click()
  await expect(page.locator('.result-verdict')).toHaveText('Advertisement')
  await labelFixture(page); await capture(page, 'compare-partial-TEST-ONLY')
  await page.setViewportSize({ width: 390, height: 1000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await capture(page, 'compare-partial-mobile-TEST-ONLY')
})

test('TEST ONLY Compare shows different native verdicts and total failure independently', async ({ page }) => {
  await ready(page); let failed = false
  await page.route('**/api/v1/compare', route => route.fulfill({ status: failed ? 503 : 200, json: {
    status: failed ? 'error' : 'completed', engines: ['viguard-ml', 'smishx-agent'].map(id => failed
      ? { engine_id: id, status: 'error', error: { code: id === 'viguard-ml' ? 'MODEL_NOT_READY' : 'UPSTREAM_TIMEOUT', message: 'TEST ONLY' } }
      : { engine_id: id, status: 'completed', result: result(id, id === 'viguard-ml' ? 'Safe' : 'Phishing verdict (test)') }),
  } }))
  await page.goto('/scanner'); await connected(page)
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await field(page).fill(fictionalSms); await submit(page).click()
  await expect(page.locator('.result-verdict')).toHaveText(['Safe', 'Phishing verdict (test)'])
  await labelFixture(page); await capture(page, 'compare-success-TEST-ONLY')
  failed = true; await submit(page).click()
  await expect(page.getByTestId('result-viguard-ml')).toContainText('Engine chưa sẵn sàng')
  await expect(page.getByTestId('result-smishx-agent')).toContainText('The engine took too long')
})

test('TEST ONLY duplicate submit is gated, pending can cancel and explicit retry completes', async ({ page }) => {
  await ready(page); const gate = Promise.withResolvers<void>(); let calls = 0
  await page.route('**/api/v1/analyze', async route => {
    calls++; if (calls === 1) await gate.promise
    await route.fulfill({ json: result() }).catch(() => {})
  })
  await page.goto('/scanner'); await connected(page)
  await field(page).fill(fictionalSms); await submit(page).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.locator('form').dispatchEvent('submit'); await page.locator('form').dispatchEvent('submit')
  expect(calls).toBe(1)
  await page.getByRole('button', { name: 'Ngừng chờ' }).click()
  await expect(page.getByRole('heading', { name: 'Đã ngừng chờ phản hồi' })).toBeVisible()
  gate.resolve(); await expect(page.locator('.result-verdict')).toHaveCount(0)
  await submit(page).click(); await expect(page.locator('.result-verdict')).toHaveText('Scam')
  expect(calls).toBe(2)
})

test('TEST ONLY stale responses cannot replace edited SMS or a new mode response', async ({ page }) => {
  await ready(page)
  await page.addInitScript(() => {
    const original = window.fetch
    window.fetch = (input, init) => original(input, String(input).includes('/analyze') ? { ...init, signal: undefined } : init)
  })
  const old = Promise.withResolvers<void>(); let started = false
  await page.route('**/api/v1/analyze', async route => {
    const request = route.request().postDataJSON()
    if (request.engine_id === 'viguard-ml') { started = true; await old.promise }
    await route.fulfill({ json: result(request.engine_id, request.engine_id === 'viguard-ml' ? 'Scam' : 'Latest agent verdict (test)') }).catch(() => {})
  })
  await page.goto('/scanner'); await connected(page)
  await field(page).fill('Old TEST ONLY'); await submit(page).click(); await expect.poll(() => started).toBe(true)
  await field(page).fill('New TEST ONLY'); await expect(page.getByRole('progressbar')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Deep', exact: true }).click(); await deepSubmit(page).click()
  await expect(page.locator('.result-verdict')).toHaveText('Latest agent verdict (test)')
  old.resolve(); await page.waitForLoadState('networkidle')
  await expect(page.locator('.result-verdict')).toHaveText('Latest agent verdict (test)')
  await deepField(page).fill('Edited again'); await expect(page.locator('.result-verdict')).toHaveCount(0)
  for (const name of ['Quick', 'Compare', 'Deep', 'Compare', 'Quick']) await page.getByRole('tab', { name, exact: true }).click()
  await expect(field(page)).toHaveValue('Edited again')
})

test('TEST ONLY browser deadline returns timeout without claiming server cancellation', async ({ page }) => {
  await ready(page); await page.goto('/scanner'); await connected(page)
  await page.evaluate(() => { const original = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = ms => original(Math.min(ms, 100)) })
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/v1/analyze', async route => { await gate.promise; await route.fulfill({ json: result() }).catch(() => {}) })
  await field(page).fill(fictionalSms); await submit(page).click()
  await expect(page.getByRole('heading', { name: 'Yêu cầu đã quá thời gian chờ' })).toBeVisible()
  await expect(page.getByText(/yêu cầu trước có thể vẫn đang chạy/)).toBeVisible()
  await labelFixture(page); await capture(page, 'timeout-TEST-ONLY')
  gate.resolve()
})

for (const failure of ['network', 'api', 'malformed', 'invalid-schema']) test(`TEST ONLY ${failure} is actionable and preserves SMS`, async ({ page }) => {
  await ready(page)
  await page.route('**/api/v1/analyze', route => failure === 'network' ? route.abort('failed') : failure === 'api'
    ? route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'TEST ONLY' }, engine_id: 'viguard-ml' } })
    : failure === 'malformed' ? route.fulfill({ status: 200, contentType: 'text/html', body: '<html>TEST ONLY bad response</html>' })
      : route.fulfill({ json: { ...result(), evidence: [{ status: 'fake' }] } }))
  await page.goto('/scanner'); await connected(page)
  await field(page).fill(fictionalSms); await submit(page).click()
  await expect(page.getByRole('heading', { name: failure === 'network' ? 'Mất kết nối khi gửi tin nhắn' : failure === 'api' ? 'Engine đang bận' : 'Phản hồi chưa đúng định dạng' })).toBeVisible()
  await expect(field(page)).toHaveValue(fictionalSms); await expect(page.locator('.result-verdict')).toHaveCount(0)
  if (failure === 'api') await expect(page.getByTestId('error-code')).toHaveText('Mã lỗi: RATE_LIMITED')
  else await expect(page.getByTestId('error-code')).toHaveCount(0)  // client-side failures carry no backend code
  if (failure === 'network') {
    await page.getByRole('button', { name: 'Kiểm tra lại kết nối' }).click(); await connected(page)
    await page.unroute('**/api/v1/analyze'); await page.route('**/api/v1/analyze', route => route.fulfill({ json: result() }))
    await submit(page).click(); await expect(page.locator('.result-verdict')).toHaveText('Scam')
  }
})

test('mobile, reduced motion, contrast and keyboard remain usable; capture live evidence', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto('/scanner'); await connected(page)
    for (const mode of ['Quick', 'Deep', 'Compare']) {
      await page.getByRole('tab', { name: mode, exact: true }).click()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    if (width === 390) await capture(page, 'compare-not-ready-mobile')
    if (width === 1440) await capture(page, 'scanner-desktop')
  }
  await page.getByRole('tab', { name: 'Quick', exact: true }).focus()
  await page.keyboard.press('ArrowRight'); await expect(page.getByRole('tab', { name: 'Deep', exact: true })).toBeFocused()
  await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'How it works' })).toBeFocused()
  await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'Clear text' })).toBeFocused()
  await page.keyboard.press('Tab'); await expect(deepField(page)).toBeFocused()
  const style = await deepField(page).evaluate(node => ({ outline: getComputedStyle(node).outlineStyle, font: parseFloat(getComputedStyle(node).fontSize) }))
  expect(style.outline).toBe('solid'); expect(style.font).toBeGreaterThanOrEqual(16)
  const contrast = await page.evaluate(() => {
    function luminance(color: string) {
      const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
    }
    return [...document.querySelectorAll('.scanner-input-hint, .scanner-input-meta, .scanner-availability p, .scanner-idle p, .scanner-result-footnote, .scanner-submit')].map(node => {
      let backgroundNode: Element | null = node
      while (backgroundNode?.parentElement && getComputedStyle(backgroundNode).backgroundColor === 'rgba(0, 0, 0, 0)') backgroundNode = backgroundNode.parentElement
      const foreground = luminance(getComputedStyle(node).color)
      const background = luminance(getComputedStyle(backgroundNode!).backgroundColor)
      return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05)
    })
  })
  expect(contrast.length).toBeGreaterThanOrEqual(5); expect(Math.min(...contrast)).toBeGreaterThanOrEqual(4.5)
  await ready(page); await page.getByRole('button', { name: 'Kiểm tra lại kết nối' }).click(); await connected(page)
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/v1/analyze', async route => { await gate.promise; await route.fulfill({ json: result('smishx-agent', 'TEST ONLY') }).catch(() => {}) })
  await deepField(page).fill(fictionalSms); await deepSubmit(page).click()
  await expect(page.locator('.request-spinner')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: 'Stop waiting' }).click(); gate.resolve()
})

test('default build shows only the Deep tab', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/scanner')
  await expect(page.getByRole('heading', { name: 'Scanner SMS', exact: true })).toBeVisible()
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(1)
  await expect(tabs.first()).toHaveText('Deep')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
})

test('production Scanner has no test fixtures or playground imports', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/scanner')
  await expect(page.getByRole('heading', { name: 'Scanner SMS', exact: true })).toBeVisible()
  await expect(page.getByText('Đã kết nối API v1')).toBeVisible()
  for (const file of (await readdir('dist/assets')).filter(name => name.endsWith('.js'))) {
    const code = await readFile(`dist/assets/${file}`, 'utf8')
    expect(code).not.toContain('SCANNER_TEST_ONLY_2026')
    expect(code).not.toContain('Dữ liệu kiểm thử minh họa')
    expect(code).not.toContain('Phishing verdict (test)')
  }
})

test('record live sample and mode interaction without pretending inference', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, recordVideo: { dir: 'test-results/scanner-review/video', size: { width: 1440, height: 1000 } } })
  const page = await context.newPage(); await page.goto('http://127.0.0.1:5173/scanner'); await connected(page)
  await page.getByRole('button', { name: 'Yêu cầu xác minh', exact: true }).click()
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await page.getByRole('tab', { name: 'Compare', exact: true }).click()
  await field(page).focus(); await page.keyboard.type(' (review)', { delay: 80 })
  await page.getByRole('button', { name: 'Xóa nội dung' }).click()
  await context.close()
  await page.video()?.saveAs('test-results/scanner-review/interaction.webm')
})
