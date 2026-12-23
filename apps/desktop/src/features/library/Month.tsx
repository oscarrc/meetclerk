import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '../../components/Button'
import { date, day } from '../../shared/format'

interface MonthProps {
  selected: Date
  select: (date: Date) => void
  items: { start: number }[]
}

export function Month({ selected, select, items }: MonthProps) {
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1)
  const days = new Set(items.map((m) => day(m.start)))
  function move(n: number) {
    select(new Date(first.getFullYear(), first.getMonth() + n, 1))
  }
  return (
    <section className="calendar-card">
      <div className="line">
        <h3 className="grow">{first.toLocaleDateString('en', { month: 'long', year: 'numeric' })}</h3>
        <Button only icon={ChevronLeft} onClick={() => move(-1)}>
          Previous month
        </Button>
        <Button only icon={ChevronRight} onClick={() => move(1)}>
          Next month
        </Button>
      </div>
      <div className="month">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <small key={d}>{d}</small>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const d = new Date(first)
          d.setDate(i + 1 - ((first.getDay() + 6) % 7))
          return (
            <button
              key={i}
              aria-label={date(d)}
              aria-pressed={day(selected) === day(d)}
              onClick={() => select(d)}
              className={d.getMonth() === first.getMonth() ? '' : 'outside'}
            >
              {d.getDate()}
              {days.has(day(d)) && <i />}
            </button>
          )
        })}
      </div>
    </section>
  )
}
