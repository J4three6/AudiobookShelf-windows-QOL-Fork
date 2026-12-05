const fsp = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const Database = require('../Database')
const Logger = require('../Logger')
const findReadListen = require('./readListen')
const { suffix } = require('./narratedEpub')

const updates = new Map()

async function read(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}

async function update(file, id, userId, payload) {
  const now = Date.now()
  const progress = await read(file) || {
    id, userId, libraryItemId: id, episodeId: null, mediaItemId: id, mediaItemType: 'book',
    duration: 0, currentTime: 0, progress: 0, isFinished: false, hideFromContinueListening: false,
    ebookLocation: null, ebookProgress: 0, startedAt: now, finishedAt: null
  }
  for (const field of ['currentTime', 'duration', 'progress', 'ebookProgress']) {
    if (Number.isFinite(payload[field])) {
      progress[field] = Math.max(0, Math.min(payload[field], field.endsWith('Time') || field === 'duration' ? Infinity : 1))
    }
  }
  if (typeof payload.ebookLocation === 'string' && payload.ebookLocation.length <= 8192) progress.ebookLocation = payload.ebookLocation
  for (const field of ['isFinished', 'hideFromContinueListening']) {
    if (typeof payload[field] === 'boolean') progress[field] = payload[field]
  }
  progress.lastUpdate = now
  progress.finishedAt = progress.isFinished ? progress.finishedAt || now : null
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const temporary = file + '.' + randomUUID()
  try {
    await fsp.writeFile(temporary, JSON.stringify(progress), { flag: 'wx' })
    await fsp.rename(temporary, file)
  } finally {
    await fsp.rm(temporary, { force: true })
  }
}

async function respond(req, res, id) {
  try {
    const item = await Database.libraryItemModel.getExpandedById(id.slice(0, -suffix.length))
    if (!item?.media) return res.sendStatus(404)
    if (!req.user.checkCanAccessLibraryItem(item)) return res.sendStatus(403)
    if (!await findReadListen(item, req.user, null, true, { narrated: true })) return res.sendStatus(404)

    const key = createHash('sha256').update(JSON.stringify([req.user.id, id])).digest('hex')
    const file = path.join(global.MetadataPath, 'read-along-progress', key + '.json')
    if (req.method === 'GET' || req.method === 'HEAD') {
      const progress = await read(file)
      return progress ? res.json(progress) : res.sendStatus(404)
    }
    const pending = updates.get(file) || Promise.resolve()
    const job = pending.catch(() => {}).then(() => req.method === 'DELETE'
      ? fsp.rm(file, { force: true })
      : update(file, id, req.user.id, req.body || {}))
    updates.set(file, job)
    try {
      await job
    } finally {
      if (updates.get(file) === job) updates.delete(file)
    }
    return res.sendStatus(200)
  } catch (error) {
    Logger.error('[NarratedProgress] Failed to access progress', error)
    return res.sendStatus(500)
  }
}

module.exports = { respond, suffix }
