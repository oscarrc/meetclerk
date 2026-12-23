import './bridge'
import React from 'react'
import { Button, Card, Selector } from '@astryxdesign/core'
import { Search, AudioLines, BrainCircuit, Download, FolderInput, Trash2, Check } from 'lucide-react'
export const call = window.meet.call
export const time = (t) =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const date = (t) =>
  new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
export const day = (t) => new Date(t).toDateString()
export const duration = (t) =>
  [Math.floor(t / 3600) || null, Math.floor(t / 60) % 60, Math.floor(t % 60)]
    .filter((n) => n !== null)
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
export function B({ children, icon: Icon, only, primary, disabled, ...props }) {
  return (
    <Button
      size="lg"
      variant={primary ? 'primary' : only ? 'ghost' : 'secondary'}
      isDisabled={disabled}
      label={children}
      isIconOnly={only}
      icon={Icon && <Icon size={16} />}
      {...props}
    />
  )
}
export function Logo() {
  return (
    <div className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="currentColor" />
        <path
          d="M7 14v5m4.5-9v12M16 7v18m4.5-14v10M25 14v4"
          stroke="var(--paper)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      Meetclerk
    </div>
  )
}
export function Wave({ seed = 0 }) {
  return (
    <svg className="wave" viewBox="0 0 440 118" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 110 }, (_, i) => {
        const h =
          2 +
          Math.abs(Math.sin(i * 0.091 + seed) ** 2 * Math.sin(i * 0.034) * Math.cos(i * 0.41 + seed)) *
            48
        return (
          <path
            key={i}
            d={'M' + (2 + i * 4) + ' ' + (59 - h) + 'v' + 2 * h}
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        )
      })}
    </svg>
  )
}
export function Setting({ icon: Icon, label, description, children }) {
  return (
    <div className="setting">
      <Icon size={16} aria-hidden="true" />
      <div className="grow">
        <strong>{label}</strong>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function Models({ data: { models, settings, free, memory }, run, setup = false }) {
  const recommended =
    memory >= 12 && free >= 4
      ? 'Whisper Small + Qwen3 4B'
      : memory >= 8 && free >= 2
        ? 'Whisper Base + Qwen3 0.6B'
        : 'Whisper Tiny + Key excerpts'
  const controls = [
    ['transcriber', 'Transcription', AudioLines],
    ['summarizer', 'Summary', BrainCircuit],
    ['embedder', 'Semantic search', Search],
  ].map(([kind, label, icon]) => {
    const model = models.find((m) => m.id === settings[kind])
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
        options={models
          .filter((m) => m.kind === kind)
          .map((m) => ({ value: m.id, label: m.name + ' · ' + m.size }))}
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
          <B
            only
            size="sm"
            disabled={disabled}
            icon={remove ? Trash2 : Download}
            onClick={() => run(remove ? 'removeModel' : 'download', model.id)}
          >
            {remove ? 'Remove model' : 'Download model'}
          </B>
          <B
            only
            size="sm"
            disabled={disabled || model.installed}
            icon={FolderInput}
            onClick={() => run('importModel', model.id)}
          >
            Import model
          </B>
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
