const { expect } = require('chai')
const sinon = require('sinon')
const Database = require('../../../server/Database')
const MiscController = require('../../../server/controllers/MiscController')
const Settings = require('../../../server/objects/settings/ServerSettings')
const EpubSearch = require('../../../server/managers/EpubSearchManager')

describe('GraphRAG method settings', () => {
  let previousMetadata
  beforeEach(() => { previousMetadata = global.MetadataPath; global.MetadataPath = '/tmp/abs-test' })
  afterEach(() => { global.MetadataPath = previousMetadata; sinon.restore() })

  function response() {
    const res = { sendStatus: sinon.spy(), send: sinon.spy(), json: sinon.spy() }
    res.status = sinon.stub().returns(res)
    return res
  }

  it('defaults old configurations to vector and persists standard/fast in browser settings', () => {
    expect(new Settings({}).epubSearchMethod).to.equal('vector')
    for (const method of ['standard', 'fast']) expect(new Settings({ epubSearchMethod: method }).toJSONForBrowser().epubSearchMethod).to.equal(method)
    expect(new Settings({ epubSearchMethod: 'unknown' }).epubSearchMethod).to.equal('vector')
  })

  it('rejects an invalid method before updating stored settings', async () => {
    const result = response()
    await MiscController.updateServerSettings({ user: { isAdminOrUp: true }, body: { epubSearchMethod: '../remote' } }, result)
    expect(result.status.calledWith(400)).to.equal(true)
  })

  it('denies users without admin access', async () => {
    const result = response()
    await MiscController.updateServerSettings({ user: { isAdminOrUp: false, username: 'limited' }, body: { epubSearchMethod: 'fast' } }, result)
    expect(result.sendStatus.calledWith(403)).to.equal(true)
  })

  it('saves an allowed method and schedules graph work after persistence', async () => {
    const settings = new Settings({})
    sinon.stub(Database, 'serverSettings').value(settings)
    const persist = sinon.stub(Database, 'updateServerSettings').resolves()
    const schedule = sinon.spy()
    sinon.stub(EpubSearch, 'graph').value({ settingsChanged: schedule })
    const result = response()
    await MiscController.updateServerSettings({ user: { isAdminOrUp: true }, body: { epubSearchMethod: 'fast' } }, result)
    expect(settings.epubSearchMethod).to.equal('fast')
    expect(persist.calledOnce).to.equal(true)
    expect(schedule.calledAfter(persist)).to.equal(true)
    expect(result.json.calledOnce).to.equal(true)
  })

  it('changes the answer model without scheduling, interrupting or invalidating graph indexing', async () => {
    const settings = new Settings({ epubSearchMethod: 'fast', epubAnswerModel: 'qwen3:8b' })
    sinon.stub(Database, 'serverSettings').value(settings)
    const persist = sinon.stub(Database, 'updateServerSettings').resolves()
    const changed = sinon.spy(), interrupt = sinon.spy()
    sinon.stub(EpubSearch, 'graph').value({ settingsChanged: changed, interrupt })
    const result = response()
    await MiscController.updateServerSettings({ user: { isAdminOrUp: true }, body: { epubAnswerModel: 'gpt-oss:20b' } }, result)
    expect(settings.epubAnswerModel).to.equal('gpt-oss:20b')
    expect(settings.epubSearchMethod).to.equal('fast')
    expect(persist.calledOnce).to.equal(true)
    expect(changed.called).to.equal(false)
    expect(interrupt.called).to.equal(false)
  })
})
