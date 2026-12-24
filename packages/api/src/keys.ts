/**
 * Query keys in one place.
 *
 * Two apps and a background refetch share this cache; keys invented at the
 * call site drift, and a mismatched key is a stale list nobody can explain.
 */
export const keys = {
  shabads: {
    all: ['shabads'] as const,
    list: (filters: Record<string, unknown> = {}) => ['shabads', 'list', filters] as const,
    search: (term: string, script: string) => ['shabads', 'search', term, script] as const,
    byArtist: (artist: string) => ['shabads', 'artist', artist] as const,
    one: (id: string) => ['shabads', 'one', id] as const,
    recent: (userId: string | null, ids: readonly string[]) =>
      ['shabads', 'recent', userId, ids] as const,
    random: (seed: number) => ['shabads', 'random', seed] as const,
    /** By day, so "today" is asked again when it is tomorrow. */
    fresh: (since: number | null, day: string) => ['shabads', 'new', since, day] as const,
    moreFromRagi: (since: number | null, day: string) =>
      ['shabads', 'more-from-ragi', since, day] as const,
    atHour: (part: string) => ['shabads', 'at-hour', part] as const,
    sungIn: (part: string) => ['shabads', 'sung-in', part] as const,
    recordings: (shabadId: number) => ['shabads', 'recordings', shabadId] as const,
    manyRagis: () => ['shabads', 'many-ragis'] as const,
    manyRagisShelf: () => ['shabads', 'many-ragis-shelf'] as const,
    others: (shabadId: number, exceptId: string) =>
      ['shabads', 'others', shabadId, exceptId] as const,
  },
  hukamnama: ['hukamnama'] as const,
  banidb: {
    lines: (script: string, term: string) => ['banidb', 'lines', script, term] as const,
  },
  artists: {
    all: ['artists'] as const,
    directory: () => ['artists', 'directory'] as const,
    one: (name: string) => ['artists', name] as const,
  },
  favorites: {
    all: ['favorites'] as const,
  },
  playlists: {
    all: ['playlists'] as const,
    one: (id: string) => ['playlists', id] as const,
  },
  shabadText: (shabadId: number) => ['shabad-text', shabadId] as const,
} as const;
