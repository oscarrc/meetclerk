import { Card, Selector, Switch } from '@astryxdesign/core'
import { Languages, Mic, Users, AudioLines, Download, FolderInput, Trash2 } from 'lucide-react'
import type { AppState, Model, Run } from '../../shared/types'
import { Button } from '../../components/Button'
import { downloadSize } from '../../shared/format'
import { Setting } from '../../components/Setting'
import { Models } from '../models/Models'

const languages = [
  { value: 'auto', label: 'Automatic' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ja', label: 'Japanese' },
  { value: 'zh', label: 'Chinese' },
]

export function ModelsPanel({ data, run }: { data: AppState; run: Run }) {
  const detector = data.models.find((model) => model.kind === 'detector')
  const speakers = data.models.filter((model) => model.kind === 'speaker')
  const missing = speakers.filter((model) => !model.installed)
  return (
    <>
      <h3>Models</h3>
      <Models data={data} run={run} />
      {detector && (
        <Card className="prefs-box" padding={0}>
          <ModelFile model={detector} run={run} />
        </Card>
      )}
      <h3>Speakers</h3>
      <Card className="prefs-box" padding={0}>
        <Setting
          icon={Users}
          label="Distinguish individual speakers"
          description={
            missing.length
              ? 'Turn on to download both models (36 MB). Until then, the transcript shows “You” and “Others”.'
              : 'Group voices on this device after recording. Click a speaker in the transcript to rename them.'
          }
        >
          <Switch
            label="Distinguish individual speakers"
            isLabelHidden
            value={!!data.settings.distinguishSpeakers}
            onChange={(distinguishSpeakers) => {
              void run('configure', { distinguishSpeakers })
              if (distinguishSpeakers) {
                for (const model of missing) if (model.progress == null) void run('download', model.id)
              }
            }}
          />
        </Setting>
        {speakers.map((model) => (
          <ModelFile key={model.id} model={model} run={run} />
        ))}
      </Card>
      <h3>Language</h3>
      <Card className="prefs-box" padding={0}>
        <Setting
          icon={Mic}
          label="Spoken language"
          description="Choose the language used in your meetings."
        >
          <Selector
            label="Spoken language"
            isLabelHidden
            width={192}
            options={languages}
            value={data.settings.language}
            onChange={(language) => run('configure', { language })}
          />
        </Setting>
        {data.settings.summarizer.startsWith('qwen') && (
          <Setting
            icon={Languages}
            label="Overview language"
            description="Automatic follows the language of the transcript."
          >
            <Selector
              label="Overview language"
              isLabelHidden
              width={192}
              options={languages}
              value={data.settings.summaryLanguage || 'auto'}
              onChange={(summaryLanguage) => run('configure', { summaryLanguage })}
            />
          </Setting>
        )}
      </Card>
    </>
  )
}

function ModelFile({ model, run }: { model: Model; run: Run }) {
  return (
    <Setting
      icon={AudioLines}
      label={model.name}
      description={[
        model.description,
        downloadSize(model.bytes ?? 0),
        model.license,
        model.installed
          ? 'Installed'
          : model.progress == null
            ? 'Optional'
            : Math.round(model.progress * 100) + '% downloaded',
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      <div className="line">
        <Button
          only
          size="sm"
          disabled={model.progress != null}
          icon={model.installed ? Trash2 : Download}
          onClick={() => run(model.installed ? 'removeModel' : 'download', model.id)}
        >
          {(model.installed ? 'Remove ' : 'Download ') + model.name}
        </Button>
        <Button
          only
          size="sm"
          disabled={model.installed || model.progress != null}
          icon={FolderInput}
          onClick={() => run('importModel', model.id)}
        >
          {'Import ' + model.name}
        </Button>
      </div>
    </Setting>
  )
}
