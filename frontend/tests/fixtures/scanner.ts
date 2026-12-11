// SCANNER_TEST_ONLY_2026 — HTTP transport fixtures; never imported by app source.
import type { Page } from '@playwright/test'
import type { AnalysisResult, EngineInfo } from '../../src/lib/api/client'

export const fixtureNotice = 'Dữ liệu kiểm thử minh họa — không phải suy luận thật'
export const fictionalSms = 'Ví dụ hư cấu: Vui lòng kiểm tra thông tin tại thu-nghiem.example.'

export function result(engineId = 'viguard-ml', label = 'Scam'): AnalysisResult {
  return {
    analysis_id: `SCANNER_TEST_ONLY_2026-${engineId}`, engine_id: engineId, engine_version: 'test-only-v1', status: 'completed',
    prediction: { label, scores: null, taxonomy_version: 'test-only-native-taxonomy' },
    explanation: null, evidence: [], execution_trace: [], latency_ms: 12.5, warnings: [],
  }
}

export function engines(mlReady = true, agentReady = true): EngineInfo[] {
  return [
    { engine_id: 'viguard-ml', name: 'ViGuard ML', ready: mlReady, mode: mlReady ? 'live' : 'not_ready', version: mlReady ? 'test-only-v1' : null, reason: mlReady ? null : 'TEST ONLY: pipeline chưa sẵn sàng.', capabilities: ['classification'], taxonomy_version: mlReady ? 'test-only-native-taxonomy' : null, labels: ['Safe', 'Advertisement', 'Scam'], max_text_codepoints: 5000 },
    { engine_id: 'smishx-agent', name: 'SmishX Agent', ready: agentReady, mode: agentReady ? 'live' : 'not_ready', version: agentReady ? 'test-only-v1' : null, reason: agentReady ? null : 'TEST ONLY: pipeline chưa sẵn sàng.', capabilities: ['agent_analysis'], taxonomy_version: agentReady ? 'test-only-native-taxonomy' : null, labels: ['Phishing verdict (test)'], max_text_codepoints: 5000 },
  ]
}

// The technical blocks of a SmishX result sit inside two collapsed sections.
export async function openTechnical(page: Page) {
  await page.getByTestId('more-details').locator('> summary').click()
  await page.getByTestId('technical-details').locator('> summary').click()
}
export async function ready(page: Page, mlReady = true, agentReady = true) {
  await page.route('**/api/v1/engines', route => route.fulfill({ json: { engines: engines(mlReady, agentReady) } }))
}

export async function labelFixture(page: Page) {
  await page.evaluate(notice => {
    const label = document.createElement('p')
    label.textContent = notice
    label.setAttribute('data-testid', 'test-fixture-notice')
    label.style.cssText = 'padding:16px 24px;margin:0;background:#DCEDEE;color:#182F39;font-size:14px;text-align:center'
    document.querySelector('main')?.prepend(label)
  }, fixtureNotice)
}
