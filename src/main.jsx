import { Library } from './Library'
import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import '@astryxdesign/theme-neutral/theme.css'
import '@fontsource-variable/inter/index.css'
import { Theme } from '@astryxdesign/core'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'
import { ArrowRight, ShieldCheck, X, Mic } from 'lucide-react'
import { B, Logo, Wave, Models, call } from './ui'
import './style.css'

function App() {
  const [data, setData] = useState(),
    [error, setError] = useState(''),
    [query, setQuery] = useState('')
  const seq = useRef(0),
    test = useRef(false)
  async function refresh() {
    const i = ++seq.current
    const next = await call('state', query)
    if (i === seq.current) setData(next)
  }
  function fail(e) {
    setError(e.message.replace(/^Error invoking remote method .*?: Error: /, ''))
  }
  async function run(...args) {
    try {
      const result = await call(...args)
      await refresh()
      return result
    } catch (e) {
      fail(e)
    }
  }
  useEffect(() => {
    refresh().catch(fail)
    return window.meet.on((msg) => {
      if (!msg) refresh().catch(fail)
    })
  }, [query])
  async function enter(install, check = false) {
    test.current = check
    if (install)
      for (const m of data.models)
        if (m.id === data.settings[m.kind] && !m.installed) void run('download', m.id)
    await run('configure', { onboarded: true })
  }
  return (
    <>
      {error && (
        <div role="alert" className="toast">
          {error}
          <B only icon={X} onClick={() => setError('')}>
            Dismiss
          </B>
        </div>
      )}
      {data?.settings.onboarded && (
        <Library
          {...{ data, run, fail, query, setQuery, test, error }}
          clearError={() => setError('')}
        />
      )}
      {data && !data.settings.onboarded && (
        <div className="setup">
          <div className="cover">
            <Logo />
            <div>
              <Wave />
              <h1>
                Your meetings,
                <br />
                on your device.
              </h1>
              <p>Record both sides of a call. Find a decision in the transcript and play it back.</p>
            </div>
            <div className="line">
              <ShieldCheck size={18} />
              No bot joins your calls.
            </div>
          </div>
          <div className="choices">
            <h2>Choose your local models</h2>
            <p>Transcripts and summaries run offline after setup. You can change models in Settings.</p>
            <Models data={data} run={run} setup />
            <B primary width="100%" endContent={<ArrowRight size={17} />} onClick={() => enter(true)}>
              {data.models.some((m) => m.id === data.settings[m.kind] && !m.installed)
                ? 'Download and continue'
                : 'Continue'}
            </B>
            <B variant="ghost" onClick={() => enter(false)}>
              Skip setup for now
            </B>
            <small>Recording works while models download.</small>
            <B icon={Mic} variant="ghost" onClick={() => enter(false, true)}>
              Continue with a private audio test
            </B>
          </div>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(
  <Theme mode="system" theme={neutralTheme}>
    <App />
  </Theme>,
)
