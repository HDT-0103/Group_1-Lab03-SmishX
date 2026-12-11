import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { markResearchFixture, researchReport, serveResearch } from './fixtures/research'

test.use({ viewport: { width: 1440, height: 1000 } })
async function capture(page: Page, name: string) {
  await page.evaluate(() => scrollTo(0, 0)); await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `test-results/research-review/${name}.png`, fullPage: true, animations: 'disabled' })
}

test('live Research Center connects to API and both independent projects remain honestly pending', async ({ page }) => {
  const errors: string[] = []; const charts: string[] = []; const reports: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('request', request => { if (/Charts|echarts/.test(request.url())) charts.push(request.url()); if (/\/research\/.+\/report$/.test(request.url())) reports.push(request.url()) })
  await page.goto('/research')
  await expect(page.getByRole('link', { name: 'Đọc nghiên cứu ViGuard ML' })).toBeVisible()
  await capture(page, 'center-desktop-live')
  await page.setViewportSize({ width: 390, height: 844 }); await capture(page, 'center-mobile-live')
  for (const [project, name] of [['viguard', 'ViGuard ML'], ['lab03', 'SmishX Agent']]) {
    await page.goto(`/research/${project}`)
    await expect(page.getByRole('heading', { name: `${name} Research`, exact: true })).toBeVisible()
    await expect(page.getByTestId('research-pending')).toBeVisible()
    await expect(page.getByRole('region', { name: project === 'lab03' ? 'Paper results' : 'Original Paper Results' })).toContainText(project === 'lab03' ? 'No paper results' : 'Chưa có kết quả paper')
    await expect(page.getByText(project === 'lab03' ? 'No group experiment results have been handed over.' : 'Chưa có kết quả thực nghiệm nhóm được bàn giao.', { exact: true })).toBeVisible()
    await expect(page.getByTestId('research-chart')).toHaveCount(0)
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (width !== 768) await capture(page, `${project}-pending-${width}-live`)
    }
  }
  expect(new Set(reports).size).toBe(2); expect(charts).toEqual([]); expect(errors).toEqual([])
})

test('TEST ONLY ViGuard provenance, paper/group separation, metric units and native matrix orientation', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await serveResearch(page); await page.goto('/research/viguard')
  await expect(page.getByText('Artifact RESEARCH_TEST_ONLY_2026 / schema 1.0')).toBeVisible()
  const group = page.locator('.research-result-origin').filter({ has: page.getByRole('heading', { name: 'Group Results', exact: true }) })
  const paper = page.locator('.research-result-origin').filter({ has: page.getByRole('heading', { name: 'Original Paper Results', exact: true }) })
  await expect(group).toContainText('TEST ONLY group evaluation'); await expect(group).not.toContainText('TEST ONLY original paper evaluation')
  await expect(paper).toContainText('TEST ONLY original paper evaluation')
  const resultTable = group.getByRole('table', { name: 'Kết quả: TEST ONLY group evaluation', exact: true })
  await expect(resultTable).toContainText('macro'); await expect(resultTable).toContainText('tỷ lệ 0–1'); await expect(resultTable).toContainText('0,75')
  const matrix = group.getByRole('table', { name: /Confusion matrix/ })
  await expect(matrix.locator('thead th')).toHaveText(['Thực tế / Dự đoán', 'Scam', 'Safe', 'Advertisement'])
  await expect(matrix.locator('tbody tr').first().locator('th,td')).toHaveText(['Scam', '3', '0', '1'])
  await page.getByRole('button', { name: 'Hiển thị biểu đồ: TEST ONLY class distribution', exact: true }).click()
  await expect(page.getByTestId('research-chart').locator('svg')).toBeVisible()
  await group.getByRole('button', { name: /Hiển thị biểu đồ: So sánh/ }).click()
  await group.getByRole('button', { name: /Hiển thị biểu đồ: Confusion matrix/ }).click()
  await expect(page.getByTestId('research-chart')).toHaveCount(3)
  const matrixFigure = group.locator('.research-chart').filter({ hasText: 'Confusion matrix:' })
  await expect(matrixFigure).toContainText('Hàng: thực tế. Cột: dự đoán.')
  await expect(matrixFigure.locator('svg')).toContainText('Scam')
  await group.getByLabel('Metric cho biểu đồ').selectOption('f1-macro')
  await expect(group.locator('.research-chart').filter({ hasText: 'So sánh' }).locator('svg')).toContainText('0.73')
  const citation = page.locator('.research-citations a').first()
  await expect(citation).toHaveAttribute('href', 'https://research-fixture.example/test-only')
  await expect(citation).toHaveAttribute('rel', /noopener/)
  await markResearchFixture(page); await capture(page, 'viguard-charts-desktop-TEST-ONLY')
  await group.locator('.research-matrix').screenshot({ path: 'test-results/research-review/confusion-matrix-TEST-ONLY.png', animations: 'disabled' })
  await page.locator('.research-distribution').screenshot({ path: 'test-results/research-review/class-distribution-TEST-ONLY.png', animations: 'disabled' })
  expect(errors).toEqual([])
})

test('TEST ONLY SmishX keeps independent labels and group reproduction configuration', async ({ page }) => {
  await serveResearch(page, researchReport('lab03')); await page.goto('/research/lab03')
  await expect(page.locator('#data')).toContainText('native-phish-TEST-ONLY')
  await expect(page.locator('#data')).not.toContainText('Advertisement')
  await expect(page.locator('#reproduction')).toContainText('Dependencies — TEST ONLY')
  await expect(page.getByText('The Lab03 team chose Option 1 — Practical application. Reproduction figures are available; the academic contribution and the remaining experiments are in progress.', { exact: true })).toBeVisible()
  await markResearchFixture(page); await capture(page, 'smishx-desktop-TEST-ONLY')
  await page.setViewportSize({ width: 390, height: 844 }); await capture(page, 'smishx-mobile-TEST-ONLY')
})

test('TEST ONLY mobile tables, long untrusted text, keyboard and reduced motion stay readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' })
  const report = researchReport(); const a = report.artifact!
  a.summary = '<img src="https://untrusted.example/tracker" onerror="alert(1)"> TEST ONLY văn bản thuần.'
  a.sections![0].paragraphs = ['TEST ONLY tiếng Việt: đặc trưng, phương pháp và giới hạn. '.repeat(12), '<script>alert(1)</script>']
  const remote: string[] = []; page.on('request', request => { if (request.url().includes('.example')) remote.push(request.url()) })
  await serveResearch(page, report); await page.goto('/research/viguard')
  await expect(page.locator('.research-provenance')).toContainText(a.summary)
  await expect(page.locator('.research-reading img, .research-reading script')).toHaveCount(0)
  await page.getByRole('link', { name: 'Đánh giá', exact: true }).click()
  await expect(page).toHaveURL(/#evaluation$/)
  const tableRegion = page.getByRole('region', { name: /Kết quả: TEST ONLY group evaluation/ })
  await tableRegion.focus(); await expect(tableRegion).toBeFocused(); await page.keyboard.press('ArrowRight')
  await expect.poll(() => tableRegion.evaluate(e => e.scrollLeft)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Hiển thị biểu đồ: TEST ONLY class distribution', exact: true }).click()
  await expect(page.getByTestId('research-chart').locator('svg')).toBeVisible()
  for (const width of [375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.setViewportSize({ width: 390, height: 844 }); await markResearchFixture(page); await capture(page, 'viguard-mobile-TEST-ONLY')
  expect(remote).toEqual([])
})

test('network failure, retry and loading remain distinct from missing artifacts', async ({ page }) => {
  let calls = 0; let failing = true
  await page.route('**/api/v1/research/viguard/report', route => { calls++; return failing ? route.abort() : route.fulfill({ json: { project_id: 'viguard', status: 'not_ready', artifact: null } }) })
  await page.goto('/research/viguard')
  await expect(page.getByRole('heading', { name: 'Chưa kết nối được dữ liệu nghiên cứu' })).toBeVisible()
  await expect(page.getByTestId('research-pending')).toHaveCount(0)
  failing = false
  await page.getByRole('button', { name: 'Thử lại', exact: true }).focus(); await page.keyboard.press('Enter')
  await expect(page.getByTestId('research-pending')).toBeVisible(); expect(calls).toBeGreaterThanOrEqual(2)
})

for (const kind of ['backend-invalid', 'mismatch', 'bad-matrix', 'bad-source', 'out-of-range']) test(`invalid artifact ${kind} is rejected without displaying metrics`, async ({ page }) => {
  const report = researchReport()
  if (kind === 'mismatch') report.project_id = 'lab03'
  if (kind === 'bad-matrix') report.artifact!.evaluations![0].results[0].confusion_matrix!.counts = [[12]]
  if (kind === 'bad-source') report.artifact!.citations[0].url = 'javascript:alert(1)'
  if (kind === 'out-of-range') report.artifact!.evaluations![0].results[0].scores[0].value = 1.5
  await page.route('**/api/v1/research/viguard/report', route => route.fulfill(kind === 'backend-invalid' ? { status: 503, json: { error: { code: 'ARTIFACT_INVALID', message: 'TEST ONLY invalid artifact' } } } : { json: report }))
  await page.goto('/research/viguard')
  await expect(page.getByRole('heading', { name: 'Artifact chưa hợp lệ', exact: true })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0); await expect(page.getByTestId('research-chart')).toHaveCount(0)
})

test('project changes abort old response and preserve independent context', async ({ page }) => {
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/research/viguard/report', async route => { await gate; await route.fulfill({ json: researchReport() }).catch(() => {}) })
  await serveResearch(page, researchReport('lab03'))
  await page.goto('/research/viguard')
  await expect(page.getByText('Đang đọc dữ liệu nghiên cứu…')).toBeVisible()
  await page.getByRole('link', { name: 'SmishX Agent', exact: true }).click()
  await expect(page.locator('#data')).toContainText('native-phish-TEST-ONLY')
  release()
  await expect(page.getByRole('heading', { name: 'SmishX Agent Research', exact: true })).toBeVisible()
  await expect(page.locator('#data')).not.toContainText('Advertisement')
})

test('TEST ONLY partial artifacts and feature distributions do not invent absent metrics', async ({ page }) => {
  const report = researchReport(); const a = report.artifact!
  a.evaluations = []; a.error_analysis = []; a.models = []
  a.distributions![0].kind = 'feature'; a.distributions![0].title = 'TEST ONLY feature histogram'
  a.distributions![0].bins = [{ label: 'TEST ONLY 0–10', count: 7 }, { label: 'TEST ONLY >10', count: 5 }]
  await serveResearch(page, report); await page.goto('/research/viguard')
  await expect(page.locator('#evaluation')).toContainText('Chưa có kết quả thực nghiệm nhóm')
  await expect(page.getByRole('table')).toHaveCount(1)
  await page.getByRole('button', { name: 'Hiển thị biểu đồ: TEST ONLY feature histogram', exact: true }).click()
  await expect(page.getByTestId('research-chart').locator('svg')).toContainText('TEST ONLY >10')
})

test('TEST ONLY chart module failure leaves tables available', async ({ page }) => {
  await serveResearch(page); await page.route('**/Charts.tsx*', route => route.abort()); await page.goto('/research/viguard')
  await page.getByRole('button', { name: 'Hiển thị biểu đồ: TEST ONLY class distribution', exact: true }).click()
  await expect(page.getByText('Chưa tải được biểu đồ. Bảng dữ liệu vẫn có đầy đủ bên dưới.')).toBeVisible()
  await expect(page.getByRole('table', { name: 'TEST ONLY class distribution', exact: true })).toBeVisible()
})

test('production Home/Scanner exclude chart code; pending Research loads no ECharts or fixtures', async ({ page }) => {
  const requests: string[] = []; page.on('request', request => requests.push(request.url()))
  for (const path of ['/', '/scanner', '/research', '/research/viguard', '/research/lab03']) {
    await page.goto(`http://127.0.0.1:4173${path}`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    if (path.includes('/research/')) await expect(page.getByTestId('research-pending')).toBeVisible()
    expect(requests.some(url => /(?:Charts|echarts).*\.js/.test(url))).toBe(false)
  }
  for (const file of await readdir('dist/assets')) if (file.endsWith('.js')) expect(await readFile(`dist/assets/${file}`, 'utf8')).not.toContain('RESEARCH_TEST_ONLY_2026')
})
