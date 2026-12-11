import { useEffect, useState } from 'react'
import { api } from '../../lib/api/client'
import type { EngineInfo } from '../../lib/api/client'

// What Home may say about the engines: undefined while asking, an empty list when the backend cannot be read.
export function useEngineList(): EngineInfo[] | undefined {
  const [engines, setEngines] = useState<EngineInfo[]>()
  useEffect(() => {
    const controller = new AbortController()
    api.engines({ signal: controller.signal })
      .then(result => setEngines(result.engines))
      .catch(() => { if (!controller.signal.aborted) setEngines([]) })
    return () => controller.abort()
  }, [])
  return engines
}
