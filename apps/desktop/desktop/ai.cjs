const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { fork } = require('node:child_process')

const whisper = {
  kind: 'transcriber',
  license: 'MIT',
  repository: 'ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1',
}
const catalog = [
  ...require('./search-models.cjs').searchModels.map(({ id, name, description }) => ({
    id,
    name,
    description,
    kind: 'embedder',
    builtIn: true,
  })),
  {
    ...whisper,
    id: 'tiny',
    name: 'Whisper Tiny',
    file: 'ggml-tiny.bin',
    bytes: 77691713,
    sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
  },
  {
    ...whisper,
    id: 'base',
    name: 'Whisper Base',
    file: 'ggml-base.bin',
    bytes: 147951465,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
  },
  {
    ...whisper,
    id: 'small',
    name: 'Whisper Small',
    file: 'ggml-small.bin',
    bytes: 487601967,
    sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
  },
  { id: 'extractive', name: 'Key excerpts', kind: 'summarizer', builtIn: true },
  {
    id: 'qwen',
    name: 'Qwen3 0.6B',
    kind: 'summarizer',
    license: 'Apache-2.0',
    file: 'Qwen3-0.6B-Q8_0.gguf',
    bytes: 639446688,
    repository: 'Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a',
    sha256: '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031',
  },
  {
    id: 'qwen-1.7',
    name: 'Qwen3 1.7B',
    kind: 'summarizer',
    license: 'Apache-2.0',
    file: 'Qwen3-1.7B-Q8_0.gguf',
    bytes: 1834426016,
    repository: 'Qwen/Qwen3-1.7B-GGUF/resolve/90862c4b9d2787eaed51d12237eafdfe7c5f6077',
    sha256: '061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a',
  },
  {
    id: 'qwen-4',
    name: 'Qwen3 4B',
    kind: 'summarizer',
    license: 'Apache-2.0',
    file: 'Qwen3-4B-Q4_K_M.gguf',
    bytes: 2497280256,
    repository: 'Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b',
    sha256: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',
  },
  {
    id: 'qwen-8',
    name: 'Qwen3 8B',
    kind: 'summarizer',
    license: 'Apache-2.0',
    file: 'Qwen3-8B-Q4_K_M.gguf',
    bytes: 5027783488,
    repository: 'Qwen/Qwen3-8B-GGUF/resolve/7c41481f57cb95916b40956ab2f0b139b296d974',
    sha256: 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785',
  },
]

function lookup(id, kind) {
  const model = catalog.find((m) => m.id === id && (!kind || m.kind === kind))
  if (!model) throw new Error('Choose a supported local model.')
  return model
}

function size(file) {
  return fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0
}

async function verify(file, model) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== model.sha256) {
    throw new Error(
      `Integrity check failed for ${model.file}. Remove the damaged model and download it again.`,
    )
  }
}

async function receive(model, file, progress) {
  let offset = size(file)
  if (offset >= model.bytes) offset = 0
  const response = await fetch(`https://huggingface.co/${model.repository}/${model.file}`, {
    headers: offset ? { Range: `bytes=${offset}-` } : {},
    signal: AbortSignal.timeout(30 * 60 * 1000),
  })
  if (!response.ok) throw new Error(`Model download failed (HTTP ${response.status}). Retry to resume.`)
  if (response.status !== 206) offset = 0
  if (
    response.status === 206 &&
    !response.headers.get('content-range')?.startsWith(`bytes ${offset}-`)
  ) {
    throw new Error('Unexpected download range. Please retry.')
  }
  let percent = 0
  await pipeline(
    response.body,
    async function* (stream) {
      for await (const chunk of stream) {
        offset += chunk.length
        if (offset > model.bytes) throw new Error('Model exceeds the expected file size.')
        const next = Math.floor((offset * 100) / model.bytes)
        if (next !== percent) {
          percent = next
          progress(percent / 100)
        }
        yield chunk
      }
    },
    fs.createWriteStream(file, { flags: offset ? 'a' : 'w', mode: 0o600 }),
  )
  if (offset !== model.bytes) throw new Error('Incomplete model. Retry to resume.')
}

function runWorker(job) {
  return new Promise((resolve, reject) => {
    const file = path.join(__dirname, 'ai-worker.cjs')
    const electron = process.versions.electron && process.type === 'browser'
    const child = electron
      ? require('electron').utilityProcess.fork(file, [], { stdio: 'ignore' })
      : fork(file, [], { stdio: 'ignore', execArgv: [] })
    child.once('error', reject)
    child.once('exit', (code) =>
      reject(new Error(`Local processing stopped (${code}). Your recording is safe.`)),
    )
    child.once('message', (data) => {
      if (electron) child.kill()
      if (data.error) reject(new Error(data.error))
      else resolve(data)
    })
    if (electron) child.postMessage(job)
    else child.send(job)
  })
}

function createAI(dataDir, notify = () => {}) {
  const root = path.join(dataDir, 'models')
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  const downloads = new Map()
  const fileOf = (model) => path.join(root, model.file)
  const installed = (model) => model.builtIn || size(fileOf(model)) === model.bytes
  let queue = Promise.resolve()
  const inUse = new Set()

  async function install(id, source) {
    const model = lookup(id)
    if (installed(model)) return
    if (downloads.has(id)) throw new Error('This model is already downloading.')
    const target = fileOf(model)
    const temp = target + (source ? '.import' : '.part')
    const update = (value) => {
      downloads.set(id, value)
      notify()
    }
    try {
      update(0)
      if (source) {
        if (size(source) !== model.bytes) throw new Error(`Choose ${model.file}.`)
        await fs.promises.copyFile(source, temp)
      } else {
        await receive(model, temp, update)
      }
      await verify(temp, model)
      await fs.promises.rename(temp, target)
      if (source) await fs.promises.rm(target + '.part', { force: true })
    } finally {
      downloads.delete(id)
      if (source || size(temp) >= model.bytes) fs.rmSync(temp, { force: true })
      notify()
    }
  }

  async function processRecording(
    wavPath,
    {
      transcriber = 'tiny',
      summarizer = 'extractive',
      language = 'auto',
      summaryLanguage = 'auto',
    } = {},
  ) {
    const speech = lookup(transcriber, 'transcriber')
    const notes = lookup(summarizer, 'summarizer')
    try {
      for (const model of [speech, notes]) {
        if (!installed(model)) throw new Error(`Download ${model.name} in Settings first.`)
        inUse.add(model.id)
      }
      for (const model of [speech, notes]) {
        if (!model.builtIn) await verify(fileOf(model), model)
      }
      return await runWorker({
        wavPath,
        whisperPath: fileOf(speech),
        llamaPath: notes.builtIn ? null : fileOf(notes),
        language,
        summaryLanguage,
      })
    } finally {
      inUse.clear()
    }
  }

  return {
    async models() {
      return catalog.map(({ repository, sha256, ...model }) => ({
        ...model,
        size: model.builtIn
          ? 'Built in'
          : model.bytes >= 1e9
            ? (model.bytes / 1e9).toFixed(2) + ' GB'
            : `${Math.ceil(model.bytes / 1e6)} MB`,
        installed: installed(model),
        progress: downloads.get(model.id),
      }))
    },
    download: (id) => install(id),
    importModel: (id, source) => install(id, source),
    async remove(id) {
      const model = lookup(id)
      if (model.builtIn) throw new Error('This option is built in.')
      if (downloads.has(id) || inUse.has(id)) throw new Error('This model is in use.')
      for (const suffix of ['', '.part', '.import']) fs.rmSync(fileOf(model) + suffix, { force: true })
      notify()
    },
    process(wavPath, settings) {
      const result = queue.then(() => processRecording(wavPath, settings))
      queue = result.catch(() => {})
      return result
    },
  }
}

module.exports = { createAI }
