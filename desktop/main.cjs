const {
  app,
  BrowserWindow,
  session,
  desktopCapturer,
  ipcMain,
  dialog,
  safeStorage,
  shell,
  Notification,
  globalShortcut,
  clipboard,
} = require('electron')
const { join } = require('node:path')
const fs = require('node:fs')
const { excerpt } = require('./summary.cjs')
const { openLibrary } = require('./library.cjs')
const { createAI } = require('./ai.cjs')
const { createCalendar } = require('./calendar.cjs')
const { installCapture } = require('./capture.cjs')
if (
  process.platform === 'linux' &&
  process.env.XDG_SESSION_TYPE === 'wayland' &&
  !process.argv.includes('--ozone-platform=headless')
)
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')
const dir = app.getPath('userData')
if (process.argv.includes('--mcp'))
  require('./mcp.cjs')
    .startMCP(dir)
    .catch((e) => {
      console.error(e.message)
      app.exit(1)
    })
else if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(start)

function displayMeeting(m) {
  if (/^(Decisions|Action items|Open questions|Highlights)\n• \[\d+:\d\d\]/m.test(m.summary)) {
    m.summary = m.summary
      .replace(
        /^(AI overview|Decisions|Action items|Open questions|Highlights)\n(?=(?:• )?\[\d+:\d\d\])/gm,
        '### $1\n\n',
      )
      .replace(/^• (?=\[\d+:\d\d\])/gm, '- ')
  }
  m.excerpt = excerpt(m.summary) || excerpt(m.notes) || excerpt(m.segments[0]?.text)
  return m
}

function start() {
  const win = new BrowserWindow({
    width: 1150,
    height: 790,
    minWidth: 820,
    minHeight: 610,
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), backgroundThrottling: false },
  })
  win.removeMenu()
  const send = (message) => {
    if (!win.isDestroyed()) win.webContents.send('update', message)
  }
  const tray = require('./tray.cjs').installTray(win, send)
  let search
  const lib = openLibrary(dir, () => search?.index()),
    ai = createAI(dir, () => send()),
    cal = createCalendar(dir, safeStorage, shell)
  const files = require('./drafts.cjs').recordings(dir, lib)
  const { draft, audio, file } = files
  let active,
    compact = false,
    bounds
  function resize(small) {
    if (small === compact) return
    compact = small
    if (small) bounds = win.getBounds()
    win.setMinimumSize(...(small ? [470, 130] : [820, 610]))
    if (small) win.setSize(520, 150)
    else win.setBounds(bounds)
    win.setAlwaysOnTop(small)
  }
  const stop = installCapture({
    ipcMain,
    session: session.defaultSession,
    desktopCapturer,
    getPath: () => active && draft(active.id),
  })
  files.restore()
  search = require('./search.cjs').createSearch(dir, lib)
  async function processMeeting(id) {
    const m = lib.get(id)
    if (!m.audio || ['Recording', 'Processing'].includes(m.status)) return
    const settings = lib.settings()
    lib.update(id, { status: 'Processing', error: '' })
    send()
    try {
      const result = await ai.process(file(id), settings)
      if (m.pending) files.keepText(id, result)
      else lib.update(id, { segments: result.segments, summary: result.summary, status: 'Ready' })
    } catch (e) {
      lib.update(id, { status: m.pending ? 'Unsaved' : 'Audio saved', error: e.message })
    }
    send()
  }
  async function pick(extensions) {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Supported files', extensions }],
    })
    return r.filePaths[0]
  }
  const shortcut = require('./shortcut.cjs').recordingShortcut(globalShortcut, lib, () => {
    win.show()
    send('shortcut')
  })
  win.on('blur', () => globalShortcut.setSuspended(false))
  win.webContents.on('render-process-gone', () => globalShortcut.setSuspended(false))
  const actions = {
    captureShortcut(enabled) {
      globalShortcut.setSuspended(enabled && win.isFocused())
    },
    changeShortcut(value) {
      globalShortcut.setSuspended(false)
      shortcut.bind(value)
      return true
    },
    search: (query) => search.search(query),
    async state() {
      return {
        meetings: lib.list().map(displayMeeting),
        recordedEvents: lib.recordedEvents(),
        memory: Math.round(require('node:os').totalmem() / 2 ** 30),
        settings: { ...lib.settings(), ...shortcut.state() },
        models: await ai.models(),
        calendar: await cal.list(),
        clients: lib.clients(),
        activity: lib.activity(),
        free: Math.floor((fs.statfsSync(dir).bavail * fs.statfsSync(dir).bsize) / 1e9),
      }
    },
    configure(patch) {
      if (patch.embedder && patch.embedder !== lib.settings().embedder) search.select(patch.embedder)
      lib.configure(patch)
    },
    begin(data) {
      if (active) throw Error('Already recording')
      active = lib.begin(data)
      tray('Recording')
      return active
    },
    tray,
    quit() {
      if (!active) app.quit()
    },
    finish() {
      if (!active) return
      stop()
      const id = active.id
      active = null
      tray()
      resize(false)
      return files.finish(id)
    },
    resolveDraft(id, choice) {
      const m = lib.get(id)
      if (!m.pending || ['Recording', 'Processing'].includes(m.status))
        throw Error('Recording unavailable')
      if (choice === 'discard') {
        files.discard(m.id)
      } else if (choice === 'audio') {
        files.keepAudio(id)
        if (!m.test) void processMeeting(id)
      } else if (choice === 'text') void processMeeting(id)
    },
    compact: resize,
    edit(id, { title, notes, summary, private: privacy }) {
      const m = lib.get(id)
      lib.update(id, {
        title: title?.trim() || m.title,
        notes: notes ?? m.notes,
        summary: summary ?? m.summary,
        private: privacy ?? m.private,
      })
      return true
    },
    retry(id) {
      void processMeeting(id)
    },
    removeAudio(id) {
      const m = lib.get(id)
      if (m.pending || ['Processing', 'Recording'].includes(m.status)) throw Error('Audio is in use')
      fs.rmSync(audio(m.id), { force: true })
      lib.update(id, { audio: false, status: 'Notes only' })
    },
    async play(id) {
      const m = lib.get(id)
      if (!m.audio || m.status === 'Recording') throw Error('Audio unavailable')
      const path = file(m.id)
      return {
        url: require('node:url').pathToFileURL(path).href,
        samples: await require('./waveform.cjs').waveform(path),
      }
    },
    async openLink(href) {
      const url = URL.parse(href)
      if (!url || !['https:', 'http:'].includes(url.protocol)) return
      const { response } = await dialog.showMessageBox(win, {
        message: 'Open link in your browser?',
        detail: url.href,
        buttons: ['Cancel', 'Open link'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response === 1) await shell.openExternal(url.href)
    },
    async export(id, format) {
      const m = displayMeeting(lib.get(id))
      if (m.pending || !['md', 'summary', 'notes', 'txt', 'wav'].includes(format))
        throw Error('Export unavailable.')
      if (format === 'wav' && !m.audio) throw Error('Recording unavailable.')
      const section = format === 'notes' || format === 'summary'
      const suffix = section ? ' - ' + format + '.md' : '.' + format
      const out = await dialog.showSaveDialog(win, {
        defaultPath: m.title.replace(/[^\p{L}\p{N} -]/gu, '_') + suffix,
      })
      if (out.canceled) return
      if (format === 'wav') return fs.promises.copyFile(audio(id), out.filePath)
      const md = format === 'md'
      const transcript = m.segments
        .map(
          (s) =>
            '[' +
            Math.floor(s.start / 60) +
            ':' +
            String(Math.floor(s.start % 60)).padStart(2, '0') +
            '] ' +
            s.text,
        )
        .join(md ? '\n\n' : '\n')
      const body = section
        ? m[format]
        : md
          ? [
              '# ' + m.title,
              '## Summary',
              m.summary,
              '## Notes',
              m.notes,
              '## Transcript',
              transcript,
            ].join('\n\n')
          : transcript
      await fs.promises.writeFile(out.filePath, body, { mode: 0o600 })
    },
    async addSource(type, value) {
      if (type === 'file') {
        value = await pick(['ics'])
        if (!value) return
      }
      await cal.add({ type, value })
    },
    removeSource: (id) => cal.remove(id),
    refresh: () => cal.refresh(),
    download: (id) => ai.download(id),
    removeModel: (id) => ai.remove(id),
    async importModel(id) {
      const path = await pick(['bin', 'gguf'])
      if (path) await ai.importModel(id, path)
    },
    grant(name, transcripts) {
      const token = lib.grant(name, transcripts)
      const command = process.env.APPIMAGE || process.execPath
      clipboard.writeText(
        JSON.stringify(
          {
            mcpServers: {
              meetclerk: {
                command,
                args: [
                  ...(app.isPackaged ? [] : [app.getAppPath()]),
                  '--mcp',
                  '--user-data-dir=' + dir,
                  ...(process.platform === 'linux'
                    ? ['--ozone-platform=headless', '--disable-gpu']
                    : []),
                ],
                env: { MEETCLERK_TOKEN: token },
              },
            },
          },
          null,
          2,
        ),
      )
    },
    revoke: (id) => lib.revoke(id),
    notify(body) {
      if (Notification.isSupported()) {
        const n = new Notification({ title: 'Meetclerk', body })
        n.on('click', () => win.show())
        n.show()
      }
    },
  }
  ipcMain.handle('meet', (_, name, ...args) => {
    if (Object.hasOwn(actions, name)) return actions[name](...args)
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('before-input-event', (e, i) => {
    if (active && (i.key === 'F5' || ((i.control || i.meta) && i.key.toLowerCase() === 'r')))
      e.preventDefault()
  })
  win.webContents.on('render-process-gone', () => {
    const interrupted = active
    stop()
    active = null
    tray()
    resize(false)
    if (interrupted) files.finish(interrupted.id, true)
    win.reload()
  })
  app.on('second-instance', () => win.show())
  win.loadFile(join(__dirname, '../dist/index.html'))
  const refresh = () =>
    cal
      .refresh()
      .then(() => send())
      .catch(console.error)
  refresh()
  setInterval(refresh, 900000)
}
