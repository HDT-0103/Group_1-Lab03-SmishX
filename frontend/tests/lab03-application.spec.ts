import { expect, test } from '@playwright/test'

for (const width of [1440, 390]) {
  test(`Lab03 application evidence stays empty, accessible and readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const errors: string[] = []
    const analysis: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (/\/api\/v1\/(analyze|compare)$/.test(request.url())) analysis.push(request.url()) })
    await page.goto('/research/lab03')
    await expect(page.getByTestId('research-pending')).toBeVisible()
    for (const name of ['Problem and target users', 'Existing solutions', 'Contribution map', 'Evidence still to complete', 'Limits and reproducibility']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    }
    await expect(page.getByText('The Lab03 team chose Option 1 — Practical application. The academic contribution and experimental data are in progress; there are no results yet.', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Reused from the paper', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'The team’s contributions (in progress)', exact: true })).toBeVisible()
    await expect(page.getByText('Results cannot be compared directly with the paper if the dataset or protocol differs.', { exact: true })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Limits and reproducibility', exact: true })).toHaveCount(1)
    await expect(page.locator('#reproduction')).toContainText('GPT-4o')
    await expect(page.locator('#reproduction')).toContainText('how they were recruited')
    await expect(page.locator('#reproduction')).toContainText('reproduction commands')
    const finalParagraph = await page.locator('#reproduction > p').boundingBox()
    const riskItems = page.locator('#reproduction .lab03-risks > li')
    await expect(riskItems).toHaveCount(4)
    for (const item of await riskItems.all()) {
      const box = await item.boundingBox()
      expect(Math.abs(box!.x - finalParagraph!.x)).toBeLessThan(1)
      await expect(item).toHaveCSS('padding-inline-start', '0px')
    }
    await expect(page.getByRole('region', { name: 'Paper results', exact: true })).toContainText('No paper results')
    await expect(page.getByRole('region', { name: 'Group results', exact: true })).toContainText('No group experiment results')
    const evidence = page.locator('.lab03-evidence')
    await expect(evidence).toHaveCount(4)
    const sources = []
    for (const item of await evidence.all()) {
      await expect(item.getByText('No data yet', { exact: true })).toBeVisible()
      await expect(item).not.toContainText('Results cannot be compared directly')
      sources.push(await item.locator('.research-origin').innerText())
      await expect(item).not.toContainText(/\d|%|RESEARCH_TEST_ONLY/)
      await expect(item.locator('table,canvas,svg')).toHaveCount(0)
    }
    expect(new Set(sources).size).toBe(4)
    const table = page.getByRole('region', { name: 'Solution comparison frame', exact: true })
    await expect(table.getByRole('columnheader')).toHaveCount(5)
    await expect(table.getByRole('rowheader')).toHaveCount(2)
    await expect(table.getByRole('cell')).toHaveText(Array(8).fill('—'))
    // Tab from the final contents link into the scroll region, without pointer input.
    await page.getByRole('navigation', { name: 'Research contents' }).getByRole('link', { name: 'Sources & versions', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(table).toBeFocused()
    expect(await table.evaluate(el => ({ visible: el.matches(':focus-visible'), style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }))).toEqual({ visible: true, style: 'solid', width: '3px' })
    if (width === 390) {
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => table.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('.lab03-application').evaluateAll(elements => elements.flatMap(el => el.getAnimations({ subtree: true })).length)).toBe(0)
    expect(analysis).toEqual([])
    expect(errors).toEqual([])
  })
}

test('Lab03 application framework does not alter ViGuard and survives missing research transport', async ({ page }) => {
  await page.goto('/research/viguard')
  await expect(page.getByTestId('research-pending')).toBeVisible()
  await expect(page.locator('.lab03-application')).toHaveCount(0)
  await page.route('**/api/v1/research/lab03/report', route => route.abort())
  await page.goto('/research/lab03')
  await expect(page.getByRole('heading', { name: 'Could not reach the research data' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Evidence still to complete' })).toBeVisible()
  await expect(page.locator('.lab03-evidence .lab03-empty')).toHaveText(Array(4).fill('No data yet'))
})
