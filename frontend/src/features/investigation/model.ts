import type { AnalysisResult } from '../../lib/api/client'

export type Evidence = AnalysisResult['evidence'][number]
export const evidenceStatus: Record<Evidence['status'], string> = { available: 'Có dữ liệu', unavailable: 'Chưa có dữ liệu', error: 'Lỗi thu thập' }
export const stepStatus: Record<AnalysisResult['execution_trace'][number]['status'], string> = { completed: 'Hoàn tất', failed: 'Thất bại', skipped: 'Đã bỏ qua', timeout: 'Quá thời gian' }
export const evidenceTitle = (item: Evidence) => item.kind.trim() || 'Loại chưa được cung cấp'

export function evidenceMatches(items: Evidence[], id: string): number[] {
  return items.flatMap((item, index) => item.id === id ? [index] : [])
}

export function evidenceLayout(count: number) {
  // Positions depend only on response order, never on inferred semantics or importance.
  // A shared column keeps association edges from passing through other evidence nodes.
  return Array.from({ length: count }, (_, index) => ({ x: 320, y: index * 152 }))
}
