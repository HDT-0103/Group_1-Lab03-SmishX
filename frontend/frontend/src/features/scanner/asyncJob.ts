import { api, ApiError } from '../../lib/api/client'
import type { AsyncAnalysis } from '../../lib/api/client'
import { finishedStatuses, jobToOutcome, validCreated, validJob } from './model'
import type { Outcome } from './model'

export type Progress = {
  engine_id: 'smishx-agent'
  model: string
  analysisId: string | null
  phase: 'submitting' | 'pending' | 'running'
  queue_position: number | null
  current_step: string | null
  startedAt: number
  trace?: AsyncAnalysis['execution_trace']
}

// A local model on a CPU VM may need up to ~20 minutes (contract section 9); stop waiting after that.
// Contract section 9: say "taking long" after 2 minutes for API models and 20 minutes for local ones.
export const slowAfterMs = { api: 2 * 60 * 1000, local: 20 * 60 * 1000 } as const
export const maxWaitMs = 25 * 60 * 1000
const maxDelayMs = 8_000

// Honour poll_after_ms, back off while nothing changes, and wait longer behind a long queue.
export function nextDelay(pollAfterMs: number, unchanged: number, queuePosition: number | null): number {
  const base = Math.max(pollAfterMs, 500) * 1.2 ** Math.min(unchanged, 12) * (queuePosition !== null && queuePosition > 5 ? 2 : 1)
  return Math.min(Math.round(base), maxDelayMs)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new ApiError('CANCELLED')); return }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(timer); reject(new ApiError('CANCELLED')) }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

const stateKey = (job: AsyncAnalysis) => `${job.status}|${job.current_step}|${job.queue_position}|${job.evidence.length}|${job.execution_trace.length}`

/**
 * Create one SmishX job and poll it until it finishes. Never retries a failed request: a network
 * or server error ends the wait (the job may still be running on the backend). Aborting the signal
 * stops polling at once; the caller decides whether to also send DELETE.
 */
export async function runSmishxJob(
  text: string,
  model: string | undefined,
  signal: AbortSignal,
  onProgress: (progress: Progress) => void,
  onCreated?: (analysisId: string) => void,
): Promise<Outcome> {
  const label = model ?? ''
  const startedAt = Date.now()
  onProgress({ engine_id: 'smishx-agent', model: label, analysisId: null, phase: 'submitting', queue_position: null, current_step: null, startedAt })
  const created = await api.createAnalysis({ engine_id: 'smishx-agent', text, ...(model ? { model } : {}) }, { signal })
  if (!validCreated(created)) throw new ApiError('INVALID_RESPONSE')
  const id = created.analysis_id
  onCreated?.(id)
  onProgress({ engine_id: 'smishx-agent', model: created.model, analysisId: id, phase: 'pending', queue_position: created.queue_position, current_step: null, startedAt })
  const started = startedAt
  let delay = created.poll_after_ms
  let unchanged = 0
  let last = ''
  for (;;) {
    await sleep(delay, signal)
    if (Date.now() - started > maxWaitMs) throw new ApiError('TIMEOUT')
    const job = await api.getAnalysis(id, { signal })
    if (!validJob(job, id)) throw new ApiError('INVALID_RESPONSE')
    if (finishedStatuses.includes(job.status)) return jobToOutcome(job)
    const key = stateKey(job)
    unchanged = key === last ? unchanged + 1 : 0
    last = key
    onProgress({ engine_id: 'smishx-agent', model: job.model, analysisId: id, phase: job.status === 'running' ? 'running' : 'pending', queue_position: job.queue_position, current_step: job.current_step, startedAt, trace: job.execution_trace })
    delay = nextDelay(job.poll_after_ms, unchanged, job.queue_position)
  }
}
