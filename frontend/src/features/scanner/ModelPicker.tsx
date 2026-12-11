import { useId } from 'react'
import { Check, Clock, Minus } from 'lucide-react'
import type { EngineInfo, ModelOption } from '../../lib/api/client'
import { locale } from '../../lib/lang'
import { modelCopy } from './copy'

// The model picker only exists for SmishX, so it is always English.
const t = modelCopy.en
const statusMarks = { available: { tone: 'safe', Icon: Check }, rate_limited: { tone: 'caution', Icon: Clock }, unavailable: { tone: 'neutral', Icon: Minus } } as const
const fmt = (value: number, options?: Intl.NumberFormatOptions) => value.toLocaleString(locale('en'), options)
const percent = (value: number | null | undefined) => value === null || value === undefined ? '—' : `${fmt(value * 100, { maximumFractionDigits: 2 })}%`

function when(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return value ?? null
  return new Date(value).toLocaleString(locale('en'), { dateStyle: 'short', timeStyle: 'short' })
}

const isUsable = (model: ModelOption) => model.ready && model.status === 'available'

// The title is built only from facts the backend reports; it never ranks models.
function title(model: ModelOption, defaultModel: string | null | undefined) {
  const label = model.model_id === defaultModel ? t.recommended : model.kind === 'local' ? t.home : model.capabilities.includes('vision') ? t.online : t.textOnly
  return { label: label + (isUsable(model) ? '' : t.notNow), name: model.display_name.replace(/[()]/g, '') }
}

function DataNotice({ model }: { model: ModelOption }) {
  return model.data_notice ? <p className="model-data-notice" data-testid="model-data-notice"><bdi>{model.data_notice}</bdi></p> : null
}

function ModelDetails({ model, notice }: { model: ModelOption; notice: boolean }) {
  const { quota, benchmark } = model
  return <div className="model-details" data-testid={`model-details-${model.model_id}`}>
    <p><strong><bdi>{model.display_name}</bdi></strong></p>
    <p className="model-meta"><bdi>{model.provider}</bdi> · {model.kind === 'local' ? t.local : t.api}{model.capabilities.includes('vision') ? t.vision : t.noVision}</p>
    {model.reason && <p className="model-reason">{t.reason} <bdi>{model.reason}</bdi></p>}
    {quota && (quota.requests_per_day != null || quota.remaining_today_estimate != null) && <p className="model-quota">{t.quota}
      {quota.remaining_today_estimate != null && t.remaining(fmt(quota.remaining_today_estimate))}{quota.requests_per_day != null && t.perDay(fmt(quota.requests_per_day))}
      {quota.resets_at && t.resets(when(quota.resets_at) ?? '')}.
      {quota.remaining_today_estimate != null && quota.requests_per_day != null && <meter min={0} max={quota.requests_per_day} value={quota.remaining_today_estimate} aria-label={t.meter} />}</p>}
    {benchmark && <p className="model-benchmark">{t.measuredOn} <bdi>{benchmark.dataset ?? t.datasetFallback}</bdi>
      {benchmark.n != null && ` (n = ${fmt(benchmark.n)})`}: accuracy {percent(benchmark.accuracy)}, F1 {percent(benchmark.f1)}
      {benchmark.positive_class && t.positive(benchmark.positive_class)}.{' '}
      {benchmark.same_setup_as_served === false ? t.sameSetupFalse : benchmark.same_setup_as_served ? t.sameSetupTrue : null}
      {benchmark.measured_with && <> <span className="model-measured">{t.measuredWith} <bdi>{benchmark.measured_with}</bdi>.</span></>}</p>}
    {notice && <DataNotice model={model} />}
  </div>
}

export function ModelPicker({ engine, value, onChange, disabled }: { engine: EngineInfo; value: string | undefined; onChange: (id: string) => void; disabled: boolean }) {
  const name = useId()
  const models = engine.models ?? []
  if (!models.length) return null
  const selected = models.find(model => model.model_id === value)
  return <fieldset className="model-picker" data-testid="model-picker" disabled={disabled} lang="en">
    <legend>{t.legend}</legend>
    <p className="model-picker-hint">{t.hint}</p>
    <div className="model-list">{models.map(model => {
      const { tone, Icon } = statusMarks[model.status]
      const { label, name: modelName } = title(model, engine.default_model)
      return <div key={model.model_id} className="model-row">
        <label className={`model-option ${model.status}`} data-testid={`model-option-${model.model_id}`}>
          <input type="radio" name={name} value={model.model_id} checked={model.model_id === value} disabled={!isUsable(model)} onChange={() => onChange(model.model_id)} />
          <span className="model-title"><span className="model-name">{label} (<bdi>{modelName}</bdi>)</span></span>
          <span className={`model-status ${model.status}`} data-tone={tone} data-testid={`model-status-${model.model_id}`}><Icon size={14} aria-hidden="true" />{t.status[model.status]}</span>
        </label>
      </div>
    })}</div>
    {selected && <div className="model-selected"><strong>{t.selected} <bdi>{selected.display_name}</bdi></strong><DataNotice model={selected} /></div>}
    <details className="model-more"><summary>{t.details}</summary>
      {models.map(model => <ModelDetails key={model.model_id} model={model} notice={model.model_id !== value && !isUsable(model)} />)}
    </details>
    {engine.limits && <p className="model-limits" data-testid="engine-limits">{t.limits(fmt(engine.limits.daily_jobs_remaining), fmt(engine.limits.daily_jobs_limit))}</p>}
  </fieldset>
}
