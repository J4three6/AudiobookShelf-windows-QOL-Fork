const { expect } = require('chai')
const { expandContextWindow, selectContextWindows, MAX_CONTEXT_CHARACTERS } = require('../../../server/utils/epubContextWindow')
const { buildSources, buildMessages } = require('../../../server/utils/epubAnswer')
const { EpubSearchManager } = require('../../../server/managers/EpubSearchManager')

describe('EPUB answer context windows', () => {
  const book = { id: 'allowed-book', title: 'Dialogue' }
  const tokens = Array.from({ length: 208 }, (_, i) => 'word' + i)
  tokens[110] = '—¿Quién?'
  tokens[160] = '—dijo'
  tokens[161] = 'Bilbo.'
  const fragments = [0, 52, 104].map((start) => ({ section: 1, chapter: 'One', href: 'one.xhtml', start, end: start + 104, text: tokens.slice(start, start + 104).join(' ') }))
  const center = (position, extra = {}) => ({ ...fragments[position], book, fileId: '7', contextPassages: expandContextWindow(fragments, position), ...extra })

  it('retrieves N-1/N/N+1 in EPUB order and handles book boundaries', () => {
    expect(expandContextWindow(fragments, 1).map((part) => part.start)).to.deep.equal([0, 52, 104])
    expect(expandContextWindow(fragments, 0)).to.have.length(2)
    expect(expandContextWindow(fragments, 2)).to.have.length(2)
    for (const invalid of [-1, 3, NaN, 0.5]) expect(expandContextWindow(fragments, invalid)).to.deep.equal([])
  })

  it('keeps a question and its later speaker attribution without repeating overlap', () => {
    const [source] = buildSources([center(1)])
    expect(source.text).to.equal(tokens.join(' '))
    expect(source.text).to.include('—¿Quién?')
    expect(source.text).to.include('—dijo Bilbo.')
    expect(source.start).to.equal(0)
    expect(source.end).to.equal(208)
    expect(source.contextWindow).to.equal(true)
    expect(source.book.id).to.equal(book.id)
    expect(source.fileId).to.equal('7')
  })

  it('merges shared neighbors and retains literal text without mutating the index', () => {
    const before = JSON.stringify(fragments)
    const sources = buildSources([center(2), center(0)])
    expect(sources).to.have.length(1)
    expect(sources[0].text).to.equal(tokens.join(' '))
    expect(JSON.stringify(fragments)).to.equal(before)
  })

  it('keeps books, editions, spine sections, chapters and disjoint locations separate', () => {
    const part = { section: 0, chapter: 'One', href: 'a.xhtml', start: 0, end: 1, text: 'first' }
    const seed = (parts, extra = {}) => ({ book, fileId: '7', contextPassages: parts, ...extra })
    const result = selectContextWindows([
      seed([{ ...part, start: 8, end: 9, text: 'later' }, part]),
      seed([part], { book: { id: 'other-book' } }),
      seed([part], { fileId: '8' }),
      seed([{ ...part, section: 1, href: 'b.xhtml' }]),
      seed([{ ...part, chapter: 'Two' }])
    ], 12)
    expect(result).to.have.length(6)
    expect(result.filter((source) => source.book.id === book.id && source.fileId === '7' && source.section === 0 && source.chapter === 'One').map((source) => source.start)).to.deep.equal([0, 8])
    expect(new Set(result.filter((source) => source.section === 0 && source.start === 0).map((source) => [source.book.id, source.fileId, source.chapter].join('/'))).size).to.equal(4)
  })

  it('admits complete windows rather than silently dropping their final neighbor', () => {
    const parts = [0, 1, 2].map((section) => ({ section, start: 0, end: 1, text: 'speaker' }))
    expect(selectContextWindows([{ book, contextPassages: parts }], 2)).to.deep.equal([])
    const tooLarge = [{ section: 0, start: 0, end: 1, text: 'x'.repeat(MAX_CONTEXT_CHARACTERS + 1) }]
    expect(selectContextWindows([{ book, contextPassages: tooLarge }], 12)).to.deep.equal([])
  })

  it('keeps deterministic chapter coverage unchanged', () => {
    const passage = { ...fragments[0], chapterCoverage: true, partialChapter: true }
    const sources = buildSources([passage], book, '7')
    expect(sources[0].chapterCoverage).to.equal(true)
    expect(sources[0].partialChapter).to.equal(true)
    expect(sources[0].contextWindow).to.equal(undefined)
    expect(sources[0].text).to.equal(passage.text)
  })

  it('expands vector, Standard and Fast retrieval independently of graph construction', () => {
    const manager = new EpubSearchManager()
    const vector = [1, ...Array(255).fill(0)]
    const bytes = Buffer.alloc(3 * 256 * 4)
    bytes.writeFloatLE(1, 256 * 4)
    const index = { fragments, bytes, offset: 0 }
    for (const method of [null, 'standard', 'fast']) {
      const graph = method ? { method, nodes: [{ title: 'Bilbo', vector, fragments: [1] }], edges: [], communities: [] } : null
      const selected = manager.rank(index, vector, [], 0.25, true, graph, 'Bilbo', true)
      expect(selected[0].contextPassages).to.have.length(3)
      expect(buildSources(selected, book, '7')[0].text).to.equal(tokens.join(' '))
      expect(manager.rank(index, vector, [], 0.25, true, graph, 'Bilbo')[0].contextPassages).to.equal(undefined)
    }
  })

  it('requires evidenced speaker attribution and false-premise correction without assuming exhaustive retrieval', () => {
    const [system] = buildMessages('Dame el sexto acertijo de Bilbo', buildSources([center(1)]))
    expect(system.content).to.include('texto circundante quién la pronuncia')
    expect(system.content).to.include('premisa falsa')
    expect(system.content).to.include('no atribuyas el diálogo por intuición')
    expect(system.content).to.include('La ausencia de un dato en estos fragmentos no demuestra que no exista en el libro')
    expect(system.content).to.include('Cada cita textual debe aparecer literalmente')
  })
})
