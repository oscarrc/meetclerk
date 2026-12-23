const { createServer } = require('node:http')
const { createHash, randomBytes } = require('node:crypto')
const { once } = require('node:events')

const providers = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/calendar.events.readonly',
    events: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  },
  microsoft: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'offline_access https://graph.microsoft.com/Calendars.Read',
    events: 'https://graph.microsoft.com/v1.0/me/calendarView',
  },
}

async function authorize(shell, type, clientId) {
  const { authorize, scope } = providers[type]
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = type === 'google' ? '127.0.0.1' : 'localhost'
  const redirect = 'http://' + host + ':' + server.address().port
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope,
    state,
    redirect_uri: redirect,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ...(type === 'google' && { access_type: 'offline', prompt: 'consent' }),
  })
  let timer
  try {
    const code = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Calendar sign-in timed out.')), 180000)
      server.on('request', (req, res) => {
        const callback = URL.parse(req.url, redirect)
        if (
          req.method !== 'GET' ||
          callback?.origin !== redirect ||
          callback.pathname !== '/' ||
          callback.searchParams.get('state') !== state
        ) {
          res.writeHead(400).end()
          return
        }
        const code = callback.searchParams.get('code')
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        res.end('Return to Meetclerk. You can close this tab.')
        if (code) resolve(code)
        else reject(Error('Calendar sign-in was declined.'))
      })
      shell.openExternal(authorize + '?' + params).catch(reject)
    })
    return { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }
}

async function exchange(type, client, grant) {
  const response = await fetch(providers[type].token, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ ...client, ...grant }),
  })
  if (!response.ok)
    throw Error('Calendar authorization failed. Check your desktop app credentials and sign in again.')
  const tokens = await response.json()
  const refresh_token = tokens.refresh_token || grant.refresh_token
  if (!refresh_token || !tokens.access_token)
    throw Error('Calendar needs permission for offline access.')
  return { accessToken: tokens.access_token, credentials: { ...client, refresh_token } }
}

async function connect(shell, type, value, secret) {
  if (type === 'google' && value.startsWith('{')) {
    let app
    try {
      app = JSON.parse(value).installed
    } catch {
      throw Error('Enter the complete Google desktop client JSON.')
    }
    value = app?.client_id
    secret = app?.client_secret
  }
  if (!value || !/^[\w.-]+$/.test(value)) throw Error('Enter a desktop app client ID.')
  const client = { client_id: value }
  if (type === 'google' && secret) client.client_secret = secret
  return exchange(type, client, await authorize(shell, type, value))
}

async function renew(type, { refresh_token, ...client }) {
  return exchange(type, client, { grant_type: 'refresh_token', refresh_token })
}

function timestamp(date) {
  if (date.date) return Date.parse(date.date + 'T00:00:00')
  const utc = date.timeZone === 'UTC' && !/(Z|[+-]\d\d:\d\d)$/.test(date.dateTime)
  return Date.parse(date.dateTime + (utc ? 'Z' : ''))
}

async function getEvents(type, accessToken, { from, to }) {
  const google = type === 'google'
  const url = new URL(providers[type].events)
  url.search = new URLSearchParams(
    google
      ? {
          singleEvents: 'true',
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          maxResults: '1000',
        }
      : {
          startDateTime: from.toISOString(),
          endDateTime: to.toISOString(),
          $top: '500',
          $select: 'id,subject,start,end,attendees,isAllDay,isCancelled,sensitivity',
        },
  )

  let next = url
  const events = []
  for (let page = 0; next; page++) {
    if (page >= 50 || next.origin !== url.origin) throw Error('Invalid calendar continuation.')
    const response = await fetch(next, {
      headers: {
        Authorization: 'Bearer ' + accessToken,
        ...(!google && { Prefer: 'outlook.timezone="UTC"' }),
      },
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    })
    if (!response.ok) throw Error('Calendar access failed. Check calendar permissions.')
    const data = await response.json()
    for (const item of google ? data.items : data.value) {
      if (item.status === 'cancelled' || item.isCancelled) continue
      const allDay = Boolean(item.start.date || item.isAllDay)
      const time = (date) =>
        !google && allDay ? timestamp({ date: date.dateTime.slice(0, 10) }) : timestamp(date)
      events.push({
        key: item.id,
        title: item.summary || item.subject || 'Untitled meeting',
        start: time(item.start),
        end: time(item.end),
        allDay,
        private: ['private', 'personal', 'confidential'].includes(item.visibility || item.sensitivity),
        participants: (item.attendees || [])
          .map((p) => p.displayName || p.email || p.emailAddress?.name || p.emailAddress?.address)
          .filter(Boolean),
      })
      if (events.length > 10000) throw Error('Too many calendar events.')
    }
    if (google && data.nextPageToken) url.searchParams.set('pageToken', data.nextPageToken)
    next = google
      ? data.nextPageToken && url
      : data['@odata.nextLink'] && new URL(data['@odata.nextLink'])
  }
  return events
}

module.exports = { connect, renew, getEvents }
