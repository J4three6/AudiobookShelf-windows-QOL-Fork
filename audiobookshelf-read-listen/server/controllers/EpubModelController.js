const EpubSearch = require('../managers/EpubSearchManager')

class EpubModelController {
  async list(req, res) {
    if (!req.user.isAdminOrUp) return res.sendStatus(403)
    if (!EpubSearch.running) return res.sendStatus(503)
    res.set('Cache-Control', 'no-store')
    try {
      res.json({ models: await EpubSearch.listModels() })
    } catch {
      res.sendStatus(503)
    }
  }
}

module.exports = new EpubModelController()
