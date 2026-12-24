import { useEffect, useState } from 'react'
import { call, onUpdateProgress } from '../../shared/bridge'
import type { Fail, UpdateProgress } from '../../shared/types'

type State =
  | { phase: 'checking' | 'offline' }
  | { phase: 'current' | 'available' | 'downloaded' | 'ready' | 'installing'; version: string }
  | { phase: 'downloading'; version: string; progress: UpdateProgress }

export function useAppUpdate(hold: string, fail: Fail) {
  const [state, set] = useState<State>({ phase: 'checking' })

  useEffect(() => {
    if (state.phase !== 'checking') return
    let cancelled = false
    call('checkUpdate').then(
      ({ current, available, ready }) => {
        if (cancelled) return
        set(
          available
            ? { phase: ready ? 'ready' : 'available', version: available }
            : { phase: 'current', version: current },
        )
      },
      () => {
        if (!cancelled) set({ phase: 'offline' })
      },
    )
    return () => {
      cancelled = true
    }
  }, [state.phase])

  useEffect(() => {
    if (state.phase !== 'current' && state.phase !== 'offline' && state.phase !== 'available') return
    const timer = setTimeout(() => set({ phase: 'checking' }), 6 * 60 * 60 * 1000)
    return () => clearTimeout(timer)
  }, [state.phase])

  useEffect(
    () =>
      onUpdateProgress((progress) => {
        set((previous) => (previous.phase === 'downloading' ? { ...previous, progress } : previous))
      }),
    [],
  )

  // Only restart immediately at download completion. Once deferred, wait for a click.
  useEffect(() => {
    if (state.phase === 'downloaded') {
      set({ phase: hold ? 'ready' : 'installing', version: state.version })
    } else if (state.phase === 'installing') {
      call('installUpdate').catch((error) => {
        fail(error)
        set({ phase: 'ready', version: state.version })
      })
    }
  }, [state])

  async function activate() {
    if (state.phase === 'current' || state.phase === 'offline') {
      set({ phase: 'checking' })
    } else if (state.phase === 'available') {
      const version = state.version
      set({ phase: 'downloading', version, progress: { received: 0, total: null } })
      try {
        await call('downloadUpdate')
        set({ phase: 'downloaded', version })
      } catch (error) {
        fail(error)
        set({ phase: 'available', version })
      }
    } else if (state.phase === 'ready' && !hold) {
      set({ phase: 'installing', version: state.version })
    }
  }

  return { state, hold, activate }
}

export type AppUpdate = ReturnType<typeof useAppUpdate>
