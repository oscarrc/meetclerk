const { core, event } = window.__TAURI__
const subscribers = new Map()
for (const channel of ['update', 'capture']) {
  const handlers = new Set()
  subscribers.set(channel, handlers)
  await event.listen(channel, ({ payload }) => {
    for (const handler of [...handlers]) handler(payload)
  })
}
function subscribe(channel, callback) {
  const handlers = subscribers.get(channel)
  handlers.add(callback)
  return () => handlers.delete(callback)
}

async function call(action, ...args) {
  try {
    return await core.invoke('meet', { action, args })
  } catch (reason) {
    throw new Error(String(reason))
  }
}

window.meet = { call, on: (callback) => subscribe('update', callback) }
window.capture = {
  platform: /Mac/.test(navigator.platform)
    ? 'darwin'
    : /Win/.test(navigator.platform)
      ? 'win32'
      : 'linux',
  listen: (callback) => subscribe('capture', callback),
  start: () => call('startCapture'),
  pause: (paused) => call('pauseCapture', paused),
  stop: () => call('stopCapture'),
}
