import { useEffect, useId, useRef, useState } from 'react'
import { m, useReducedMotion } from 'motion/react'
import { Link, useLocation, useNavigate } from 'react-router'
import { RefreshCw, ScanLine, X } from 'lucide-react'
import { Container } from '../../components/ui/Primitives'
import { Tabs } from '../../components/ui/Tabs'
import { motionTokens } from '../../lib/motion'
import { EngineAvailability, EngineOutcome, ErrorState, JobProgress } from './Results'
import { ModelPicker } from './ModelPicker'
import { slowAfterMs } from './asyncJob'
import { HowItWorks } from './HowItWorks'
import { engineName, idsForMode, isAsyncEngine, modes } from './model'
import { useScanner } from './useScanner'
import { prepareInvestigation } from '../investigation/context'
import './scanner.css'

const samples = [
  { name: 'Lời nhắn', text: 'Ví dụ hư cấu: Chiều nay mình gặp nhau lúc 17 giờ ở thư viện nhé. Nếu đến muộn, mình sẽ nhắn lại.' },
  { name: 'Ưu đãi', text: 'Ví dụ hư cấu: Cửa hàng Mây gửi bạn ưu đãi cho bộ sưu tập cuối tuần. Xem thông tin tại cua-hang.example.' },
  { name: 'Yêu cầu xác minh', text: 'Ví dụ hư cấu: Tài khoản minh họa của bạn cần được xác minh ngay. Truy cập xac-minh.example để làm theo hướng dẫn. Đây là nội dung phục vụ kiểm thử giao diện.' },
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
  const invalid = touched && scanner.validation !== null
  const pending = analysis.status === 'pending'
  const progress = analysis.status === 'pending' ? analysis.progress : undefined
  const blocked = !scanner.canRun || pending
  const selectedIds = idsForMode(mode)
  const smishx = connection.engines.find(engine => engine.engine_id === 'smishx-agent')
  const agentSelected = selectedIds.includes('smishx-agent')
  const agentMode = agentSelected && smishx?.ready ? smishx.mode : null
  const asyncAgent = agentSelected && smishx?.ready === true && isAsyncEngine(smishx)
  useEffect(() => { const previous = document.title; document.title = 'Scanner SMS | ViGuard'; return () => { document.title = previous } }, [])
  const announcement = analysis.status === 'done' ? analysis.overall === 'partial' ? 'Đã nhận kết quả một phần. Đọc riêng kết quả của từng engine.' : analysis.overall === 'error' ? mode === 'compare' ? 'Cả hai engine chưa hoàn tất phân tích.' : 'Engine chưa đưa ra kết luận.' : 'Đã nhận kết quả phân tích.'
    : analysis.status === 'cancelled' ? 'Đã ngừng chờ phản hồi. Chưa xác nhận tác vụ trên máy chủ đã dừng.'
      : analysis.status === 'error' ? 'Yêu cầu phân tích chưa hoàn tất. Xem thông báo trong vùng kết quả.' : ''

  return <div className="scanner" data-testid="scanner"><Container>
    <header className="scanner-heading"><div><h1>Scanner SMS</h1><p>Đọc kỹ nội dung trước khi làm theo.</p></div>
      <div className="scanner-connection"><span className="scanner-connection-text"><span aria-hidden="true" className={`engine-dot ${connection.status === 'connected' ? 'ready' : ''}`} />{connection.status === 'checking' ? 'Đang kiểm tra kết nối…' : connection.status === 'connected' ? 'Đã kết nối API v1' : 'Chưa kết nối được backend.'}</span>
        <button type="button" className="scanner-text-button" aria-disabled={connection.status === 'checking' || pending} onClick={scanner.refresh}><RefreshCw size={14} aria-hidden="true" />Kiểm tra lại kết nối</button>
      </div>
    </header>
    <div className="scanner-announcer" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
    <Tabs label="Chế độ phân tích" className="scanner-tabs" selectedIndex={modes.findIndex(item => item.id === mode)} onSelect={index => scanner.changeMode(modes[index].id)}
      items={modes.map(item => ({ label: item.label, content: <div className="scanner-mode-intro"><p className="scanner-mode-description">{item.description}</p><p className="scanner-mode-availability">{connection.status === 'checking' ? 'Đang kiểm tra engine…' : connection.status === 'disconnected' ? 'Cần kết nối lại backend' : !scanner.canRun ? 'Engine chưa sẵn sàng để phân tích' : mode === 'compare' && scanner.selected.some(engine => !engine.ready) ? 'Một engine sẵn sàng; kết quả được trả riêng' : 'Sẵn sàng phân tích'}</p>{item.id !== 'quick' && <HowItWorks agentMode={smishx?.ready ? smishx.mode : null} />}</div> }))}
      sharedContent={<div className={`scanner-workspace ${mode === 'compare' ? 'is-compare' : ''}`}>
        <form className="scanner-input" noValidate onSubmit={event => {
          event.preventDefault()
          if (pending || !scanner.canRun) return
          setTouched(true)
          if (scanner.validation) { input.current?.focus(); return }
          void scanner.run()
        }}>
          <div className="scanner-input-heading"><h2><label htmlFor={fieldId}>Tin nhắn SMS</label></h2><button type="button" className="scanner-text-button" aria-disabled={!scanner.text} onClick={() => {
            if (!scanner.text) return
            scanner.changeText(''); setTouched(false); setSample(''); input.current?.focus()
          }}><X size={14} aria-hidden="true" />Xóa nội dung</button></div>
          <p className="scanner-input-hint" id={`${fieldId}-hint`}>Dán tin nhắn cần kiểm tra. Không gửi OTP, mật khẩu, thông tin cá nhân hoặc chi tiết tài chính nhạy cảm.</p>
          <textarea ref={input} id={fieldId} name="sms" required autoComplete="off" spellCheck={false} dir="auto"
            aria-invalid={invalid} aria-describedby={`${fieldId}-hint ${fieldId}-count${invalid ? ` ${fieldId}-error` : ''}`}
            placeholder="Nhập hoặc dán nội dung SMS tại đây…" value={scanner.text}
            onChange={event => { scanner.changeText(event.target.value); setSample('') }} onBlur={() => { if (scanner.text) setTouched(true) }} />
          <div className="scanner-input-meta"><span>{sample ? 'Nội dung mẫu hư cấu' : 'Nội dung chỉ được gửi khi bạn phân tích'}</span><span id={`${fieldId}-count`} data-testid="character-count" className={invalid ? 'input-count-invalid' : ''}>{Array.from(scanner.text).length.toLocaleString('vi-VN')} / {scanner.max.toLocaleString('vi-VN')} ký tự Unicode</span></div>
          <div className="scanner-validation" aria-live="polite"><p id={`${fieldId}-error`}>{invalid ? scanner.validation : ''}</p></div>
          <fieldset className="scanner-samples"><legend>Thử với tin nhắn hư cấu</legend><div>{samples.map(item => <button key={item.name} type="button" aria-pressed={sample === item.name} onClick={() => {
            scanner.changeText(item.text); setSample(item.name); setTouched(false)
          }}>{item.name}</button>)}</div><p>Các mẫu chỉ để thử thao tác, chưa có nhãn hay kết luận từ model. Tên miền .example không phải liên kết.</p></fieldset>
          {asyncAgent && smishx && mode === 'deep' && <ModelPicker engine={smishx} value={scanner.model} onChange={scanner.chooseModel} disabled={pending} />}
          {asyncAgent && mode === 'compare' && <p className="scanner-agent-notice" data-testid="compare-model-note">Trong Compare, SmishX dùng model mặc định{scanner.model ? <>: <bdi>{scanner.model}</bdi></> : ''}. Kết quả từng engine hiện ngay khi engine đó xong; hai taxonomy không được gộp.</p>}
          {agentMode === 'live' && <p className="scanner-agent-notice" data-testid="live-notice">Live agent gửi nội dung SMS tới dịch vụ phân tích SmishX và các bên thứ ba mà dịch vụ dùng (hiện là Jina Reader và một API LLM). Dịch vụ này tải các URL trong tin trong sandbox cô lập. Chỉ dùng tin hư cấu hoặc tin không nhạy cảm.</p>}
          {agentMode === 'recorded' && <p className="scanner-agent-notice" data-testid="recorded-notice">Dịch vụ phân tích đang offline. SmishX chỉ phát lại tin đã ghi, khớp chính xác từng ký tự; tin khác sẽ báo không có kết quả recorded.</p>}
          <div className="scanner-submit-row"><m.button type="submit" className="button scanner-submit" aria-disabled={blocked} aria-describedby={`${fieldId}-submit-hint`} whileTap={reduced || blocked ? undefined : { scale: .98 }} transition={{ duration: motionTokens.duration.instant }}>
            {pending ? <><span aria-hidden="true" className="request-spinner" />Đang phân tích</> : <><ScanLine size={18} aria-hidden="true" />Phân tích SMS</>}
          </m.button>{pending && <button type="button" className="scanner-text-button" onClick={scanner.cancel}>{progress?.length ? 'Hủy phân tích' : 'Ngừng chờ'}</button>}</div>
          <p className="scanner-submit-hint" id={`${fieldId}-submit-hint`}>{connection.status === 'checking' ? 'Đợi kiểm tra kết nối để biết engine có thể sử dụng.' : connection.status === 'disconnected' ? 'Kiểm tra lại kết nối backend để tiếp tục.' : !scanner.canRun ? 'Chưa thể phân tích: engine được chọn chưa sẵn sàng.' : mode === 'compare' && scanner.selected.some(engine => !engine.ready) ? 'Có thể phân tích bằng engine sẵn sàng. Engine còn lại sẽ có trạng thái riêng.' : 'Chỉ gửi một yêu cầu khi bạn chủ động phân tích.'}</p>
        </form>
        <section className="scanner-results" data-theme="dark" aria-labelledby={`${fieldId}-results`} aria-busy={pending}>
          <header className="scanner-results-heading"><h2 id={`${fieldId}-results`}>Kết quả phân tích</h2><span>{mode === 'compare' ? 'Hai engine độc lập' : engineName(selectedIds[0])}</span></header>
          <div className="scanner-result-content">
            {analysis.status === 'done' ? <>
              <p className="scanner-result-summary">{analysis.overall === 'partial' ? 'Đã nhận kết quả một phần' : analysis.overall === 'error' ? mode === 'compare' ? 'Chưa có kết luận từ hai engine' : 'Engine chưa đưa ra kết luận' : 'Đã nhận phản hồi từ engine'}</p>
              <div className={`scanner-outcomes ${mode === 'compare' ? 'comparison' : ''}`}>{selectedIds.map(id => {
                const outcome = analysis.outcomes.find(item => item.engine_id === id)
                return outcome && <EngineOutcome key={id} outcome={outcome} engine={connection.engines.find(engine => engine.engine_id === id)} onInvestigate={() => {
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
                return outcome ? <EngineOutcome key={id} outcome={outcome} engine={connection.engines.find(engine => engine.engine_id === id)} />
                  : live ? <JobProgress key={id} progress={live} slowAfterMs={smishx?.models?.find(item => item.model_id === live.model)?.kind === 'local' ? slowAfterMs.local : slowAfterMs.api} /> : <div key={id} className="scanner-pending"><progress aria-label="Đang chờ kết quả phân tích" /><h3>{engineName(id)}</h3><p>Đang chờ phản hồi.</p></div>
              })}</div>
            </> : pending ? <div className="scanner-pending"><progress aria-label="Đang chờ kết quả phân tích" /><h3>Đang chờ phản hồi</h3><p>Engine đang xử lý yêu cầu. Kết luận sẽ xuất hiện khi backend trả kết quả.</p><p>Bạn có thể ngừng chờ. Trình duyệt không xác nhận việc dừng tác vụ trên máy chủ.</p></div>
              : analysis.status === 'error' ? <ErrorState code={analysis.code} retryAfterS={analysis.retryAfterS} smishxBackend={agentSelected && isAsyncEngine(smishx)} recordedMiss={smishx?.mode === 'recorded' && agentSelected} />
                : analysis.status === 'cancelled' ? <ErrorState code="CANCELLED" />
                  : <div className="scanner-idle"><h3>Chưa có kết luận</h3><p>{connection.status === 'disconnected' ? 'Chưa kết nối được backend. Nội dung bạn nhập vẫn được giữ tại đây.' : scanner.canRun ? 'Nhập một tin nhắn và chọn Phân tích SMS để nhận phản hồi từ engine.' : 'Bạn có thể nhập và thử các mẫu tin nhắn. Phân tích sẽ khả dụng khi engine sẵn sàng.'}</p></div>}
            {analysis.status !== 'pending' && analysis.status !== 'done' && <div className="scanner-readiness">{selectedIds.map(id => <EngineAvailability key={id} id={id} engine={connection.engines.find(engine => engine.engine_id === id)} />)}</div>}
            {connection.status === 'connected' && !scanner.canRun && analysis.status === 'idle' && <Link className="scanner-research-link" to={mode === 'compare' ? '/research' : `/research/${mode === 'quick' ? 'viguard' : 'lab03'}`}>Tìm hiểu nghiên cứu trong lúc chờ</Link>}
          </div>
          <p className="scanner-result-footnote">{mode === 'compare' ? 'Giữ nguyên taxonomy từng engine. Không gộp điểm số hoặc suy ra engine tốt hơn từ một tin nhắn.' : 'Kết quả AI có giới hạn. Hãy xác minh yêu cầu đáng ngờ qua kênh chính thức.'}</p>
        </section>
      </div>} />
    <aside className="scanner-boundary"><p>{agentMode === 'live' ? 'Trình duyệt của bạn không mở URL trong SMS; ở chế độ Live agent, dịch vụ phân tích SmishX tải URL trong sandbox cô lập.' : 'Không tự mở URL trong SMS.'} Không lưu nội dung trên trình duyệt. Khi engine chưa sẵn sàng, không có suy luận được thực hiện.</p></aside>
  </Container></div>
}
