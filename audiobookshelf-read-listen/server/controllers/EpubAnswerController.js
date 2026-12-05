const Path = require('path')
const Logger = require('../Logger')
const EpubSearch = require('../managers/EpubSearchManager')
const getSearchCatalog = require('../utils/epubSearchCatalog')
const epubAnswer = require('../utils/epubAnswer')

const MAX_QUESTION_LENGTH = 500

function readQuestion(req) {
  const question = typeof req.body?.q === 'string' ? req.body.q.trim() : ''
  return question && question.length <= MAX_QUESTION_LENGTH ? question : null
}

/**
 * Runs retrieval, sends the sources, then streams the generated answer as NDJSON.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {string} question
 * @param {() => Promise<{ status: string, progress?: number, sources?: object[], titles?: object[] }>} retrieve
 */
async function streamAnswer(req, res, question, retrieve) {
  res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
  const send = (event) => res.write(JSON.stringify(event) + '\n')
  const abort = new AbortController()
  res.on('close', () => abort.abort())
  const release = EpubSearch.holdIndexing()
  try {
    await release.ready
    const retrieved = await retrieve()
    if (retrieved.status !== 'ready') {
      send({ type: 'status', status: retrieved.status, progress: retrieved.progress || 0 })
      return
    }
    const { sources } = retrieved
    send({ type: 'sources', sources, titles: retrieved.titles || [] })
    if (!sources.length) {
      send({ type: 'done', citations: [] })
      return
    }
    const model = epubAnswer.normalizeModel(global.ServerSettings?.epubAnswerModel)
    const answer = await epubAnswer.generateAnswer({ url: EpubSearch.url, model, question, sources, signal: abort.signal, keepAlive: EpubSearch.pool?.enabled ? 0 : '30m', onToken: (text) => send({ type: 'token', text }) })
    send({ type: 'done', citations: epubAnswer.extractCitations(answer, sources.length) })
  } catch (error) {
    if (abort.signal.aborted) return
    if (error instanceof epubAnswer.AnswerError) {
      send({ type: 'error', code: error.code, model: epubAnswer.normalizeModel(global.ServerSettings?.epubAnswerModel) })
    } else {
      Logger.error('[EpubAnswer] Could not answer', error.message)
      send({ type: 'error', code: 'unavailable' })
    }
  } finally {
    release()
    res.end()
  }
}

class EpubAnswerController {
  /**
   * POST /api/ebook-search/answer — question over every book the user can access
   */
  async answerLibrary(req, res) {
    const question = readQuestion(req)
    if (!question) return res.sendStatus(400)
    if (!EpubSearch.running) return res.sendStatus(503)
    await streamAnswer(req, res, question, async () => {
      const result = await EpubSearch.searchLibrary(await getSearchCatalog(req.user), question, 0, { expandContext: true })
      if (result.status !== 'ready') return result
      return { status: 'ready', sources: epubAnswer.buildSources(result.passages), titles: result.titles.slice(0, 4) }
    })
  }

  /**
   * POST /api/items/:id/ebook-answer/:fileid? — question about one EPUB (runs after LibraryItemController.middleware)
   */
  async answerItem(req, res) {
    const question = readQuestion(req)
    if (!question) return res.sendStatus(400)
    if (!EpubSearch.running) return res.sendStatus(503)
    const ebook = req.params.fileid ? req.libraryFile : req.libraryItem.media.ebookFile
    if (!ebook?.metadata?.path || Path.extname(ebook.metadata.path).toLowerCase() !== '.epub') return res.sendStatus(404)
    const book = { id: req.libraryItem.id, title: req.libraryItem.media.title, libraryId: req.libraryItem.libraryId }
    await streamAnswer(req, res, question, async () => {
      const result = await EpubSearch.search(req.libraryItem, ebook, question, 12, 0, { expandContext: true })
      if (result.status !== 'ready') return result
      return { status: 'ready', sources: epubAnswer.buildSources(result.results, book, req.params.fileid || null) }
    })
  }
}

module.exports = new EpubAnswerController()
