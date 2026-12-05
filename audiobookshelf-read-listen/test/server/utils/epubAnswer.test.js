const { expect } = require('chai')
const http = require('http')
const sinon = require('sinon')
const { EventEmitter } = require('events')

const epubAnswer = require('../../../server/utils/epubAnswer')
const EpubSearch = require('../../../server/managers/EpubSearchManager')
const EpubAnswerController = require('../../../server/controllers/EpubAnswerController')
const LibraryItemController = require('../../../server/controllers/LibraryItemController')
const Logger = require('../../../server/Logger')

describe('epubAnswer', () => {
  describe('buildSources', () => {
    it('numbers the best passages, keeps their EPUB location and caps them at 12', () => {
      const passages = Array.from({ length: 14 }, (_, i) => ({ book: { id: 'b' + i, title: 'T' }, fileId: '7', section: i, href: 'c.xhtml', chapter: 'Cap', start: i * 10, text: 'texto ' + i, score: 1 }))
      const sources = epubAnswer.buildSources(passages)
      expect(sources).to.have.length(12)
      expect(sources[0]).to.deep.equal({ n: 1, book: { id: 'b0', title: 'T' }, fileId: '7', section: 0, href: 'c.xhtml', chapter: 'Cap', chapterCoverage: false, partialChapter: false, graphMethod: null, start: 0, text: 'texto 0' })
      expect(sources[11].n).to.equal(12)
    })

    it('uses the given book and file for in-book passages', () => {
      const [source] = epubAnswer.buildSources([{ section: 2, start: 5, text: 'x' }], { id: 'item', title: 'Libro', libraryId: 'lib' }, null)
      expect(source.book).to.deep.equal({ id: 'item', title: 'Libro', libraryId: 'lib' })
      expect(source.fileId).to.equal(null)
    })
  })

  describe('extractCitations', () => {
    it('returns only citations that point to an existing source, without duplicates', () => {
      expect(epubAnswer.extractCitations('Llega [2] y huye [2][1]. Ver [9] y [0].', 3)).to.deep.equal([1, 2])
    })
  })

  describe('createThinkFilter', () => {
    it('drops reasoning blocks even when tags are split across chunks', () => {
      const filter = epubAnswer.createThinkFilter()
      const out = ['<thi', 'nk>razono</th', 'ink>Respuesta ', '[1]'].map(filter).join('')
      expect(out + filter.flush()).to.equal('Respuesta [1]')
    })

    it('does not hold back text that cannot start a tag', () => {
      const filter = epubAnswer.createThinkFilter()
      expect(filter('Hola [2]')).to.equal('Hola [2]')
      expect(filter('fin <')).to.equal('fin ')
      expect(filter.flush()).to.equal('<')
    })
  })

  describe('normalizeModel', () => {
    it('falls back to the default model for missing or unsafe names', () => {
      expect(epubAnswer.normalizeModel('llama3.2:3b')).to.equal('llama3.2:3b')
      expect(epubAnswer.normalizeModel('bad model; rm')).to.equal(epubAnswer.DEFAULT_MODEL)
      expect(epubAnswer.normalizeModel(undefined)).to.equal(epubAnswer.DEFAULT_MODEL)
    })
  })

  describe('buildMessages', () => {
    it('asks the model to answer only from the numbered fragments', () => {
      const [system, user] = epubAnswer.buildMessages('¿Quién llega?', [{ n: 1, book: { title: 'Libro' }, chapter: 'Uno', text: 'Llega Ana.' }])
      expect(system.content).to.include('SOLO')
      expect(user.content).to.include('[1] «Libro» — Uno\nLlega Ana.')
      expect(user.content).to.include('Pregunta: ¿Quién llega?')
    })
  })
})

describe('EpubAnswerController.answerItem', () => {
  let ollama
  let ollamaHandler
  const book = { id: 'item-1', libraryId: 'lib-1', media: { title: 'Libro', ebookFile: { metadata: { path: '/books/libro.epub' } } } }
  const passages = [
    { section: 3, href: 'c3.xhtml', chapter: 'Tres', start: 40, text: 'Ana llega a la cena.' },
    { section: 5, href: 'c5.xhtml', chapter: 'Cinco', start: 12, text: 'Ana se va.' }
  ]

  before(async () => {
    ollama = http.createServer((req, res) => ollamaHandler(req, res))
    await new Promise((resolve) => ollama.listen(0, '127.0.0.1', resolve))
  })

  after(() => ollama.close())

  beforeEach(() => {
    sinon.stub(Logger, 'error')
    sinon.stub(EpubSearch, 'search').resolves({ status: 'ready', total: 2, results: passages })
    EpubSearch.running = true
    EpubSearch.url = `http://127.0.0.1:${ollama.address().port}`
    global.ServerSettings = { epubAnswerModel: 'qwen3:4b' }
  })

  afterEach(() => {
    sinon.restore()
    EpubSearch.running = false
  })

  function makeRes() {
    const res = new EventEmitter()
    res.chunks = []
    res.status = sinon.stub().returns(res)
    res.set = sinon.stub().returns(res)
    res.sendStatus = sinon.spy()
    res.write = (chunk) => res.chunks.push(chunk)
    res.end = () => {
      res.ended = true
    }
    res.events = () => res.chunks.join('').trim().split('\n').map((line) => JSON.parse(line))
    return res
  }

  function makeReq(q) {
    return { body: { q }, params: {}, libraryItem: book, user: { canUpdate: false } }
  }

  it('streams the sources, the answer without reasoning and the valid citations', async () => {
    let requestBody
    ollamaHandler = (req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        requestBody = JSON.parse(body)
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
        for (const content of ['<think>pienso</think>', 'Ana llega ', 'a la cena [1] ', 'y se va [2][7].']) res.write(JSON.stringify({ message: { content }, done: false }) + '\n')
        res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n')
      })
    }
    const res = makeRes()
    await EpubAnswerController.answerItem(makeReq('¿Qué hace Ana?'), res)

    const events = res.events()
    expect(events[0].type).to.equal('sources')
    expect(events[0].sources.map((s) => [s.n, s.section, s.start, s.book.id])).to.deep.equal([
      [1, 3, 40, 'item-1'],
      [2, 5, 12, 'item-1']
    ])
    const answer = events.filter((e) => e.type === 'token').map((e) => e.text).join('')
    expect(answer).to.equal('Ana llega a la cena [1] y se va [2][7].')
    expect(events.at(-1)).to.deep.equal({ type: 'done', citations: [1, 2] })
    expect(requestBody.model).to.equal('qwen3:4b')
    expect(requestBody.stream).to.equal(true)
    expect(res.ended).to.equal(true)
  })

  it('reports a missing chat model so the user knows what to install', async () => {
    ollamaHandler = (req, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'model "qwen3:4b" not found' }))
    }
    const res = makeRes()
    await EpubAnswerController.answerItem(makeReq('¿Qué hace Ana?'), res)
    expect(res.events().at(-1)).to.deep.equal({ type: 'error', code: 'model-missing', model: 'qwen3:4b' })
  })

  it('sends the speaker context to Ollama with the larger context window', async () => {
    let requestBody
    EpubSearch.search.resolves({ status: 'ready', results: [{ ...passages[0], contextPassages: [
      { section: 3, href: 'c3.xhtml', chapter: 'Tres', start: 0, end: 3, text: '—¿Quién eres? —preguntó Bilbo.', contextWindow: true }
    ] }] })
    ollamaHandler = (req, res) => {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        requestBody = JSON.parse(body)
        res.end(JSON.stringify({ message: { content: 'La pregunta es de Bilbo [1].' }, done: true }) + '\n')
      })
    }
    await EpubAnswerController.answerItem(makeReq('¿Quién pregunta?'), makeRes())
    expect(EpubSearch.search.firstCall.args[5]).to.deep.equal({ expandContext: true })
    expect(requestBody.options.num_ctx).to.equal(16384)
    expect(requestBody.options.num_predict).to.equal(4096)
    expect(requestBody.think).to.equal(true)
    expect(requestBody.messages[1].content).to.include('—preguntó Bilbo.')
    expect(requestBody.messages[0].content).to.include('premisa falsa')
  })

  it('passes the indexing status through instead of answering', async () => {
    EpubSearch.search.resolves({ status: 'indexing', progress: 0.4 })
    const res = makeRes()
    await EpubAnswerController.answerItem(makeReq('¿Qué hace Ana?'), res)
    expect(res.events()).to.deep.equal([{ type: 'status', status: 'indexing', progress: 0.4 }])
  })

  it('rejects empty or too long questions', async () => {
    for (const q of ['', '   ', 'x'.repeat(501), 42]) {
      const res = makeRes()
      await EpubAnswerController.answerItem(makeReq(q), res)
      expect(res.sendStatus.calledWith(400), String(q).slice(0, 10)).to.equal(true)
    }
  })

  it('releases the indexing hold when finished', async () => {
    EpubSearch.search.resolves({ status: 'paused' })
    const before = EpubSearch.queryCount
    await EpubAnswerController.answerItem(makeReq('pregunta'), makeRes())
    expect(EpubSearch.queryCount).to.equal(before)
  })
})

describe('LibraryItemController.middleware read-only POST routes', () => {
  const Database = require('../../../server/Database')
  const user = { canUpdate: false, canDelete: false, username: 'u', checkCanAccessLibraryItem: () => true }

  beforeEach(() => {
    sinon.stub(Logger, 'warn')
    sinon.stub(Database, 'libraryItemModel').get(() => ({ getExpandedById: sinon.stub().resolves({ id: 'item-1', libraryId: 'lib-1', media: {}, mediaType: 'book' }) }))
  })

  afterEach(() => sinon.restore())

  async function run(routePath) {
    const next = sinon.spy()
    const res = { sendStatus: sinon.spy() }
    await LibraryItemController.middleware({ method: 'POST', params: { id: 'item-1' }, path: '/items/item-1/x', route: { path: routePath }, user }, res, next)
    return { next, res }
  }

  it('lets a user without update permission ask about an EPUB', async () => {
    const { next, res } = await run('/items/:id/ebook-answer/:fileid?')
    expect(res.sendStatus.called).to.equal(false)
    expect(next.calledOnce).to.equal(true)
  })

  it('still blocks other POST routes for users without update permission', async () => {
    const { next, res } = await run('/items/:id/chapters')
    expect(res.sendStatus.calledWith(403)).to.equal(true)
    expect(next.called).to.equal(false)
  })

  it('blocks EPUB answers and their context for inaccessible books', async () => {
    sinon.stub(user, 'checkCanAccessLibraryItem').returns(false)
    const { next, res } = await run('/items/:id/ebook-answer/:fileid?')
    expect(res.sendStatus.calledWith(403)).to.equal(true)
    expect(next.called).to.equal(false)
  })
})
