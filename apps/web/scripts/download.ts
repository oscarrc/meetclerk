import { existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs'
import desktop from '../../desktop/package.json' with { type: 'json' }
const source = '../../release/Meetclerk-' + desktop.version + '.AppImage'
const dest = 'public/downloads/Meetclerk-x64.AppImage'
mkdirSync('public/downloads', { recursive: true })
rmSync(dest, { force: true })
if (!process.env.DOWNLOAD_URL && existsSync(source)) copyFileSync(source, dest)
