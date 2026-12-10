import { Component, lazy, Suspense, useState } from 'react'
import type { ReactNode } from 'react'
import { researchCopy } from './copy'
import { langProps } from '../../lib/lang'
import type { Lang } from '../../lib/lang'

export type ChartData = { kind: 'bars'; labels: string[]; values: number[]; unit: string; integer?: boolean; maximum?: number }
  | { kind: 'matrix'; labels: string[]; counts: number[][] }
const Charts = lazy(() => import('./Charts'))
class ChartBoundary extends Component<{ children: ReactNode; message: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <p role="status">{this.props.message}</p> : this.props.children }
}
export function ChartPanel({ data, title, lang = 'vi' }: { data: ChartData; title: string; lang?: Lang }) {
  const [open, setOpen] = useState(false)
  const t = researchCopy[lang].chart
  return <div className="research-chart-panel" {...langProps(lang)}>
    <button type="button" className="research-action" aria-label={`${open ? t.hide : t.show}: ${title}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? t.hide : t.show}</button>
    {open && <ChartBoundary message={t.failed}><Suspense fallback={<p role="status" className="research-chart-loading">{t.loading}</p>}><Charts data={data} title={title} lang={lang} /></Suspense></ChartBoundary>}
  </div>
}
