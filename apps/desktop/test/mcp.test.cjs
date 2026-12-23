const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
const { openLibrary } = require('../desktop/library.cjs')

test('each stdio request applies the current grant and exclusions before returning meeting data', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetclerk-mcp-'))
  const lib = openLibrary(dir)
  const clients = []
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()))
    lib.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  async function connect(token) {
    const client = new Client({ name: 'meetclerk-test', version: '1' })
    clients.push(client)
    await client.connect(
      new StdioClientTransport({
        command: process.env.MEETCLERK_BINARY || process.execPath,
        args: process.env.MEETCLERK_BINARY
          ? ['--mcp', '--ozone-platform=headless', '--disable-gpu', '--user-data-dir=' + dir]
          : [
              '-e',
              'require(process.argv[1]).startMCP(process.argv[2])',
              require.resolve('../desktop/mcp.cjs'),
              dir,
            ],
        env: { MEETCLERK_TOKEN: token },
      }),
    )
    const request = (name, args = {}) => client.callTool({ name, arguments: args })
    const read = async (...args) => {
      const result = await request(...args)
      assert.ok(!result.isError, result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    return { client, request, read }
  }

  const summary = 'Decisions\n• [0:02] Approved\n\n## Action items\n\n• Follow up\n\nHighlights\nNews'
  const segments = [
    { start: 0, end: 3, text: 'first' },
    { start: 3, end: 7, text: 'second' },
  ]
  const save = (patch) =>
    lib.update(lib.begin({ title: 'Budget' }).id, {
      summary,
      segments,
      status: 'Ready',
      pending: false,
      notes: 'personal',
      ...patch,
    })
  const { id } = save({ sourceId: 'public' })
  const hidden = [
    { private: true },
    { pending: true },
    { eventId: 'later-private' },
    { sourceId: 'excluded' },
    { test: true },
    { status: 'Recording' },
  ].map(save)
  lib.configure({ excluded: ['excluded'] })
  const future = { start: Date.now() + 60000, title: 'Budget', sourceId: 'public' }
  fs.writeFileSync(
    path.join(dir, 'calendars.json'),
    JSON.stringify([
      {
        events: [
          future,
          { ...future, start: 0 },
          { ...future, id: 'later-private', private: true },
          { ...future, sourceId: 'excluded' },
        ],
      },
    ]),
  )
  const basic = await connect(lib.grant('basic', false))
  const full = await connect(lib.grant('full', true))
  const tools = (await full.client.listTools()).tools
  assert.equal(tools.length, 7)
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint))
  assert.equal((await basic.read('list_meetings')).length, 1)
  assert.equal((await basic.read('upcoming_events')).length, 1)
  assert.equal((await basic.read('get_meeting', { id })).summary, summary)
  assert.equal((await basic.read('get_meeting', { id })).segments, undefined)
  assert.deepEqual(await basic.read('get_decisions', { id }), ['[0:02] Approved'])
  assert.deepEqual(await basic.read('get_action_items', { id }), ['Follow up'])
  lib.update(id, {
    summary: '### Action items\n\n| Task | Owner | Due |\n| --- | --- | --- |\n| Test | Alex | — |',
  })
  assert.deepEqual(await basic.read('get_action_items', { id }), ['Test | Alex | —'])
  lib.update(id, { summary })
  assert.equal((await basic.read('search_meetings', { query: 'APPROVED' })).length, 1)
  assert.deepEqual(await basic.read('search_meetings', { query: 'second' }), [])
  assert.deepEqual(await full.read('search_meetings', { query: 'personal' }), [])
  const range = { id, start: 3, end: 7 }
  assert.ok((await basic.request('get_transcript', range)).isError)
  assert.deepEqual(await full.read('get_transcript', range), segments.slice(1))
  assert.deepEqual(
    (await full.read('search_meetings', { query: 'second' })).map((m) => m.segment),
    [segments[1]],
  )
  for (const { id } of hidden) {
    assert.ok((await full.request('get_meeting', { id })).isError)
    assert.ok((await full.request('get_transcript', { ...range, id })).isError)
  }
  lib.configure({ excluded: ['public', 'excluded'] })
  assert.deepEqual(await full.read('list_meetings'), [])
  assert.deepEqual(await full.read('upcoming_events'), [])
  assert.ok(lib.activity().some((row) => row.tool === 'get_transcript' && row.client === 'full'))
  lib.revoke(lib.clients().find((c) => c.name === 'full').id)
  assert.ok((await full.request('list_meetings')).isError)
  assert.ok((await basic.request('start_recording')).isError)
})
