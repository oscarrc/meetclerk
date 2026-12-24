export type WaveSample = [number, number]
export type LiveUpdate = { deferred: true } | { segments: Segment[]; committed: boolean }
export interface CaptureEvent {
  meetingId?: string
  live?: LiveUpdate
  warning?: string
  levels?: WaveSample
}
export type UpdateProgress = { received: number; total: number | null } | { verifying: true }
export type PlaybackAction = 'play' | 'pause' | 'seek' | 'status'
export type PlayerCommand = (command: PlaybackAction, seconds?: number) => Promise<void>
export interface PlaybackState {
  playing: boolean
  current?: number
}
export interface Segment {
  speaker?: string
  speakerName?: string
  start: number
  end: number
  text: string
}
export interface Meeting {
  id: string
  title: string
  start: number
  end?: number
  eventId?: string
  sourceId?: string
  participants: string[]
  private: boolean
  test: boolean
  pending: boolean
  audio: boolean
  duration: number
  status: string
  error?: string
  notes: string
  summary: string
  speakerFallback?: boolean
  excerpt: string
  segments: Segment[]
}
export interface SearchHit {
  id: string
  start?: number | null
  related?: boolean
}
export type CalendarKind = 'file' | 'webcal' | 'google' | 'microsoft'
export interface CalendarSource {
  id: string
  type: CalendarKind
  name: string
  temporary?: boolean
  error?: string
}
export interface CalendarEvent {
  id: string
  sourceId: string
  title: string
  start: number
  end: number
  allDay: boolean
  private: boolean
  participants: string[]
}
export type ModelKind = 'transcriber' | 'summarizer' | 'embedder'
export interface Model {
  id: string
  kind: ModelKind | 'speaker' | 'detector'
  name: string
  description?: string
  license?: string
  bytes?: number
  installed: boolean
  builtIn?: boolean
  progress: number | null
}
export interface Settings extends Record<ModelKind, string> {
  liveTranscription?: boolean
  distinguishSpeakers?: boolean
  onboarded?: boolean
  hideRecordingNotice?: boolean
  shortcut: string
  defaultShortcut: string
  shortcutAvailable: boolean
  retention?: string
  language: string
  summaryLanguage?: string
  auto: string[]
  excluded: string[]
}
export interface AppState {
  settings: Settings
  meetings: Meeting[]
  recordedEvents: string[]
  models: Model[]
  calendar: { sources: CalendarSource[]; events: CalendarEvent[] }
  memory: number
  free: number
  clients: { id: string; name: string; transcripts: 0 | 1 }[]
  activity: { at: number; client: string; tool: string }[]
}

export type ExportFormat = 'md' | 'summary' | 'txt' | 'notes' | 'wav'
export type MeetingEdit = Partial<Pick<Meeting, 'title' | 'summary' | 'notes' | 'private'>> & {
  renameSpeaker?: { speaker: string; name: string }
}
export interface CommandArgs {
  state: []
  checkUpdate: []
  downloadUpdate: []
  installUpdate: []
  configure: [patch: Partial<Settings>]
  changeShortcut: [key: string]
  captureShortcut: [listening: boolean]
  begin: [data: { title: string; event?: CalendarEvent | null; test: boolean }]
  startCapture: []
  pauseCapture: [paused: boolean]
  stopCapture: []
  finish: []
  tray: [status: 'Recording' | 'Paused']
  compact: [small: boolean]
  quit: []
  resolveDraft: [id: string, choice: 'audio' | 'text' | 'discard']
  retry: [id: string]
  edit: [id: string, patch: MeetingEdit]
  removeAudio: [id: string]
  deleteMeeting: [id: string]
  play: [id: string]
  playback: [id: string, command: PlaybackAction | 'stop', seconds?: number]
  export: [id: string, format: ExportFormat]
  openLink: [href: string]
  search: [query: string]
  addSource: [type: CalendarKind, value: string]
  removeSource: [id: string]
  refresh: []
  download: [id: string]
  importModel: [id: string]
  removeModel: [id: string]
  grant: [name: string, transcripts: boolean]
  revoke: [id: string]
  notify: [body: string]
}
interface Results {
  checkUpdate: { current: string; available: string | null; ready: boolean }
  addSource: boolean
  state: AppState
  begin: Omit<Meeting, 'excerpt'>
  stopCapture: number | null
  finish: string | null
  edit: boolean
  deleteMeeting: boolean
  play: { samples: WaveSample[] }
  playback: PlaybackState | null
  search: SearchHit[]
}
export type Action = keyof CommandArgs
export type Result<K extends Action> = K extends keyof Results ? Results[K] : void
export type Run = <K extends Action>(
  action: K,
  ...args: CommandArgs[K]
) => Promise<Result<K> | undefined>
export type Fail = (error: unknown) => void
