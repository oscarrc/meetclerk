const { app, Tray, Menu, dialog } = require('electron')
const { join } = require('node:path')
function installTray(win, send) {
  const icon = (live) => join(__dirname, live ? 'live.png' : 'tray.png')
  const tray = new Tray(icon(false))
  let quitting = false,
    recording = false,
    confirming = false
  const show = () => {
    win.show()
    win.focus()
  }
  app.on('activate', show)
  tray.on('click', show)
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  app.on('before-quit', async (e) => {
    if (!recording) {
      quitting = true
      return
    }
    e.preventDefault()
    if (confirming) return
    confirming = true
    show()
    const answer = await dialog.showMessageBox(win, {
      type: 'question',
      message: 'Stop recording and quit Meetclerk?',
      detail: 'Meetclerk will keep a temporary draft. Choose what to keep next time you open it.',
      buttons: ['Keep recording', 'Stop and quit'],
      cancelId: 0,
      defaultId: 0,
    })
    confirming = false
    if (answer.response === 1) send('quit')
  })
  function update(state) {
    recording = !!state
    const label = state || 'Meetclerk'
    tray.setImage(icon(recording))
    tray.setToolTip(recording ? 'Meetclerk · ' + state : label)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label, enabled: false },
        { label: 'Open Meetclerk', click: show },
        {
          label: recording ? 'Show recording controls' : 'Start recording',
          click() {
            show()
            if (!recording) send('shortcut')
          },
        },
        { type: 'separator' },
        { label: 'Quit Meetclerk', click: () => app.quit() },
      ]),
    )
  }
  update()
  return update
}
module.exports = { installTray }
