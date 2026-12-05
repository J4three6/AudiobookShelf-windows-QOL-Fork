const { expect } = require('chai')
const sinon = require('sinon')
const { EventEmitter } = require('node:events')
const Database = require('../../../server/Database')
const EpubSearch = require('../../../server/managers/EpubSearchManager')
const EpubAnswer = require('../../../server/controllers/EpubAnswerController')
const epubAnswer = require('../../../server/utils/epubAnswer')

describe('Library answer context authorization', () => {
  let previousSettings
  const item = (id) => ({ id, libraryId: id, mediaType: 'book', libraryFiles: [], media: { title: id } })
  const user = { checkCanAccessLibraryItem: (book) => book.id === 'allowed' }
  function response() {
    const res = new EventEmitter()
    res.events = []
    res.status = () => res
    res.set = () => res
    res.write = (line) => res.events.push(JSON.parse(line))
    res.end = () => {}
    res.sendStatus = sinon.spy()
    return res
  }

  beforeEach(() => {
    previousSettings = global.ServerSettings
    global.ServerSettings = { epubAnswerModel: 'qwen3:8b' }
    sinon.stub(EpubSearch, 'running').value(true)
    sinon.stub(Database, 'libraryItemModel').get(() => ({ findAll: async () => [item('allowed'), item('private')] }))
    sinon.stub(EpubSearch, 'searchLibrary').resolves({ status: 'ready', titles: [], passages: [{
      book: { id: 'allowed', title: 'Allowed' }, fileId: '7', contextPassages: [
        { section: 2, start: 0, end: 3, text: 'Bilbo hace preguntas.', contextWindow: true },
        { section: 3, start: 0, end: 3, text: 'Gollum también responde.', contextWindow: true }
      ]
    }] })
    sinon.stub(epubAnswer, 'generateAnswer').resolves('Bilbo pregunta [1].')
  })

  afterEach(() => {
    sinon.restore()
    global.ServerSettings = previousSettings
  })

  it('expands sources only within the catalog authorized for the requesting user', async () => {
    const res = response()
    await EpubAnswer.answerLibrary({ body: { q: '¿Quién pregunta?' }, user }, res)
    expect(EpubSearch.searchLibrary.firstCall.args[0].map((book) => book.id)).to.deep.equal(['allowed'])
    expect(EpubSearch.searchLibrary.firstCall.args[3]).to.deep.equal({ expandContext: true })
    expect(res.events[0].sources.map((source) => [source.book.id, source.fileId, source.section])).to.deep.equal([['allowed', '7', 2], ['allowed', '7', 3]])
    expect(JSON.parse(JSON.stringify(epubAnswer.generateAnswer.firstCall.args[0].sources))).to.deep.equal(res.events[0].sources)
  })

  it('rejects invalid questions before accessing any book or context', async () => {
    const res = response()
    await EpubAnswer.answerLibrary({ body: { q: ' ' }, user }, res)
    expect(res.sendStatus.calledWith(400)).to.equal(true)
    expect(EpubSearch.searchLibrary.called).to.equal(false)
  })
})
