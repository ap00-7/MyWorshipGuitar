import type { PrivateSession, Setlist, Song, SundaySections } from './data'
import { normalizeSong } from './data'
import { isSundayIso, sortSongsByTitle, toIsoDate } from './music'
import { supabase } from './supabaseClient'

export type SharedSnapshot = {
  songs: Song[]
  setlists: Setlist[]
  privateSessions: PrivateSession[]
  worshipFlows: Record<string, string[]>
  eventFlows: Record<string, string[]>
  worshipFlowStartingChords: Record<string, Record<string, string>>
  eventFlowStartingChords: Record<string, Record<string, string>>
}

type DbSong = {
  id: string
  title: string
  original_key: string
  current_key: string
  capo: number
  guitar2_capo?: number
  guitar2_customized?: boolean
  bpm: number
  favorite: boolean
  tags: string[]
  notes: string
  youtube_url?: string | null
  chord_image_path: string | null
  created_at: string
  sections: Array<{ id: string; name: string; chord_text: string; guitar2_chord_text?: string; note: string | null; position?: number }>
}

type DbSunday = {
  id: string
  name: string
  service_date: string
  description: string
  service_sections?: SundaySections | null
  sunday_songs: Array<{ position: number; section_key?: string | null; song_id: string; starting_chord_override: string | null; capo_override: number | null }>
}

type DbPrivateSession = {
  id: string
  name: string
  session_date: string
  description: string
  is_public: boolean
}

type DbPrivateSessionSong = {
  private_session_id: string
  song_id: string
  position: number
  starting_chord_override: string | null
  capo_override?: number | null
}

type DbWorshipFlowSong = {
  sunday_id: string
  song_id: string
  position: number
  starting_chord_override?: string | null
}

type DbEventFlowSong = {
  private_session_id: string
  song_id: string
  position: number
  starting_chord_override?: string | null
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SONG_SELECT_WITH_GUITAR2_YOUTUBE = 'id,title,original_key,current_key,capo,guitar2_capo,guitar2_customized,bpm,favorite,tags,notes,youtube_url,chord_image_path,created_at,sections:song_sections(id,name,chord_text,guitar2_chord_text,note,position)'
const SONG_SELECT_BASE_YOUTUBE = 'id,title,original_key,current_key,capo,bpm,favorite,tags,notes,youtube_url,chord_image_path,created_at,sections:song_sections(id,name,chord_text,note,position)'
const SONG_SELECT_WITH_GUITAR2 = 'id,title,original_key,current_key,capo,guitar2_capo,guitar2_customized,bpm,favorite,tags,notes,chord_image_path,created_at,sections:song_sections(id,name,chord_text,guitar2_chord_text,note,position)'
const SONG_SELECT_BASE = 'id,title,original_key,current_key,capo,bpm,favorite,tags,notes,chord_image_path,created_at,sections:song_sections(id,name,chord_text,note,position)'

export function isUuid(value: string | undefined | null): value is string {
  return Boolean(value && UUID_PATTERN.test(value))
}

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
  return supabase
}

function toError(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error
  if (error && typeof error === 'object') {
    const record = error as { message?: string; details?: string; hint?: string; code?: string }
    const message = [record.message, record.details, record.hint, record.code].filter(Boolean).join(' — ')
    if (message) return new Error(message)
  }
  return new Error(fallback)
}

function throwIfError(error: unknown, fallback: string) {
  if (error) throw toError(error, fallback)
}

function isMissingGuitar2Column(error: unknown) {
  const text = JSON.stringify(error).toLowerCase()
  return text.includes('guitar2') || text.includes('42703')
}

function isMissingYoutubeColumn(error: unknown) {
  return JSON.stringify(error).toLowerCase().includes('youtube_url')
}

function isMissingCapoOverrideColumn(error: unknown) {
  return JSON.stringify(error).toLowerCase().includes('capo_override')
}

function isMissingStartingChordOverrideColumn(error: unknown) {
  return JSON.stringify(error).toLowerCase().includes('starting_chord_override')
}

function isMissingSundaySectionColumns(error: unknown) {
  const text = JSON.stringify(error).toLowerCase()
  return text.includes('service_sections') || text.includes('section_key')
}

function isMissingTable(error: unknown, tableName: string) {
  if (!error || typeof error !== 'object') return false
  const record = error as { code?: unknown; message?: unknown; details?: unknown }
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : ''
  const text = `${String(record.message ?? '')} ${String(record.details ?? '')}`.toLowerCase()
  return (code === '42p01' || code === 'pgrst205') && text.includes(tableName.toLowerCase())
}

function mapDbSong(song: DbSong): Song {
  const client = requireSupabase()
  return normalizeSong({
    id: song.id,
    title: song.title,
    key: song.original_key,
    currentKey: song.current_key,
    capo: song.capo,
    guitar2Capo: song.guitar2_capo ?? 0,
    guitar2Customized: Boolean(song.guitar2_customized),
    bpm: song.bpm,
    favorite: song.favorite,
    tags: song.tags ?? [],
    notes: song.notes,
    youtubeUrl: song.youtube_url ?? '',
    chordImage: song.chord_image_path ? { name: song.chord_image_path, dataUrl: client.storage.from('chord-images').getPublicUrl(song.chord_image_path).data.publicUrl } : undefined,
    createdAt: song.created_at,
    sections: (song.sections ?? [])
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((section) => ({
        id: section.id,
        name: section.name,
        chordText: section.chord_text,
        guitar2ChordText: section.guitar2_chord_text ?? '',
        note: section.note ?? undefined,
      })),
  })
}

async function selectSongById(songId: string) {
  const client = requireSupabase()
  const selections = [SONG_SELECT_WITH_GUITAR2_YOUTUBE, SONG_SELECT_BASE_YOUTUBE, SONG_SELECT_WITH_GUITAR2, SONG_SELECT_BASE]
  for (const selection of selections) {
    const result = await client.from('songs').select(selection).eq('id', songId).single()
    if (!result.error && result.data) return result.data as unknown as DbSong
    if (result.error && !isMissingGuitar2Column(result.error) && !isMissingYoutubeColumn(result.error)) {
      throwIfError(result.error, 'Song was saved but could not be reloaded.')
    }
  }
  throw new Error('Song was saved but could not be reloaded.')
}

export async function loadSharedSnapshot(): Promise<SharedSnapshot> {
  const client = requireSupabase()
  const [sundayWithCapoResult, worshipFlowResult, eventFlowResult] = await Promise.all([
    client.from('sundays').select('id,name,service_date,description,service_sections,sunday_songs(song_id,position,section_key,starting_chord_override,capo_override)').order('service_date', { ascending: false }),
    client.from('worship_flow_songs').select('sunday_id,song_id,position').order('position'),
    client.from('event_flow_songs').select('private_session_id,song_id,position').order('position'),
  ])
  const sundaysResult = sundayWithCapoResult.error && (isMissingCapoOverrideColumn(sundayWithCapoResult.error) || isMissingSundaySectionColumns(sundayWithCapoResult.error))
    ? await client.from('sundays').select('id,name,service_date,description,sunday_songs(song_id,position,starting_chord_override)').order('service_date', { ascending: false })
    : sundayWithCapoResult
  throwIfError(sundaysResult.error, 'Unable to load Sunday schedule.')
  throwIfError(worshipFlowResult.error, 'Unable to load Worship Flow. Apply the approved Worship Flow database migration.')
  throwIfError(eventFlowResult.error, 'Unable to load Event Flow. Apply the approved Event Flow database migration.')
  const [worshipFlowOccurrencesWithChords, eventFlowOccurrencesWithChords] = await Promise.all([
    client.from('worship_flow_song_occurrences').select('sunday_id,song_id,position,starting_chord_override').order('position'),
    client.from('event_flow_song_occurrences').select('private_session_id,song_id,position,starting_chord_override').order('position'),
  ])
  const [worshipFlowOccurrencesResult, eventFlowOccurrencesResult] = await Promise.all([
    worshipFlowOccurrencesWithChords.error && isMissingStartingChordOverrideColumn(worshipFlowOccurrencesWithChords.error)
      ? client.from('worship_flow_song_occurrences').select('sunday_id,song_id,position').order('position')
      : worshipFlowOccurrencesWithChords,
    eventFlowOccurrencesWithChords.error && isMissingStartingChordOverrideColumn(eventFlowOccurrencesWithChords.error)
      ? client.from('event_flow_song_occurrences').select('private_session_id,song_id,position').order('position')
      : eventFlowOccurrencesWithChords,
  ])
  if (worshipFlowOccurrencesResult.error && !isMissingTable(worshipFlowOccurrencesResult.error, 'worship_flow_song_occurrences')) {
    throwIfError(worshipFlowOccurrencesResult.error, 'Unable to load Worship Flow song order.')
  }
  if (eventFlowOccurrencesResult.error && !isMissingTable(eventFlowOccurrencesResult.error, 'event_flow_song_occurrences')) {
    throwIfError(eventFlowOccurrencesResult.error, 'Unable to load Event Flow song order.')
  }
  const worshipFlowRows = worshipFlowOccurrencesResult.error
    ? (worshipFlowResult.data ?? []) as DbWorshipFlowSong[]
    : (worshipFlowOccurrencesResult.data ?? []) as DbWorshipFlowSong[]
  const eventFlowRows = eventFlowOccurrencesResult.error
    ? (eventFlowResult.data ?? []) as DbEventFlowSong[]
    : (eventFlowOccurrencesResult.data ?? []) as DbEventFlowSong[]

  let privateSessions: PrivateSession[] = []
  try {
    const privateSessionsResult = await client.from('private_sessions').select('id,name,session_date,description,is_public').order('session_date', { ascending: false })
    if (privateSessionsResult.error) {
      if (!isMissingTable(privateSessionsResult.error, 'private_sessions')) throwIfError(privateSessionsResult.error, 'Unable to load Events.')
    } else {
      const dbSessions = (privateSessionsResult.data ?? []) as unknown as DbPrivateSession[]
      let dbSessionSongs: DbPrivateSessionSong[] = []
      if (dbSessions.length) {
        const sessionIds = dbSessions.map((session) => session.id)
        const sessionSongSelections = [
          'private_session_id,song_id,position,starting_chord_override,capo_override',
          'private_session_id,song_id,position,starting_chord_override',
          'private_session_id,song_id,position,capo_override',
          'private_session_id,song_id,position',
        ]
        let sessionSongsResult: { data: unknown; error: unknown } | undefined
        for (const selection of sessionSongSelections) {
          const result = await client.from('private_session_songs')
            .select(selection)
            .in('private_session_id', sessionIds)
            .order('position')
          if (!result.error) {
            sessionSongsResult = result as unknown as { data: unknown; error: unknown }
            break
          }
          if (!isMissingCapoOverrideColumn(result.error) && !isMissingStartingChordOverrideColumn(result.error)) {
            sessionSongsResult = result as unknown as { data: unknown; error: unknown }
            break
          }
        }
        if (!sessionSongsResult) throw new Error('Unable to load event songs.')
        if (sessionSongsResult.error) {
          if (!isMissingTable(sessionSongsResult.error, 'private_session_songs')) throwIfError(sessionSongsResult.error, 'Unable to load event songs.')
        } else {
          dbSessionSongs = (sessionSongsResult.data ?? []) as unknown as DbPrivateSessionSong[]
        }

      }

      privateSessions = dbSessions.map((session) => {
        const assignedSongs = dbSessionSongs.filter((item) => item.private_session_id === session.id).sort((a, b) => a.position - b.position)
        return {
          id: session.id,
          name: session.name,
          date: session.session_date,
          description: session.description,
          isPublic: Boolean(session.is_public),
          songIds: assignedSongs.map((item) => item.song_id),
          startingChordOverrides: Object.fromEntries(assignedSongs.filter((item) => item.starting_chord_override).map((item) => [item.song_id, item.starting_chord_override as string])),
          capoOverrides: Object.fromEntries(assignedSongs.filter((item) => item.capo_override != null).map((item) => [item.song_id, item.capo_override as number])),
        }
      })
    }
  } catch (privateSessionError) {
    if (!isMissingTable(privateSessionError, 'private_sessions')) throw privateSessionError
  }

  const selections = [SONG_SELECT_WITH_GUITAR2_YOUTUBE, SONG_SELECT_BASE_YOUTUBE, SONG_SELECT_WITH_GUITAR2, SONG_SELECT_BASE]
  let songsResult: { data: unknown; error: unknown } | undefined
  for (const selection of selections) {
    const result = await client.from('songs').select(selection).order('updated_at', { ascending: false })
    if (!result.error) {
      songsResult = result as unknown as { data: unknown; error: unknown }
      break
    }
    if (!isMissingGuitar2Column(result.error) && !isMissingYoutubeColumn(result.error)) throwIfError(result.error, 'Unable to load songs.')
  }
  if (!songsResult) throw new Error('Unable to load songs.')
  throwIfError(songsResult.error, 'Unable to load songs.')

  const songs = sortSongsByTitle(((songsResult.data ?? []) as unknown as DbSong[]).map(mapDbSong))
  const setlists = ((sundaysResult.data ?? []) as unknown as DbSunday[]).map((sunday) => {
    const assigned = (sunday.sunday_songs ?? []).sort((a, b) => a.position - b.position)
    const sectionKeys = ['worship', 'message', 'communion', 'contribution', 'closing'] as const
    const storedSections = sunday.service_sections
    const sundaySections = Object.fromEntries(sectionKeys.map((key) => {
      const enabled = storedSections?.[key]?.enabled ?? (key === 'worship')
      const songIds = storedSections?.[key]?.songIds ?? (key === 'worship' ? assigned.filter((item) => !item.section_key || item.section_key === 'worship').map((item) => item.song_id) : [])
      return [key, { enabled, songIds }]
    })) as SundaySections
    return {
      id: sunday.id,
      name: sunday.name,
      date: sunday.service_date,
      description: sunday.description,
      songIds: sectionKeys.flatMap((key) => sundaySections[key].enabled ? sundaySections[key].songIds : []),
      sundaySections,
      startingChordOverrides: Object.fromEntries(assigned.filter((item) => item.starting_chord_override).map((item) => [item.song_id, item.starting_chord_override as string])),
      capoOverrides: Object.fromEntries(assigned.filter((item) => item.capo_override != null).map((item) => [item.song_id, item.capo_override as number])),
    }
  })
  const worshipFlows: Record<string, string[]> = {}
  const worshipFlowStartingChords: Record<string, Record<string, string>> = {}
  for (const item of worshipFlowRows) {
    const occurrenceIndex = (worshipFlows[item.sunday_id] ??= []).length
    worshipFlows[item.sunday_id].push(item.song_id)
    if (item.starting_chord_override) (worshipFlowStartingChords[item.sunday_id] ??= {})[String(occurrenceIndex)] = item.starting_chord_override
  }
  const eventFlows: Record<string, string[]> = {}
  const eventFlowStartingChords: Record<string, Record<string, string>> = {}
  for (const item of eventFlowRows) {
    const occurrenceIndex = (eventFlows[item.private_session_id] ??= []).length
    eventFlows[item.private_session_id].push(item.song_id)
    if (item.starting_chord_override) (eventFlowStartingChords[item.private_session_id] ??= {})[String(occurrenceIndex)] = item.starting_chord_override
  }
  return { songs, setlists, privateSessions, worshipFlows, eventFlows, worshipFlowStartingChords, eventFlowStartingChords }
}

export async function setWorshipFlowSongStartingChord(sundayId: string, position: number, songId: string, startingChord: string | null) {
  const client = requireSupabase()
  const { error } = await client.rpc('set_worship_flow_song_starting_chord', {
    p_sunday_id: sundayId,
    p_occurrence_index: position,
    p_song_id: songId,
    p_starting_chord_override: startingChord,
  })
  throwIfError(error, 'Unable to save the Worship Flow starting chord.')
}

export async function setEventFlowSongStartingChord(sessionId: string, position: number, songId: string, startingChord: string | null) {
  const client = requireSupabase()
  const { error } = await client.rpc('set_event_flow_song_starting_chord', {
    p_private_session_id: sessionId,
    p_occurrence_index: position,
    p_song_id: songId,
    p_starting_chord_override: startingChord,
  })
  throwIfError(error, 'Unable to save the Event Flow starting chord.')
}

export async function setSundaySongStartingChord(sundayId: string, songId: string, startingChord: string | null) {
  const client = requireSupabase()
  const { data, error } = await client.from('sunday_songs')
    .update({ starting_chord_override: startingChord })
    .eq('sunday_id', sundayId)
    .eq('song_id', songId)
    .select('song_id')
    .maybeSingle()
  throwIfError(error, 'Unable to save the Sunday starting chord.')
  if (!data) throw new Error('This song is no longer assigned to the selected Sunday.')
}

export async function setEventSongStartingChord(sessionId: string, songId: string, startingChord: string | null) {
  const client = requireSupabase()
  const { data, error } = await client.from('private_session_songs')
    .update({ starting_chord_override: startingChord })
    .eq('private_session_id', sessionId)
    .eq('song_id', songId)
    .select('song_id')
    .maybeSingle()
  throwIfError(error, 'Unable to save the Event starting chord.')
  if (!data) throw new Error('This song is no longer assigned to the selected Event.')
}

export async function setSundaySongCapo(sundayId: string, songId: string, capo: number | null) {
  const client = requireSupabase()
  const { data, error } = await client.from('sunday_songs')
    .update({ capo_override: capo })
    .eq('sunday_id', sundayId)
    .eq('song_id', songId)
    .select('song_id')
    .maybeSingle()
  throwIfError(error, 'Unable to save the Sunday capo.')
  if (!data) throw new Error('This song is no longer assigned to the selected Sunday.')
}

export async function setEventSongCapo(sessionId: string, songId: string, capo: number | null) {
  const client = requireSupabase()
  const { data, error } = await client.from('private_session_songs')
    .update({ capo_override: capo })
    .eq('private_session_id', sessionId)
    .eq('song_id', songId)
    .select('song_id')
    .maybeSingle()
  throwIfError(error, 'Unable to save the Event capo.')
  if (!data) throw new Error('This song is no longer assigned to the selected Event.')
}

async function saveChordImage(songId: string, dataUrl: string) {
  const client = requireSupabase()
  const imagePath = `songs/${songId}`
  const response = await fetch(dataUrl)
  const imageBlob = await response.blob()
  const { error: uploadError } = await client.storage.from('chord-images').upload(imagePath, imageBlob, { upsert: true, contentType: imageBlob.type || 'image/jpeg' })
  throwIfError(uploadError, 'Unable to upload chord image.')
  const { error: pathError } = await client.from('songs').update({ chord_image_path: imagePath }).eq('id', songId)
  throwIfError(pathError, 'Unable to save chord image path.')
  return imagePath
}

async function removeChordImage(songId: string, imagePath: string | null) {
  if (!imagePath) return
  const client = requireSupabase()
  const { error: removeError } = await client.storage.from('chord-images').remove([imagePath])
  throwIfError(removeError, 'Unable to delete chord image.')
  const { error: pathError } = await client.from('songs').update({ chord_image_path: null }).eq('id', songId)
  throwIfError(pathError, 'Unable to clear chord image path.')
}

function songUsesGuitar2(song: Song) {
  return song.guitar2Customized || song.guitar2Capo > 0 || song.sections.some((section) => Boolean(section.guitar2ChordText?.trim()))
}

async function replaceSections(songId: string, song: Song) {
  const client = requireSupabase()
  const { error: deleteError } = await client.from('song_sections').delete().eq('song_id', songId)
  throwIfError(deleteError, 'Unable to replace song sections.')

  if (!song.sections.length) return

  const withGuitar2 = song.sections.map((section, position) => ({
    song_id: songId,
    name: section.name,
    chord_text: section.chordText,
    guitar2_chord_text: section.guitar2ChordText ?? '',
    note: section.note ?? null,
    position,
  }))
  const { error: sectionError } = await client.from('song_sections').insert(withGuitar2)
  if (!sectionError) return
  if (!isMissingGuitar2Column(sectionError)) throwIfError(sectionError, 'Unable to save song sections.')
  if (songUsesGuitar2(song)) {
    throw new Error('Guitar 2 chords need the guitar2_chord_text column. Run the latest supabase/schema.sql in the Supabase SQL editor.')
  }

  const { error: fallbackError } = await client.from('song_sections').insert(withGuitar2.map(({ guitar2_chord_text: _ignored, ...section }) => section))
  throwIfError(fallbackError, 'Unable to save song sections.')
}

export async function upsertSharedSong(song: Song): Promise<Song> {
  const client = requireSupabase()
  const existingId = isUuid(song.id) ? song.id : undefined
  const songFields = {
    title: song.title,
    original_key: song.key,
    current_key: song.key,
    capo: song.capo,
    guitar2_capo: song.guitar2Capo,
    guitar2_customized: song.guitar2Customized,
    bpm: song.bpm,
    favorite: song.favorite,
    tags: song.tags,
    notes: song.notes,
    youtube_url: song.youtubeUrl || null,
  }
  const songFieldsBase = {
    title: song.title,
    original_key: song.key,
    current_key: song.key,
    capo: song.capo,
    bpm: song.bpm,
    favorite: song.favorite,
    tags: song.tags,
    notes: song.notes,
  }
  const { youtube_url: _youtubeUrl, ...songFieldsWithoutYoutube } = songFields

  async function writeSong(fields: Record<string, unknown>) {
    if (existingId) {
      const { data: current, error: currentError } = await client.from('songs').select('id, chord_image_path').eq('id', existingId).maybeSingle()
      throwIfError(currentError, 'Unable to load song before save.')
      if (current?.id) {
        const { data, error: songError } = await client.from('songs').update(fields).eq('id', existingId).select('id, chord_image_path').single()
        return { data, error: songError, existingImagePath: current.chord_image_path as string | null }
      }
      const { data, error: songError } = await client.from('songs').insert({ id: existingId, ...fields }).select('id').single()
      return { data, error: songError, existingImagePath: null }
    }
    const { data, error: songError } = await client.from('songs').insert(fields).select('id').single()
    return { data, error: songError, existingImagePath: null }
  }

  let result = await writeSong(songFields)
  if (result.error && isMissingYoutubeColumn(result.error)) {
    if (song.youtubeUrl) throw new Error('YouTube links need the youtube_url column. Run the additive migration in supabase/schema.sql.')
    result = await writeSong(songFieldsWithoutYoutube)
  }
  if (result.error && isMissingGuitar2Column(result.error)) {
    if (songUsesGuitar2(song)) {
      throw new Error('Guitar 2 data needs the guitar2_capo column. Run the latest supabase/schema.sql in the Supabase SQL editor.')
    }
    result = await writeSong(song.youtubeUrl ? songFields : songFieldsWithoutYoutube)
  }
  throwIfError(result.error, existingId ? 'Unable to update song.' : 'Unable to save song.')
  if (!result.data?.id) throw new Error('Song save did not return a database id.')

  const savedId = result.data.id as string
  let existingImagePath = result.existingImagePath
  const isNewDataUrl = Boolean(song.chordImage?.dataUrl?.startsWith('data:'))
  if (isNewDataUrl && song.chordImage?.dataUrl) {
    existingImagePath = await saveChordImage(savedId, song.chordImage.dataUrl)
  } else if (!song.chordImage && existingImagePath) {
    await removeChordImage(savedId, existingImagePath)
  }

  await replaceSections(savedId, song)
  return mapDbSong(await selectSongById(savedId))
}

export async function deleteSharedSong(songId: string) {
  const client = requireSupabase()
  const { data: current, error: currentError } = await client.from('songs').select('chord_image_path').eq('id', songId).maybeSingle()
  throwIfError(currentError, 'Unable to load song before delete.')
  if (current?.chord_image_path) {
    const { error: removeError } = await client.storage.from('chord-images').remove([current.chord_image_path])
    throwIfError(removeError, 'Unable to delete chord image.')
  }
  const { error } = await client.from('songs').delete().eq('id', songId)
  throwIfError(error, 'Unable to delete song.')
}

export async function upsertSunday(setlist: Setlist): Promise<Setlist> {
  const client = requireSupabase()
  const date = toIsoDate(setlist.date)
  if (!date || !isSundayIso(date)) throw new Error('Sunday schedules must use a valid Sunday date.')
  const existingId = isUuid(setlist.id) ? setlist.id : undefined
  const sundayFields = {
    name: setlist.name,
    service_date: date,
    description: setlist.description,
    service_sections: setlist.sundaySections ?? null,
  }

  let savedId: string
  if (existingId) {
    const { data: current, error: currentError } = await client.from('sundays').select('id').eq('id', existingId).maybeSingle()
    throwIfError(currentError, 'Unable to load Sunday before save.')
    if (current?.id) {
      const { data, error: sundayError } = await client.from('sundays').update(sundayFields).eq('id', existingId).select('id').single()
      throwIfError(sundayError, 'Unable to update Sunday.')
      if (!data?.id) throw new Error('Sunday update did not return a database id.')
      savedId = data.id
    } else {
      const { data, error: sundayError } = await client.from('sundays').insert({ id: existingId, ...sundayFields }).select('id').single()
      throwIfError(sundayError, 'Unable to save Sunday.')
      if (!data?.id) throw new Error('Sunday save did not return a database id.')
      savedId = data.id
    }
  } else {
    const { data: duplicate, error: duplicateError } = await client.from('sundays').select('id').eq('service_date', date).maybeSingle()
    throwIfError(duplicateError, 'Unable to check for an existing Sunday.')
    if (duplicate?.id) throw new Error('A Sunday schedule already exists for that date.')
    const { data, error: sundayError } = await client.from('sundays').insert(sundayFields).select('id').single()
    throwIfError(sundayError, 'Unable to save Sunday.')
    if (!data?.id) throw new Error('Sunday save did not return a database id.')
    savedId = data.id
  }

  await saveSundaySongs(savedId, setlist.songIds, setlist.sundaySections)

  return { ...setlist, id: savedId, date: sundayFields.service_date }
}

export async function saveSundaySongs(sundayId: string, songIds: string[], sundaySections?: SundaySections) {
  const client = requireSupabase()
  if (sundaySections) {
    const assignments = (['worship', 'message', 'communion', 'contribution', 'closing'] as const).flatMap((sectionKey) =>
      sundaySections[sectionKey].songIds.map((songId, position) => ({ section_key: sectionKey, song_id: songId, position })),
    )
    const { error } = await client.rpc('save_sunday_sections', {
      p_sunday_id: sundayId,
      p_service_sections: sundaySections,
      p_assignments: assignments,
    })
    throwIfError(error, 'Unable to save Sunday sections.')
    return
  }
  const { error } = await client.rpc('save_sunday_songs', {
    p_sunday_id: sundayId,
    p_song_ids: songIds,
  })
  throwIfError(error, 'Unable to save Sunday songs.')
}

export async function saveWorshipFlow(sundayId: string, songIds: string[]) {
  const client = requireSupabase()
  const { error } = await client.rpc('save_worship_flow', {
    p_sunday_id: sundayId,
    p_song_ids: songIds,
  })
  throwIfError(error, 'Unable to save Worship Flow.')
}

export async function saveEventFlow(privateSessionId: string, songIds: string[]) {
  const client = requireSupabase()
  const { error } = await client.rpc('save_event_flow', {
    p_private_session_id: privateSessionId,
    p_song_ids: songIds,
  })
  throwIfError(error, 'Unable to save Event Flow.')
}

export async function savePrivateSessionSongs(privateSessionId: string, songIds: string[]) {
  const client = requireSupabase()
  const { error } = await client.rpc('save_private_session_songs', {
    p_private_session_id: privateSessionId,
    p_song_ids: songIds,
  })
  throwIfError(error, 'Unable to save event songs.')
}

export async function deleteSunday(setlistId: string) {
  const client = requireSupabase()
  const { error } = await client.from('sundays').delete().eq('id', setlistId)
  throwIfError(error, 'Unable to delete Sunday.')
}

export async function upsertPrivateSession(session: PrivateSession): Promise<PrivateSession> {
  const client = requireSupabase()
  const date = toIsoDate(session.date)
  if (!date) throw new Error('Events must use a valid date.')
  const existingId = isUuid(session.id) ? session.id : undefined
  const privateSessionFields = {
    name: session.name || 'Event',
    session_date: date,
    description: session.description || '',
    is_public: session.isPublic,
  }

  try {
    let savedId: string
    if (existingId) {
      const { data: current, error: currentError } = await client.from('private_sessions').select('id').eq('id', existingId).maybeSingle()
      throwIfError(currentError, 'Unable to load event before save.')
      if (current?.id) {
        const { data, error: sessionError } = await client.from('private_sessions').update(privateSessionFields).eq('id', existingId).select('id').single()
        throwIfError(sessionError, 'Unable to update event.')
        if (!data?.id) throw new Error('Event update did not return a database id.')
        savedId = data.id
      } else {
        const { data, error: sessionError } = await client.from('private_sessions').insert({ id: existingId, ...privateSessionFields }).select('id').single()
        throwIfError(sessionError, 'Unable to save event.')
        if (!data?.id) throw new Error('Event save did not return a database id.')
        savedId = data.id
      }
    } else {
      const { data, error: sessionError } = await client.from('private_sessions').insert(privateSessionFields).select('id').single()
      throwIfError(sessionError, 'Unable to save event.')
      if (!data?.id) throw new Error('Event save did not return a database id.')
      savedId = data.id
    }

    await savePrivateSessionSongs(savedId, session.songIds)

    return { ...session, id: savedId, date: privateSessionFields.session_date }
  } catch (error) {
    if (isMissingTable(error, 'private_sessions')) {
      const id = session.id || crypto.randomUUID()
      return { ...session, id, date: privateSessionFields.session_date }
    }
    throw error
  }
}

export async function deletePrivateSession(sessionId: string) {
  const client = requireSupabase()
  try {
    const { error } = await client.from('private_sessions').delete().eq('id', sessionId)
    throwIfError(error, 'Unable to delete event.')
  } catch (error) {
    if (!isMissingTable(error, 'private_sessions')) throw error
  }
}
