const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const [action, ...args] = process.argv.slice(2)
const release = action === 'package' || action === 'build'
const suffix = process.platform === 'win32' ? '.exe' : ''
const root = path.resolve(__dirname, '../../..')
const target = path.join(root, 'target', release ? 'release' : 'debug')
const workers = path.resolve(__dirname, '../src-tauri/workers')

// Also support an installed stable rustup toolchain without rustup shims on PATH.
if (spawnSync('cargo', ['-V']).error?.code === 'ENOENT') {
  const base = path.join(os.homedir(), '.rustup', 'toolchains')
  const host = { x64: 'x86_64', arm64: 'aarch64' }[process.arch]
  const stable = fs
    .readdirSync(base, { throwIfNoEntry: false })
    ?.find((name) => name.startsWith('stable-' + host))
  if (stable) process.env.PATH = path.join(base, stable, 'bin') + path.delimiter + process.env.PATH
}
process.env.CARGO_BUILD_JOBS ??= String(Math.min(8, os.availableParallelism()))
function run(command, ...params) {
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
for (const name of ['meetclerk-transcribe', 'meetclerk-mcp']) {
  fs.copyFileSync(path.join(target, name + suffix), path.join(workers, name + suffix))
}
if (action === 'test') run('cargo', 'test', '--workspace', ...args)
else if (action === 'start') run('cargo', 'run', '-p', 'meetclerk', '--', ...args)
else if (action === 'build') run('cargo', 'build', '--release', '-p', 'meetclerk', ...args)
else {
  const bundle = { linux: 'appimage', darwin: 'dmg', win32: 'nsis' }[process.platform]
  run(
    process.execPath,
    require.resolve('@tauri-apps/cli/tauri.js'),
    'build',
    '--bundles',
    bundle,
    ...args,
  )
  const out = path.join(root, 'release')
  fs.mkdirSync(out, { recursive: true })
  const extension = { linux: '.AppImage', darwin: '.dmg', win32: '.exe' }[process.platform]
  const dir = path.join(target, 'bundle', bundle)
  for (const name of fs.readdirSync(dir).filter((name) => name.endsWith(extension))) {
    // Keep existing launcher and MCP paths working across the runtime migration.
    const dest = path.join(
      out,
      bundle === 'appimage' ? `Meetclerk-${require('../package.json').version}.AppImage` : name,
    )
    const temp = dest + '.part'
    fs.copyFileSync(path.join(dir, name), temp)
    fs.renameSync(temp, dest)
  }
}
