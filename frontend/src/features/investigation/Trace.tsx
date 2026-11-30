import type { AnalysisResult } from '../../lib/api/client'
import { evidenceMatches, stepStatus } from './model'

export function Trace({ result, onSelect }: { result: AnalysisResult; onSelect: (index: number) => void }) {
  return <section className="investigation-trace" aria-labelledby="trace-title"><header><h2 id="trace-title">Dấu vết thực thi</h2><p>Chỉ hiển thị các bước trong phản hồi đã nhận. Không phải tiến trình trực tiếp.</p></header>
    {result.execution_trace.length === 0 ? <div className="investigation-unavailable"><h3>Chưa có execution trace</h3><p>Engine không cung cấp bước thực thi trong phản hồi này. Không thể suy ra tool calls hoặc quá trình điều tra.</p></div>
      : <><p className="trace-order-note">Thứ tự do engine trả về; contract chưa có timestamp để xác nhận trình tự thời gian giữa các bước.</p>
        <ol className="trace-list">{result.execution_trace.map((step, index) => <li key={index} data-testid={`trace-step-${index}`} className={`trace-step ${step.status}`}>
          <div className="trace-step-heading"><h3>{step.name || 'Bước chưa có tên'}</h3><span>{stepStatus[step.status]}</span></div>
          <p>{step.summary ?? 'Engine không cung cấp tóm tắt cho bước này.'}</p>
          <dl><div><dt>Step ID</dt><dd>{step.id || 'Chưa được cung cấp'}</dd></div><div><dt>Nguồn</dt><dd><bdi>{step.source || 'Chưa được cung cấp'}</bdi></dd></div><div><dt>Thời gian xử lý</dt><dd>{step.latency_ms === null ? 'Không được cung cấp' : `${step.latency_ms.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ms`}</dd></div></dl>
          {step.evidence_ids.length > 0 && <div className="trace-references"><p>Evidence IDs trong bước</p><ul>{step.evidence_ids.map((id, referenceIndex) => {
            const matches = evidenceMatches(result.evidence, id)
            return <li key={referenceIndex}>{matches.length === 1 ? <button type="button" className="investigation-text-button" onClick={() => onSelect(matches[0])}>Xem bằng chứng {id || '(ID trống)'}</button>
              : <span>{id || '(ID trống)'} — {matches.length ? 'ID trùng, chưa thể xác định một mục duy nhất' : 'không có trong phản hồi'}</span>}</li>
          })}</ul></div>}
        </li>)}</ol></>}
  </section>
}
