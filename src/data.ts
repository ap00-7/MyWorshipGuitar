export type ChordImage = { name: string; dataUrl: string }

export type Section = {
  id: string
  name: string
  chordText: string
  guitar2ChordText?: string
  lines?: string[]
  chordLines?: string[]
  note?: string
}

export type Song = {
  id: string
  title: string
  key: string
  currentKey: string
  capo: number
  guitar2Capo: number
  guitar2Customized: boolean
  bpm: number
  favorite: boolean
  tags: string[]
  notes: string
  youtubeUrl: string
  sections: Section[]
  chordImage?: ChordImage
  lastPlayed?: string
  createdAt?: string
}

const numericCapo = (value: unknown) => {
  const capo = Number(value)
  return Number.isFinite(capo) ? Math.min(12, Math.max(0, capo)) : 0
}

export const normalizeSection = (section: Partial<Section> & { id?: string; name?: string; chordText?: string; lines?: string[]; chordLines?: string[] }): Section => ({
  id: section.id?.trim() || '',
  name: section.name?.trim() ?? '',
  chordText: section.chordText?.trim() ?? (Array.isArray(section.lines) ? section.lines.join('\n') : Array.isArray(section.chordLines) ? section.chordLines.join('\n') : ''),
  guitar2ChordText: section.guitar2ChordText?.trim() ?? '',
  lines: Array.isArray(section.lines) ? section.lines : undefined,
  chordLines: Array.isArray(section.chordLines) ? section.chordLines : undefined,
  note: section.note,
})

export const normalizeSong = (song: Partial<Song> & { id?: string }): Song => ({
  id: song.id?.trim() || '',
  title: song.title?.trim() || 'Untitled song',
  key: song.key || 'C',
  currentKey: song.currentKey || song.key || 'C',
  capo: numericCapo(song.capo),
  guitar2Capo: numericCapo(song.guitar2Capo),
  guitar2Customized: Boolean(song.guitar2Customized),
  bpm: Number(song.bpm) || 72,
  favorite: Boolean(song.favorite),
  tags: Array.isArray(song.tags) ? song.tags : [],
  notes: song.notes || '',
  youtubeUrl: song.youtubeUrl?.trim() || '',
  sections: Array.isArray(song.sections) && song.sections.length > 0 ? song.sections.map(normalizeSection) : [{ id: '', name: 'Verse 1', chordText: 'C G Am F\nC G C', guitar2ChordText: '' }],
  chordImage: song.chordImage,
  lastPlayed: song.lastPlayed,
  createdAt: song.createdAt,
})

export type SundaySectionKey = 'worship' | 'message' | 'communion' | 'contribution' | 'closing'
export type SundaySections = Record<SundaySectionKey, { enabled: boolean; songIds: string[] }>
export type Setlist = { id: string; name: string; date: string; songIds: string[]; description: string; sundaySections?: SundaySections; startingChordOverrides?: Record<string, string>; capoOverrides?: Record<string, number> }
export type PrivateSession = { id: string; name: string; date: string; songIds: string[]; description: string; isPublic: boolean; startingChordOverrides?: Record<string, string>; capoOverrides?: Record<string, number> }

export type Settings = {
  theme: 'light' | 'dark'
  notation: 'sharps' | 'flats' | 'auto'
  fontSize: number
  simplify: boolean
  autoScrollSpeed: number
  chordDisplay?: 'grid' | 'arrow' | 'roman'
  chordSize?: 'small' | 'medium' | 'large' | 'xl'
}

export const demoSongs: Song[] = [
  {
    id: 'grace-forever',
    title: 'Grace Forever',
    key: 'C',
    currentKey: 'C',
    capo: 0,
    guitar2Capo: 0,
    guitar2Customized: false,
    bpm: 74,
    favorite: true,
    tags: ['Sunday', 'Acoustic'],
    notes: 'Start gently and build in the bridge.',
    youtubeUrl: '',
    sections: [
      { id: 'gf-1', name: 'Verse 1', chordText: 'C G Am F\nC G C' },
      { id: 'gf-2', name: 'Chorus', chordText: 'F C G Am\nF C G' },
      { id: 'gf-3', name: 'Bridge', chordText: 'Am F C G\nAm F G C' },
    ],
  },
  {
    id: 'open-heavens',
    title: 'Open Heavens',
    key: 'G',
    currentKey: 'G',
    capo: 0,
    guitar2Capo: 0,
    guitar2Customized: false,
    bpm: 82,
    favorite: false,
    tags: ['Upbeat'],
    notes: 'Open and spacious for the first verse.',
    youtubeUrl: '',
    sections: [
      { id: 'oh-1', name: 'Verse', chordText: 'G D Em C\nG D C' },
      { id: 'oh-2', name: 'Chorus', chordText: 'C G D Em\nC G D C' },
    ],
  },
]

export const defaultSettings: Settings = {
  theme: 'dark',
  notation: 'auto',
  fontSize: 1,
  simplify: false,
  autoScrollSpeed: 1,
  chordDisplay: 'grid',
  chordSize: 'large',
}
