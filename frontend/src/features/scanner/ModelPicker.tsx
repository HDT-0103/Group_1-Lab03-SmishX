import { useId } from 'react'
import type { EngineInfo, ModelOption } from '../../lib/api/client'

const statusText: Record<ModelOption['status'], string> = { available: 'Khả dụng', rate_limited: 'Tạm hết hạn mức', unavailable: 'Không khả dụng' }
const percent = (value: number | null | undefined) => value === null || value === undefined ? '—' : `${(value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`

function when(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return value ?? null
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}

function ModelDetails({ model }: { model: ModelOption }) {
  const { quota, benchmark } = model
  return <div className="model-details" data-testid={`model-details-${model.model_id}`}>
    {model.reason && <p className="model-reason">Lý do: <bdi>{model.reason}</bdi></p>}
    {quota && (quota.requests_per_day != null || quota.remaining_today_estimate != null) && <p className="model-quota">Hạn mức ước tính (backend tự đếm, nhà cung cấp có thể chặn sớm hơn):
      {quota.remaining_today_estimate != null && ` còn khoảng ${quota.remaining_today_estimate.toLocaleString('vi-VN')}`}{quota.requests_per_day != null && ` / ${quota.requests_per_day.toLocaleString('vi-VN')} lượt mỗi ngày`}
      {quota.resets_at && `, đặt lại ${when(quota.resets_at)}`}.</p>}
    {benchmark && <p className="model-benchmark">Đo trên <bdi>{benchmark.dataset ?? 'bộ dữ liệu của nhóm'}</bdi>
      {benchmark.n != null && ` (n = ${benchmark.n.toLocaleString('vi-VN')})`}: accuracy {percent(benchmark.accuracy)}, F1 {percent(benchmark.f1)}
      {benchmark.positive_class && `, lớp dương ${benchmark.positive_class}`}.{' '}
      {benchmark.same_setup_as_served === false ? 'Số đo này lấy từ một cách chạy khác với cách web đang gọi model nên có thể không còn đúng.' : benchmark.same_setup_as_served ? 'Cùng cách chạy với model đang phục vụ.' : null}
      {benchmark.measured_with && <> <span className="model-measured">Cách đo: <bdi>{benchmark.measured_with}</bdi>.</span></>}</p>}
    {model.data_notice && <p className="model-data-notice" data-testid="model-data-notice"><bdi>{model.data_notice}</bdi></p>}
  </div>
}

export function ModelPicker({ engine, value, onChange, disabled }: { engine: EngineInfo; value: string | undefined; onChange: (id: string) => void; disabled: boolean }) {
  const name = useId()
  const models = engine.models ?? []
  if (!models.length) return null
  const selected = models.find(model => model.model_id === value)
  return <fieldset className="model-picker" data-testid="model-picker" disabled={disabled}>
    <legend>Model LLM cho SmishX</legend>
    <p className="model-picker-hint">Mỗi lần phân tích dùng đúng một model. Nội dung SMS và ảnh chụp trang được gửi tới nhà cung cấp model bạn chọn.</p>
    <div className="model-list">{models.map(model => {
      const usable = model.ready && model.status === 'available'
      return <label key={model.model_id} className={`model-option ${model.status}`} data-testid={`model-option-${model.model_id}`}>
        <input type="radio" name={name} value={model.model_id} checked={model.model_id === value} disabled={!usable} onChange={() => onChange(model.model_id)} />
        <span className="model-name"><bdi>{model.display_name}</bdi>{model.model_id === engine.default_model && <em> · mặc định</em>}</span>
        <span className={`model-status ${model.status}`} data-testid={`model-status-${model.model_id}`}>{statusText[model.status]}</span>
        <span className="model-meta"><bdi>{model.provider}</bdi> · {model.kind === 'local' ? 'chạy local' : 'qua API'}{model.capabilities.includes('vision') ? ' · đọc được ảnh' : ' · không đọc ảnh'}</span>
      </label>
    })}</div>
    {models.filter(model => model !== selected && (model.status !== 'available' || !model.ready)).map(model => <div key={model.model_id} className="model-unusable"><strong><bdi>{model.display_name}</bdi></strong><ModelDetails model={model} /></div>)}
    {selected && <div className="model-selected"><strong>Đã chọn: <bdi>{selected.display_name}</bdi></strong><ModelDetails model={selected} /></div>}
    {engine.limits && <p className="model-limits" data-testid="engine-limits">Còn khoảng {engine.limits.daily_jobs_remaining.toLocaleString('vi-VN')} / {engine.limits.daily_jobs_limit.toLocaleString('vi-VN')} lượt phân tích hôm nay trên toàn dịch vụ.</p>}
  </fieldset>
}
