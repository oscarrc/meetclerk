const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { createAI } = require('../desktop/ai.cjs')
const { classify, formatSummary, excerpt } = require('../desktop/summary.cjs')
const excerpts = (segments) => formatSummary(classify(segments))
const { audioBlocks } = require('../desktop/ai-worker.cjs')

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetclerk-ai-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('extracts evidence with distinct decisions, tasks and questions', () => {
  const summary = excerpts([
    { start: 5, text: 'We agreed on Thursday.' },
    { start: 63.5, text: 'Elena will book the room.' },
    { start: 90, text: 'How much is it?' },
  ])
  assert.match(summary, /### Decisions\n\n- We agreed on Thursday\./)
  assert.ok(summary.includes('| Book the room | Elena | — |'))
  assert.match(summary, /### Open questions\n\n- How much is it\?/)
  assert.doesNotMatch(summary, /\[\d+:\d\d\]/)
  const groups = classify([
    { text: '[0:34] Maya will compress the images by Tuesday. Alex will test the build.' },
  ])
  const report = formatSummary(
    groups,
    ['- **Slow uploads** delayed signup.'],
    'The launch moved to Thursday. More details.',
  )
  assert.equal(excerpt(report), 'The launch moved to Thursday.')
  assert.equal(
    excerpt('### Highlights\n\n- [0:44] **Slow uploads** delayed signup. More.'),
    'Slow uploads delayed signup.',
  )
  assert.ok(report.includes('| Compress the images | Maya | Tuesday |'))
  assert.ok(report.includes('| Test the build | Alex | — |'))
  assert.equal(excerpts([]), 'No speech detected.')
})

test('loads no unverified model and leaves audio intact after errors', async (t) => {
  const dir = temp(t)
  const audio = path.join(dir, 'audio.wav')
  fs.writeFileSync(audio, 'recorded audio')
  const ai = createAI(dir)
  await assert.rejects(ai.process(audio), /Download Whisper Tiny/)
  await assert.rejects(ai.process(audio, { transcriber: 'qwen' }), /supported local model/)
  await assert.rejects(ai.remove('../audio.wav'))
  await assert.rejects(ai.remove('extractive'))
  await assert.rejects(ai.importModel('tiny', audio))
  const model = (await ai.models()).find((m) => m.id === 'tiny')
  const corrupt = path.join(dir, 'models', model.file)
  fs.closeSync(fs.openSync(corrupt, 'w'))
  fs.truncateSync(corrupt, model.bytes)
  await assert.rejects(ai.process(audio), /Integrity check/)
  await ai.remove('tiny')
  assert.equal(fs.readFileSync(audio, 'utf8'), 'recorded audio')
  assert.deepEqual(
    (await ai.models()).filter((m) => m.installed).map((m) => m.id),
    ['multilingual', 'english', 'extractive'],
  )
})

test('retries a partial download from the last saved byte after restart', async (t) => {
  const dir = temp(t)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(options.headers.Range)
    return requests.length === 1
      ? new Response('1234')
      : new Response('5', { status: 206, headers: { 'content-range': 'bytes 4-4/77691713' } })
  })
  for (let i = 0; i < 2; i++) {
    await assert.rejects(createAI(dir).download('tiny'), /Incomplete model/)
  }
  assert.deepEqual(requests, [undefined, 'bytes=4-'])
  assert.deepEqual(
    (await createAI(dir).models()).filter((m) => m.installed).map((m) => m.id),
    ['multilingual', 'english', 'extractive'],
  )
})

function stereo(samples) {
  const buffer = Buffer.alloc(44 + samples.length * 2)
  buffer.write('RIFF')
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(2, 22)
  buffer.writeUInt32LE(16000, 24)
  buffer.writeUInt32LE(64000, 28)
  buffer.writeUInt16LE(4, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(buffer.length - 44, 40)
  buffer.set(Buffer.from(samples.buffer), 44)
  return buffer
}

test('keeps elapsed time and both channels after five minutes of silence', async (t) => {
  const wav = path.join(temp(t), 'recording.wav')
  const samples = new Int16Array(300 * 16000 * 2 + 4)
  samples.set([16000, 0, 0, -16000], samples.length - 4)
  fs.writeFileSync(wav, stereo(samples))
  const blocks = await Array.fromAsync(audioBlocks(wav))
  assert.deepEqual(blocks, [{ start: 300, pcm: Int16Array.of(8000, -8000) }])
})

const mode = process.env.MEETCLERK_TEST_AI
test(
  'downloads models and transcribes playback on a fresh offline instance',
  {
    skip: !mode && 'Set MEETCLERK_TEST_AI=1 for Whisper or qwen for Whisper and Qwen.',
  },
  async (t) => {
    const dir = temp(t)
    const ai = createAI(dir)
    const response = await fetch(
      'https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav',
    )
    const speech = Buffer.from(await response.arrayBuffer())
    assert.equal(
      createHash('sha256').update(speech).digest('hex'),
      '59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e',
    )
    const samples = new Int16Array(speech.length - (speech.indexOf('data') + 8))
    for (let i = 0; i < samples.length; i += 2) {
      samples[i + 1] = speech.readInt16LE(speech.length - samples.length + i)
    }
    const wavPath = path.join(dir, 'recording.wav')
    fs.writeFileSync(wavPath, stereo(samples))
    await ai.download('tiny')
    if (mode?.startsWith('qwen')) await ai.download(mode)
    t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
    const offline = createAI(dir)
    const { segments, summary } = await offline.process(wavPath, {
      summarizer: mode?.startsWith('qwen') ? mode : 'extractive',
    })
    assert.match(segments.map((s) => s.text).join(' '), /country/i)
    assert.ok(segments.every((s) => s.start >= 0 && s.end > s.start && s.end <= 11))
    assert.match(summary, /country|America/i)
    if (mode?.startsWith('qwen')) assert.match(summary, /### Key points/)
    assert.doesNotMatch(summary, /\[\d+:\d\d\]/)
    assert.ok(excerpt(summary))
    await offline.remove('tiny')
    await assert.rejects(offline.process(wavPath), /Download/)
  },
)
