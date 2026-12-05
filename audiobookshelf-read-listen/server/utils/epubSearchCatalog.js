const Database = require('../Database')
const { parseDocument, DomUtils } = require('htmlparser2')

function descriptionText(value) {
  return DomUtils.textContent(parseDocument(String(value || ''))).replace(/\s+/g, ' ').trim().slice(0, 1300)
}

async function getSearchCatalog(user) {
  const rows = await Database.libraryItemModel.findAll({
    where: { mediaType: 'book', isMissing: false },
    attributes: ['id', 'libraryId', 'mediaType', 'libraryFiles'],
    include: [{ model: Database.bookModel, required: true, attributes: ['title', 'subtitle', 'description', 'tags', 'explicit', 'language'] }]
  })
  return rows.filter((item) => item.media && (!user || user.checkCanAccessLibraryItem(item))).map((item) => ({
    id: item.id,
    libraryId: item.libraryId,
    mediaType: item.mediaType,
    language: item.media.language || '',
    libraryFiles: item.libraryFiles,
    title: [item.media.title, item.media.subtitle].filter(Boolean).join(' — '),
    description: descriptionText(item.media.description)
  }))
}

module.exports = getSearchCatalog
