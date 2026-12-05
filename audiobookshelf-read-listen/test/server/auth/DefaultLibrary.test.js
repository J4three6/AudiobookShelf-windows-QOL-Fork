const { expect } = require('chai')
const sinon = require('sinon')
const Database = require('../../../server/Database')
const Auth = require('../../../server/Auth')
const allBooks = require('../../../server/utils/queries/allBooksLibrary')

describe('Default login library', () => {
  afterEach(() => sinon.restore())

  async function payload(accessible) {
    sinon.stub(Database, 'libraryModel').get(() => ({ getAllLibraryIds: async () => ['podcast'] }))
    sinon.stub(Database, 'serverSettings').value({ toJSONForBrowser: () => ({}) })
    sinon.stub(Database, 'emailSettings').value({ getEReaderDevices: () => [] })
    sinon.stub(allBooks, 'forUser').resolves(accessible ? { id: allBooks.ALL_BOOKS_ID } : null)
    return Auth.prototype.getUserLoginResponsePayload({ toOldJSONForBrowser: () => ({}), getDefaultLibraryId: () => 'podcast' })
  }

  it('opens Todo when the user has an accessible book library', async () => {
    expect((await payload(true)).userDefaultLibraryId).to.equal(allBooks.ALL_BOOKS_ID)
  })

  it('keeps the accessible real-library fallback for users without book access', async () => {
    expect((await payload(false)).userDefaultLibraryId).to.equal('podcast')
  })
})
