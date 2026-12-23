import React, { useLayoutEffect, useRef, useState } from 'react'
import { date, time } from './ui'

export function TimelineRail({ rows }) {
  const rail = useRef(null)
  const stops = useRef([])
  const [active, setActive] = useState(0)
  const [preview, setPreview] = useState(null)
  const [capacity, setCapacity] = useState(40)
  const last = rows.length - 1
  const count = Math.min(rows.length, capacity)
  const mark = (index) => Math.round((index * (count - 1)) / last)
  const meeting = rows[preview]

  useLayoutEffect(() => {
    const main = rail.current.closest('main')
    function track() {
      const next = stops.current.findIndex((y) => y >= main.scrollTop)
      setActive(
        next < 0
          ? last
          : next > 0 && main.scrollTop - stops.current[next - 1] < stops.current[next] - main.scrollTop
            ? next - 1
            : next,
      )
    }
    function measure() {
      setCapacity(Math.max(2, Math.floor((main.clientHeight - 160) / 8)))
      const items = Array.from(main.querySelectorAll('.meeting'))
      const max = main.scrollHeight - main.clientHeight
      // Spread the available scroll distance over the actual row positions, including date headings.
      const first = items[0].offsetTop
      const span = items[last].offsetTop - first
      stops.current = items.map((item) => (max * (item.offsetTop - first)) / span)
      track()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    observer.observe(main.querySelector('.content'))
    measure()
    main.addEventListener('scroll', track)
    return () => {
      observer.disconnect()
      main.removeEventListener('scroll', track)
    }
  }, [last])

  function jump(index) {
    rail.current.closest('main').scrollTop = stops.current[index]
    setActive(index)
  }
  function point(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - rect.top - 4) / (rect.height - 8)
    const index = Math.max(0, Math.min(last, Math.round(ratio * last)))
    setPreview(index)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) jump(index)
  }
  function key(e) {
    const target = {
      ArrowUp: active - 1,
      ArrowDown: active + 1,
      Home: 0,
      End: last,
      PageDown: active + 5,
      PageUp: active - 5,
    }[e.key]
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
        aria-label="Browse recordings"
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
          const distance = meeting ? Math.abs(mark(preview) - i) : Infinity
          return (
            <i
              key={i}
              className={i === mark(active) || distance === 0 ? 'lit' : ''}
              style={{ width: [22, 16, 11][distance] ?? 8 }}
            />
          )
        })}
        {meeting && (
          <div className="rail-preview" style={{ top: mark(preview) * 8 + 4 }}>
            <strong>{meeting.title}</strong>
            <small>
              {date(meeting.start)} · {time(meeting.start)}
            </small>
            <p>
              {(meeting.summary || meeting.notes || meeting.segments[0]?.text || '').replace(
                /^#+\s+|\*\*/gm,
                '',
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
