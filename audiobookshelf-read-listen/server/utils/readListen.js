const fs = require('node:fs/promises')
const path = require('node:path')
const Database = require('../Database')

const isEpub = (file) => path.extname(file?.metadata?.path || '').toLowerCase() === '.epub'
const filename = (value) => value.split(/[\\/]/).pop()?.toLowerCase()

function parseSidecar(source) {
  const text = source.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(text)
  } catch (error) {
    // Some alignment exports contain a raw Windows path in audio.path.
    const repaired = text.replace(/("audio"\s*:\s*\{\s*"path"\s*:\s*")([A-Za-z]:\\[^"\r\n]*)(")/, (_, before, value, after) =>
      before + value.replace(/\\+/g, '/') + after)
    if (repaired === text) throw error
    return JSON.parse(repaired)
  }
}

async function* readSidecars(file) {
  const epub = file.metadata.path
  const stem = path.basename(epub, path.extname(epub))
  const directory = path.dirname(epub)
  const prefix = stem + '.sync-v2-'
  const named = (await fs.readdir(directory).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return []
  })).filter((name) => name.startsWith(prefix) && name.endsWith('.json') && name.length > prefix.length + 5).sort()
  for (const name of [stem + '.sync-v2.json', ...named, stem + '.json']) {
    try {
      const sidecarPath = path.join(directory, name)
      const stat = await fs.stat(sidecarPath)
      if (!stat.isFile() || stat.size > 32 * 1024 * 1024) continue
      const data = parseSidecar(await fs.readFile(sidecarPath, 'utf8'))
      if (!Array.isArray(data.chapters) || !data.chapters.some((chapter) => chapter?.epubHref && (chapter.wordTimings?.length || chapter.anchors?.some((anchor) => Number.isFinite(anchor.match?.startMs))))) continue
      yield { data, label: name.startsWith(prefix) ? name.slice(prefix.length, -5).replaceAll("-", " ") : null }
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    }
  }
}

function matchAudio(data, records, ebookItemId) {
  const declaredName = data.audio?.filename || data.audio?.path
  if (typeof declaredName !== 'string') return null
  const expected = filename(declaredName)
  if (!expected) return null
  const matches = records.flatMap((record) =>
    (record.media.audioFiles || [])
      .filter((asset) => typeof asset.metadata?.path === 'string' && filename(asset.metadata.path) === expected)
      .map((asset) => ({ record, asset }))
  )
  const fullPath = (value) => value.replace(/\\/g, '/').normalize('NFC').toLowerCase()
  if (typeof data.audio?.path === 'string') {
    const exact = matches.filter(({ asset }) => fullPath(asset.metadata.path) === fullPath(data.audio.path))
    if (exact.length === 1) return exact[0]
  }
  const sameSize = Number.isFinite(data.audio?.size) ? matches.filter(({ asset }) => asset.metadata.size === data.audio.size) : []
  const sized = sameSize.length ? sameSize : matches
  // The EPUB's own item disambiguates identical filenames in other books.
  const local = sized.filter(({ record }) => record.id === ebookItemId)
  const candidates = local.length ? local : sized
  return candidates.length === 1 ? candidates[0] : null
}

async function readableBooks(user) {
  const records = await Database.libraryItemModel.findAll({
    where: { mediaType: 'book', isMissing: false },
    attributes: ['id', 'libraryId', 'libraryFiles', 'mediaId', 'mediaType'],
    include: { model: Database.bookModel, required: true, attributes: ['id', 'explicit', 'tags', 'audioFiles', 'ebookFile', 'narrators', 'title'] }
  })
  return records.filter((record) => !!record.media && user.checkCanAccessLibraryItem(record))
}

async function findReadListen(item, user, fileId, byEpub, options = {}) {
  if (item.mediaType !== 'book') return null
  const allowed = options.records || await readableBooks(user)
  const matchingItem = (record) => record.id === item.id
  const candidates = byEpub ? [item] : [item, ...allowed.filter((record) => !matchingItem(record))]
  const audioCandidates = byEpub ? [item, ...allowed.filter((record) => !matchingItem(record))] : allowed
  const narrations = new Map()
  for (const ebookItem of candidates) {
    const primary = ebookItem.media.ebookFile
    const ebooks = fileId ? ebookItem.libraryFiles.filter((file) => String(file.ino) === fileId) :
      byEpub ? [primary] : [primary, ...ebookItem.libraryFiles.filter((file) => file.ino !== primary?.ino)]
    for (const ebook of ebooks.filter(isEpub)) {
      for await (const { data, label } of readSidecars(ebook)) {
        if (options.narrated && (data.schemaVersion !== '2.0-word-alignment' || !data.chapters.some((chapter) => chapter.wordTimings?.length))) continue
        const match = matchAudio(data, audioCandidates, ebookItem.id)
        if (!match) continue
        const audioItem = match.record
        if (!byEpub && audioItem.id !== item.id) continue
        if (options.audioItemId && audioItem.id !== options.audioItemId) continue
        const link = { audioItemId: audioItem.id, ebookItemId: ebookItem.id, fileId: ebook.ino === primary?.ino ? null : String(ebook.ino), chapters: data.chapters }
        const narrationLabel = (typeof data.narration?.label === 'string' && data.narration.label.trim().slice(0, 120)) || label ||
          audioItem.media.narrators?.join(', ') || match.asset.metadata.filename || audioItem.media.title
        link.narrationLabel = narrationLabel
        if (options.list) {
          if (!narrations.has(audioItem.id)) narrations.set(audioItem.id, { audioItemId: audioItem.id, narrationLabel })
          continue
        }
        if (options.narrated) {
          const audio = match.asset
          if (!audio || !require('./narratedEpub').supportedAudio.has(path.extname(audio.metadata.path).toLowerCase())) continue
          return { ...link, epubPath: ebook.metadata.path, audioPath: audio.metadata.path }
        }
        return link
      }
    }
  }
  return options.list && narrations.size ? { narrations: [...narrations.values()] } : null
}

module.exports = findReadListen
module.exports.readableBooks = readableBooks
