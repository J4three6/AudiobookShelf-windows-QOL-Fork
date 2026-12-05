const { expect } = require('chai')
const path = require('node:path')
const helpers = require(path.resolve('client/utils/epubIndexStatus'))
const strings = require(path.resolve('client/strings/es.json'))
const format = (key, values) => values.reduce((text, value, index) => text.replace('{' + index + '}', String(value)), strings[key])
const graph = (extra = {}) => ({ method: 'fast', runtimeReady: true, active: false, queued: 97, failed: 0, timing: { activeSeconds: null, averageSeconds: null, totalSeconds: null, sampledBooks: 0 }, ...extra })

describe('EPUB indexing method and stage display', () => {
  it('marks exactly the backend-current method in every option list', () => {
    for (const method of ['vector', 'standard', 'fast']) {
      const options = helpers.methodOptions(method, strings, format)
      expect(options.filter((option) => option.label.includes('(actual)')).map((option) => option.value)).to.deep.equal([method])
    }
    expect(strings.LabelGraphRagVector).to.equal('Búsqueda por pasajes')
  })

  it('uses live backend status over stale settings and safely falls back for missing/invalid values', () => {
    expect(helpers.currentMethod(graph(), 'vector')).to.equal('fast')
    expect(helpers.currentMethod(null, 'standard')).to.equal('standard')
    expect(helpers.currentMethod({ method: 'invalid' }, 'invalid')).to.equal('vector')
  })

  it('keeps Fast timings visible while embeddings are active or queued', () => {
    for (const base of [{ active: true, queued: 87 }, { active: false, queued: 1 }]) {
      expect(helpers.graphIndexState(graph(), base, 'vector')).to.include({ method: 'fast', visible: true, showTiming: true, waitingForEmbeddings: true })
    }
    expect(helpers.graphIndexState(graph({ active: true }), { active: false, queued: 0 }, 'vector').waitingForEmbeddings).to.equal(false)
  })

  it('handles pause, completed queues and vector-only mode independently', () => {
    expect(helpers.graphIndexState(graph(), { paused: true }, 'vector').paused).to.equal(true)
    expect(helpers.graphIndexState(graph({ queued: 0 }), {}, 'fast').showTiming).to.equal(false)
    expect(helpers.graphIndexState({ method: 'vector' }, {}, 'fast').visible).to.equal(false)
  })

})
