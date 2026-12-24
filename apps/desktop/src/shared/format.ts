type DateInput = number | Date
export const time = (t: DateInput) =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const date = (t: DateInput) =>
  new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
export const day = (t: DateInput) => new Date(t).toDateString()
export const duration = (t: number) =>
  [Math.floor(t / 3600) || null, Math.floor(t / 60) % 60, Math.floor(t % 60)]
    .filter((n) => n !== null)
    .map((n) => String(n).padStart(2, '0'))
    .join(':')

export const downloadSize = (bytes: number) =>
  bytes >= 1e9
    ? (bytes / 1e9).toFixed(2) + ' GB'
    : bytes >= 1e6
      ? Math.round(bytes / 1e6) + ' MB'
      : Math.round(bytes / 1e3) + ' KB'
