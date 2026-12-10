import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

// The committed release is real aggregate data; only the transport is substituted here.
const artifact = JSON.parse(readFileSync('../backend/research_release/lab03/research.json', 'utf8'))

for (const width of [390, 1440]) {
  test(`Lab03 benchmark release is labelled by source and readable at ${width}px`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.route('**/api/v1/research/lab03/report', route => route.fulfill({ json: { project_id: 'lab03', status: 'available', artifact } }))
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/research/lab03')

    const comparison = page.getByTestId('lab03-comparison')
    await expect(comparison).toContainText('Not directly comparable with the paper')
    await expect(comparison).toContainText('not the results of the SmishX demo')
    const rows = comparison.locator('tbody tr')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('Paper'); await expect(rows.nth(0)).toContainText('98.8%')
    await expect(rows.nth(1)).toContainText('Gemma 3 12B'); await expect(rows.nth(1)).toContainText('83.75%')
    await expect(rows.nth(2)).toContainText('Qwen3-VL 8B'); await expect(rows.nth(2)).toContainText('90.75%')

    const matrix = page.getByRole('table', { name: 'Confusion matrix: Gemma 3 12B — actual × predicted' })
    await expect(matrix.locator('tbody tr').nth(0).locator('th,td')).toHaveText(['Legitimate', '438', '184'])
    await expect(matrix.locator('tbody tr').nth(1).locator('th,td')).toHaveText(['Malicious', '11', '567'])
    await expect(page.getByRole('table', { name: /Error analysis: Qwen3-VL/ })).toContainText('broken link')
    await expect(page.getByTestId('research-pending')).toHaveCount(0)
    await expect(page.getByText('there are no results yet.', { exact: false })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `test-results/lab03-results/page-${width}.png`, fullPage: true, animations: 'disabled' })
    await page.locator('#evaluation').screenshot({ path: `test-results/lab03-results/evaluation-${width}.png`, animations: 'disabled' })
    expect(errors).toEqual([])
  })
}
