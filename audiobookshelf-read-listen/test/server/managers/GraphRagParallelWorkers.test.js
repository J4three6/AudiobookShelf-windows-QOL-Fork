const { expect } = require('chai')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const GraphRagManager = require('../../../server/managers/GraphRagManager')

describe('Parallel graph workers', () => {
  let directory, manager, owner, settings
  const items = [0, 1, 2].map((i) => ({ id: 'book' + i, libraryId: 'lib' + i, title: 'Book ' + i, language: 'es', libraryFiles: [{ ino: String(i) }] }))
  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'abs-dual-graph-'))
    settings = global.ServerSettings
    global.ServerSettings = { epubSearchMethod: 'fast', epubAnswerModel: 'gpt-oss:20b' }
    owner = { directory, running: true, model: 'qwen3-embedding:4b', url: 'http://127.0.0.1:13000',
      pool: { enabled: true, available: [{ id: 'gpu0', label: 'GPU 0', url: 'http://127.0.0.1:19001' }, { id: 'gpu1', label: 'GPU 1', url: 'http://127.0.0.1:19002' }] },
      key: (id) => createHash('sha256').update(id).digest('hex'), signature: async () => 'source-v1', persist: async () => {}, atomicWrite: fs.writeFile,
      resolveItem: async (id) => items.find((item) => item.id === id), cachedIndex: async () => ({ fragments: [{ section: 0, start: 0, end: 3, text: 'Ana encuentra Luis.' }] }),
      embed: async (texts) => texts.map(() => [1, ...Array(255).fill(0)]) }
  })
  afterEach(async () => { global.ServerSettings = settings; owner.running = false; await manager?.stop(); await fs.rm(directory, { recursive: true, force: true }) })

  it('indexes two books at once using separate model endpoints and publishes every graph once', async () => {
    let release, started, clock = 0
    const gate = new Promise((resolve) => { release = resolve })
    const ready = new Promise((resolve) => { started = resolve })
    const inputs = []
    const runner = async (python, root, args) => {
      const input = JSON.parse(await fs.readFile(args[1], 'utf8'))
      inputs.push(input)
      if (inputs.length === 2) started()
      await gate
      clock += 1000
      await fs.writeFile(path.join(path.dirname(args[1]), 'export.json'), JSON.stringify({ nodes: [{ title: 'Ana', description: 'Encuentra Luis', fragments: [0] }], edges: [], communities: [] }))
    }
    manager = new GraphRagManager(owner, (item) => item.libraryFiles, runner, () => clock)
    await fs.mkdir(manager.directory, { recursive: true }); await manager.queueItems(items)
    manager.ready = true; manager.tick(); await ready
    expect(manager.status().workers).to.have.length(2)
    expect(manager.status().queued).to.equal(1)
    expect(manager.status((library) => library === 'lib0').workers).to.have.length(1)
    release(); await manager.worker
    manager.tick(); await manager.worker
    expect(manager.jobs.size).to.equal(0)
    expect(new Set(inputs.map((input) => input.bookId)).size).to.equal(3)
    expect(new Set(inputs.map((input) => input.url)).size).to.equal(2)
    expect(inputs.every((input) => input.model === 'qwen3:8b')).to.equal(true)
    expect(JSON.parse(await fs.readFile(manager.queuePath, 'utf8'))).to.deep.equal([])
    expect(JSON.parse(await fs.readFile(manager.timingPath, 'utf8'))).to.have.length(3)
    for (const item of items) expect((await manager.get(item, item.libraryFiles[0])).nodes[0].vector).to.have.length(256)
  })

  it('interrupts every active graph worker and retains retryable jobs without publishing partial output', async () => {
    let started, count = 0
    const ready = new Promise((resolve) => { started = resolve })
    const runner = async (python, root, args, signal) => {
      if (++count === 2) started()
      await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('interrupted')), { once: true }))
    }
    manager = new GraphRagManager(owner, (item) => item.libraryFiles, runner)
    await fs.mkdir(manager.directory, { recursive: true }); await manager.queueItems(items)
    manager.ready = true; manager.tick(); await ready
    owner.queryCount = 1; manager.interrupt(); await manager.worker
    expect(manager.jobs.size).to.equal(3)
    expect(manager.status().failed).to.equal(0)
    expect(manager.status().queued).to.equal(3)
    expect(await manager.get(items[0], items[0].libraryFiles[0])).to.equal(null)
  })

  it('reports independent per-GPU elapsed time including saved work and filters it by library access', async () => {
    let clock = 0
    manager = new GraphRagManager(owner, (item) => item.libraryFiles, undefined, () => clock)
    await fs.mkdir(manager.directory, { recursive: true }); await manager.queueItems(items.slice(0, 2))
    const jobs = [...manager.jobs.values()]
    jobs[0].elapsedSeconds = 120
    manager.timing.start(jobs[0]); clock = 30000
    manager.timing.start(jobs[1]); clock = 90000
    jobs.forEach((job, index) => manager.lanes.set('gpu' + index, { active: job, activeTitle: items[index].title, slot: owner.pool.available[index] }))
    expect(manager.status().workers.map((worker) => worker.elapsedSeconds)).to.deep.equal([210, 60])
    const authorized = manager.status((library) => library === 'lib1').workers
    expect(authorized).to.have.length(1)
    expect(authorized[0]).to.include({ title: 'Book 1', elapsedSeconds: 60 })
    expect(manager.status(() => false).workers).to.deep.equal([])
  })
})
