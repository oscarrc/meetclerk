import { ArrowRight, ShieldCheck, Mic } from 'lucide-react'
import { Button } from '../../components/Button'
import { Logo, Wave } from '../../components/Brand'
import type { AppState, Run } from '../../shared/types'
import { Models } from '../models/Models'

interface OnboardingProps {
  data: AppState
  run: Run
  requestTest: () => void
}
export function Onboarding({ data, run, requestTest }: OnboardingProps) {
  async function enter(install: boolean, check = false) {
    if (check) requestTest()
    if (install)
      for (const m of data.models)
        if (m.id === data.settings[m.kind] && !m.installed) void run('download', m.id)
    await run('configure', { onboarded: true })
  }
  return (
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
        <p>Search works offline. You can change all three models in Settings.</p>
        <Models data={data} run={run} setup />
        <Button primary width="100%" endContent={<ArrowRight size={17} />} onClick={() => enter(true)}>
          {data.models.some((m) => m.id === data.settings[m.kind] && !m.installed)
            ? 'Download and continue'
            : 'Continue'}
        </Button>
        <Button variant="ghost" onClick={() => enter(false)}>
          Skip setup for now
        </Button>
        <small>Recording works while models download.</small>
        <Button icon={Mic} variant="ghost" onClick={() => enter(false, true)}>
          Continue with a private audio test
        </Button>
      </div>
    </div>
  )
}
