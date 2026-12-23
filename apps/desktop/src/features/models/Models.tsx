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
  ['embedder', 'Semantic search', Search],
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
    const description = model.builtIn
      ? model.description || 'Pull key lines from the transcript'
      : model.license +
        ' license · ' +
        (model.installed
          ? 'Installed'
          : model.progress != null
            ? Math.round(model.progress * 100) + '% downloaded'
            : 'Download required')
    const selector = (
      <Selector
        size={setup ? 'lg' : 'md'}
        label={label}
        isLabelHidden={!setup}
        width={setup ? undefined : 192}
        options={choices.map((m) => ({ value: m.id, label: m.name + ' · ' + m.size }))}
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
