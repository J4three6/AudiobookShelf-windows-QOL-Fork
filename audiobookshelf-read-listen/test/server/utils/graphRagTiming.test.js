const { expect } = require('chai')
const { GraphRagTiming, wordCount } = require('../../../server/utils/graphRagTiming')

describe('GraphRAG time estimates', () => {
  let timing, clock
  const job = (values = {}) => ({ method: 'standard', model: 'qwen3:8b', embeddingModel: 'embedding', libraryId: 'allowed', words: 1000, ...values })
  const complete = (value, seconds) => {
    timing.start(value)
    clock += seconds * 1000
    timing.finish(value, true)
  }

  beforeEach(() => {
    clock = 0
    timing = new GraphRagTiming(() => clock)
  })

  it('waits for a successful measurement and returns zero for an empty queue', () => {
    const active = job()
    timing.start(active)
    clock = 20000
    expect(timing.estimate([active], active)).to.include({ activeSeconds: null, elapsedSeconds: 20, averageSeconds: null, totalSeconds: null, sampledBooks: 0 })
    expect(timing.estimate([], null).totalSeconds).to.equal(0)
  })

  it('scales by book length and includes the active book exactly once in the total', () => {
    complete(job(), 100)
    const active = job(), queued = job({ words: 2000 })
    timing.start(active)
    clock += 25000
    expect(timing.estimate([active, queued], active)).to.include({ activeSeconds: 75, elapsedSeconds: 25, totalSeconds: 275, averageSeconds: 150, sampledBooks: 1 })
  })

  it('tracks concurrent book clocks and estimates a two-slot makespan instead of summing serial durations', () => {
    complete(job(), 100)
    const first = job(), second = job(), pending = [first, second, job(), job()]
    timing.start(first); timing.start(second); clock += 25000
    expect(timing.estimate(pending, first, () => true, { parallelism: 2, activeJobs: [first, second] })).to.include({ activeSeconds: 75, totalSeconds: 175, averageSeconds: 100 })
    timing.finish(first, false)
    clock += 10000
    expect(timing.elapsed(first)).to.equal(25)
    expect(timing.elapsed(second)).to.equal(35)
  })

  it('keeps Standard, Fast, chat models and embedding models independent', () => {
    complete(job(), 100)
    for (const changed of [{ method: 'fast' }, { model: 'other' }, { embeddingModel: 'other' }]) {
      expect(timing.estimate([job(changed)], null).totalSeconds).to.equal(null)
    }
  })

  it('uses an observed average for books whose base index is still pending', () => {
    complete(job(), 100)
    complete(job({ words: 2000 }), 200)
    expect(timing.estimate([job({ words: 0 })], null).totalSeconds).to.equal(150)
  })

  it('counts actual work across interruptions but excludes paused/waiting time', () => {
    const value = job()
    timing.start(value)
    clock += 20000
    expect(timing.finish(value, false)).to.equal(false)
    clock += 300000
    timing.start(value)
    clock += 80000
    timing.finish(value, true)
    expect(timing.samples[0].seconds).to.equal(100)
    expect(timing.samples).to.have.length(1)
  })

  it('recalculates an overrun rather than displaying a false zero', () => {
    complete(job(), 100)
    const active = job()
    timing.start(active)
    clock += 110000
    expect(timing.estimate([active, job()], active)).to.include({ activeSeconds: null, totalSeconds: null, averageSeconds: 100 })
  })

  it('restores bounded valid history without accepting corrupt or invalid measurements', () => {
    complete(job(), 100)
    const saved = JSON.parse(JSON.stringify(timing.samples))
    timing.restore([null, {}, ...Array(105).fill(saved[0]), { ...saved[0], seconds: -1 }, { ...saved[0], words: 0 }])
    expect(timing.samples).to.have.length(100)
    expect(timing.estimate([job()], null)).to.include({ totalSeconds: 100, sampledBooks: 20 })
    timing.restore({})
    expect(timing.samples).to.deep.equal([])
  })

  it('does not expose measurements from inaccessible libraries', () => {
    complete(job({ libraryId: 'private' }), 100)
    expect(timing.estimate([job()], null, (id) => id === 'allowed')).to.include({ totalSeconds: null, sampledBooks: 0 })
  })

  it('counts the original text without double counting overlapping passages', () => {
    expect(wordCount([{ section: 0, end: 104 }, { section: 0, end: 156 }, { section: 1, end: 104 }])).to.equal(260)
    expect(wordCount([{ section: 0, end: NaN }])).to.equal(0)
  })
})
