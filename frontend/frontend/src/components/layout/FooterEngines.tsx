import type { EngineInfo } from '../../lib/api/client'
import { engineStateLabel } from '../../features/scanner/copy'
import { engineName } from '../../features/scanner/model'

export type EngineStatus = { status: 'checking' | 'disconnected' | 'connected'; engines: EngineInfo[]; selected: readonly string[] }
export type PublishEngines = (value: EngineStatus | null) => void

// Shows the Scanner's own connection and selected engines. Pages without a selection make no request and no claim.
export function FooterEngines({ value }: { value: EngineStatus }) {
  return <span data-testid="footer-engines">{value.status === 'checking' ? 'Engine: checking'
    : value.status === 'disconnected' ? 'Engine: unknown (connection lost)'
      : value.selected.map((id, index) => <span key={id}>{index > 0 && ' · '}{engineName(id)}: {engineStateLabel(value.engines.find(engine => engine.engine_id === id), id, 'en')}</span>)}</span>
}
