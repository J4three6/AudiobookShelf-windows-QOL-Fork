const { expect } = require('chai')
const path = require('path')

// Client code is not compiled into dist-server; resolve it from the repo root where mocha runs
const { locatePassage } = require(path.resolve('client/utils/epubPassageLocator.js'))

describe('epubPassageLocator.locatePassage', () => {
  const section = 'Capítulo uno. Era de noche cuando Ana llegó a la cena, cansada y con hambre. Nadie la esperaba. Luego Ana llegó a la cena otra vez.'.split(' ')

  it('finds the passage by its words and covers the whole passage', () => {
    const passage = { start: 6, text: 'Ana llegó a la cena, cansada y con hambre.' }
    expect(locatePassage(section, passage)).to.deep.equal({ start: 6, end: 14 })
  })

  it('ignores case, accents and punctuation differences between server and browser', () => {
    const browser = section.map((word) => word.replace('llegó', 'llego').replace('cena,', 'cena'))
    expect(locatePassage(browser, { start: 6, text: 'ANA llegó a la cena, cansada y con' }).start).to.equal(6)
  })

  it('picks the occurrence nearest to the indexed position', () => {
    expect(locatePassage(section, { start: 20, text: 'Ana llegó a la cena otra vez.' }).start).to.equal(19)
  })

  it('still finds the passage when its first words render differently in the browser', () => {
    const browser = [...section]
    browser.splice(6, 3, 'Anna', 'llegaba', 'al')
    expect(locatePassage(browser, { start: 0, text: 'Ana llegó a la cena, cansada y con hambre. Nadie la esperaba.' })).to.deep.equal({ start: 6, end: 17 })
  })

  it('falls back to the indexed position instead of the chapter start when nothing matches', () => {
    expect(locatePassage(section, { start: 12, text: 'texto que no existe en la sección' }).start).to.equal(12)
    expect(locatePassage(section, { start: 999, text: 'nada' }).start).to.equal(section.length - 1)
  })

  it('returns null for an empty section', () => {
    expect(locatePassage([], { start: 0, text: 'x' })).to.equal(null)
  })
})
