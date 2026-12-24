import { useEffect, useRef, useState } from 'react'
import type { Panel } from '../settings/Preferences'

export type Page = 'Today' | 'Timeline' | 'Calendar'
interface MeetingLocation {
  id: string
  position?: number
  key: string
}

export function useLibraryNavigation() {
  const [settings, setSettings] = useState<Panel | null>(null)
  const [page, setPage] = useState<Page>('Today')
  const [detail, open] = useState<MeetingLocation | null>(null)
  const [searching, setSearching] = useState(false)
  const main = useRef<HTMLElement>(null)
  const previousScroll = useRef(0)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest('.meeting-editor, [role="dialog"]')))
      )
        return
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        if (!settings) setSearching(true)
      }
    }
    window.addEventListener('keydown', key)

    return () => window.removeEventListener('keydown', key)
  }, [settings])

  function go(next: Page | 'Settings') {
    if (next === 'Settings') {
      setSettings('Recording')
      return
    }
    main.current?.scrollTo(0, 0)
    setPage(next)
    setSearching(false)
    open(null)
  }
  function show(id: string, position?: number) {
    previousScroll.current = main.current?.scrollTop || 0
    main.current?.scrollTo(0, 0)
    open({ id, position, key: crypto.randomUUID() })
  }

  function back() {
    open(null)
    requestAnimationFrame(() => main.current?.scrollTo(0, previousScroll.current))
  }
  return { page, settings, setSettings, detail, searching, setSearching, main, go, show, back }
}

export type LibraryNavigation = ReturnType<typeof useLibraryNavigation>
