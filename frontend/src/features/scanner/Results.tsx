import { m, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Check, CircleAlert, CircleDashed, Clock, Diamond, Info, LoaderCircle, Minus, TriangleAlert, X } from 'lucide-react'
import { Disclosure } from '../../components/motion/Patterns'
import { motionTokens } from '../../lib/motion'
import type { AnalysisResult, ApiError, AsyncAnalysis, EngineInfo } from '../../lib/api/client'
import { engineName, isAsyncEngine } from './model'
import type { Outcome } from './model'
import type { Progress } from './asyncJob'
import { langForEngine, langProps, locale } from '../../lib/lang'
import type { Lang } from '../../lib/lang'
import { engineStateLabel, plainCopy, resultsCopy, smishxLabelName } from './copy'

function retryText(lang: Lang, seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined) return null
  return resultsCopy[lang].retry(seconds)
}

const stepName = (lang: Lang, step: string) => Object.hasOwn(resultsCopy[lang].stepNames, step) ? resultsCopy[lang].stepNames[step] : undefined

// Codes the web client raises itself; everything else is the error code the API returned.
const clientCodes: string[] = ['NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'INVALID_RESPONSE']

// Red is reserved for a phishing verdict: a failed run is "caution", an absent engine or result is "neutral".
const neutralCodes: string[] = ['MODEL_NOT_READY', 'NOT_FOUND', 'CANCELLED']

const stepIcons = { completed: Check, failed: X, skipped: Minus, timeout: Clock, current: LoaderCircle, unreported: CircleDashed }
function StepStatus({ state, label, base = 'trace-status' }: { state: keyof typeof stepIcons; label: string; base?: 'trace-status' | 'plain-status' }) {
  const Icon = stepIcons[state]
  return <span className={`${base} ${state}`}><Icon size={14} aria-hidden="true" />{label}</span>
}

// `lang` is the language of the engine whose message this is; shared/top-level errors stay Vietnamese.
export function ErrorState({ code, recordedMiss = false, smishxBackend = false, retryAfterS, lang = 'vi' }: { code: ApiError['code']; recordedMiss?: boolean; smishxBackend?: boolean; retryAfterS?: number | null; lang?: Lang }) {
  const t = resultsCopy[lang]
  const copy = code === 'MODEL_NOT_READY' && recordedMiss ? t.recordedMiss : code === 'MODEL_NOT_READY' && smishxBackend ? t.backendOffline : code === 'NOT_FOUND' && smishxBackend ? t.expired : t.errors[code] ?? t.errors.INVALID_RESPONSE
  const retry = retryText(lang, retryAfterS)
  const tone = neutralCodes.includes(code) ? 'neutral' : 'caution'
  const Icon = tone === 'neutral' ? Info : TriangleAlert
  return <div className="scanner-message scanner-error" data-tone={tone} {...langProps(lang)}><Icon size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>{retry && <p data-testid="retry-after">{retry}</p>}
    {!clientCodes.includes(code) && <p className="result-source" data-testid="error-code">{t.errorCode} <code>{code}</code></p>}</div></div>
}

// Live state of a SmishX job while it is queued or running.
export function JobProgress({ progress, slowAfterMs }: { progress: Progress; slowAfterMs: number }) {
  const t = resultsCopy.en.progress
  const step = progress.current_step
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(timer) }, [])
  const slow = now - progress.startedAt >= slowAfterMs
  return <article className="scanner-pending job-progress" data-testid="job-progress" data-phase={progress.phase} lang="en">
    <progress aria-label={t.aria} />
    <h3>{engineName(progress.engine_id)}{progress.model && <span className="job-model"> · <bdi>{progress.model}</bdi></span>}</h3>
    <div aria-live="polite">
      {progress.phase === 'submitting' && <p data-testid="job-phase">{t.submitting}</p>}
      {progress.phase === 'pending' && <p data-testid="job-phase">{t.queued(progress.queue_position)}</p>}
      {progress.phase === 'running' && <p data-testid="job-phase">{t.running(step ? stepName('en', step) ?? <bdi>{step}</bdi> : null)}</p>}
    </div>
    <p className="job-elapsed" data-testid="job-elapsed">{t.elapsed(Math.max(0, Math.floor((now - progress.startedAt) / 1000)))}</p>
    {progress.phase !== 'submitting' && <JobSteps trace={progress.trace ?? []} current={step} />}
    {slow && <p className="job-slow" data-testid="job-slow"><Clock size={16} aria-hidden="true" /><span>{t.slow(Math.round(slowAfterMs / 60_000))}</span></p>}
    <p className="job-note">{t.note}</p>
  </article>
}

// Only names, statuses and timings the job reports. The contract has no step plan, so the other known
// steps are listed as "not reported", never as something that will run.
function JobSteps({ trace, current }: { trace: AnalysisResult['execution_trace']; current: string | null }) {
  const t = resultsCopy.en
  const label = (name: string) => stepName('en', name) ?? <bdi>{name}</bdi>
  const unreported = Object.keys(t.stepNames).filter(name => name !== current && !trace.some(item => item.name === name))
  return <div className="job-steps" data-testid="job-steps">
    <h4>{t.progress.stepsTitle}</h4>
    <ol>
      {trace.map((item, index) => <li key={index} data-state={item.status}>
        <StepStatus state={item.status} label={t.traceStatus[item.status]} />
        <strong>{label(item.name)}</strong>
        {item.latency_ms !== null && <span className="result-source"> · {Math.round(item.latency_ms).toLocaleString(locale('en'))} ms</span>}
      </li>)}
      {current && <li data-state="current" aria-current="step"><StepStatus state="current" label={t.progress.stepRunning} /><strong>{label(current)}</strong></li>}
      {unreported.map(name => <li key={name} data-state="unreported"><StepStatus state="unreported" label={t.progress.stepUnreported} /><span>{t.stepNames[name]}</span></li>)}
    </ol>
    <p className="job-note">{t.progress.stepsNote}</p>
  </div>
}

function dataText(data: unknown): string {
  const text = JSON.stringify(data, null, 2) ?? ''
  return text.length > 1500 ? `${text.slice(0, 1500)}…` : text
}

const fieldNames = ['urls', 'brands', 'hops', 'final_url', 'registrar', 'creation_date', 'expiration_date', 'age_days', 'brand', 'top_domains'] as const

// Only fields the response actually carries, with the expected type; anything else stays in the raw JSON.
function fieldValue(value: unknown): string | null {
  if (typeof value === 'string') return value || null
  if (typeof value === 'number') return String(value)
  if (!Array.isArray(value) || !value.length) return null
  const parts = value.map(item => typeof item === 'string' ? item
    : typeof item === 'object' && item !== null && 'host' in item && typeof item.host === 'string'
      ? `${item.host}${'status' in item && typeof item.status === 'number' ? ` (${item.status})` : ''}` : null)
  return parts.every(part => part !== null) ? parts.join(', ') : null
}

// Every backend string is rendered as plain text. URLs are never turned into links.
function RichEvidence({ items, lang }: { items: AnalysisResult['evidence']; lang: Lang }) {
  const t = resultsCopy[lang]
  return <ul className="result-evidence rich" data-testid="evidence-list">{items.map((item, index) => {
    const data = item.data as Record<string, unknown> | null | undefined
    const rows = data ? fieldNames.flatMap(name => { const value = fieldValue(data[name]); return value === null ? [] : [[name, value] as const] }) : []
    const Icon = item.status === 'available' ? Check : item.status === 'error' ? TriangleAlert : Minus
    return <li key={index}>
      <div className="evidence-head"><strong>{item.kind}</strong><span className={`evidence-status ${item.status}`}><Icon size={14} aria-hidden="true" />{t.evidenceStatus[item.status]}</span>
        {item.fed_to_model != null && <span className={`evidence-fed ${item.fed_to_model ? 'yes' : 'no'}`}>{item.fed_to_model ? t.evidence.fed : t.evidence.notFed}</span>}</div>
      <p>{item.summary ?? t.evidence.noSummary}</p>
      <p className="result-source">{t.evidence.source} <bdi>{item.source}</bdi>{item.url && <> · {t.evidence.urlDisplayOnly} <code>{item.url}</code></>}</p>
      {rows.length > 0 && <dl className="evidence-fields">{rows.map(([name, value]) => <div key={name}><dt>{t.fields[name]}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>}
      {item.data != null && <details className="evidence-raw"><summary>{t.rawData}</summary><pre className="evidence-data" tabIndex={0}>{dataText(item.data)}</pre></details>}
    </li>
  })}</ul>
}

function TraceList({ steps, lang }: { steps: AnalysisResult['execution_trace']; lang: Lang }) {
  const t = resultsCopy[lang]
  return <ol className="result-trace" data-testid="trace-list">{steps.map((step, index) => <li key={index} className={`trace-${step.status}`}>
    <StepStatus state={step.status} label={t.traceStatus[step.status]} />
    <strong>{stepName(lang, step.name) ?? <bdi>{step.name}</bdi>}</strong>
    <span className="result-source"> · <bdi>{step.source}</bdi>{step.latency_ms !== null && ` · ${Math.round(step.latency_ms).toLocaleString(locale(lang))} ms`}</span>
    {step.summary && <p>{step.summary}</p>}
  </li>)}</ol>
}

function Deviations({ provenance, lang }: { provenance: NonNullable<AnalysisResult['provenance']>; lang: Lang }) {
  const items = provenance.deviations ?? []
  if (!items.length) return null
  return <details className="provenance-deviations"><summary>{resultsCopy[lang].deviations(items.length)}</summary><ul>{items.map((item, index) => <li key={index}><bdi>{item}</bdi></li>)}</ul></details>
}

// `noticeShownFor` is the model whose data notice the picker already displays, so it is not repeated here.
function JobError({ job, engine, noticeShownFor }: { job: AsyncAnalysis; engine?: EngineInfo; noticeShownFor?: string }) {
  const t = resultsCopy.en
  const code = job.error?.code ?? 'INTERNAL'
  const copy = Object.hasOwn(t.jobErrors, code) ? t.jobErrors[code] : t.jobErrors.INTERNAL
  const model = engine?.models?.find(item => item.model_id === job.model)
  return <article className="engine-result" data-testid="result-smishx-agent" data-job-status="error" lang="en">
    <h3 className="result-engine-name">{engineName('smishx-agent')}</h3>
    <div className="scanner-message scanner-error" data-tone="caution"><TriangleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>
      <p className="result-source">{t.jobError.code} <code>{code}</code> · {t.jobError.model} <bdi>{job.model}</bdi></p></div></div>
    <p className="result-missing" data-testid="no-decision">{t.jobError.noDecision}</p>
    <ProvenanceBadge provenance={job.provenance} lang="en" />
    {model?.data_notice && model.model_id !== noticeShownFor && <p className="result-data-notice" data-testid="data-notice"><bdi>{model.data_notice}</bdi></p>}
    {job.warnings.length > 0 && <div className="result-warnings"><h4>{t.jobError.warnings}</h4><ul>{job.warnings.map((warning, index) => <li key={index}><bdi>{warning}</bdi></li>)}</ul></div>}
    {job.evidence.length > 0 ? <Disclosure title={t.jobError.evidenceTitle(job.evidence.length)}><RichEvidence items={job.evidence} lang="en" /></Disclosure> : <p className="result-missing">{t.jobError.noEvidence}</p>}
    {job.execution_trace.length > 0 && <Disclosure title={t.traceTitle(job.execution_trace.length)}><TraceList steps={job.execution_trace} lang="en" /></Disclosure>}
    <Disclosure title={t.outcome.details}><dl className="result-metadata">
      <div><dt>{t.outcome.engineVersion}</dt><dd>{job.engine_version}</dd></div>
      <div><dt>{t.outcome.analysisId}</dt><dd>{job.analysis_id}</dd></div>
      {job.latency_ms !== null && <div><dt>{t.outcome.latency}</dt><dd>{job.latency_ms.toLocaleString(locale('en'), { maximumFractionDigits: 2 })} ms</dd></div>}
    </dl></Disclosure>
  </article>
}

export function ProvenanceBadge({ provenance, lang = 'vi' }: { provenance: AnalysisResult['provenance']; lang?: Lang }) {
  if (!provenance) return null
  const t = resultsCopy[lang].provenance
  const when = provenance.run_at && !Number.isNaN(Date.parse(provenance.run_at)) ? new Date(provenance.run_at).toLocaleString(locale(lang), { dateStyle: 'short', timeStyle: 'short' }) : provenance.run_at
  const recorded = provenance.source === 'recorded'
  return <div className="result-provenance" data-testid="provenance" data-source={provenance.source}>
    <p className="provenance-run"><span className={`provenance-badge ${provenance.source}`}>{recorded ? t.recorded : t.live}</span>
      <span className="provenance-detail">{recorded ? t.replay(provenance.model, when) : t.run(provenance.model, when)}</span></p>
    {recorded && <p>{t.recordedNote}</p>}
    {!provenance.comparable_to_paper && <p className="provenance-warning">{lang === 'en' && <TriangleAlert size={14} aria-hidden="true" />}{t.notComparable}</p>}
    {provenance.provider && <p className="provenance-provider">{t.provider} <bdi>{provenance.provider}</bdi></p>}
    <Deviations provenance={provenance} lang={lang} />
  </div>
}

// Written from the structured mode, never by translating backend prose.
function availabilityCopy(engine: EngineInfo, lang: Lang) {
  const t = resultsCopy[lang].availability
  if (engine.mode === 'recorded') return t.recorded
  if (isAsyncEngine(engine)) return t.async
  return engine.engine_id === 'smishx-agent' ? t.smishx : t.other
}

export function EngineAvailability({ engine, id }: { engine?: EngineInfo; id: string }) {
  const lang = langForEngine(id)
  const t = resultsCopy[lang].availability
  return <div className="scanner-availability" data-testid={`availability-${id}`} data-ready={engine?.ready === true} {...langProps(lang)}>
    <div><h3>{engineName(id)}</h3><span className="scanner-engine-state">{lang === 'en' && !engine?.ready ? <Info size={16} aria-hidden="true" /> : <span aria-hidden="true" className={`engine-dot ${engine?.ready ? 'ready' : ''}`} />}{engineStateLabel(engine, id, lang)}</span></div>
    {engine && (!engine.ready || engine.mode === 'recorded') && <><p>{availabilityCopy(engine, lang)}</p>
      {engine.reason && <details className="scanner-original"><summary>{t.original}</summary><p><bdi>{engine.reason}</bdi></p></details>}</>}
  </div>
}

// Summary lines come only from provenance, warnings and the trace; the original text stays intact.
function EngineNotes({ result, lang }: { result: AnalysisResult; lang: Lang }) {
  const t = resultsCopy[lang].notes
  const { provenance, warnings } = result
  const lines: string[] = []
  if (provenance) lines.push(provenance.model ? t.model(provenance.model) : t.noModel)
  if (provenance && !provenance.comparable_to_paper) lines.push(t.notComparable)
  if (warnings.some(warning => /brand search skipped/i.test(warning)) || result.execution_trace.some(step => step.name === 'brand_search' && step.status === 'skipped'))
    lines.push(t.brandSkipped)
  if (!lines.length && !warnings.length) return null
  return <div className="result-warnings" data-testid="engine-notes"><h4>{t.title}</h4>
    {lines.map(line => <p key={line}>{line}</p>)}
    {warnings.length > 0 && <Disclosure title={t.verbatim(warnings.length)}><ul>{warnings.map((warning, index) => <li key={index}><bdi>{warning}</bdi></li>)}</ul></Disclosure>}
  </div>
}

type Success = Extract<Outcome, { status: 'completed' | 'partial' }>

function ResponseDetails({ result, lang }: { result: AnalysisResult; lang: Lang }) {
  const o = resultsCopy[lang].outcome
  return <Disclosure title={o.details}><dl className="result-metadata">
    <div><dt>{o.engineVersion}</dt><dd>{result.engine_version}</dd></div>
    {result.provenance?.endpoint_host && <div><dt>{o.endpoint}</dt><dd>{result.provenance.endpoint_host}</dd></div>}
    {result.prediction && <div><dt>{o.taxonomy}</dt><dd>{result.prediction.taxonomy_version}</dd></div>}
    <div><dt>{o.analysisId}</dt><dd>{result.analysis_id}</dd></div>
    <div><dt>{o.latency}</dt><dd>{result.latency_ms.toLocaleString(locale(lang), { maximumFractionDigits: 2 })} ms</dd></div>
    {result.explanation && <div><dt>{o.method}</dt><dd>{result.explanation.method}</dd></div>}
    <div><dt>{o.steps}</dt><dd>{result.execution_trace.length}</dd></div>
  </dl></Disclosure>
}

function Scores({ scores, lang }: { scores: Record<string, number> | null | undefined; lang: Lang }) {
  const o = resultsCopy[lang].outcome
  if (!scores || !Object.keys(scores).length) return null
  return <Disclosure title={o.scores}>
    <p className="result-disclaimer">{o.scoresNote}</p>
    <dl className="result-metadata">{Object.entries(scores).map(([name, score]) => <div key={name}><dt>{name}</dt><dd>{score.toLocaleString(locale(lang), { maximumFractionDigits: 6 })}</dd></div>)}</dl>
  </Disclosure>
}

function PlainEvidence({ result, lang }: { result: AnalysisResult; lang: Lang }) {
  const t = resultsCopy[lang]
  return result.evidence.length > 0 ? <Disclosure title={t.outcome.evidencePlain(result.evidence.length)}>
    <ul className="result-evidence">{result.evidence.map((item, index) => <li key={index}><div><strong>{item.kind}</strong><span>{t.evidenceStatus[item.status]}</span></div><p>{item.summary ?? t.evidence.noSummary}</p><p className="result-source">{t.evidence.source} <bdi>{item.source}</bdi></p></li>)}</ul>
  </Disclosure> : <p className="result-missing">{t.outcome.noEvidence}</p>
}

function Investigate({ engineId, lang, onInvestigate }: { engineId: string; lang: Lang; onInvestigate?: () => void }) {
  return onInvestigate ? <button type="button" className="button secondary mt-6" onClick={onInvestigate}>{resultsCopy[lang].outcome.investigate}<span className="scanner-announcer"> — {engineName(engineId)}</span></button> : null
}

const verdictTones = { phishing_or_spam: { tone: 'danger', css: 'scam', Icon: TriangleAlert }, legitimate: { tone: 'safe', css: 'safe', Icon: Check } } as const
const unknownVerdict = { tone: 'caution', css: 'neutral', Icon: Info } as const

// A list of text values, or null when the response does not carry one: "none" is only said for an empty list.
const textList = (value: unknown): string[] | null => Array.isArray(value) && value.every(item => typeof item === 'string') ? value.filter(Boolean) : null

function PlainFound({ evidence }: { evidence: AnalysisResult['evidence'] }) {
  const data = evidence.find(item => item.kind === 'sms_extraction' && item.status === 'available')?.data as Record<string, unknown> | null | undefined
  const links = textList(data?.urls)
  const names = textList(data?.brands)
  if (!links && !names?.length) return null
  return <div className="plain-section" data-testid="plain-found"><h4>{plainCopy.found}</h4>
    {links && (links.length ? <><p>{plainCopy.links}</p><ul>{links.map((link, index) => <li key={index}><bdi>{link}</bdi></li>)}</ul><p>{resultsCopy.en.outcome.urlsNote}</p></> : <p>{plainCopy.noLinks}</p>)}
    {names && names.length > 0 && <p>{plainCopy.names} <bdi>{names.join(', ')}</bdi></p>}
  </div>
}

function PlainSteps({ steps }: { steps: AnalysisResult['execution_trace'] }) {
  if (!steps.length) return null
  return <div className="plain-section" data-testid="plain-steps"><h4>{plainCopy.checked}</h4>
    <ol>{steps.map((step, index) => <li key={index}>
      <span>{Object.hasOwn(plainCopy.steps, step.name) ? plainCopy.steps[step.name] : <bdi>{step.name}</bdi>}</span> <StepStatus base="plain-status" state={step.status} label={resultsCopy.en.traceStatus[step.status]} />
    </li>)}</ol>
  </div>
}

// Order: verdict and reason, what to do, provenance; everything else waits under "More details".
function SmishxResult({ outcome, engine, onInvestigate, noticeShownFor }: { outcome: Success; engine?: EngineInfo; onInvestigate?: () => void; noticeShownFor?: string }) {
  const reduced = useReducedMotion()
  const t = resultsCopy.en
  const o = t.outcome
  const result = outcome.result
  const label = result.prediction?.label
  const rich = result.prediction?.urls != null || result.evidence.some(item => item.fed_to_model != null)
  const explanation = result.explanation
  const model = engine?.models?.find(item => item.model_id === result.provenance?.model)
  const shownLabel = label ? smishxLabelName(label) : label
  const urls = result.prediction?.urls?.filter(Boolean) ?? []
  // A partly checked message never gets the all-clear.
  const known = label && Object.hasOwn(verdictTones, label) && !(outcome.status === 'partial' && label === 'legitimate')
  const { tone, css, Icon } = known ? verdictTones[label as keyof typeof verdictTones] : unknownVerdict
  return <m.article className="engine-result smishx-result" data-testid="result-smishx-agent" lang="en" initial={reduced ? false : { opacity: .7, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>
    <h3 className="result-engine-name">{engineName('smishx-agent')}</h3>
    <div className="plain-result">
      <div className="verdict-banner" data-testid="verdict-banner" data-tone={tone}>
        <p className="result-label-caption">{o.captionAgent}</p>
        {result.provenance?.source === 'recorded' && <p className="result-source-chip" data-testid="verdict-source">{t.provenance.recorded}</p>}
        <p className={`result-verdict ${css}`} data-label={label}><Icon size={28} aria-hidden="true" />{shownLabel ?? o.noVerdict}</p>
        {outcome.status === 'partial' && <p className="result-partial"><TriangleAlert size={14} aria-hidden="true" />{o.partial}</p>}
        {!result.prediction && <p>{o.noPrediction}</p>}
        {rich && explanation?.brief_reason && <p className="result-brief" data-testid="brief-reason"><strong>{o.briefReason}</strong> <bdi>{explanation.brief_reason}</bdi></p>}
      </div>
      {explanation && explanation.advice.length > 0 && <div className="result-advice" data-testid="advice"><h4>{rich ? o.advice : o.adviceGeneric}</h4><ul>{explanation.advice.map((advice, index) => <li key={index}>{advice}</li>)}</ul></div>}
      <ProvenanceBadge provenance={result.provenance} lang="en" />
      {!explanation ? <p className="result-missing">{o.noExplanation}</p> : (rich || explanation.summary) && <div className="result-explanation">
        {rich && <h4 className="result-part">{o.explanationHeading}</h4>}
        {explanation.summary ? <p data-testid="explanation-message">{explanation.summary}</p> : <p className="result-missing" data-testid="explanation-missing">{o.explanationMissing}</p>}
      </div>}
      {model?.data_notice && model.model_id !== noticeShownFor && <p className="result-data-notice" data-testid="data-notice"><bdi>{model.data_notice}</bdi></p>}
    </div>
    <details className="more-details" data-testid="more-details"><summary>{plainCopy.more}</summary>
      <div className="plain-result">
        <PlainFound evidence={result.evidence} />
        <PlainSteps steps={result.execution_trace} />
      </div>
      <details className="technical-details" data-testid="technical-details"><summary>{plainCopy.technical}</summary>
        {label && label !== shownLabel && <p className="result-label-gloss">{o.labelRaw} <code>{label}</code></p>}
        {rich && result.prediction?.brand_impersonated && <p className="result-brand" data-testid="brand">{o.brand} <strong><bdi>{result.prediction.brand_impersonated}</bdi></strong></p>}
        {rich && explanation?.summary && <p className="result-language-note" data-testid="english-note">{o.languageNote}</p>}
        {rich && explanation?.detailed_report && <Disclosure title={o.detailedReport}><p className="result-report" data-testid="detailed-report">{explanation.detailed_report}</p></Disclosure>}
        {rich && urls.length > 0 && <div className="result-urls" data-testid="decision-urls"><h4>{o.urls}</h4>
          <ul>{urls.map((url, index) => <li key={index}><code>{url}</code></li>)}</ul>
          <p className="result-disclaimer">{o.urlsNote}</p></div>}
        <EngineNotes result={result} lang="en" />
        <Scores scores={result.prediction?.scores} lang="en" />
        {!rich ? <PlainEvidence result={result} lang="en" /> : <>
          {result.evidence.length > 0 && <Disclosure title={o.evidenceRich(result.evidence.length)}><RichEvidence items={result.evidence} lang="en" /></Disclosure>}
          {result.execution_trace.length > 0 && <Disclosure title={t.traceTitle(result.execution_trace.length)}><TraceList steps={result.execution_trace} lang="en" /></Disclosure>}
        </>}
        <Investigate engineId={result.engine_id} lang="en" onInvestigate={onInvestigate} />
        <ResponseDetails result={result} lang="en" />
      </details>
    </details>
  </m.article>
}

export function EngineOutcome({ outcome, engine, onInvestigate, noticeShownFor }: { outcome: Outcome; engine?: EngineInfo; onInvestigate?: () => void; noticeShownFor?: string }) {
  const reduced = useReducedMotion()
  const lang = langForEngine(outcome.engine_id)
  const t = resultsCopy[lang]
  if (outcome.status === 'error' && outcome.job) return <JobError job={outcome.job} engine={engine} noticeShownFor={noticeShownFor} />
  if (outcome.status === 'error') return <article className="engine-result" data-testid={`result-${outcome.engine_id}`} {...langProps(lang)}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3><ErrorState code={outcome.error.code} recordedMiss={engine?.mode === 'recorded'} smishxBackend={isAsyncEngine(engine)} lang={lang} />
  </article>
  if (outcome.engine_id === 'smishx-agent') return <SmishxResult outcome={outcome} engine={engine} onInvestigate={onInvestigate} noticeShownFor={noticeShownFor} />
  const result = outcome.result
  const label = result.prediction?.label
  const knownMlLabel = label && engine?.labels.includes(label)
  const tone = knownMlLabel && label === 'Safe' ? 'safe' : knownMlLabel && label === 'Advertisement' ? 'advertisement' : knownMlLabel && label === 'Scam' ? 'scam' : 'neutral'
  const Icon = { safe: Check, advertisement: Diamond, scam: CircleAlert, neutral: Minus }[tone]
  const explanation = result.explanation
  const o = t.outcome
  return <m.article className="engine-result" data-testid={`result-${outcome.engine_id}`} initial={reduced ? false : { opacity: .7, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3>
    <ProvenanceBadge provenance={result.provenance} lang={lang} />
    <p className="result-label-caption">{o.caption}</p>
    <p className={`result-verdict ${tone}`} data-label={label}><Icon size={24} aria-hidden="true" />{label ?? o.noVerdict}</p>
    {outcome.status === 'partial' && <p className="result-partial">{o.partial}</p>}
    {!result.prediction && <p>{o.noPrediction}</p>}
    {explanation ? <div className="result-explanation">
      <p>{explanation.summary}</p>
      {explanation.advice.length > 0 && <div className="result-advice" data-testid="advice"><h4>{o.adviceGeneric}</h4><ul>{explanation.advice.map((advice, index) => <li key={index}>{advice}</li>)}</ul></div>}
    </div> : <p className="result-missing">{o.noExplanation}</p>}
    <EngineNotes result={result} lang={lang} />
    <Scores scores={result.prediction?.scores} lang={lang} />
    <PlainEvidence result={result} lang={lang} />
    <Investigate engineId={result.engine_id} lang={lang} onInvestigate={onInvestigate} />
    <ResponseDetails result={result} lang={lang} />
  </m.article>
}
