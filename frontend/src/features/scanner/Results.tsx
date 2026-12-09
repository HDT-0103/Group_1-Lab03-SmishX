import { m, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Check, CircleAlert, Diamond, Minus } from 'lucide-react'
import { Disclosure } from '../../components/motion/Patterns'
import { motionTokens } from '../../lib/motion'
import type { AnalysisResult, ApiError, AsyncAnalysis, EngineInfo } from '../../lib/api/client'
import { engineName, isAsyncEngine, smishxLabelGloss } from './model'
import type { Outcome } from './model'
import type { Progress } from './asyncJob'

const errorCopy: Record<ApiError['code'], { title: string; detail: string }> = {
  NETWORK_ERROR: { title: 'Mất kết nối khi gửi tin nhắn', detail: 'Kiểm tra lại kết nối backend, sau đó chủ động thử lại. Nội dung vẫn được giữ tại đây.' },
  TIMEOUT: { title: 'Yêu cầu đã quá thời gian chờ', detail: 'Chưa nhận được kết quả. Bạn có thể thử lại; yêu cầu trước có thể vẫn đang chạy trên máy chủ.' },
  CANCELLED: { title: 'Đã ngừng chờ phản hồi', detail: 'Trình duyệt đã hủy yêu cầu. Chưa có xác nhận tác vụ trên máy chủ đã dừng.' },
  INVALID_RESPONSE: { title: 'Phản hồi chưa đúng định dạng', detail: 'Không thể trình bày kết quả một cách tin cậy. Hãy kiểm tra kết nối và thử lại.' },
  MODEL_NOT_READY: { title: 'Engine chưa sẵn sàng', detail: 'Backend chưa có mô hình hoặc dịch vụ phân tích cho engine này. Bấm “Kiểm tra lại kết nối”; nếu vẫn vậy, người vận hành cần bật dịch vụ.' },
  ENGINE_NOT_FOUND: { title: 'Không tìm thấy engine', detail: 'Hãy kiểm tra lại danh sách engine từ backend.' },
  INVALID_REQUEST: { title: 'Nội dung chưa được API chấp nhận', detail: 'Kiểm tra nội dung và giới hạn ký tự trước khi gửi lại.' },
  REQUEST_TOO_LARGE: { title: 'Yêu cầu vượt giới hạn kích thước', detail: 'Hãy rút ngắn tin nhắn trước khi gửi lại.' },
  RATE_LIMITED: { title: 'Engine đang bận', detail: 'Dịch vụ phân tích đang xử lý yêu cầu khác hoặc đã chạm giới hạn. Đợi khoảng một phút rồi bấm “Phân tích SMS” lại; không có yêu cầu tự động gửi thêm.' },
  UPSTREAM_TIMEOUT: { title: 'Engine xử lý quá thời gian', detail: 'Dịch vụ phân tích không trả lời kịp, ví dụ do trang trong liên kết hoặc LLM phản hồi chậm. Chưa có kết luận. Bạn có thể thử lại sau; yêu cầu trước có thể vẫn đang chạy.' },
  UPSTREAM_FAILURE: { title: 'Engine chưa hoàn tất phân tích', detail: 'Dịch vụ phân tích phía sau báo lỗi hoặc trả dữ liệu không hợp lệ nên không có kết luận. Hãy thử lại; nếu lỗi lặp lại, báo cho người vận hành.' },
  INTERNAL_ERROR: { title: 'Chưa thể xử lý yêu cầu', detail: 'Backend gặp lỗi. Nội dung tin nhắn vẫn được giữ để bạn thử lại.' },
  NOT_FOUND: { title: 'Không tìm thấy tài nguyên', detail: 'Hãy kiểm tra lại kết nối backend.' },
  ARTIFACT_INVALID: { title: 'Artifact chưa hợp lệ', detail: 'Chưa thể sử dụng artifact từ engine. Hãy kiểm tra lại trạng thái.' },
  UPSTREAM_AUTH: { title: 'Backend SmishX từ chối thông tin xác thực', detail: 'Server web không được backend SmishX chấp nhận. Đây là lỗi cấu hình phía vận hành, không phải do tin nhắn của bạn. Hãy báo cho người vận hành.' },
  MODEL_UNAVAILABLE: { title: 'Model đã chọn chưa dùng được', detail: 'Model đang bị giới hạn hoặc không khả dụng (có thể đã hết hạn mức). Hãy chọn model khác hoặc thử lại sau.' },
  UNKNOWN_MODEL: { title: 'Model không tồn tại', detail: 'Backend không biết model đã chọn. Bấm “Kiểm tra lại kết nối” để tải lại danh sách model.' },
  DAILY_LIMIT_REACHED: { title: 'Đã hết hạn mức phân tích trong ngày', detail: 'Dịch vụ SmishX miễn phí đã dùng hết số lượt trong ngày. Hãy quay lại sau; hệ thống không tự thử lại.' },
  QUEUE_FULL: { title: 'Hàng đợi SmishX đang đầy', detail: 'Có quá nhiều tin đang chờ. Hãy thử lại sau; hệ thống không tự thử lại.' },
}

const expiredCopy = { title: 'Kết quả đã hết hạn hoặc không còn', detail: 'Backend SmishX chỉ giữ kết quả trong 1 giờ và chỉ trả lại cho đúng phiên đã tạo. Hãy chạy phân tích lại; web không tự tạo kết quả.' }

const backendOfflineCopy = { title: 'Backend SmishX chưa sẵn sàng', detail: 'Server web chưa kết nối được với backend SmishX hoặc backend báo chưa sẵn sàng. Web không tự tạo kết quả. Bấm “Kiểm tra lại kết nối” sau khi người vận hành bật dịch vụ.' }

const jobErrorCopy: Record<string, { title: string; detail: string }> = {
  LLM_QUOTA_EXCEEDED: { title: 'Model đã hết hạn mức', detail: 'Nhà cung cấp LLM báo hết hạn mức nên backend không đưa ra được quyết định. Hãy chọn model khác hoặc thử lại sau.' },
  LLM_PROVIDER_ERROR: { title: 'Nhà cung cấp LLM báo lỗi', detail: 'Backend không nhận được câu trả lời từ model nên không có quyết định. Có thể thử lại hoặc chọn model khác.' },
  LLM_INVALID_OUTPUT: { title: 'Model trả dữ liệu không hợp lệ', detail: 'Câu trả lời của model không đúng định dạng nên backend không dùng nó và không tự đoán nhãn.' },
  DEADLINE_EXCEEDED: { title: 'Phân tích quá thời hạn', detail: 'Job vượt thời hạn tối đa của backend nên không có quyết định.' },
  CANCELLED: { title: 'Phân tích đã bị hủy', detail: 'Job đã được hủy theo yêu cầu. Không có quyết định.' },
  INTERNAL: { title: 'Backend SmishX gặp lỗi nội bộ', detail: 'Không có quyết định cho lần phân tích này. Có thể thử lại.' },
}

function retryText(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined) return null
  if (seconds < 90) return `Backend đề nghị thử lại sau khoảng ${seconds} giây.`
  if (seconds < 5400) return `Backend đề nghị thử lại sau khoảng ${Math.round(seconds / 60)} phút.`
  return `Backend đề nghị thử lại sau khoảng ${Math.round(seconds / 3600)} giờ.`
}

const stepNames: Record<string, string> = {
  extract_urls_brands: 'Trích URL và thương hiệu từ tin nhắn', redirect_chain: 'Theo dõi chuỗi chuyển hướng', page_text: 'Đọc nội dung trang',
  page_summary: 'Tóm tắt trang', domain_info: 'Tra cứu thông tin tên miền (WHOIS)', screenshot_capture: 'Chụp ảnh trang', screenshot_description: 'Mô tả ảnh chụp',
  brand_search: 'Tìm tên miền chính thức của thương hiệu', final_decision: 'Đưa ra quyết định', user_explanation: 'Viết giải thích',
}

const recordedMissCopy = { title: 'Chưa có kết quả recorded cho tin này', detail: 'Dịch vụ phân tích đang offline nên chỉ phát lại được những tin đã ghi và duyệt, khớp chính xác từng ký tự. Hệ thống không tự tạo kết quả. Nhờ người vận hành bật dịch vụ rồi thử lại.' }

export function ErrorState({ code, recordedMiss = false, smishxBackend = false, retryAfterS }: { code: ApiError['code']; recordedMiss?: boolean; smishxBackend?: boolean; retryAfterS?: number | null }) {
  const copy = code === 'MODEL_NOT_READY' && recordedMiss ? recordedMissCopy : code === 'MODEL_NOT_READY' && smishxBackend ? backendOfflineCopy : code === 'NOT_FOUND' && smishxBackend ? expiredCopy : errorCopy[code] ?? errorCopy.INVALID_RESPONSE
  const retry = retryText(retryAfterS)
  return <div className="scanner-message scanner-error"><CircleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>{retry && <p data-testid="retry-after">{retry}</p>}</div></div>
}

// Live state of a SmishX job while it is queued or running.
export function JobProgress({ progress, slowAfterMs }: { progress: Progress; slowAfterMs: number }) {
  const step = progress.current_step
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(timer) }, [])
  const slow = now - progress.startedAt >= slowAfterMs
  return <article className="scanner-pending job-progress" data-testid="job-progress" data-phase={progress.phase}>
    <progress aria-label="Đang chờ kết quả phân tích" />
    <h3>{engineName(progress.engine_id)}{progress.model && <span className="job-model"> · <bdi>{progress.model}</bdi></span>}</h3>
    {progress.phase === 'submitting' && <p data-testid="job-phase">Đang gửi yêu cầu tới backend SmishX…</p>}
    {progress.phase === 'pending' && <p data-testid="job-phase">Đang chờ trong hàng đợi{progress.queue_position !== null && <> · vị trí <strong>{progress.queue_position}</strong></>}.</p>}
    {progress.phase === 'running' && <p data-testid="job-phase">Đang chạy{step ? <> · bước: <strong>{stepNames[step] ?? <bdi>{step}</bdi>}</strong></> : '.'}</p>}
    {slow && <p className="job-slow" data-testid="job-slow">Đang chờ lâu hơn dự kiến (quá {Math.round(slowAfterMs / 60_000)} phút). Job có thể vẫn chạy; bạn có thể tiếp tục chờ hoặc hủy. Web không tự dừng hay thử lại.</p>}
    <p className="job-note">Bạn có thể hủy bất cứ lúc nào; việc hủy chỉ là cố gắng hết sức phía backend.</p>
  </article>
}

const evidenceStatusText = { available: 'Có dữ liệu', unavailable: 'Chưa có dữ liệu', error: 'Lỗi thu thập' } as const
const traceStatusText = { completed: 'Hoàn tất', failed: 'Thất bại', skipped: 'Bỏ qua', timeout: 'Quá thời gian' } as const

function dataText(data: unknown): string {
  const text = JSON.stringify(data, null, 2) ?? ''
  return text.length > 1500 ? `${text.slice(0, 1500)}…` : text
}

// Every backend string is rendered as plain text. URLs are never turned into links.
function RichEvidence({ items }: { items: AnalysisResult['evidence'] }) {
  return <ul className="result-evidence rich" data-testid="evidence-list">{items.map((item, index) => <li key={index}>
    <div><strong>{item.kind}</strong><span className={`evidence-status ${item.status}`}>{evidenceStatusText[item.status]}</span>
      {item.fed_to_model != null && <span className={`evidence-fed ${item.fed_to_model ? 'yes' : 'no'}`}>{item.fed_to_model ? 'Đã đưa vào prompt quyết định' : 'Không đưa vào prompt quyết định'}</span>}</div>
    <p>{item.summary ?? 'Không có nội dung tóm tắt'}</p>
    <p className="result-source">Nguồn: <bdi>{item.source}</bdi>{item.url && <> · URL (chỉ hiển thị, không bấm được): <code>{item.url}</code></>}</p>
    {item.data != null && <pre className="evidence-data" tabIndex={0}>{dataText(item.data)}</pre>}
  </li>)}</ul>
}

function TraceList({ steps }: { steps: AnalysisResult['execution_trace'] }) {
  return <ol className="result-trace" data-testid="trace-list">{steps.map((step, index) => <li key={index} className={`trace-${step.status}`}>
    <span className={`trace-status ${step.status}`}>{traceStatusText[step.status]}</span>
    <strong>{stepNames[step.name] ?? <bdi>{step.name}</bdi>}</strong>
    <span className="result-source"> · <bdi>{step.source}</bdi>{step.latency_ms !== null && ` · ${Math.round(step.latency_ms).toLocaleString('vi-VN')} ms`}</span>
    {step.summary && <p>{step.summary}</p>}
  </li>)}</ol>
}

function Deviations({ provenance }: { provenance: NonNullable<AnalysisResult['provenance']> }) {
  const items = provenance.deviations ?? []
  if (!items.length) return null
  return <details className="provenance-deviations"><summary>Khác biệt so với paper ({items.length})</summary><ul>{items.map((item, index) => <li key={index}><bdi>{item}</bdi></li>)}</ul></details>
}

function JobError({ job, engine }: { job: AsyncAnalysis; engine?: EngineInfo }) {
  const code = job.error?.code ?? 'INTERNAL'
  const copy = jobErrorCopy[code] ?? jobErrorCopy.INTERNAL
  const model = engine?.models?.find(item => item.model_id === job.model)
  return <article className="engine-result" data-testid="result-smishx-agent" data-job-status="error">
    <h3 className="result-engine-name">{engineName('smishx-agent')}</h3>
    <ProvenanceBadge provenance={job.provenance} />
    <div className="scanner-message scanner-error"><CircleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p>
      <p className="result-source">Mã lỗi backend: <code>{code}</code> · model <bdi>{job.model}</bdi></p></div></div>
    <p className="result-missing" data-testid="no-decision">Không có quyết định: engine không đưa ra nhãn và web không tự suy ra.</p>
    {model?.data_notice && <p className="result-data-notice"><bdi>{model.data_notice}</bdi></p>}
    {job.warnings.length > 0 && <div className="result-warnings"><h4>Cảnh báo từ engine</h4><ul>{job.warnings.map((warning, index) => <li key={index}><bdi>{warning}</bdi></li>)}</ul></div>}
    {job.evidence.length > 0 ? <Disclosure title={`Xem bằng chứng đã thu được (${job.evidence.length})`}><RichEvidence items={job.evidence} /></Disclosure> : <p className="result-missing">Chưa thu được bằng chứng nào trước khi lỗi.</p>}
    {job.execution_trace.length > 0 && <Disclosure title={`Dấu vết thực thi (${job.execution_trace.length})`}><TraceList steps={job.execution_trace} /></Disclosure>}
  </article>
}

export function ProvenanceBadge({ provenance }: { provenance: AnalysisResult['provenance'] }) {
  if (!provenance) return null
  const when = provenance.run_at && !Number.isNaN(Date.parse(provenance.run_at)) ? new Date(provenance.run_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : provenance.run_at
  const recorded = provenance.source === 'recorded'
  return <div className="result-provenance" data-testid="provenance" data-source={provenance.source}>
    <p><span className={`provenance-badge ${provenance.source}`}>{recorded ? 'Recorded run' : 'Live agent'}</span>
      <span className="provenance-detail">{recorded ? `Phát lại bản ghi${provenance.model ? ` · ${provenance.model}` : ''}${when ? ` · ghi ngày ${when}` : ''}` : `Chạy trực tiếp${provenance.model ? ` · ${provenance.model}` : ''}${when ? ` · ${when}` : ''}`}</span></p>
    {recorded && <p>Đây là kết quả của một lần chạy thật trước đó, không phải phân tích mới.</p>}
    {!provenance.comparable_to_paper && <p>Không so sánh trực tiếp với kết quả trong paper.</p>}
    {provenance.provider && <p className="provenance-provider">Nhà cung cấp model: <bdi>{provenance.provider}</bdi></p>}
    <Deviations provenance={provenance} />
  </div>
}

// Written from the structured mode, never by translating backend prose.
function availabilityCopy(engine: EngineInfo) {
  if (engine.mode === 'recorded') return 'Dịch vụ phân tích đang offline, chỉ phát lại được tin đã ghi và duyệt (khớp từng ký tự). Nhờ người vận hành bật dịch vụ rồi bấm “Kiểm tra lại kết nối”.'
  if (isAsyncEngine(engine)) return 'Backend SmishX chưa sẵn sàng: server web không kết nối được hoặc backend báo chưa sẵn sàng. Web không tự tạo kết quả. Người vận hành cần bật dịch vụ, sau đó bấm “Kiểm tra lại kết nối”.'
  return engine.engine_id === 'smishx-agent'
    ? 'Chưa thể phân tích: không có dịch vụ SmishX đang kết nối và không có bản ghi để phát lại. Người vận hành cần bật dịch vụ, sau đó bấm “Kiểm tra lại kết nối”.'
    : 'Chưa thể phân tích: mô hình chưa được tích hợp vào backend. Bạn có thể đọc trang nghiên cứu trong lúc chờ.'
}

export function EngineAvailability({ engine, id }: { engine?: EngineInfo; id: string }) {
  return <div className="scanner-availability" data-testid={`availability-${id}`}>
    <div><h3>{engineName(id)}</h3><span className="scanner-engine-state"><span aria-hidden="true" className={`engine-dot ${engine?.ready ? 'ready' : ''}`} />{!engine ? 'Chưa xác định' : engine.mode === 'recorded' ? 'Offline · chỉ phát lại bản ghi' : engine.ready ? engine.mode === 'live' && id === 'smishx-agent' ? 'Sẵn sàng · Live agent' : 'Sẵn sàng' : 'Chưa sẵn sàng'}</span></div>
    {engine && (!engine.ready || engine.mode === 'recorded') && <><p>{availabilityCopy(engine)}</p>
      {engine.reason && <details className="scanner-original"><summary>Thông báo gốc từ backend</summary><p><bdi>{engine.reason}</bdi></p></details>}</>}
  </div>
}

// Summary lines come only from provenance, warnings and the trace; the original text stays intact.
function EngineNotes({ result }: { result: AnalysisResult }) {
  const { provenance, warnings } = result
  const lines: string[] = []
  if (provenance) lines.push(provenance.model ? `Mô hình LLM: ${provenance.model}.` : 'Engine không cho biết mô hình LLM đã dùng.')
  if (provenance && !provenance.comparable_to_paper) lines.push('Mô hình hoặc công cụ khác thiết lập của paper.')
  if (warnings.some(warning => /brand search skipped/i.test(warning)) || result.execution_trace.some(step => step.name === 'brand_search' && step.status === 'skipped'))
    lines.push('Đã bỏ qua bước tìm tên miền chính thức của thương hiệu (brand search).')
  if (!lines.length && !warnings.length) return null
  return <div className="result-warnings" data-testid="engine-notes"><h4>Lưu ý từ engine</h4>
    {lines.map(line => <p key={line}>{line}</p>)}
    {warnings.length > 0 && <Disclosure title={`Nguyên văn từ engine (${warnings.length})`}><ul>{warnings.map((warning, index) => <li key={index}><bdi>{warning}</bdi></li>)}</ul></Disclosure>}
  </div>
}

export function EngineOutcome({ outcome, engine, onInvestigate }: { outcome: Outcome; engine?: EngineInfo; onInvestigate?: () => void }) {
  const reduced = useReducedMotion()
  if (outcome.status === 'error' && outcome.job) return <JobError job={outcome.job} engine={engine} />
  if (outcome.status === 'error') return <article className="engine-result" data-testid={`result-${outcome.engine_id}`}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3><ErrorState code={outcome.error.code} recordedMiss={engine?.mode === 'recorded'} smishxBackend={isAsyncEngine(engine)} />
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
  return <m.article className="engine-result" data-testid={`result-${outcome.engine_id}`} initial={reduced ? false : { opacity: .7, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3>
    <ProvenanceBadge provenance={result.provenance} />
    <p className="result-label-caption">{outcome.engine_id === 'viguard-ml' ? 'Phân loại từ engine' : 'Kết luận từ engine'}</p>
    <p className={`result-verdict ${tone}`}><Icon size={24} aria-hidden="true" />{label ?? 'Chưa có kết luận'}</p>
    {outcome.engine_id === 'smishx-agent' && label && smishxLabelGloss[label] && <p className="result-label-gloss">Nhãn gốc của engine, nghĩa là {smishxLabelGloss[label]}.</p>}
    {outcome.status === 'partial' && <p className="result-partial">Kết quả một phần</p>}
    {!result.prediction && <p>Engine không cung cấp prediction cho lần phân tích này.</p>}
    {rich && result.prediction?.brand_impersonated && <p className="result-brand" data-testid="brand">Thương hiệu bị mạo danh: <strong><bdi>{result.prediction.brand_impersonated}</bdi></strong></p>}
    {rich && result.prediction?.urls && result.prediction.urls.length > 0 && <div className="result-urls" data-testid="decision-urls"><h4>URL model trích từ tin nhắn</h4>
      <ul>{result.prediction.urls.map((url, index) => <li key={index}><code>{url}</code></li>)}</ul>
      <p className="result-disclaimer">Chỉ hiển thị dạng chữ, không phải liên kết bấm được. Không mở nếu chưa chắc chắn.</p></div>}
    {explanation ? <div className="result-explanation">
      {rich && <h4 className="result-part">Giải thích</h4>}
      {explanation.summary ? <p data-testid="explanation-message">{explanation.summary}</p> : rich ? <p className="result-missing" data-testid="explanation-missing">Bước giải thích của engine không trả đoạn văn nào; web không thay bằng câu mặc định.</p> : <p>{explanation.summary}</p>}
      {rich && explanation.summary && <p className="result-language-note" data-testid="english-note">Giải thích bằng tiếng Anh theo prompt gốc của paper.</p>}
      {rich && explanation.brief_reason && <p className="result-brief" data-testid="brief-reason"><strong>Lý do ngắn:</strong> <bdi>{explanation.brief_reason}</bdi></p>}
      {rich && explanation.detailed_report && <Disclosure title="Xem báo cáo chi tiết"><p className="result-report" data-testid="detailed-report">{explanation.detailed_report}</p></Disclosure>}
      {explanation.advice.length > 0 && <div className="result-advice" data-testid="advice"><h4>{rich ? 'Lời khuyên' : 'Khuyến nghị từ engine'}</h4><ul>{explanation.advice.map((advice, index) => <li key={index}>{advice}</li>)}</ul></div>}
    </div> : <p className="result-missing">Engine không cung cấp giải thích</p>}
    <EngineNotes result={result} />
    {scores && Object.keys(scores).length > 0 && <Disclosure title="Điểm số từ model">
      <p className="result-disclaimer">Điểm số model không mặc định là xác suất hoặc độ tin cậy đã hiệu chuẩn.</p>
      <dl className="result-metadata">{Object.entries(scores).map(([name, score]) => <div key={name}><dt>{name}</dt><dd>{score.toLocaleString('vi-VN', { maximumFractionDigits: 6 })}</dd></div>)}</dl>
    </Disclosure>}
    {model?.data_notice && <p className="result-data-notice" data-testid="data-notice"><bdi>{model.data_notice}</bdi></p>}
    {rich && result.evidence.length > 0 && <Disclosure title={`Xem bằng chứng (${result.evidence.length})`}><RichEvidence items={result.evidence} /></Disclosure>}
    {rich && result.execution_trace.length > 0 && <Disclosure title={`Dấu vết thực thi (${result.execution_trace.length})`}><TraceList steps={result.execution_trace} /></Disclosure>}
    {rich ? null : result.evidence.length > 0 ? <Disclosure title={`Bằng chứng (${result.evidence.length})`}>
      <ul className="result-evidence">{result.evidence.map((item, index) => <li key={index}><div><strong>{item.kind}</strong><span>{({ available: 'Có dữ liệu', unavailable: 'Chưa có dữ liệu', error: 'Lỗi thu thập' })[item.status]}</span></div><p>{item.summary ?? 'Không có nội dung tóm tắt'}</p><p className="result-source">Nguồn: <bdi>{item.source}</bdi></p></li>)}</ul>
    </Disclosure> : <p className="result-missing">Không có bằng chứng trong phản hồi</p>}
    {onInvestigate && <button type="button" className="button secondary mt-6" onClick={onInvestigate}>Mở Investigation<span className="scanner-announcer"> — {engineName(result.engine_id)}</span></button>}
    <Disclosure title="Chi tiết phản hồi"><dl className="result-metadata">
      <div><dt>Engine version</dt><dd>{result.engine_version}</dd></div>
      {result.provenance?.endpoint_host && <div><dt>Endpoint LLM</dt><dd>{result.provenance.endpoint_host}</dd></div>}
      {result.prediction && <div><dt>Taxonomy</dt><dd>{result.prediction.taxonomy_version}</dd></div>}
      <div><dt>Analysis ID</dt><dd>{result.analysis_id}</dd></div>
      <div><dt>Thời gian xử lý</dt><dd>{result.latency_ms.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ms</dd></div>
      {result.explanation && <div><dt>Phương pháp giải thích</dt><dd>{result.explanation.method}</dd></div>}
      <div><dt>Bước thực thi được cung cấp</dt><dd>{result.execution_trace.length}</dd></div>
    </dl></Disclosure>
  </m.article>
}
