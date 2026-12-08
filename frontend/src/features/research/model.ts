import type { ResearchArtifact, ResearchReport } from '../../lib/api/client'

export type ProjectId = 'viguard' | 'lab03'
export type Artifact = Required<ResearchArtifact>
export const originName = { paper: 'Original Paper Results', group: 'Group Results' }
export const projects = {
  viguard: { name: 'ViGuard ML', engine: 'viguard-ml', description: 'Phân loại SMS tiếng Việt và nghiên cứu dữ liệu, đặc trưng, mô hình.' },
  lab03: { name: 'SmishX Agent', engine: 'smishx-agent', description: 'Phương pháp từ paper, tái lập của nhóm và đánh giá trên dataset mới.' },
}
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 4000
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text)
const origin = (v: unknown) => v === 'paper' || v === 'group'
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const count = (v: unknown) => number(v) && Number.isSafeInteger(v)
const optionalText = (v: unknown) => v === null || v === undefined || text(v)
const unique = (v: string[]) => new Set(v).size === v.length
export function safeSource(url: string) {
  try { const u = new URL(url); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password } catch { return false }
}

// Boundary guard for transport/schema drift; backend remains the authoritative validator.
export function decodeReport(value: ResearchReport | unknown, project: ProjectId): Artifact | null {
  if (!object(value) || value.project_id !== project) throw new Error('INVALID_RESPONSE')
  if (value.status === 'not_ready' && value.artifact === null) return null
  const a = value.artifact
  if (value.status !== 'available' || !object(a) || a.project_id !== project || a.schema_version !== '1.0'
    || !text(a.artifact_version) || !text(a.summary) || !text(a.protocol) || !strings(a.source_ids) || !a.source_ids.length
    || !object(a.release) || a.release.permission !== 'public_aggregate' || !text(a.release.reviewed_by) || !text(a.release.reviewed_at)
    || !Array.isArray(a.citations) || !a.citations.length) throw new Error('INVALID_RESPONSE')
  const citations = new Set<string>()
  for (const c of a.citations) {
    if (!object(c) || !text(c.id) || !text(c.title) || !text(c.locator) || !text(c.url) || !safeSource(c.url) || citations.has(c.id)) throw new Error('INVALID_RESPONSE')
    citations.add(c.id)
  }
  const refs = (v: unknown) => strings(v) && v.length > 0 && v.every(id => citations.has(id))
  if (!refs(a.source_ids)) throw new Error('INVALID_RESPONSE')
  const collections = ['sections', 'datasets', 'models', 'distributions', 'evaluations', 'error_analysis'] as const
  for (const key of collections) if (a[key] === undefined) a[key] = []
  if (!collections.every(key => Array.isArray(a[key]) && a[key].length <= 60)) throw new Error('INVALID_RESPONSE')
  for (const s of a.sections as unknown[]) {
    if (!object(s) || !['overview', 'methodology', 'features', 'threat_model', 'reproduction', 'contribution', 'limitations', 'reproducibility'].includes(String(s.key))
      || !origin(s.origin) || !text(s.title) || !strings(s.paragraphs) || !s.paragraphs.length || !refs(s.source_ids)
      || (s.configuration !== undefined && (!Array.isArray(s.configuration) || !s.configuration.every(v => object(v) && text(v.name) && text(v.value))))) throw new Error('INVALID_RESPONSE')
  }
  const datasets = new Map<string, Record<string, unknown>>()
  for (const d of a.datasets as unknown[]) {
    if (!object(d) || !text(d.id) || datasets.has(d.id) || !text(d.name) || !text(d.version) || !origin(d.origin) || !text(d.description)
      || !['available', 'restricted', 'pending'].includes(String(d.availability)) || !refs(d.source_ids)
      || (d.size != null && !count(d.size)) || (d.duplicates != null && !count(d.duplicates)) || !optionalText(d.annotation) || !optionalText(d.quality)) throw new Error('INVALID_RESPONSE')
    datasets.set(d.id, d)
  }
  const models = new Map<string, Record<string, unknown>>()
  for (const m of a.models as unknown[]) {
    if (!object(m) || !text(m.id) || models.has(m.id) || !text(m.name) || !text(m.version) || !text(m.description) || !origin(m.origin)
      || !strings(m.labels) || !m.labels.length || !unique(m.labels) || !refs(m.source_ids)) throw new Error('INVALID_RESPONSE')
    models.set(m.id, m)
  }
  for (const d of a.distributions as unknown[]) {
    if (!object(d) || !text(d.id) || !text(d.title) || !['class', 'feature'].includes(String(d.kind)) || !text(d.dataset_id) || !datasets.has(d.dataset_id)
      || !text(d.population) || !count(d.sample_size) || !refs(d.source_ids) || !Array.isArray(d.bins) || !d.bins.length
      || !d.bins.every(b => object(b) && text(b.label) && count(b.count)) || d.bins.reduce((sum, b) => sum + b.count, 0) !== d.sample_size) throw new Error('INVALID_RESPONSE')
  }
  const evaluations = new Map<string, Set<string>>()
  for (const e of a.evaluations as unknown[]) {
    if (!object(e) || !text(e.id) || evaluations.has(e.id) || !text(e.title) || !origin(e.origin) || !text(e.dataset_id) || !datasets.has(e.dataset_id)
      || !text(e.split) || !text(e.protocol) || !optionalText(e.evidence) || !count(e.sample_size) || !refs(e.source_ids) || !Array.isArray(e.metrics) || !e.metrics.length || !Array.isArray(e.results) || !e.results.length) throw new Error('INVALID_RESPONSE')
    const metrics = new Map<string, Record<string, unknown>>()
    for (const m of e.metrics) {
      if (!object(m) || !text(m.id) || metrics.has(m.id) || !text(m.name) || !text(m.definition) || !['fraction', 'percent', 'count', 'ms'].includes(String(m.unit))
        || !['macro', 'micro', 'weighted', 'per_class', 'not_applicable'].includes(String(m.averaging)) || !optionalText(m.class_label)
        || (m.averaging === 'per_class') !== (m.class_label != null)) throw new Error('INVALID_RESPONSE')
      metrics.set(m.id, m)
    }
    const rowIds = new Set<string>()
    for (const row of e.results) {
      if (!object(row) || !text(row.model_id) || !models.has(row.model_id) || rowIds.has(row.model_id) || models.get(row.model_id)?.origin !== e.origin || !Array.isArray(row.scores)) throw new Error('INVALID_RESPONSE')
      rowIds.add(row.model_id)
      const seen = new Set<string>()
      for (const s of row.scores) {
        if (!object(s) || !text(s.metric_id) || seen.has(s.metric_id) || !metrics.has(s.metric_id) || !number(s.value)) throw new Error('INVALID_RESPONSE')
        seen.add(s.metric_id)
        const unit = metrics.get(s.metric_id)?.unit
        if ((unit === 'fraction' && s.value > 1) || (unit === 'percent' && s.value > 100) || (unit === 'count' && !count(s.value))) throw new Error('INVALID_RESPONSE')
      }
      const matrix = row.confusion_matrix
      if (matrix != null && (!object(matrix) || matrix.orientation !== 'rows_actual_columns_predicted' || !strings(matrix.labels) || !unique(matrix.labels)
        || !Array.isArray(matrix.counts) || matrix.counts.length !== matrix.labels.length || !matrix.counts.every(r => Array.isArray(r) && r.length === (matrix.labels as string[]).length && r.every(count))
        || matrix.counts.flat().reduce((sum, n) => sum + n, 0) !== e.sample_size)) throw new Error('INVALID_RESPONSE')
    }
    evaluations.set(e.id, rowIds)
  }
  for (const e of a.error_analysis as unknown[]) if (!object(e) || !text(e.evaluation_id) || !text(e.model_id) || !evaluations.get(e.evaluation_id)?.has(e.model_id)
    || !text(e.category) || !text(e.summary) || (e.count != null && !count(e.count)) || !refs(e.source_ids)) throw new Error('INVALID_RESPONSE')
  return a as unknown as Artifact
}

export const formatNumber = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 8 })
export const averagingName = { macro: 'macro', micro: 'micro', weighted: 'weighted', per_class: 'theo lớp', not_applicable: '' }
export const unitName = { fraction: 'tỷ lệ 0–1', percent: '%', count: 'số lượng', ms: 'ms' }
