import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BookOpen, CalendarDays, Home, LogIn, LogOut, Settings as SettingsIcon } from 'lucide-react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { defaultSettings, demoSongs, normalizeSong, type PrivateSession, type Setlist, type Settings, type Song } from './data'
import { LocalRepository } from './repositories'
import { deletePrivateSession, deleteSharedSong, deleteSunday, isUuid, loadSharedSnapshot, saveEventFlow as persistEventFlow, savePrivateSessionSongs, saveSundaySongs, saveWorshipFlow as persistWorshipFlow, setEventFlowSongStartingChord, setEventSongCapo, setEventSongStartingChord, setSundaySongCapo, setSundaySongStartingChord, setWorshipFlowSongStartingChord, upsertPrivateSession, upsertSharedSong, upsertSunday } from './sharedRepository'
import { getUserRole, supabase, supabaseConfigured, type UserRole } from './supabaseClient'
import { formatSundayTitle, isSundayIso, nextUnusedSundayIso, toIsoDate, upcomingSundayIso } from './music'
import { AboutPage, EventFlowPage, HomePage, PrivateSessionPage, SettingsPageV5, SongEditor, SongLibrary, SongPage, SundayPageV5, WorshipFlowPage } from './v5'
import { orderedEventFlowIds, orderedWorshipFlowIds, reconcileWorshipFlowStartingChords, resetWorshipFlowStartingChord, setWorshipFlowStartingChord, type WorshipFlowStartingChordPreferences } from './worshipFlow'
import { BrandLogo } from './components/BrandLogo'
import { PwaInstallAnnouncement } from './components/PwaInstallAnnouncement'

const seedSetlists: Setlist[] = [{ id: 'sunday', name: 'Sunday Morning', date: 'This Sunday', description: 'A simple set for gathered worship.', songIds: demoSongs.map((song) => song.id) }]

type PendingSongAssignment<T> = {
  confirmed: T
  latest: T
  revision: number
  done?: Promise<void>
}

function mergeSongAssignment(currentIds: string[], requestedIds: string[], renderedIds: string[]) {
  const requested = [...new Set(requestedIds)]
  const rendered = new Set(renderedIds)
  const requestedSet = new Set(requested)
  if (requested.length > rendered.size && [...rendered].every((songId) => requestedSet.has(songId))) {
    return [...currentIds, ...requested.filter((songId) => !rendered.has(songId) && !currentIds.includes(songId))]
  }
  if (requested.length < rendered.size && requested.every((songId) => rendered.has(songId))) {
    const removed = new Set([...rendered].filter((songId) => !requestedSet.has(songId)))
    return currentIds.filter((songId) => !removed.has(songId))
  }
  if (requested.length === rendered.size && requested.every((songId) => rendered.has(songId)) && [...rendered].every((songId) => requestedSet.has(songId))) {
    return [...requested.filter((songId) => currentIds.includes(songId)), ...currentIds.filter((songId) => !requestedSet.has(songId))]
  }
  return requested
}

function scrollSection(pathname: string, _search: string) {
  if (pathname === '/') return 'home'
  if (pathname.startsWith('/worship-flow')) return 'worship-flow'
  if (pathname.startsWith('/event-flow')) return 'event-flow'
  if (pathname === '/songs/new') return 'song-new'
  if (pathname.startsWith('/songs/') && pathname.endsWith('/edit')) return 'song-edit'
  if (pathname.startsWith('/songs/')) return 'song-view'
  if (pathname.startsWith('/songs')) return 'songs'
  if (pathname.startsWith('/sunday')) return 'sunday'
  if (pathname.startsWith('/private-session')) return 'private-session'
  if (pathname.startsWith('/about')) return 'about'
  if (pathname.startsWith('/settings')) return 'settings'
  if (pathname.startsWith('/owner')) return 'owner'
  return 'home'
}

function useLocalState<T>(key: string, initial: T, persist = true) {
  const [repository] = useState(() => new LocalRepository<T>(key, initial))
  const [value, setValue] = useState<T>(() => {
    if (!persist) return initial
    const stored = repository.load() as T
    if (key === 'wg-songs' && Array.isArray(stored)) return stored.map(normalizeSong) as T
    if (key === 'wg-settings' && !localStorage.getItem(key)) return { ...(stored as object), theme: 'dark' } as T
    return stored
  })
  useEffect(() => {
    if (persist) repository.save(value)
  }, [persist, repository, value])
  return [value, setValue] as const
}

export default function App() {
  const [songs, setSongs] = useLocalState<Song[]>('wg-songs', supabaseConfigured ? [] : demoSongs, !supabaseConfigured)
  const [setlists, setSetlists] = useLocalState<Setlist[]>('wg-setlists', supabaseConfigured ? [] : seedSetlists, !supabaseConfigured)
  const [privateSessions, setPrivateSessions] = useLocalState<PrivateSession[]>('wg-private-sessions', [], !supabaseConfigured)
  const [worshipFlows, setWorshipFlows] = useLocalState<Record<string, string[]>>('wg-worship-flows', {}, !supabaseConfigured)
  const [eventFlows, setEventFlows] = useLocalState<Record<string, string[]>>('wg-event-flows', {}, !supabaseConfigured)
  const [worshipFlowStartingChords, setWorshipFlowStartingChords] = useLocalState<WorshipFlowStartingChordPreferences>('wg-worship-flow-starting-chords', {}, !supabaseConfigured)
  const [eventFlowStartingChords, setEventFlowStartingChords] = useLocalState<WorshipFlowStartingChordPreferences>('wg-event-flow-starting-chords', {}, !supabaseConfigured)
  const [worshipFlowFontScale, setWorshipFlowFontScale] = useLocalState<number>('wg-worship-flow-font-scale', 1)
  const [eventFlowFontScale, setEventFlowFontScale] = useLocalState<number>('wg-event-flow-font-scale', 1)
  const [settings, setSettings] = useLocalState<Settings>('wg-settings', defaultSettings)
  const [role, setRole] = useState<UserRole>('user')
  const [authLoading, setAuthLoading] = useState(supabaseConfigured)
  const [dataLoading, setDataLoading] = useState(supabaseConfigured)
  const [selectedEventId, setSelectedEventId] = useState('')
  const [error, setError] = useState('')
  const sharedSnapshotGeneration = useRef(0)
  const pendingSundayAssignments = useRef(new Map<string, PendingSongAssignment<Setlist>>())
  const pendingEventAssignments = useRef(new Map<string, PendingSongAssignment<PrivateSession>>())
  const authUserId = useRef<string | null>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const mainRef = useRef<HTMLElement | null>(null)
  const scrollPositionsRef = useRef<Record<string, number>>({})
  const isOwner = role === 'owner'
  const canViewEvents = isOwner || privateSessions.some((session) => session.isPublic)
  const worshipFlowCapos = Object.fromEntries(setlists.map((setlist) => [setlist.id, setlist.capoOverrides ?? {}]))
  const eventFlowCapos = Object.fromEntries(privateSessions.map((session) => [session.id, session.capoOverrides ?? {}]))
  const currentScrollSection = scrollSection(location.pathname, location.search)

  const applySharedSnapshot = (snapshot: Awaited<ReturnType<typeof loadSharedSnapshot>>) => {
    setSongs(snapshot.songs)
    setSetlists(snapshot.setlists.map((setlist) => {
      const pending = pendingSundayAssignments.current.get(setlist.id)
      return pending ? { ...setlist, songIds: pending.latest.songIds } : setlist
    }))
    setPrivateSessions(snapshot.privateSessions.map((session) => {
      const pending = pendingEventAssignments.current.get(session.id)
      return pending ? { ...session, songIds: pending.latest.songIds } : session
    }))
    setWorshipFlows(snapshot.worshipFlows)
    setEventFlows(snapshot.eventFlows)
    setWorshipFlowStartingChords(snapshot.worshipFlowStartingChords)
    setEventFlowStartingChords(snapshot.eventFlowStartingChords)
  }

  const refreshShared = async () => {
    const generation = ++sharedSnapshotGeneration.current
    try {
      const snapshot = await loadSharedSnapshot()
      if (generation === sharedSnapshotGeneration.current) {
        applySharedSnapshot(snapshot)
        setDataLoading(false)
      }
      return snapshot
    } catch (loadError) {
      if (generation === sharedSnapshotGeneration.current) setDataLoading(false)
      throw loadError
    }
  }

  useEffect(() => {
    const main = mainRef.current
    if (!main) return

    const usesDocumentScroll = getComputedStyle(main).overflowY !== 'auto'
    const restoreScroll = scrollPositionsRef.current[currentScrollSection] ?? 0
    if (usesDocumentScroll) window.scrollTo(0, restoreScroll)
    else main.scrollTop = restoreScroll

    return () => {
      scrollPositionsRef.current[currentScrollSection] = usesDocumentScroll ? window.scrollY : main.scrollTop
    }
  }, [currentScrollSection])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
    document.documentElement.style.colorScheme = settings.theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.theme === 'dark' ? '#0b0b0a' : '#f4f1ea')
  }, [settings.theme])

  useEffect(() => {
    const client = supabase
    if (!client) {
      setAuthLoading(false)
      setDataLoading(false)
      return
    }

    let active = true
    let authChangeGeneration = 0
    const loadSession = async () => {
      const request = authChangeGeneration
      const { data, error: sessionError } = await client.auth.getSession()
      if (sessionError) {
        if (active && request === authChangeGeneration) setError(sessionError.message)
      } else if (active) {
        if (request === authChangeGeneration) authUserId.current = data.session?.user.id ?? null
        try {
          const nextRole = await getUserRole(data.session?.user.id)
          if (request === authChangeGeneration) setRole(nextRole)
        } catch (roleError) {
          if (request === authChangeGeneration) {
            setError(roleError instanceof Error ? roleError.message : 'Unable to load account role.')
          }
        }
      }
      if (active) setAuthLoading(false)
    }
    void loadSession()

    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user.id ?? null
      const previousUserId = authUserId.current
      authUserId.current = nextUserId
      if (event === 'INITIAL_SESSION' || nextUserId === previousUserId) return

      const request = ++authChangeGeneration
      sharedSnapshotGeneration.current += 1
      window.setTimeout(() => {
        if (!active || request !== authChangeGeneration) return
        void getUserRole(session?.user.id).then(async (nextRole) => {
          if (!active || request !== authChangeGeneration) return
          setRole(nextRole)
          await refreshShared()
          if (active && request === authChangeGeneration) setError('')
        }).catch((roleError) => {
          if (active && request === authChangeGeneration) {
            setError(roleError instanceof Error ? roleError.message : 'Unable to load account role.')
            setDataLoading(false)
          }
        })
      })
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!supabaseConfigured) return
    let active = true
    const generation = ++sharedSnapshotGeneration.current
    void loadSharedSnapshot().then((snapshot) => {
      if (!active || generation !== sharedSnapshotGeneration.current) return
      applySharedSnapshot(snapshot)
    }).catch((loadError) => {
      if (active && generation === sharedSnapshotGeneration.current) {
        setError(loadError instanceof Error ? loadError.message : 'Unable to load shared content.')
      }
    }).finally(() => {
      if (active && generation === sharedSnapshotGeneration.current) setDataLoading(false)
    })
    return () => { active = false }
  }, [setSongs, setSetlists, setPrivateSessions, setWorshipFlows, setEventFlows, setWorshipFlowStartingChords, setEventFlowStartingChords])

  useEffect(() => {
    const client = supabase
    if (!client) return

    let active = true
    let hasConnected = false
    let refreshInFlight: Promise<void> | null = null
    let refreshQueued = false
    const refreshAfterRealtime = () => {
      if (refreshInFlight) {
        refreshQueued = true
        return refreshInFlight
      }
      refreshInFlight = refreshShared().then(() => undefined).catch((loadError) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to refresh shared content.')
      }).finally(() => {
        refreshInFlight = null
        if (active && refreshQueued) {
          refreshQueued = false
          void refreshAfterRealtime()
        }
      })
      return refreshInFlight
    }
    const channel = client
      .channel('shared-data-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'songs' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'song_sections' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sundays' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sunday_songs' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'worship_flow_songs' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'worship_flow_song_occurrences' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'private_sessions' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'private_session_songs' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_flow_songs' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_flow_song_occurrences' }, refreshAfterRealtime)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, refreshAfterRealtime)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (hasConnected) void refreshAfterRealtime()
          hasConnected = true
        }
      })

    return () => {
      active = false
      void client.removeChannel(channel)
    }
  }, [setSongs, setSetlists, setPrivateSessions, setWorshipFlows, setEventFlows, setWorshipFlowStartingChords, setEventFlowStartingChords])

  const saveSong = async (song: Song) => {
    const normalized = normalizeSong(song)
    try {
      const saved = supabaseConfigured
        ? await upsertSharedSong(normalized)
        : {
            ...normalized,
            id: isUuid(normalized.id) ? normalized.id : crypto.randomUUID(),
            sections: normalized.sections.map((section) => ({ ...section, id: isUuid(section.id) ? section.id : crypto.randomUUID() })),
          }

      if (supabaseConfigured) {
        const snapshot = await refreshShared()
        const confirmed = snapshot.songs.find((item) => item.id === saved.id)
        if (!confirmed) throw new Error('Song was saved but could not be loaded from the database.')
        if (confirmed.title !== normalized.title) throw new Error('The song title did not persist after save.')
        const savedChords = confirmed.sections[0]?.chordText.trim() ?? ''
        const expectedChords = normalized.sections[0]?.chordText.trim() ?? ''
        if (expectedChords && savedChords !== expectedChords) throw new Error('The song chords did not persist after save.')
        setError('')
        return confirmed
      }

      setSongs((current) => {
        const previousId = isUuid(normalized.id) ? normalized.id : saved.id
        const withoutPrevious = current.filter((item) => item.id !== previousId && item.id !== saved.id)
        return [saved, ...withoutPrevious].sort((left, right) => left.title.trim().localeCompare(right.title.trim(), undefined, { sensitivity: 'base' }))
      })
      setError('')
      return saved
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save song.'
      console.error('Unable to save song', { songId: normalized.id, title: normalized.title, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }

  const duplicateSong = async (song: Song) => saveSong({
    ...song,
    id: '',
    title: `${song.title} (Copy)`,
    sections: song.sections.map((section) => ({ ...section, id: '' })),
  })

  const deleteSong = async (song: Song) => {
    try {
      if (supabaseConfigured) {
        await deleteSharedSong(song.id)
        await refreshShared()
      } else {
        setSongs((current) => current.filter((item) => item.id !== song.id))
        setSetlists((current) => current.map((setlist) => ({ ...setlist, songIds: setlist.songIds.filter((songId) => songId !== song.id) })))
        setPrivateSessions((current) => current.map((session) => ({ ...session, songIds: session.songIds.filter((songId) => songId !== song.id) })))
        setWorshipFlows((current) => Object.fromEntries(Object.entries(current).map(([sundayId, songIds]) => [sundayId, songIds.filter((songId) => songId !== song.id)])))
        setEventFlows((current) => Object.fromEntries(Object.entries(current).map(([sessionId, songIds]) => [sessionId, songIds.filter((songId) => songId !== song.id)])))
        setWorshipFlowStartingChords((current) => Object.entries(worshipFlows).reduce((next, [sundayId, songIds]) => reconcileWorshipFlowStartingChords(next, sundayId, songIds, songIds.filter((songId) => songId !== song.id)), current))
        setEventFlowStartingChords((current) => Object.entries(eventFlows).reduce((next, [sessionId, songIds]) => reconcileWorshipFlowStartingChords(next, sessionId, songIds, songIds.filter((songId) => songId !== song.id)), current))
      }
      setError('')
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : 'Unable to delete song.'
      console.error('Unable to delete song', { songId: song.id, error: deleteError })
      setError(message)
      throw deleteError instanceof Error ? deleteError : new Error(message)
    }
  }

  const createSong = () => navigate('/songs/new')
  const persistSundayAssignment = async (sundayId: string, pending: PendingSongAssignment<Setlist>) => {
    while (pendingSundayAssignments.current.get(sundayId) === pending) {
      const revision = pending.revision
      const songIds = [...pending.latest.songIds]
      try {
        await saveSundaySongs(sundayId, songIds, pending.latest.sundaySections)
      } catch (saveError) {
        if (pending.revision !== revision) {
          console.warn('An outdated Sunday song update failed; saving the latest order instead.', { sundayId, error: saveError })
          continue
        }
        pendingSundayAssignments.current.delete(sundayId)
        setSetlists((current) => current.map((item) => item.id === sundayId ? { ...item, songIds: pending.confirmed.songIds } : item))
        const message = saveError instanceof Error ? saveError.message : 'Unable to save Sunday songs.'
        console.error('Unable to save Sunday songs', { sundayId, error: saveError })
        setError(message)
        sharedSnapshotGeneration.current += 1
        void refreshShared().catch((loadError) => console.error('Unable to reconcile Sunday songs after save failure', loadError))
        return
      }

      pending.confirmed = { ...pending.confirmed, songIds }
      if (pending.revision !== revision) continue
      pendingSundayAssignments.current.delete(sundayId)
      setError('')
      sharedSnapshotGeneration.current += 1
      void refreshShared().catch((loadError) => console.error('Unable to refresh after saving Sunday songs', loadError))
      return
    }
  }
  const persistEventAssignment = async (sessionId: string, pending: PendingSongAssignment<PrivateSession>) => {
    while (pendingEventAssignments.current.get(sessionId) === pending) {
      const revision = pending.revision
      const songIds = [...pending.latest.songIds]
      try {
        await savePrivateSessionSongs(sessionId, songIds)
      } catch (saveError) {
        if (pending.revision !== revision) {
          console.warn('An outdated event song update failed; saving the latest order instead.', { sessionId, error: saveError })
          continue
        }
        pendingEventAssignments.current.delete(sessionId)
        setPrivateSessions((current) => current.map((item) => item.id === sessionId ? { ...item, songIds: pending.confirmed.songIds } : item))
        const message = saveError instanceof Error ? saveError.message : 'Unable to save event songs.'
        console.error('Unable to save event songs', { sessionId, error: saveError })
        setError(message)
        sharedSnapshotGeneration.current += 1
        void refreshShared().catch((loadError) => console.error('Unable to reconcile event songs after save failure', loadError))
        return
      }

      pending.confirmed = { ...pending.confirmed, songIds }
      if (pending.revision !== revision) continue
      pendingEventAssignments.current.delete(sessionId)
      setError('')
      sharedSnapshotGeneration.current += 1
      void refreshShared().catch((loadError) => console.error('Unable to refresh after saving event songs', loadError))
      return
    }
  }
  const updateSundayAssignmentOptimistically = (setlist: Setlist, current: Setlist) => {
    let pending = pendingSundayAssignments.current.get(setlist.id)
    if (!pending) {
      pending = { confirmed: current, latest: current, revision: 0 }
      pendingSundayAssignments.current.set(setlist.id, pending)
    }
    const renderedIds = setlists.find((item) => item.id === setlist.id)?.songIds ?? current.songIds
    pending.latest = { ...pending.latest, songIds: mergeSongAssignment(pending.latest.songIds, setlist.songIds, renderedIds), sundaySections: setlist.sundaySections ?? pending.latest.sundaySections }
    pending.revision += 1
    const saved = pending.latest
    setSetlists((items) => items.map((item) => item.id === saved.id ? saved : item))
    setError('')
    if (!pending.done) pending.done = persistSundayAssignment(setlist.id, pending)
    return saved
  }
  const updateEventAssignmentOptimistically = (session: PrivateSession, current: PrivateSession) => {
    let pending = pendingEventAssignments.current.get(session.id)
    if (!pending) {
      pending = { confirmed: current, latest: current, revision: 0 }
      pendingEventAssignments.current.set(session.id, pending)
    }
    const renderedIds = privateSessions.find((item) => item.id === session.id)?.songIds ?? current.songIds
    pending.latest = { ...pending.latest, songIds: mergeSongAssignment(pending.latest.songIds, session.songIds, renderedIds) }
    pending.revision += 1
    const saved = pending.latest
    setPrivateSessions((items) => items.map((item) => item.id === saved.id ? saved : item))
    setError('')
    if (!pending.done) pending.done = persistEventAssignment(session.id, pending)
    return saved
  }
  const updateSetlist = async (setlist: Setlist) => {
    try {
      const date = toIsoDate(setlist.date)
      if (!date || !isSundayIso(date)) throw new Error('Sunday schedules must use a valid Sunday date.')
      const current = pendingSundayAssignments.current.get(setlist.id)?.latest ?? setlists.find((item) => item.id === setlist.id)
      if (supabaseConfigured && isUuid(setlist.id) && current && current.date === date && current.description === setlist.description && current.name === formatSundayTitle(date) && JSON.stringify(current.sundaySections) === JSON.stringify(setlist.sundaySections)) {
        return updateSundayAssignmentOptimistically(setlist, current)
      }
      const saved = supabaseConfigured
        ? await upsertSunday({ ...setlist, date, name: formatSundayTitle(date) })
        : { ...setlist, date, name: formatSundayTitle(date), id: isUuid(setlist.id) ? setlist.id : crypto.randomUUID() }
      if (supabaseConfigured) {
        await refreshShared()
      } else {
        const previousFlowId = worshipFlows[saved.id] ? saved.id : setlist.id
        const previousFlowIds = worshipFlows[previousFlowId] ?? []
        const nextFlowIds = orderedWorshipFlowIds(saved.songIds, previousFlowIds)
        setWorshipFlowStartingChords((current) => reconcileWorshipFlowStartingChords(current, saved.id, previousFlowIds, nextFlowIds, previousFlowId))
        setSetlists((current) => {
          const index = current.findIndex((item) => item.id === setlist.id || item.id === saved.id)
          if (index < 0) return [saved, ...current]
          const next = [...current]
          next[index] = saved
          return next
        })
        setWorshipFlows((current) => {
          const existingFlow = current[saved.id] ?? current[setlist.id] ?? []
          const next = { ...current, [saved.id]: orderedWorshipFlowIds(saved.songIds, existingFlow) }
          if (setlist.id && setlist.id !== saved.id) delete next[setlist.id]
          return next
        })
      }
      setError('')
      return saved
    } catch (updateError) {
      const message = updateError instanceof Error ? updateError.message : 'Unable to update Sunday.'
      console.error('Unable to update Sunday', updateError)
      setError(message)
      throw updateError instanceof Error ? updateError : new Error(message)
    }
  }
  const updateWorshipFlow = async (sundayId: string, songIds: string[]) => {
    try {
      if (!isOwner) throw new Error('Only the owner can edit Worship Flow.')
      const sunday = setlists.find((item) => item.id === sundayId)
      if (!sunday) throw new Error('The selected Sunday schedule is no longer available.')
      const orderedIds = orderedWorshipFlowIds(sunday.songIds, songIds)
      if (orderedIds.length !== songIds.length) throw new Error('Worship Flow can only contain songs scheduled for the selected Sunday.')
      if (supabaseConfigured) {
        await persistWorshipFlow(sundayId, orderedIds)
        await refreshShared()
      } else {
        setWorshipFlowStartingChords((current) => reconcileWorshipFlowStartingChords(current, sundayId, worshipFlows[sundayId] ?? [], orderedIds))
        setWorshipFlows((current) => ({ ...current, [sundayId]: orderedIds }))
      }
      setError('')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save Worship Flow.'
      console.error('Unable to save Worship Flow', { sundayId, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }
  const updateEventFlow = async (sessionId: string, songIds: string[]) => {
    try {
      if (!isOwner) throw new Error('Only the owner can edit Event Flow.')
      const session = privateSessions.find((item) => item.id === sessionId)
      if (!session) throw new Error('The selected event is no longer available.')
      const orderedIds = orderedEventFlowIds(session.songIds, songIds)
      if (orderedIds.length !== songIds.length) throw new Error('Event Flow can only contain songs assigned to the selected event.')
      if (supabaseConfigured) {
        await persistEventFlow(sessionId, orderedIds)
        await refreshShared()
      } else {
        setEventFlowStartingChords((current) => reconcileWorshipFlowStartingChords(current, sessionId, eventFlows[sessionId] ?? [], orderedIds))
        setEventFlows((current) => ({ ...current, [sessionId]: orderedIds }))
      }
      setError('')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save Event Flow.'
      console.error('Unable to save Event Flow', { sessionId, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }
  const updateContextStartingChord = async (context: 'sunday' | 'private-session', contextId: string, songId: string, startingChord: string | null) => {
    try {
      if (!isOwner) throw new Error('Only the owner can set a Scale.')
      const assignment = context === 'sunday'
        ? setlists.find((item) => item.id === contextId)
        : privateSessions.find((item) => item.id === contextId)
      if (!assignment?.songIds.includes(songId)) throw new Error('This song is no longer assigned to the selected schedule or event.')
      if (supabaseConfigured) {
        if (context === 'sunday') await setSundaySongStartingChord(contextId, songId, startingChord)
        else await setEventSongStartingChord(contextId, songId, startingChord)
        const snapshot = await refreshShared()
        const savedChord = context === 'sunday'
          ? snapshot.setlists.find((item) => item.id === contextId)?.startingChordOverrides?.[songId] ?? null
          : snapshot.privateSessions.find((item) => item.id === contextId)?.startingChordOverrides?.[songId] ?? null
        if (savedChord !== startingChord) throw new Error('The Scale was saved but could not be verified.')
      } else {
        const updateOverrides = (overrides: Record<string, string> | undefined) => {
          const next = { ...overrides }
          if (startingChord) next[songId] = startingChord
          else delete next[songId]
          return next
        }
        if (context === 'sunday') {
          setSetlists((current) => current.map((item) => item.id === contextId ? { ...item, startingChordOverrides: updateOverrides(item.startingChordOverrides) } : item))
        } else {
          setPrivateSessions((current) => current.map((item) => item.id === contextId ? { ...item, startingChordOverrides: updateOverrides(item.startingChordOverrides) } : item))
        }
      }
      setError('')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save the Scale.'
      console.error('Unable to save assignment Scale', { context, contextId, songId, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }
  const updateFlowStartingChord = async (context: 'worship' | 'event', flowId: string, occurrenceIndex: number, songId: string, startingChord: string | null) => {
    try {
      if (!isOwner) throw new Error('Only the owner can set a Flow Scale.')
      const flowIds = context === 'worship' ? worshipFlows[flowId] : eventFlows[flowId]
      if (flowIds?.[occurrenceIndex] !== songId) throw new Error('This song copy is no longer in the selected Flow.')
      if (supabaseConfigured) {
        if (context === 'worship') await setWorshipFlowSongStartingChord(flowId, occurrenceIndex, songId, startingChord)
        else await setEventFlowSongStartingChord(flowId, occurrenceIndex, songId, startingChord)
        const snapshot = await refreshShared()
        const savedChord = context === 'worship'
          ? snapshot.worshipFlowStartingChords[flowId]?.[String(occurrenceIndex)] ?? null
          : snapshot.eventFlowStartingChords[flowId]?.[String(occurrenceIndex)] ?? null
        if (savedChord !== startingChord) throw new Error('The Flow Scale was saved but could not be verified.')
      } else {
        const updatePreferences = (preferences: WorshipFlowStartingChordPreferences) => startingChord
          ? setWorshipFlowStartingChord(preferences, flowId, occurrenceIndex, startingChord)
          : resetWorshipFlowStartingChord(preferences, flowId, occurrenceIndex)
        if (context === 'worship') setWorshipFlowStartingChords(updatePreferences)
        else setEventFlowStartingChords(updatePreferences)
      }
      setError('')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save the Flow Scale.'
      console.error('Unable to save Flow Scale', { context, flowId, occurrenceIndex, songId, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }
  const updateContextCapo = async (context: 'sunday' | 'private-session', contextId: string, songId: string, capo: number | null) => {
    try {
      if (!isOwner) throw new Error('Only the owner can set a capo.')
      if (capo !== null && (!Number.isInteger(capo) || capo < 1 || capo > 12)) throw new Error('Choose a capo fret from 1 to 12, or clear the setting.')
      const assignment = context === 'sunday'
        ? setlists.find((item) => item.id === contextId)
        : privateSessions.find((item) => item.id === contextId)
      if (!assignment?.songIds.includes(songId)) throw new Error('This song is no longer assigned to the selected schedule or event.')
      if (supabaseConfigured) {
        if (context === 'sunday') await setSundaySongCapo(contextId, songId, capo)
        else await setEventSongCapo(contextId, songId, capo)
        const snapshot = await refreshShared()
        const savedCapo = context === 'sunday'
          ? snapshot.setlists.find((item) => item.id === contextId)?.capoOverrides?.[songId] ?? null
          : snapshot.privateSessions.find((item) => item.id === contextId)?.capoOverrides?.[songId] ?? null
        if (savedCapo !== capo) throw new Error('The capo was saved but could not be verified.')
      } else {
        const updateOverrides = (overrides: Record<string, number> | undefined) => {
          const next = { ...overrides }
          if (capo !== null) next[songId] = capo
          else delete next[songId]
          return next
        }
        if (context === 'sunday') {
          setSetlists((current) => current.map((item) => item.id === contextId ? { ...item, capoOverrides: updateOverrides(item.capoOverrides) } : item))
        } else {
          setPrivateSessions((current) => current.map((item) => item.id === contextId ? { ...item, capoOverrides: updateOverrides(item.capoOverrides) } : item))
        }
      }
      setError('')
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Unable to save the capo.'
      console.error('Unable to save assignment capo', { context, contextId, songId, error: saveError })
      setError(message)
      throw saveError instanceof Error ? saveError : new Error(message)
    }
  }
  const removeSunday = async (sundayId: string) => {
    if (supabaseConfigured) {
      await deleteSunday(sundayId)
      await refreshShared()
    } else {
      setSetlists((current) => current.filter((item) => item.id !== sundayId))
      setWorshipFlows((current) => {
        const next = { ...current }
        delete next[sundayId]
        return next
      })
    }
  }
  const createSetlist = async () => {
    const date = nextUnusedSundayIso(setlists.map((item) => item.date), upcomingSundayIso())
    await updateSetlist({ id: '', name: formatSundayTitle(date), date, description: '', songIds: [] })
  }
  const duplicateSetlist = async (previous: Setlist) => {
    const date = nextUnusedSundayIso(setlists.map((item) => item.date), upcomingSundayIso())
    return updateSetlist({ ...previous, id: '', name: formatSundayTitle(date), date })
  }
  const savePrivateSession = async (session: PrivateSession) => {
    const normalized = { ...session, name: session.name.trim() || 'Event', isPublic: Boolean(session.isPublic) }
    const current = pendingEventAssignments.current.get(normalized.id)?.latest ?? privateSessions.find((item) => item.id === normalized.id)
    if (supabaseConfigured && isUuid(normalized.id) && current && current.name === normalized.name && current.date === normalized.date && current.description === normalized.description && current.isPublic === normalized.isPublic) {
      return updateEventAssignmentOptimistically(normalized, current)
    }
    const next = supabaseConfigured ? await upsertPrivateSession(normalized) : { ...normalized, id: normalized.id || crypto.randomUUID() }
    if (supabaseConfigured) {
      const snapshot = await refreshShared()
      const confirmed = snapshot.privateSessions.find((item) => item.id === next.id)
      if (!confirmed) throw new Error('Event was saved but could not be loaded from the database.')
      if (confirmed.isPublic !== normalized.isPublic) throw new Error('Event visibility was saved but could not be verified.')
      setError('')
      return confirmed
    }
    setPrivateSessions((current) => {
      const index = current.findIndex((item) => item.id === normalized.id || item.id === next.id)
      if (index < 0) return [...current, next]
      const updated = [...current]
      updated[index] = next
      return updated
    })
    setEventFlows((current) => {
      const nextFlows = { ...current, [next.id]: orderedEventFlowIds(next.songIds, current[next.id] ?? current[normalized.id] ?? []) }
      if (normalized.id && normalized.id !== next.id) delete nextFlows[normalized.id]
      return nextFlows
    })
    const previousFlowId = eventFlows[next.id] ? next.id : normalized.id
    const previousFlowIds = eventFlows[previousFlowId] ?? []
    setEventFlowStartingChords((current) => reconcileWorshipFlowStartingChords(current, next.id, previousFlowIds, orderedEventFlowIds(next.songIds, previousFlowIds), previousFlowId))
    return next
  }
  const signOut = async () => { await supabase?.auth.signOut(); setRole('user'); navigate('/') }

  const shouldShowGlobalLoading = (authLoading || dataLoading) && location.pathname !== '/owner'

  if (shouldShowGlobalLoading) {
    return (
      <div className="initial-loading-screen" role="status" aria-label="Loading Worship Guitar">
        <div className="initial-loading-logo">
          <img src="/branding/worship-guitar-logo.png" alt="" />
        </div>
        <div className="initial-loading-name">Worship <strong>Guitar</strong></div>
      </div>
    )
  }

  const publicNav = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/songs', label: 'Songs', icon: BookOpen },
    { to: '/sunday', label: 'Sunday', icon: CalendarDays },
    ...(canViewEvents ? [{ to: '/private-session', label: 'Events', icon: CalendarDays }] : []),
    { to: '/settings', label: 'Settings', icon: SettingsIcon },
  ]
  return (
    <div className={`app${location.pathname === '/worship-flow' ? ' app-worship-flow' : ''}${location.pathname === '/event-flow' ? ' app-event-flow' : ''}`}>
      <Sidebar items={publicNav} isOwner={isOwner} onSignOut={signOut} />
      <PwaInstallAnnouncement isOwner={isOwner} />
      <main ref={mainRef} className="main">
        {error && <div className="app-error" role="alert">{error}</div>}
        <Routes>
          <Route path="/" element={<HomePage songs={songs} setlists={setlists} privateSessions={privateSessions} onCreateSong={createSong} isOwner={isOwner} />} />
          <Route path="/songs" element={<SongLibrary songs={songs} onCreate={createSong} onDuplicate={duplicateSong} onDelete={deleteSong} isOwner={isOwner} />} />
          <Route path="/songs/new" element={isOwner ? <SongEditor key="new-song" songs={songs} onSave={saveSong} onDelete={deleteSong} /> : <ReadOnlyPage />} />
          <Route path="/songs/:songId/edit" element={isOwner ? <SongEditor key={`${location.pathname}`} songs={songs} onSave={saveSong} onDelete={deleteSong} /> : <ReadOnlyPage />} />
          <Route path="/songs/:songId" element={<SongPage key={location.pathname + location.search} songs={songs} setlists={setlists} privateSessions={privateSessions} settings={settings} isOwner={isOwner} onSetStartingChord={updateContextStartingChord} onSetCapo={updateContextCapo} />} />
          <Route path="/sunday" element={<SundayPageV5 songs={songs} setlists={setlists} settings={settings} onCreate={createSetlist} onUpdate={updateSetlist} onDuplicate={duplicateSetlist} onDelete={removeSunday} isOwner={isOwner} />} />
          <Route path="/worship-flow" element={<WorshipFlowPage songs={songs} setlists={setlists} worshipFlows={worshipFlows} startingChords={worshipFlowStartingChords} capoOverrides={worshipFlowCapos} onStartingChordChange={(sundayId, occurrenceIndex, songId, key) => { void updateFlowStartingChord('worship', sundayId, occurrenceIndex, songId, key).catch(() => undefined) }} onStartingChordReset={(sundayId, occurrenceIndex, songId) => { void updateFlowStartingChord('worship', sundayId, occurrenceIndex, songId, null).catch(() => undefined) }} settings={settings} fontScale={worshipFlowFontScale} onFontScale={setWorshipFlowFontScale} isOwner={isOwner} onSaveFlow={updateWorshipFlow} />} />
          <Route path="/event-flow" element={canViewEvents ? <EventFlowPage key={location.search} songs={songs} sessions={privateSessions} eventFlows={eventFlows} startingChords={eventFlowStartingChords} capoOverrides={eventFlowCapos} onStartingChordChange={(sessionId, occurrenceIndex, songId, key) => { void updateFlowStartingChord('event', sessionId, occurrenceIndex, songId, key).catch(() => undefined) }} onStartingChordReset={(sessionId, occurrenceIndex, songId) => { void updateFlowStartingChord('event', sessionId, occurrenceIndex, songId, null).catch(() => undefined) }} settings={settings} fontScale={eventFlowFontScale} onFontScale={setEventFlowFontScale} isOwner={isOwner} onSaveFlow={updateEventFlow} /> : <Navigate to="/" replace />} />
          <Route path="/private-session" element={canViewEvents ? <PrivateSessionPage songs={songs} sessions={privateSessions} isOwner={isOwner} uniqueEventDates={supabaseConfigured} selectedEventId={selectedEventId} onSelectedEventIdChange={setSelectedEventId} onCreate={savePrivateSession} onUpdate={savePrivateSession} onDelete={async (sessionId) => { if (supabaseConfigured) { await deletePrivateSession(sessionId); await refreshShared() } else { setPrivateSessions((current) => current.filter((item) => item.id !== sessionId)); setEventFlows((current) => { const next = { ...current }; delete next[sessionId]; return next }); setEventFlowStartingChords((current) => { const next = { ...current }; delete next[sessionId]; return next }) } }} /> : <Navigate to="/" replace />} />
          <Route path="/settings" element={<SettingsPageV5 settings={settings} onSettings={setSettings} />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/owner" element={<OwnerLogin />} />
          <Route path="*" element={<HomePage songs={songs} setlists={setlists} privateSessions={privateSessions} onCreateSong={createSong} isOwner={isOwner} />} />
        </Routes>
      </main>
    </div>
  )
}

function OwnerLogin() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const navigate = useNavigate()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) { setMessage('Supabase is not configured yet.'); return }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setMessage(error.message)
    else navigate('/')
  }
  return <div className="page auth-page"><div className="auth-shell"><div className="eyebrow">Owner access</div><h1>Sign in</h1><p className="auth-subtitle">Manage songs, Sunday schedules, and Events.</p><form className="auth-form" onSubmit={submit}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label><button className="primary-button" type="submit"><LogIn size={16} />Sign in</button>{message && <p className="auth-error" role="alert">{message}</p>}</form></div></div>
}

function ReadOnlyPage() { return <div className="page"><h1>Owner access required</h1><p>This management screen is available only to the owner account.</p></div> }

function Sidebar({ items, isOwner, onSignOut }: { items: { to: string; label: string; icon: typeof Home }[]; isOwner: boolean; onSignOut: () => void }) {
  const location = useLocation()
  const context = new URLSearchParams(location.search).get('context')
  const contextualRoute = context === 'private-session' ? '/private-session' : context === 'sunday' ? '/sunday' : '/songs'
  const contextualSong = location.pathname.startsWith('/songs/')
  return <aside className="sidebar"><Link to="/" className="brand"><BrandLogo variant="full" size={36} /></Link><div className="eyebrow nav-label">Navigation</div><nav className={items.length > 4 ? 'sidebar-nav-five' : 'sidebar-nav-four'} aria-label="Primary navigation">{items.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => ((contextualSong ? to === contextualRoute : isActive) ? 'nav-item active' : 'nav-item')} aria-label={label}><Icon size={18} />{label}</NavLink>)}</nav><div className="sidebar-account">{isOwner ? <button className="text-button" aria-label="Sign out" onClick={onSignOut}><LogOut size={15} />Sign out</button> : <Link className="text-button" to="/owner" aria-label="Owner sign in"><LogIn size={15} />Owner sign in</Link>}</div></aside>
}
