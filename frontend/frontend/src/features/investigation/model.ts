import type { AnalysisResult } from '../../lib/api/client'
import { investigationCopy } from './copy'
import type { Lang } from '../../lib/lang'

export type Evidence = AnalysisResult['evidence'][number]

// Glosses for step names and reasons the current engine sends. Unknown values are shown as received.
export const stepTitle = (name: string, lang: Lang = 'vi') => Object.hasOwn(investigationCopy[lang].stepTitles, name) ? investigationCopy[lang].stepTitles[name] : null
const reasonPatterns = [/blocked by SSRF policy/i, /DNS resolution failed/i, /skipped \(no key\)/i, /timed out|^timeout$/i]
export const reasonGloss = (summary: string, lang: Lang = 'vi') => {
  const index = reasonPatterns.findIndex(pattern => pattern.test(summary))
  return index < 0 ? null : investigationCopy[lang].reasons[index]
}
export const evidenceTitle = (item: Evidence, lang: Lang = 'vi') => item.kind.trim() || investigationCopy[lang].noKind

export function evidenceMatches(items: Evidence[], id: string): number[] {
  return items.flatMap((item, index) => item.id === id ? [index] : [])
}

export function evidenceLayout(count: number) {
  // Positions depend only on response order, never on inferred semantics or importance.
  // A shared column keeps association edges from passing through other evidence nodes.
  return Array.from({ length: count }, (_, index) => ({ x: 320, y: index * 152 }))
}
