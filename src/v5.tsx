import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type TouchEvent } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Copy, GripVertical, Image as ImageIcon, Info, Moon, Plus, Save, Search, Sun, Trash2, Upload, X } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { parseImportedChordText, readChordSheetImage } from './chordImport'
import { capoShapeKey, chooseBestGuitar2Option, chooseDisplayedSunday, findSongTitleMatches, formatLocalIsoDate, formatSundayDateParts, formatSundayTitle, formatTransposedChordLine, generateCompatibleGuitar2Options, guitar2ProgressionAtCapo, isIsoDate, isSundayIso, keyOptions, nextUnusedSundayIso, normalizeKey, normalizeSongTitle, noteIndex, parseChordProgression, parseLocalIsoDate, shiftKey, simplifyChord, sortSongsByTitle, soundingKey, startingChordOptions, suggestGuitar2Arrangement, suggestGuitar2Progression, toIsoDate, transposeChord, transposeProgressionText, type Notation } from './music'
import type { PrivateSession, Section, Settings, Setlist, Song, SundaySectionKey, SundaySections } from './data'
import { BrandLogo } from './components/BrandLogo'
import { duplicateEventFlowSong, duplicateWorshipFlowSong, getWorshipFlowStartingChord, moveEventFlowSong, moveWorshipFlowSong, orderedEventFlowIds, orderedWorshipFlowIds, selectEventFlowSong, selectWorshipFlowSong, type WorshipFlowStartingChordPreferences } from './worshipFlow'
import { barreSegments, fretboardRow, guitarStringNames, guitarStringNumbers, stringIndicator } from './chordDiagram'
import { chordDefinitions } from './chordDefinitions'
import type { ChordDefinition } from './chordDefinitions'
import { useSongReordering } from './songReordering'
import { useScreenWakeLock } from './useScreenWakeLock'

const editorKey = () => crypto.randomUUID()
const sundaySectionKeys: SundaySectionKey[] = ['worship', 'message', 'communion', 'contribution', 'closing']
const sundaySectionNames: Record<SundaySectionKey, string> = {
  worship: 'Worship',
  message: 'Message Song',
  communion: 'Communion Song',
  contribution: 'Contribution Song',
  closing: 'Closing Song',
}

function normalizeSundaySections(setlist: Setlist): SundaySections {
  if (setlist.sundaySections) return setlist.sundaySections
  return {
    worship: { enabled: true, songIds: setlist.songIds },
    message: { enabled: false, songIds: [] },
    communion: { enabled: false, songIds: [] },
    contribution: { enabled: false, songIds: [] },
    closing: { enabled: false, songIds: [] },
  }
}

function combinedSundaySongIds(sections: SundaySections) {
  return sundaySectionKeys.flatMap((key) => sections[key].songIds)
}

function SundaySectionDropdown({ value, onChange }: { value: SundaySectionKey; onChange: (value: SundaySectionKey) => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [activeIndex, setActiveIndex] = useState(() => sundaySectionKeys.indexOf(value))

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [])

  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  const selectOption = (key: SundaySectionKey) => {
    onChange(key)
    setOpen(false)
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(event.key === 'ArrowUp' ? sundaySectionKeys.length - 1 : sundaySectionKeys.indexOf(value))
      setOpen(true)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const handleOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (index + offset + sundaySectionKeys.length) % sundaySectionKeys.length
      setActiveIndex(nextIndex)
      optionRefs.current[nextIndex]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
      optionRefs.current[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(sundaySectionKeys.length - 1)
      optionRefs.current[sundaySectionKeys.length - 1]?.focus()
    }
  }

  return (
    <div className="sunday-section-dropdown" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`sunday-section-dropdown-trigger${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{sundaySectionNames[value]}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <div className={`sunday-section-dropdown-menu${open ? ' open' : ''}`} role="listbox" aria-label="Section to add songs to">
        {sundaySectionKeys.map((key, index) => (
          <button
            ref={(element) => { optionRefs.current[index] = element }}
            key={key}
            type="button"
            role="option"
            aria-selected={key === value}
            className={`sunday-section-dropdown-option${key === value ? ' selected' : ''}${index === activeIndex ? ' active' : ''}`}
            onMouseEnter={() => setActiveIndex(index)}
            onFocus={() => setActiveIndex(index)}
            onClick={() => selectOption(key)}
            onKeyDown={(event) => handleOptionKeyDown(event, index)}
            tabIndex={open ? 0 : -1}
          >
            {sundaySectionNames[key]}
          </button>
        ))}
      </div>
    </div>
  )
}

function AppDatePicker({ value, onChange, label, sundaysOnly = false, iconOnly = false }: { value: string; onChange: (value: string) => void; label: string; sundaysOnly?: boolean; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedDate = parseLocalIsoDate(value)
  const [viewDate, setViewDate] = useState(() => selectedDate ?? new Date())

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [])

  useEffect(() => {
    if (open) setViewDate(selectedDate ?? new Date())
  }, [open, value])

  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(viewDate)
  const firstWeekday = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ]

  const moveMonth = (amount: number) => setViewDate((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1))
  const moveYear = (amount: number) => setViewDate((current) => new Date(current.getFullYear() + amount, current.getMonth(), 1))

  const selectDay = (day: number) => {
    const next = formatLocalIsoDate(new Date(year, month, day))
    if (sundaysOnly && !isSundayIso(next)) return
    onChange(next)
    setOpen(false)
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const displayDate = selectedDate
    ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(selectedDate)
    : value

  return (
    <div className="app-date-picker" ref={rootRef}>
      <button ref={triggerRef} type="button" className={`${iconOnly ? 'app-date-picker-icon-trigger' : 'app-date-picker-trigger'}${open ? ' open' : ''}`} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <CalendarDays size={iconOnly ? 18 : 15} aria-hidden="true" />
        {!iconOnly && <span>{displayDate}</span>}
        {!iconOnly && <ChevronDown size={15} aria-hidden="true" />}
      </button>
      <div className={`app-date-picker-calendar${open ? ' open' : ''}`} role="dialog" aria-label={label}>
        <div className="app-date-picker-navigation">
          <button type="button" onClick={() => moveYear(-1)} aria-label="Previous year">«</button>
          <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month">‹</button>
          <strong>{monthLabel}</strong>
          <button type="button" onClick={() => moveMonth(1)} aria-label="Next month">›</button>
          <button type="button" onClick={() => moveYear(1)} aria-label="Next year">»</button>
        </div>
        <div className="app-date-picker-weekdays" aria-hidden="true">
          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="app-date-picker-days">
          {cells.map((day, index) => {
            if (!day) return <span className="app-date-picker-empty" key={`empty-${index}`} />
            const iso = formatLocalIsoDate(new Date(year, month, day))
            const isSelected = iso === value
            const disabled = sundaysOnly && !isSundayIso(iso)
            return (
              <button key={iso} type="button" disabled={disabled} className={isSelected ? 'selected' : ''} aria-pressed={isSelected} onClick={() => selectDay(day)}>
                {day}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function SavedScheduleDropdown({ value, options, onChange, label, dateValue, onDateChange, sundaysOnly = false }: { value: string; options: Array<{ id: string; label: string }>; onChange: (value: string) => void; label: string; dateValue: string; onDateChange: (value: string) => void; sundaysOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex((option) => option.id === value)))
  const selected = options.find((option) => option.id === value)

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [])

  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  useEffect(() => {
    setActiveIndex(Math.max(0, options.findIndex((option) => option.id === value)))
  }, [value, options])

  const selectOption = (id: string) => {
    onChange(id)
    setOpen(false)
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(event.key === 'ArrowUp' ? options.length - 1 : Math.max(0, options.findIndex((option) => option.id === value)))
      setOpen(true)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const handleOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (index + offset + options.length) % options.length
      setActiveIndex(nextIndex)
      optionRefs.current[nextIndex]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
      optionRefs.current[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(options.length - 1)
      optionRefs.current[options.length - 1]?.focus()
    }
  }

  return (
    <div className="saved-schedule-dropdown" ref={rootRef}>
      <div className="saved-schedule-dropdown-control">
        <AppDatePicker value={dateValue} onChange={onDateChange} label={`Choose ${label.toLowerCase()}`} sundaysOnly={sundaysOnly} iconOnly />
        <button ref={triggerRef} type="button" className={`saved-schedule-dropdown-trigger${open ? ' open' : ''}`} aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)} onKeyDown={handleTriggerKeyDown}>
          <span className="saved-schedule-dropdown-text">
            <small>{label}</small>
            <strong>{selected?.label ?? ''}</strong>
          </span>
          <ChevronDown className="saved-schedule-dropdown-chevron" size={16} aria-hidden="true" />
        </button>
      </div>
      <div className={`saved-schedule-dropdown-menu${open ? ' open' : ''}`} role="listbox" aria-label={label}>
        {options.map((option, index) => (
          <button
            ref={(element) => { optionRefs.current[index] = element }}
            key={option.id}
            type="button"
            role="option"
            aria-selected={option.id === value}
            className={`saved-schedule-dropdown-option${option.id === value ? ' selected' : ''}${index === activeIndex ? ' active' : ''}`}
            onMouseEnter={() => setActiveIndex(index)}
            onFocus={() => setActiveIndex(index)}
            onClick={() => selectOption(option.id)}
            onKeyDown={(event) => handleOptionKeyDown(event, index)}
            tabIndex={open ? 0 : -1}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

const sectionTypes = ['Verse', 'Chorus', 'Bridge', 'Pre-Chorus', 'Intro'] as const
const isSectionType = (name: string) => sectionTypes.some((sectionType) => sectionType === name)

function formatScheduleDate(value: string) {
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
}

function ConfirmDialog({ open, title, message, confirmLabel = 'Delete', cancelLabel = 'Cancel', onConfirm, onCancel }: { open: boolean; title: string; message: string; confirmLabel?: string; cancelLabel?: string; onConfirm: () => Promise<void> | void; onCancel: () => void }) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCancelRef = useRef(onCancel)
  const isSubmittingRef = useRef(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  onCancelRef.current = onCancel

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    isSubmittingRef.current = false
    setLoading(false)
    setError('')
    cancelButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmittingRef.current) {
        event.preventDefault()
        onCancelRef.current()
      }
      if (event.key !== 'Tab') return
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.confirm-dialog button:not(:disabled)'))
      if (!buttons.length) return
      const firstButton = buttons[0]
      const lastButton = buttons[buttons.length - 1]
      if (event.shiftKey && document.activeElement === firstButton) {
        event.preventDefault()
        lastButton.focus()
      } else if (!event.shiftKey && document.activeElement === lastButton) {
        event.preventDefault()
        firstButton.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus()
    }
  }, [open])

  const handleConfirm = async () => {
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    setLoading(true)
    setError('')
    try {
      await onConfirm()
      onCancel()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Unable to delete this item.')
      isSubmittingRef.current = false
      setLoading(false)
    }
  }

  if (!open) return null

  return (
    <div className="confirm-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !loading) onCancel() }}>
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message">
        <h2 id="confirm-dialog-title">{title}</h2>
        <p id="confirm-dialog-message">{message}</p>
        {error && <p className="confirm-dialog-error" role="alert">{error}</p>}
        <div className="confirm-dialog-actions">
          <button ref={cancelButtonRef} type="button" className="secondary-button" onClick={onCancel} disabled={loading}>{cancelLabel}</button>
          <button type="button" className="danger-button" onClick={() => void handleConfirm()} disabled={loading}>{loading ? 'Deleting…' : confirmLabel}</button>
        </div>
      </section>
    </div>
  )
}

function normalizeYouTubeUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    const hostname = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (hostname === 'youtu.be') return url.pathname.length > 1 ? url.toString() : null
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(hostname)) return null
    return url.pathname === '/watch' && Boolean(url.searchParams.get('v')) ? url.toString() : null
  } catch {
    return null
  }
}

function renderNoteText(notes: string) {
  return notes.split(/(https?:\/\/[^\s]+)/g).map((part, index) => {
    if (!/^https?:\/\//i.test(part)) return <Fragment key={index}>{part}</Fragment>
    const href = part.replace(/[),.!?;:]+$/, '')
    const trailing = part.slice(href.length)
    return <Fragment key={index}><a href={href} target="_blank" rel="noopener noreferrer">{href}</a>{trailing}</Fragment>
  })
}

const hasCustomGuitar2 = (song: Song) => song.guitar2Customized || song.sections.some((section) => Boolean(section.guitar2ChordText?.trim()))

const guitar2TextForSection = (section: Section, notation: Notation, guitar1Capo = 0, guitar2Capo?: number, concertTranspose = 0) => {
  const custom = section.guitar2ChordText?.trim()
  if (guitar2Capo === undefined) return custom || suggestGuitar2Progression(section.chordText || '', notation, guitar1Capo)
  if (custom) return transposeProgressionText(custom, concertTranspose, notation)
  return guitar2ProgressionAtCapo(transposeProgressionText(section.chordText || '', concertTranspose, notation), guitar1Capo, guitar2Capo, notation)
}

type SelectedGuitar2Option = {
  shapeKey: string
  capo: number
  concertKey: string
}

const selectCompatibleGuitar2Option = (concertKey: string, options: ReturnType<typeof generateCompatibleGuitar2Options>, requestedShapeKey: string | undefined, guitar1Text: string, guitar1Capo: number, notation: Notation) => {
  const option = options.find((candidate) => candidate.key === requestedShapeKey)
    ?? (requestedShapeKey ? options.find((candidate) => normalizeKey(candidate.key) === normalizeKey(requestedShapeKey)) : undefined)
    ?? chooseBestGuitar2Option(options.filter((candidate) => normalizeKey(candidate.key) !== normalizeKey(capoShapeKey(concertKey, guitar1Capo, notation))), guitar1Text, guitar1Capo, notation)
  return option ? { shapeKey: option.key, capo: option.capo, concertKey } : null
}

const sectionChordLines = (section: Section) => {
  if (typeof section.chordText === 'string' && section.chordText.trim()) {
    return section.chordText.split(/\n/).filter(Boolean)
  }
  if (Array.isArray(section.chordLines) && section.chordLines.length) {
    return section.chordLines.filter(Boolean)
  }

  if (Array.isArray(section.lines) && section.lines.length) {
    return section.lines.filter(Boolean)
  }

  return []
}

const displayChord = (chord: string, interval: number, notation: Notation, simplifyValue: boolean) => {
  const nextChord = simplifyValue ? simplifyChord(chord) : chord
  return transposeChord(nextChord, interval, notation)
}

const renderChordLine = (line: string, interval: number, notation: Notation, simplifyValue: boolean) => {
  return <span className="chord-token">{formatTransposedChordLine(line, interval, notation, simplifyValue)}</span>
}

export function HomePage({ songs, setlists, privateSessions, onCreateSong, isOwner }: { songs: Song[]; setlists: Setlist[]; privateSessions: PrivateSession[]; onCreateSong: () => void; isOwner: boolean }) {
  const sunday = chooseDisplayedSunday(setlists) ?? null
  const formattedDate = sunday?.date ? formatSundayDateParts(sunday.date) : null
  const today = toIsoDate(new Date())
  const upcomingEvents = privateSessions
    .filter((session) => (isOwner || session.isPublic) && isIsoDate(session.date) && session.date >= today)
    .sort((left, right) => left.date.localeCompare(right.date) || left.name.localeCompare(right.name))
  const recentSongs = songs
    .slice()
    .sort((left, right) => (Date.parse(right.createdAt ?? '') || 0) - (Date.parse(left.createdAt ?? '') || 0))

  return (
    <div className="page v5-home">
      <header className="v5-home-header">
        <BrandLogo variant="full" size={32} />
      </header>

      {sunday && (
        <section className="home-sunday">
          <div>
            <span className="eyebrow">This Sunday</span>
            <h2>{formattedDate
              ? <>{formattedDate.month} {formattedDate.day}<sup>{formattedDate.suffix}</sup></>
              : sunday.date || sunday.name}</h2>
          </div>
          <Link className="primary-button" to="/sunday">
            Open Sunday <ChevronRight size={15} />
          </Link>
        </section>
      )}

      {upcomingEvents.map((upcomingEvent) => (
        <section className="home-sunday home-event" key={upcomingEvent.id}>
          <div>
            <span className="eyebrow">Upcoming Event</span>
            <h2>{upcomingEvent.name || 'Event'}</h2>
            <p>{new Date(`${upcomingEvent.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
          <Link className="primary-button" to={`/private-session?session=${encodeURIComponent(upcomingEvent.id)}`}>
            Open Event <ChevronRight size={15} />
          </Link>
        </section>
      ))}

      <div className="home-actions">
        {isOwner && <button onClick={onCreateSong}>
          <Plus size={18} />
          <b>Add song</b>
          <small>Build a chord sheet</small>
        </button>}
        <Link to="/songs">
          <Search size={18} />
          <b>Song library</b>
          <small>Find a song</small>
        </Link>
      </div>

      <section className="library-panel">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Your songs</span>
            <h2>Recent songs</h2>
          </div>
          <Link to="/songs">
            All songs <ChevronRight size={14} />
          </Link>
        </div>

        <div className="song-list">
          {recentSongs.slice(0, 4).map((song) => (
            <SongRow key={song.id} song={song} />
          ))}
        </div>
      </section>
    </div>
  )
}

function SongRow({ song }: { song: Song }) {
  return (
    <Link className="song-row" to={`/songs/${song.id}`}>
      <span className="song-art">{song.title.slice(0, 1)}</span>
      <span className="song-meta">
        <strong>{song.title}</strong>
      </span>
      <span className="key-pill">{song.currentKey}</span>
      <ChevronRight size={17} />
    </Link>
  )
}

export function SongLibrary({ songs, onCreate, onDuplicate, onDelete, isOwner }: { songs: Song[]; onCreate: () => void; onDuplicate: (song: Song) => void; onDelete: (song: Song) => void | Promise<void>; isOwner: boolean }) {
  const [query, setQuery] = useState('')
  const [startingChordFilter, setStartingChordFilter] = useState('All')
  const [songToDelete, setSongToDelete] = useState<Song | null>(null)
  const startingChords = Array.from(new Set(songs.map((song) => song.currentKey).filter(Boolean))).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))

  const filtered = sortSongsByTitle(songs.filter((song) => {
    const text = `${song.title} ${song.currentKey} ${song.sections.flatMap((section) => sectionChordLines(section)).join(' ')}`.toLowerCase()
    return text.includes(query.toLowerCase()) && (startingChordFilter === 'All' || song.currentKey === startingChordFilter)
  }))

  return (
    <div className="page">
      <header className="v5-page-header">
        <div>
          <div className="eyebrow">Your chord sheets</div>
          <h1>Songs</h1>
        </div>
        {isOwner && <button className="primary-button" onClick={onCreate}><Plus size={16} />Add song</button>}
      </header>

      <div className="v5-search-row">
        <div className="search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, starting chord, or chord" />
        </div>
        <label className="starting-chord-filter">
          <span>Starting chord</span>
          <select value={startingChordFilter} onChange={(event) => setStartingChordFilter(event.target.value)} aria-label="Filter by starting chord">
            <option value="All">All chords</option>
            {startingChords.map((chord) => <option key={chord} value={chord}>{chord}</option>)}
          </select>
        </label>
      </div>

      <div className="v5-song-grid">
        {filtered.map((song) => (
          <article className="v5-song-card" key={song.id}>
            <Link to={`/songs/${song.id}`}>
              <span className="song-art large-art">{song.title.slice(0, 1)}</span>
              <div>
                <h2>{song.title}</h2>
                <div className="song-facts">
                  Starting Chord <b>{song.currentKey}</b> · Capo <b>{song.capo}</b>
                </div>
              </div>
            </Link>

            {isOwner && <div className="v5-card-actions">
              <Link className="text-button" to={`/songs/${song.id}/edit`} state={{ returnTo: '/songs' }}>Edit</Link>
              <button aria-label="Duplicate song" className="icon-button subtle" onClick={() => void Promise.resolve(onDuplicate(song)).catch((error) => window.alert(error instanceof Error ? error.message : 'Unable to duplicate song.'))}><Copy size={15} /></button>
              <button aria-label="Delete song" className="icon-button subtle" onClick={() => setSongToDelete(song)}><Trash2 size={15} /></button>
            </div>}
          </article>
        ))}

        {!filtered.length && (
          <div className="empty">
            <h2>No songs found</h2>
            <p>Try a different search or add a new chord sheet.</p>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(songToDelete)}
        title="Delete song?"
        message={songToDelete ? `"${songToDelete.title}" will be permanently deleted from your song library.` : ''}
        confirmLabel="Delete song"
        onConfirm={() => songToDelete ? onDelete(songToDelete) : undefined}
        onCancel={() => setSongToDelete(null)}
      />
    </div>
  )
}

export function SongPage({ songs, setlists, privateSessions, settings, isOwner, onSetStartingChord, onSetCapo }: { songs: Song[]; setlists: Setlist[]; privateSessions: PrivateSession[]; settings: Settings; isOwner: boolean; onSetStartingChord: (context: 'sunday' | 'private-session', contextId: string, songId: string, startingChord: string | null) => Promise<void>; onSetCapo: (context: 'sunday' | 'private-session', contextId: string, songId: string, capo: number | null) => Promise<void> }) {
  const { songId } = useParams()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const song = songs.find((item) => item.id === songId)
  const requestedContext = searchParams.get('context')
  const context = requestedContext === 'sunday' ? 'sunday' : requestedContext === 'private-session' ? 'private-session' : 'songs'
  const sundayId = searchParams.get('sunday')
  const sunday = setlists.find((item) => item.id === sundayId)
  const sessionId = searchParams.get('session')
  const session = privateSessions.find((item) => item.id === sessionId)
  const savedStartingChord = context === 'sunday'
    ? sunday?.startingChordOverrides?.[songId ?? '']
    : context === 'private-session'
      ? session?.startingChordOverrides?.[songId ?? '']
      : undefined
  const savedCapo = context === 'sunday'
    ? sunday?.capoOverrides?.[songId ?? '']
    : context === 'private-session'
      ? session?.capoOverrides?.[songId ?? '']
      : undefined
  const effectiveGuitar1Capo = song ? savedCapo ?? song.capo : 0
  const contextSongIds = context === 'private-session' ? (session?.songIds ?? []) : context === 'sunday' ? (sunday?.songIds ?? []) : []
  const contextIndex = song ? contextSongIds.indexOf(song.id) : -1
  const [guitar, setGuitar] = useState<1 | 2>(1)
  const [guitar2Activated, setGuitar2Activated] = useState(false)
  const [viewKey1, setViewKey1] = useState(savedStartingChord ?? song?.key ?? 'C')
  const [selectedGuitar2Option, setSelectedGuitar2Option] = useState<SelectedGuitar2Option>(() => ({
    shapeKey: song ? capoShapeKey(song.key, song.capo, settings.notation) : 'C',
    capo: song?.capo ?? 0,
    concertKey: song?.key ?? 'C',
  }))
  const [chordScale, setChordScale] = useState(1)
  const [startingChordEditorOpen, setStartingChordEditorOpen] = useState(false)
  const [pendingStartingChord, setPendingStartingChord] = useState(savedStartingChord ?? song?.key ?? 'C')
  const [startingChordSaving, setStartingChordSaving] = useState(false)
  const [startingChordError, setStartingChordError] = useState('')
  const [capoEditorOpen, setCapoEditorOpen] = useState(false)
  const [pendingCapo, setPendingCapo] = useState<number | null>(savedCapo ?? null)
  const [capoSaving, setCapoSaving] = useState(false)
  const [capoError, setCapoError] = useState('')
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const guitar2SourceCapo = useRef(effectiveGuitar1Capo)
  const customGuitar2 = song ? hasCustomGuitar2(song) : false
  const guitar2SoundingKey = soundingKey(viewKey1, effectiveGuitar1Capo, settings.notation)
  const guitar2OptionKey = savedCapo !== undefined ? guitar2SoundingKey : viewKey1
  const compatibleGuitar2Options = useMemo(() => generateCompatibleGuitar2Options(guitar2OptionKey, settings.notation, song?.key), [guitar2OptionKey, settings.notation, song?.key])
  const guitar1Progression = song?.sections.map((section) => section.chordText).join('\n') ?? ''

  const selectGuitar2Option = (nextKey: string) => {
    const option = selectCompatibleGuitar2Option(viewKey1, compatibleGuitar2Options, nextKey, guitar1Progression, effectiveGuitar1Capo, settings.notation)
    if (option) {
      setSelectedGuitar2Option(option)
      setGuitar2Activated(true)
    }
  }

  useEffect(() => {
    if (!song?.key) return
    const currentKey = savedStartingChord ?? song.key
    setViewKey1(currentKey)
    setPendingStartingChord(currentKey)
  }, [song?.id, song?.key, savedStartingChord])

  useEffect(() => {
    setPendingCapo(savedCapo ?? null)
  }, [song?.id, savedCapo])

  useEffect(() => {
    if (!compatibleGuitar2Options.length) return
    const capoChanged = guitar2SourceCapo.current !== effectiveGuitar1Capo
    guitar2SourceCapo.current = effectiveGuitar1Capo
    const stillValid = selectedGuitar2Option.concertKey === viewKey1
      && compatibleGuitar2Options.some((option) => option.key === selectedGuitar2Option.shapeKey && option.capo === selectedGuitar2Option.capo)
    if (stillValid && !capoChanged) return
    const nextOption = selectCompatibleGuitar2Option(viewKey1, compatibleGuitar2Options, undefined, guitar1Progression, effectiveGuitar1Capo, settings.notation)
    if (!nextOption) return
    setSelectedGuitar2Option((current) => current.shapeKey === nextOption.shapeKey && current.capo === nextOption.capo && current.concertKey === nextOption.concertKey ? current : nextOption)
  }, [compatibleGuitar2Options, viewKey1, selectedGuitar2Option, guitar1Progression, effectiveGuitar1Capo, settings.notation])

  useScreenWakeLock(Boolean(song?.id && (context === 'sunday' || context === 'private-session')))

  if (!song) {
    return <Empty title="Song not found" />
  }

  const selectedCapo = guitar === 1 ? effectiveGuitar1Capo : selectedGuitar2Option.capo
  const displayedCapo = selectedCapo
  const viewKey = guitar === 1 ? viewKey1 : selectedGuitar2Option.concertKey
  const interval = (noteIndex(viewKey) - noteIndex(song.key) + 12) % 12
  const shapeKey = guitar === 1
    ? capoShapeKey(viewKey1, effectiveGuitar1Capo, settings.notation)
    : capoShapeKey(guitar2SoundingKey, selectedCapo, settings.notation)
  const capoAdjustedShapeLabel = guitar === 1
    ? soundingKey(viewKey1, effectiveGuitar1Capo, settings.notation)
    : guitar2SoundingKey
  const activeDisplayKey = guitar === 1 ? viewKey1 : shapeKey
  const guitar2SelectorKeys = [...new Set([shapeKey, ...compatibleGuitar2Options.map((option) => option.key)])]
  const handleKeySelect = (nextKey: string) => {
    if (guitar === 1) {
      setViewKey1(nextKey)
      return
    }
    selectGuitar2Option(nextKey)
  }
  const updateKey = (amount: number) => {
    if (guitar === 1) {
      setViewKey1((current) => shiftKey(current, amount, settings.notation))
      return
    }
    const nextKey = shiftKey(selectedGuitar2Option.shapeKey, amount, settings.notation)
    const option = selectCompatibleGuitar2Option(viewKey1, compatibleGuitar2Options, nextKey, guitar1Progression, effectiveGuitar1Capo, settings.notation)
    if (option) setSelectedGuitar2Option(option)
  }
  const assignmentId = context === 'sunday' ? sunday?.id : context === 'private-session' ? session?.id : undefined
  const canSetStartingChord = isOwner && Boolean(assignmentId && contextSongIds.includes(song.id))
  const saveStartingChord = async (startingChord: string | null) => {
    if (!assignmentId || (context !== 'sunday' && context !== 'private-session')) return
    setStartingChordSaving(true)
    setStartingChordError('')
    try {
      await onSetStartingChord(context, assignmentId, song.id, startingChord)
      const currentKey = startingChord ?? song.key
      setViewKey1(currentKey)
      setPendingStartingChord(currentKey)
      setStartingChordEditorOpen(false)
    } catch (saveError) {
      setStartingChordError(saveError instanceof Error ? saveError.message : 'Unable to save the starting chord.')
    } finally {
      setStartingChordSaving(false)
    }
  }
  const saveCapo = async (capo: number | null) => {
    if (!assignmentId || (context !== 'sunday' && context !== 'private-session')) return
    setCapoSaving(true)
    setCapoError('')
    try {
      await onSetCapo(context, assignmentId, song.id, capo)
      setPendingCapo(capo)
      setCapoEditorOpen(false)
    } catch (saveError) {
      setCapoError(saveError instanceof Error ? saveError.message : 'Unable to save the capo.')
    } finally {
      setCapoSaving(false)
    }
  }
  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const target = event.target
    if (context === 'songs' || contextIndex < 0 || event.touches.length !== 1
      || (target instanceof Element && target.closest('button, a, input, select, textarea, label, [role="button"], .starting-chord-editor'))) {
      touchStart.current = null
      return
    }
    const touch = event.touches[0]
    touchStart.current = { x: touch.clientX, y: touch.clientY }
  }
  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start || context === 'songs' || contextIndex < 0 || event.changedTouches.length !== 1) return
    const touch = event.changedTouches[0]
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (Math.abs(deltaX) < 64 || Math.abs(deltaX) <= Math.abs(deltaY)) return
    const targetIndex = contextIndex + (deltaX < 0 ? 1 : -1)
    const targetId = contextSongIds[targetIndex]
    if (!targetId || targetId === song?.id || !songs.some((item) => item.id === targetId)) return
    const contextQuery = context === 'private-session'
      ? `context=private-session&session=${encodeURIComponent(sessionId ?? '')}`
      : `context=sunday&sunday=${encodeURIComponent(sundayId ?? '')}`
    navigate(`/songs/${targetId}?${contextQuery}`, { replace: true, state: location.state })
  }

  const scheduledSongReturn = (location.state as { scheduledSongReturn?: boolean } | null)?.scheduledSongReturn === true
  const returnToSchedule = () => {
    if (scheduledSongReturn) {
      navigate(-1)
      return
    }
    navigate(context === 'private-session' && session ? `/private-session?session=${encodeURIComponent(session.id)}` : context === 'sunday' && sunday ? `/sunday?sunday=${encodeURIComponent(sunday.id)}` : '/songs')
  }

  return (
    <div className="page continuous-page" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      <button className="back-button" onClick={returnToSchedule}><ChevronLeft size={16} />{context === 'private-session' ? 'Events' : context === 'sunday' ? 'Sunday' : 'Songs'}</button>

      <header className="v5-song-header">
        <div>
          <div className="eyebrow">Chord sheet</div>
          <h1>{song.title}</h1>
          <div className="song-tags">
            <span>Starting Chord {viewKey1}</span>
            <span>{guitar === 2
              ? `Guitar 2: ${shapeKey} shapes${selectedCapo ? ` · sounds ${capoAdjustedShapeLabel}` : ''}`
              : `Guitar 1: ${capoAdjustedShapeLabel} shapes`}</span>
            <span>Capo {displayedCapo}</span>
            {guitar === 2 && <span>{customGuitar2 ? 'Custom Guitar 2' : 'Dynamic Guitar 2'}</span>}
          </div>
        </div>
        <div className="song-header-actions">
          {isOwner && <Link
            className="secondary-button"
            to={`/songs/${song.id}/edit${location.search}`}
            state={{ returnTo: context === 'songs' ? '/songs' : `${location.pathname}${location.search}` }}
          >Edit</Link>}
          {canSetStartingChord && <button className="secondary-button" onClick={() => { setPendingStartingChord(savedStartingChord ?? song.key); setStartingChordError(''); setStartingChordEditorOpen((open) => !open) }}>Set Starting Chord</button>}
          {canSetStartingChord && <button className="secondary-button" onClick={() => { setPendingCapo(savedCapo ?? null); setCapoError(''); setCapoEditorOpen((open) => !open) }}>Set Capo</button>}
        </div>
      </header>

      {canSetStartingChord && startingChordEditorOpen && (
        <section className="starting-chord-editor" aria-label="Set starting chord">
          <div>
            <strong>Current starting chord: {savedStartingChord ?? song.key}</strong>
            <label htmlFor="context-starting-chord">Choose a starting chord</label>
            <select id="context-starting-chord" value={pendingStartingChord} onChange={(event) => setPendingStartingChord(event.target.value)} disabled={startingChordSaving}>
              {startingChordOptions.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          </div>
          {startingChordError && <p className="starting-chord-error" role="alert">{startingChordError}</p>}
          <div className="starting-chord-actions">
            <button className="primary-button" type="button" disabled={startingChordSaving} onClick={() => void saveStartingChord(pendingStartingChord)}><Save size={15} />Save</button>
            <button className="secondary-button" type="button" disabled={startingChordSaving} onClick={() => { setStartingChordEditorOpen(false); setStartingChordError('') }}>Cancel</button>
            {savedStartingChord && <button className="secondary-button" type="button" disabled={startingChordSaving} onClick={() => void saveStartingChord(null)}>Reset to original</button>}
          </div>
        </section>
      )}

      {canSetStartingChord && capoEditorOpen && (
        <section className="starting-chord-editor" aria-label="Set capo">
          <div>
            <strong>Current capo: {savedCapo !== undefined ? `Fret ${savedCapo}` : `Original song setting${song.capo ? ` (Fret ${song.capo})` : ''}`}</strong>
            <label htmlFor="context-capo">Choose a capo fret</label>
            <select id="context-capo" value={pendingCapo ?? ''} onChange={(event) => setPendingCapo(event.target.value ? Number(event.target.value) : null)} disabled={capoSaving}>
              <option value="">Original song setting</option>
              {Array.from({ length: 12 }, (_, index) => index + 1).map((fret) => <option key={fret} value={fret}>Fret {fret}</option>)}
            </select>
          </div>
          {capoError && <p className="starting-chord-error" role="alert">{capoError}</p>}
          <div className="starting-chord-actions">
            <button className="primary-button" type="button" disabled={capoSaving} onClick={() => void saveCapo(pendingCapo)}><Save size={15} />Save</button>
            <button className="secondary-button" type="button" disabled={capoSaving} onClick={() => { setCapoEditorOpen(false); setCapoError('') }}>Cancel</button>
            {savedCapo !== undefined && <button className="secondary-button" type="button" disabled={capoSaving} onClick={() => void saveCapo(null)}>Clear capo</button>}
          </div>
        </section>
      )}

      <div className="song-key-bar">
        <strong>{guitar === 1 ? viewKey1 : shapeKey}</strong>
        <small>{guitar === 1
          ? `Starting chord ${viewKey1} · Guitar 1`
          : `Guitar 2 shape ${shapeKey} · sounds ${capoAdjustedShapeLabel}`}</small>
        <button onClick={() => updateKey(-1)}>−1</button>
        <button onClick={() => {
          if (guitar === 1) setViewKey1(song.key)
          else {
            const option = selectCompatibleGuitar2Option(viewKey1, compatibleGuitar2Options, undefined, guitar1Progression, effectiveGuitar1Capo, settings.notation)
            if (option) setSelectedGuitar2Option(option)
          }
        }}>Original</button>
        <button onClick={() => updateKey(1)}>＋1</button>
        <select value={activeDisplayKey} onChange={(event) => handleKeySelect(event.target.value)} aria-label="Select starting chord">
          {(guitar === 1 ? keyOptions : guitar2SelectorKeys).map((key) => <option key={key} value={key}>{key}</option>)}
        </select>
        <div className="guitar-switch">
          <button className={guitar === 1 ? 'active' : ''} onClick={() => setGuitar(1)}>Guitar 1</button>
          <button className={guitar === 2 ? 'active' : ''} onClick={() => {
            const stillValid = selectedGuitar2Option.concertKey === viewKey1
              && compatibleGuitar2Options.some((option) => option.key === selectedGuitar2Option.shapeKey && option.capo === selectedGuitar2Option.capo)
            if (!guitar2Activated || !stillValid) {
              const option = selectCompatibleGuitar2Option(viewKey1, compatibleGuitar2Options, undefined, guitar1Progression, effectiveGuitar1Capo, settings.notation)
              if (option) setSelectedGuitar2Option(option)
            }
            setGuitar2Activated(true)
            setGuitar(2)
          }}>Guitar 2</button>
        </div>
        <div className="chord-size-controls" aria-label="Chord font size">
          <span>Chord size</span>
          <button onClick={() => setChordScale((current) => Math.max(0.7, Number((current - 0.1).toFixed(2))))} disabled={chordScale <= 0.7}>A−</button>
          <button onClick={() => setChordScale((current) => Math.min(1.35, Number((current + 0.1).toFixed(2))))} disabled={chordScale >= 1.35}>A+</button>
        </div>
      </div>

      <div className="continuous-sheet" style={{ '--chord-font-size': `clamp(${23 * chordScale}px, ${2.5 * chordScale}vw, ${36 * chordScale}px)` } as CSSProperties}>
        {song.sections.map((section, sectionIndex) => {
          const lines = guitar === 2
            ? sectionChordLines({ ...section, chordText: guitar2TextForSection(section, settings.notation, effectiveGuitar1Capo, selectedCapo, interval) })
            : sectionChordLines(section)
          const sectionCapo = guitar === 1 ? effectiveGuitar1Capo : selectedCapo
          return (
            <section className="continuous-section" key={section.id || section.name}>
              <div className="continuous-section-header">
                <div className="continuous-label">{section.name.toUpperCase()}{sectionCapo > 0 ? ` · CAPO ${sectionCapo}` : ''}</div>
                {sectionIndex === 0 && <div className="continuous-title normal-section-title">{song.title}</div>}
              </div>
              {lines.map((line, lineIndex) => (
                <div className="continuous-line" key={`${section.id}-${lineIndex}`}>
                  <span className="chord-text">{formatTransposedChordLine(line, guitar === 2 ? 0 : interval, settings.notation, settings.simplify)}</span>
                </div>
              ))}
            </section>
          )
        })}
        {song.chordImage?.dataUrl && (
          <div className="image-preview song-image">
            <img src={song.chordImage.dataUrl} alt={`${song.title} chord sheet`} />
          </div>
        )}
      </div>

      {song.notes.trim() && (
        <section className="song-notes">
          <div className="eyebrow">Notes</div>
          <p>{renderNoteText(song.notes)}</p>
        </section>
      )}
      {song.youtubeUrl && (
        <section className="song-reference">
          <div className="eyebrow">Reference</div>
          <a className="secondary-button" href={song.youtubeUrl} target="_blank" rel="noreferrer">Watch on YouTube <ChevronRight size={15} /></a>
        </section>
      )}
    </div>
  )
}

function Empty({ title }: { title: string }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <Link className="secondary-button" to="/songs">Back to songs</Link>
    </div>
  )
}

export function SongEditor({ songs, onSave, onDelete }: { songs: Song[]; onSave: (song: Song) => Promise<Song>; onDelete: (song: Song) => void | Promise<void> }) {
  const { songId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const existing = songs.find((song) => song.id === songId)
  const blankSection = (): Section => ({ id: editorKey(), name: '', chordText: '', guitar2ChordText: '' })

  const [title, setTitle] = useState(existing?.title || '')
  const [youtubeUrl, setYoutubeUrl] = useState(existing?.youtubeUrl || '')
  const [key, setKey] = useState(existing?.key || '')
  const [capo, setCapo] = useState(existing?.capo || 0)
  const [guitar2Capo, setGuitar2Capo] = useState(existing?.guitar2Capo || 0)
  const [guitar2Customized, setGuitar2Customized] = useState(existing?.guitar2Customized || false)
  const [notes, setNotes] = useState(existing?.notes || '')
  const [image, setImage] = useState(existing?.chordImage)
  const [imageImport, setImageImport] = useState<{ file: File; dataUrl: string } | null>(null)
  const [importDraft, setImportDraft] = useState('')
  const [isReadingImage, setIsReadingImage] = useState(false)
  const [imageImportError, setImageImportError] = useState('')
  const [imageImportWarnings, setImageImportWarnings] = useState<string[]>([])
  const [imageImportProgress, setImageImportProgress] = useState('Ready to read')
  const [guitar, setGuitar] = useState<1 | 2>(1)
  const [sections, setSections] = useState<Section[]>(existing?.sections?.length ? existing.sections : [blankSection()])
  const [customSectionIds, setCustomSectionIds] = useState<Set<string>>(() => new Set(
    (existing?.sections ?? []).filter((section) => section.name.trim() && !isSectionType(section.name)).map((section) => section.id),
  ))
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const titleFieldRef = useRef<HTMLDivElement | null>(null)
  const matchingSong = !existing && normalizeSongTitle(title)
    ? songs.find((song) => normalizeSongTitle(song.title) === normalizeSongTitle(title))
    : undefined
  const suggestions = !existing && suggestionsOpen ? findSongTitleMatches(songs, title) : []

  useEffect(() => {
    if (!suggestionsOpen) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!titleFieldRef.current?.contains(event.target as Node)) setSuggestionsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [suggestionsOpen])

  useEffect(() => {
    if (!existing) return
    setTitle(existing.title)
    setYoutubeUrl(existing.youtubeUrl)
    setKey(existing.key)
    setCapo(existing.capo)
    setGuitar2Capo(existing.guitar2Capo)
    setGuitar2Customized(existing.guitar2Customized)
    setNotes(existing.notes)
    setImage(existing.chordImage)
    setSections(existing.sections.length ? existing.sections : [blankSection()])
    setCustomSectionIds(new Set(existing.sections.filter((section) => section.name.trim() && !isSectionType(section.name)).map((section) => section.id)))
  }, [existing?.id])

  const addSection = () => {
    setSections((current) => [...current, blankSection()])
  }

  const removeSection = (sectionId: string) => {
    setSections((current) => current.filter((section) => section.id !== sectionId))
    setCustomSectionIds((current) => {
      const next = new Set(current)
      next.delete(sectionId)
      return next
    })
  }

  const duplicateSection = (sectionId: string) => {
    const source = sections.find((section) => section.id === sectionId)
    if (!source) return
    const duplicate = { ...source, id: editorKey() }
    setSections((current) => {
      const index = current.findIndex((section) => section.id === sectionId)
      return index < 0 ? current : [...current.slice(0, index + 1), duplicate, ...current.slice(index + 1)]
    })
    if (customSectionIds.has(sectionId)) {
      setCustomSectionIds((current) => new Set([...current, duplicate.id]))
    }
  }

  const sectionReordering = useSongReordering(sections.map((section) => section.id), true, (sectionIds) => {
    setSections((current) => {
      const sectionById = new Map(current.map((section) => [section.id, section]))
      return sectionIds.flatMap((id) => {
        const section = sectionById.get(id)
        return section ? [section] : []
      })
    })
  })

  const save = async () => {
    if (isSaving) return
    if (matchingSong) return
    if (!title.trim()) {
      window.alert('Song title is required.')
      return
    }
    if (!key) {
      window.alert('Select a starting chord.')
      return
    }
    if (sections.some((section) => (section.chordText.trim() || section.guitar2ChordText?.trim()) && !section.name.trim())) {
      window.alert('Choose a section label or enter a custom title for each section with chords.')
      return
    }
    const normalizedYoutubeUrl = normalizeYouTubeUrl(youtubeUrl)
    if (normalizedYoutubeUrl === null) {
      window.alert('Enter a valid YouTube URL.')
      return
    }

    const normalizedSections = sections.map((section) => {
      const guitar1 = section.chordText.trim()
      const entered = (section.guitar2ChordText ?? '').trim()
      return {
        ...section,
        name: section.name.trim(),
        chordText: guitar1,
        guitar2ChordText: guitar2Customized ? entered : '',
      }
    })

    const song: Song = {
      id: existing?.id || '',
      title: title.trim(),
      key,
      currentKey: key,
      capo,
      guitar2Capo: guitar2Customized ? guitar2Capo : suggestGuitar2Arrangement(sections.map((section) => section.chordText).join('\n'), capo, 'auto').capo,
      guitar2Customized,
      bpm: existing?.bpm || 72,
      favorite: existing?.favorite || false,
      tags: existing?.tags || [],
      notes,
      youtubeUrl: normalizedYoutubeUrl,
      sections: normalizedSections,
      chordImage: image,
      lastPlayed: existing?.lastPlayed,
    }

    setIsSaving(true)
    try {
      const saved = await onSave(song)
      if (!saved?.id) {
        throw new Error('Song save did not return a database id.')
      }
      const navigationState = location.state as { returnTo?: unknown } | null
      const returnTo = typeof navigationState?.returnTo === 'string'
        ? navigationState.returnTo
        : `/songs/${saved.id}${location.search}`
      navigate(returnTo)
    } catch (error) {
      console.error('Song save failed', error)
      window.alert(error instanceof Error ? error.message : 'Unable to save song. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  const updateSection = (sectionId: string, field: 'name' | 'chordText' | 'guitar2ChordText', value: string) => {
    setSections((current) => current.map((section) => (section.id === sectionId ? { ...section, [field]: value } : section)))
  }

  const saveImage = async (file: File) => {
    if (!file.type.match(/^image\/(png|jpeg|webp)$/)) {
      setImageImportError('Please choose a PNG, JPG, or WEBP image.')
      return
    }

    const reader = new FileReader()
    reader.onload = async () => {
      const dataUrl = String(reader.result)
      setImage({ name: file.name, dataUrl })
      setImageImport({ file, dataUrl })
      setImportDraft('')
      setImageImportError('')
      setImageImportWarnings([])
      setImageImportProgress('Reading chords…')
      setIsReadingImage(true)
      try {
        const preview = await readChordSheetImage(file, (status, progress) => {
          setImageImportProgress(status || 'Reading chords…')
          if (progress > 0 && progress < 1) {
            setImageImportProgress(`${status || 'Reading chords…'} ${Math.round(progress * 100)}%`)
          }
        })
        setImportDraft(preview.text)
        setImageImportWarnings(preview.warnings)
      } catch (error) {
        console.error('Chord image read failed', error)
        setImageImportError(error instanceof Error ? error.message : "Couldn't read chords from this image.")
        setImportDraft('')
      } finally {
        setIsReadingImage(false)
      }
    }
    reader.readAsDataURL(file)
  }

  const importDetectedSections = () => {
    const parsed = parseImportedChordText(importDraft)
    if (!parsed.length) {
      setImageImportError("Couldn't find any chords in this image.")
      return
    }

    const nextSections = parsed.map((section, index) => ({
      id: editorKey(),
      name: section.name || `Section ${index + 1}`,
      chordText: section.chordText.trim(),
      guitar2ChordText: '',
    }))

    setSections(nextSections)
    setCustomSectionIds(new Set(nextSections.filter((section) => section.name.trim() && !isSectionType(section.name)).map((section) => section.id)))
    setImageImport(null)
    setImportDraft('')
    setImageImportError('')
    setImageImportWarnings([])
    setImageImportProgress('Ready to read')
  }

  const removeSong = async () => {
    if (!existing || isDeleting) return
    setIsDeleting(true)
    try {
      await onDelete(existing)
      navigate('/songs')
    } catch (error) {
      console.error('Song delete failed', error)
      throw error
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="page editor-page">
      <button className="back-button" onClick={() => navigate('/songs')}><ChevronLeft size={16} />Songs</button>

      <header className="v5-page-header">
        <div>
          <div className="eyebrow">Song editor</div>
          <h1>{existing ? 'Edit song' : 'Add song'}</h1>
        </div>
        <button className="primary-button" onClick={() => void save()} disabled={isSaving || Boolean(matchingSong)}><Save size={16} />{isSaving ? 'Saving...' : 'Save song'}</button>
      </header>

      <div className="editor-form">
        <div className="form-row">
          <div className="song-title-field">
            <label htmlFor="song-title">Song title</label>
            <div className="song-title-control" ref={titleFieldRef}>
              <input
                id="song-title"
                value={title}
                onFocus={() => setSuggestionsOpen(Boolean(title.trim()))}
                onChange={(event) => {
                  setTitle(event.target.value)
                  setSuggestionsOpen(Boolean(event.target.value.trim()))
                }}
                placeholder="Amazing Grace"
                autoComplete="off"
                aria-autocomplete="list"
                aria-expanded={suggestions.length > 0}
                aria-controls="song-title-suggestions"
                aria-invalid={Boolean(matchingSong)}
              />
              {suggestions.length > 0 && (
                <div className="song-title-suggestions" id="song-title-suggestions" role="listbox" aria-label="Existing songs">
                  {suggestions.map((song) => (
                    <button
                      key={song.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={() => {
                        setTitle(song.title)
                        setSuggestionsOpen(false)
                      }}
                    >
                      {song.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {matchingSong && (
              <div className="song-title-existing" role="status">
                This song already exists. <Link to={`/songs/${matchingSong.id}`}>Open song</Link>
              </div>
            )}
          </div>
          <label>
            YouTube reference
            <input type="url" value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} placeholder="https://youtu.be/..." />
          </label>
        </div>

        <div className="form-row">
          <label>
            Starting Chord
            <select value={key} onChange={(event) => setKey(event.target.value)}>
            <option value="">Select a starting chord</option>
              {startingChordOptions.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            {guitar === 1 ? 'Guitar 1 capo' : 'Guitar 2 capo'}
            <select value={guitar === 1 ? capo : guitar2Capo} onChange={(event) => {
              if (guitar === 1) setCapo(Number(event.target.value))
              else {
                setGuitar2Capo(Number(event.target.value))
                setGuitar2Customized(true)
              }
            }}>
              {Array.from({ length: 13 }, (_, value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </div>

        {existing && <div className="guitar-switch editor-guitar-switch">
          <button type="button" className={guitar === 1 ? 'active' : ''} onClick={() => setGuitar(1)}>Guitar 1</button>
          <button type="button" className={guitar === 2 ? 'active' : ''} onClick={() => setGuitar(2)}>Guitar 2</button>
        </div>}

        <label>
          Notes
          <textarea className="textarea-editor" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Performance notes, transitions, or reminders." />
        </label>

        <div className="editor-sections" onClickCapture={sectionReordering.onClickCapture}>
          {sections.map((section, index) => (
            <div className={`section-card ${sectionReordering.getItemClassName(index)}`} data-reorder-song-index={index} key={section.id}>
              <div className="section-card-header">
                <div className="section-title-control">
                  <select
                    value={customSectionIds.has(section.id) ? 'Custom Title' : isSectionType(section.name) ? section.name : ''}
                    onChange={(event) => {
                      const sectionType = event.target.value
                      if (sectionType === 'Custom Title') {
                        if (!customSectionIds.has(section.id)) updateSection(section.id, 'name', '')
                        setCustomSectionIds((current) => new Set([...current, section.id]))
                      } else {
                        updateSection(section.id, 'name', sectionType)
                        setCustomSectionIds((current) => {
                          const next = new Set(current)
                          next.delete(section.id)
                          return next
                        })
                      }
                    }}
                    aria-label={`Section label ${index + 1}`}
                  >
                    <option value="">Select section</option>
                    {sectionTypes.map((sectionType) => <option key={sectionType} value={sectionType}>{sectionType}</option>)}
                    <option value="Custom Title">Custom Title</option>
                  </select>
                  {customSectionIds.has(section.id) && <input
                    value={section.name}
                    onChange={(event) => updateSection(section.id, 'name', event.target.value)}
                    placeholder="Custom title"
                    aria-label={`Custom title for section ${index + 1}`}
                  />}
                </div>
                <div className="section-reorder-controls">
                  <button className="icon-button song-reorder-handle" type="button" {...sectionReordering.getHandleProps(index, section.id, section.name || `section ${index + 1}`)}><GripVertical size={17} /></button>
                  <button className="icon-button" type="button" title="Duplicate section" aria-label={`Duplicate section ${index + 1}`} onClick={() => duplicateSection(section.id)}><Copy size={15} /></button>
                </div>
                {sections.length > 1 && (
                  <button className="icon-button" aria-label="Remove section" onClick={() => removeSection(section.id)}><Trash2 size={15} /></button>
                )}
              </div>

              <textarea
                className="textarea-editor chord-textarea"
                value={guitar === 1 ? section.chordText : guitar2TextForSection(section, 'auto', capo, guitar2Customized ? guitar2Capo : suggestGuitar2Arrangement(sections.map((item) => item.chordText).join('\n'), capo, 'auto').capo)}
                onChange={(event) => {
                  if (guitar === 2) setGuitar2Customized(true)
                  updateSection(section.id, guitar === 1 ? 'chordText' : 'guitar2ChordText', event.target.value)
                }}
                placeholder={guitar === 1 ? 'Enter chords' : suggestGuitar2Progression(section.chordText || '')}
              />
              <small>Section {index + 1} · {guitar === 1 ? 'Guitar 1 chords' : (guitar2Customized ? 'Guitar 2 chords (custom)' : 'Guitar 2 suggested')}</small>
            </div>
          ))}
        </div>

        <div className="editor-actions">
          <button className="secondary-button" onClick={addSection}><Plus size={16} />Add section</button>
          <label className="upload-button">
            <Upload size={16} />
            {image ? 'Replace chord image' : 'Upload chord image'}
            <input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) {
                event.target.value = ''
                void saveImage(file)
              }
            }} />
          </label>
          {image && (
            <button className="danger-button" onClick={() => {
              setImage(undefined)
              setImageImport(null)
              setImportDraft('')
              setImageImportError('')
              setImageImportWarnings([])
              setImageImportProgress('Ready to read')
            }}><Trash2 size={15} />Delete image</button>
          )}
          {existing && (
            <button className="danger-button" disabled={isDeleting} onClick={() => setDeleteDialogOpen(true)}><Trash2 size={15} />Delete song</button>
          )}
        </div>

        {image && (
          <div className="image-preview">
            <img src={image.dataUrl} alt="Song chord sheet" />
          </div>
        )}
        {existing && <ConfirmDialog
          open={deleteDialogOpen}
          title="Delete song?"
          message={`"${existing.title}" will be permanently deleted from your song library.`}
          confirmLabel="Delete song"
          onConfirm={removeSong}
          onCancel={() => setDeleteDialogOpen(false)}
        />}
        {imageImport && (
          <div className="image-import-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setImageImport(null); setImportDraft(''); setImageImportError(''); setImageImportWarnings([]); } }}>
            <div className="image-import-dialog" role="dialog" aria-modal="true" aria-labelledby="image-import-title">
              <div className="image-import-header">
                <div>
                  <div className="eyebrow">Chord import</div>
                  <h2 id="image-import-title">Detected chords</h2>
                </div>
                <button type="button" className="icon-button" aria-label="Close chord import" onClick={() => {
                  setImageImport(null)
                  setImportDraft('')
                  setImageImportError('')
                  setImageImportWarnings([])
                }}><X size={15} /></button>
              </div>

              <div className="image-import-body">
                <div className="image-import-preview-box">
                  <img src={imageImport.dataUrl} alt="Imported chord sheet preview" />
                </div>

                {isReadingImage && (
                  <div className="image-import-status" role="status">
                    <span className="loading-spinner" aria-hidden="true" />
                    <span>{imageImportProgress}</span>
                  </div>
                )}

                {imageImportError && <div className="image-import-error" role="alert">{imageImportError}</div>}

                {imageImportWarnings.length > 0 && imageImportWarnings.map((warning) => (
                  <div key={warning} className="image-import-warning">{warning}</div>
                ))}

                {importDraft && (
                  <label className="image-import-editor">
                    <span>Review and edit</span>
                    <textarea value={importDraft} onChange={(event) => setImportDraft(event.target.value)} className="textarea-editor" />
                  </label>
                )}
              </div>

              <div className="image-import-actions">
                <button type="button" className="secondary-button" onClick={() => {
                  setImageImport(null)
                  setImportDraft('')
                  setImageImportError('')
                  setImageImportWarnings([])
                }}>Cancel</button>
                <button type="button" className="primary-button" disabled={isReadingImage || !importDraft.trim()} onClick={() => importDetectedSections()}>Import chords</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function GuitarChordDiagram({ chord }: { chord: ChordDefinition }) {
  const fretCount = 5
  const markers = chord.strings.map((position, index) => ({
    position,
    indicator: stringIndicator(position),
    finger: chord.fingers[index],
    label: guitarStringNames[index],
    row: fretboardRow(position, chord.baseFret, fretCount),
  }))
  const barreMarks = barreSegments(chord.strings, chord.fingers, chord.baseFret, chord.barre)

  return (
    <div className="diagram" aria-label={`${chord.name} guitar chord diagram, low E to high E`}>
      <div className="diagram-row diagram-header">
        {markers.map((marker, index) => <span key={marker.label} title={marker.label}>{guitarStringNumbers[index]}</span>)}
      </div>
      <div className="diagram-position">{chord.baseFret > 1 ? `${chord.baseFret}fr` : '1fr'}</div>
      <div className="diagram-markers" aria-hidden="true">
        {markers.map((marker, index) => {
          const className = marker.indicator.state === 'muted' ? 'muted' : marker.indicator.state === 'open' ? 'open' : ''
          return <span key={marker.label} className={`diagram-mark ${className}`} style={{ gridColumn: index + 1 }}>{marker.indicator.label}</span>
        })}
      </div>
      <div className="diagram-board" style={{ '--diagram-frets': fretCount } as CSSProperties}>
        {markers.map((marker, index) => <span key={`string-${marker.label}`} className="diagram-string" style={{ left: `${((index + 0.5) / markers.length) * 100}%` }} aria-hidden="true" />)}
        {Array.from({ length: fretCount }, (_, index) => <span key={`fret-${index}`} className="diagram-fret" style={{ gridRow: index + 1 }} />)}
        {markers.map((marker, index) => marker.row !== null
          ? <span key={marker.label} className="diagram-mark fretted" style={{ gridColumn: index + 1, gridRow: marker.row }}><small>{marker.finger}</small></span>
          : null)}
        {barreMarks.map((barre) => (
          <span key={`${barre.row}-${barre.firstColumn}`} className="diagram-barre" style={{ gridColumn: `${barre.firstColumn} / ${barre.lastColumn}`, gridRow: barre.row }} />
        ))}
      </div>
    </div>
  )
}

function ChordDetail({ chord, onClose, centered = false }: { chord: ChordDefinition; onClose: () => void; centered?: boolean }) {
  return (
    <section className={`chord-detail${centered ? ' event-flow-chord-detail' : ''}`} role="dialog" aria-modal="true" aria-label={`${chord.name} detail`}>
      <button type="button" className="close-button" onClick={onClose} aria-label="Close chord details"><X size={18} /></button>
      <div className="eyebrow">Chord detail</div>
      <h2>{chord.name}</h2>
      <GuitarChordDiagram chord={chord} />
      <div className="detail-meta">
        <p><strong>Notes:</strong> {chord.notes.join(' ')}</p>
        <p><strong>Fingering:</strong> {chord.strings.map((value) => (value === -1 ? 'X' : value === 0 ? 'O' : String(value))).join(' ')}</p>
        <p><strong>Difficulty:</strong> {chord.difficulty}</p>
      </div>
    </section>
  )
}

export function SettingsPageV5({ settings, onSettings }: { settings: Settings; onSettings: (settings: Settings) => void }) {
  return (
    <div className="page">
      <header className="v5-page-header">
        <div>
          <div className="eyebrow">Personal preferences</div>
          <h1>Settings</h1>
        </div>
      </header>

      <div className="settings-list v5-settings">
        <div className="setting">
          <div>
            <h3>Theme</h3>
            <p>Choose the color theme for the app.</p>
          </div>
          <div className="segmented">
            <button className={settings.theme === 'light' ? 'selected' : ''} onClick={() => onSettings({ ...settings, theme: 'light' })}><Sun size={15} />Light</button>
            <button className={settings.theme === 'dark' ? 'selected' : ''} onClick={() => onSettings({ ...settings, theme: 'dark' })}><Moon size={15} />Dark</button>
          </div>
        </div>
        <div className="setting">
          <div>
            <h3>About the app</h3>
            <p>Learn about Worship Guitar and how to use its features.</p>
          </div>
          <Link className="about-setting-link" to="/about"><Info size={16} aria-hidden="true" />About the app<ChevronRight size={16} aria-hidden="true" /></Link>
        </div>
      </div>
    </div>
  )
}

export function AboutPage() {
  return (
    <div className="page about-page">
      <header className="v5-page-header">
        <div>
          <div className="eyebrow">Worship Guitar</div>
          <h1>About the app</h1>
        </div>
        <Link className="secondary-button about-back-link" to="/settings"><ChevronLeft size={16} aria-hidden="true" />Back to Settings</Link>
      </header>

      <p className="about-intro">Worship Guitar is a chord-sheet library and planning tool for worship services, rehearsals, and other events. It brings songs, Sunday schedules, Events, and separate performance orders together in one responsive app. This guide describes what each area does, which changes are saved, and how shared access works.</p>

      <div className="about-sections">
        <section className="about-section">
          <h2>Getting around</h2>
          <ul>
            <li><strong>Home:</strong> See the current Sunday schedule, jump to Sunday planning, add a song if you are the owner, and open recently added songs.</li>
            <li><strong>Songs:</strong> Search the library and open a song's chord sheet. The owner can create, edit, duplicate, or delete songs.</li>
            <li><strong>Sunday:</strong> View a dated Sunday service, its song list, and its separate Worship Flow.</li>
            <li><strong>Events:</strong> View events that are public or, when signed in as the owner, all events. An event has its own song list and Event Flow.</li>
            <li><strong>Settings:</strong> Choose the app theme or open this guide. Performance display-size controls are located on the relevant song or Flow screen.</li>
          </ul>
        </section>

        <section className="about-section">
          <h2>Building the song library</h2>
          <p>Each song stores a title, original starting chord, capo settings, chord sections, optional performance notes, an optional YouTube reference, and an optional chord-chart image. The editor lets the owner add, label, duplicate, remove, and reorder sections; chord text is entered in each section. Guitar 2 chord text can be left to the app's suggested arrangement or customized in the editor.</p>
          <p>To bring in a printed chart, upload a PNG, JPG, or WEBP image. The app attempts English text recognition, identifies likely section headings and chord lines, and presents the detected text for review and editing before import. Recognition can misread chord names or timing marks, so check the preview before importing. The image can also be kept as part of the song and displayed on its chord sheet.</p>
          <p>Saving a song writes the edited song information; merely changing the displayed key while reading a song does not rewrite its saved chord text. The YouTube reference opens separately from the app.</p>
        </section>

        <section className="about-section">
          <h2>Reading and adjusting a chord sheet</h2>
          <ul>
            <li><strong>Continuous chord view:</strong> Sections and chord lines are shown in one scrollable sheet. Chords are the focus; lyrics are not displayed.</li>
            <li><strong>Transpose:</strong> Use the key selector or −1 / +1 to change the displayed key by semitone. Original returns to the song's original key for the current view.</li>
            <li><strong>Guitar 1 and Guitar 2:</strong> Switch between the song's chord shapes and a compatible Guitar 2 arrangement. Guitar 2 options account for the selected key and capo; owner-edited custom Guitar 2 chords are used when present.</li>
            <li><strong>Chord size:</strong> Use A− and A+ on the song sheet to adjust its chord text for that view. This control is separate from the Flow size controls.</li>
            <li><strong>Context-specific settings:</strong> When a song is opened from a Sunday or Event, the owner can set a starting chord or capo for that assignment. These settings apply to that schedule or event, not to the song everywhere. Resetting or clearing the override returns to the song's original setting.</li>
            <li><strong>Moving through a set:</strong> When opened from a Sunday or Event, use the back control to return to that schedule; on supported touch devices, horizontal swipes can move between its assigned songs.</li>
          </ul>
          <p>Key and capo choices on an assignment are saved separately from the song's master chord sheet. This allows one song to use different starting chords or capos in different services.</p>
        </section>

        <section className="about-section">
          <h2>Sunday schedules and Events</h2>
          <p>A Sunday schedule is the service's assigned song list. The owner can select a Sunday date, add songs from the library, remove songs, and reorder the list. A new Sunday can be created, and an existing schedule can be duplicated to start another one. The Sunday Flow is managed separately, so its performance order does not change the service's assigned-song list.</p>
          <p>Events are for dated plans other than Sunday services. The owner can create an event, change its name or date, add or remove songs, and reorder them. The event selector initially chooses the nearest upcoming date; if all events are in the past, it chooses the most recent past event. The current choice is retained while moving around the app, and song links return to the event they came from.</p>
          <p>The owner can enable public viewing for an Event. Public visitors can see only Events marked public; the owner can see and manage all Events. Event visibility does not grant visitors permission to edit its content.</p>
        </section>

        <section className="about-section">
          <h2>Worship Flow and Event Flow</h2>
          <p>A Flow is a performance order, separate from the Sunday or Event's assigned-song list. It can include selected assigned songs, in an order chosen for performing. The owner opens <strong>Manage flow</strong> to include or remove songs, move songs up or down, and add another copy of a song. Flow list changes save automatically. Editing a Flow does not reorder the underlying Sunday or Event schedule.</p>
          <p>Each occurrence in a Flow can have its own starting chord. The original control restores the song's original chord for that copy; setting one copy does not change another copy. The Event Flow also lets users open available chord diagrams to see fingering, notes, and difficulty.</p>
          <p>Use A− and A+ in a Flow to resize its chord text. Worship Flow and Event Flow keep separate size preferences in this browser. Flow screens are designed for performance use and request a screen wake lock when the browser/device supports it; the operating system may still turn the screen off.</p>
        </section>

        <section className="about-section">
          <h2>Settings and display preferences</h2>
          <ul>
            <li><strong>Theme:</strong> Select Light or Dark on the Settings screen. The choice is saved in this browser and applied to the app's appearance.</li>
            <li><strong>Song-sheet chord size:</strong> A− and A+ change the current song-sheet display size. This is a viewing control, not a change to the saved song.</li>
            <li><strong>Flow chord size:</strong> A− and A+ change the performance text size. Worship Flow and Event Flow store their sizes separately in this browser.</li>
          </ul>
          <p>The Settings screen currently provides the theme selector and the About link. Key transposition, Guitar 1/Guitar 2 selection, and assignment starting-chord or capo controls are on the chord-sheet screen. Flow size controls are on each Flow screen; those controls do not change the saved song chords.</p>
        </section>

        <section className="about-section">
          <h2>Accounts, shared data, and synchronization</h2>
          <p>In a configured shared installation, songs, schedules, Events, Flow orders, and assignment overrides are stored in Supabase. The owner signs in with the owner account to get management controls. Visitors can read content allowed by the database policies, while database permissions—not just hidden buttons in the interface—enforce who may create, change, or delete shared content.</p>
          <p>The app loads a shared snapshot and listens for supported Supabase Realtime database changes. When updates arrive, shared data is refreshed so connected users can see changes without manually reloading. Song editor changes are saved with <strong>Save song</strong>; schedule and event edits are submitted through their controls; Flow list changes save automatically. Theme and Flow text-size preferences are browser-local rather than shared settings.</p>
          <p>Without Supabase configuration, the app uses demo/local browser data for interface development. That mode has no real shared account system, database-enforced owner authorization, or cross-device synchronization and should not be treated as a secure multi-user installation.</p>
        </section>

        <section className="about-section">
          <h2>Connectivity and unsaved work</h2>
          <p>The installable app caches a small app shell, not the shared song database. Opening cached app files may work without a connection, but loading or synchronizing shared Supabase content requires network access. Realtime reconnects can refresh shared data after a connection returns.</p>
          <p>Song editor fields are not saved until the owner selects <strong>Save song</strong>. Leaving the editor or the browser discarding the page before saving can lose that draft. While the page remains open, temporarily switching to another app should preserve the current screen and in-progress form; it does not turn an unsaved draft into a permanent backup.</p>
        </section>
      </div>
    </div>
  )
}

function nextAvailableSessionDate(sessions: { date: string }[], from = new Date()) {
  const takenDates = new Set(sessions.map((item) => item.date))
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  while (takenDates.has(toIsoDate(date))) date.setDate(date.getDate() + 1)
  return toIsoDate(date)
}

export function PrivateSessionPage({ songs, sessions, isOwner, uniqueEventDates, selectedEventId, onSelectedEventIdChange, onCreate, onUpdate, onDelete }: { songs: Song[]; sessions: PrivateSession[]; isOwner: boolean; uniqueEventDates: boolean; selectedEventId: string; onSelectedEventIdChange: (eventId: string) => void; onCreate: (session: PrivateSession) => Promise<PrivateSession>; onUpdate: (session: PrivateSession) => Promise<PrivateSession>; onDelete: (sessionId: string) => Promise<void> | void; }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDate, setCreateDate] = useState(() => nextAvailableSessionDate(sessions))
  const [createIsPublic, setCreateIsPublic] = useState(false)
  const [createError, setCreateError] = useState('')
  const [sessionName, setSessionName] = useState('')
  const [sessionNameError, setSessionNameError] = useState('')
  const [isSavingSessionName, setIsSavingSessionName] = useState(false)
  const [isSavingSessionVisibility, setIsSavingSessionVisibility] = useState(false)
  const [sessionVisibilityError, setSessionVisibilityError] = useState('')
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const sessionNameEventId = useRef<string | null>(null)
  const sessionNameDirty = useRef(false)
  const sortedSessions = [...sessions].sort((left, right) => (right.date || '').localeCompare(left.date || ''))
  const requestedSessionId = searchParams.get('session')
  const defaultSession = [...sortedSessions]
    .sort((left, right) => (left.date || '').localeCompare(right.date || ''))
    .find((item) => item.date >= toIsoDate(new Date()))
    ?? sortedSessions[0]
  const session = sortedSessions.find((item) => item.id === requestedSessionId)
    ?? sortedSessions.find((item) => item.id === selectedEventId)
    ?? defaultSession
  const sessionForReorder = session
  const eventReordering = useSongReordering(sessionForReorder?.songIds ?? [], isOwner && editing, (songIds) => {
    if (sessionForReorder) void onUpdate({ ...sessionForReorder, songIds })
  })

  const formatSessionDate = (value: string) => {
    return formatScheduleDate(value)
  }

  const createSession = async () => {
    if (!createDate) return
    if (uniqueEventDates && sessions.some((item) => item.date === createDate)) {
      setCreateError('An event already exists on this date. Choose another date.')
      return
    }
    setCreateError('')
    try {
      const created = await onCreate({ id: '', name: createName, date: createDate, description: '', songIds: [], isPublic: createIsPublic })
      onSelectedEventIdChange(created.id)
      setCreateName('')
      setCreateDate(nextAvailableSessionDate([...sessions, created]))
      setCreateIsPublic(false)
      setCreateOpen(false)
      navigate(`/private-session?session=${encodeURIComponent(created.id)}`, { replace: true })
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Unable to create event.')
    }
  }

  const saveSessionName = async () => {
    if (!session || isSavingSessionName) return
    setIsSavingSessionName(true)
    setSessionNameError('')
    try {
      const saved = await onUpdate({ ...session, name: sessionName.trim() || 'Event' })
      setSessionName(saved.name)
      sessionNameDirty.current = false
    } catch (saveError) {
      setSessionNameError(saveError instanceof Error ? saveError.message : 'Unable to save the event name.')
    } finally {
      setIsSavingSessionName(false)
    }
  }

  const updateSessionVisibility = async (enabled: boolean) => {
    if (!session || isSavingSessionVisibility) return
    setIsSavingSessionVisibility(true)
    setSessionVisibilityError('')
    try {
      await onUpdate({ ...session, isPublic: enabled })
    } catch (error) {
      setSessionVisibilityError(error instanceof Error ? error.message : 'Unable to update event visibility.')
    } finally {
      setIsSavingSessionVisibility(false)
    }
  }

  const createVisibilityToggle = isOwner && <label className="private-session-public-toggle">
    <input type="checkbox" checked={createIsPublic} onChange={(event) => setCreateIsPublic(event.target.checked)} />
    <span>Allow Public to View This Event</span>
  </label>
  const sessionVisibilityToggle = isOwner && session && <label className="private-session-public-toggle">
    <input type="checkbox" checked={session.isPublic === true} disabled={isSavingSessionVisibility} onChange={(event) => void updateSessionVisibility(event.target.checked)} />
    <span>Allow Public to View This Event</span>
  </label>

  useEffect(() => {
    if (!session) {
      if (selectedEventId) onSelectedEventIdChange('')
      return
    }
    if (session.id !== selectedEventId) onSelectedEventIdChange(session.id)
  }, [selectedEventId, onSelectedEventIdChange, session])

  useEffect(() => {
    if (sessionNameEventId.current !== (session?.id ?? null)) {
      sessionNameEventId.current = session?.id ?? null
      sessionNameDirty.current = false
      setSessionName(session?.name ?? '')
    } else if (!sessionNameDirty.current) {
      setSessionName(session?.name ?? '')
    }
  }, [session?.id, session?.name])

  if (!sortedSessions.length) {
    return <div className="page"><header className="private-session-header"><div><div className="eyebrow">Scheduled worship</div><h1>Events</h1></div>{isOwner && <div className="private-session-actions"><button className="primary-button" onClick={() => setCreateOpen((current) => !current)}>Create Event</button></div>}</header>{isOwner && createOpen && <div className="private-session-create-form"><label>Event Name<input value={createName} onChange={(event) => setCreateName(event.target.value)} placeholder="Event" /></label><label>Date<input type="date" value={createDate} onChange={(event) => { setCreateDate(event.target.value); setCreateError('') }} /></label>{createVisibilityToggle}<button className="primary-button" onClick={() => void createSession()} disabled={!createDate}>Create Event</button>{createError && <p className="form-error" role="alert">{createError}</p>}</div>}<div className="empty private-session-empty"><h2>No events available yet.</h2>{isOwner && <p>Create an event to plan a rehearsal, personal set, or any non-Sunday date.</p>}</div></div>
  }

  const available = songs.filter((song) => !session.songIds.includes(song.id) && song.title.toLowerCase().includes(query.toLowerCase()))

  return (
    <div className="page private-session-page">
      <header className="private-session-header">
        <div>
          <div className="eyebrow">Flexible schedule</div>
          <h1>Events</h1>
          <h2 className="private-session-event-name">{session.name || 'Event'}</h2>
          {!editing && <SavedScheduleDropdown value={session.id} options={sortedSessions.map((item) => ({ id: item.id, label: formatSessionDate(item.date) }))} onChange={(nextId) => { onSelectedEventIdChange(nextId); navigate(`/private-session?session=${encodeURIComponent(nextId)}`, { replace: true }) }} label="Event date" dateValue={session.date} onDateChange={(nextDate) => { if (nextDate) void onUpdate({ ...session, date: nextDate }) }} />}
        </div>
        <div className="private-session-actions">
          <Link className="secondary-button" to={`/event-flow?session=${encodeURIComponent(session.id)}`}>Event Flow</Link>
          {isOwner && <button className={editing ? 'secondary-button' : 'primary-button'} type="button" onClick={() => setEditing((current) => !current)}>{editing ? 'Done editing' : 'Edit'}</button>}
          {isOwner && editing && <button className="primary-button" onClick={() => { setEditing(false); setCreateOpen(true) }}>New Event</button>}
          {isOwner && editing && session && <button className="secondary-button" onClick={() => setDeleteDialogOpen(true)} aria-label="Delete event">Delete</button>}
        </div>
      </header>

      {sessionVisibilityError && <p className="form-error" role="alert">{sessionVisibilityError}</p>}
      {isOwner && editing && (
        <section className="private-session-edit-panel" aria-label="Edit event details">
          <div className="private-session-edit-fields">
            <label className="private-session-name-field">Event Name<input type="text" value={sessionName} placeholder="Event" onChange={(event) => { setSessionName(event.target.value); sessionNameDirty.current = true; setSessionNameError('') }} /></label>
            <label className="private-session-date-field">Date<AppDatePicker value={session.date} label="Event date" onChange={(nextDate) => { if (nextDate) void onUpdate({ ...session, date: nextDate }) }} /></label>
            <button type="button" className="secondary-button private-session-name-save" onClick={() => void saveSessionName()} disabled={isSavingSessionName}>{isSavingSessionName ? 'Saving...' : 'Save name'}</button>
          </div>
          {sessionVisibilityToggle}
          {sessionNameError && <span className="form-error" role="alert">{sessionNameError}</span>}
        </section>
      )}
      {isOwner && createOpen && !editing && <div className="private-session-create-form"><label>Event Name<input value={createName} onChange={(event) => setCreateName(event.target.value)} placeholder="Event" /></label><label>Date<input type="date" value={createDate} onChange={(event) => { setCreateDate(event.target.value); setCreateError('') }} /></label>{createVisibilityToggle}<button className="primary-button" onClick={() => void createSession()} disabled={!createDate}>Create Event</button>{createError && <p className="form-error" role="alert">{createError}</p>}</div>}

      <div className={`private-session-layout${isOwner && editing ? ' editing' : ''}`}>
        <main className="private-session-songs">
          {session.songIds.length > 0 ? <>
            <div className="section-heading"><div><span className="eyebrow">Planned songs</span></div></div>
            <div className="private-session-list" onClickCapture={eventReordering.onClickCapture}>
            {session.songIds.map((songId, index) => {
              const song = songs.find((item) => item.id === songId)
              if (!song) return null
              return (
                <div className={`private-session-song ${eventReordering.getItemClassName(index)}`} data-reorder-song-index={index} key={song.id}>
                  <span className="song-order">{index + 1}</span>
                  <Link to={`/songs/${song.id}?context=private-session&session=${encodeURIComponent(session.id)}`} state={{ scheduledSongReturn: true }} className="song-summary"><strong>{song.title}</strong></Link>
                  {isOwner && editing && <div className="private-session-controls">
                    <button className="icon-button song-reorder-handle" type="button" {...eventReordering.getHandleProps(index, song.id, song.title)}><GripVertical size={17} /></button>
                    <button className="icon-button" onClick={() => void onUpdate({ ...session, songIds: session.songIds.filter((item) => item !== song.id) })} aria-label="Remove from event"><Trash2 size={15} /></button>
                  </div>}
                </div>
              )
            })}
            </div>
          </> : <div className="empty private-session-empty"><h2>No songs are assigned to this event yet.</h2>{isOwner && <p>Add songs from the available songs list.</p>}</div>}
        </main>

        {isOwner && editing && <aside className="add-sunday-panel">
          <div className="section-heading"><div><span className="eyebrow">Add songs</span><h2>Available songs</h2></div></div>
          <div className="search compact-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search songs" /></div>
          <div className="available-list">{available.length ? available.map((song) => <button key={song.id} className="available-song" onClick={() => void onUpdate({ ...session, songIds: [...session.songIds, song.id] })}><strong>{song.title}</strong></button>) : <p className="muted-text">No songs match.</p>}</div>
        </aside>}
      </div>
      <ConfirmDialog open={deleteDialogOpen} title="Delete Event?" message={`"${session.name || 'Event'}" will be permanently removed from Events.`} onConfirm={() => onDelete(session.id)} onCancel={() => setDeleteDialogOpen(false)} />
    </div>
  )
}

function SundaySectionEditor({ sectionKey, sunday, songs, isOwner, editing, onUpdate }: { sectionKey: SundaySectionKey; sunday: Setlist; songs: Song[]; isOwner: boolean; editing: boolean; onUpdate: (setlist: Setlist) => void }) {
  const sections = normalizeSundaySections(sunday)
  const section = sections[sectionKey]
  const reordering = useSongReordering(section.songIds, isOwner && editing, (songIds) => {
    const nextSections = { ...sections, [sectionKey]: { ...section, songIds } }
    onUpdate({ ...sunday, sundaySections: nextSections, songIds: combinedSundaySongIds(nextSections) })
  })

  if (section.songIds.length === 0 && (!isOwner || !editing)) return null
  return (
    <section className={`sunday-section ${isOwner && editing ? 'sunday-section-editing' : ''}`}>
      <div className="sunday-section-heading">
        <h2>{sundaySectionNames[sectionKey]}</h2>
      </div>
      <div className="sunday-section-list" onClickCapture={reordering.onClickCapture}>
        {section.songIds.map((songId, index) => {
          const song = songs.find((item) => item.id === songId)
          if (!song) return null
          return (
            <div className={`sunday-song ${reordering.getItemClassName(index)}`} data-reorder-song-index={index} key={`${sectionKey}-${song.id}`}>
              <span className="song-order">{index + 1}</span>
              <Link to={`/songs/${song.id}?context=sunday&sunday=${encodeURIComponent(sunday.id)}`} state={{ scheduledSongReturn: true }} className="song-summary"><strong>{song.title}</strong></Link>
              {isOwner && editing && <div className="sunday-controls">
                <button className="icon-button song-reorder-handle" type="button" {...reordering.getHandleProps(index, song.id, song.title)}><GripVertical size={17} /></button>
                <button className="icon-button" onClick={() => {
                  const nextSections = { ...sections, [sectionKey]: { ...section, songIds: section.songIds.filter((id) => id !== song.id) } }
                  onUpdate({ ...sunday, sundaySections: nextSections, songIds: combinedSundaySongIds(nextSections) })
                }} aria-label={`Remove ${song.title} from ${sundaySectionNames[sectionKey]}`}><Trash2 size={15} /></button>
              </div>}
            </div>
          )
        })}
        {section.songIds.length === 0 && <p className="muted-text sunday-section-empty">No songs assigned.</p>}
      </div>
    </section>
  )
}

export function SundayPageV5({ songs, setlists, settings, onCreate, onUpdate, onDuplicate, onDelete, isOwner }: { songs: Song[]; setlists: Setlist[]; settings: Settings; onCreate: () => void; onUpdate: (setlist: Setlist) => void; onDuplicate: (setlist: Setlist) => void; onDelete: (setlistId: string) => Promise<void> | void; isOwner: boolean }) {
  const [searchParams] = useSearchParams()
  const [selectedSundayId, setSelectedSundayId] = useState(() => searchParams.get('sunday') || '')
  const [query, setQuery] = useState('')
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [addSectionKey, setAddSectionKey] = useState<SundaySectionKey>('worship')
  const [editing, setEditing] = useState(false)
  const sundaySetlists = setlists.filter((item) => isSundayIso(item.date))
  const defaultSunday = chooseDisplayedSunday(sundaySetlists) ?? sundaySetlists[0]
  const sunday = sundaySetlists.find((item) => item.id === selectedSundayId) ?? defaultSunday
  const previous = sundaySetlists.find((item) => item.id !== sunday?.id)
  const sundaySections = sunday ? normalizeSundaySections(sunday) : null

  useEffect(() => {
    if (sunday && sunday.id !== selectedSundayId) setSelectedSundayId(sunday.id)
  }, [selectedSundayId, sunday])

  if (!sunday || !sundaySections) {
    return (
      <div className="page">
        <header className="sunday-header">
          <div>
            <div className="eyebrow">This week's worship service</div>
            <h1>Sunday</h1>
          </div>
          <div className="sunday-header-actions">
            <Link className="secondary-button" to="/worship-flow">Worship Flow</Link>
            {isOwner && <button className="secondary-button" onClick={onCreate}><CalendarDays size={16} />New Sunday</button>}
          </div>
        </header>
        <div className="empty private-session-empty"><h2>No schedule is ready yet.</h2>{isOwner && <p>Create a Sunday schedule to plan this week's service.</p>}</div>
      </div>
    )
  }

  const assignedIds = sundaySectionKeys.flatMap((key) => sundaySections[key].songIds)
  const available = songs.filter((song) => !assignedIds.includes(song.id) && song.title.toLowerCase().includes(query.toLowerCase()))

  return (
    <div className="page sunday-page">
      <header className="sunday-header">
        <div>
          <div className="eyebrow">This week's worship service</div>
          <h1>Sunday Service</h1>
          {!editing && <SavedScheduleDropdown value={sunday.id} options={sundaySetlists.map((item) => ({ id: item.id, label: formatScheduleDate(item.date) }))} onChange={setSelectedSundayId} label="Sunday schedule" dateValue={sunday.date} onDateChange={(nextDate) => {
            const validDate = toIsoDate(nextDate)
            if (validDate && isSundayIso(validDate)) void onUpdate({ ...sunday, date: validDate })
          }} sundaysOnly />}
          {isOwner && editing && <div className="sunday-edit-date"><AppDatePicker value={sunday.date} label="Sunday date" sundaysOnly onChange={(nextDate) => {
            const validDate = toIsoDate(nextDate)
            if (validDate && isSundayIso(validDate)) void onUpdate({ ...sunday, date: validDate })
          }} /></div>}
        </div>
        <div className="sunday-header-actions">
          {!editing && <Link className="secondary-button" to={`/worship-flow?sunday=${encodeURIComponent(sunday.id)}`}>Worship Flow</Link>}
          {isOwner && !editing && <button className="secondary-button" onClick={onCreate}><CalendarDays size={16} />New Sunday</button>}
          {isOwner && !editing && previous && <button className="secondary-button" onClick={() => onDuplicate(previous)}>Duplicate previous</button>}
          {isOwner && !editing && <button className="secondary-button" onClick={() => setDeleteDialogOpen(true)} aria-label="Delete Sunday">Delete Sunday</button>}
          {isOwner && <button className={editing ? 'primary-button' : 'primary-button'} type="button" onClick={() => setEditing((current) => !current)}>{editing ? 'Done editing' : 'Edit'}</button>}
        </div>
      </header>

      <div className={`sunday-layout${isOwner && editing ? ' editing' : ''}`}>
        <main className="sunday-songs">
          <div className="sunday-list">
            {sundaySectionKeys.map((sectionKey) => <SundaySectionEditor key={sectionKey} sectionKey={sectionKey} sunday={sunday} songs={songs} isOwner={isOwner} editing={editing} onUpdate={onUpdate} />)}
          </div>
        </main>

        {isOwner && editing && <aside className="add-sunday-panel">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Add to Sunday</span>
              <h2>Available songs</h2>
            </div>
          </div>

          <div className="search compact-search">
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search songs" />
          </div>
          <SundaySectionDropdown value={addSectionKey} onChange={setAddSectionKey} />

          <div className="available-list">
            {available.length ? available.map((song) => (
              <button key={song.id} className="available-song" onClick={() => {
                const sections = normalizeSundaySections(sunday)
                const nextSections = { ...sections, [addSectionKey]: { enabled: true, songIds: [...sections[addSectionKey].songIds, song.id] } }
                onUpdate({ ...sunday, sundaySections: nextSections, songIds: combinedSundaySongIds(nextSections) })
              }}>
                <strong>{song.title}</strong>
              </button>
            )) : <p className="muted-text">No songs match.</p>}
          </div>
        </aside>}
      </div>
      <ConfirmDialog open={deleteDialogOpen} title="Delete Sunday?" message="Are you sure you want to delete this Sunday schedule?" onConfirm={() => onDelete(sunday.id)} onCancel={() => setDeleteDialogOpen(false)} />
    </div>
  )
}

export function WorshipFlowPage({ songs, setlists, worshipFlows, startingChords, capoOverrides, onStartingChordChange, onStartingChordReset, settings, fontScale, onFontScale, isOwner, onSaveFlow }: { songs: Song[]; setlists: Setlist[]; worshipFlows: Record<string, string[]>; startingChords: WorshipFlowStartingChordPreferences; capoOverrides: Record<string, Record<string, number>>; onStartingChordChange: (sundayId: string, occurrenceIndex: number, songId: string, key: string) => void; onStartingChordReset: (sundayId: string, occurrenceIndex: number, songId: string) => void; settings: Settings; fontScale: number; onFontScale: (fontScale: number) => void; isOwner: boolean; onSaveFlow: (sundayId: string, songIds: string[]) => Promise<void> }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const sundaySetlists = setlists.filter((item) => isSundayIso(item.date))
  const defaultSunday = chooseDisplayedSunday(sundaySetlists) ?? sundaySetlists[0]
  const requestedSundayId = searchParams.get('sunday') || ''
  const sunday = sundaySetlists.find((item) => item.id === requestedSundayId) ?? defaultSunday
  const availableSongs = sunday?.songIds
    .map((songId) => songs.find((song) => song.id === songId))
    .filter((song): song is Song => Boolean(song)) ?? []
  const availableIds = availableSongs.map((song) => song.id)
  const savedFlowIds = sunday ? orderedWorshipFlowIds(availableIds, worshipFlows[sunday.id] ?? []) : []
  const safeFontScale = Number.isFinite(fontScale) ? Math.min(1.3, Math.max(0.8, fontScale)) : 1
  const [editing, setEditing] = useState(false)
  const [draftFlowIds, setDraftFlowIds] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const flowIds = orderedWorshipFlowIds(availableIds, draftFlowIds ?? savedFlowIds)
  const flowSongs = flowIds.map((songId) => availableSongs.find((song) => song.id === songId)).filter((song): song is Song => Boolean(song))
  useScreenWakeLock(flowSongs.length > 0)

  useEffect(() => {
    setEditing(false)
    setDraftFlowIds(null)
    setSaveError('')
    document.querySelector<HTMLElement>('.app-worship-flow .main')?.scrollTo(0, 0)
  }, [sunday?.id])

  const selectSunday = (sundayId: string) => {
    setDraftFlowIds(null)
    setEditing(false)
    setSaveError('')
    navigate(`/worship-flow?sunday=${encodeURIComponent(sundayId)}`, { replace: true })
  }

  const persistFlow = async (nextIds: string[]) => {
    if (!sunday || saving) return
    setDraftFlowIds(nextIds)
    setSaving(true)
    setSaveError('')
    try {
      await onSaveFlow(sunday.id, nextIds)
      setDraftFlowIds(null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to save Worship Flow.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="worship-flow-page" style={{ '--worship-flow-font-scale': safeFontScale } as CSSProperties}>
      <header className="worship-flow-toolbar">
        <div className="worship-flow-heading">
          <Link className="worship-flow-back" to={sunday ? `/sunday?sunday=${encodeURIComponent(sunday.id)}` : '/sunday'}><ChevronLeft size={15} aria-hidden="true" />Sunday Schedule</Link>
          <h1>Worship Flow</h1>
        </div>
        <div className="worship-flow-toolbar-actions">
          {sundaySetlists.length > 0 && <select className="worship-flow-sunday-select" value={sunday?.id ?? ''} onChange={(event) => selectSunday(event.target.value)} aria-label="Select Sunday for Worship Flow">
            {sundaySetlists.map((item) => <option key={item.id} value={item.id}>{formatSundayTitle(item.date)}</option>)}
          </select>}
          <div className="worship-flow-font-controls" aria-label="Chord font size controls">
            <button type="button" onClick={() => onFontScale(Math.max(0.8, Number((safeFontScale - 0.1).toFixed(1))))} disabled={safeFontScale <= 0.8} aria-label="Decrease chord font size">A−</button>
            <button type="button" onClick={() => onFontScale(Math.min(1.3, Number((safeFontScale + 0.1).toFixed(1))))} disabled={safeFontScale >= 1.3} aria-label="Increase chord font size">A+</button>
          </div>
          {isOwner && sunday && <button className="worship-flow-manage-toggle" type="button" onClick={() => {
            setEditing((current) => !current)
            setDraftFlowIds(null)
            setSaveError('')
          }}>{editing ? 'Done' : 'Manage flow'}</button>}
        </div>
      </header>

      {!sunday ? <p className="worship-flow-empty">No Sunday schedule is ready yet.</p> : availableSongs.length === 0 ? <p className="worship-flow-empty">No songs are scheduled for this Sunday yet.</p> : <>
        {editing && <section className="worship-flow-manager" aria-labelledby="worship-flow-manager-title">
          <div className="worship-flow-manager-heading">
            <h2 id="worship-flow-manager-title">Choose and order scheduled songs</h2>
            <span>Changes save automatically</span>
          </div>
          <div className="worship-flow-song-picker">
            {availableSongs.map((song) => <label className="worship-flow-picker-row" key={song.id}>
              <input type="checkbox" checked={flowIds.includes(song.id)} disabled={saving} onChange={(event) => void persistFlow(selectWorshipFlowSong(flowIds, song.id, event.target.checked))} />
              <span>{song.title}</span>
            </label>)}
          </div>
          {flowSongs.length > 0 && <ol className="worship-flow-order-list" aria-label="Worship Flow song order">
            {flowSongs.map((song, index) => <li key={`${song.id}-${index}`}>
              <span>{song.title}</span>
              <div className="worship-flow-order-controls">
                <button className="icon-button" type="button" aria-label={`Move ${song.title} ${index + 1} up`} disabled={saving || index === 0} onClick={() => void persistFlow(moveWorshipFlowSong(flowIds, song.id, -1, index))}><ArrowUp size={16} /></button>
                <button className="icon-button" type="button" aria-label={`Move ${song.title} ${index + 1} down`} disabled={saving || index === flowSongs.length - 1} onClick={() => void persistFlow(moveWorshipFlowSong(flowIds, song.id, 1, index))}><ArrowDown size={16} /></button>
                <button className="icon-button" type="button" aria-label={`Duplicate ${song.title} in Worship Flow`} disabled={saving} onClick={() => void persistFlow(duplicateWorshipFlowSong(flowIds, song.id, index))}><Copy size={16} /></button>
              </div>
            </li>)}
          </ol>}
          <div className="worship-flow-save-status" aria-live="polite">{saving ? 'Saving…' : saveError ? saveError : ''}</div>
        </section>}

        {flowSongs.length > 0 ? <WorshipFlowPerformance songs={flowSongs} flowId={sunday?.id ?? ''} startingChords={startingChords} capoOverrides={capoOverrides} onStartingChordChange={onStartingChordChange} onStartingChordReset={onStartingChordReset} settings={settings} /> : <div className="worship-flow-empty">
          <p>No songs added to Worship Flow yet.</p>
          {isOwner && !editing && <button className="secondary-button" type="button" onClick={() => setEditing(true)}>Select songs</button>}
        </div>}
      </>}
    </div>
  )
}

function renderFlowChordLine(line: string, interval: number, settings: Settings, onChordDetail?: (chord: ChordDefinition) => void) {
  const formatted = formatTransposedChordLine(line, interval, settings.notation, settings.simplify)
  if (!onChordDetail) return formatted

  return formatted.split(/(\s+)/).map((part, index) => {
    if (!part.trim()) return part
    const [chordName] = parseChordProgression(part)
    if (!chordName || !/^\/*$/.test(part.slice(chordName.length))) return part
    const chord = chordDefinitions.find((item) => item.name === chordName)
    if (!chord) return part
    return <button key={`${part}-${index}`} className="worship-flow-chord-trigger" type="button" aria-label={`Show ${chord.name} guitar chord details`} onClick={() => onChordDetail(chord)}>{part}</button>
  })
}

function WorshipFlowPerformance({ songs, flowId, startingChords, capoOverrides, onStartingChordChange, onStartingChordReset, settings, onChordDetail, canEditStartingChord = true }: {
  songs: Song[]
  flowId: string
  startingChords: WorshipFlowStartingChordPreferences
  capoOverrides: Record<string, Record<string, number>>
  onStartingChordChange: (flowId: string, occurrenceIndex: number, songId: string, key: string) => void
  onStartingChordReset: (flowId: string, occurrenceIndex: number, songId: string) => void
  settings: Settings
  onChordDetail?: (chord: ChordDefinition) => void
  canEditStartingChord?: boolean
}) {
  return (
    <div className="worship-flow-sheet">
      {songs.map((song, songIndex) => {
        const startingChord = getWorshipFlowStartingChord(startingChords, flowId, songIndex, song.key)
        const interval = (noteIndex(startingChord) - noteIndex(song.key) + 12) % 12
        return <article className="worship-flow-song" key={`${song.id}-${songIndex}`}>
          <div className="worship-flow-song-heading">
            <div className="worship-flow-song-title">
              <h2>{song.title}</h2>
              {capoOverrides[flowId]?.[song.id] !== undefined && <span className="worship-flow-capo">Capo {capoOverrides[flowId][song.id]}</span>}
            </div>
            {canEditStartingChord ? <div className="worship-flow-starting-chord-controls">
              <button className="worship-flow-original" type="button" onClick={() => onStartingChordReset(flowId, songIndex, song.id)} aria-label={`Restore original chords for ${song.title}, copy ${songIndex + 1}`}>Original</button>
              <select className="worship-flow-starting-chord" value={startingChord} onChange={(event) => onStartingChordChange(flowId, songIndex, song.id, event.target.value)} aria-label={`Starting chord for ${song.title}, copy ${songIndex + 1}`}>
                {keyOptions.map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
            </div> : <span className="worship-flow-starting-chord-display">{startingChord}</span>}
          </div>
          {song.sections.map((section, sectionIndex) => <section className="worship-flow-section" key={section.id || `${song.id}-${sectionIndex}`}>
            <h3>{section.name}</h3>
            <div className="worship-flow-progressions">
              {sectionChordLines(section).map((line, lineIndex) => <div className="worship-flow-chords" key={`${section.id || section.name}-${lineIndex}`}>
                {renderFlowChordLine(line, interval, settings, onChordDetail)}
              </div>)}
            </div>
          </section>)}
        </article>
      })}
    </div>
  )
}

export function EventFlowPage({ songs, sessions, eventFlows, startingChords, capoOverrides, onStartingChordChange, onStartingChordReset, settings, fontScale, onFontScale, isOwner, onSaveFlow }: {
  songs: Song[]
  sessions: PrivateSession[]
  eventFlows: Record<string, string[]>
  startingChords: WorshipFlowStartingChordPreferences
  capoOverrides: Record<string, Record<string, number>>
  onStartingChordChange: (sessionId: string, occurrenceIndex: number, songId: string, key: string) => void
  onStartingChordReset: (sessionId: string, occurrenceIndex: number, songId: string) => void
  settings: Settings
  fontScale: number
  onFontScale: (fontScale: number) => void
  isOwner: boolean
  onSaveFlow: (sessionId: string, songIds: string[]) => Promise<void>
}) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const sortedSessions = [...sessions].sort((left, right) => (right.date || '').localeCompare(left.date || ''))
  const requestedSessionId = searchParams.get('session') || ''
  const session = sortedSessions.find((item) => item.id === requestedSessionId) ?? sortedSessions[0]
  const availableSongs = [...new Set(session?.songIds ?? [])]
    .map((songId) => songs.find((song) => song.id === songId))
    .filter((song): song is Song => Boolean(song))
  const availableIds = availableSongs.map((song) => song.id)
  const savedFlowIds = session ? orderedEventFlowIds(availableIds, eventFlows[session.id] ?? []) : []
  const safeFontScale = Number.isFinite(fontScale) ? Math.min(1.3, Math.max(0.8, fontScale)) : 1
  const [editing, setEditing] = useState(false)
  const [draftFlowIds, setDraftFlowIds] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [selectedChord, setSelectedChord] = useState<ChordDefinition | null>(null)
  const flowIds = orderedEventFlowIds(availableIds, draftFlowIds ?? savedFlowIds)
  const flowSongs = flowIds.map((songId) => availableSongs.find((song) => song.id === songId)).filter((song): song is Song => Boolean(song))
  useScreenWakeLock(flowSongs.length > 0)

  useEffect(() => {
    setEditing(false)
    setDraftFlowIds(null)
    setSaveError('')
    setSelectedChord(null)
    document.querySelector<HTMLElement>('.app-event-flow .main')?.scrollTo(0, 0)
  }, [session?.id])

  useEffect(() => {
    if (!selectedChord) {
      document.body.style.overflow = ''
      return
    }
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedChord(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [selectedChord])

  const selectSession = (sessionId: string) => {
    setDraftFlowIds(null)
    setEditing(false)
    setSaveError('')
    setSelectedChord(null)
    navigate(`/event-flow?session=${encodeURIComponent(sessionId)}`, { replace: true })
  }

  const persistFlow = async (nextIds: string[]) => {
    if (!session || saving) return
    setDraftFlowIds(nextIds)
    setSaving(true)
    setSaveError('')
    try {
      await onSaveFlow(session.id, nextIds)
      setDraftFlowIds(null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to save Event Flow.')
    } finally {
      setSaving(false)
    }
  }

  if (!session) {
    return <div className="worship-flow-page"><header className="worship-flow-toolbar"><div className="worship-flow-heading"><Link className="worship-flow-back" to="/private-session"><ChevronLeft size={15} aria-hidden="true" />Events</Link><h1>Event Flow</h1></div></header><p className="worship-flow-empty">No events available yet.</p></div>
  }

  const formatSessionDate = (value: string) => {
    const date = new Date(`${value}T00:00:00`)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  }

  return (
    <div className="worship-flow-page" style={{ '--worship-flow-font-scale': safeFontScale } as CSSProperties}>
      <header className="worship-flow-toolbar">
        <div className="worship-flow-heading">
          <Link className="worship-flow-back" to={`/private-session?session=${encodeURIComponent(session.id)}`}><ChevronLeft size={15} aria-hidden="true" />Events</Link>
          <div className="event-flow-title"><h1>Event Flow</h1><strong>{session.name || 'Event'}</strong></div>
        </div>
        <div className="worship-flow-toolbar-actions">
          {sortedSessions.length > 1 && <select className="worship-flow-sunday-select" value={session.id} onChange={(event) => selectSession(event.target.value)} aria-label="Select event for Event Flow">
            {sortedSessions.map((item) => <option key={item.id} value={item.id}>{item.name || 'Event'} · {formatSessionDate(item.date)}</option>)}
          </select>}
          <div className="worship-flow-font-controls" aria-label="Chord font size controls">
            <button type="button" onClick={() => onFontScale(Math.max(0.8, Number((safeFontScale - 0.1).toFixed(1))))} disabled={safeFontScale <= 0.8} aria-label="Decrease chord font size">A−</button>
            <button type="button" onClick={() => onFontScale(Math.min(1.3, Number((safeFontScale + 0.1).toFixed(1))))} disabled={safeFontScale >= 1.3} aria-label="Increase chord font size">A+</button>
          </div>
          {isOwner && availableSongs.length > 0 && <button className="worship-flow-manage-toggle" type="button" onClick={() => {
            setEditing((current) => !current)
            setDraftFlowIds(null)
            setSaveError('')
          }}>{editing ? 'Done' : 'Manage flow'}</button>}
        </div>
      </header>

      {availableSongs.length === 0 ? <div className="worship-flow-empty">
        <p>No songs are assigned to this event yet.</p>
        {isOwner && <Link className="secondary-button" to={`/private-session?session=${encodeURIComponent(session.id)}`}>Assign songs to this event</Link>}
      </div> : <>
        {editing && <section className="worship-flow-manager" aria-labelledby="event-flow-manager-title">
          <div className="worship-flow-manager-heading">
            <h2 id="event-flow-manager-title">Choose and order songs for {session.name || 'this event'}</h2>
            <span>Changes save automatically</span>
          </div>
          <div className="worship-flow-song-picker">
            {availableSongs.map((song) => <label className="worship-flow-picker-row" key={song.id}>
              <input type="checkbox" checked={flowIds.includes(song.id)} disabled={saving} onChange={(event) => void persistFlow(selectEventFlowSong(flowIds, song.id, event.target.checked))} />
              <span>{song.title}</span>
            </label>)}
          </div>
          {flowSongs.length > 0 && <ol className="worship-flow-order-list" aria-label="Event Flow song order">
            {flowSongs.map((song, index) => <li key={`${song.id}-${index}`}>
              <span>{song.title}</span>
              <div className="worship-flow-order-controls">
                <button className="icon-button" type="button" aria-label={`Move ${song.title} ${index + 1} up`} disabled={saving || index === 0} onClick={() => void persistFlow(moveEventFlowSong(flowIds, song.id, -1, index))}><ArrowUp size={16} /></button>
                <button className="icon-button" type="button" aria-label={`Move ${song.title} ${index + 1} down`} disabled={saving || index === flowSongs.length - 1} onClick={() => void persistFlow(moveEventFlowSong(flowIds, song.id, 1, index))}><ArrowDown size={16} /></button>
                <button className="icon-button" type="button" aria-label={`Duplicate ${song.title} in Event Flow`} disabled={saving} onClick={() => void persistFlow(duplicateEventFlowSong(flowIds, song.id, index))}><Copy size={16} /></button>
              </div>
            </li>)}
          </ol>}
          <div className="worship-flow-save-status" aria-live="polite">{saving ? 'Saving…' : saveError}</div>
        </section>}

        {flowSongs.length > 0 ? <WorshipFlowPerformance songs={flowSongs} flowId={session.id} startingChords={startingChords} capoOverrides={capoOverrides} onStartingChordChange={onStartingChordChange} onStartingChordReset={onStartingChordReset} settings={settings} onChordDetail={setSelectedChord} canEditStartingChord={isOwner} /> : <div className="worship-flow-empty">
          <p>No songs added to Event Flow yet.</p>
          {isOwner && !editing && <button className="secondary-button" type="button" onClick={() => setEditing(true)}>Select songs</button>}
        </div>}
      </>}

      {selectedChord && <div className="chord-detail-backdrop" role="presentation" onClick={(event) => {
        if (event.target === event.currentTarget) setSelectedChord(null)
      }}>
        <ChordDetail chord={selectedChord} onClose={() => setSelectedChord(null)} centered />
      </div>}
    </div>
  )
}
