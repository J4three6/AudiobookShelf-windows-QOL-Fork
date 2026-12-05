const { QueryTypes } = require('sequelize')
const Database = require('../Database')

const normalize = (text) => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}|['’]/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/\.(?!\d)|(?<!\d)\./g, ' ').trim().replace(/\s+/g, ' ')
const contains = (text, phrase) => !!phrase && (' ' + text + ' ').includes(' ' + phrase + ' ')
const numbers = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez',
  'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte']
const editions = {
  'for headphones': { narrator: 'Binaural', aliases: ['headphones', 'for headphones', 'full cast binaural'] },
  'for home theater': { narrator: 'Atmos', aliases: ['for home theater', 'full cast atmos'] }
}
const languageNames = {
  es: ['es', 'spa', 'spanish', 'espanol', 'castellano'],
  en: ['en', 'eng', 'english', 'ingles']
}

function getLanguage(row) {
  const metadata = normalize(row.language).split(' ')[0]
  const folders = row.path.split(/[/\\]/).map(normalize)
  return Object.keys(languageNames).find((language) => languageNames[language].includes(metadata)) ||
    Object.keys(languageNames).find((language) => folders.some((folder) => languageNames[language].includes(folder))) || null
}

async function getCatalog(config, user, itemId = null) {
  const standaloneIds = config.standaloneBookIds ?? [config.bookId, 'da14246a-6344-4c82-8cae-2a579c7ac1da']
  const allowedSeries = (config.allowedSeries ?? ['Harry Potter']).map((name) => ({ name, key: normalize(name) }))
  const rows = await Database.sequelize.query(
    "SELECT i.id, i.libraryId, i.path, i.authorNamesFirstLast AS author, b.title, b.language, b.narrators, b.explicit, b.tags," +
      " s.name AS series, bs.sequence FROM libraryItems i JOIN books b ON b.id = i.mediaId" +
      " LEFT JOIN bookSeries bs ON bs.bookId = b.id LEFT JOIN series s ON s.id = bs.seriesId" +
      " WHERE i.mediaType = 'book' AND i.isMissing = 0 AND i.isInvalid = 0" +
      " AND EXISTS (SELECT 1 FROM json_each(b.audioFiles) AS track WHERE coalesce(json_extract(track.value, '$.exclude'), 0) = 0)" +
      (itemId ? ' AND i.id = :itemId' : '') + ' ORDER BY i.id, s.name',
    { type: QueryTypes.SELECT, replacements: itemId ? { itemId } : {} }
  )
  const groups = new Map()
  for (const row of rows) {
    const [seriesBase, ...seriesSuffix] = (row.series || '').split(/\s+-\s+/)
    const exact = allowedSeries.find((series) => series.key === normalize(row.series))
    const series = exact || allowedSeries.find((entry) => entry.key === normalize(seriesBase)) ||
      (config.allAudiobooks && seriesBase ? { key: normalize(seriesBase) } : null)
    if (!config.allAudiobooks && !series && !standaloneIds.includes(row.id)) continue
    if (!user.checkCanAccessLibraryItem({ libraryId: row.libraryId, media: { explicit: row.explicit, tags: JSON.parse(row.tags || '[]') ?? [] } })) continue
    const sequence = series && row.sequence != null && /^\d+(?:\.\d+)?$/.test(String(row.sequence).trim()) ? Number(row.sequence) : null
    const language = getLanguage(row)
    const key = sequence === null ? JSON.stringify(['title', normalize(row.title), normalize(row.author), language])
      : JSON.stringify([series.key, sequence, language, language ? '' : normalize(row.title)])
    if (!groups.has(key)) groups.set(key, { key, title: row.title, series: series?.key, sequence, language, versions: [] })
    const group = groups.get(key)
    if (group.versions.some((version) => version.id === row.id)) continue
    const suffix = exact || normalize(seriesSuffix.join(' - ')) === 'audio' ? '' : seriesSuffix.join(' - ')
    const aliases = editions[normalize(suffix)]
    const narrator = aliases?.narrator || (JSON.parse(row.narrators || '[]') ?? []).join(' y ') || suffix || null
    const narratorName = normalize(narrator)
    group.versions.push({ id: row.id, title: row.title, narrator, aliases: narratorName ? [narratorName, ...(aliases?.aliases || [])] : [] })
  }
  return [...groups.values()]
}

function matchNarrator(versions, text) {
  const exact = versions.filter((version) => version.aliases.some((alias) => contains(text, alias)))
  if (exact.length) return exact
  const tokens = text.split(' ')
  return versions.filter((version) => version.aliases.some((alias) =>
    alias.split(' ').some((word) => word.length >= 3 && tokens.includes(word))))
}

function resolveBook(groups, text) {
  const exact = groups.filter((group) => group.versions.some((version) => contains(text, normalize(version.title))))
  const series = [...new Set(groups.map((group) => group.series).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .find((name) => contains(text, name))
  const remainder = series ? (' ' + text + ' ').split(' ' + series + ' ')[1]?.trim() : ''
  const word = remainder?.split(' ')[0]
  const number = /^\d+(?:\.\d+)?$/.test(word) ? Number(word) : numbers.indexOf(word)
  const candidates = exact.length ? exact : groups.filter((group) => group.series === series && group.sequence === number)
  if (!candidates.length) return null
  const language = ['en ingles', 'in english'].some((phrase) => contains(text, phrase)) ? 'en'
    : ['en espanol', 'in spanish', 'en castellano'].some((phrase) => contains(text, phrase)) ? 'es' : null
  const localized = language ? candidates.filter((group) => group.language === language) : candidates
  const versions = matchNarrator(localized.flatMap((group) => group.versions), text)
  return localized.find((group) => group.versions.some((version) => versions.includes(version))) ||
    localized.find((group) => group.language === 'es') || localized[0] || null
}

module.exports = { getCatalog, matchNarrator, normalize, resolveBook }

