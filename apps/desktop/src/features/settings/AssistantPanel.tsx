import { useState } from 'react'
import { Card, Switch, TextInput } from '@astryxdesign/core'
import { Clock3, Copy, KeyRound, FileText, Plug, ShieldCheck } from 'lucide-react'
import type { AppState, Run } from '../../shared/types'
import { date, time } from '../../shared/format'
import { Button } from '../../components/Button'
import { Setting } from '../../components/Setting'

export function useClientForm(run: Run) {
  const [name, setName] = useState('')
  const [transcripts, setTranscripts] = useState(false)
  const [copied, setCopied] = useState(false)

  async function grant() {
    await run('grant', name.trim(), transcripts)
    setName('')
    setCopied(true)
  }

  return { name, setName, transcripts, setTranscripts, copied, setCopied, grant }
}

type AssistantPanelProps = Pick<AppState, 'clients' | 'activity'> & {
  run: Run
  form: ReturnType<typeof useClientForm>
}

export function AssistantPanel({ clients, activity, run, form }: AssistantPanelProps) {
  const { name, setName, transcripts, setTranscripts, copied, setCopied, grant } = form
  return (
    <>
      <h3>Client access</h3>
      <Card className="prefs-box" padding={0}>
        <Setting
          icon={ShieldCheck}
          label={clients.length ? 'Read-only access enabled' : 'Access is off'}
          description="Clients can read non-private meeting details, summaries and upcoming events. Summaries can quote speech. External clients may send this content to cloud models."
        />
        {clients.map((c) => (
          <Setting
            key={c.id}
            icon={Plug}
            label={c.name}
            description={c.transcripts ? 'Includes transcripts' : 'Transcripts excluded'}
          >
            <Button onClick={() => run('revoke', c.id)}>Revoke</Button>
          </Setting>
        ))}
      </Card>
      <h3>Add a client</h3>
      <Card className="prefs-box" padding={0}>
        <Setting icon={Plug} label="Client name">
          <TextInput
            label="Client name"
            isLabelHidden
            width={192}
            value={name}
            onChange={(v) => {
              setName(v)
              setCopied(false)
            }}
          />
        </Setting>
        <Setting icon={FileText} label="Include transcript search and excerpts">
          <Switch
            label="Include transcript search and excerpts"
            isLabelHidden
            value={transcripts}
            onChange={setTranscripts}
          />
        </Setting>
        <Setting
          icon={KeyRound}
          label="MCP configuration"
          description={
            copied
              ? "Paste into your client's MCP settings. Keep the access token private."
              : 'Keep the access token private.'
          }
        >
          <Button disabled={!name.trim()} icon={Copy} onClick={grant}>
            Allow and copy configuration
          </Button>
        </Setting>
      </Card>
      {activity.length > 0 && (
        <>
          <h3>Recent activity</h3>
          <Card className="prefs-box" padding={0}>
            {activity.map((a, i) => (
              <Setting key={i} icon={Clock3} label={a.client} description={a.tool}>
                <small>
                  {date(a.at)} · {time(a.at)}
                </small>
              </Setting>
            ))}
          </Card>
        </>
      )}
    </>
  )
}
