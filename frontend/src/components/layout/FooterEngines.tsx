import type { EngineInfo } from '../../lib/api/client'
import { engineStateLabel } from '../../features/scanner/copy'
import { engineName } from '../../features/scanner/model'
import { langForEngine, langProps } from '../../lib/lang'

export type EngineStatus = { status: 'checking' | 'disconnected' | 'connected'; engines: EngineInfo[]; selected: readonly string[] }
export type PublishEngines = (value: EngineStatus | null) => void

// Shows the Scanner's own connection and selected engines. Pages without a selection make no request and no claim.
export function FooterEngines({ value }: { value: EngineStatus }) {
  return <span data-testid="footer-engines">{value.status === 'checking' ? 'Engine: đang kiểm tra'
    : value.status === 'disconnected' ? 'Engine: chưa xác định (mất kết nối)'
      : value.selected.map((id, index) => <span key={id}>{index > 0 && ' · '}<span {...langProps(langForEngine(id))}>{engineName(id)}: {engineStateLabel(value.engines.find(engine => engine.engine_id === id), id, langForEngine(id))}</span></span>)}</span>
}
