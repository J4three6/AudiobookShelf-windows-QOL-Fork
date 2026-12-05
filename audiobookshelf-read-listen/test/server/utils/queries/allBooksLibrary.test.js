const { expect } = require('chai')
const { Sequelize } = require('sequelize')
const sinon = require('sinon')

const Database = require('../../../../server/Database')
const Logger = require('../../../../server/Logger')
const LibraryController = require('../../../../server/controllers/LibraryController')
const allBooks = require('../../../../server/utils/queries/allBooksLibrary')

describe('allBooksLibrary (virtual "Todo" library)', () => {
  let libA, libB, podcastLib
  let adminUser, restrictedUser, noBooksUser

  async function addBook(library, folder, { title, explicit = false, tags = [], narrators = [], genres = [], duration = 0, size = 0, isMissing = false }) {
    const book = await Database.bookModel.create({ title, explicit, audioFiles: [], tags, narrators, genres, chapters: [], duration })
    return Database.libraryItemModel.create({ path: `${folder.path}/${title}`, isFile: false, libraryFiles: [], mediaId: book.id, mediaType: 'book', libraryId: library.id, libraryFolderId: folder.id, size, isMissing })
  }

  async function createUser(username, overrides) {
    const permissions = { ...Database.userModel.getDefaultPermissionsForUserType('user'), ...overrides }
    return Database.userModel.create({ username, pash: 'hash', token: username, type: 'user', isActive: true, permissions, bookmarks: [], extraData: {} })
  }

  beforeEach(async () => {
    global.ServerSettings = {}
    Database.sequelize = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    Database.sequelize.uppercaseFirst = (str) => (str ? `${str[0].toUpperCase()}${str.substr(1)}` : '')
    await Database.buildModels()
    sinon.stub(Logger, 'debug')
    sinon.stub(Logger, 'info')
    sinon.stub(Logger, 'warn')

    libA = await Database.libraryModel.create({ name: 'Ficción', mediaType: 'book', displayOrder: 1 })
    libB = await Database.libraryModel.create({ name: 'Ensayo', mediaType: 'book', displayOrder: 2 })
    podcastLib = await Database.libraryModel.create({ name: 'Podcasts', mediaType: 'podcast', displayOrder: 3 })
    const folderA = await Database.libraryFolderModel.create({ path: '/a', libraryId: libA.id })
    const folderB = await Database.libraryFolderModel.create({ path: '/b', libraryId: libB.id })

    await addBook(libA, folderA, { title: 'Libro A1', tags: ['ok'], narrators: ['Ana'], genres: ['Novela'], duration: 100, size: 10 })
    await addBook(libA, folderA, { title: 'Libro A2 explícito', explicit: true, tags: ['ok'], narrators: ['Beto'], duration: 900, size: 90 })
    await addBook(libA, folderA, { title: 'Libro A3 vetado', tags: ['vetado'], narrators: ['Ana'], duration: 50, size: 5, isMissing: true })
    await addBook(libB, folderB, { title: 'Libro B1', tags: ['ok'], narrators: ['Ana'], genres: ['Novela', 'Historia'], duration: 300, size: 30 })

    adminUser = await createUser('admin', { accessAllLibraries: true, accessAllTags: true, accessExplicitContent: true })
    restrictedUser = await createUser('restricted', { accessAllLibraries: false, librariesAccessible: [libA.id], accessAllTags: false, itemTagsSelected: ['ok'], selectedTagsNotAccessible: false, accessExplicitContent: false })
    noBooksUser = await createUser('podcaster', { accessAllLibraries: false, librariesAccessible: [podcastLib.id] })
  })

  afterEach(() => {
    sinon.restore()
  })

  describe('forUser', () => {
    it('includes every book library the user can access, in display order, and no podcast libraries', async () => {
      const library = await allBooks.forUser(adminUser)
      expect(library.bookLibraryIds).to.deep.equal([libA.id, libB.id])
      expect(library.isBook).to.equal(true)
      expect(library.toOldJSON()).to.include({ id: 'all-books', name: 'Todo', virtual: true, mediaType: 'book' })
    })

    it('limits the libraries to the ones in librariesAccessible', async () => {
      const library = await allBooks.forUser(restrictedUser)
      expect(library.bookLibraryIds).to.deep.equal([libA.id])
    })

    it('returns null when the user cannot access any book library', async () => {
      expect(await allBooks.forUser(noBooksUser)).to.equal(null)
    })
  })

  describe('summarize', () => {
    it('aggregates filter data, stats and narrators across all accessible libraries', async () => {
      const library = await allBooks.forUser(adminUser)
      const { filterdata, stats, narrators } = await allBooks.summarize(library, adminUser)

      expect(filterdata.bookCount).to.equal(4)
      expect(filterdata.numIssues).to.equal(1)
      expect(filterdata.genres).to.deep.equal(['Historia', 'Novela'])
      expect(stats.totalItems).to.equal(4)
      expect(stats.totalDuration).to.equal(1350)
      expect(stats.totalSize).to.equal(135)
      expect(stats.longestItems[0].title).to.equal('Libro A2 explícito')
      expect(stats.genresWithCount[0]).to.deep.equal({ genre: 'Novela', count: 2 })
      expect(narrators.map((n) => [n.name, n.numBooks])).to.deep.equal([
        ['Ana', 3],
        ['Beto', 1]
      ])
    })

    it('hides books from inaccessible libraries, explicit books and books without an allowed tag', async () => {
      const library = await allBooks.forUser(restrictedUser)
      const { filterdata, stats, narrators } = await allBooks.summarize(library, restrictedUser)

      expect(stats.totalItems).to.equal(1)
      expect(stats.longestItems.map((b) => b.title)).to.deep.equal(['Libro A1'])
      expect(filterdata.tags).to.deep.equal(['ok'])
      expect(filterdata.numIssues).to.equal(0)
      expect(narrators).to.deep.equal([{ id: encodeURIComponent(Buffer.from('Ana').toString('base64')), name: 'Ana', numBooks: 1 }])
    })
  })

  describe('library listing', () => {
    it('returns books from every accessible library on the virtual bookshelf', async () => {
      const library = await allBooks.forUser(adminUser)
      const { libraryItems, count } = await Database.libraryItemModel.getByFilterAndSort(library, adminUser, { mediaType: 'book', filterBy: null, sortBy: 'media.metadata.title', sortDesc: false, limit: 25, offset: 0, include: [] })
      expect(count).to.equal(4)
      expect(new Set(libraryItems.map((li) => li.libraryId))).to.deep.equal(new Set([libA.id, libB.id]))
    })

    it('respects the user permissions on the virtual bookshelf', async () => {
      const library = await allBooks.forUser(restrictedUser)
      const { libraryItems } = await Database.libraryItemModel.getByFilterAndSort(library, restrictedUser, { mediaType: 'book', filterBy: null, sortBy: 'media.metadata.title', sortDesc: false, limit: 25, offset: 0, include: [] })
      expect(libraryItems.map((li) => li.media.metadata.title)).to.deep.equal(['Libro A1'])
    })
  })

  describe('home shelves', () => {
    it('shows "Recently Added" from every accessible library, filtered by permissions', async () => {
      const shelfTitles = async (user) => {
        const shelves = await Database.libraryItemModel.getPersonalizedShelves(await allBooks.forUser(user), user, [], 10)
        const recent = shelves.find((shelf) => shelf.id === 'recently-added')
        return recent.entities.map((li) => li.media.metadata.title).sort()
      }
      expect(await shelfTitles(adminUser)).to.deep.equal(['Libro A1', 'Libro A2 explícito', 'Libro A3 vetado', 'Libro B1'])
      expect(await shelfTitles(restrictedUser)).to.deep.equal(['Libro A1'])
    })
  })

  describe('playlists', () => {
    it('lists and counts the user playlists from every accessible library', async () => {
      await Database.playlistModel.create({ name: 'Lista A', userId: adminUser.id, libraryId: libA.id })
      await Database.playlistModel.create({ name: 'Lista B', userId: adminUser.id, libraryId: libB.id })
      await Database.playlistModel.create({ name: 'Ajena', userId: restrictedUser.id, libraryId: libA.id })
      const library = await allBooks.forUser(adminUser)

      const playlistsRes = { json: sinon.spy() }
      await LibraryController.getUserPlaylistsForLibrary({ user: adminUser, library, query: {} }, playlistsRes)
      expect(playlistsRes.json.firstCall.args[0].results.map((p) => p.name).sort()).to.deep.equal(['Lista A', 'Lista B'])

      const findOneRes = { json: sinon.spy() }
      await LibraryController.findOne({ user: adminUser, library, query: { include: 'filterdata' } }, findOneRes)
      expect(findOneRes.json.firstCall.args[0].numUserPlaylists).to.equal(2)
    })
  })

  describe('LibraryController.middleware', () => {
    function makeRes() {
      return { sendStatus: sinon.spy(), status: sinon.stub().returnsThis(), send: sinon.spy() }
    }

    function makeReq(user, method, path) {
      return { user, method, path, params: { id: 'all-books' }, query: {} }
    }

    it('resolves the virtual library for read-only routes', async () => {
      const req = makeReq(restrictedUser, 'GET', '/libraries/all-books/items')
      const next = sinon.spy()
      await LibraryController.middleware(req, makeRes(), next)
      expect(next.calledOnce).to.equal(true)
      expect(req.library.bookLibraryIds).to.deep.equal([libA.id])
    })

    it('returns 404 for write requests or routes the virtual library does not support', async () => {
      for (const [method, path] of [
        ['PATCH', '/libraries/all-books'],
        ['DELETE', '/libraries/all-books'],
        ['GET', '/libraries/all-books/scan']
      ]) {
        const res = makeRes()
        const next = sinon.spy()
        await LibraryController.middleware(makeReq(adminUser, method, path), res, next)
        expect(res.sendStatus.calledWith(404), `${method} ${path}`).to.equal(true)
        expect(next.called).to.equal(false)
      }
    })

    it('returns 403 when the user has no book library', async () => {
      const res = makeRes()
      await LibraryController.middleware(makeReq(noBooksUser, 'GET', '/libraries/all-books'), res, sinon.spy())
      expect(res.sendStatus.calledWith(403)).to.equal(true)
    })
  })
})
