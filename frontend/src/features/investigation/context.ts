import type { AnalysisResult } from '../../lib/api/client'
import { idsForMode, validComparison, validResult, validateMessage } from '../scanner/model'
import type { Mode, Outcome } from '../scanner/model'

export const contextLifetimeMs = 15 * 60 * 1000
export type CompletedAnalysis = { status: 'done'; overall: 'completed' | 'partial' | 'error'; outcomes: Outcome[] }
export interface InvestigationContext {
  key: string
  createdAt: number
  text: string
  mode: Mode
  analysis: CompletedAnalysis
  result: AnalysisResult
}
export type ContextRead = { status: 'ready'; context: InvestigationContext } | { status: 'missing' | 'expired' | 'stale' }

// One tab-local handoff, never serialized to a URL, history, storage, or backend.
let current: InvestigationContext | null = null
let expires: number | undefined
let expiredKey: string | null = null

export function clearInvestigation() {
  if (expires !== undefined) window.clearTimeout(expires)
  expires = undefined
  current = null
  expiredKey = null
}

export function readInvestigation(key: unknown): ContextRead {
  if (typeof key !== 'string' || !key) return { status: 'missing' }
  if (!current) return { status: key === expiredKey ? 'expired' : 'missing' }
  if (key !== current.key) return { status: 'stale' }
  const age = Date.now() - current.createdAt
  if (age < 0 || age >= contextLifetimeMs) {
    clearInvestigation()
    expiredKey = key
    return { status: 'expired' }
  }
  return { status: 'ready', context: structuredClone(current) }
}

export function prepareInvestigation(text: string, mode: Mode, analysis: CompletedAnalysis, engineId: string): string | null {
  if (!['quick', 'deep', 'compare'].includes(mode)) return null
  if (validateMessage(text, 5000) || !idsForMode(mode).includes(engineId as 'viguard-ml' | 'smishx-agent')) return null
  if (mode === 'compare') {
    if (!validComparison({ status: analysis.overall, engines: analysis.outcomes })) return null
  } else if (analysis.outcomes.length !== 1 || analysis.outcomes[0].engine_id !== engineId) return null
  const outcome = analysis.outcomes.find(item => item.engine_id === engineId)
  if (!outcome || outcome.status === 'error' || !validResult(outcome.result, engineId)) return null
  if (outcome.status !== outcome.result.status || (mode !== 'compare' && analysis.overall !== outcome.status)) return null
  clearInvestigation()
  const key = crypto.randomUUID()
  current = structuredClone({ key, createdAt: Date.now(), text, mode, analysis, result: outcome.result })
  // Only the non-sensitive nonce remains as an expiry marker; the response/SMS are discarded.
  expires = window.setTimeout(() => {
    if (current?.key === key) { clearInvestigation(); expiredKey = key }
  }, contextLifetimeMs)
  return key
}
