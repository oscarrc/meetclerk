import { ArrowDownToLine, ChevronRight, CircleCheck, Download, RefreshCw, RotateCw } from 'lucide-react'
import { downloadSize } from '../../shared/format'
import type { Model } from '../../shared/types'
import type { AppUpdate } from './useAppUpdate'

function Transfer({
  name,
  fraction,
  detail,
}: {
  name: string
  fraction: number | null
  detail?: string
}) {
  const percent = fraction == null ? undefined : Math.min(100, Math.round(fraction * 100))
  return (
    <div className="transfer">
      <div className="line">
        <span className="grow">{name}</span>
        <small>{percent == null ? detail : percent + '%'}</small>
      </div>
      <div className="transfer-track" role="progressbar" aria-label={name} aria-valuenow={percent}>
        <div
          style={{ transform: percent == null ? undefined : 'translateX(' + (percent - 100) + '%)' }}
        />
      </div>
    </div>
  )
}

function UpdateNotice({ state, hold, activate }: AppUpdate) {
  if (state.phase === 'downloading') {
    const { progress } = state
    if ('verifying' in progress) return <div className="update-status">Verifying update…</div>
    return (
      <div className="update-status">
        <Transfer
          name={'Update v' + state.version}
          fraction={progress.total ? progress.received / progress.total : null}
          detail={progress.received ? downloadSize(progress.received) : 'Starting…'}
        />
      </div>
    )
  }
  if (state.phase === 'checking' || state.phase === 'installing' || state.phase === 'downloaded') {
    return (
      <div className="update-status line">
        <RefreshCw size={15} />
        {state.phase === 'checking' ? 'Checking for updates…' : 'Installing update…'}
      </div>
    )
  }
  if (state.phase === 'available' || state.phase === 'ready') {
    const ready = state.phase === 'ready'
    const Icon = ready ? RotateCw : ArrowDownToLine
    return (
      <button
        className="update-status update-action line"
        disabled={ready && !!hold}
        onClick={activate}
        title={
          ready
            ? hold || 'Restart and install v' + state.version
            : 'Download, install and restart Meetclerk'
        }
      >
        <Icon size={16} />
        {ready ? hold || 'Restart to update' : 'Update to v' + state.version}
      </button>
    )
  }
  return (
    <button
      className="update-status line"
      onClick={activate}
      title={state.phase === 'current' ? 'Check for updates' : 'Could not check for updates. Try again.'}
    >
      {state.phase === 'current' ? (
        <>
          <CircleCheck size={15} />
          <span className="grow">Up to date</span>
          <small>v{state.version}</small>
        </>
      ) : (
        <>
          <RefreshCw size={15} />
          Retry update check
        </>
      )}
    </button>
  )
}

export function SidebarDownloads({
  models,
  update,
  openModels,
}: {
  models: Model[]
  update: AppUpdate
  openModels: () => void
}) {
  const active = models.filter((m) => m.progress != null)
  return (
    <div className="sidebar-downloads">
      {active.length > 0 && (
        <div className="model-transfers">
          <button className="line" onClick={openModels} title="Open local model settings">
            <Download size={15} />
            <span className="grow">Model downloads</span>
            <ChevronRight size={14} />
          </button>
          {active.map((m) => (
            <Transfer key={m.id} name={m.name} fraction={m.progress} />
          ))}
        </div>
      )}
      <div aria-live={update.state.phase === 'downloading' ? 'off' : 'polite'} aria-atomic="true">
        <UpdateNotice {...update} />
      </div>
    </div>
  )
}
