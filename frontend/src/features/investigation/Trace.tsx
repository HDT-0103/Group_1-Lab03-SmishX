import { Check, CircleAlert, Minus } from 'lucide-react'
import type { AnalysisResult } from '../../lib/api/client'
import { evidenceMatches, reasonGloss, stepTitle } from './model'
import { investigationCopy } from './copy'
import { langProps, locale } from '../../lib/lang'
import type { Lang } from '../../lib/lang'

type Step = AnalysisResult['execution_trace'][number]
const icons = { completed: Check, failed: CircleAlert, timeout: CircleAlert, skipped: Minus }

function StepOutcome({ step, lang }: { step: Step; lang: Lang }) {
  const t = investigationCopy[lang].trace
  if (step.status === 'completed') return <p>{step.summary ?? t.noSummary}</p>
  const gloss = step.summary ? reasonGloss(step.summary, lang) : null
  return <div className="trace-reason">
    <p><strong>{step.status === 'skipped' ? t.skipReason : t.failReason}</strong>{gloss ?? (step.summary ? t.seeOriginal : t.noReason)}</p>
    {step.summary && <p className="trace-original">{t.original} <bdi>{step.summary}</bdi></p>}
  </div>
}

function StatusChip({ status, lang }: { status: Step['status']; lang: Lang }) {
  const Icon = icons[status]
  return <span className="trace-status"><Icon size={14} aria-hidden="true" />{investigationCopy[lang].stepStatus[status]}</span>
}

export function Trace({ result, onSelect, lang = 'vi' }: { result: AnalysisResult; onSelect: (index: number) => void; lang?: Lang }) {
  const t = investigationCopy[lang].trace
  const count = (...statuses: Step['status'][]) => result.execution_trace.filter(step => statuses.includes(step.status)).length
  return <section className="investigation-trace" aria-labelledby="trace-title" {...langProps(lang)}><header><h2 id="trace-title">{t.title}</h2><p>{t.note}</p></header>
    {result.execution_trace.length === 0 ? <div className="investigation-unavailable"><h3>{t.none}</h3><p>{t.noneBody}</p></div>
      : <><p className="trace-counts" data-testid="trace-counts">{t.counts(result.execution_trace.length, count('completed'), count('failed', 'timeout'), count('skipped'))}</p>
        <p className="trace-order-note">{t.order}</p>
        <ol className="trace-list">{result.execution_trace.map((step, index) => <li key={index} data-testid={`trace-step-${index}`} className={`trace-step ${step.status}`}>
          <div className="trace-step-heading"><h3>{stepTitle(step.name, lang) ?? (step.name || t.unnamed)}</h3>{stepTitle(step.name, lang) && <code>{step.name}</code>}<StatusChip status={step.status} lang={lang} /></div>
          <StepOutcome step={step} lang={lang} />
          <dl><div><dt>{t.stepId}</dt><dd>{step.id || investigationCopy[lang].notProvided}</dd></div><div><dt>{t.source}</dt><dd><bdi>{step.source || investigationCopy[lang].notProvided}</bdi></dd></div><div><dt>{t.latency}</dt><dd>{step.latency_ms === null ? t.noLatency : `${step.latency_ms.toLocaleString(locale(lang), { maximumFractionDigits: 2 })} ms`}</dd></div></dl>
          {step.evidence_ids.length > 0 && <div className="trace-references"><p>{t.evidenceIds}</p><ul>{step.evidence_ids.map((id, referenceIndex) => {
            const matches = evidenceMatches(result.evidence, id)
            return <li key={referenceIndex}>{matches.length === 1 ? <button type="button" className="investigation-text-button" onClick={() => onSelect(matches[0])}>{t.viewEvidence} {id || t.emptyId}</button>
              : <span>{id || t.emptyId} — {matches.length ? t.duplicate : t.missing}</span>}</li>
          })}</ul></div>}
        </li>)}</ol></>}
  </section>
}
