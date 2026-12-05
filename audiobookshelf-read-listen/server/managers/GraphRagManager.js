const fs = require('node:fs/promises')
const path = require('node:path')
const { graphSignature } = require('../utils/graphRag')
const { runGraphWorker } = require('../utils/graphRagProcess')
const { indexingModel } = require('../utils/epubModels')
const { GraphRagTiming, wordCount } = require('../utils/graphRagTiming')
const { graphLane } = require('../utils/epubWorkerLanes')

class GraphRagManager {
  constructor(owner, files, runner = runGraphWorker, now = Date.now) {
    this.owner = owner
    this.files = files
    this.runWorker = runner
    this.jobs = new Map()
    this.cache = new Map()
    this.saved = Promise.resolve()
    this.ready = false
    this.timing = new GraphRagTiming(now)
    this.lanes = new Map()
    this.savedTimings = Promise.resolve()
  }

  get method() { return global.ServerSettings?.epubSearchMethod || 'vector' }
  get model() { return indexingModel() }
  get directory() { return path.join(this.owner.directory, 'graphrag') }
  get queuePath() { return path.join(this.directory, 'queue.json') }
  get timingPath() { return path.join(this.directory, 'timings.json') }
  get python() { return process.env.ABS_GRAPHRAG_PYTHON || path.join(this.owner.directory, 'graphrag-runtime', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python') }
  language(item) { return item.media?.metadata?.language || item.media?.language || item.language || '' }
  async signature(item, file, method) { return graphSignature(await this.owner.signature(file), method, this.model, this.language(item)) }
  folder(key, method, signature) {
    if (!['standard', 'fast'].includes(method) || !/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(signature)) throw new Error('Invalid graph index path')
    return path.join(this.directory, method, key, signature)
  }

  async start() {
    await fs.mkdir(this.directory, { recursive: true })
    try { this.jobs = new Map(JSON.parse(await fs.readFile(this.queuePath, 'utf8')).map((job) => [job.key, job])) }
    catch (error) { if (error.code !== 'ENOENT') this.error = 'queue-invalid' }
    try { this.timing.restore(JSON.parse(await fs.readFile(this.timingPath, 'utf8'))) }
    catch (error) { if (error.code !== 'ENOENT') this.error = 'timing-invalid' }
    this.probing = this.probe().finally(() => { this.probing = null })
    this.timer = setInterval(() => this.tick(), 2000)
    this.timer.unref()
    if (this.method !== 'vector') this.backfill = this.queueCatalog().catch(() => { this.error = 'catalog-unavailable' })
  }

  async probe() {
    this.lastProbe = Date.now()
    this.probeController = new AbortController()
    try {
      const result = await this.runWorker(this.python, this.owner.directory, ['--probe'], this.probeController.signal)
      this.ready = result.version === '3.3.0'
      this.error = this.ready ? null : 'runtime-missing'
    } catch { this.ready = false; this.error = 'runtime-missing' }
  }

  persist() {
    const data = JSON.stringify([...this.jobs.values()])
    this.saved = this.saved.catch(() => {}).then(() => this.owner.atomicWrite(this.queuePath, data))
    return this.saved
  }

  persistTimings() {
    const data = JSON.stringify(this.timing.samples)
    this.savedTimings = this.savedTimings.catch(() => {}).then(() => this.owner.atomicWrite(this.timingPath, data))
    return this.savedTimings
  }

  syncActive() {
    const lane = [...this.lanes.values()].find((entry) => entry.active)
    this.active = lane?.active || null
    this.activeTitle = lane?.activeTitle || null
  }

  async queueCatalog() {
    this.interrupt()
    if (this.method !== 'vector' && this.owner.resolveCatalog) await this.queueItems(await this.owner.resolveCatalog(), { retryFailed: true })
  }

  settingsChanged() {
    this.backfill = this.queueCatalog().catch(() => { this.error = 'catalog-unavailable' })
  }

  async queueItems(items, { retryFailed = false } = {}) {
    const method = this.method
    if (method === 'vector' || !this.owner.running) return 0
    let added = 0
    let updated = false
    for (const item of items) for (const file of this.files(item)) {
      const sourceKey = this.owner.key(item.id, file.ino)
      const key = method + '-' + sourceKey
      try {
        const signature = await this.signature(item, file, method)
        const folder = this.folder(sourceKey, method, signature)
        if (await fs.access(path.join(folder, 'graph.json')).then(() => true, () => false)) continue
        const previous = this.jobs.get(key)
        if (previous?.signature === signature && (!previous.failed || !retryFailed)) {
          if (!previous.words) { await this.measureJob(previous, item, file); updated = true }
          continue
        }
        const job = { key, sourceKey, id: item.id, ino: String(file.ino), libraryId: item.libraryId, method, signature, model: this.model, embeddingModel: this.owner.model }
        await this.measureJob(job, item, file)
        this.jobs.set(key, job)
        added++
      } catch (error) { if (error.code !== 'ENOENT') this.error = 'file-unavailable' }
    }
    if (added || updated) await this.persist()
    return added
  }

  async measureJob(job, item, file) {
    const index = await this.owner.cachedIndex(item, file).catch(() => null)
    job.words = index ? wordCount(index.fragments) : 0
    job.embeddingModel = this.owner.model
  }

  tick() {
    const pooled = !!this.owner.pool?.enabled
    if (!this.owner.running || this.owner.paused || this.owner.queryCount || this.owner.resuming || this.owner.active || this.owner.worker || this.owner.metadataWorker || (!pooled && (this.active || this.worker))) return
    if (!this.ready) {
      if (Date.now() - this.lastProbe > 60000 && !this.probing) this.probing = this.probe().finally(() => { this.probing = null })
      return
    }
    if (pooled) { this.scheduleParallel(); return }
    const job = [...this.jobs.values()].find((job) => job.method === this.method && !job.failed)
    if (job) this.worker = this.work(job).catch(() => { this.error = 'queue-write-failed' }).finally(() => { this.worker = null })
  }

  scheduleParallel() {
    let launched = false
    for (const slot of this.owner.pool.available) {
      if (this.lanes.has(slot.id)) continue
      const activeKeys = new Set([...this.lanes.values()].map((lane) => lane.active?.key))
      const job = [...this.jobs.values()].find((entry) => entry.method === this.method && !entry.failed && !activeKeys.has(entry.key))
      if (!job) continue
      const lane = graphLane(this, slot)
      this.lanes.set(slot.id, lane)
      launched = true
      lane.worker = lane.work(job).catch(() => { this.error = 'queue-write-failed' }).finally(() => { this.lanes.delete(slot.id); this.syncActive() })
    }
    if (launched) {
      const current = Promise.allSettled([...this.lanes.values()].map((lane) => lane.worker)).finally(() => { if (this.worker === current) this.worker = null })
      this.worker = current
    }
  }

  interrupt() {
    this.controller?.abort()
    this.lanes.forEach((lane) => lane.controller?.abort())
  }

  async work(job) {
    this.active = job
    this.controller = new AbortController()
    if (this.parent) this.owner.abort = this.controller
    this.parent?.syncActive()
    this.timing.start(job)
    let completed = false
    try {
      const item = await this.owner.resolveItem(job.id)
      const file = item && this.files(item).find((entry) => String(entry.ino) === job.ino)
      if (!file) { if (this.jobs.get(job.key) === job) this.jobs.delete(job.key); return }
      if (job.signature !== await this.signature(item, file, job.method)) { await this.queueItems([item], { retryFailed: true }); return }
      const folder = this.folder(job.sourceKey, job.method, job.signature)
      if (await fs.access(path.join(folder, 'graph.json')).then(() => true, () => false)) { if (this.jobs.get(job.key) === job) this.jobs.delete(job.key); return }
      const index = await this.owner.cachedIndex(item, file)
      if (!index) throw new Error('base-index-unavailable')
      job.words = wordCount(index.fragments)
      job.embeddingModel = this.owner.model
      this.activeTitle = item.media?.metadata?.title || item.media?.title || item.title || ''
      this.parent?.syncActive()
      await fs.mkdir(folder, { recursive: true })
      const input = path.join(folder, 'input.json')
      await this.owner.atomicWrite(input, JSON.stringify({ bookId: job.id, bookTitle: item.media?.title || item.title || '', method: job.method, model: job.model, embeddingModel: this.owner.model, url: this.owner.url, language: this.language(item), fragments: index.fragments }))
      await this.runWorker(this.python, this.owner.directory, ['--index', input], this.controller.signal)
      const graph = JSON.parse(await fs.readFile(path.join(folder, 'export.json'), 'utf8'))
      await this.embedGraph(graph)
      if (this.controller.signal.aborted || job.signature !== await this.signature(item, file, job.method)) return
      await this.owner.atomicWrite(path.join(folder, 'graph.json'), JSON.stringify({ ...graph, signature: job.signature, method: job.method }))
      if (this.jobs.get(job.key) === job) this.jobs.delete(job.key)
      this.error = null
      completed = true
    } catch (error) {
      if (!this.controller.signal.aborted) { job.failed = true; (this.parent || this).error = 'indexing-failed' }
    } finally {
      if (this.timing.finish(job, completed)) {
        try { await this.persistTimings() }
        catch { this.error = 'timing-save-failed' }
      }
      this.active = null
      this.activeTitle = null
      this.controller = null
      this.parent?.syncActive()
      await this.persist()
    }
  }

  async embedGraph(graph) {
    const entries = [...graph.nodes, ...graph.communities]
    for (let offset = 0; offset < entries.length; offset += 16) {
      if (this.controller.signal.aborted) throw new Error('interrupted')
      const batch = entries.slice(offset, offset + 16)
      const vectors = await this.owner.embed(batch.map((entry) => (entry.title + '\n' + (entry.description || entry.summary)).slice(0, 3000)))
      batch.forEach((entry, index) => { entry.vector = vectors[index] })
    }
  }

  async get(item, file) {
    if (this.method === 'vector') return null
    try {
      const signature = await this.signature(item, file, this.method)
      if (this.cache.has(signature)) return this.cache.get(signature)
      const folder = this.folder(this.owner.key(item.id, file.ino), this.method, signature)
      const graph = JSON.parse(await fs.readFile(path.join(folder, 'graph.json'), 'utf8'))
      if (graph.signature !== signature) return null
      this.cache.set(signature, graph)
      while (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value)
      return graph
    } catch { return null }
  }

  status(canAccess = () => true) {
    const jobs = [...this.jobs.values()].filter((job) => job.method === this.method && canAccess(job.libraryId))
    const pending = jobs.filter((job) => !job.failed)
    const lanes = (this.lanes.size ? [...this.lanes.values()] : [this]).filter((lane) => pending.includes(lane.active))
    const activeJobs = lanes.map((lane) => lane.active)
    const parallelism = this.owner.pool?.enabled ? Math.max(1, this.owner.pool.available.length) : 1
    return { method: this.method, indexingModel: this.model, embeddingModel: this.owner.model, runtimeReady: this.ready, active: !!lanes.length, activeTitle: lanes[0]?.activeTitle || null,
      queued: pending.filter((job) => !activeJobs.includes(job)).length, failed: jobs.filter((job) => job.failed).length,
      workers: lanes.map((lane) => ({ id: lane.slot?.id || 'default', label: lane.slot?.label || null, title: lane.activeTitle || null,
        elapsedSeconds: Math.floor(this.timing.elapsed(lane.active)), remainingSeconds: this.timing.estimate([lane.active], lane.active, canAccess).activeSeconds })),
      workerCount: parallelism, timing: this.timing.estimate(pending, activeJobs[0], canAccess, { parallelism, activeJobs }), paused: !!this.owner.paused, error: this.error || null }
  }

  async stop() {
    clearInterval(this.timer)
    this.probeController?.abort()
    this.interrupt()
    await Promise.allSettled([this.worker, this.saved, this.backfill, this.probing])
    await this.savedTimings
  }
}

module.exports = GraphRagManager
