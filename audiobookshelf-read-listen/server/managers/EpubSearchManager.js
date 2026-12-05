const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const Logger = require('../Logger')
const { extractEpubFragments } = require('../utils/epubSearchText')
const GraphRagManager = require('./GraphRagManager')
const { graphScores } = require('../utils/graphRag')
const { expandContextWindow } = require('../utils/epubContextWindow')
const { embeddingModel } = require('../utils/epubModels')
const { normalizeModel } = require('../utils/epubAnswer')
const OllamaWorkerPool = require('./OllamaWorkerPool')
const { embeddingLane, activeLanes } = require('../utils/epubWorkerLanes')

const dimensions = 256
const indexVersion = 4
const batchSize = 16
const stopWords = new Set('la el le un una unos unas lo los las que donde como de en se a y por del al para con su sus the where who what a of to is momento parte escena escenas pasa ocurre'.split(' '))
const volunteer = /^(ofrec|ofrezc|ofert|voluntari|postul)/
const concepts = [
  [/^(cen(a|ar|amos|aron|aban|ando|o|en)|banquete|festin)/, /^(comid|comer|comed|comio|pastel|mesa|manjar|bufet|plat[oa]|banquete|festin|hambr)/],
  [/^(fantasm|espectr|aparecid)/, /^(fantasm|espectr|aparecid|poltergeist|espiritu)/],
  [volunteer, volunteer]
]

function words(text) {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]+/gu) || []
  )
}

function lexicalEvidence(text, terms) {
  const tokens = text.split(/\s+/)
  const hits = []
  const termMatchers = terms.map((term) => concepts.find(([query]) => query.test(term))?.[1] || null)
  for (const [position, token] of tokens.entries()) {
    for (const word of words(token)) {
      const singular = word.replace(/s$/, '')
      terms.forEach((term, index) => {
        const exact = singular === term.replace(/s$/, '')
        if (exact || termMatchers[index]?.test(word)) {
          hits.push({ position, index, weight: exact ? 1 : 0.72 })
        }
      })
    }
  }
  if (!hits.length) return { score: 0, focus: 0 }
  let best = 0
  let focus = hits[0].position
  for (const [i, hit] of hits.entries()) {
    const window = new Map()
    for (let j = i; j < hits.length && hits[j].position - hit.position <= 32; j++) {
      const current = hits[j]
      window.set(current.index, Math.max(window.get(current.index) || 0, current.weight))
    }
    const weight = [...window.values()].reduce((sum, value) => sum + value, 0)
    const score = weight * (window.size > 1 ? 1.45 : 0.62)
    if (score > best) {
      best = score
      focus = hit.position
    }
  }
  let score = best / Math.max(terms.length, 2)
  if (terms.some((term) => volunteer.test(term))) {
    const declaration = tokens.findIndex((token, index) => {
      if (!/^(me|soy)$/.test(words(token)[0] || '')) return false
      return /^(me (presento|ofrezco|postulo)( como)?|soy) voluntari[ao]\b/.test(words(tokens.slice(index, index + 5).join(' ')).join(' '))
    })
    const related = hits.some((hit) => !volunteer.test(terms[hit.index]) && Math.abs(hit.position - declaration) <= 24)
    if (declaration >= 0 && (related || terms.every((term) => volunteer.test(term)))) {
      score += 1.5
      focus = declaration
    }
  }
  return { score, focus }
}

function positionResult(fragment, focus) {
  const tokens = fragment.text.split(/\s+/)
  const begin = Math.max(0, focus - 12)
  const excerpt = tokens.slice(begin, focus + 42)
  return { ...fragment, start: fragment.start + begin, text: excerpt.join(' ') }
}

function requestedChapter(question) {
  const match = words(question)
    .join(' ')
    .match(/\b(?:capitulo|chapter|cap)\s*(?:numero\s*)?(\d{1,3}|[ivxlc]+|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/)
  if (!match) return null
  const names = new Map(['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'].map((name, index) => [name, index + 1]))
  if (names.has(match[1])) return names.get(match[1])
  if (/^\d+$/.test(match[1])) return Number(match[1])
  const values = { i: 1, v: 5, x: 10, l: 50, c: 100 }
  let total = 0
  let previous = 0
  for (const character of [...match[1]].reverse()) {
    const value = values[character]
    if (!value) return null
    if (value < previous) total -= value
    else {
      total += value
      previous = value
    }
  }
  return total || null
}

function isRequestedChapter(fragment, chapter) {
  const heading = words(fragment.chapter).join(' ')
  if (!heading) return false
  return requestedChapter(heading) === chapter || requestedChapter('chapter ' + heading) === chapter
}

function chapterCoverage(fragments, maximum = 12) {
  const sections = new Map()
  for (const fragment of fragments) {
    const section = sections.get(fragment.section) || { fragment, words: [], end: fragment.start }
    section.words.push(...fragment.text.split(/\s+/).slice(Math.max(0, section.end - fragment.start)))
    section.end = fragment.end
    sections.set(fragment.section, section)
  }
  const passages = []
  for (const { fragment, words: tokens } of sections.values()) {
    for (let start = 0; start < tokens.length; start += 300) {
      passages.push({ ...fragment, start: fragment.start + start, end: fragment.start + Math.min(start + 300, tokens.length), text: tokens.slice(start, start + 300).join(' ') })
    }
  }
  if (passages.length <= maximum) return passages
  return Array.from({ length: maximum }, (_, index) => ({ ...passages[Math.round((index * (passages.length - 1)) / (maximum - 1))], partialChapter: true }))
}

function epubFiles(item) {
  if (item.isMissing || item.mediaType !== 'book') return []
  const files = [...(item.libraryFiles || []), item.media?.ebookFile].filter((file) => file?.metadata?.path && path.extname(file.metadata.path).toLowerCase() === '.epub')
  return [...new Map(files.map((file) => [String(file.ino), file])).values()]
}

class OllamaError extends Error {
  constructor(message, retryable = true) {
    super(message)
    this.retryable = retryable
  }
}

class EpubSearchManager {
  constructor({ model = embeddingModel(), keepAlive = -1 } = {}) {
    this.model = model
    this.keepAlive = keepAlive
  }

  metadata = new Map()
  graph = null
  indexCache = new Map()
  cachedBytes = 0
  jobs = new Map()
  queryCount = 0
  running = false
  paused = false
  saved = Promise.resolve()
  progress = 0
  wakeTimer = null
  claimed = new Set()
  embeddingLanes = []
  metadataLanes = []

  async start({ directory, resolveItem, resolveCatalog, url }) {
    const address = new URL((url || '127.0.0.1:11434').replace(/^(?!https?:\/\/)/, 'http://'))
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) || address.username || address.password) throw new Error('EPUB search requires a local Ollama server')
    this.url = address.origin
    this.directory = directory
    this.resolveItem = resolveItem
    this.resolveCatalog = resolveCatalog
    this.abort = new AbortController()
    await fs.mkdir(directory, { recursive: true })
    try {
      const saved = JSON.parse(await fs.readFile(this.jobFile, 'utf8'))
      this.jobs = new Map(
        saved.jobs.map((job) => {
          if (!saved.protectionVersion && job.failed && !job.protected) delete job.failed
          return [job.key, job]
        })
      )
      this.paused = !!saved.paused
    } catch (error) {
      if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not restore the queue', error.message)
    }
    try {
      this.metadata = new Map(JSON.parse(await fs.readFile(this.metadataPath, 'utf8')))
    } catch (error) {
      if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not load metadata index', error.message)
    }
    this.pool = new OllamaWorkerPool(directory, this.url)
    await this.pool.start()
    this.running = true
    this.graph = new GraphRagManager(this, epubFiles)
    await this.graph.start()
    this.warmup = this.warm()
    this.keepWarmTimer = setInterval(() => {
      if (!this.active && !this.graph?.active && !this.queryCount && !this.warmup) this.warmup = this.warm()
      this.refreshMetadata()
    }, 45000)
    this.keepWarmTimer.unref()
    this.refreshMetadata()
    this.schedule()
    this.backfill = this.queueRequestedBackfill()
      .then(() => this.queueForIndexVersion())
      .catch((error) => {
        if (this.running) Logger.warn('[EpubSearch] Could not queue index upgrade', error.message)
      })
  }

  async stop() {
    if (!this.running) return
    this.running = false
    this.abort.abort()
    this.embeddingLanes.forEach((lane) => lane.abort.abort())
    this.metadataLanes.forEach((lane) => lane.abort.abort())
    await this.graph?.stop()
    clearInterval(this.keepWarmTimer)
    clearTimeout(this.wakeTimer)
    this.wakeTimer = null
    await Promise.allSettled([this.worker, this.warmup, this.saved, this.metadataWorker, this.backfill, this.resuming])
    await this.pool?.stop()
  }

  get jobFile() {
    return path.join(this.directory, 'queue.json')
  }

  indexPath(key) {
    return path.join(this.directory, key + '.bin')
  }

  key(id, ino) {
    return createHash('sha256')
      .update(JSON.stringify([id, String(ino)]))
      .digest('hex')
  }

  async atomicWrite(file, bytes) {
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temporary, bytes, { flag: 'wx' })
      await fs.rename(temporary, file)
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {})
    }
  }

  persist() {
    const state = JSON.stringify({ protectionVersion: 1, paused: this.paused, jobs: [...this.jobs.values()] })
    const write = this.saved.then(() => this.atomicWrite(this.jobFile, state))
    this.saved = write.catch((error) => Logger.error('[EpubSearch] Could not save queue', error.message))
    return write
  }

  async signature(file) {
    const { size, mtimeMs } = await fs.stat(file.metadata.path)
    return JSON.stringify([indexVersion, this.model, dimensions, file.metadata.path, size, mtimeMs])
  }

  async readIndex(key, signature) {
    let bytes
    try {
      bytes = await fs.readFile(this.indexPath(key))
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    try {
      const length = bytes.readUInt32LE(0)
      const offset = length + 4
      const meta = JSON.parse(bytes.toString('utf8', 4, offset))
      if (meta.signature !== signature || bytes.length !== offset + meta.fragments.length * dimensions * 4) return null
      return { fragments: meta.fragments, bytes, offset }
    } catch {
      return null
    }
  }

  async queueItems(items, { retryFailed = false, urgent = false } = {}) {
    if (!this.running) return 0
    let added = 0
    for (const item of items) {
      for (const file of epubFiles(item)) {
        const key = this.key(item.id, file.ino)
        let signature
        try {
          signature = await this.signature(file)
        } catch (error) {
          if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not read an EPUB', error.message)
          continue
        }
        if (await this.readIndex(key, signature)) continue
        const existing = this.jobs.get(key)
        if (existing?.signature === signature && (!existing.failed || existing.protected || !retryFailed)) {
          if (urgent && !existing.failed && !existing.urgent) {
            existing.urgent = true
            added++
          }
          continue
        }
        this.jobs.set(key, { key, id: item.id, ino: String(file.ino), libraryId: item.libraryId, signature, urgent })
        added++
      }
    }
    if (added) {
      this.graph?.interrupt()
      await this.persist()
      this.schedule()
    }
    const graphAdded = await this.graph?.queueItems(items, { retryFailed }) || 0
    return Math.max(added, graphAdded)
  }

  /**
   * Pause background indexing while a user-facing Ollama request (RAG answer) runs,
   * the same way searches do. Call the returned function exactly once when finished.
   */
  holdIndexing() {
    this.queryCount++
    this.graph?.interrupt()
    this.embeddingLanes.forEach((lane) => lane.abort.abort())
    this.metadataLanes.forEach((lane) => lane.abort.abort())
    let released = false
    const release = () => {
      if (released) return
      released = true
      this.queryCount--
      if (!this.queryCount && this.pool?.enabled) {
        this.resuming = this.pool.unload(this.url, [this.model, normalizeModel(global.ServerSettings?.epubAnswerModel)])
          .catch(() => {}).finally(() => { this.resuming = null; if (!this.queryCount) this.schedule() })
      } else if (!this.queryCount) this.schedule()
    }
    release.ready = this.pool?.enabled ? Promise.allSettled([this.worker, this.graph?.worker, this.metadataWorker, this.resuming]).then(() => this.pool.yieldMemory()) : Promise.resolve()
    return release
  }

  async setPaused(paused) {
    this.paused = paused
    if (paused) {
      this.graph?.interrupt()
      this.embeddingLanes.forEach((lane) => lane.abort.abort())
      this.metadataLanes.forEach((lane) => lane.abort.abort())
    }
    await this.persist()
    if (!paused) this.schedule()
  }

  status(canAccess = () => true) {
    const jobs = [...this.jobs.values()].filter((job) => canAccess(job.libraryId))
    const lanes = activeLanes(this).filter((lane) => canAccess(lane.active.libraryId))
    const first = lanes[0]
    const activeKeys = new Set(lanes.map((lane) => lane.active.key))
    const active = !!first
    return {
      embeddingModel: this.model,
      paused: this.paused,
      queued: jobs.filter((job) => !job.failed && !activeKeys.has(job.key)).length,
      failed: jobs.filter((job) => job.failed && !job.protected).length,
      protected: jobs.filter((job) => job.protected).length,
      active: !!active,
      progress: first?.progress || 0,
      ollamaReady: !!this.ollamaReady,
      enabled: this.running,
      activeTitle: first?.activeTitle || null,
      workerCount: this.pool?.enabled ? this.pool.available.length : 1,
      workers: lanes.map((lane) => ({ id: lane.slot?.id || 'default', label: lane.slot?.label || null, title: lane.activeTitle || null, progress: lane.progress || 0 })),
      gpuWorkers: this.pool?.status() || [],
      graph: this.graph?.status(canAccess) || null
    }
  }

  async listModels() {
    const data = await this.ollama('/api/tags', undefined, 5000)
    if (!Array.isArray(data.models)) throw new OllamaError('Unexpected model list', false)
    const names = data.models.map((model) => model?.name || model?.model).filter((name) => typeof name === 'string' && /^[A-Za-z0-9._:/-]{1,100}$/.test(name))
    return [...new Set(names)].sort((a, b) => a.localeCompare(b))
  }

  async ollama(route, body, timeoutMs = 90000) {
    try {
      const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(timeoutMs)])
      const response = await fetch(this.url + route, {
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
        signal
      })
      if (!response.ok) throw new OllamaError('Ollama returned ' + response.status, ![400, 413, 422].includes(response.status))
      return await response.json()
    } catch (error) {
      if (this.abort.signal.aborted) throw error
      if (error instanceof OllamaError) throw error
      throw new OllamaError('Ollama is unavailable')
    }
  }

  async embed(input) {
    const data = await this.ollama('/api/embed', { model: this.model, dimensions, input, keep_alive: this.pool?.enabled && !this.slot ? 0 : this.keepAlive, truncate: false, options: { num_ctx: 2048 } }, this.slot ? 180000 : 90000)
    const expected = Array.isArray(input) ? input.length : 1
    if (data.embeddings?.length !== expected || data.embeddings.some((vector) => vector.length !== dimensions || !vector.every(Number.isFinite))) {
      throw new OllamaError('Unexpected embedding dimensions', false)
    }
    this.ollamaReady = true
    return data.embeddings
  }

  async warm() {
    try {
      if (this.pool?.enabled) { this.ollamaReady = this.pool.available.length > 0; return }
      const data = await this.ollama('/api/ps')
      if (!this.ollamaReady || !data.models?.some(({ name }) => name === this.model)) await this.embed('Búsqueda de pasajes en el libro')
      this.ollamaReady = true
    } catch {
      this.ollamaReady = false
    } finally {
      this.warmup = null
    }
  }

  schedule(wait = 0) {
    if (!this.running || this.paused || this.queryCount || this.resuming || this.worker || this.wakeTimer || ![...this.jobs.values()].some((job) => !job.failed)) return
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null
      this.worker = this.work()
        .catch((error) => {
          Logger.error('[EpubSearch] Worker failed', error.message)
          return 15000
        })
        .then((retry) => {
          this.worker = null
          this.schedule(retry)
        })
    }, wait)
    this.wakeTimer.unref()
  }

  async work() {
    await this.warmup
    await this.metadataWorker
    if (!this.pool?.enabled) return this.workSingle()
    await this.graph?.worker
    if (this.queryCount) return 500
    if (!this.pool.available.length) return 15000
    this.embeddingLanes = this.pool.available.map((slot) => embeddingLane(this, slot))
    try { return Math.max(...await Promise.all(this.embeddingLanes.map((lane) => lane.workSingle()))) }
    finally { this.embeddingLanes = [] }
  }

  async workSingle() {
    while (this.running && !this.paused) {
      const pending = [...this.jobs.values()].filter((candidate) => !candidate.failed && !this.claimed.has(candidate.key))
      const job = pending.find((candidate) => candidate.urgent) || pending[0]
      if (!job) break
      this.claimed.add(job.key)
      this.active = job
      this.progress = 0
      try {
        const item = await this.resolveItem(job.id)
        this.activeTitle = item?.media?.metadata?.title || item?.media?.title || item?.title || null
        const file = item && epubFiles(item).find(({ ino }) => String(ino) === job.ino)
        if (file) {
          const signature = await this.signature(file)
          if (!(await this.readIndex(job.key, signature))) {
            const finished = await this.build(job, file, signature)
            if (!finished) return this.paused || !this.running ? 0 : 500
          }
        }
        if (this.jobs.get(job.key) === job) this.jobs.delete(job.key)
      } catch (error) {
        if (!this.running) break
        if (this.abort?.signal.aborted) return this.paused ? 0 : 500
        if (error instanceof OllamaError && error.retryable) {
          this.ollamaReady = false
          return 15000
        }
        if (error.code === 'ENOENT') {
          if (this.jobs.get(job.key) === job) this.jobs.delete(job.key)
        } else if (error.code === 'EPUB_PROTECTED') {
          job.failed = true
          job.protected = true
          Logger.info('[EpubSearch] Skipped protected EPUB for item', job.id)
        } else {
          job.failed = true
          Logger.warn('[EpubSearch] Indexing failed for item', job.id, error.message)
        }
      } finally {
        this.claimed.delete(job.key)
        this.active = null
        this.activeTitle = null
        this.progress = 0
        if (this.running) await this.persist()
      }
    }
    return 0
  }

  async build(job, file, signature) {
    const fragments = await extractEpubFragments(file.metadata.path)
    const vectors = Buffer.alloc(fragments.length * dimensions * 4)
    let position = 0
    for (let offset = 0; offset < fragments.length; offset += batchSize) {
      while (this.running && !this.paused && this.queryCount && !this.abort.signal.aborted) await delay(40)
      if (!this.running || this.paused || this.abort.signal.aborted || this.jobs.get(job.key) !== job) return false
      const batch = fragments.slice(offset, offset + batchSize)
      const embeddings = await this.embed(batch.map(({ text, chapter }) => (chapter ? chapter + '\n' : '') + text))
      for (const vector of embeddings) {
        for (const value of vector) {
          vectors.writeFloatLE(value, position)
          position += 4
        }
      }
      this.progress = Math.min(offset + batchSize, fragments.length) / fragments.length
    }
    if (this.abort.signal.aborted || this.jobs.get(job.key) !== job || signature !== (await this.signature(file))) return false
    const meta = Buffer.from(JSON.stringify({ signature, fragments }))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(meta.length, 0)
    await this.atomicWrite(this.indexPath(job.key), Buffer.concat([header, meta, vectors]))
    return true
  }

  async queueRequestedBackfill() {
    if (!this.resolveCatalog) return
    const request = path.join(this.directory, 'catalog-backfill.pending')
    try {
      await fs.access(request)
      const catalog = await this.resolveCatalog()
      if (!this.running) return
      await this.queueItems(catalog)
      if (this.running) await fs.rm(request, { force: true })
    } catch (error) {
      if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not queue existing library', error.message)
    }
  }

  async queueForIndexVersion() {
    if (!this.resolveCatalog) return
    const format = JSON.stringify({ indexVersion, model: this.model, dimensions })
    try {
      if ((await fs.readFile(this.formatPath, 'utf8')) === format) return
    } catch (error) {
      if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not read index format', error.message)
    }
    const catalog = await this.resolveCatalog()
    if (!this.running) return
    await this.queueItems(catalog, { retryFailed: true })
    if (this.running) await this.atomicWrite(this.formatPath, format)
  }

  get metadataPath() {
    return path.join(this.directory, 'catalog-v1.json')
  }

  get formatPath() {
    return path.join(this.directory, 'format.json')
  }

  metadataSignature(item) {
    return createHash('sha256')
      .update(JSON.stringify([this.model, dimensions, 1, item.title, item.description]))
      .digest('hex')
  }

  refreshMetadata() {
    if (!this.running || this.paused || !this.resolveCatalog || this.metadataWorker || this.worker || this.queryCount || this.resuming || this.graph?.active) return
    this.metadataWorker = this.buildMetadata()
      .catch((error) => {
        if (this.running && !(error instanceof OllamaError) && error.name !== 'AbortError') Logger.warn('[EpubSearch] Could not index book metadata', error.message)
      })
      .finally(() => {
        this.metadataWorker = null
      })
  }

  async buildMetadata() {
    await this.warmup
    const books = await this.resolveCatalog()
    const ids = new Set(books.map((item) => item.id))
    let changed = false
    for (const id of this.metadata.keys()) {
      if (!ids.has(id)) {
        this.metadata.delete(id)
        changed = true
      }
    }
    const pending = books.map((item) => ({ item, signature: this.metadataSignature(item) })).filter(({ item, signature }) => this.metadata.get(item.id)?.signature !== signature)
    if (this.pool?.enabled && !this.pool.available.length) return
    const embedders = this.pool?.enabled ? this.pool.available.map((slot) => embeddingLane(this, slot)) : [this]
    this.metadataLanes = embedders.filter((lane) => lane !== this)
    let next = 0
    try {
      const results = await Promise.allSettled(embedders.map(async (embedder) => {
        while (next < pending.length && this.running && !this.paused && !embedder.abort.signal.aborted) {
          if (this.queryCount || (next > 0 && this.worker)) break
          const batch = pending.slice(next, next += batchSize)
          const embedded = await embedder.embed(batch.map(({ item }) => (item.title + '\n' + item.description).slice(0, 1300)))
          for (const [index, { item, signature }] of batch.entries()) {
            this.metadata.set(item.id, { signature, vector: embedded[index] })
          }
          changed = true
        }
      }))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) throw failure.reason
    } finally {
      this.metadataLanes = []
      if (changed) await this.atomicWrite(this.metadataPath, JSON.stringify([...this.metadata]))
    }
  }

  async cachedIndex(item, file) {
    const key = this.key(item.id, file.ino)
    const signature = await this.signature(file)
    const existing = this.indexCache.get(key)
    const index = existing?.signature === signature ? existing.index : await this.readIndex(key, signature)
    const current = this.indexCache.get(key)
    if (current) {
      this.indexCache.delete(key)
      this.cachedBytes -= current.index.bytes.length
    }
    if (!index) return null

    this.indexCache.set(key, { signature, index })
    this.cachedBytes += index.bytes.length
    while (this.cachedBytes > 384 * 1024 * 1024 && this.indexCache.size) {
      const oldestKey = this.indexCache.keys().next().value
      this.cachedBytes -= this.indexCache.get(oldestKey).index.bytes.length
      this.indexCache.delete(oldestKey)
    }
    return index
  }

  async searchLibrary(items, query, offset, { expandContext = false } = {}) {
    if (!this.running) return { status: 'unavailable' }
    const release = this.holdIndexing()
    try {
      await release.ready
      const [vector, titleVector] = await this.embed(['Instruct: Retrieve the scene in a novel where the described event happens.\nQuery: ' + query, 'Instruct: Retrieve a book whose title or plot description matches this request.\nQuery: ' + query])
      const terms = [...new Set(words(query).filter((word) => word.length > 2 && !stopWords.has(word)))].slice(0, 12)
      const passages = []
      const titles = []
      let epubBooks = 0
      let indexedBooks = 0
      let indexedTitles = 0
      // Bound concurrent reads so a large library does not open every index at once.
      for (let i = 0; i < items.length; i += 6) {
        await Promise.all(
          items.slice(i, i + 6).map(async (item) => {
            const book = { id: item.id, title: item.title, libraryId: item.libraryId }
            const meta = this.metadata.get(item.id)
            const evidence = lexicalEvidence(item.title + ' ' + item.description, terms)
            const metadataReady = meta?.signature === this.metadataSignature(item)
            if (metadataReady) indexedTitles++
            const titleExact = item.title.toLowerCase().includes(query.toLowerCase()) ? 0.55 : 0
            const titleScore = titleExact + (metadataReady ? titleVector.reduce((score, value, j) => score + value * meta.vector[j], 0) : 0) + evidence.score * 0.32
            if (titleScore >= 0.3) titles.push({ ...book, score: titleScore, description: item.description.slice(0, 280) })

            const files = epubFiles(item)
            if (!files.length) return
            epubBooks++
            let indexed = false
            for (const file of files) {
              const index = await this.cachedIndex(item, file).catch((error) => {
                if (error.code !== 'ENOENT') Logger.warn('[EpubSearch] Could not read index', error.message)
                return null
              })
              if (!index) continue
              indexed = true
              const graph = await this.graph?.get(item, file)
              for (const hit of this.rank(index, vector, terms, 0.38, false, graph, query, expandContext).slice(0, 16)) {
                passages.push({ ...hit, book, fileId: String(file.ino) })
              }
            }
            if (indexed) indexedBooks++
          })
        )
      }
      const orderedPassages = passages.sort((a, b) => b.score - a.score || a.book.id.localeCompare(b.book.id) || a.section - b.section || a.start - b.start)
      const orderedTitles = titles.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      const relevant = (matches) => matches.filter(({ score }) => score >= matches[0].score - 0.19)
      const selectedPassages = relevant(orderedPassages)
      const selectedTitles = relevant(orderedTitles)
      return {
        status: 'ready',
        indexedBooks,
        epubBooks,
        indexedTitles,
        totalTitles: items.length,
        titleCount: selectedTitles.length,
        passageCount: selectedPassages.length,
        titles: selectedTitles.slice(offset, offset + 12),
        passages: selectedPassages.slice(offset, offset + 12)
      }
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error
      this.ollamaReady = false
      return { status: 'unavailable' }
    } finally {
      release()
    }
  }

  rank(index, vector, terms, minimum = 0.25, relative = true, graph = null, query = '', expandContext = false) {
    const graphEvidence = graphScores(graph, vector, query)
    const scored = index.fragments.map((fragment, i) => {
      let score = 0
      const begin = index.offset + i * dimensions * 4
      for (let j = 0; j < dimensions; j++) score += vector[j] * index.bytes.readFloatLE(begin + j * 4)
      score += 0.3 * (graphEvidence.get(i) || 0)
      return { fragment, position: i, score, graphMethod: graphEvidence.get(i) ? (graph.method || this.graph?.method) : null }
    })
    // Whole-library queries only need lexical scoring for the strongest semantic candidates.
    let candidates = scored
    if (!relative) {
      scored.sort((a, b) => b.score - a.score)
      candidates = scored.slice(0, 64)
      if (terms.some((term) => volunteer.test(term))) {
        candidates.push(...scored.slice(64).filter(({ fragment }) => /(?:me\s+(?:presento|ofrezco|postulo)(?:\s+como)?|soy)\s+voluntari[ao]/iu.test(fragment.text)))
      }
    }
    for (const entry of candidates) {
      const evidence = lexicalEvidence(entry.fragment.text, terms)
      entry.score += 0.36 * evidence.score
      entry.focus = evidence.focus
    }
    candidates.sort((a, b) => b.score - a.score)
    const cutoff = relative ? Math.max(minimum, (candidates[0]?.score || 0) - 0.19) : minimum
    const selected = []
    const bySection = new Map()
    for (const { fragment, position, score, focus, graphMethod } of candidates) {
      if (score < cutoff) break
      const section = bySection.get(fragment.section) || []
      if (section.some((other) => fragment.start < other.end && other.start < fragment.end)) continue
      section.push(fragment)
      bySection.set(fragment.section, section)
      selected.push({ ...(graphMethod || expandContext ? fragment : positionResult(fragment, focus)), score, graphMethod,
        ...(expandContext ? { contextPassages: expandContextWindow(index.fragments, position) } : {}) })
    }
    return selected
  }

  async search(item, file, query, limit, offset, { expandContext = false } = {}) {
    if (!this.running) return { status: 'unavailable' }
    this.graph?.interrupt()
    const key = this.key(item.id, file.ino)
    const signature = await this.signature(file)
    const index = await this.readIndex(key, signature)
    if (!index) {
      await this.queueItems([{ id: item.id, libraryId: item.libraryId, mediaType: 'book', libraryFiles: [file] }], { urgent: true })
      const job = this.jobs.get(key)
      const lane = activeLanes(this).find((entry) => entry.active.key === key)
      return { status: job?.protected ? 'protected' : job?.failed ? 'failed' : this.paused ? 'paused' : 'indexing', progress: lane?.progress || 0 }
    }

    const chapter = requestedChapter(query)
    if (chapter) {
      const fragments = index.fragments.filter((fragment) => isRequestedChapter(fragment, chapter))
      if (fragments.length) {
        const results = chapterCoverage(fragments).map((fragment) => ({ ...fragment, score: 1, chapterCoverage: true }))
        return { status: 'ready', total: results.length, results: results.slice(offset, offset + limit) }
      }
      return { status: 'ready', total: 0, results: [] }
    }

    const release = this.holdIndexing()
    try {
      await release.ready
      const [vector] = await this.embed('Instruct: Retrieve the scene in a novel where the described event happens.\nQuery: ' + query)
      const terms = [...new Set(words(query).filter((word) => word.length > 2 && !stopWords.has(word)))].slice(0, 12)
      const graph = await this.graph?.get(item, file)
      const selected = this.rank(index, vector, terms, 0.25, true, graph, query, expandContext)
      return { status: 'ready', total: selected.length, results: selected.slice(offset, offset + limit) }
    } catch (error) {
      if (!(error instanceof OllamaError)) throw error
      this.ollamaReady = false
      return { status: 'unavailable' }
    } finally {
      release()
    }
  }
}

module.exports = new EpubSearchManager()
module.exports.EpubSearchManager = EpubSearchManager
module.exports.requestedChapter = requestedChapter
module.exports.isRequestedChapter = isRequestedChapter
module.exports.chapterCoverage = chapterCoverage
