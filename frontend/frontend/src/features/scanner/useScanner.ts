import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../../lib/api/client'
import type { EngineInfo } from '../../lib/api/client'
import { defaultMode, engineIds, idsForMode, isAsyncEngine, isModeEnabled, messageLimits, validComparison, validDiscovery, validResult, validateMessage } from './model'
import type { EngineId, Mode, Outcome } from './model'
import { runSmishxJob } from './asyncJob'
import type { Progress } from './asyncJob'
import { clearInvestigation, readInvestigation } from '../investigation/context'

// The SmishX agent runs real tools (redirects, WHOIS, page fetch, screenshot, several LLM calls).
const agentTimeoutMs = 100_000

type Connection = { status: 'checking' | 'disconnected'; engines: EngineInfo[] } | { status: 'connected'; engines: EngineInfo[] }
// While a SmishX job runs, `progress` shows its live state and `outcomes` holds engines that already finished (Compare).
type Analysis = { status: 'idle' | 'cancelled' } | { status: 'pending'; progress?: Progress[]; outcomes?: Outcome[] } | { status: 'error'; code: ApiError['code']; retryAfterS?: number | null } | { status: 'done'; overall: 'completed' | 'partial' | 'error'; outcomes: Outcome[] }

export function useScanner(resumeKey?: unknown) {
  const [resume] = useState(() => readInvestigation(resumeKey))
  const [text, setText] = useState(resume.status === 'ready' ? resume.context.text : '')
  const [mode, setMode] = useState<Mode>(resume.status === 'ready' && isModeEnabled(resume.context.mode) ? resume.context.mode : defaultMode)
  const [connection, setConnection] = useState<Connection>({ status: 'checking', engines: [] })
  const [attempt, setAttempt] = useState(0)
  const [analysis, setAnalysis] = useState<Analysis>(resume.status === 'ready' && isModeEnabled(resume.context.mode) ? resume.context.analysis : { status: 'idle' })
  const active = useRef<AbortController | null>(null)
  const revision = useRef(0)
  const discovery = useRef<AbortController | null>(null)
  const jobs = useRef(new Set<string>())  // unfinished SmishX jobs, cancelled best-effort on cancel/unmount
  const [chosenModel, setChosenModel] = useState<string | undefined>()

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

  useEffect(() => () => { revision.current += 1; active.current?.abort(); cancelJobs() }, [])

  function cancelJobs() {
    for (const id of jobs.current) void api.cancelAnalysis(id).catch(() => undefined)
    jobs.current.clear()
  }

  const selectedIds = idsForMode(mode)
  const selected = connection.engines.filter(engine => selectedIds.includes(engine.engine_id as typeof engineIds[number]))
  const ready = selected.filter(engine => engine.ready)
  const limits = (mode === 'compare' && ready.length ? ready : selected).map(engine => engine.max_text_codepoints)
  const max = Math.min(messageLimits.max, ...limits)
  const validation = validateMessage(text, max, mode === 'deep' ? 'en' : 'vi')
  const canRun = connection.status === 'connected' && ready.length > 0
  const smishx = connection.engines.find(engine => engine.engine_id === 'smishx-agent')
  const asyncAgent = smishx?.ready === true && isAsyncEngine(smishx)
  const usable = (id: string | undefined) => smishx?.models?.find(item => item.model_id === id && item.ready && item.status === 'available')
  const model = usable(chosenModel)?.model_id ?? usable(smishx?.default_model ?? undefined)?.model_id ?? smishx?.models?.find(item => item.ready && item.status === 'available')?.model_id

  function invalidate() {
    clearInvestigation()
    revision.current += 1
    active.current?.abort()
    active.current = null
    cancelJobs()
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
  function refresh(force = false) {
    if (!force && (connection.status === 'checking' || active.current)) return
    discovery.current?.abort()
    setConnection({ status: 'checking', engines: [] }); setAttempt(value => value + 1)
  }
  function markUnavailable(outcomes: Outcome[]) {
    const unavailable = outcomes.filter(item => item.status === 'error' && item.error.code === 'MODEL_NOT_READY').map(item => item.engine_id)
    if (!unavailable.length) return
    setConnection(current => ({ ...current, engines: current.engines.map(engine => unavailable.includes(engine.engine_id)
      && engine.mode !== 'recorded'  // recorded replay stays available: a miss only means this message has no recording
      ? { ...engine, ready: false, mode: 'not_ready', reason: null } : engine) }))
  }
  const overallOf = (outcomes: Outcome[]): 'completed' | 'partial' | 'error' => {
    const success = outcomes.filter(item => item.status !== 'error')
    return success.length === 0 ? 'error' : outcomes.length === 2 && success.length === 2 && success.every(item => item.status === 'completed') ? 'completed' : 'partial'
  }
  const failure = (id: EngineId, error: unknown): Outcome => {
    const code = error instanceof ApiError ? error.code : 'INVALID_RESPONSE'
    return { engine_id: id, status: 'error', error: { code: code as never, message: '', ...(error instanceof ApiError && error.retryAfterS !== null ? { retry_after_s: error.retryAfterS } : {}) } }
  }

  // SmishX runs as an async job. In Compare each engine is shown the moment it finishes; the engines
  // stay independent (no ensemble, no label mapping).
  async function runAsync(controller: AbortController, current: number) {
    const finished: Outcome[] = []
    const progress = new Map<string, Progress>()
    const publish = () => {
      if (controller.signal.aborted || current !== revision.current) return
      setAnalysis({ status: 'pending', outcomes: [...finished], progress: [...progress.values()] })
    }
    const finish = (outcome: Outcome) => { finished.push(outcome); progress.delete(outcome.engine_id); publish() }
    const smishxTask = async (): Promise<Outcome> => {
      try {
        const outcome = await runSmishxJob(text, model, controller.signal, update => { progress.set(update.engine_id, update); publish() }, id => jobs.current.add(id))
        if (outcome.job) jobs.current.delete(outcome.job.analysis_id)
        if (outcome.status !== 'error' && !validResult(outcome.result, 'smishx-agent')) throw new ApiError('INVALID_RESPONSE')
        return outcome
      } catch (error) {
        if (controller.signal.aborted) throw error
        if (error instanceof ApiError && error.code === 'MODEL_NOT_READY') markUnavailable([failure('smishx-agent', error)])
        if (mode !== 'compare') throw error
        return failure('smishx-agent', error)
      }
    }
    const viguardTask = async (): Promise<Outcome> => {
      const engine = connection.engines.find(item => item.engine_id === 'viguard-ml')
      if (!engine?.ready) return failure('viguard-ml', new ApiError('MODEL_NOT_READY', 503, 'viguard-ml'))
      try {
        const result = await api.analyze({ engine_id: 'viguard-ml', text }, { signal: controller.signal })
        if (!validResult(result, 'viguard-ml')) throw new ApiError('INVALID_RESPONSE')
        return { engine_id: 'viguard-ml', status: result.status, result }
      } catch (error) {
        if (controller.signal.aborted) throw error
        return failure('viguard-ml', error)
      }
    }
    if (mode === 'compare') {
      progress.set('smishx-agent', { engine_id: 'smishx-agent', model: model ?? '', analysisId: null, phase: 'submitting', queue_position: null, current_step: null, startedAt: Date.now() })
      publish()
      await Promise.all([viguardTask().then(finish), smishxTask().then(finish)])
      if (controller.signal.aborted || current !== revision.current) return
      const outcomes = engineIds.map(id => finished.find(item => item.engine_id === id)!)
      if (!validComparison({ status: overallOf(outcomes), engines: outcomes })) throw new ApiError('INVALID_RESPONSE')
      markUnavailable(outcomes)
      setAnalysis({ status: 'done', overall: overallOf(outcomes), outcomes })
    } else {
      const outcome = await smishxTask()
      if (controller.signal.aborted || current !== revision.current) return
      setAnalysis({ status: 'done', overall: outcome.status, outcomes: [outcome] })
    }
  }

  async function run() {
    if (active.current || validation || !canRun) return
    clearInvestigation()
    const controller = new AbortController()
    active.current = controller
    const current = ++revision.current
    setAnalysis({ status: 'pending' })
    try {
      if (asyncAgent && mode !== 'quick') {
        await runAsync(controller, current)
      } else if (mode === 'compare') {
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
      if (code === 'UNKNOWN_MODEL' || code === 'MODEL_UNAVAILABLE') refresh(true)
      setAnalysis({ status: 'error', code, retryAfterS: error instanceof ApiError ? error.retryAfterS : null })
    } finally {
      if (current === revision.current) active.current = null
    }
  }
  return { text, mode, model, asyncAgent, chooseModel: setChosenModel, connection, analysis, selected, canRun, max, validation, changeText, changeMode, refresh: () => refresh(), run, cancel }
}
