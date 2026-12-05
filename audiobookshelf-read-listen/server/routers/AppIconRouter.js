const express = require('express')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const Logger = require('../Logger')

const pngSignature = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex')
const filename = 'app-icon.png'

function isAppIcon(body) {
  return Buffer.isBuffer(body) && body.length >= 45 &&
    body.subarray(0, pngSignature.length).equals(pngSignature) &&
    body.readUInt32BE(16) === 256 && body.readUInt32BE(20) === 256 &&
    body.subarray(-pngEnd.length).equals(pngEnd)
}

async function readAppIcon() {
  try {
    return await fs.readFile(path.join(global.ConfigPath, filename))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const assetFolder = process.env.NODE_ENV === 'production' ? 'client/dist' : 'client/static'
    return fs.readFile(path.join(global.appRoot, assetFolder, filename))
  }
}

function appIconUrl(png) {
  const version = createHash('sha256').update(png).digest('hex').slice(0, 16)
  return (global.RouterBasePath || '') + '/app-icon-' + version + '.png'
}

function asIco(png) {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

async function sendAppIcon(req, res, next) {
  try {
    const png = await readAppIcon()
    const ico = req.path === '/favicon.ico'
    res.set({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' })
    res.type(ico ? 'image/x-icon' : 'image/png').send(ico ? asIco(png) : png)
  } catch (error) {
    next(error)
  }
}

async function sendAppHtml(file, res) {
  const [html, icon] = await Promise.all([fs.readFile(file, 'utf8'), readAppIcon()])
  const url = appIconUrl(icon)
  const head = html.replace(/<link\b[^>]*\bhref="[^"]*\/app-icon(?:-[a-f0-9]{16})?\.png"[^>]*>/g, (link) => {
    return link.replace(/href="[^"]+"/, 'href="' + url + '"')
  })
  res.set('Cache-Control', 'no-cache').type('html').send(head)
}

async function sendAppManifest(file, res) {
  const [manifest, icon] = await Promise.all([fs.readFile(file, 'utf8'), readAppIcon()])
  const data = JSON.parse(manifest)
  data.icons = [{ src: appIconUrl(icon), sizes: '256x256', type: 'image/png' }]
  res.set('Cache-Control', 'no-cache').json(data)
}

function configureAppIcon(router) {
  const adminOnly = (req, res, next) => {
    if (!req.user?.isAdminOrUp) return res.sendStatus(403)
    next()
  }

  router.put('/app-icon', adminOnly, express.raw({ type: 'image/png', limit: '512kb' }), async (req, res) => {
    if (!isAppIcon(req.body)) return res.status(400).send('Expected a 256×256 PNG')
    const destination = path.join(global.ConfigPath, filename)
    const temp = destination + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temp, req.body, { flag: 'wx' })
      await fs.rename(temp, destination)
      res.json({ url: appIconUrl(req.body) })
    } catch (error) {
      Logger.error('[AppIcon] Could not save icon', error)
      res.sendStatus(500)
    } finally {
      await fs.rm(temp, { force: true }).catch(() => {})
    }
  })

  router.delete('/app-icon', adminOnly, async (req, res) => {
    try {
      await fs.rm(path.join(global.ConfigPath, filename), { force: true })
      res.json({ url: appIconUrl(await readAppIcon()) })
    } catch (error) {
      Logger.error('[AppIcon] Could not reset icon', error)
      res.sendStatus(500)
    }
  })
}

module.exports = { configureAppIcon, sendAppIcon, sendAppHtml, sendAppManifest }
