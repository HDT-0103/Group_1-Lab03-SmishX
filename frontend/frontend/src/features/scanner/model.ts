import { scannerCopy } from './copy'
import type { Lang } from '../../lib/lang'
import { locale } from '../../lib/lang'
import type { AnalysisResult, AsyncAnalysis, AsyncAnalysisCreated, CompareResponse, EngineInfo } from '../../lib/api/client'

export const engineIds = ['viguard-ml', 'smishx-agent'] as const
export type EngineId = typeof engineIds[number]
export type Mode = 'quick' | 'deep' | 'compare'
// `job` is set only for outcomes that came from an async SmishX job; an errored job keeps the evidence it collected.
export type Outcome = CompareResponse['engines'][number] & { job?: AsyncAnalysis }
const allModes: { id: Mode; label: string; description: string; lang: Lang }[] = [
  { id: 'quick', label: 'Quick', description: 'Phân loại SMS tiếng Việt với ViGuard ML', lang: 'vi' },
  { id: 'deep', label: 'Deep', description: 'Read the verdict and evidence from the SmishX Agent', lang: 'en' },
  { id: 'compare', label: 'Compare', description: 'Đọc hai kết quả độc lập, giữ nguyên nhãn của từng engine', lang: 'vi' },
]
// Tabs shown on the Scanner. Only Deep (SmishX) by default; VITE_SCANNER_MODES=quick,deep,compare at
// build/dev time brings Quick (ViGuard ML) and Compare back. Deep is always kept.
const enabledModes = new Set(String(import.meta.env.VITE_SCANNER_MODES ?? 'deep').split(',').map(item => item.trim()).concat('deep'))
export const modes = allModes.filter(item => enabledModes.has(item.id))
export const defaultMode: Mode = modes[0].id
export const isModeEnabled = (mode: Mode) => modes.some(item => item.id === mode)
// API v1 MessageRequest envelope; discovery may impose a smaller engine limit.
export const messageLimits = { min: 1, max: 5000 } as const
export const idsForMode = (mode: Mode): readonly EngineId[] => mode === 'compare' ? engineIds : [mode === 'quick' ? engineIds[0] : engineIds[1]]
export const isAsyncEngine = (engine?: EngineInfo) => engine?.capabilities.includes('async_analyses') === true
export const engineName = (id: string) => id === 'viguard-ml' ? 'ViGuard ML' : id === 'smishx-agent' ? 'SmishX Agent' : id

export function validateMessage(text: string, max: number, lang: Lang = 'vi'): string | null {
  const t = scannerCopy[lang].validation
  // Python str.strip whitespace, without changing any input sent to the engine.
  // eslint-disable-next-line no-control-regex -- Python treats these Unicode controls as whitespace.
  if (/^[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/u.test(text)) return t.blank
  if (/[\uD800-\uDFFF]/u.test(text)) return t.unicode
  if (Array.from(text).length > max) return t.tooLong(max.toLocaleString(locale(lang)))
  return null
}

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string')
const nullableString = (value: unknown) => value === null || typeof value === 'string'
const timing = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0

export function validDiscovery(value: unknown): value is EngineInfo[] {
  return Array.isArray(value) && engineIds.every(id => value.filter(item => object(item) && item.engine_id === id).length === 1)
    && value.every(item => object(item) && typeof item.engine_id === 'string' && typeof item.name === 'string'
      && nullableString(item.version) && nullableString(item.reason) && nullableString(item.taxonomy_version)
      && strings(item.labels) && strings(item.capabilities)
      && Number.isInteger(item.max_text_codepoints) && Number(item.max_text_codepoints) > 0
      && ((item.ready === true && (item.mode === 'live' || item.mode === 'recorded')) || (item.ready === false && item.mode === 'not_ready')))
}

const optString = (value: unknown) => value === undefined || value === null || typeof value === 'string'
const optStrings = (value: unknown) => value === undefined || value === null || strings(value)

// Shape shared by AnalysisResult and a finished/errored async job (all new P7.A fields are optional).
function validBody(value: Record<string, unknown>): boolean {
  if (!strings(value.warnings)) return false
  const prediction = value.prediction
  if (prediction !== null && (!object(prediction) || typeof prediction.label !== 'string'
    || typeof prediction.taxonomy_version !== 'string' || !(prediction.scores === null
      || (object(prediction.scores) && Object.values(prediction.scores).every(score => typeof score === 'number' && Number.isFinite(score))))
    || !optString(prediction.brand_impersonated) || !optStrings(prediction.urls))) return false
  const explanation = value.explanation
  if (explanation !== null && (!object(explanation) || typeof explanation.summary !== 'string'
    || !strings(explanation.advice) || typeof explanation.method !== 'string'
    || !optString(explanation.brief_reason) || !optString(explanation.detailed_report) || !optStrings(explanation.evidence_ids))) return false
  const provenance = value.provenance
  if (provenance !== undefined && provenance !== null && (!object(provenance) || !['live', 'recorded'].includes(String(provenance.source))
    || !nullableString(provenance.model) || !nullableString(provenance.endpoint_host) || !nullableString(provenance.code_commit)
    || !nullableString(provenance.run_at) || typeof provenance.comparable_to_paper !== 'boolean'
    || !optString(provenance.provider) || !optStrings(provenance.deviations))) return false
  if (!Array.isArray(value.evidence) || !value.evidence.every(item => object(item)
    && strings([item.id, item.kind, item.source]) && ['available', 'unavailable', 'error'].includes(String(item.status)) && nullableString(item.summary)
    && optString(item.url) && (item.fed_to_model === undefined || item.fed_to_model === null || typeof item.fed_to_model === 'boolean')
    && (item.data === undefined || item.data === null || object(item.data)))) return false
  return Array.isArray(value.execution_trace) && value.execution_trace.every(item => object(item)
    && strings([item.id, item.name, item.source]) && ['completed', 'failed', 'skipped', 'timeout'].includes(String(item.status))
    && nullableString(item.summary) && (item.latency_ms === null || timing(item.latency_ms)) && strings(item.evidence_ids))
}

export function validResult(value: unknown, id: string): value is AnalysisResult {
  if (!object(value) || value.engine_id !== id || typeof value.analysis_id !== 'string'
    || typeof value.engine_version !== 'string' || !['completed', 'partial'].includes(String(value.status))
    || !timing(value.latency_ms)) return false
  return validBody(value)
}

const jobStatuses = ['pending', 'running', 'completed', 'partial', 'error']
export const finishedStatuses = ['completed', 'partial', 'error']

export function validCreated(value: unknown): value is AsyncAnalysisCreated {
  return object(value) && value.engine_id === 'smishx-agent' && value.status === 'pending'
    && typeof value.analysis_id === 'string' && /^an_[A-Za-z0-9_-]{6,64}$/.test(value.analysis_id)
    && typeof value.model === 'string' && (value.queue_position === null || Number.isInteger(value.queue_position))
    && Number.isInteger(value.poll_after_ms) && Number(value.poll_after_ms) >= 0
    && strings([value.created_at, value.expires_at])
}

export function validJob(value: unknown, analysisId: string): value is AsyncAnalysis {
  if (!object(value) || value.analysis_id !== analysisId || value.engine_id !== 'smishx-agent'
    || !jobStatuses.includes(String(value.status)) || !strings([value.engine_version, value.model, value.created_at, value.updated_at, value.expires_at])
    || !nullableString(value.current_step) || !(value.queue_position === null || Number.isInteger(value.queue_position))
    || !Number.isInteger(value.poll_after_ms) || Number(value.poll_after_ms) < 0
    || !(value.latency_ms === null || timing(value.latency_ms)) || !validBody(value)) return false
  const error = value.error
  if (error !== null && (!object(error) || !strings([error.code, error.message]))) return false
  if (value.status === 'completed' || value.status === 'partial') {
    return error === null && value.prediction !== null && timing(value.latency_ms)
  }
  if (value.status === 'error') return error !== null && value.prediction === null && value.explanation === null
  return value.prediction === null && value.explanation === null && error === null
}

// Contract section 7: a finished job is an AnalysisResult; an errored job has no decision.
export function jobToOutcome(job: AsyncAnalysis): Outcome {
  if (job.status === 'error' || job.status === 'pending' || job.status === 'running') {
    return { engine_id: 'smishx-agent', status: 'error', error: { code: 'UPSTREAM_FAILURE', message: job.error?.code ?? '' }, job }
  }
  const result: AnalysisResult = {
    analysis_id: job.analysis_id, engine_id: job.engine_id, engine_version: job.engine_version, status: job.status,
    prediction: job.prediction, explanation: job.explanation, evidence: job.evidence, execution_trace: job.execution_trace,
    latency_ms: job.latency_ms ?? 0, warnings: job.warnings, provenance: job.provenance,
  }
  return { engine_id: 'smishx-agent', status: job.status, result, job }
}

export function validComparison(value: CompareResponse): boolean {
  if (!object(value) || !Array.isArray(value.engines) || value.engines.length !== 2) return false
  const outcomes = value.engines
  if (!engineIds.every(id => outcomes.filter(item => item.engine_id === id).length === 1)) return false
  if (!outcomes.every(item => item.status === 'error'
    ? object(item.error) && typeof item.error.code === 'string' && typeof item.error.message === 'string'
    : validResult(item.result, item.engine_id) && item.status === item.result.status)) return false
  const success = outcomes.filter(item => item.status !== 'error')
  const expected = success.length === 0 ? 'error' : success.length === 2 && success.every(item => item.status === 'completed') ? 'completed' : 'partial'
  return value.status === expected
}
