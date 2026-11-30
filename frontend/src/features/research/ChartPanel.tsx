import { Component, lazy, Suspense, useState } from 'react'
import type { ReactNode } from 'react'

export type ChartData = { kind: 'bars'; labels: string[]; values: number[]; unit: string; maximum?: number }
  | { kind: 'matrix'; labels: string[]; counts: number[][] }
const Charts = lazy(() => import('./Charts'))
class ChartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <p role="status">Chưa tải được biểu đồ. Bảng dữ liệu vẫn có đầy đủ bên dưới.</p> : this.props.children }
}
export function ChartPanel({ data, title }: { data: ChartData; title: string }) {
  const [open, setOpen] = useState(false)
  return <div className="research-chart-panel">
    <button type="button" className="research-action" aria-label={`${open ? 'Ẩn biểu đồ' : 'Hiển thị biểu đồ'}: ${title}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? 'Ẩn biểu đồ' : 'Hiển thị biểu đồ'}</button>
    {open && <ChartBoundary><Suspense fallback={<p role="status" className="research-chart-loading">Đang tải biểu đồ… Bảng dữ liệu vẫn đọc được.</p>}><Charts data={data} title={title} /></Suspense></ChartBoundary>}
  </div>
}
