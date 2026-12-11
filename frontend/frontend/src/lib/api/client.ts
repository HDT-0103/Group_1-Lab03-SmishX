import type { components } from './schema'

export type EngineInfo = components['schemas']['EngineInfo']
export type AnalysisRequest = components['schemas']['AnalysisRequest']
export type AnalysisResult = components['schemas']['AnalysisResult']
export type CompareResponse = components['schemas']['CompareResponse']
export type MessageRequest = components['schemas']['MessageRequest']
export type AsyncAnalysisRequest = components['schemas']['AsyncAnalysisRequest']
export type AsyncAnalysisCreated = components['schemas']['AsyncAnalysisCreated']
export type AsyncAnalysis = components['schemas']['AsyncAnalysis']
export type AsyncAnalysisCancelled = components['schemas']['AsyncAnalysisCancelled']
export type ModelOption = components['schemas']['ModelOption']
export type ErrorResponse = components['schemas']['ErrorResponse']
export type ResearchArtifact = components['schemas']['ResearchArtifact']
export type ResearchReport = components['schemas']['ResearchReport']
type ErrorCode = components['schemas']['ErrorCode']
type ClientErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'CANCELLED' | 'INVALID_RESPONSE'

export class ApiError extends Error {
  readonly code: ErrorCode | ClientErrorCode
  readonly status: number | null
  readonly engineId: string | null
  readonly retryAfterS: number | null

  constructor(code: ErrorCode | ClientErrorCode, status: number | null = null, engineId: string | null = null, retryAfterS: number | null = null) {
    super(code)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.engineId = engineId
    this.retryAfterS = retryAfterS
  }
}

interface RequestOptions { signal?: AbortSignal; timeoutMs?: number }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  return isObject(value) && isObject(value.error)
    && typeof value.error.code === 'string' && typeof value.error.message === 'string'
}

function isCompareResponse(value: unknown): value is CompareResponse {
  return isObject(value) && ['completed', 'partial', 'error'].includes(String(value.status))
    && Array.isArray(value.engines) && value.engines.length === 2
    && value.engines.every(item => isObject(item) && typeof item.engine_id === 'string'
      && (item.status === 'error' ? isObject(item.error) : isObject(item.result)))
}

async function request<T>(path: string, body: unknown, options: RequestOptions, compare = false, method?: 'DELETE'): Promise<T> {
  // Same origin in dev and production; the host must route /api to FastAPI.
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 35_000)
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
  let response: Response
  let payload: unknown
  try {
    response = await fetch(`/api/v1${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'), signal, cache: 'no-store',
      credentials: 'same-origin', redirect: 'error',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    try { payload = await response.json() }
    catch (error) {
      if (signal.aborted) throw error
      throw new ApiError('INVALID_RESPONSE', response.status)
    }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (signal.aborted) {
      throw new ApiError(signal.reason?.name === 'TimeoutError' ? 'TIMEOUT' : 'CANCELLED')
    }
    throw new ApiError('NETWORK_ERROR')
  }
  if (compare && (response.ok || response.status === 503) && isCompareResponse(payload)) {
    return payload as T
  }
  if (!response.ok) {
    if (isErrorResponse(payload)) {
      const retry = (payload.error as { retry_after_s?: unknown }).retry_after_s
      throw new ApiError(payload.error.code, response.status, payload.engine_id ?? null, typeof retry === 'number' && Number.isFinite(retry) ? retry : null)
    }
    throw new ApiError('INVALID_RESPONSE', response.status)
  }
  if (!isObject(payload) || (compare && !isCompareResponse(payload))) throw new ApiError('INVALID_RESPONSE', response.status)
  return payload as T
}

export const api = {
  health: (options: RequestOptions = {}) => request<components['schemas']['HealthResponse']>('/health', undefined, options),
  engines: (options: RequestOptions = {}) => request<components['schemas']['EnginesResponse']>('/engines', undefined, options),
  analyze: (body: AnalysisRequest, options: RequestOptions = {}) => request<AnalysisResult>('/analyze', body, options),
  createAnalysis: (body: AsyncAnalysisRequest, options: RequestOptions = {}) => request<AsyncAnalysisCreated>('/analyses', body, options),
  getAnalysis: (id: string, options: RequestOptions = {}) => request<AsyncAnalysis>(`/analyses/${encodeURIComponent(id)}`, undefined, options),
  cancelAnalysis: (id: string, options: RequestOptions = {}) => request<AsyncAnalysisCancelled>(`/analyses/${encodeURIComponent(id)}`, undefined, options, false, 'DELETE'),
  compare: (body: MessageRequest, options: RequestOptions = {}) => request<CompareResponse>('/compare', body, options, true),
  researchProjects: (options: RequestOptions = {}) => request<components['schemas']['ResearchProjectsResponse']>('/research/projects', undefined, options),
  researchOverview: (projectId: 'viguard' | 'lab03', options: RequestOptions = {}) => request<components['schemas']['ResearchOverview']>(`/research/${projectId}/overview`, undefined, options),
  researchReport: (projectId: 'viguard' | 'lab03', options: RequestOptions = {}) => request<ResearchReport>(`/research/${projectId}/report`, undefined, options),
}
