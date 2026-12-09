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
import { evidenceStatus, evidenceTitle } from './model'
import { Trace } from './Trace'
import './investigation.css'

const EvidenceGraph = lazy(() => import('./EvidenceGraph'))

class GraphBoundary extends Component<{ children: ReactNode; onList: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <div className="investigation-unavailable"><h3>Chưa thể mở sơ đồ</h3><p>Vẫn có thể đọc đầy đủ bằng chứng trong danh sách.</p><button type="button" className="button secondary" onClick={this.props.onList}>Dùng danh sách</button></div> : this.props.children
  }
}

export default function Investigation() {
  const location = useLocation()
  const key = typeof location.state?.investigationKey === 'string' ? location.state.investigationKey : undefined
  return <InvestigationSession key={key ?? 'direct'} contextKey={key} />
}

function InvestigationSession({ contextKey }: { contextKey?: string }) {
  const [read, setRead] = useState(() => readInvestigation(contextKey))
  const expiresAt = read.status === 'ready' ? read.context.createdAt + contextLifetimeMs : null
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
  return <div className="investigation"><Container>
    <header className="investigation-heading"><div><h1>Investigation</h1><p>Đọc nguồn, trạng thái và dấu vết của phản hồi.</p></div>
      <Link className="investigation-back" to="/scanner" state={read.status === 'ready' ? { scannerResumeKey: read.context.key } : undefined}>Trở về Scanner</Link>
    </header>
    {read.status === 'ready' ? <Workspace context={read.context} onClear={() => { clearInvestigation(); setRead({ status: 'missing' }) }} /> : <div className="investigation-empty" data-testid="investigation-empty">
      <div><h2>{read.status === 'expired' ? 'Ngữ cảnh đã hết hạn' : read.status === 'stale' ? 'Ngữ cảnh không còn khớp' : 'Chưa có kết quả để điều tra'}</h2>
        <p>{read.status === 'expired' ? 'Dữ liệu đã được bỏ khỏi bộ nhớ sau thời gian lưu tạm. Hãy trở về Scanner để tiếp tục.' : read.status === 'stale' ? 'Khóa tham chiếu thuộc một kết quả khác. Không thể dùng nó để mở phản hồi hiện tại.' : 'Mở Investigation từ một kết quả Scanner để xem đúng engine, tin nhắn và dữ liệu đi kèm.'}</p>
        <Link className="button" to="/scanner">Mở Scanner</Link></div>
      <div className="investigation-empty-note" data-theme="dark"><h3>Chỉ đọc dữ liệu đã nhận</h3><p>Trang này không tự chạy engine hay truy cập URL. Tải lại trang sẽ mất ngữ cảnh đang giữ trong bộ nhớ.</p><p>Chưa có phản hồi thì chưa có evidence hoặc execution trace để hiển thị.</p></div>
    </div>}
  </Container></div>
}

function Workspace({ context, onClear }: { context: InvestigationContext; onClear: () => void }) {
  const { result } = context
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
    <section className="investigation-context" aria-label="Ngữ cảnh phản hồi">
      <div className="investigation-case-heading"><div><h2>{engineName(result.engine_id)}</h2><p>{result.prediction?.label ?? 'Không có prediction'}<span>{result.status === 'partial' ? 'Kết quả một phần' : 'Phản hồi hoàn tất'}</span></p></div>
        <button type="button" className="investigation-text-button" onClick={onClear}>Xóa ngữ cảnh</button></div>
      <ProvenanceBadge provenance={result.provenance} />
      <dl className="investigation-case-metadata"><div><dt>Analysis ID</dt><dd>{result.analysis_id || 'Chưa được cung cấp'}</dd></div><div><dt>Engine version</dt><dd>{result.engine_version || 'Chưa được cung cấp'}</dd></div><div><dt>Thời gian xử lý</dt><dd>{result.latency_ms.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ms</dd></div></dl>
      {context.mode === 'compare' && <p className="investigation-context-note">Đang xem một engine của Compare. Các outcomes độc lập được giữ khi trở về Scanner{context.analysis.overall === 'partial' ? '; lần đối chiếu có kết quả một phần.' : '.'}</p>}
      <Disclosure title="Nội dung SMS đã phân tích"><p className="investigation-sms" dir="auto">{context.text}</p></Disclosure>
      <p className="investigation-retention">Chỉ lưu tạm trong bộ nhớ tối đa 15 phút; tải lại trang sẽ mất dữ liệu. Không có yêu cầu phân tích mới khi mở Investigation.</p>
    </section>
    <div className="investigation-desk" data-theme="dark">
      <section className="investigation-evidence" aria-labelledby="evidence-title"><header className="investigation-evidence-heading"><div><h2 id="evidence-title">Bằng chứng</h2><p>{result.evidence.length} mục trong phản hồi</p></div>
        {result.evidence.length > 0 && <div role="group" aria-label="Cách xem bằng chứng" className="evidence-view-switch"><button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')}>Sơ đồ</button><button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Danh sách</button></div>}
      </header>
      {result.evidence.length === 0 ? <div className="investigation-unavailable"><h3>Không có bằng chứng trong phản hồi</h3><p>Không dựng graph hay suy ra dữ liệu từ prediction hoặc explanation. Có thể đọc trace bên dưới nếu engine cung cấp.</p></div>
        : <><p className="evidence-association-note">Đường nối chỉ biểu thị bằng chứng thuộc phản hồi này. Không phải quan hệ suy luận hay xác minh giữa các mục.</p>
          {view === 'graph' ? <GraphBoundary onList={() => setView('list')}><Suspense fallback={<p className="graph-loading">Đang mở sơ đồ… Danh sách luôn có thể sử dụng.</p>}><EvidenceGraph result={result} selected={selected} onSelect={index => select(index)} /></Suspense></GraphBoundary>
            : <ul className="evidence-list" aria-label="Danh sách bằng chứng">{result.evidence.map((evidence, index) => <li key={index}><button type="button" aria-pressed={selected === index} onClick={() => select(index)}><strong>{evidenceTitle(evidence)}</strong><span>{evidenceStatus[evidence.status]}</span><small>ID: {evidence.id || 'Chưa được cung cấp'}</small></button></li>)}</ul>}
          <button type="button" className="investigation-text-button inspector-jump" onClick={() => inspector.current?.focus()}>Đến chi tiết bằng chứng đã chọn</button>
        </>}
      </section>
      <aside className="evidence-inspector" aria-labelledby="inspector-title"><h2 id="inspector-title" tabIndex={-1} ref={inspector}>Chi tiết bằng chứng</h2>
        <p className="inspector-announcer" role="status" aria-live="polite">{item ? `Đã chọn: ${evidenceTitle(item)}. ${evidenceStatus[item.status]}.` : 'Chưa có bằng chứng được chọn.'}</p>
        {item ? <m.div key={selected} data-testid="evidence-inspector-content" initial={reduced ? false : { opacity: .75, x: 4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: motionTokens.easing.out }}>
          <h3>{evidenceTitle(item)}</h3><p className={`evidence-inspector-status ${item.status}`}>{evidenceStatus[item.status]}</p>
          <p className="evidence-description">{item.summary ?? 'Engine không cung cấp mô tả cho mục này.'}</p>
          {item.fed_to_model != null && <p className={`evidence-fed ${item.fed_to_model ? 'yes' : 'no'}`}>{item.fed_to_model ? 'Đã đưa vào prompt quyết định của model.' : 'Không được đưa vào prompt quyết định.'}</p>}
          {item.url && <p className="result-source">URL (chỉ hiển thị, không bấm được): <code>{item.url}</code></p>}
          {item.data != null && <pre className="evidence-data" tabIndex={0}>{(JSON.stringify(item.data, null, 2) ?? '').slice(0, 1500)}</pre>}
          <dl><div><dt>Evidence ID</dt><dd>{item.id || 'Chưa được cung cấp'}</dd></div><div><dt>Nguồn do engine cung cấp</dt><dd><bdi>{item.source || 'Chưa được cung cấp'}</bdi></dd></div><div><dt>Engine</dt><dd>{engineName(result.engine_id)}</dd></div><div><dt>Thuộc phản hồi</dt><dd>{result.analysis_id || 'ID chưa được cung cấp'}</dd></div></dl>
          <p className="inspector-limits">“Có dữ liệu” không đồng nghĩa đã xác minh. Contract chưa có trường xác minh độc lập, thời điểm thu thập hoặc phương pháp kiểm chứng.</p>
        </m.div> : <p className="inspector-empty">Không có mục để kiểm tra. Không tự bổ sung nguồn hoặc metadata.</p>}
      </aside>
    </div>
    <Trace result={result} onSelect={index => select(index, true)} />
  </>
}
