import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Check, Circle, History, Info, LoaderCircle, Minus, Radio, TriangleAlert, X } from 'lucide-react'
import type { ApiError } from '../../lib/api/client'
import { slowAfterMs } from './asyncJob'
import type { Progress } from './asyncJob'
import type { Outcome } from './model'
import { checkCopy as t, stepGroups } from './checkCopy'
import { resultsCopy } from './copy'
import { useScanner } from './useScanner'
import './check.css'

type Scanner = ReturnType<typeof useScanner>
type Tone = 'danger' | 'safe' | 'unsure' | 'failed'
type StepState = keyof typeof t.progress.state

const stepIcons = { done: Check, current: LoaderCircle, waiting: Circle, problem: X, unchecked: Minus }
const sourceIcons = { live: Radio, recorded: History }
const toneIcons = { danger: TriangleAlert, safe: Check, unsure: Info, failed: Info }

// Only what the job reports: a step is ticked when the backend reported it completed.
function stepStates(progress: Progress): StepState[] {
  const trace = progress.trace ?? []
  const reached = stepGroups.map(group => group.steps.includes(progress.current_step ?? '') || trace.some(item => group.steps.includes(item.name)))
  return stepGroups.map((group, index) => {
    if (group.steps.includes(progress.current_step ?? '')) return 'current'
    const entries = trace.filter(item => group.steps.includes(item.name))
    if (entries.some(item => item.status === 'completed')) return 'done'
    if (entries.some(item => item.status !== 'skipped')) return 'problem'
    return entries.length || reached.slice(index + 1).some(Boolean) ? 'unchecked' : 'waiting'
  })
}

function Pending({ progress, local, onStop }: { progress?: Progress; local: boolean; onStop: () => void }) {
  const [started] = useState(() => Date.now())
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), Math.max(0, slowAfterMs[local ? 'local' : 'api'] - (Date.now() - started)))
    return () => clearTimeout(timer)
  }, [local, started])
  const states = progress ? stepStates(progress) : null
  return <div className="simple-card" data-testid="simple-progress">
    <h2><span aria-hidden="true" className="simple-spinner" />{t.progress.title}</h2>
    {progress?.phase === 'pending' && progress.queue_position !== null && progress.queue_position > 1 && <p>{t.progress.queued}</p>}
    {states && <ol className="simple-steps">{stepGroups.map((group, index) => {
      const state = states[index]
      const Icon = stepIcons[state]
      return <li key={group.id} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
        <Icon size={28} aria-hidden="true" /><span className="simple-step-name">{group.label}</span><span className="simple-step-state">{t.progress.state[state]}</span>
      </li>
    })}</ol>}
    <p>{t.progress.note}</p>
    {slow && <p><strong>{t.progress.slow}</strong></p>}
    <button type="button" className="simple-button secondary" onClick={onStop}>{t.stop}</button>
  </div>
}

// The reason is the model's own short reason (first two sentences); otherwise a sentence built only
// from fields the response carries.
function reasonFor(outcome: Extract<Outcome, { status: 'completed' | 'partial' }>, tone: 'danger' | 'safe' | 'unsure'): string {
  const { prediction, explanation } = outcome.result
  const brief = explanation?.brief_reason?.trim()
  if (brief) return brief.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ')
  if (tone === 'danger' && prediction?.brand_impersonated) return t.reason.brand(prediction.brand_impersonated)
  if (tone === 'danger' && prediction?.urls?.length) return t.reason.link
  return t.reason[tone]
}

function failureText(code: ApiError['code']): string {
  if (code === 'NETWORK_ERROR') return t.failed.network
  if (code === 'TIMEOUT' || code === 'UPSTREAM_TIMEOUT' || code === 'RATE_LIMITED' || code === 'QUEUE_FULL' || code === 'DAILY_LIMIT_REACHED') return t.failed.busy
  if (code === 'REQUEST_TOO_LARGE') return t.failed.long
  if (code === 'MODEL_NOT_READY') return t.service.notReady
  return t.failed.other
}

// Shown only when the model's own data notice says so. The provider's name comes from its id
// ("google-ai-studio" reads as "Google").
function noticeFor(model: { provider: string; data_notice: string | null } | undefined): string | null {
  const notice = model?.data_notice
  if (!model || !notice || !/free tier|may use (your )?inputs/i.test(notice)) return null
  const first = model.provider.split(/[-_ ]/)[0]
  const name = first.charAt(0).toUpperCase() + first.slice(1)
  return /free tier/i.test(notice) ? t.freeTier(name) : t.inputsUsed(name)
}

type View = { tone: Tone; title: string; reason: string; advice: string[]; partial?: boolean; source?: 'live' | 'recorded' }

function viewFor(analysis: Scanner['analysis']): View | null {
  const failed = (reason: string): View => ({ tone: 'failed', title: t.verdict.failed, reason, advice: t.advice.unsure })
  if (analysis.status === 'error') return failed(failureText(analysis.code))
  if (analysis.status === 'cancelled') return { tone: 'failed', title: t.verdict.stopped, reason: t.stopped, advice: t.advice.unsure }
  if (analysis.status !== 'done') return null
  const outcome = analysis.outcomes[0]
  if (outcome.status === 'error') return { ...failed(outcome.job ? t.failed.other : failureText(outcome.error.code)), source: outcome.job?.provenance?.source }
  const label = outcome.result.prediction?.label
  const partial = outcome.status === 'partial'
  // A partly checked message never gets the all-clear.
  const tone = label === 'phishing_or_spam' ? 'danger' : label === 'legitimate' && !partial ? 'safe' : 'unsure'
  return { tone, title: t.verdict[tone], reason: reasonFor(outcome, tone), advice: t.advice[tone], partial, source: outcome.result.provenance?.source }
}

export default function CheckPage() {
  const scanner = useScanner()
  const { mode, changeMode } = scanner
  // The hook starts on the Vietnamese classifier; this page only uses SmishX with its default model.
  useEffect(() => { if (mode !== 'deep') changeMode('deep') }, [mode, changeMode])
  useEffect(() => { const previous = document.title; document.title = t.pageTitle; return () => { document.title = previous } }, [])
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const [touched, setTouched] = useState(false)
  const { analysis, connection, text } = scanner
  const pending = analysis.status === 'pending'
  const smishx = connection.engines.find(engine => engine.engine_id === 'smishx-agent')
  const service = connection.status === 'checking' ? t.service.checking : connection.status === 'disconnected' ? t.service.disconnected : !scanner.canRun ? t.service.notReady : null
  const error = !touched || !scanner.validation ? '' : !text.trim() ? t.validation.blank : Array.from(text).length > scanner.max ? t.validation.tooLong : t.validation.unreadable
  const view = viewFor(analysis)
  const Icon = toneIcons[view?.tone ?? 'failed']
  const SourceIcon = sourceIcons[view?.source ?? 'live']
  const dataNotice = smishx?.mode === 'recorded' ? null : noticeFor(smishx?.models?.find(item => item.model_id === scanner.model))

  return <div className="simple section-space" lang="en" data-testid="check-page">
    <header><h1>{t.title}</h1><p>{t.subtitle}</p></header>
    <form noValidate onSubmit={event => {
      event.preventDefault()
      if (pending || !scanner.canRun) return
      setTouched(true)
      if (scanner.validation) { input.current?.focus(); return }
      void scanner.run()
    }}>
      <label htmlFor={id}>{t.label}</label>
      <textarea ref={input} id={id} name="sms" required autoComplete="off" spellCheck={false} dir="auto" placeholder={t.placeholder}
        value={text} aria-invalid={error !== ''} aria-describedby={`${id}-privacy${dataNotice ? ` ${id}-notice` : ''}${error ? ` ${id}-error` : ''}`}
        onChange={event => scanner.changeText(event.target.value)} />
      <p className="simple-error" id={`${id}-error`} aria-live="polite">{error}</p>
      <p id={`${id}-privacy`}>{smishx?.mode === 'recorded' ? t.recordedOnly : t.privacy}</p>
      {dataNotice && <p id={`${id}-notice`} data-testid="check-data-notice">{dataNotice}</p>}
      <button type="submit" className="simple-button" aria-disabled={pending || !scanner.canRun}>{t.check}</button>
    </form>
    {service && !pending && <div className="simple-card" data-testid="simple-service">
      <p>{service}</p>
      {connection.status !== 'checking' && <button type="button" className="simple-button secondary" onClick={scanner.refresh}>{t.retry}</button>}
    </div>}
    <p className="simple-announcer" role="status" aria-live="polite">{view ? `${view.title}. ${view.reason}` : pending ? t.progress.title : ''}</p>
    {analysis.status === 'pending' && <Pending progress={analysis.progress?.[0]} local={smishx?.models?.find(item => item.model_id === analysis.progress?.[0]?.model)?.kind === 'local'} onStop={scanner.cancel} />}
    {view && <section className="simple-result" aria-labelledby={`${id}-verdict`}>
      <div className="simple-verdict" data-testid="simple-verdict" data-tone={view.tone}>
        <h2 id={`${id}-verdict`}><Icon size={44} aria-hidden="true" /><span>{view.title}</span></h2>
        <p data-testid="simple-reason"><strong>{t.why}</strong> <bdi>{view.reason}</bdi></p>
        {view.partial && <p>{t.partial}</p>}
      </div>
      <h3>{t.adviceTitle}</h3>
      <ul data-testid="simple-advice">{view.advice.map(item => <li key={item}>{item}</li>)}</ul>
      {view.source && <div className="simple-source">
        <p data-testid="simple-source">{t.source[view.source]}</p>
        <p className="simple-source-label" data-testid="simple-source-label" data-source={view.source}><SourceIcon size={24} aria-hidden="true" />{resultsCopy.en.provenance[view.source]}</p>
      </div>}
      <button type="button" className="simple-button secondary" onClick={() => { scanner.changeText(''); setTouched(false); input.current?.focus() }}>{t.again}</button>
    </section>}
    <Link className="simple-link" to="/scanner">{t.technical}</Link>
  </div>
}
