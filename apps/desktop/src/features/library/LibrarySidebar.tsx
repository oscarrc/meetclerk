import { type LucideIcon, CalendarDays, Clock3, LockKeyhole, Search, Settings2, Sun } from 'lucide-react'
import { Logo } from '../../components/Brand'
import { platform } from '../../shared/bridge'
import type { Meeting, Model } from '../../shared/types'
import { MeetingSearch } from './MeetingSearch'
import type { Page, LibraryNavigation } from './useLibraryNavigation'

const nav: [Page | 'Settings', LucideIcon][] = [
  ['Today', Sun],
  ['Timeline', Clock3],
  ['Calendar', CalendarDays],
  ['Settings', Settings2],
]

interface SidebarProps {
  navigation: LibraryNavigation
  active?: Page
  meetings: Meeting[]
  models: Model[]
  embedder: string
}

export function LibrarySidebar({ navigation, active, meetings, models, embedder }: SidebarProps) {
  const { searching, setSearching, go, show } = navigation
  return (
    <aside>
      <Logo />
      <button
        type="button"
        className="search line"
        aria-label="Search meetings"
        aria-haspopup="dialog"
        onClick={() => setSearching(true)}
      >
        <Search size={16} />
        Search
        <kbd>{platform === 'darwin' ? '⌘' : 'Ctrl'} + K</kbd>
      </button>
      {searching && (
        <MeetingSearch
          missingModel={models.some((m) => m.id === embedder && !m.installed && m.progress == null)}
          meetings={meetings}
          show={show}
          close={() => setSearching(false)}
        />
      )}
      <nav>
        {nav.map(([name, Icon]) => (
          <button
            className="line"
            key={name}
            onClick={() => go(name)}
            aria-current={active === name ? 'page' : undefined}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
      </nav>
      {models.map(
        (m) =>
          m.progress != null && (
            <small key={m.id}>
              {m.name} · {Math.round(m.progress * 100)}%
            </small>
          ),
      )}
      <div className="local line">
        <LockKeyhole size={15} />
        Stored locally
      </div>
    </aside>
  )
}
