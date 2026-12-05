const { expect } = require('chai')
const sinon = require('sinon')
const { EpubSearchManager, requestedChapter, isRequestedChapter, chapterCoverage } = require('../../../server/managers/EpubSearchManager')

describe('EpubSearchManager chapter retrieval', () => {
  afterEach(() => sinon.restore())

  it('exposes the embedding-stage title only to users allowed to access the active library', () => {
    const manager = new EpubSearchManager()
    manager.active = { key: 'book', libraryId: 'private' }
    manager.activeTitle = 'Private book'
    expect(manager.status(() => true).activeTitle).to.equal('Private book')
    expect(manager.status((library) => library === 'allowed')).to.include({ active: false, activeTitle: null })
  })

  it('sets and clears the embedding-stage title without touching graph scheduling', async () => {
    const manager = new EpubSearchManager()
    manager.running = true
    manager.jobs.set('book', { key: 'book', id: 'book', ino: '7', libraryId: 'allowed' })
    manager.resolveItem = async () => ({ id: 'book', mediaType: 'book', media: { title: 'Embedding book' }, libraryFiles: [{ ino: '7', metadata: { path: 'book.epub' } }] })
    sinon.stub(manager, 'signature').resolves('fixture')
    let title
    sinon.stub(manager, 'readIndex').callsFake(async () => { title = manager.status().activeTitle; return { fragments: [] } })
    sinon.stub(manager, 'persist').resolves()
    await manager.work()
    expect(title).to.equal('Embedding book')
    expect(manager.status().activeTitle).to.equal(null)
  })

  it('retrieves only the named chapter without asking Ollama for semantically similar chapters', async () => {
    const manager = new EpubSearchManager()
    manager.running = true
    sinon.stub(manager, 'signature').resolves('fixture')
    sinon.stub(manager, 'readIndex').resolves({ fragments: [
      { section: 2, chapter: 'Chapter II', start: 0, end: 3, text: 'Other chapter text' },
      { section: 6, chapter: 'Chapter VI', start: 0, end: 3, text: 'Requested chapter text' }
    ] })
    const embed = sinon.stub(manager, 'embed').rejects(new Error('Should not embed a chapter lookup'))
    const result = await manager.search({ id: 'book' }, { ino: 'file' }, '¿Qué pasa en el capítulo 6?', 12, 0)
    expect(result.results.map((passage) => passage.chapter)).to.deep.equal(['Chapter VI'])
    expect(result.results[0].chapterCoverage).to.equal(true)
    const missing = await manager.search({ id: 'book' }, { ino: 'file' }, 'capítulo 7', 12, 0)
    expect(missing.results).to.deep.equal([])
    expect(embed.called).to.equal(false)
  })
  it('recognizes chapter numbers written as digits, words and roman numerals', () => {
    expect(requestedChapter('¿Qué pasa en el capítulo 6?')).to.equal(6)
    expect(requestedChapter('What happens in chapter VI?')).to.equal(6)
    expect(requestedChapter('Resume el capítulo seis')).to.equal(6)
  })

  it('returns representative passages only from the requested chapter', () => {
    const tokens = Array.from({ length: 1612 }, (_, index) => 'word' + index)
    const fragments = Array.from({ length: 30 }, (_, index) => ({ section: 6, chapter: 'CAPÍTULO 6 — El viaje', start: index * 52, end: Math.min(index * 52 + 104, tokens.length), text: tokens.slice(index * 52, index * 52 + 104).join(' ') }))
    fragments.push({ chapter: 'CAPÍTULO 7 — Después', start: 0 })
    const chapter = fragments.filter((fragment) => isRequestedChapter(fragment, 6))
    const coverage = chapterCoverage(chapter)
    expect(chapter).to.have.length(30)
    expect(coverage).to.have.length(6)
    expect(coverage[0].start).to.equal(0)
    expect(coverage.at(-1).end).to.equal(tokens.length)
    expect(coverage.map((passage) => passage.text).join(' ')).to.equal(tokens.join(' '))
    expect(isRequestedChapter({ chapter: '6' }, 6)).to.equal(true)
    expect(isRequestedChapter({ chapter: 'XVI' }, 16)).to.equal(true)
    expect(isRequestedChapter({ chapter: '16' }, 6)).to.equal(false)
  })
})
