import { m, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Check, CircleAlert, Diamond, Minus } from 'lucide-react'
import { Disclosure } from '../../components/motion/Patterns'
import { motionTokens } from '../../lib/motion'
import type { AnalysisResult, ApiError, AsyncAnalysis, EngineInfo } from '../../lib/api/client'
import { engineName, isAsyncEngine } from './model'
import type { Outcome } from './model'
import type { Progress } from './asyncJob'
import { langForEngine, langProps, locale } from '../../lib/lang'
import type { Lang } from '../../lib/lang'
import { engineStateLabel, resultsCopy, smishxLabelName } from './copy'

function retryText(lang: Lang, seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined) return null
  return resultsCopy[lang].retry(seconds)
}

const stepName = (lang: Lang, step: string) => Object.hasOwn(resultsCopy[lang].stepNames, step) ? resultsCopy[lang].stepNames[step] : undefined

// Codes the web client raises itself; everything else is the error code the API returned.
const clientCodes: string[] = ['NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'INVALID_RESPONSE']

// `lang` is the language of the engine whose message this is; shared/top-level errors stay Vietnamese.
export function ErrorState({ code, recordedMiss = false, smishxBackend = false, retryAfterS, lang = 'vi' }: { code: ApiError['code']; recordedMiss?: boolean; smishxBackend?: boolean; retryAfterS?: number | null; lang?: Lang }) {
  const t = resultsCopy[lang]
  const copy = code === 'MODEL_NOT_READY' && recordedMiss ? t.recordedMiss : code === 'MODEL_NOT_READY' && smishxBackend ? t.backendOffline : code === 'NOT_FOUND' && smishxBackend ? t.expired : t.errors[code] ?? t.errors.INVALID_RESPONSE
  const retry = retryText(lang, retryAfterS)
  return <div className="scanner-message scanner-error" {...langProps(lang)}><CircleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>{retry && <p data-testid="retry-after">{retry}</p>}
    {!clientCodes.includes(code) && <p className="result-source" data-testid="error-code">{t.errorCode} <code>{code}</code></p>}</div></div>
}

// Live state of a SmishX job while it is queued or running.
export function JobProgress({ progress, slowAfterMs }: { progress: Progress; slowAfterMs: number }) {
  const t = resultsCopy.en.progress
  const step = progress.current_step
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(timer) }, [])
  const slow = now - progress.startedAt >= slowAfterMs
  return <article className="scanner-pending job-progress" data-testid="job-progress" data-phase={progress.phase} lang="en">
    <progress aria-label={t.aria} />
    <h3>{engineName(progress.engine_id)}{progress.model && <span className="job-model"> · <bdi>{progress.model}</bdi></span>}</h3>
    {progress.phase === 'submitting' && <p data-testid="job-phase">{t.submitting}</p>}
    {progress.phase === 'pending' && <p data-testid="job-phase">{t.queued(progress.queue_position)}</p>}
    {progress.phase === 'running' && <p data-testid="job-phase">{t.running(step ? stepName('en', step) ?? <bdi>{step}</bdi> : null)}</p>}
    {progress.phase !== 'submitting' && <JobSteps trace={progress.trace ?? []} current={step} />}
    {slow && <p className="job-slow" data-testid="job-slow">{t.slow(Math.round(slowAfterMs / 60_000))}</p>}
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
        <span className={`trace-status ${item.status}`}>{t.traceStatus[item.status]}</span>
        <strong>{label(item.name)}</strong>
        {item.latency_ms !== null && <span className="result-source"> · {Math.round(item.latency_ms).toLocaleString(locale('en'))} ms</span>}
      </li>)}
      {current && <li data-state="current" aria-current="step"><span className="trace-status">{t.progress.stepRunning}</span><strong>{label(current)}</strong></li>}
      {unreported.map(name => <li key={name} data-state="unreported"><span className="trace-status">{t.progress.stepUnreported}</span><span>{t.stepNames[name]}</span></li>)}
    </ol>
    <p className="job-note">{t.progress.stepsNote}</p>
  </div>
}

function dataText(data: unknown): string {
  const text = JSON.stringify(data, null, 2) ?? ''
  return text.length > 1500 ? `${text.slice(0, 1500)}…` : text
}

// Every backend string is rendered as plain text. URLs are never turned into links.
function RichEvidence({ items, lang }: { items: AnalysisResult['evidence']; lang: Lang }) {
  const t = resultsCopy[lang]
  return <ul className="result-evidence rich" data-testid="evidence-list">{items.map((item, index) => <li key={index}>
    <div><strong>{item.kind}</strong><span className={`evidence-status ${item.status}`}>{t.evidenceStatus[item.status]}</span>
      {item.fed_to_model != null && <span className={`evidence-fed ${item.fed_to_model ? 'yes' : 'no'}`}>{item.fed_to_model ? t.evidence.fed : t.evidence.notFed}</span>}</div>
    <p>{item.summary ?? t.evidence.noSummary}</p>
    <p className="result-source">{t.evidence.source} <bdi>{item.source}</bdi>{item.url && <> · {t.evidence.urlDisplayOnly} <code>{item.url}</code></>}</p>
    {item.data != null && <pre className="evidence-data" tabIndex={0}>{dataText(item.data)}</pre>}
  </li>)}</ul>
}

function TraceList({ steps, lang }: { steps: AnalysisResult['execution_trace']; lang: Lang }) {
  const t = resultsCopy[lang]
  return <ol className="result-trace" data-testid="trace-list">{steps.map((step, index) => <li key={index} className={`trace-${step.status}`}>
    <span className={`trace-status ${step.status}`}>{t.traceStatus[step.status]}</span>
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
    <ProvenanceBadge provenance={job.provenance} lang="en" />
    <div className="scanner-message scanner-error"><CircleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>
      <p className="result-source">{t.jobError.code} <code>{code}</code> · {t.jobError.model} <bdi>{job.model}</bdi></p></div></div>
    <p className="result-missing" data-testid="no-decision">{t.jobError.noDecision}</p>
    {model?.data_notice && model.model_id !== noticeShownFor && <p className="result-data-notice" data-testid="data-notice"><bdi>{model.data_notice}</bdi></p>}
    {job.warnings.length > 0 && <div className="result-warnings"><h4>{t.jobError.warnings}</h4><ul>{job.warnings.map((warning, index) => <li key={index}><bdi>{warning}</bdi></li>)}</ul></div>}
    {job.evidence.length > 0 ? <Disclosure title={t.jobError.evidenceTitle(job.evidence.length)}><RichEvidence items={job.evidence} lang="en" /></Disclosure> : <p className="result-missing">{t.jobError.noEvidence}</p>}
    {job.execution_trace.length > 0 && <Disclosure title={t.traceTitle(job.execution_trace.length)}><TraceList steps={job.execution_trace} lang="en" /></Disclosure>}
  </article>
}

export function ProvenanceBadge({ provenance, lang = 'vi' }: { provenance: AnalysisResult['provenance']; lang?: Lang }) {
  if (!provenance) return null
  const t = resultsCopy[lang].provenance
  const when = provenance.run_at && !Number.isNaN(Date.parse(provenance.run_at)) ? new Date(provenance.run_at).toLocaleString(locale(lang), { dateStyle: 'short', timeStyle: 'short' }) : provenance.run_at
  const recorded = provenance.source === 'recorded'
  return <div className="result-provenance" data-testid="provenance" data-source={provenance.source}>
    <p><span className={`provenance-badge ${provenance.source}`}>{recorded ? t.recorded : t.live}</span>
      <span className="provenance-detail">{recorded ? t.replay(provenance.model, when) : t.run(provenance.model, when)}</span></p>
    {recorded && <p>{t.recordedNote}</p>}
    {!provenance.comparable_to_paper && <p>{t.notComparable}</p>}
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
  return <div className="scanner-availability" data-testid={`availability-${id}`} {...langProps(lang)}>
    <div><h3>{engineName(id)}</h3><span className="scanner-engine-state"><span aria-hidden="true" className={`engine-dot ${engine?.ready ? 'ready' : ''}`} />{engineStateLabel(engine, id, lang)}</span></div>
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

export function EngineOutcome({ outcome, engine, onInvestigate, noticeShownFor }: { outcome: Outcome; engine?: EngineInfo; onInvestigate?: () => void; noticeShownFor?: string }) {
  const reduced = useReducedMotion()
  const lang = langForEngine(outcome.engine_id)
  const t = resultsCopy[lang]
  if (outcome.status === 'error' && outcome.job) return <JobError job={outcome.job} engine={engine} noticeShownFor={noticeShownFor} />
  if (outcome.status === 'error') return <article className="engine-result" data-testid={`result-${outcome.engine_id}`} {...langProps(lang)}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3><ErrorState code={outcome.error.code} recordedMiss={engine?.mode === 'recorded'} smishxBackend={isAsyncEngine(engine)} lang={lang} />
  </article>
  const result = outcome.result
  const label = result.prediction?.label
  const knownMlLabel = outcome.engine_id === 'viguard-ml' && label && engine?.labels.includes(label)
  const tone = knownMlLabel && label === 'Safe' ? 'safe' : knownMlLabel && label === 'Advertisement' ? 'advertisement' : knownMlLabel && label === 'Scam' ? 'scam' : 'neutral'
  const Icon = { safe: Check, advertisement: Diamond, scam: CircleAlert, neutral: Minus }[tone]
  const scores = result.prediction?.scores
  const rich = result.engine_id === 'smishx-agent' && (result.prediction?.urls != null || result.evidence.some(item => item.fed_to_model != null))
  const explanation = result.explanation
  const model = engine?.models?.find(item => item.model_id === result.provenance?.model)
  const o = t.outcome
  const shownLabel = label && lang === 'en' ? smishxLabelName(label) : label
  return <m.article className="engine-result" data-testid={`result-${outcome.engine_id}`} {...langProps(lang)} initial={reduced ? false : { opacity: .7, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3>
    <ProvenanceBadge provenance={result.provenance} lang={lang} />
    <p className="result-label-caption">{outcome.engine_id === 'viguard-ml' ? o.caption : o.captionAgent}</p>
    <p className={`result-verdict ${tone}`} data-label={label}><Icon size={24} aria-hidden="true" />{shownLabel ?? o.noVerdict}</p>
    {outcome.engine_id === 'smishx-agent' && label && label !== shownLabel && <p className="result-label-gloss">{o.labelRaw} <code>{label}</code></p>}
    {outcome.status === 'partial' && <p className="result-partial">{o.partial}</p>}
    {!result.prediction && <p>{o.noPrediction}</p>}
    {rich && result.prediction?.brand_impersonated && <p className="result-brand" data-testid="brand">{o.brand} <strong><bdi>{result.prediction.brand_impersonated}</bdi></strong></p>}
    {rich && result.prediction?.urls && result.prediction.urls.length > 0 && <div className="result-urls" data-testid="decision-urls"><h4>{o.urls}</h4>
      <ul>{result.prediction.urls.map((url, index) => <li key={index}><code>{url}</code></li>)}</ul>
      <p className="result-disclaimer">{o.urlsNote}</p></div>}
    {explanation ? <div className="result-explanation">
      {rich && <h4 className="result-part">{o.explanationHeading}</h4>}
      {explanation.summary ? <p data-testid="explanation-message">{explanation.summary}</p> : rich ? <p className="result-missing" data-testid="explanation-missing">{o.explanationMissing}</p> : <p>{explanation.summary}</p>}
      {rich && explanation.summary && <p className="result-language-note" data-testid="english-note">{o.languageNote}</p>}
      {rich && explanation.brief_reason && <p className="result-brief" data-testid="brief-reason"><strong>{o.briefReason}</strong> <bdi>{explanation.brief_reason}</bdi></p>}
      {rich && explanation.detailed_report && <Disclosure title={o.detailedReport}><p className="result-report" data-testid="detailed-report">{explanation.detailed_report}</p></Disclosure>}
      {explanation.advice.length > 0 && <div className="result-advice" data-testid="advice"><h4>{rich ? o.advice : o.adviceGeneric}</h4><ul>{explanation.advice.map((advice, index) => <li key={index}>{advice}</li>)}</ul></div>}
    </div> : <p className="result-missing">{o.noExplanation}</p>}
    <EngineNotes result={result} lang={lang} />
    {scores && Object.keys(scores).length > 0 && <Disclosure title={o.scores}>
      <p className="result-disclaimer">{o.scoresNote}</p>
      <dl className="result-metadata">{Object.entries(scores).map(([name, score]) => <div key={name}><dt>{name}</dt><dd>{score.toLocaleString(locale(lang), { maximumFractionDigits: 6 })}</dd></div>)}</dl>
    </Disclosure>}
    {model?.data_notice && model.model_id !== noticeShownFor && <p className="result-data-notice" data-testid="data-notice"><bdi>{model.data_notice}</bdi></p>}
    {rich && result.evidence.length > 0 && <Disclosure title={o.evidenceRich(result.evidence.length)}><RichEvidence items={result.evidence} lang={lang} /></Disclosure>}
    {rich && result.execution_trace.length > 0 && <Disclosure title={t.traceTitle(result.execution_trace.length)}><TraceList steps={result.execution_trace} lang={lang} /></Disclosure>}
    {rich ? null : result.evidence.length > 0 ? <Disclosure title={o.evidencePlain(result.evidence.length)}>
      <ul className="result-evidence">{result.evidence.map((item, index) => <li key={index}><div><strong>{item.kind}</strong><span>{t.evidenceStatus[item.status]}</span></div><p>{item.summary ?? t.evidence.noSummary}</p><p className="result-source">{t.evidence.source} <bdi>{item.source}</bdi></p></li>)}</ul>
    </Disclosure> : <p className="result-missing">{o.noEvidence}</p>}
    {onInvestigate && <button type="button" className="button secondary mt-6" onClick={onInvestigate}>{o.investigate}<span className="scanner-announcer"> — {engineName(result.engine_id)}</span></button>}
    <Disclosure title={o.details}><dl className="result-metadata">
      <div><dt>{o.engineVersion}</dt><dd>{result.engine_version}</dd></div>
      {result.provenance?.endpoint_host && <div><dt>{o.endpoint}</dt><dd>{result.provenance.endpoint_host}</dd></div>}
      {result.prediction && <div><dt>{o.taxonomy}</dt><dd>{result.prediction.taxonomy_version}</dd></div>}
      <div><dt>{o.analysisId}</dt><dd>{result.analysis_id}</dd></div>
      <div><dt>{o.latency}</dt><dd>{result.latency_ms.toLocaleString(locale(lang), { maximumFractionDigits: 2 })} ms</dd></div>
      {result.explanation && <div><dt>{o.method}</dt><dd>{result.explanation.method}</dd></div>}
      <div><dt>{o.steps}</dt><dd>{result.execution_trace.length}</dd></div>
    </dl></Disclosure>
  </m.article>
}
