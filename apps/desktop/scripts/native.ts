import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import manifest from '../package.json' with { type: 'json' }

const [action = '', ...args] = process.argv.slice(2)
if (!['start', 'build', 'test', 'package'].includes(action)) throw new Error('Unknown desktop action')
const release = action === 'package' || action === 'build'
const suffix = process.platform === 'win32' ? '.exe' : ''
const root = path.resolve(import.meta.dirname, '../../..')
const target = path.join(root, 'target', release ? 'release' : 'debug')
const workers = path.resolve(import.meta.dirname, '../src-tauri/workers')

// Also support an installed stable rustup toolchain without rustup shims on PATH.
const cargoError = spawnSync('cargo', ['-V']).error
if (cargoError && 'code' in cargoError && cargoError.code === 'ENOENT') {
  const base = path.join(os.homedir(), '.rustup', 'toolchains')
  const host = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : process.arch
  if (!fs.existsSync(base)) throw new Error('Install Rust and Cargo to build Meetclerk')
  const stable = fs.readdirSync(base).find((name) => name.startsWith('stable-' + host))
  if (stable) process.env.PATH = path.join(base, stable, 'bin') + path.delimiter + process.env.PATH
}
process.env.CARGO_BUILD_JOBS ??= String(Math.min(8, os.availableParallelism()))
function run(command: string, ...params: string[]) {
  const result = spawnSync(command, params, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run(
  'cargo',
  'build',
  '-p',
  'meetclerk-transcribe',
  '-p',
  'meetclerk-core',
  '--bins',
  ...(release ? ['--release'] : []),
)
fs.mkdirSync(workers, { recursive: true })
const vad = 'ggml-silero-v6.2.0.bin'
fs.copyFileSync(path.join(root, 'crates/transcribe/models', vad), path.join(workers, vad))
for (const name of ['meetclerk-transcribe', 'meetclerk-speakers', 'meetclerk-mcp']) {
  fs.copyFileSync(path.join(target, name + suffix), path.join(workers, name + suffix))
}
if (action === 'test') run('cargo', 'test', '--workspace', ...args)
else if (action === 'start') run('cargo', 'run', '-p', 'meetclerk', '--', ...args)
else if (action === 'build') run('cargo', 'build', '--release', '-p', 'meetclerk', ...args)
else {
  const { platform } = process
  if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32')
    throw new Error('Unsupported desktop platform')
  const [bundle, extension] = (
    {
      linux: ['appimage', '.AppImage'],
      darwin: ['dmg', '.dmg'],
      win32: ['nsis', '.exe'],
    } as const
  )[platform]
  run(
    process.execPath,
    fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js')),
    'build',
    '--bundles',
    bundle,
    ...args,
  )
  const out = path.join(root, 'release')
  fs.mkdirSync(out, { recursive: true })
  const dir = path.join(target, 'bundle', bundle)
  for (const name of fs.readdirSync(dir).filter((name) => name.endsWith(extension))) {
    // Keep existing launcher and MCP paths working across the runtime migration.
    const dest = path.join(out, bundle === 'appimage' ? `Meetclerk-${manifest.version}.AppImage` : name)
    const temp = dest + '.part'
    fs.copyFileSync(path.join(dir, name), temp)
    fs.renameSync(temp, dest)
  }
}
