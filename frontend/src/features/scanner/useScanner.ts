import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../../lib/api/client'
import type { EngineInfo } from '../../lib/api/client'
import { engineIds, idsForMode, messageLimits, validComparison, validDiscovery, validResult, validateMessage } from './model'
import type { Mode, Outcome } from './model'
import { clearInvestigation, readInvestigation } from '../investigation/context'

// The SmishX agent runs real tools (redirects, WHOIS, page fetch, screenshot, several LLM calls).
const agentTimeoutMs = 100_000

type Connection = { status: 'checking' | 'disconnected'; engines: EngineInfo[] } | { status: 'connected'; engines: EngineInfo[] }
type Analysis = { status: 'idle' | 'pending' | 'cancelled' } | { status: 'error'; code: ApiError['code'] } | { status: 'done'; overall: 'completed' | 'partial' | 'error'; outcomes: Outcome[] }

export function useScanner(resumeKey?: unknown) {
  const [resume] = useState(() => readInvestigation(resumeKey))
  const [text, setText] = useState(resume.status === 'ready' ? resume.context.text : '')
  const [mode, setMode] = useState<Mode>(resume.status === 'ready' ? resume.context.mode : 'quick')
  const [connection, setConnection] = useState<Connection>({ status: 'checking', engines: [] })
  const [attempt, setAttempt] = useState(0)
  const [analysis, setAnalysis] = useState<Analysis>(resume.status === 'ready' ? resume.context.analysis : { status: 'idle' })
  const active = useRef<AbortController | null>(null)
  const revision = useRef(0)
  const discovery = useRef<AbortController | null>(null)

  useEffect(() => { if (resume.status !== 'ready') clearInvestigation() }, [resume])

  useEffect(() => {
    const controller = new AbortController()
    discovery.current = controller
    void Promise.all([api.health({ signal: controller.signal }), api.engines({ signal: controller.signal })])
      .then(([health, result]) => {
        if (controller.signal.aborted) return
        if (health.status !== 'ok' || health.api_version !== 'v1' || !validDiscovery(result.engines)) throw new ApiError('INVALID_RESPONSE')
        setConnection({ status: 'connected', engines: result.engines })
      })
      .catch(() => { if (!controller.signal.aborted) setConnection({ status: 'disconnected', engines: [] }) })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => () => { revision.current += 1; active.current?.abort() }, [])

  const selectedIds = idsForMode(mode)
  const selected = connection.engines.filter(engine => selectedIds.includes(engine.engine_id as typeof engineIds[number]))
  const ready = selected.filter(engine => engine.ready)
  const limits = (mode === 'compare' && ready.length ? ready : selected).map(engine => engine.max_text_codepoints)
  const max = Math.min(messageLimits.max, ...limits)
  const validation = validateMessage(text, max)
  const canRun = connection.status === 'connected' && ready.length > 0

  function invalidate() {
    clearInvestigation()
    revision.current += 1
    active.current?.abort()
    active.current = null
  }
  function changeText(value: string) {
    invalidate(); setText(value); setAnalysis({ status: 'idle' })
  }
  function changeMode(value: Mode) {
    if (value === mode) return
    invalidate(); setMode(value); setAnalysis({ status: 'idle' })
  }
  function cancel() {
    invalidate(); setAnalysis({ status: 'cancelled' })
  }
  function refresh() {
    if (connection.status === 'checking' || active.current) return
    discovery.current?.abort()
    setConnection({ status: 'checking', engines: [] }); setAttempt(value => value + 1)
  }
  function markUnavailable(outcomes: Outcome[]) {
    const unavailable = outcomes.filter(item => item.status === 'error' && item.error.code === 'MODEL_NOT_READY').map(item => item.engine_id)
    if (!unavailable.length) return
    setConnection(current => ({ ...current, engines: current.engines.map(engine => unavailable.includes(engine.engine_id)
      && engine.mode !== 'recorded'  // recorded replay stays available: a miss only means this message has no recording
      ? { ...engine, ready: false, mode: 'not_ready', reason: 'Engine vừa báo chưa sẵn sàng. Hãy kiểm tra lại trạng thái.' } : engine) }))
  }
  async function run() {
    if (active.current || validation || !canRun) return
    clearInvestigation()
    const controller = new AbortController()
    active.current = controller
    const current = ++revision.current
    setAnalysis({ status: 'pending' })
    try {
      if (mode === 'compare') {
        const response = await api.compare({ text }, { signal: controller.signal, timeoutMs: agentTimeoutMs })
        if (controller.signal.aborted || current !== revision.current) return
        if (!validComparison(response)) throw new ApiError('INVALID_RESPONSE')
        markUnavailable(response.engines)
        setAnalysis({ status: 'done', overall: response.status, outcomes: response.engines })
      } else {
        const id = selectedIds[0]
        const result = await api.analyze({ engine_id: id, text }, { signal: controller.signal, timeoutMs: id === 'smishx-agent' ? agentTimeoutMs : undefined })
        if (controller.signal.aborted || current !== revision.current) return
        if (!validResult(result, id)) throw new ApiError('INVALID_RESPONSE')
        setAnalysis({ status: 'done', overall: result.status, outcomes: [{ engine_id: id, status: result.status, result }] })
      }
    } catch (error) {
      if (controller.signal.aborted || current !== revision.current) return
      const code = error instanceof ApiError ? error.code : 'INVALID_RESPONSE'
      if (code === 'NETWORK_ERROR') setConnection({ status: 'disconnected', engines: [] })
      if (code === 'MODEL_NOT_READY') markUnavailable([{ engine_id: selectedIds[0], status: 'error', error: { code, message: '' } }])
      setAnalysis({ status: 'error', code })
    } finally {
      if (current === revision.current) active.current = null
    }
  }
  return { text, mode, connection, analysis, selected, canRun, max, validation, changeText, changeMode, refresh, run, cancel }
}
