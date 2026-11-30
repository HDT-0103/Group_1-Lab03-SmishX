// RESEARCH_TEST_ONLY_2026 — isolated transport fixtures, never imported by app source.
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import type { ResearchArtifact, ResearchReport } from '../../src/lib/api/client'

export function researchReport(project: 'viguard' | 'lab03' = 'viguard'): ResearchReport {
  const a = JSON.parse(readFileSync('../backend/tests/fixtures/research-viguard.json', 'utf8')) as Required<ResearchArtifact>
  a.project_id = project
  if (project === 'lab03') {
    const labels = ['native-safe-TEST-ONLY', 'native-phish-TEST-ONLY', 'native-unknown-TEST-ONLY']
    const mapping = { Safe: labels[0], Advertisement: labels[1], Scam: labels[2] }
    for (const m of a.models) m.labels = labels
    for (const d of a.distributions) for (const bin of d.bins) bin.label = mapping[bin.label as keyof typeof mapping]
    for (const e of a.evaluations) for (const row of e.results) if (row.confusion_matrix) row.confusion_matrix.labels = ['Scam', 'Safe', 'Advertisement'].map(label => mapping[label as keyof typeof mapping])
    a.sections.push({ key: 'reproduction', origin: 'group', title: 'TEST ONLY reproduction configuration', paragraphs: ['TEST ONLY: no actual reproduction has run.'], source_ids: ['test-source'], configuration: [{ name: 'Dependencies — TEST ONLY', value: 'Fictional configuration, no installation' }] })
  }
  const paperDataset = structuredClone(a.datasets[0]); paperDataset.id = 'paper-test-data'; paperDataset.origin = 'paper'; paperDataset.name = 'TEST ONLY paper dataset'
  a.datasets.push(paperDataset)
  const paperModels = a.models.map(model => ({ ...structuredClone(model), id: `paper-${model.id}`, origin: 'paper' as const, name: `TEST ONLY paper ${model.id}`, version: 'paper-test-v1' }))
  a.models.push(...paperModels)
  const paper = structuredClone(a.evaluations[0]); paper.id = 'test-paper-eval'; paper.origin = 'paper'; paper.title = 'TEST ONLY original paper evaluation'; paper.dataset_id = paperDataset.id
  for (const row of paper.results) row.model_id = `paper-${row.model_id}`
  a.evaluations.push(paper)
  return { project_id: project, status: 'available', artifact: a }
}
export async function serveResearch(page: Page, report = researchReport()) {
  await page.route(`**/api/v1/research/${report.project_id}/report`, route => route.fulfill({ json: report }))
}
export async function markResearchFixture(page: Page) {
  await page.evaluate(() => {
    document.querySelector('[data-testid="research-fixture-notice"]')?.remove()
    const label = document.createElement('p')
    label.dataset.testid = 'research-fixture-notice'
    label.textContent = 'TEST ONLY — Biểu đồ và số liệu hư cấu để kiểm tra UI, không phải kết quả nghiên cứu'
    label.style.cssText = 'margin:0;padding:16px 24px;background:#DCEDEE;color:#182F39;text-align:center;font-size:14px'
    document.querySelector('main')?.prepend(label)
  })
}
