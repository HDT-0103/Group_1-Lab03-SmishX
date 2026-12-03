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
    for (const name of ['Vấn đề và người dùng mục tiêu', 'Giải pháp hiện có', 'Bản đồ đóng góp', 'Bằng chứng cần hoàn thiện', 'Giới hạn và tái lập']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    }
    await expect(page.getByText('Nhóm Lab03 đã chọn Option 1 — Ứng dụng thực tiễn. Đóng góp học thuật và dữ liệu thực nghiệm đang thực hiện, chưa có kết quả.', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tái sử dụng từ paper', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Đóng góp của nhóm (đang thực hiện)', exact: true })).toBeVisible()
    await expect(page.getByText('Kết quả không so sánh trực tiếp được với paper nếu khác tập dữ liệu hoặc giao thức.', { exact: true })).toHaveCount(1)
    await expect(page.getByRole('heading', { name: 'Giới hạn và tái lập', exact: true })).toHaveCount(1)
    await expect(page.locator('#reproduction')).toContainText('GPT-4o')
    await expect(page.locator('#reproduction')).toContainText('cách tuyển mẫu')
    await expect(page.locator('#reproduction')).toContainText('lệnh tái lập')
    const finalParagraph = await page.locator('#reproduction > p').boundingBox()
    const riskItems = page.locator('#reproduction .lab03-risks > li')
    await expect(riskItems).toHaveCount(4)
    for (const item of await riskItems.all()) {
      const box = await item.boundingBox()
      expect(Math.abs(box!.x - finalParagraph!.x)).toBeLessThan(1)
      await expect(item).toHaveCSS('padding-inline-start', '0px')
    }
    await expect(page.getByRole('region', { name: 'Kết quả của paper', exact: true })).toContainText('Chưa có kết quả paper')
    await expect(page.getByRole('region', { name: 'Kết quả của nhóm', exact: true })).toContainText('Chưa có kết quả thực nghiệm nhóm')
    const evidence = page.locator('.lab03-evidence')
    await expect(evidence).toHaveCount(4)
    const sources = []
    for (const item of await evidence.all()) {
      await expect(item.getByText('Chưa có dữ liệu', { exact: true })).toBeVisible()
      await expect(item).not.toContainText('Kết quả không so sánh trực tiếp được')
      sources.push(await item.locator('.research-origin').innerText())
      await expect(item).not.toContainText(/\d|%|RESEARCH_TEST_ONLY/)
      await expect(item.locator('table,canvas,svg')).toHaveCount(0)
    }
    expect(new Set(sources).size).toBe(4)
    const table = page.getByRole('region', { name: 'Khung so sánh giải pháp', exact: true })
    await expect(table.getByRole('columnheader')).toHaveCount(5)
    await expect(table.getByRole('rowheader')).toHaveCount(2)
    await expect(table.getByRole('cell')).toHaveText(Array(8).fill('—'))
    // Tab from the final contents link into the scroll region, without pointer input.
    await page.getByRole('navigation', { name: 'Mục lục nghiên cứu' }).getByRole('link', { name: 'Nguồn & phiên bản', exact: true }).focus()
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
  await expect(page.getByRole('heading', { name: 'Chưa kết nối được dữ liệu nghiên cứu' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Bằng chứng cần hoàn thiện' })).toBeVisible()
  await expect(page.locator('.lab03-evidence .lab03-empty')).toHaveText(Array(4).fill('Chưa có dữ liệu'))
})
