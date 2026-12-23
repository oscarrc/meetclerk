const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { Worker } = require('node:worker_threads')
const { connect, renew, getEvents } = require('./calendar-providers.cjs')

const maxBytes = 10 * 1024 * 1024

function load(dataDir) {
  const file = path.join(dataDir, 'calendars.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
}

function snapshot(sources) {
  return {
    sources: sources.map(({ id, type, name, error, temporary }) => ({
      id,
      type,
      name,
      ...(error && { error }),
      ...(temporary && { temporary }),
    })),
    events: sources.flatMap((source) => source.events).sort((a, b) => a.start - b.start),
  }
}

function readCalendar(dataDir) {
  return snapshot(load(dataDir))
}

function feedUrl(value) {
  const url = URL.parse(value.replace(/^webcals?:\/\//i, 'https://'))
  if (!url || url.protocol !== 'https:' || url.username || url.password) {
    throw Error('Enter a Webcal or HTTPS calendar link.')
  }
  return url
}

async function download(value) {
  let url = feedUrl(value)
  const signal = AbortSignal.timeout(20000)
  for (let hop = 0; hop <= 5; hop++) {
    const response = await fetch(url, { signal, redirect: 'manual' })
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      await response.body?.cancel()
      url = feedUrl(new URL(response.headers.get('location'), url).href)
      continue
    }
    if (!response.ok) throw Error('Could not fetch calendar.')
    const parts = []
    let size = 0
    for await (const part of response.body) {
      size += part.length
      if (size > maxBytes) throw Error('Calendar exceeds 10 MB.')
      parts.push(part)
    }
    return Buffer.concat(parts).toString('utf8')
  }
  throw Error('Too many calendar redirects.')
}

async function parse(text, range) {
  const worker = new Worker(require.resolve('./calendar-ics.cjs'), {
    workerData: { text, ...range },
    resourceLimits: { maxOldGenerationSizeMb: 192 },
  })
  let timer
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Calendar parsing timed out.')), 15000)
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', () => reject(Error('Calendar parser exited.')))
    })
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}

function createCalendar(dataDir, safeStorage, shell) {
  const sources = load(dataDir)
  const file = path.join(dataDir, 'calendars.json')
  const sessionCredentials = new WeakMap()
  let refreshing

  function save(next) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next.filter((source) => !source.temporary)), {
      mode: 0o600,
    })
    fs.renameSync(file + '.tmp', file)
    sources.splice(0, sources.length, ...next)
  }

  function hasKeyring() {
    return (
      safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' ||
        !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))
    )
  }

  function storeCredentials(source, value) {
    if (source.temporary) {
      sessionCredentials.set(source, value)
    } else {
      source.encrypted = safeStorage.encryptString(JSON.stringify(value)).toString('base64')
    }
  }

  function readCredentials(source) {
    if (source.temporary) return sessionCredentials.get(source)
    if (!hasKeyring()) throw Error('Unlock the system keyring.')
    return JSON.parse(safeStorage.decryptString(Buffer.from(source.encrypted, 'base64')))
  }

  async function sync(source, accessToken) {
    const { type, id } = source
    const from = new Date(),
      to = new Date()
    from.setMonth(from.getMonth() - 6)
    to.setFullYear(to.getFullYear() + 1)
    const range = { from, to }
    let events
    if (type === 'file') {
      const info = await fs.promises.stat(source.path)
      if (!info.isFile() || info.size > maxBytes) throw Error('Invalid calendar file.')
      events = await parse(await fs.promises.readFile(source.path, 'utf8'), range)
    } else {
      const credentials = readCredentials(source)
      if (type === 'webcal') {
        events = await parse(await download(credentials), range)
      } else {
        if (!accessToken) {
          const result = await renew(type, credentials)
          storeCredentials(source, result.credentials)
          accessToken = result.accessToken
          if (sources.includes(source)) save(sources)
        }
        events = await getEvents(type, accessToken, range)
      }
    }
    source.events = events.map(({ key, ...event }) => {
      if (!Number.isFinite(event.start) || !Number.isFinite(event.end) || event.end < event.start) {
        throw Error('Invalid date range.')
      }
      const eventId = createHash('sha256')
        .update(JSON.stringify([id, key]))
        .digest('hex')
      return { id: eventId, sourceId: id, ...event }
    })
    delete source.error
  }

  async function add({ type, value, secret }) {
    if (
      !['file', 'webcal', 'google', 'microsoft'].includes(type) ||
      typeof value !== 'string' ||
      !value.trim()
    ) {
      throw Error('Choose a calendar source.')
    }
    const source = { id: randomUUID(), type, temporary: type !== 'file' && !hasKeyring() }
    let accessToken
    if (type === 'file') {
      if (!path.isAbsolute(value) || !/\.ics$/i.test(value)) throw Error('Choose an .ics file.')
      if (sources.some((item) => item.path === value))
        throw Error('This file is already connected. Refresh it to load changes.')
      source.path = value
      source.name = path.basename(value)
    } else if (type === 'webcal') {
      const url = feedUrl(value.trim())
      if (
        sources.some(
          (item) =>
            item.type === 'webcal' &&
            item.temporary === source.temporary &&
            readCredentials(item) === url.href,
        )
      ) {
        throw Error('This feed is already connected. Refresh it to load changes.')
      }
      source.name = url.hostname
      storeCredentials(source, url.href)
    } else {
      source.name = type === 'google' ? 'Google Calendar' : 'Outlook'
      const result = await connect(shell, type, value.trim(), secret)
      accessToken = result.accessToken
      storeCredentials(source, result.credentials)
    }
    try {
      await sync(source, accessToken)
    } catch {
      throw Error(
        type === 'file' || type === 'webcal'
          ? 'Could not load calendar. Check the source and use an iCalendar feed under 10 MB.'
          : 'Could not read the primary calendar. Check API access and permissions.',
      )
    }
    save([...sources, source])
    return snapshot(sources)
  }

  async function refreshAll() {
    for (const source of [...sources]) {
      if (!sources.includes(source)) continue
      try {
        await sync(source)
      } catch {
        source.error = 'Could not refresh. Showing saved events.'
      }
    }
    if (sources.length) save(sources)
    return snapshot(sources)
  }

  return {
    async list() {
      return snapshot(sources)
    },
    add,
    async remove(id) {
      save(sources.filter((source) => source.id !== id))
      return snapshot(sources)
    },
    refresh() {
      refreshing ??= refreshAll().finally(() => {
        refreshing = undefined
      })
      return refreshing
    },
  }
}

module.exports = { createCalendar, readCalendar }
