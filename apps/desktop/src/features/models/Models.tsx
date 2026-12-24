import { Card, Selector } from '@astryxdesign/core'
import {
  AudioLines,
  BrainCircuit,
  Check,
  Download,
  FolderInput,
  Search,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { downloadSize } from '../../shared/format'
import type { AppState, ModelKind, Run } from '../../shared/types'
import { Button } from '../../components/Button'
import { Setting } from '../../components/Setting'

type ModelsProps = {
  data: AppState
  run: Run
  setup?: boolean
}

const modelControls: [ModelKind, string, LucideIcon][] = [
  ['transcriber', 'Transcription', AudioLines],
  ['summarizer', 'Summary', BrainCircuit],
  ['embedder', 'Search', Search],
]

export function Models({ data: { models, settings, free, memory }, run, setup = false }: ModelsProps) {
  const recommended =
    memory >= 12 && free >= 4
      ? 'Whisper Small + Qwen3 4B'
      : memory >= 8 && free >= 2
        ? 'Whisper Base + Qwen3 0.6B'
        : 'Whisper Tiny + Key excerpts'
  const controls = modelControls.map(([kind, label, icon]) => {
    const choices = models.filter((m) => m.kind === kind)
    const model = choices.find((m) => m.id === settings[kind]) ?? choices[0]
    if (!model) return null
    const status = model.builtIn
      ? model.description || 'Pull key lines from the transcript'
      : model.license +
        ' license · ' +
        (model.installed
          ? 'Installed'
          : model.progress != null
            ? Math.round(model.progress * 100) + '% downloaded'
            : 'Download required')
    let description = status
    if (setup && kind === 'transcriber') {
      const detector = models.find((m) => m.kind === 'detector' && !m.installed && m.progress == null)
      if (detector?.bytes)
        description = `Also downloads Silero for noise filtering (${downloadSize(detector.bytes)})`
    }
    if (kind === 'embedder' && !model.builtIn) {
      description = (model.installed ? 'Semantic search' : 'Keywords active') + ' · ' + status
      if (setup && !model.installed && model.progress == null) description = model.description || status
    }
    const selector = (
      <Selector
        size={setup ? 'lg' : 'md'}
        label={label}
        isLabelHidden={!setup}
        width={setup ? undefined : 212}
        options={choices.map((m) => ({
          value: m.id,
          label: m.bytes
            ? m.name + ' · ' + downloadSize(m.bytes)
            : setup
              ? m.name + ' · Built in'
              : m.name,
        }))}
        value={model.id}
        onChange={(v) => run('configure', { [kind]: v })}
      />
    )
    if (setup)
      return (
        <div key={kind} className="model">
          {selector}
          <div className="line">
            <small>{description}</small>
            {model.installed && <Check size={15} />}
          </div>
        </div>
      )
    const disabled = !!model.builtIn || model.progress != null
    const remove = !model.builtIn && model.installed
    return (
      <Setting key={kind} icon={icon} label={label} description={description}>
        <div className="line model-actions">
          {selector}
          <Button
            only
            size="sm"
            disabled={disabled}
            icon={remove ? Trash2 : Download}
            onClick={() => run(remove ? 'removeModel' : 'download', model.id)}
          >
            {remove ? 'Remove model' : 'Download model'}
          </Button>
          <Button
            only
            size="sm"
            disabled={disabled || model.installed}
            icon={FolderInput}
            onClick={() => run('importModel', model.id)}
          >
            Import model
          </Button>
        </div>
      </Setting>
    )
  })
  return (
    <div className="models">
      {setup ? (
        controls
      ) : (
        <Card className="prefs-box" padding={0}>
          {controls}
        </Card>
      )}
      <small>
        {memory} GB RAM · {free} GB free
        <br />
        Suggested for this device: {recommended}
      </small>
    </div>
  )
}
