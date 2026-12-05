const { expect } = require('chai')
const sinon = require('sinon')
const Zip = require('../../../server/libs/nodeStreamZip')
const { extractEpubFragments } = require('../../../server/utils/epubSearchText')

describe('EPUB chapter navigation', () => {
  afterEach(() => sinon.restore())

  function useEpub(navigation, item) {
    const documents = {
      'META-INF/container.xml': '<container><rootfile full-path="book.opf"/></container>',
      'book.opf': `<package><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>${item}</manifest><spine><itemref idref="text"/></spine></package>`,
      'text.xhtml': '<html><body><p id="six">one two three</p><p id="seven">four five six</p></body></html>',
      'toc.ncx': navigation,
      'nav.xhtml': navigation
    }
    sinon.stub(Zip, 'async').callsFake(function () {
      return {
        entries: async () => Object.fromEntries(Object.keys(documents).map((name) => [name, { size: 100 }])),
        entryData: async (name) => Buffer.from(documents[name]),
        close: async () => {}
      }
    })
  }

  it('uses NCX anchors to distinguish chapters in the same spine document without headings', async () => {
    useEpub('<ncx><navPoint><navLabel><text>6</text></navLabel><content src="text.xhtml#six"/></navPoint><navPoint><navLabel><text>7</text></navLabel><content src="text.xhtml#seven"/></navPoint></ncx>', '<item id="toc" href="toc.ncx" media-type="application/x-dtbncx+xml"/>')
    const fragments = await extractEpubFragments('fixture.epub')
    expect(fragments.map(({ chapter, start, end, text }) => ({ chapter, start, end, text }))).to.deep.equal([
      { chapter: '6', start: 0, end: 3, text: 'one two three' },
      { chapter: '7', start: 3, end: 6, text: 'four five six' }
    ])
  })

  it('uses EPUB 3 navigation labels and keeps the original spine offsets', async () => {
    useEpub('<html><nav epub:type="toc"><a href="text.xhtml#six">Chapter VI</a><a href="text.xhtml#seven">Chapter VII</a></nav></html>', '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
    const fragments = await extractEpubFragments('fixture.epub')
    expect(fragments.map((fragment) => [fragment.chapter, fragment.start])).to.deep.equal([['Chapter VI', 0], ['Chapter VII', 3]])
  })
})
