const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { parseDocument, DomUtils } = require('htmlparser2')
const Zip = require('../libs/nodeStreamZip')
const archiver = require('../libs/archiver')

const jobs = new Map()
const suffix = '-readalong'
const supportedAudio = new Map([['.m4b', ['m4a', 'audio/mp4']], ['.m4a', ['m4a', 'audio/mp4']], ['.mp3', ['mp3', 'audio/mpeg']]])
const headings = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const narrativeBlocks = new Set(['p', 'h1', 'h2', 'h3', 'blockquote', 'li'])
const ignored = new Set(['script', 'style', 'nav', 'head', 'template'])
const xmlOptions = { xmlMode: true }
const parse = (data) => parseDocument(data.toString('utf8'), xmlOptions)
const xml = (doc) => DomUtils.getOuterHTML(doc, xmlOptions)
const tag = (node) => node?.name?.split(':').at(-1)
const find = (node, name) => DomUtils.findAll((el) => tag(el) === name, node.children || [])
const element = (name, attributes, text = '') => parse('<' + name + ' ' + attributes + '>' + text + '</' + name + '>').children[0]
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' })[c])
const validEntry = (name) => !!name && !name.startsWith('/') && !name.includes('\\') && !name.split('/').includes('..')
const clock = (ms) => (ms / 1000).toFixed(3) + 's'

function relativeEntry(from, href) {
  const cleaned = decodeURIComponent(href.split(/[?#]/, 1)[0])
  if (/^[a-z][a-z0-9+.-]*:|^\//i.test(cleaned)) throw new Error('External EPUB resource')
  const entry = path.posix.normalize(path.posix.join(path.posix.dirname(from), cleaned))
  if (!validEntry(entry)) throw new Error('Invalid EPUB resource path')
  return entry
}

function tokensFor(doc, sections, narrative) {
  const body = find(doc, 'body')[0]
  const groups = new Map(sections.map((section) => [section, []]))
  if (!body) return groups
  const markers = new Map()
  for (const section of sections) {
    const fragment = section.epubHref.split('#')[1]
    if (!fragment) continue
    const target = DomUtils.findOne((el) => el.attribs.id === decodeURIComponent(fragment) || (tag(el) === 'a' && el.attribs.name === decodeURIComponent(fragment)), body.children)
    if (!target) continue
    let boundary = target.parent
    while (boundary && boundary !== body && !headings.has(tag(boundary))) boundary = boundary.parent
    markers.set(boundary && boundary !== body ? boundary : target, section)
  }
  let section = sections.find((entry) => !entry.epubHref.includes('#'))
  let previousBlock
  let beginning = 0
  function finishBlock() {
    if (narrative && section && tag(previousBlock) === 'p') {
      const words = groups.get(section)
      const first = words[beginning], second = words[beginning + 1]
      if (first && second && /^[A-ZÁÉÍÓÚÑ]$/u.test(first.text) && /^[A-ZÁÉÍÓÚÑ]{1,12}(?:[,.!?;:].*)?$/u.test(second.text)) {
        first.parts.push(...second.parts)
        words.splice(beginning + 1, 1)
      }
    }
  }
  function walk(node, block) {
    if (ignored.has(tag(node))) return
    if (markers.has(node)) {
      finishBlock()
      section = markers.get(node)
      previousBlock = undefined
    }
    if (narrative && !block && narrativeBlocks.has(tag(node))) block = node
    if (node.type === 'text' && section && (!narrative || block)) {
      const words = groups.get(section)
      if (block !== previousBlock) {
        finishBlock()
        beginning = words.length
        previousBlock = block
      }
      for (const match of node.data.matchAll(/[^\s\u0085\u001c-\u001f]+/gu)) {
        const text = match[0].replace(/[\u00ad\u200b\u2060]/gu, '')
        if (text) words.push({ text, parts: [{ node, start: match.index, end: match.index + match[0].length }] })
      }
    }
    for (const child of node.children || []) walk(child, block)
  }
  walk(body)
  finishBlock()
  return groups
}

function annotate(doc, sections, sectionName, audioHref, prefix) {
  const raw = tokensFor(doc, sections, false)
  const changes = new Map()
  const pairs = []
  let duration = 0
  let previousEnd = 0
  for (const section of sections) {
    let words = raw.get(section)
    if (words.length !== section.epubWordCount && sections.length === 1 && !section.epubHref.includes('#')) {
      words = tokensFor(doc, sections, true).get(section)
    }
    if (words.length !== section.epubWordCount) throw new Error('Word positions do not match the EPUB section: ' + section.epubHref)
    for (const [index, sourceBegin, end] of section.wordTimings) {
      const begin = Math.max(sourceBegin, previousEnd)
      if (!words[index] || !Number.isFinite(begin) || !Number.isFinite(end) || end <= begin) continue
      const id = prefix + 'w' + (pairs.length + 1)
      for (const [i, part] of words[index].parts.entries()) {
        if (!changes.has(part.node)) changes.set(part.node, [])
        changes.get(part.node).push({ ...part, id: i === 0 ? id : null })
      }
      pairs.push('<par><text src="' + escape(sectionName + '#' + id) + '"/><audio src="' + escape(audioHref) + '" clipBegin="' + clock(begin) + '" clipEnd="' + clock(end) + '"/></par>')
      duration += end - begin
      previousEnd = end
    }
  }
  for (const [node, segments] of changes) {
    let cursor = 0
    let markup = ''
    for (const part of segments.sort((a, b) => a.start - b.start)) {
      markup += escape(node.data.slice(cursor, part.start))
      markup += part.id ? '<span id="' + part.id + '">' + escape(node.data.slice(part.start, part.end)) + '</span>' : escape(node.data.slice(part.start, part.end))
      cursor = part.end
    }
    markup += escape(node.data.slice(cursor))
    for (const part of [...parse(markup).children]) DomUtils.prepend(node, part)
    DomUtils.removeElement(node)
  }
  return { pairs, duration }
}


async function addNavigation(zip, entries, opfPath, pkg, manifest, name) {
  const items = find(manifest, 'item')
  const spine = find(pkg, 'spine')[0]
  const ncx = items.find((item) => item.attribs.id === spine?.attribs.toc)
    || items.find((item) => item.attribs['media-type'] === 'application/x-dtbncx+xml')
  let links = ''
  if (ncx?.attribs.href) {
    const entry = relativeEntry(opfPath, ncx.attribs.href)
    if (entries[entry]?.size <= 2 * 1024 * 1024) {
      const navMap = find(parse(await zip.entryData(entry)), 'navMap')[0]
      const render = (parent) => (parent?.children || []).filter((child) => tag(child) === 'navPoint').map((point) => {
        const src = point.children.find((child) => tag(child) === 'content')?.attribs.src
        const label = point.children.find((child) => tag(child) === 'navLabel')
        const nested = render(point)
        const title = escape(DomUtils.textContent(label || point).trim() || 'Section')
        if (!src) return nested
        const target = relativeEntry(entry, src)
        if (!entries[target]) return nested
        const href = path.posix.relative(path.posix.dirname(opfPath), target).split('/').map(encodeURIComponent).join('/')
        const fragment = src.includes('#') ? src.slice(src.indexOf('#')) : ''
        return '<li><a href="' + escape(href + fragment) + '">' + title + '</a>' + (nested ? '<ol>' + nested + '</ol>' : '') + '</li>'
      }).join('')
      links = render(navMap)
    }
  }
  if (!links) {
    const byId = new Map(items.map((item) => [item.attribs.id, item]))
    links = find(spine, 'itemref').map((ref, index) => {
      const href = byId.get(ref.attribs.idref)?.attribs.href
      return href ? '<li><a href="' + escape(href) + '">' + (index + 1) + '</a></li>' : ''
    }).join('')
  }
  if (!links) throw new Error('EPUB has no table of contents or reading order')
  DomUtils.appendChild(manifest, element('item', 'id="' + name + '" href="' + name + '.xhtml" media-type="application/xhtml+xml" properties="nav"'))
  return '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><h1>Contents</h1><ol>' + links + '</ol></nav></body></html>'
}

async function upgradeLegacyPackage(zip, entries, opfPath, manifest, metadata, prefix) {
  const items = find(manifest, 'item')
  const cover = find(metadata, 'meta').find((meta) => meta.attribs.name === 'cover')?.attribs.content
  let nextId = 0
  for (const node of metadata.children.filter((child) => child.attribs)) {
    for (const [attribute, value] of Object.entries(node.attribs)) {
      if (!attribute.startsWith('opf:')) continue
      delete node.attribs[attribute]
      if (attribute === 'opf:event' && tag(node) === 'date' && value === 'modification') {
        DomUtils.removeElement(node)
        break
      }
      if (attribute !== 'opf:role' && attribute !== 'opf:file-as') continue
      const id = node.attribs.id ||= prefix + 'meta' + nextId++
      const property = attribute.slice(4)
      const scheme = property === 'role' && /^[a-z]{3}$/.test(value) ? ' scheme="marc:relators"' : ''
      DomUtils.appendChild(metadata, element('meta', 'refines="#' + escape(id) + '" property="' + property + '"' + scheme, escape(value)))
    }
  }
  for (const item of items) {
    const properties = new Set((item.attribs.properties || '').split(/\s+/).filter(Boolean))
    if (cover && item.attribs.id === cover && item.attribs['media-type']?.startsWith('image/')) properties.add('cover-image')
    if (item.attribs['media-type'] === 'application/xhtml+xml' && item.attribs.href) {
      const entry = relativeEntry(opfPath, item.attribs.href)
      if (entries[entry]?.size <= 16 * 1024 * 1024) {
        const doc = parse(await zip.entryData(entry))
        for (const [name, property] of [['svg', 'svg'], ['math', 'mathml'], ['script', 'scripted']]) {
          if (find(doc, name).length) properties.add(property)
        }
      }
    }
    if (properties.size) item.attribs.properties = [...properties].join(' ')
  }
}

async function build(source, destination) {
  const zip = new Zip.async({ file: source.epubPath })
  const temporary = destination + '.' + randomUUID() + '.tmp'
  try {
    const entries = await zip.entries()
    const container = parse(await zip.entryData('META-INF/container.xml'))
    const opfPath = find(container, 'rootfile')[0]?.attribs['full-path']
    if (!validEntry(opfPath)) throw new Error('Invalid EPUB package path')
    const book = parse(await zip.entryData(opfPath))
    const pkg = find(book, 'package')[0]
    const manifest = find(pkg, 'manifest')[0]
    const metadata = find(pkg, 'metadata')[0]
    if (find(manifest, 'item').some((item) => item.attribs['media-overlay'])) throw new Error('EPUB already includes narration')
    const prefix = 'abs' + randomUUID().replace(/-/g, '').slice(0, 14)
    if (pkg.attribs.version?.startsWith('2.')) await upgradeLegacyPackage(zip, entries, opfPath, manifest, metadata, prefix)
    pkg.attribs.version = '3.0'
    const [ext, mime] = supportedAudio.get(path.extname(source.audioPath).toLowerCase())
    const audioName = prefix + '.' + ext
    const audioEntry = relativeEntry(opfPath, audioName)
    DomUtils.appendChild(manifest, element('item', 'id="' + prefix + 'audio" href="' + audioName + '" media-type="' + mime + '"'))
    const edits = new Map()
    const overlays = new Map()
    if (!find(manifest, 'item').some((item) => (item.attribs.properties || '').split(/\s+/).includes('nav'))) {
      const navName = prefix + 'nav'
      overlays.set(relativeEntry(opfPath, navName + '.xhtml'), await addNavigation(zip, entries, opfPath, pkg, manifest, navName))
    }
    let total = 0
    const manifestItems = find(manifest, 'item')
    const sectionsByItem = new Map()
    for (const section of source.chapters.filter((entry) => entry.wordTimings?.length)) {
      const matches = manifestItems.filter((item) => item.attribs.id === section.epubItemId || (item.attribs.href && decodeURIComponent(item.attribs.href.split('#')[0]) === decodeURIComponent(section.epubHref.split('#')[0])))
      const item = matches.find((candidate) => candidate.attribs.id === section.epubItemId) || matches[0]
      if (!item || item.attribs['media-type'] !== 'application/xhtml+xml') throw new Error('Timed EPUB chapter is missing: ' + section.epubHref)
      if (!sectionsByItem.has(item)) sectionsByItem.set(item, [])
      sectionsByItem.get(item).push(section)
    }
    for (const [item, sections] of sectionsByItem) {
      const name = item.attribs.href.split('#')[0]
      const entry = relativeEntry(opfPath, name)
      if (!entries[entry] || entries[entry].size > 16 * 1024 * 1024) throw new Error('EPUB chapter exceeds the supported size')
      const doc = parse(await zip.entryData(entry))
      const id = prefix + 'smil' + overlays.size
      const overlayName = id + '.smil'
      const result = annotate(doc, sections, name, audioName, id)
      if (!result.pairs.length) continue
      total += result.duration
      item.attribs['media-overlay'] = id
      DomUtils.appendChild(manifest, element('item', 'id="' + id + '" href="' + overlayName + '" media-type="application/smil+xml"'))
      DomUtils.appendChild(metadata, element('meta', 'property="media:duration" refines="#' + id + '"', clock(result.duration)))
      edits.set(entry, xml(doc))
      overlays.set(relativeEntry(opfPath, overlayName), '<?xml version="1.0" encoding="UTF-8"?><smil xmlns="http://www.w3.org/ns/SMIL" version="3.0"><body>' + result.pairs.join('') + '</body></smil>')
    }
    if (!total) throw new Error('No compatible word timings')
    for (const meta of find(metadata, 'meta').filter((el) => el.attribs.property === 'media:duration')) {
      if (!meta.attribs.refines) DomUtils.removeElement(meta)
    }
    DomUtils.appendChild(metadata, element('meta', 'property="media:duration"', clock(total)))
    if (!find(metadata, 'meta').some((el) => el.attribs.property === 'dcterms:modified')) {
      DomUtils.appendChild(metadata, element('meta', 'property="dcterms:modified"', new Date().toISOString().replace(/\.\d+Z$/, 'Z')))
    }
    edits.set(opfPath, xml(book))
    const archive = archiver('zip', { zlib: { level: 3 } })
    const done = pipeline(archive, fs.createWriteStream(temporary, { flags: 'wx' }))
    done.catch(() => {})
    try {
      archive.append('application/epub+zip', { name: 'mimetype', store: true })
      for (const entry of Object.values(entries)) {
        if (entry.isDirectory || entry.name === 'mimetype') continue
        if (!validEntry(entry.name)) throw new Error('Invalid EPUB ZIP entry')
        if (edits.has(entry.name)) archive.append(edits.get(entry.name), { name: entry.name })
        else {
          if (entry.size > 32 * 1024 * 1024) throw new Error('EPUB resource exceeds the supported size')
          archive.append(await zip.entryData(entry.name), { name: entry.name })
        }
      }
      for (const [name, data] of overlays) archive.append(data, { name })
      archive.file(source.audioPath, { name: audioEntry, store: true })
      await Promise.all([archive.finalize(), done])
      await fsp.rename(temporary, destination)
    } catch (error) {
      archive.destroy(error)
      await done.catch(() => {})
      throw error
    }
  } finally {
    await zip.close()
    await fsp.rm(temporary, { force: true })
  }
}

function narratedItem(item, size) {
  const id = item.id + suffix
  const ebookFile = item.media.ebookFile
  const sizedEbook = size && ebookFile ? { ...ebookFile, metadata: { ...ebookFile.metadata, size } } : ebookFile
  return { ...item, id, ...(size ? { size } : {}), media: { ...item.media, libraryItemId: id, ebookFile: sizedEbook, metadata: { ...item.media.metadata, title: item.media.metadata.title + ' · Read Along' },
    numTracks: 0, numAudioFiles: 0, numChapters: 0, duration: 0, tracks: [], audioFiles: [], chapters: [] } }
}

function isAudioBooth(req) { return /^AudioBooth\//i.test(req.get('user-agent') || '') }

async function cachedFile(source) {
  const directory = path.join(global.MetadataPath, 'cache', 'read-along-epub')
  const stats = await Promise.all([fsp.stat(source.epubPath), fsp.stat(source.audioPath)])
  const key = createHash('sha256').update(JSON.stringify([3, source, stats.map((stat) => [stat.size, stat.mtimeMs])])).digest('hex')
  return { directory, stats, destination: path.join(directory, source.ebookItemId + '-' + key + '.epub') }
}

async function getNarratedSize(source) {
  const { destination, stats } = await cachedFile(source)
  try { return (await fsp.stat(destination)).size } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return stats[0].size + stats[1].size
  }
}

async function getNarratedEpub(source) {
  const { directory, destination } = await cachedFile(source)
  try { await fsp.access(destination); return destination } catch (error) { if (error.code !== 'ENOENT') throw error }
  if (!jobs.has(destination)) {
    jobs.set(destination, fsp.mkdir(directory, { recursive: true }).then(() => build(source, destination)).finally(() => jobs.delete(destination)))
  }
  await jobs.get(destination)
  return destination
}

module.exports = { getNarratedEpub, getNarratedSize, isAudioBooth, narratedItem, suffix, supportedAudio }

