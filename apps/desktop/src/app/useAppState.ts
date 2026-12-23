import { useEffect, useRef, useState } from 'react'
import { call, onUpdate } from '../shared/bridge'
import type { AppState, Run } from '../shared/types'

export function useAppState() {
  const [data, setData] = useState<AppState>(),
    [error, setError] = useState('')
  const seq = useRef(0)
  async function refresh() {
    const i = ++seq.current
    const next = await call('state')
    if (i === seq.current) setData(next)
  }
  function fail(e: unknown) {
    setError(e instanceof Error ? e.message : String(e))
  }
  const run: Run = async (action, ...args) => {
    try {
      const result = await call(action, ...args)
      await refresh()
      return result
    } catch (e) {
      fail(e)
    }
  }
  useEffect(() => {
    refresh().catch(fail)
    return onUpdate((msg) => {
      if (!msg) refresh().catch(fail)
    })
  }, [])
  return { data, run, error, fail, clearError: () => setError('') }
}
