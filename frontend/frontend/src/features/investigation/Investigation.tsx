import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { m, useReducedMotion } from 'motion/react'
import { Container } from '../../components/ui/Primitives'
import { Disclosure } from '../../components/motion/Patterns'
import { motionTokens } from '../../lib/motion'
import { engineName } from '../scanner/model'
import { ProvenanceBadge } from '../scanner/Results'
import { clearInvestigation, contextLifetimeMs, readInvestigation } from './context'
import type { InvestigationContext } from './context'
import { evidenceTitle } from './model'
import { investigationCopy } from './copy'
import { langForEngine, langProps, locale } from '../../lib/lang'
import type { Lang } from '../../lib/lang'
import { smishxLabelName } from '../scanner/copy'
import { Trace } from './Trace'
import './investigation.css'

const EvidenceGraph = lazy(() => import('./EvidenceGraph'))

class GraphBoundary extends Component<{ children: ReactNode; onList: () => void; lang: Lang }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <div className="investigation-unavailable"><h3>{investigationCopy[this.props.lang].page.graphFailed}</h3><p>{investigationCopy[this.props.lang].page.graphFailedBody}</p><button type="button" className="button secondary" onClick={this.props.onList}>{investigationCopy[this.props.lang].page.useList}</button></div> : this.props.children
  }
}

export default function Investigation() {
  const location = useLocation()
  const key = typeof location.state?.investigationKey === 'string' ? location.state.investigationKey : undefined
  return <InvestigationSession key={key ?? 'direct'} contextKey={key} />
}

// Which engine each opened handoff belonged to, so the notice after expiry or clearing keeps its language.
// Only the engine ID is remembered, never the SMS or the response.
const openedEngines = new Map<string, string>()

function InvestigationSession({ contextKey }: { contextKey?: string }) {
  const [read, setRead] = useState(() => readInvestigation(contextKey))
  const expiresAt = read.status === 'ready' ? read.context.createdAt + contextLifetimeMs : null
  const [engineId] = useState(() => read.status === 'ready' ? read.context.result.engine_id : openedEngines.get(contextKey ?? ''))
  useEffect(() => {
    if (contextKey && engineId) openedEngines.set(contextKey, engineId)
  }, [contextKey, engineId])
  useEffect(() => {
    const previous = document.title; document.title = 'Investigation | ViGuard'
    return () => { document.title = previous }
  }, [])
  useEffect(() => {
    if (expiresAt === null) return
    const check = () => setRead(readInvestigation(contextKey))
    const timer = window.setTimeout(check, Math.max(0, expiresAt - Date.now()))
    window.addEventListener('focus', check)
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', check) }
  }, [contextKey, expiresAt])
  const lang = langForEngine(read.status === 'ready' ? read.context.result.engine_id : engineId)
  const p = investigationCopy[lang].page
  const empty = investigationCopy[lang].empty
  return <div className="investigation" {...langProps(lang)}><Container>
    <header className="investigation-heading"><div><h1>{p.title}</h1><p>{p.subtitle}</p></div>
      <Link className="investigation-back" to="/scanner" state={read.status === 'ready' ? { scannerResumeKey: read.context.key } : undefined}>{p.back}</Link>
    </header>
    {read.status === 'ready' ? <Workspace context={read.context} onClear={() => { clearInvestigation(); setRead({ status: 'missing' }) }} /> : <div className="investigation-empty" data-testid="investigation-empty">
      <div><h2>{empty[read.status].title}</h2>
        <p>{empty[read.status].body}</p>
        <Link className="button" to="/scanner">{empty.open}</Link></div>
      <div className="investigation-empty-note" data-theme="dark"><h3>{empty.noteTitle}</h3><p>{empty.noteBody}</p><p>{empty.noteEmpty}</p></div>
    </div>}
  </Container></div>
}

function Workspace({ context, onClear }: { context: InvestigationContext; onClear: () => void }) {
  const { result } = context
  const lang = langForEngine(result.engine_id)
  const t = investigationCopy[lang]
  const p = t.page
  const label = result.prediction?.label
  const shownLabel = label && lang === 'en' ? smishxLabelName(label) : label
  const [selected, setSelected] = useState<number | null>(result.evidence.length ? 0 : null)
  const [view, setView] = useState<'graph' | 'list'>(() => matchMedia('(max-width:780px)').matches ? 'list' : 'graph')
  const reduced = useReducedMotion()
  const inspector = useRef<HTMLHeadingElement>(null)
  const item = selected === null ? undefined : result.evidence[selected]
  function select(index: number, focus = false) {
    if (!result.evidence[index]) return
    setSelected(index)
    if (focus) inspector.current?.focus()
  }
  return <>
    <section className="investigation-context" aria-label={p.context}>
      <div className="investigation-case-heading"><div><h2>{engineName(result.engine_id)}</h2><p>{shownLabel ?? p.noPrediction}<span>{result.status === 'partial' ? p.partial : p.complete}</span></p></div>
        <button type="button" className="investigation-text-button" onClick={onClear}>{p.clear}</button></div>
      <ProvenanceBadge provenance={result.provenance} lang={lang} />
      <dl className="investigation-case-metadata"><div><dt>{p.analysisId}</dt><dd>{result.analysis_id || t.notProvided}</dd></div><div><dt>{p.engineVersion}</dt><dd>{result.engine_version || t.notProvided}</dd></div><div><dt>{p.latency}</dt><dd>{result.latency_ms.toLocaleString(locale(lang), { maximumFractionDigits: 2 })} ms</dd></div></dl>
      {context.mode === 'compare' && <p className="investigation-context-note">{p.compareNote(context.analysis.overall === 'partial')}</p>}
      <Disclosure title={p.sms}><p className="investigation-sms" dir="auto">{context.text}</p></Disclosure>
      <p className="investigation-retention">{p.retention}</p>
    </section>
    <div className="investigation-desk" data-theme="dark">
      <section className="investigation-evidence" aria-labelledby="evidence-title"><header className="investigation-evidence-heading"><div><h2 id="evidence-title">{p.evidence}</h2><p>{p.evidenceCount(result.evidence.length)}</p></div>
        {result.evidence.length > 0 && <div role="group" aria-label={p.viewLabel} className="evidence-view-switch"><button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')}>{p.graph}</button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>{p.list}</button></div>}
      </header>
      {result.evidence.length === 0 ? <div className="investigation-unavailable"><h3>{p.noEvidence}</h3><p>{p.noEvidenceBody}</p></div>
        : <><p className="evidence-association-note">{p.association}</p>
          {view === 'graph' ? <GraphBoundary lang={lang} onList={() => setView('list')}><Suspense fallback={<p className="graph-loading">{p.graphLoading}</p>}><EvidenceGraph result={result} selected={selected} onSelect={index => select(index)} /></Suspense></GraphBoundary>
            : <ul className="evidence-list" aria-label={p.listLabel}>{result.evidence.map((evidence, index) => <li key={index}><button type="button" aria-pressed={selected === index} onClick={() => select(index)}><strong>{evidenceTitle(evidence, lang)}</strong><span>{t.evidenceStatus[evidence.status]}</span><small>{p.idLabel} {evidence.id || t.notProvided}</small></button></li>)}</ul>}
          <button type="button" className="investigation-text-button inspector-jump" onClick={() => inspector.current?.focus()}>{p.jump}</button>
        </>}
      </section>
      <aside className="evidence-inspector" aria-labelledby="inspector-title"><h2 id="inspector-title" tabIndex={-1} ref={inspector}>{p.inspector}</h2>
        <p className="inspector-announcer" role="status" aria-live="polite">{item ? p.selected(evidenceTitle(item, lang), t.evidenceStatus[item.status]) : p.noneSelected}</p>
        {item ? <m.div key={selected} data-testid="evidence-inspector-content" initial={reduced ? false : { opacity: .75, x: 4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: motionTokens.easing.out }}>
          <h3>{evidenceTitle(item, lang)}</h3><p className={`evidence-inspector-status ${item.status}`}>{t.evidenceStatus[item.status]}</p>
          <p className="evidence-description">{item.summary ?? p.noDescription}</p>
          {item.fed_to_model != null && <p className={`evidence-fed ${item.fed_to_model ? 'yes' : 'no'}`}>{item.fed_to_model ? p.fed : p.notFed}</p>}
          {item.url && <p className="result-source">{p.urlOnly} <code>{item.url}</code></p>}
          {item.data != null && <pre className="evidence-data" tabIndex={0}>{(JSON.stringify(item.data, null, 2) ?? '').slice(0, 1500)}</pre>}
          <dl><div><dt>{p.evidenceId}</dt><dd>{item.id || t.notProvided}</dd></div><div><dt>{p.source}</dt><dd><bdi>{item.source || t.notProvided}</bdi></dd></div><div><dt>{p.engine}</dt><dd>{engineName(result.engine_id)}</dd></div><div><dt>{p.belongsTo}</dt><dd>{result.analysis_id || p.idMissing}</dd></div></dl>
          <p className="inspector-limits">{p.limits}</p>
        </m.div> : <p className="inspector-empty">{p.inspectorEmpty}</p>}
      </aside>
    </div>
    <Trace result={result} lang={lang} onSelect={index => select(index, true)} />
  </>
}
