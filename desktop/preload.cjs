const { contextBridge, ipcRenderer: ipc } = require('electron')
function listen(channel, fn) {
  const handler = (_, msg) => fn(msg)
  ipc.on(channel, handler)
  return () => ipc.removeListener(channel, handler)
}
contextBridge.exposeInMainWorld('capture', {
  platform: process.platform,
  start: () => ipc.invoke('capture:start'),
  write: (pcm) => ipc.send('capture:write', pcm),
  pause: (paused) => ipc.send('capture:pause', paused),
  stop: () => ipc.invoke('capture:stop'),
  listen: (fn) => listen('capture:event', fn),
})
contextBridge.exposeInMainWorld('meet', {
  call: (action, ...args) => ipc.invoke('meet', action, ...args),
  on: (fn) => listen('update', fn),
})
