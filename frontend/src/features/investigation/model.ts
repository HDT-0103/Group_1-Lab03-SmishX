import type { AnalysisResult } from '../../lib/api/client'

export type Evidence = AnalysisResult['evidence'][number]
export const evidenceStatus: Record<Evidence['status'], string> = { available: 'Có dữ liệu', unavailable: 'Chưa có dữ liệu', error: 'Lỗi thu thập' }
export const stepStatus: Record<AnalysisResult['execution_trace'][number]['status'], string> = { completed: 'Hoàn tất', failed: 'Thất bại', skipped: 'Đã bỏ qua', timeout: 'Quá thời gian' }
// Glosses for step names and reasons the current engine sends. Unknown values are shown as received.
const stepTitles: Record<string, string> = {
  extract_urls_brands: 'Trích URL và tên thương hiệu',
  redirect_chain: 'Theo chuỗi chuyển hướng',
  page_text: 'Đọc nội dung trang',
  domain_info: 'Tra thông tin tên miền (WHOIS)',
  screenshot_capture: 'Chụp ảnh trang',
  page_summary: 'Tóm tắt nội dung trang',
  screenshot_description: 'Mô tả ảnh chụp trang',
  brand_search: 'Tìm tên miền chính thức của thương hiệu',
  final_decision: 'Đưa ra phán quyết',
  user_explanation: 'Viết giải thích cho người dùng',
}
export const stepTitle = (name: string) => Object.hasOwn(stepTitles, name) ? stepTitles[name] : null
const reasons: [RegExp, string][] = [
  [/blocked by SSRF policy/i, 'Bị chặn để bảo vệ hệ thống: địa chỉ không công khai hoặc không hợp lệ.'],
  [/DNS resolution failed/i, 'Tên miền không phân giải được.'],
  [/skipped \(no key\)/i, 'Chưa cấu hình khóa API cho công cụ này.'],
  [/timed out|^timeout$/i, 'Quá thời gian chờ.'],
]
export const reasonGloss = (summary: string) => reasons.find(([pattern]) => pattern.test(summary))?.[1] ?? null
export const evidenceTitle = (item: Evidence) => item.kind.trim() || 'Loại chưa được cung cấp'

export function evidenceMatches(items: Evidence[], id: string): number[] {
  return items.flatMap((item, index) => item.id === id ? [index] : [])
}

export function evidenceLayout(count: number) {
  // Positions depend only on response order, never on inferred semantics or importance.
  // A shared column keeps association edges from passing through other evidence nodes.
  return Array.from({ length: count }, (_, index) => ({ x: 320, y: index * 152 }))
}
