import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { Action, CaptureEvent, CommandArgs, Result, UpdateProgress } from './types'

async function channel<T>(name: string) {
  const handlers = new Set<(payload: T) => void>()
  await listen<T>(name, ({ payload }) => {
    for (const handler of [...handlers]) handler(payload)
  })
  return (callback: (payload: T) => void) => {
    handlers.add(callback)
    return () => {
      handlers.delete(callback)
    }
  }
}

export const onUpdate = await channel<'shortcut' | 'quit' | null>('update')
export const onUpdateProgress = await channel<UpdateProgress>('update-progress')
export async function call<K extends Action>(action: K, ...args: CommandArgs[K]): Promise<Result<K>> {
  try {
    return await invoke<Result<K>>('meet', { action, args })
  } catch (reason) {
    throw new Error(String(reason))
  }
}

export const platform = /Mac/.test(navigator.platform)
  ? 'darwin'
  : /Win/.test(navigator.platform)
    ? 'win32'
    : 'linux'
export const capture = {
  listen: await channel<CaptureEvent>('capture'),
  start: () => call('startCapture'),
  pause: (paused: boolean) => call('pauseCapture', paused),
  stop: () => call('stopCapture'),
}
