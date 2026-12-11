import { expect, test } from '@playwright/test'

for (const width of [1440, 390]) {
  test(`existing synthetic samples fill only local input with mouse and keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const sent: string[] = []
    page.on('request', request => { if (request.method() === 'POST') sent.push(request.url()) })
    await page.goto('/scanner')
    await expect(page.getByText('Đã kết nối API v1', { exact: true })).toBeVisible()
    const field = page.getByRole('textbox', { name: 'Tin nhắn SMS', exact: true })
    await expect(page.getByText('Các mẫu chỉ để thử thao tác, chưa có nhãn hay kết luận từ model. Tên miền .example không phải liên kết.', { exact: true })).toBeVisible()
    for (const name of ['Lời nhắn', 'Ưu đãi', 'Yêu cầu xác minh']) {
      const button = page.getByRole('button', { name, exact: true })
      await button.click()
      const text = await field.inputValue()
      expect(text).toMatch(/^Ví dụ hư cấu:/)
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await page.getByRole('button', { name: 'Xóa nội dung', exact: true }).click()
      await button.focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Shift+Tab')
      await expect(button).toBeFocused()
      await expect(button).toHaveCSS('outline-style', 'solid')
      await page.keyboard.press('Enter')
      await expect(field).toHaveValue(text)
      await expect(page.getByRole('heading', { name: 'Chưa có kết luận', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Phân tích SMS', exact: true })).toHaveAttribute('aria-disabled', 'true')
      expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 })
      expect(new URL(page.url()).search + new URL(page.url()).hash).toBe('')
    }
    expect(sent).toEqual([])
    await expect(page.locator('.scanner a[href*="example"]')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
