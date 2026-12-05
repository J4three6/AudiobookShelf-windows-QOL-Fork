const path = require('node:path')
const { parseDocument, DomUtils } = require('htmlparser2')
const Zip = require('../libs/nodeStreamZip')

const entityPattern = /&(?:#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g
function normalizeEpubText(text) {
  return text.replace(entityPattern, (entity) => DomUtils.textContent(parseDocument(entity))).replace(/[\u00ad\u200b\ufeff]/gu, '')
}

const ignored = new Set(['script', 'style', 'nav', 'head', 'template', 'svg', 'math', 'noscript'])
const tag = (node) => node?.name?.split(':').at(-1)?.toLowerCase()
const find = (node, name) => DomUtils.findAll((element) => tag(element) === name, node.children || [])
const maxEntryBytes = 16 * 1024 * 1024
const maxBookWords = 1200000

function resolveEntry(from, href) {
  const relative = decodeURIComponent(href.split(/[?#]/, 1)[0])
  const entry = path.posix.normalize(path.posix.join(path.posix.dirname(from), relative))
  if (!relative || relative.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(relative) || entry.startsWith('../') || relative.includes('\\')) throw new Error('Invalid EPUB resource path')
  return entry
}

function readWords(element, words, positions = new Map()) {
  positions.set(element, words.length)
  for (const child of element.children || []) {
    if (ignored.has(tag(child))) continue
    if (child.type === 'text') {
      for (const word of normalizeEpubText(child.data).matchAll(/\S+/gu)) words.push(word[0])
    } else {
      readWords(child, words, positions)
    }
  }
}

async function readNavigation(manifest, packagePath, read) {
  const chapters = new Map()
  for (const item of manifest.values()) {
    const ncx = item['media-type'] === 'application/x-dtbncx+xml'
    if (!ncx && !item.properties?.split(/\s+/).includes('nav')) continue
    const documentPath = resolveEntry(packagePath, item.href)
    const document = await read(documentPath)
    const navigation = ncx ? document : find(document, 'nav').find((node) => (node.attribs['epub:type'] || node.attribs.type || '').split(/\s+/).includes('toc'))
    if (!navigation) continue
    for (const node of find(navigation, ncx ? 'navpoint' : 'a')) {
      const source = ncx ? find(node, 'content')[0]?.attribs.src : node.attribs.href
      const label = ncx ? find(node, 'navlabel')[0] : node
      const chapter = label && normalizeEpubText(DomUtils.textContent(label)).replace(/\s+/g, ' ').trim().slice(0, 160)
      if (!source || !chapter) continue
      const resource = source.startsWith('#') ? documentPath : resolveEntry(documentPath, source)
      const anchor = decodeURIComponent(source.split('#')[1] || '')
      const entries = chapters.get(resource) || []
      if (!entries.some((entry) => entry.anchor === anchor)) entries.push({ anchor, chapter })
      chapters.set(resource, entries)
    }
  }
  return chapters
}

function chapterRanges(body, navigation, positions) {
  const elements = DomUtils.findAll(() => true, body.children || [])
  const anchors = new Map(elements.filter((node) => node.attribs?.id).map((node) => [node.attribs.id, positions.get(node)]))
  const ranges = (navigation || []).map(({ anchor, chapter }) => ({ start: anchor ? anchors.get(anchor) : 0, chapter })).filter(({ start }) => start !== undefined)
  if (!ranges.length) {
    for (const heading of elements.filter((node) => /^h[123]$/.test(tag(node)))) {
      ranges.push({ start: positions.get(heading), chapter: normalizeEpubText(DomUtils.textContent(heading)).replace(/\s+/g, ' ').trim().slice(0, 160) })
    }
  }
  if (!ranges.some(({ start }) => start === 0)) ranges.push({ start: 0, chapter: '' })
  return ranges.sort((a, b) => a.start - b.start)
}

async function extractEpubFragments(file) {
  const zip = new Zip.async({ file })
  try {
    const entries = await zip.entries()
    async function read(entry) {
      if (!Object.hasOwn(entries, entry) || entries[entry].size > maxEntryBytes) throw new Error('Missing or oversized EPUB document')
      return parseDocument((await zip.entryData(entry)).toString('utf8'), { xmlMode: true })
    }

    const container = await read('META-INF/container.xml')
    const packagePath = resolveEntry('container.xml', find(container, 'rootfile')[0]?.attribs['full-path'] || '')
    const opf = await read(packagePath)
    const encrypted = new Set()
    if (Object.hasOwn(entries, 'META-INF/encryption.xml')) {
      const encryption = await read('META-INF/encryption.xml')
      for (const { attribs } of find(encryption, 'cipherreference')) {
        const uri = attribs.URI || attribs.uri
        if (uri) encrypted.add(resolveEntry('container.xml', uri))
      }
    }
    const manifest = new Map(find(opf, 'item').map(({ attribs }) => [attribs.id, attribs]))
    const navigation = await readNavigation(manifest, packagePath, read)
    const fragments = []
    let wordCount = 0
    const spine = find(opf, 'itemref')
    for (const [section, entry] of spine.entries()) {
      const item = manifest.get(entry.attribs.idref)
      if (entry.attribs.linear === 'no' || !item?.href || !/html/.test(item['media-type'])) continue
      const documentPath = resolveEntry(packagePath, item.href)
      if (encrypted.has(documentPath)) {
        const error = new Error('EPUB reading content is protected')
        error.code = 'EPUB_PROTECTED'
        throw error
      }
      const document = await read(documentPath)
      const body = find(document, 'body')[0]
      if (!body) continue
      const words = []
      const positions = new Map()
      readWords(body, words, positions)
      wordCount += words.length
      if (wordCount > maxBookWords) throw new Error('EPUB contains too much text to index')
      const ranges = chapterRanges(body, navigation.get(documentPath), positions)
      for (const [rangeIndex, { start: chapterStart, chapter }] of ranges.entries()) {
        const chapterEnd = ranges[rangeIndex + 1]?.start ?? words.length
        for (let start = chapterStart; start < chapterEnd; start += 52) {
          const end = Math.min(start + 104, chapterEnd)
          fragments.push({
            section,
            href: item.href,
            chapter,
            start,
            end,
            text: words.slice(start, end).join(' ')
          })
          if (end === chapterEnd) break
        }
      }
    }
    if (!fragments.length) throw new Error('EPUB contains no readable text')
    return fragments
  } finally {
    await zip.close()
  }
}

module.exports = { extractEpubFragments, chapterRanges }
