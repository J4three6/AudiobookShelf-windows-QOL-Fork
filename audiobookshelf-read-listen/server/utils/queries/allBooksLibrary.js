/**
 * Virtual "Todo" library: aggregates every book library the user can access.
 *
 * It is never persisted. `forUser()` builds a library-shaped object whose
 * `bookLibraryIds` array is passed to the existing queries as `libraryId`
 * (Sequelize turns an array into `IN (...)`), so Home shelves, Library,
 * Series, Collections and Authors reuse the per-library code paths.
 * Filter data, stats and narrators need their own aggregation because the
 * upstream versions use raw SQL bound to a single library id — that lives here.
 *
 * Everything is scoped to what the user can see: accessible libraries,
 * explicit-content permission and tag allow/block lists.
 * See docs/adr/0001-virtual-all-books-library.md
 */
const Sequelize = require('sequelize')
const Database = require('../../Database')
const libraryItemsBookFilters = require('./libraryItemsBookFilters')
const { createNewSortInstance } = require('../../libs/fastSort')

const naturalSort = createNewSortInstance({
  comparer: new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
})

const ALL_BOOKS_ID = 'all-books'
const ALL_BOOKS_NAME = 'Todo'
const STATS_TOP_LIMIT = 10

/** Old-JSON shape the client expects for a library (see Library.toOldJSON) */
const info = Object.freeze({
  id: ALL_BOOKS_ID,
  name: ALL_BOOKS_NAME,
  virtual: true,
  folders: [],
  displayOrder: 0,
  icon: 'database',
  mediaType: 'book',
  provider: 'google',
  settings: Object.freeze({ coverAspectRatio: 1, hideSingleBookSeries: false, onlyShowLaterBooksInContinueSeries: false }),
  lastScan: null,
  lastScanVersion: null,
  createdAt: 0,
  lastUpdate: 0
})

/**
 * @param {import('../../models/User')} user
 * @returns {Promise<string[]>} ids of book libraries the user can access
 */
async function getAccessibleBookLibraryIds(user) {
  const libraries = await Database.libraryModel.findAll({
    where: { mediaType: 'book' },
    attributes: ['id', 'displayOrder'],
    order: [['displayOrder', 'ASC']]
  })
  return libraries.map((library) => library.id).filter((id) => user.checkCanAccessLibrary(id))
}

/**
 * Build the virtual library for a request. Returns null when the user has no book library.
 *
 * @param {import('../../models/User')} user
 */
async function forUser(user) {
  const bookLibraryIds = await getAccessibleBookLibraryIds(user)
  if (!bookLibraryIds.length) return null
  return {
    id: ALL_BOOKS_ID,
    name: ALL_BOOKS_NAME,
    mediaType: 'book',
    isBook: true,
    isPodcast: false,
    bookLibraryIds,
    settings: { ...info.settings },
    libraryFolders: [],
    toOldJSON: () => ({ ...info, settings: { ...info.settings } })
  }
}

/**
 * Every book the user can see across `bookLibraryIds`, with the fields the summaries need.
 *
 * @param {string[]} bookLibraryIds
 * @param {import('../../models/User')} user
 */
async function loadAccessibleBooks(bookLibraryIds, user) {
  const { bookWhere, replacements } = libraryItemsBookFilters.getUserPermissionBookWhereQuery(user)
  return Database.bookModel.findAll({
    where: bookWhere,
    replacements,
    attributes: ['id', 'title', 'duration', 'tags', 'genres', 'publisher', 'publishedYear', 'narrators', 'language', [Sequelize.literal('json_array_length(book.audioFiles)'), 'numAudioFiles']],
    include: [
      { model: Database.libraryItemModel, attributes: ['id', 'size', 'isMissing', 'isInvalid'], where: { libraryId: bookLibraryIds } },
      { model: Database.authorModel, attributes: ['id', 'name'], through: { attributes: [] } },
      { model: Database.seriesModel, attributes: ['id', 'name'], through: { attributes: [] } }
    ]
  })
}

/** Increment a counter stored in a Map */
function bump(map, key, value) {
  const entry = map.get(key) || { ...value, count: 0 }
  entry.count++
  map.set(key, entry)
}

function publishedDecade(year) {
  const numeric = Number(year)
  if (!numeric || numeric <= 0 || numeric >= 3000) return null
  return (Math.floor(numeric / 10) * 10).toString()
}

/** Collect every distinct value / counter in one pass over the books */
function collect(books) {
  const acc = { tags: new Set(), publishers: new Set(), languages: new Set(), decades: new Set(), genres: new Map(), narrators: new Map(), authors: new Map(), series: new Map(), numIssues: 0, totalSize: 0, totalDuration: 0, numAudioTracks: 0 }
  for (const book of books) {
    if (book.libraryItem.isMissing || book.libraryItem.isInvalid) acc.numIssues++
    acc.totalSize += book.libraryItem.size || 0
    acc.totalDuration += book.duration || 0
    acc.numAudioTracks += Number(book.get('numAudioFiles')) || 0
    ;(book.tags || []).forEach((tag) => acc.tags.add(tag))
    ;(book.genres || []).forEach((genre) => bump(acc.genres, genre, { genre }))
    ;(book.narrators || []).filter((n) => typeof n === 'string').forEach((name) => bump(acc.narrators, name, { name }))
    ;(book.authors || []).forEach((a) => bump(acc.authors, a.id, { id: a.id, name: a.name }))
    ;(book.series || []).forEach((s) => acc.series.set(s.id, { id: s.id, name: s.name || 'No Title' }))
    if (book.publisher) acc.publishers.add(book.publisher)
    if (book.language) acc.languages.add(book.language)
    const decade = publishedDecade(book.publishedYear)
    if (decade) acc.decades.add(decade)
  }
  return acc
}

function buildFilterData(books, acc) {
  return {
    authors: naturalSort([...acc.authors.values()].map(({ id, name }) => ({ id, name }))).asc((a) => a.name),
    genres: naturalSort([...acc.genres.keys()]).asc(),
    tags: naturalSort([...acc.tags]).asc(),
    series: naturalSort([...acc.series.values()]).asc((s) => s.name),
    narrators: naturalSort([...acc.narrators.keys()]).asc(),
    languages: naturalSort([...acc.languages]).asc(),
    publishers: naturalSort([...acc.publishers]).asc(),
    publishedDecades: naturalSort([...acc.decades]).asc(),
    bookCount: books.length,
    authorCount: acc.authors.size,
    seriesCount: acc.series.size,
    podcastCount: 0,
    numIssues: acc.numIssues,
    loadedAt: Date.now()
  }
}

function topBy(books, valueOf, limit) {
  return [...books].sort((a, b) => valueOf(b) - valueOf(a)).slice(0, limit)
}

/** Same shape as LibraryController.stats for a book library */
function buildStats(books, acc) {
  const genresWithCount = [...acc.genres.values()].sort((a, b) => b.count - a.count)
  const authorsWithCount = [...acc.authors.values()].sort((a, b) => b.count - a.count).slice(0, STATS_TOP_LIMIT)
  return {
    largestItems: topBy(books, (b) => b.libraryItem.size || 0, STATS_TOP_LIMIT).map((b) => ({ id: b.libraryItem.id, title: b.title, size: b.libraryItem.size })),
    totalAuthors: acc.authors.size,
    authorsWithCount,
    totalGenres: genresWithCount.length,
    genresWithCount,
    totalItems: books.length,
    longestItems: topBy(books, (b) => b.duration || 0, STATS_TOP_LIMIT).map((b) => ({ id: b.libraryItem.id, title: b.title, duration: b.duration })),
    totalSize: acc.totalSize,
    totalDuration: acc.totalDuration,
    numAudioTracks: acc.numAudioTracks
  }
}

/** Same shape as LibraryController.getNarrators */
function buildNarrators(acc) {
  const narrators = [...acc.narrators.values()].map(({ name, count }) => ({ id: encodeURIComponent(Buffer.from(name).toString('base64')), name, numBooks: count }))
  return naturalSort(narrators).asc((n) => n.name)
}

/**
 * Filter data, stats and narrators for the virtual library, restricted to what `user` can access.
 *
 * @param {{ bookLibraryIds: string[] }} library
 * @param {import('../../models/User')} user
 * @returns {Promise<{ filterdata: object, stats: object, narrators: object[] }>}
 */
async function summarize(library, user) {
  const books = await loadAccessibleBooks(library.bookLibraryIds, user)
  const acc = collect(books)
  return {
    filterdata: buildFilterData(books, acc),
    stats: buildStats(books, acc),
    narrators: buildNarrators(acc)
  }
}

module.exports = { ALL_BOOKS_ID, info, forUser, summarize }
