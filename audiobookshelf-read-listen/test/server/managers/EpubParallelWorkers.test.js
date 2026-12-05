const { expect } = require('chai')
const sinon = require('sinon')
const { EpubSearchManager } = require('../../../server/managers/EpubSearchManager')

describe('Parallel embedding workers', () => {
  let manager
  const slots = [{ id: 'gpu0', label: 'GPU 0', url: 'http://127.0.0.1:19001' }, { id: 'gpu1', label: 'GPU 1', url: 'http://127.0.0.1:19002' }]
  function setup(count) {
    manager = new EpubSearchManager()
    manager.url = 'http://127.0.0.1:13000'
    manager.directory = __dirname
    manager.running = true
    manager.abort = new AbortController()
    manager.pool = { enabled: true, available: slots, status: () => slots.map((slot) => ({ ...slot, ready: true })), yieldMemory: sinon.stub().resolves(), unload: sinon.stub().resolves() }
    manager.resolveItem = async (id) => ({ id, mediaType: 'book', media: { title: id }, libraryFiles: [{ ino: id, metadata: { path: id + '.epub' } }] })
    for (let i = 0; i < count; i++) manager.jobs.set('b' + i, { key: 'b' + i, id: 'b' + i, ino: 'b' + i, libraryId: 'lib' + i })
    sinon.stub(manager, 'signature').resolves('signature')
    sinon.stub(manager, 'readIndex').resolves(null)
    sinon.stub(manager, 'persist').resolves()
    sinon.stub(manager, 'schedule')
  }
  afterEach(() => { manager.running = false; sinon.restore() })

  it('runs distinct books concurrently on distinct endpoints, serializes ownership and filters status', async () => {
    setup(4)
    let release, started, inFlight = 0, peak = 0
    const gate = new Promise((resolve) => { release = resolve })
    const ready = new Promise((resolve) => { started = resolve })
    const completed = []
    sinon.stub(manager, 'build').callsFake(async function (job) {
      inFlight++; peak = Math.max(peak, inFlight)
      if (inFlight === 2) started()
      await gate
      completed.push([job.key, this.url]); inFlight--
      return true
    })
    const work = manager.work()
    await ready
    expect(manager.status().workers).to.have.length(2)
    expect(manager.status().queued).to.equal(2)
    expect(manager.status((library) => library === 'lib0').workers.map((worker) => worker.title)).to.deep.equal(['b0'])
    release(); await work
    expect(peak).to.equal(2)
    expect(new Set(completed.map(([key]) => key)).size).to.equal(4)
    expect(new Set(completed.map(([, url]) => url)).size).to.equal(2)
    expect(manager.jobs.size).to.equal(0)
    expect(manager.claimed.size).to.equal(0)
  })

  it('pauses both workers without marking partial work failed and can resume queued books', async () => {
    setup(2)
    let started, count = 0
    const ready = new Promise((resolve) => { started = resolve })
    const build = sinon.stub(manager, 'build').callsFake(function () {
      if (++count === 2) started()
      return new Promise((resolve) => this.abort.signal.addEventListener('abort', () => resolve(false), { once: true }))
    })
    const work = manager.work(); await ready
    await manager.setPaused(true); await work
    expect(manager.jobs.size).to.equal(2)
    expect([...manager.jobs.values()].some((job) => job.failed)).to.equal(false)
    expect(manager.claimed.size).to.equal(0)
    build.resolves(true)
    await manager.setPaused(false); await manager.work()
    expect(manager.jobs.size).to.equal(0)
  })

  it('drains both workers and releases their VRAM before interactive queries proceed', async () => {
    setup(2)
    let started, count = 0
    const ready = new Promise((resolve) => { started = resolve })
    sinon.stub(manager, 'build').callsFake(function () {
      if (++count === 2) started()
      return new Promise((resolve) => this.abort.signal.addEventListener('abort', () => resolve(false), { once: true }))
    })
    const work = manager.work(); manager.worker = work; await ready
    const release = manager.holdIndexing()
    await release.ready
    expect(manager.pool.yieldMemory.calledOnce).to.equal(true)
    expect(manager.jobs.size).to.equal(2)
    expect(manager.claimed.size).to.equal(0)
    expect(manager.queryCount).to.equal(1)
    release(); release()
    await manager.resuming
    expect(manager.queryCount).to.equal(0)
    expect(manager.pool.unload.calledOnce).to.equal(true)
    expect(manager.schedule.called).to.equal(true)
  })

  it('embeds catalog metadata concurrently without duplicating or losing batches', async () => {
    setup(0)
    const books = Array.from({ length: 40 }, (_, index) => ({ id: String(index), title: 'Book ' + index, description: 'Description' }))
    manager.resolveCatalog = async () => books
    sinon.stub(manager, 'atomicWrite').resolves()
    let release, started, inFlight = 0, peak = 0
    const gate = new Promise((resolve) => { release = resolve })
    const ready = new Promise((resolve) => { started = resolve })
    const used = []
    sinon.stub(manager, 'embed').callsFake(async function (texts) {
      used.push(this.url); inFlight++; peak = Math.max(peak, inFlight)
      if (inFlight === 2) started()
      await gate; inFlight--
      return texts.map(() => Array(256).fill(0))
    })
    const work = manager.buildMetadata(); await ready
    release(); await work
    expect(peak).to.equal(2)
    expect(new Set(used).size).to.equal(2)
    expect(manager.metadata.size).to.equal(40)
    expect(manager.metadataLanes).to.have.length(0)
  })
})
