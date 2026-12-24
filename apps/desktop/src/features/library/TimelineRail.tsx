import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { date, time } from '../../shared/format'
import type { HistoryItem } from './history'

export function TimelineRail({ rows }: { rows: HistoryItem[] }) {
  const rail = useRef<HTMLDivElement>(null)
  const stops = useRef<number[]>([])
  const [active, setActive] = useState(0)
  const [preview, setPreview] = useState<number | null>(null)
  const [capacity, setCapacity] = useState(40)
  const last = rows.length - 1
  const count = Math.min(rows.length, capacity)
  const mark = (index: number) => Math.round((index * (count - 1)) / last)
  const meeting = preview === null ? undefined : rows[preview]

  useLayoutEffect(() => {
    const main = rail.current?.closest('main')
    if (!main) return
    const track = () => {
      const next = stops.current.findIndex((y) => y >= main.scrollTop)
      const before = stops.current[next - 1]
      const after = stops.current[next]
      if (after === undefined) setActive(last)
      else if (before !== undefined && main.scrollTop - before < after - main.scrollTop)
        setActive(next - 1)
      else setActive(next)
    }
    const measure = () => {
      setCapacity(Math.max(2, Math.floor((main.clientHeight - 160) / 8)))
      const items = Array.from(main.querySelectorAll<HTMLButtonElement>('.meeting'))
      const max = main.scrollHeight - main.clientHeight
      // Spread the available scroll distance over the actual row positions, including date headings.
      const first = items[0]?.offsetTop
      const end = items[last]?.offsetTop
      if (first === undefined || end === undefined || end <= first) {
        stops.current = []
        setActive(0)
        return
      }
      const span = end - first
      stops.current = items.map((item) => (max * (item.offsetTop - first)) / span)
      track()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    const content = main.querySelector('.content')
    if (content) observer.observe(content)
    measure()
    main.addEventListener('scroll', track)
    return () => {
      observer.disconnect()
      main.removeEventListener('scroll', track)
    }
  }, [last])

  function jump(index: number) {
    const main = rail.current?.closest('main')
    const stop = stops.current[index]
    if (!main || stop === undefined) return
    main.scrollTop = stop
    setActive(index)
  }
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - rect.top - 4) / (rect.height - 8)
    const index = Math.max(0, Math.min(last, Math.round(ratio * last)))
    setPreview(index)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) jump(index)
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const targets: Partial<Record<string, number>> = {
      ArrowUp: active - 1,
      ArrowDown: active + 1,
      Home: 0,
      End: last,
      PageDown: active + 5,
      PageUp: active - 5,
    }
    const target = targets[e.key]
    if (target == null) return
    e.preventDefault()
    const index = Math.max(0, Math.min(last, target))
    jump(index)
    setPreview(index)
  }
  return (
    <div className="rail-anchor">
      <div
        className="timeline-rail"
        ref={rail}
        role="slider"
        tabIndex={0}
        aria-label="Browse meetings"
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={rows.length}
        aria-valuenow={Math.min(active, last) + 1}
        aria-valuetext={rows[active]?.title}
        onKeyDown={key}
        onBlur={() => setPreview(null)}
        onPointerDown={(e) => {
          if (e.button === 0) {
            e.currentTarget.setPointerCapture(e.pointerId)
            point(e)
          }
        }}
        onPointerMove={point}
        onPointerLeave={() => setPreview(null)}
        onPointerCancel={() => setPreview(null)}
      >
        {Array.from({ length: count }, (_, i) => {
          const distance = preview !== null && meeting ? Math.abs(mark(preview) - i) : Infinity
          return (
            <i
              key={i}
              className={i === mark(active) || distance === 0 ? 'lit' : ''}
              style={{ width: [22, 16, 11][distance] ?? 8 }}
            />
          )
        })}
        {preview !== null && meeting && (
          <div className="rail-preview" style={{ top: mark(preview) * 8 + 4 }}>
            <strong>{meeting.title}</strong>
            <small>
              {date(meeting.start)} ·{' '}
              {'allDay' in meeting && meeting.allDay ? 'All day' : time(meeting.start)}
            </small>
            <p>{'excerpt' in meeting ? meeting.excerpt : 'No recording saved'}</p>
          </div>
        )}
      </div>
    </div>
  )
}
