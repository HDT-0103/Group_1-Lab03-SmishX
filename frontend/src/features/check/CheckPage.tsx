import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Check, Circle, Info, LoaderCircle, Minus, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import type { ApiError } from '../../lib/api/client'
import { slowAfterMs } from '../scanner/asyncJob'
import type { Progress } from '../scanner/asyncJob'
import { isAsyncEngine } from '../scanner/model'
import type { Outcome } from '../scanner/model'
import { EngineOutcome, ErrorState } from '../scanner/Results'
import { useScanner } from '../scanner/useScanner'
import { checkCopy as t, stepGroups } from './checkCopy'
// The technical block reuses the scanner's result component, so it needs the scanner's styles.
import '../scanner/scanner.css'
import '../scanner/smishx.css'
import './check.css'

type Analysis = ReturnType<typeof useScanner>['analysis']
type Tone = 'danger' | 'safe' | 'unsure'
type StepState = keyof typeof t.progress.state

const stepIcons = { done: Check, current: LoaderCircle, waiting: Circle, problem: X, unchecked: Minus }
const toneIcons = { danger: TriangleAlert, safe: ShieldCheck, unsure: Info }

// Only what the job reports: a step is "done" when the backend reported it completed.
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
  // Without a job there are no reported steps, so only the waiting indicator is shown.
  const states = progress && progress.phase !== 'submitting' ? stepStates(progress) : null
  return <div className="check-card" data-testid="check-progress">
    <h2><span aria-hidden="true" className="check-spinner" />{t.progress.title}</h2>
    <p>{t.progress.wait}</p>
    {progress?.phase === 'pending' && progress.queue_position !== null && progress.queue_position > 1 && <p>{t.progress.queued}</p>}
    {states && <ol className="check-steps">{stepGroups.map((group, index) => {
      const state = states[index]
      const Icon = stepIcons[state]
      return <li key={group.id} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
        <Icon size={28} aria-hidden="true" /><span>{group.label}</span><span className="check-step-state">{t.progress.state[state]}</span>
      </li>
    })}</ol>}
    {slow && <p><strong>{t.progress.slow}</strong></p>}
    <button type="button" className="check-button secondary" onClick={onStop}>{t.stop}</button>
  </div>
}

function failureText(code: ApiError['code']): string {
  if (code === 'NETWORK_ERROR') return t.failed.network
  if (code === 'TIMEOUT' || code === 'UPSTREAM_TIMEOUT' || code === 'RATE_LIMITED' || code === 'QUEUE_FULL' || code === 'DAILY_LIMIT_REACHED') return t.failed.busy
  if (code === 'REQUEST_TOO_LARGE') return t.failed.long
  if (code === 'MODEL_NOT_READY') return t.failed.notReady
  return t.failed.other
}

type View =
  | { kind: 'verdict'; tone: Tone; partial: boolean; recorded: boolean }
  | { kind: 'failed'; title: string; message: string }

function viewFor(analysis: Analysis): View | null {
  if (analysis.status === 'error') return { kind: 'failed', title: t.failedTitle, message: failureText(analysis.code) }
  if (analysis.status === 'cancelled') return { kind: 'failed', title: t.stoppedTitle, message: t.failed.stopped }
  if (analysis.status !== 'done') return null
  const outcome: Outcome = analysis.outcomes[0]
  // A failed run never gets a verdict.
  if (outcome.status === 'error') return { kind: 'failed', title: t.failedTitle, message: !outcome.job ? failureText(outcome.error.code) : outcome.job.error?.code === 'LLM_QUOTA_EXCEEDED' ? t.failed.busy : t.failed.other }
  const { prediction, provenance } = outcome.result
  const partial = outcome.status === 'partial'
  // A partly checked message never gets the all-clear.
  const tone: Tone = prediction?.label === 'phishing_or_spam' ? 'danger' : prediction?.label === 'legitimate' && !partial ? 'safe' : 'unsure'
  return { kind: 'verdict', tone, partial, recorded: provenance?.source === 'recorded' }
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

export default function CheckPage() {
  const scanner = useScanner()
  const { mode, changeMode, analysis, connection, text } = scanner
  // The hook starts on the Vietnamese classifier; this page only uses SmishX with its default model.
  useEffect(() => { if (mode !== 'deep') changeMode('deep') }, [mode, changeMode])
  useEffect(() => { const previous = document.title; document.title = t.pageTitle; return () => { document.title = previous } }, [])
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const [touched, setTouched] = useState(false)
  const pending = analysis.status === 'pending'
  const smishx = connection.engines.find(engine => engine.engine_id === 'smishx-agent')
  const service = connection.status === 'checking' ? t.service.checking : connection.status === 'disconnected' ? t.service.disconnected : !scanner.canRun ? t.service.notReady : null
  const error = !touched || !scanner.validation ? '' : !text.trim() ? t.validation.blank : Array.from(text).length > scanner.max ? t.validation.tooLong : t.validation.unreadable
  const view = viewFor(analysis)
  const dataNotice = smishx?.mode === 'recorded' ? null : noticeFor(smishx?.models?.find(item => item.model_id === scanner.model))
  const outcome = analysis.status === 'done' ? analysis.outcomes[0] : undefined
  const raw = outcome ? outcome.job ?? (outcome.status === 'error' ? null : outcome.result) : null
  const retry = () => {
    if (!scanner.canRun) scanner.refresh()
    else if (scanner.validation) { setTouched(true); input.current?.focus() }
    else void scanner.run()
  }

  return <div className="check" lang="en" data-testid="check-page">
    <header><h1>{t.title}</h1><p id={`${id}-intro`}>{t.intro}</p></header>
    <form noValidate onSubmit={event => {
      event.preventDefault()
      if (pending || !scanner.canRun) return
      setTouched(true)
      if (scanner.validation) { input.current?.focus(); return }
      void scanner.run()
    }}>
      <label htmlFor={id}>{t.label}</label>
      <textarea ref={input} id={id} name="sms" required autoComplete="off" spellCheck={false} dir="auto"
        value={text} aria-invalid={error !== ''} aria-describedby={`${id}-intro ${id}-privacy${error ? ` ${id}-error` : ''}`}
        onChange={event => scanner.changeText(event.target.value)} />
      <p className="check-error" id={`${id}-error`} aria-live="polite">{error}</p>
      <button type="submit" className="check-button" aria-disabled={pending || !scanner.canRun}>{t.check}</button>
      <p id={`${id}-privacy`}>{smishx?.mode === 'recorded' ? t.recordedOnly : t.privacy}{dataNotice && <> <span data-testid="check-data-notice">{dataNotice}</span></>}</p>
    </form>
    {service && !pending && !view && <div className="check-card" data-testid="check-service">
      <p>{service}</p>
      {connection.status !== 'checking' && <button type="button" className="check-button secondary" onClick={scanner.refresh}>{t.retry}</button>}
    </div>}
    <p className="check-announcer" role="status" aria-live="polite">{view ? view.kind === 'verdict' ? t.verdict[view.tone] : `${view.title}. ${view.message}` : pending ? t.progress.title : ''}</p>
    {analysis.status === 'pending' && <Pending progress={analysis.progress?.[0]} local={smishx?.models?.find(item => item.model_id === analysis.progress?.[0]?.model)?.kind === 'local'} onStop={scanner.cancel} />}
    {view && <section className="check-result" aria-labelledby={`${id}-verdict`}>
      {view.kind === 'verdict' ? <>
        <div className="check-verdict" data-testid="check-verdict" data-tone={view.tone}>
          <h2 id={`${id}-verdict`}><ToneIcon tone={view.tone} /><span>{t.verdict[view.tone]}</span></h2>
          {view.partial && <p>{t.partial}</p>}
          {view.recorded && <p data-testid="check-recorded">{t.recorded}</p>}
        </div>
        <h3>{t.adviceTitle}</h3>
        <p className="check-advice-source" data-testid="check-advice-source">{t.adviceSource}</p>
        <ul data-testid="check-advice">{t.advice[view.tone].map(item => <li key={item}>{item}</li>)}</ul>
      </> : <div className="check-card" data-testid="check-failed">
        <h2 id={`${id}-verdict`}>{view.title}</h2>
        <p>{view.message}</p>
        <button type="button" className="check-button" onClick={retry}>{t.retry}</button>
      </div>}
      {(outcome || analysis.status === 'error') && <details className="check-technical" data-testid="check-technical">
        <summary>{t.technical.title}</summary>
        {outcome && outcome.status !== 'error' && outcome.result.explanation && <p data-testid="check-by-model">{t.technical.byModel}</p>}
        <div className="scanner">
          {outcome ? <EngineOutcome outcome={outcome} engine={smishx} />
            : analysis.status === 'error' && <ErrorState code={analysis.code} retryAfterS={analysis.retryAfterS} smishxBackend={isAsyncEngine(smishx)} recordedMiss={smishx?.mode === 'recorded'} />}
        </div>
        {raw && <details className="check-raw"><summary>{t.technical.raw}</summary><pre tabIndex={0} data-testid="check-raw">{JSON.stringify(raw, null, 2)}</pre></details>}
        <Link to="/scanner">{t.technical.scanner}</Link>
      </details>}
      <button type="button" className="check-button secondary" onClick={() => { scanner.changeText(''); setTouched(false); input.current?.focus() }}>{t.again}</button>
    </section>}
  </div>
}

function ToneIcon({ tone }: { tone: Tone }) {
  const Icon = toneIcons[tone]
  return <Icon size={44} aria-hidden="true" />
}
