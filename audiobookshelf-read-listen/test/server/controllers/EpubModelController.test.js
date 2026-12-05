const { expect } = require('chai')
const sinon = require('sinon')
const http = require('node:http')
const assert = require('node:assert/strict')
const EpubSearch = require('../../../server/managers/EpubSearchManager')
const { EpubSearchManager } = EpubSearch
const Controller = require('../../../server/controllers/EpubModelController')

describe('Installed Ollama models', () => {
  let server
  let response
  let request
  let manager

  before(async () => {
    server = http.createServer((req, res) => {
      request = { method: req.method, url: req.url }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(response))
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    manager = new EpubSearchManager()
    manager.url = `http://127.0.0.1:${server.address().port}`
    manager.abort = new AbortController()
  })

  after(() => server.close())
  afterEach(() => sinon.restore())

  it('reads all installed tags without loading models or returning extra metadata', async () => {
    response = { models: [{ name: 'qwen3:8b', size: 123 }, { name: 'gpt-oss:20b' }, { name: 'qwen3:8b' }, { model: 'qwen3-embedding:0.6b' }, null, { name: '<invalid>' }] }
    expect(await manager.listModels()).to.deep.equal(['gpt-oss:20b', 'qwen3-embedding:0.6b', 'qwen3:8b'])
    expect(request).to.deep.equal({ method: 'GET', url: '/api/tags' })
  })

  it('returns an empty list when no models are installed', async () => {
    response = { models: [] }
    expect(await manager.listModels()).to.deep.equal([])
  })

  it('rejects an invalid Ollama response', async () => {
    response = { models: 'not-an-array' }
    await assert.rejects(() => manager.listModels(), /Unexpected model list/)
  })

  function res() {
    const result = { json: sinon.spy(), sendStatus: sinon.spy() }
    result.set = sinon.stub().returns(result)
    return result
  }

  it('returns uncached installed names to an admin', async () => {
    sinon.stub(EpubSearch, 'running').value(true)
    const list = sinon.stub(EpubSearch, 'listModels').resolves(['qwen3:8b'])
    const result = res()
    await Controller.list({ user: { isAdminOrUp: true } }, result)
    expect(list.calledOnceWithExactly()).to.equal(true)
    expect(result.set.calledWith('Cache-Control', 'no-store')).to.equal(true)
    expect(result.json.calledWith({ models: ['qwen3:8b'] })).to.equal(true)
  })

  it('denies non-admin users without contacting Ollama', async () => {
    const list = sinon.stub(EpubSearch, 'listModels')
    const result = res()
    await Controller.list({ user: { isAdminOrUp: false } }, result)
    expect(result.sendStatus.calledWith(403)).to.equal(true)
    expect(list.called).to.equal(false)
  })

  it('reports a disabled manager as unavailable', async () => {
    sinon.stub(EpubSearch, 'running').value(false)
    const result = res()
    await Controller.list({ user: { isAdminOrUp: true } }, result)
    expect(result.sendStatus.calledWith(503)).to.equal(true)
  })

  it('reports an unreachable Ollama without exposing internal errors', async () => {
    sinon.stub(EpubSearch, 'running').value(true)
    sinon.stub(EpubSearch, 'listModels').rejects(new Error('private internal details'))
    const result = res()
    await Controller.list({ user: { isAdminOrUp: true } }, result)
    expect(result.sendStatus.calledWith(503)).to.equal(true)
    expect(result.json.called).to.equal(false)
  })
})
