const { expect } = require('chai')
const sinon = require('sinon')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const GraphRagManager = require('../../../server/managers/GraphRagManager')
const { graphSignature, graphScores } = require('../../../server/utils/graphRag')
const { EpubSearchManager } = require('../../../server/managers/EpubSearchManager')

describe('GraphRAG indexing and evidence', () => {
  let directory, previousSettings, owner, manager
  const file = { ino: '7', metadata: { path: 'fixture.epub' } }
  const item = { id: 'book', libraryId: 'allowed', language: 'es', mediaType: 'book', libraryFiles: [file] }
  const fragments = [{ section: 2, start: 0, end: 3, text: 'Ana finds Luis.' }]

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'abs-graphrag-test-'))
    previousSettings = global.ServerSettings
    global.ServerSettings = { epubSearchMethod: 'standard', epubAnswerModel: 'qwen3:8b' }
    owner = { directory, running: true, model: 'qwen3-embedding:0.6b', url: 'http://127.0.0.1:11434',
      key: () => 'a'.repeat(64), signature: async () => 'epub-v1', atomicWrite: fs.writeFile,
      resolveItem: async () => item, cachedIndex: async () => ({ fragments }),
      embed: async (texts) => texts.map(() => [1, ...Array(255).fill(0)]) }
    const runner = async (python, root, args) => {
      const folder = path.dirname(args[1])
      await fs.writeFile(path.join(folder, 'export.json'), JSON.stringify({ nodes: [{ title: 'Ana', description: 'Finds Luis', fragments: [0] }], edges: [], communities: [] }))
      return {}
    }
    manager = new GraphRagManager(owner, (value) => value.libraryFiles, runner)
    await fs.mkdir(manager.directory, { recursive: true })
  })

  afterEach(async () => {
    global.ServerSettings = previousSettings
    sinon.restore()
    await fs.rm(directory, { recursive: true, force: true })
  })

  it('builds separate signatures for both official methods and model/source changes', () => {
    const signature = graphSignature('v1', 'standard', 'qwen3:8b', 'es')
    expect(graphSignature('v1', 'fast', 'qwen3:8b', 'es')).not.to.equal(signature)
    expect(graphSignature('v1', 'standard', 'other-model', 'es')).not.to.equal(signature)
    expect(graphSignature('v2', 'standard', 'qwen3:8b', 'es')).not.to.equal(signature)
    expect(() => graphSignature('v1', '../bad', 'qwen')).to.throw()
    expect(() => manager.folder('../bad', 'standard', signature)).to.throw()
  })

  it('does not queue graphs for vector-only mode', async () => {
    global.ServerSettings.epubSearchMethod = 'vector'
    expect(await manager.queueItems([item])).to.equal(0)
  })

  it('keeps completed graphs and queued signatures independent of the answering model', async () => {
    await manager.queueItems([item])
    const job = [...manager.jobs.values()][0]
    const signature = job.signature
    global.ServerSettings.epubAnswerModel = 'gpt-oss:20b'
    expect(manager.model).to.equal('qwen3:8b')
    expect(await manager.queueItems([item])).to.equal(0)
    expect([...manager.jobs.values()][0].signature).to.equal(signature)
    await manager.work(job)
    const input = JSON.parse(await fs.readFile(path.join(manager.folder(job.sourceKey, job.method, signature), 'input.json'), 'utf8'))
    expect(input.model).to.equal('qwen3:8b')
    expect(input.embeddingModel).to.equal(owner.model)
    global.ServerSettings.epubAnswerModel = 'another-model:latest'
    expect((await manager.get(item, file)).signature).to.equal(signature)
    expect(await manager.queueItems([item])).to.equal(0)
    expect(manager.status().indexingModel).to.equal('qwen3:8b')
    expect(manager.status().embeddingModel).to.equal(owner.model)
  })

  it('queues FastGraphRAG with the indexing model even when GPT-OSS answers questions', async () => {
    global.ServerSettings.epubSearchMethod = 'fast'
    global.ServerSettings.epubAnswerModel = 'gpt-oss:20b'
    owner.model = 'qwen3-embedding:4b'
    await manager.queueItems([item])
    expect([...manager.jobs.values()][0]).to.include({ model: 'qwen3:8b', embeddingModel: 'qwen3-embedding:4b', method: 'fast' })
  })

  it('persists and deduplicates jobs, retaining separate standard and fast work', async () => {
    expect(await manager.queueItems([item])).to.equal(1)
    expect(await manager.queueItems([item])).to.equal(0)
    global.ServerSettings.epubSearchMethod = 'fast'
    expect(await manager.queueItems([item])).to.equal(1)
    const saved = JSON.parse(await fs.readFile(manager.queuePath, 'utf8'))
    expect(saved.map((job) => job.method)).to.deep.equal(['standard', 'fast'])
    expect(manager.status(() => false).queued).to.equal(0)
    expect(manager.status(() => true).queued).to.equal(1)
  })

  it('runs the pipeline, embeds graph evidence and retains original passage positions', async () => {
    await manager.queueItems([item])
    await manager.work([...manager.jobs.values()][0])
    const graph = await manager.get(item, file)
    expect(graph.method).to.equal('standard')
    expect(graph.nodes[0].vector).to.have.length(256)
    expect(graph.nodes[0].fragments).to.deep.equal([0])
    expect(manager.jobs.size).to.equal(0)
    expect(await manager.queueItems([item])).to.equal(0)
  })

  it('never publishes partial graphs on worker failure and can retry', async () => {
    manager.runWorker = async () => { throw new Error('worker failed') }
    await manager.queueItems([item])
    await manager.work([...manager.jobs.values()][0])
    expect(await manager.get(item, file)).to.equal(null)
    expect(manager.status().failed).to.equal(1)
    expect(await manager.queueItems([item], { retryFailed: true })).to.equal(1)
  })

  it('persists successful timing history and reloads it on restart', async () => {
    let clock = 0
    manager.timing.now = () => clock
    const runner = manager.runWorker
    manager.runWorker = async (...args) => { clock += 120000; return runner(...args) }
    await manager.queueItems([item])
    await manager.work([...manager.jobs.values()][0])
    expect(manager.timing.samples).to.have.length(1)
    expect(JSON.parse(await fs.readFile(manager.timingPath, 'utf8'))[0].seconds).to.equal(120)
    const restarted = new GraphRagManager(owner, (value) => value.libraryFiles, async () => ({ version: '3.3.0' }))
    await restarted.start()
    await restarted.stop()
    expect(restarted.timing.samples).to.deep.equal(manager.timing.samples)
  })

  it('filters active details, timings and failed work with library permissions', async () => {
    await manager.queueItems([item])
    const active = [...manager.jobs.values()][0]
    manager.active = active
    manager.activeTitle = 'Private title'
    manager.timing.start(active)
    manager.jobs.set('failed', { ...active, key: 'failed', failed: true })
    expect(manager.status().queued).to.equal(0)
    expect(manager.status().failed).to.equal(1)
    expect(manager.status().activeTitle).to.equal('Private title')
    const hidden = manager.status(() => false)
    expect(hidden).to.include({ active: false, activeTitle: null, queued: 0, failed: 0 })
    expect(hidden.timing).to.include({ elapsedSeconds: null, activeSeconds: null, totalSeconds: 0, sampledBooks: 0 })
  })

  it('leaves interrupted work queued instead of marking it failed', async () => {
    manager.runWorker = async () => { manager.interrupt(); throw new Error('interrupted') }
    await manager.queueItems([item])
    await manager.work([...manager.jobs.values()][0])
    expect(manager.status().failed).to.equal(0)
    expect(manager.status().queued).to.equal(1)
  })

  it('uses entity and one-hop relationship evidence without fabricating passage IDs', () => {
    const scores = graphScores({ nodes: [{ title: 'Ana', vector: [1, 0], fragments: [3] }], edges: [{ source: 'Ana', target: 'Luis', fragments: [8] }], communities: [] }, [1, 0], 'Ana')
    expect([...scores.keys()]).to.deep.equal([3, 8])
    expect(scores.get(3)).to.be.greaterThan(scores.get(8))
    expect(graphScores(null, [1], 'Ana').size).to.equal(0)
  })

  it('adds graph-supported passages to retrieval and keeps their full original text and offsets', () => {
    const search = new EpubSearchManager()
    const original = { section: 2, start: 104, end: 208, text: Array(104).fill('original').join(' ') }
    const graph = { method: 'standard', nodes: [{ title: 'Ana', vector: [1, ...Array(255).fill(0)], fragments: [0] }], edges: [], communities: [] }
    const index = { fragments: [original], bytes: Buffer.alloc(256 * 4), offset: 0 }
    expect(search.rank(index, [1, ...Array(255).fill(0)], ['ana'])).to.deep.equal([])
    const result = search.rank(index, [1, ...Array(255).fill(0)], ['ana'], 0.25, true, graph, 'Ana')
    expect(result[0].graphMethod).to.equal('standard')
    expect(result[0].text).to.equal(original.text)
    expect(result[0].start).to.equal(104)
  })
})
