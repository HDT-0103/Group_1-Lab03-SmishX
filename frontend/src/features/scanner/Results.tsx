import { m, useReducedMotion } from 'motion/react'
import { Check, CircleAlert, Diamond, Minus } from 'lucide-react'
import { Disclosure } from '../../components/motion/Patterns'
import { motionTokens } from '../../lib/motion'
import type { AnalysisResult, ApiError, EngineInfo } from '../../lib/api/client'
import { engineName, smishxLabelGloss } from './model'
import type { SmishxDemo } from './smishxDemo'
import type { Outcome } from './model'

const errorCopy: Record<ApiError['code'], { title: string; detail: string }> = {
  NETWORK_ERROR: { title: 'Mất kết nối khi gửi tin nhắn', detail: 'Kiểm tra lại kết nối backend, sau đó chủ động thử lại. Nội dung vẫn được giữ tại đây.' },
  TIMEOUT: { title: 'Yêu cầu đã quá thời gian chờ', detail: 'Chưa nhận được kết quả. Bạn có thể thử lại; yêu cầu trước có thể vẫn đang chạy trên máy chủ.' },
  CANCELLED: { title: 'Đã ngừng chờ phản hồi', detail: 'Trình duyệt đã hủy yêu cầu. Chưa có xác nhận tác vụ trên máy chủ đã dừng.' },
  INVALID_RESPONSE: { title: 'Phản hồi chưa đúng định dạng', detail: 'Không thể trình bày kết quả một cách tin cậy. Hãy kiểm tra kết nối và thử lại.' },
  MODEL_NOT_READY: { title: 'Engine chưa sẵn sàng', detail: 'Engine chưa thể phân tích tin nhắn. Kiểm tra lại trạng thái trước khi thử lại.' },
  ENGINE_NOT_FOUND: { title: 'Không tìm thấy engine', detail: 'Hãy kiểm tra lại danh sách engine từ backend.' },
  INVALID_REQUEST: { title: 'Nội dung chưa được API chấp nhận', detail: 'Kiểm tra nội dung và giới hạn ký tự trước khi gửi lại.' },
  REQUEST_TOO_LARGE: { title: 'Yêu cầu vượt giới hạn kích thước', detail: 'Hãy rút ngắn tin nhắn trước khi gửi lại.' },
  RATE_LIMITED: { title: 'Engine đang bận', detail: 'Hãy đợi rồi chủ động thử lại. Không có yêu cầu tự động gửi thêm.' },
  UPSTREAM_TIMEOUT: { title: 'Engine xử lý quá thời gian', detail: 'Engine chưa hoàn tất trong thời gian cho phép. Bạn có thể thử lại.' },
  UPSTREAM_FAILURE: { title: 'Engine chưa hoàn tất phân tích', detail: 'Không có kết luận cho lần xử lý này. Bạn có thể chủ động thử lại.' },
  INTERNAL_ERROR: { title: 'Chưa thể xử lý yêu cầu', detail: 'Backend gặp lỗi. Nội dung tin nhắn vẫn được giữ để bạn thử lại.' },
  NOT_FOUND: { title: 'Không tìm thấy tài nguyên', detail: 'Hãy kiểm tra lại kết nối backend.' },
  ARTIFACT_INVALID: { title: 'Artifact chưa hợp lệ', detail: 'Chưa thể sử dụng artifact từ engine. Hãy kiểm tra lại trạng thái.' },
}

const recordedMissCopy = { title: 'Chưa có kết quả recorded cho tin này', detail: 'Worker live đang offline và chỉ phát lại được những tin đã ghi và duyệt, khớp chính xác từng ký tự. Hệ thống không tự tạo kết quả. Hãy thử một ca demo có sẵn hoặc bật worker.' }

export function ErrorState({ code, recordedMiss = false }: { code: ApiError['code']; recordedMiss?: boolean }) {
  const copy = code === 'MODEL_NOT_READY' && recordedMiss ? recordedMissCopy : errorCopy[code] ?? errorCopy.INVALID_RESPONSE
  return <div className="scanner-message scanner-error"><CircleAlert size={20} aria-hidden="true" /><div><h3>{copy.title}</h3><p>{copy.detail}</p></div></div>
}

export function ProvenanceBadge({ provenance }: { provenance: AnalysisResult['provenance'] }) {
  if (!provenance) return null
  const when = provenance.run_at && !Number.isNaN(Date.parse(provenance.run_at)) ? new Date(provenance.run_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : provenance.run_at
  const recorded = provenance.source === 'recorded'
  return <div className="result-provenance" data-testid="provenance" data-source={provenance.source}>
    <p><span className={`provenance-badge ${provenance.source}`}>{recorded ? 'Recorded run' : 'Live agent'}</span>
      <span className="provenance-detail">{recorded ? `Phát lại bản ghi${provenance.model ? ` · ${provenance.model}` : ''}${when ? ` · ghi ngày ${when}` : ''}` : `Chạy trực tiếp${provenance.model ? ` · ${provenance.model}` : ''}${when ? ` · ${when}` : ''}`}</span></p>
    {recorded && <p>Đây là kết quả của một lần chạy thật trước đó, không phải phân tích mới.</p>}
    {!provenance.comparable_to_paper && <p>Model khác GPT-4o, không so sánh trực tiếp với paper.</p>}
  </div>
}

export function EngineAvailability({ engine, id }: { engine?: EngineInfo; id: string }) {
  return <div className="scanner-availability" data-testid={`availability-${id}`}>
    <div><h3>{engineName(id)}</h3><span className="scanner-engine-state"><span aria-hidden="true" className={`engine-dot ${engine?.ready ? 'ready' : ''}`} />{!engine ? 'Chưa xác định' : engine.mode === 'recorded' ? 'Worker offline · chỉ phát lại bản ghi' : engine.ready ? engine.mode === 'live' && id === 'smishx-agent' ? 'Sẵn sàng · Live agent' : 'Sẵn sàng' : 'Chưa sẵn sàng'}</span></div>
    {engine && (!engine.ready || engine.mode === 'recorded') && <p>{engine.reason || 'Engine chưa cung cấp lý do. Hãy kiểm tra lại trạng thái.'}</p>}
  </div>
}

function DemoCheck({ demo, label }: { demo: SmishxDemo; label: string }) {
  const match = label === demo.expectedLabel
  return <p className="result-demo-check" data-testid="demo-check" data-match={match}>Ca demo: nhóm kỳ vọng <strong>{demo.expectedLabel}</strong>, model trả <strong>{label}</strong> ({match ? 'khớp' : 'lệch'}; ghi bằng {demo.model}).{' '}
    Nhãn kỳ vọng do nhóm soạn, chỉ để minh họa, không phải ground truth.{demo.outsidePaper ? ' Ca tiếng Việt là thử nghiệm ngoài paper.' : ''}</p>
}

export function EngineOutcome({ outcome, engine, demo, onInvestigate }: { outcome: Outcome; engine?: EngineInfo; demo?: SmishxDemo; onInvestigate?: () => void }) {
  const reduced = useReducedMotion()
  if (outcome.status === 'error') return <article className="engine-result" data-testid={`result-${outcome.engine_id}`}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3><ErrorState code={outcome.error.code} recordedMiss={engine?.mode === 'recorded'} />
  </article>
  const result = outcome.result
  const label = result.prediction?.label
  const knownMlLabel = outcome.engine_id === 'viguard-ml' && label && engine?.labels.includes(label)
  const tone = knownMlLabel && label === 'Safe' ? 'safe' : knownMlLabel && label === 'Advertisement' ? 'advertisement' : knownMlLabel && label === 'Scam' ? 'scam' : 'neutral'
  const Icon = { safe: Check, advertisement: Diamond, scam: CircleAlert, neutral: Minus }[tone]
  const scores = result.prediction?.scores
  return <m.article className="engine-result" data-testid={`result-${outcome.engine_id}`} initial={reduced ? false : { opacity: .7, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>
    <h3 className="result-engine-name">{engineName(outcome.engine_id)}</h3>
    <ProvenanceBadge provenance={result.provenance} />
    <p className="result-label-caption">{outcome.engine_id === 'viguard-ml' ? 'Phân loại từ engine' : 'Kết luận từ engine'}</p>
    <p className={`result-verdict ${tone}`}><Icon size={24} aria-hidden="true" />{label ?? 'Chưa có kết luận'}</p>
    {outcome.engine_id === 'smishx-agent' && label && smishxLabelGloss[label] && <p className="result-label-gloss">Nhãn gốc của worker, nghĩa là {smishxLabelGloss[label]}.</p>}
    {demo && label && <DemoCheck demo={demo} label={label} />}
    {outcome.status === 'partial' && <p className="result-partial">Kết quả một phần</p>}
    {!result.prediction && <p>Engine không cung cấp prediction cho lần phân tích này.</p>}
    {result.explanation ? <div className="result-explanation"><p>{result.explanation.summary}</p>
      {result.explanation.advice.length > 0 && <div className="result-advice"><h4>Khuyến nghị từ engine</h4><ul>{result.explanation.advice.map((advice, index) => <li key={index}>{advice}</li>)}</ul></div>}
    </div> : <p className="result-missing">Engine không cung cấp giải thích</p>}
    {result.warnings.length > 0 && <div className="result-warnings"><h4>Lưu ý từ engine</h4><ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
    {scores && Object.keys(scores).length > 0 && <Disclosure title="Điểm số từ model">
      <p className="result-disclaimer">Điểm số model không mặc định là xác suất hoặc độ tin cậy đã hiệu chuẩn.</p>
      <dl className="result-metadata">{Object.entries(scores).map(([name, score]) => <div key={name}><dt>{name}</dt><dd>{score.toLocaleString('vi-VN', { maximumFractionDigits: 6 })}</dd></div>)}</dl>
    </Disclosure>}
    {result.evidence.length > 0 ? <Disclosure title={`Bằng chứng (${result.evidence.length})`}>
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
