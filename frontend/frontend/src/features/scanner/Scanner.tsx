import { useEffect, useId, useRef, useState } from 'react'
import { m, useReducedMotion } from 'motion/react'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router'
import { RefreshCw, ScanLine, X } from 'lucide-react'
import { Container } from '../../components/ui/Primitives'
import { Tabs } from '../../components/ui/Tabs'
import { motionTokens } from '../../lib/motion'
import { langForEngine, langProps, locale } from '../../lib/lang'
import { resultsCopy, scannerCopy } from './copy'
import { EngineAvailability, EngineOutcome, ErrorState, JobProgress } from './Results'
import { ModelPicker } from './ModelPicker'
import { slowAfterMs } from './asyncJob'
import { HowItWorks } from './HowItWorks'
import { engineName, idsForMode, isAsyncEngine, modes } from './model'
import { useScanner } from './useScanner'
import { prepareInvestigation } from '../investigation/context'
import type { PublishEngines } from '../../components/layout/FooterEngines'
import './scanner.css'
import './smishx.css'

// The sample messages are fictional SMS content (data), so they are shared; only their button names are translated.
const sampleTexts = [
  'Ví dụ hư cấu: Chiều nay mình gặp nhau lúc 17 giờ ở thư viện nhé. Nếu đến muộn, mình sẽ nhắn lại.',
  'Ví dụ hư cấu: Cửa hàng Mây gửi bạn ưu đãi cho bộ sưu tập cuối tuần. Xem thông tin tại cua-hang.example.',
  'Ví dụ hư cấu: Tài khoản minh họa của bạn cần được xác minh ngay. Truy cập xac-minh.example để làm theo hướng dẫn. Đây là nội dung phục vụ kiểm thử giao diện.',
]
// Deep is the English SmishX workspace; hosts use reserved domains only.
const deepSampleTexts = [
  'Fictional example: See you at the library at 5 pm. I will text you if I am running late.',
  'Fictional example: Cloud Shop has a weekend offer for you. Details at http://cloud-shop.example/weekend',
  'Fictional example: Your parcel is held. Confirm the delivery fee now at http://parcel-check.test/pay or it will be returned.',
]

export function Scanner() {
  const location = useLocation()
  const navigate = useNavigate()
  const scanner = useScanner(location.state?.scannerResumeKey)
  const [touched, setTouched] = useState(false)
  const [sample, setSample] = useState('')
  const fieldId = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const reduced = useReducedMotion()
  const { analysis, connection, mode } = scanner
  // Deep is SmishX only, so its workspace is English; Quick and shared Compare chrome stay Vietnamese.
  const lang = mode === 'deep' ? 'en' : 'vi'
  const t = scannerCopy[lang]
  const tv = scannerCopy.vi
  const te = scannerCopy.en
  const samples = (lang === 'en' ? deepSampleTexts : sampleTexts).map((text, index) => ({ name: t.sampleNames[index], text }))
  const invalid = touched && scanner.validation !== null
  const pending = analysis.status === 'pending'
  const progress = analysis.status === 'pending' ? analysis.progress : undefined
  const blocked = !scanner.canRun || pending
  const selectedIds = idsForMode(mode)
  const smishx = connection.engines.find(engine => engine.engine_id === 'smishx-agent')
  const agentSelected = selectedIds.includes('smishx-agent')
  const agentMode = agentSelected && smishx?.ready ? smishx.mode : null
  const asyncAgent = agentSelected && smishx?.ready === true && isAsyncEngine(smishx)
  const publishEngines = useOutletContext<PublishEngines | undefined>()
  useEffect(() => {
    publishEngines?.({ status: connection.status, engines: connection.engines, selected: idsForMode(mode) })
    return () => publishEngines?.(null)
  }, [publishEngines, connection, mode])
  const noticeShownFor = asyncAgent && mode === 'deep' ? scanner.model : undefined
  useEffect(() => { const previous = document.title; document.title = 'Scanner SMS | ViGuard'; return () => { document.title = previous } }, [])
  const announcement = analysis.status === 'done' ? analysis.overall === 'partial' ? t.announce.partial : analysis.overall === 'error' ? mode === 'compare' ? t.announce.errorCompare : t.announce.error : t.announce.ok
    : analysis.status === 'cancelled' ? t.announce.cancelled
      : analysis.status === 'error' ? t.announce.failed : ''

  return <div className="scanner" data-testid="scanner"><Container>
    <header className="scanner-heading"><div><h1>{tv.title}</h1><p>{tv.subtitle}</p></div>
      <div className="scanner-connection"><span className="scanner-connection-text"><span aria-hidden="true" className={`engine-dot ${connection.status === 'connected' ? 'ready' : ''}`} />{connection.status === 'checking' ? 'Đang kiểm tra kết nối…' : connection.status === 'connected' ? 'Đã kết nối API v1' : 'Chưa kết nối được backend.'}</span>
        <button type="button" className="scanner-text-button" aria-disabled={connection.status === 'checking' || pending} onClick={scanner.refresh}><RefreshCw size={14} aria-hidden="true" />Kiểm tra lại kết nối</button>
      </div>
    </header>
    <div className="scanner-announcer" role="status" aria-live="polite" aria-atomic="true" {...langProps(lang)}>{announcement}</div>
    <Tabs label="Chế độ phân tích" className="scanner-tabs" selectedIndex={modes.findIndex(item => item.id === mode)} onSelect={index => scanner.changeMode(modes[index].id)}
      items={modes.map(item => ({ label: item.label, content: <div className="scanner-mode-intro" {...langProps(item.lang)}><p className="scanner-mode-description">{item.description}</p><p className="scanner-mode-availability">{(() => { const m = scannerCopy[item.lang].mode; return connection.status === 'checking' ? m.checking : connection.status === 'disconnected' ? m.disconnected : !scanner.canRun ? m.notReady : mode === 'compare' && scanner.selected.some(engine => !engine.ready) ? m.partial : m.ready })()}</p>{item.id !== 'quick' && <HowItWorks agentMode={smishx?.ready ? smishx.mode : null} />}</div> }))}
      sharedContent={<div className={`scanner-workspace ${mode === 'compare' ? 'is-compare' : ''}`}>
        <form className="scanner-input" noValidate {...langProps(lang)} onSubmit={event => {
          event.preventDefault()
          if (pending || !scanner.canRun) return
          setTouched(true)
          if (scanner.validation) { input.current?.focus(); return }
          void scanner.run()
        }}>
          <div className="scanner-input-heading"><h2><label htmlFor={fieldId}>{t.smsLabel}</label></h2><button type="button" className="scanner-text-button" aria-disabled={!scanner.text} onClick={() => {
            if (!scanner.text) return
            scanner.changeText(''); setTouched(false); setSample(''); input.current?.focus()
          }}><X size={14} aria-hidden="true" />{t.clear}</button></div>
          <p className="scanner-input-hint" id={`${fieldId}-hint`}>{t.hint}</p>
          <textarea ref={input} id={fieldId} name="sms" required autoComplete="off" spellCheck={false} dir="auto"
            aria-invalid={invalid} aria-describedby={`${fieldId}-hint ${fieldId}-count${invalid ? ` ${fieldId}-error` : ''}`}
            placeholder={t.placeholder} value={scanner.text}
            onChange={event => { scanner.changeText(event.target.value); setSample('') }} onBlur={() => { if (scanner.text) setTouched(true) }} />
          <div className="scanner-input-meta"><span>{sample ? t.sampleNote : t.sentOnAnalyze}</span><span id={`${fieldId}-count`} data-testid="character-count" className={invalid ? 'input-count-invalid' : ''}>{t.characters(Array.from(scanner.text).length.toLocaleString(locale(lang)), scanner.max.toLocaleString(locale(lang)))}</span></div>
          <div className="scanner-validation" aria-live="polite"><p id={`${fieldId}-error`}>{invalid ? scanner.validation : ''}</p></div>
          <fieldset className="scanner-samples"><legend>{t.samplesLegend}</legend><div>{samples.map(item => <button key={item.name} type="button" aria-pressed={sample === item.name} onClick={() => {
            scanner.changeText(item.text); setSample(item.name); setTouched(false)
          }}>{item.name}</button>)}</div><p>{t.samplesFootnote}</p></fieldset>
          {asyncAgent && smishx && mode === 'deep' && <ModelPicker engine={smishx} value={scanner.model} onChange={scanner.chooseModel} disabled={pending} />}
          {asyncAgent && mode === 'compare' && <p className="scanner-agent-notice" data-testid="compare-model-note" lang="en">{te.compareModel(scanner.model)}</p>}
          {agentMode === 'live' && <p className="scanner-agent-notice" data-testid="live-notice" lang="en">{te.liveNotice}</p>}
          {agentMode === 'recorded' && <p className="scanner-agent-notice" data-testid="recorded-notice" lang="en">{te.recordedNotice}</p>}
          <div className="scanner-submit-row"><m.button type="submit" className="button scanner-submit" aria-disabled={blocked} aria-describedby={`${fieldId}-submit-hint`} whileTap={reduced || blocked ? undefined : { scale: .98 }} transition={{ duration: motionTokens.duration.instant }}>
            {pending ? <><span aria-hidden="true" className="request-spinner" />{t.analyzing}</> : <><ScanLine size={18} aria-hidden="true" />{t.analyze}</>}
          </m.button>{pending && <button type="button" className="scanner-text-button" onClick={scanner.cancel}>{progress?.length ? t.cancelAnalysis : t.stopWaiting}</button>}</div>
          <p className="scanner-submit-hint" id={`${fieldId}-submit-hint`}>{connection.status === 'checking' ? t.submitHint.checking : connection.status === 'disconnected' ? t.submitHint.disconnected : !scanner.canRun ? t.submitHint.notReady : mode === 'compare' && scanner.selected.some(engine => !engine.ready) ? t.submitHint.partial : t.submitHint.normal}</p>
        </form>
        <section className="scanner-results" aria-labelledby={`${fieldId}-results`} aria-busy={pending} {...langProps(lang)}>
          <div className="scanner-results-body">
          <header className="scanner-results-heading"><h2 id={`${fieldId}-results`}>{t.resultsHeading}</h2><span>{mode === 'compare' ? t.twoEngines : engineName(selectedIds[0])}</span></header>
          <div className="scanner-result-content">
            {analysis.status === 'done' ? <>
              <p className="scanner-result-summary">{analysis.overall === 'partial' ? t.summary.partial : analysis.overall === 'error' ? mode === 'compare' ? t.summary.errorCompare : t.summary.error : t.summary.ok}</p>
              <div className={`scanner-outcomes ${mode === 'compare' ? 'comparison' : ''}`}>{selectedIds.map(id => {
                const outcome = analysis.outcomes.find(item => item.engine_id === id)
                return outcome && <EngineOutcome key={id} outcome={outcome} noticeShownFor={noticeShownFor} engine={connection.engines.find(engine => engine.engine_id === id)} onInvestigate={() => {
                  if (analysis.status !== 'done') return
                  const key = prepareInvestigation(scanner.text, mode, analysis, id)
                  if (key) {
                    navigate('/scanner', { replace: true, state: { scannerResumeKey: key } })
                    navigate('/investigation', { state: { investigationKey: key } })
                  }
                }} />
              })}</div>
            </> : pending && (analysis.progress?.length || analysis.outcomes?.length) ? <>
              <div className={`scanner-outcomes ${mode === 'compare' ? 'comparison' : ''}`}>{selectedIds.map(id => {
                const outcome = analysis.outcomes?.find(item => item.engine_id === id)
                const live = analysis.progress?.find(item => item.engine_id === id)
                return outcome ? <EngineOutcome key={id} outcome={outcome} noticeShownFor={noticeShownFor} engine={connection.engines.find(engine => engine.engine_id === id)} />
                  : live ? <JobProgress key={id} progress={live} slowAfterMs={smishx?.models?.find(item => item.model_id === live.model)?.kind === 'local' ? slowAfterMs.local : slowAfterMs.api} /> : <div key={id} className="scanner-pending"><progress aria-label={resultsCopy[langForEngine(id)].progress.aria} {...langProps(langForEngine(id))} /><h3>{engineName(id)}</h3><p>{scannerCopy[langForEngine(id)].waitingEngine}</p></div>
              })}</div>
            </> : pending ? <div className="scanner-pending"><progress aria-label={resultsCopy[lang].progress.aria} /><h3>{t.pendingTitle}</h3><p>{t.pendingBody}</p><p>{t.pendingStop}</p></div>
              : analysis.status === 'error' ? <ErrorState code={analysis.code} retryAfterS={analysis.retryAfterS} smishxBackend={agentSelected && isAsyncEngine(smishx)} recordedMiss={smishx?.mode === 'recorded' && agentSelected} lang={lang} />
                : analysis.status === 'cancelled' ? <ErrorState code="CANCELLED" lang={lang} />
                  : <div className="scanner-idle"><h3>{t.idleTitle}</h3><p>{connection.status === 'disconnected' ? t.idle.disconnected : scanner.canRun ? t.idle.canRun : t.idle.cannot}</p></div>}
            {analysis.status !== 'pending' && analysis.status !== 'done' && <div className="scanner-readiness">{selectedIds.map(id => <EngineAvailability key={id} id={id} engine={connection.engines.find(engine => engine.engine_id === id)} />)}</div>}
            {connection.status === 'connected' && !scanner.canRun && analysis.status === 'idle' && <Link className="scanner-research-link" to={mode === 'compare' ? '/research' : `/research/${mode === 'quick' ? 'viguard' : 'lab03'}`}>{t.researchLink}</Link>}
          </div>
          <p className="scanner-result-footnote">{mode === 'compare' ? t.footnote.compare : t.footnote.single}</p>
          </div>
        </section>
      </div>} />
    <aside className="scanner-boundary" {...langProps(lang)}><p>{agentMode === 'live' ? t.boundary.live : t.boundary.plain} {t.boundary.tail}</p></aside>
  </Container></div>
}
