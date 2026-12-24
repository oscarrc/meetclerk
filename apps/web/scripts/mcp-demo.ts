// Reproduce the website example with the real stdio server in an isolated demo library.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { summary } from './atlas.ts'

const dir = mkdtempSync(join(tmpdir(), 'atlas-'))
const db = new DatabaseSync(join(dir, 'library.sqlite'))
try {
  db.exec(readFileSync('../../crates/core/src/schema.sql', 'utf8'))
  const meeting = {
    id: randomUUID(),
    title: 'Atlas design review',
    status: 'Ready',
    pending: false,
    private: false,
    test: false,
    summary,
    participants: [],
    start: 1797931800000,
    duration: 41,
  }
  db.prepare('INSERT INTO meetings VALUES(?,?)').run(meeting.id, JSON.stringify(meeting))
  const token = randomUUID()
  db.prepare('INSERT INTO clients VALUES(?,?,?,0)').run(
    randomUUID(),
    'Atlas demo',
    createHash('sha256').update(token).digest('hex'),
  )
  const server = spawn('../../target/release/meetclerk-mcp', ['--user-data-dir=' + dir], {
    env: { ...process.env, MEETCLERK_TOKEN: token },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const replies = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function request(method: string, params: object) {
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
    const reply = await replies.next()
    assert(!reply.done)
    const response = JSON.parse(reply.value)
    assert.equal(response.id, id)
    assert(!response.error)
    return response.result
  }
  try {
    await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Atlas demo', version: '1' },
    })
    server.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    async function call(name: string, args: object, denied = false) {
      const result = await request('tools/call', { name, arguments: args })
      assert.equal(!!result.isError, denied)
      const text = result.content[0].text
      return denied ? text : JSON.parse(text)
    }
    const query = 'shortcut'
    const [match] = await call('search_meetings', { query })
    const detail = await call('get_meeting', { id: match.id })
    const excerpt = detail.summary.split('\n').find((line: string) => line.includes(query))
    assert(excerpt)
    const denied = await call('get_transcript', { id: match.id, start: 20, end: 25 }, true)
    const capture = { query, title: match.title, excerpt, denied }
    console.log(capture)
    writeFileSync('src/mcp.json', JSON.stringify(capture, null, 2) + '\n')
  } finally {
    server.stdin.end()
  }
} finally {
  db.close()
  rmSync(dir, { recursive: true, force: true })
}
