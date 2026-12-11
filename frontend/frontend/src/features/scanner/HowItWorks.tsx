import { Disclosure } from '../../components/motion/Patterns'
import type { EngineInfo } from '../../lib/api/client'
import { howCopy } from './copy'

// This explains the SmishX pipeline only, so it is English.
export function HowItWorks({ agentMode }: { agentMode: EngineInfo['mode'] | null }) {
  const t = howCopy.en
  return <div className="scanner-how" data-testid="how-it-works" lang="en"><Disclosure title={t.title}>
    <ol>{t.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    {agentMode === 'recorded' && <p>{t.current}</p>}
    <p>{t.noBrowse}</p>
    <p>{t.credit}</p>
  </Disclosure></div>
}
