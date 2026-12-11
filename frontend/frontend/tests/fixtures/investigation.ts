// INVESTIGATION_TEST_ONLY_2026 — isolated transport data, never imported by app source.
import type { Page } from '@playwright/test'
import type { AnalysisResult } from '../../src/lib/api/client'
import { ready, result, openTechnical } from './scanner'

export const investigationSms = 'TEST ONLY: Tin nhắn hư cấu cần đọc lại, không truy cập dieu-tra.example.'

export function investigationResult(count = 4): AnalysisResult {
  const response = result('smishx-agent', 'Native agent verdict — TEST ONLY')
  response.analysis_id = 'INVESTIGATION_TEST_ONLY_2026-response'
  response.evidence = Array.from({ length: count }, (_, index) => ({
    id: `test-evidence-${index}`, kind: ['Nội dung được trích xuất — TEST ONLY', 'Quan sát tên miền — TEST ONLY', 'Loại tùy ý do engine cung cấp — TEST ONLY'][index % 3],
    source: `https://nguon-thu-nghiem.example/${index}`, status: index % 3 === 0 ? 'available' : index % 3 === 1 ? 'unavailable' : 'error',
    summary: index === 1 ? null : `TEST ONLY: mô tả bằng chứng ${index}. Không có nội dung nào được thu thập thật.`,
  }))
  response.execution_trace = [
    { id: 'test-step-0', name: 'Bước công khai đầu tiên — TEST ONLY', source: 'test-only-public-step', status: 'completed', summary: 'TEST ONLY: phản hồi đã có, không mô phỏng tiến trình.', latency_ms: 0, evidence_ids: count ? ['test-evidence-0'] : [] },
    { id: 'test-step-1', name: 'Bước lỗi — TEST ONLY', source: 'test-only-context', status: 'failed', summary: 'TEST ONLY: tóm tắt lỗi công khai.', latency_ms: null, evidence_ids: ['test-reference-missing'] },
    { id: 'test-step-2', name: 'Bước bỏ qua — TEST ONLY', source: '', status: 'skipped', summary: null, latency_ms: null, evidence_ids: [] },
    { id: 'test-step-3', name: 'Bước timeout — TEST ONLY', source: 'test-only-timeout', status: 'timeout', summary: 'TEST ONLY: giới hạn thời gian trong fixture.', latency_ms: 12.5, evidence_ids: count > 2 ? ['test-evidence-2'] : [] },
  ]
  return response
}

export async function setupInvestigation(page: Page, response = investigationResult()) {
  await ready(page)
  await page.route('**/api/v1/analyze', route => route.fulfill({ json: response }))
  await page.goto('/scanner')
  await page.getByText('Đã kết nối API v1').waitFor()
  await page.getByRole('tab', { name: 'Deep', exact: true }).click()
  await page.getByRole('textbox', { name: 'SMS message' }).fill(investigationSms)
  await page.getByRole('button', { name: 'Analyze SMS', exact: true }).click()
  await openTechnical(page)
  await page.getByRole('button', { name: /Open Investigation/ }).click()
  await page.getByRole('heading', { name: 'Investigation', exact: true }).waitFor()
}

export async function markInvestigationFixture(page: Page) {
  await page.evaluate(() => {
    document.querySelector('[data-testid="investigation-fixture-notice"]')?.remove()
    const notice = document.createElement('p')
    notice.dataset.testid = 'investigation-fixture-notice'
    notice.textContent = 'TEST ONLY — Dữ liệu Investigation minh họa, không phải inference hoặc evidence thật'
    notice.style.cssText = 'margin:0;padding:16px 24px;background:#DCEDEE;color:#182F39;text-align:center;font-size:14px'
    document.querySelector('main')?.prepend(notice)
  })
}
