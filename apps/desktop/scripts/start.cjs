const { spawn } = require('node:child_process')
delete process.env.ELECTRON_RUN_AS_NODE
spawn(require('electron'), ['.'], { stdio: 'inherit' }).on('exit', (code) => (process.exitCode = code))
