const express = require('express')
const path = require('node:path')
const fs = require('node:fs/promises')
const { spawn } = require('node:child_process')
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')
const { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto')
const { SkillRequestSignatureVerifier, TimestampVerifier } = require('ask-sdk-express-adapter')
const Database = require('../Database')
const Logger = require('../Logger')
const OAuth = require('../utils/alexaOAuthStore')
const { configured: usesOAuth, mountAlexaOAuth } = require('./AlexaOAuthRouter')
const { getCatalog, matchNarrator, normalize, resolveBook } = require('../utils/alexaCatalog')
const { bookChapters, chapterAt, timeRemaining } = require('../utils/alexaChapters')

const signature = new SkillRequestSignatureVerifier()
const timestamp = new TimestampVerifier()
const hash = (value) => createHash('sha256').update(value).digest('hex')
const route = '/alexa/mi-biblioteca'
const speak = (text) => ({ outputSpeech: { type: 'PlainText', text }, shouldEndSession: true })
const send = (res, response = {}, sessionAttributes) => res.json({ version: '1.0', response, sessionAttributes })

async function loadConfig() {
  const file = path.join(global.ConfigPath, 'alexa-libros.json')
  try {
    const config = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
    if (config.enabled === true && config.skillId && /^[a-f0-9]{64}$/.test(config.secret) &&
      /^https:\/\/[a-z0-9.-]+$/i.test(config.origin) && config.bookId && config.username) return config
  } catch (error) {
    if (error.code !== 'ENOENT') Logger.error('[Alexa] Unable to read endpoint configuration', error)
  }
  return null
}

async function getLegacyUser(config) {
  const user = await Database.userModel.getUserByUsername(config.username)
  return user?.isActive && !user.isLocked ? user : null
}

async function getBook(user, bookId) {
  const item = await Database.libraryItemModel.getExpandedById(bookId)
  if (!item?.media || item.isMissing || !user.checkCanAccessLibraryItem(item)) return null
  const tracks = item.media.getTracklist(item.id)
  if (!tracks.length || tracks.some((track) => !track.metadata?.path || !Number.isFinite(track.duration) || track.duration <= 0)) return null
  const duration = tracks.at(-1).startOffset + tracks.at(-1).duration
  return { user, item, tracks, duration }
}

function sign(config, body) {
  return createHmac('sha256', config.secret).update(body).digest('base64url')
}

function playbackToken(config, bookId, start, leadMs, identity) {
  const body = Buffer.from(JSON.stringify({ id: bookId, start, leadMs, ...identity, expires: Date.now() + 24 * 60 * 60 * 1000, nonce: randomBytes(12).toString('hex') })).toString('base64url')
  return body + '.' + sign(config, body)
}

function playbackClaims(config, token, allowExpired = false) {
  if (!/^[a-zA-Z0-9_-]{1,512}\.[a-zA-Z0-9_-]{43}$/.test(token || '')) return false
  const [body, sig] = token.split('.')
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(sign(config, body)))) return false
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
    return typeof claims.id === 'string' && (allowExpired || claims.expires > Date.now()) &&
      Number.isFinite(claims.start ?? 0) && (claims.start ?? 0) >= 0 &&
      Number.isInteger(claims.leadMs ?? 0) && (claims.leadMs ?? 0) >= 0 && (claims.leadMs ?? 0) <= 15000 ? claims : null
  } catch {
    return false
  }
}

async function requestPairing(userId) {
  const pending = path.join(global.ConfigPath, 'alexa-libros-pending.json')
  let request
  try { request = JSON.parse(await fs.readFile(pending, 'utf8')) } catch {}
  const userHash = hash(userId)
  if (request?.expires > Date.now()) {
    return request.userHash === userHash ? request.code : null
  }
  const code = String(randomInt(100000, 1000000))
  const value = JSON.stringify({ code, userHash, expires: Date.now() + 10 * 60 * 1000 })
  const temporary = pending + '.' + randomBytes(8).toString('hex')
  try {
    await fs.writeFile(temporary, value, { flag: 'wx' })
    await fs.rename(temporary, pending)
  } finally {
    await fs.rm(temporary, { force: true })
  }
  return code
}

async function* transcode(book, claims, signal) {
  let leadMs = claims.leadMs
  for (const track of book.tracks) {
    if (signal.aborted) return
    if (claims.start >= track.startOffset + track.duration) continue
    const seek = Math.max(0, claims.start - track.startOffset)
    const ffmpeg = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-loglevel', 'error', '-ss', String(seek),
      '-i', track.metadata.path, '-map', '0:a:0', '-map_metadata', '-1',
      '-ac', '1', '-ar', '44100',
      ...(leadMs ? ['-af', 'adelay=' + leadMs + ':all=1'] : []),
      '-c:a', 'libmp3lame', '-b:a', '64k', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', 'pipe:1'
    ], { windowsHide: true, signal, stdio: ['ignore', 'pipe', 'ignore'] })
    ffmpeg.once('error', (error) => ffmpeg.stdout.destroy(error))
    const exited = new Promise((resolve) => ffmpeg.once('close', resolve))
    try {
      yield* ffmpeg.stdout
      const code = await exited
      if (code && !signal.aborted) throw new Error('MP3 encoder exited with code ' + code)
    } finally {
      if (ffmpeg.exitCode === null && ffmpeg.signalCode === null) ffmpeg.kill()
    }
    leadMs = 0
  }
}

function actualPosition(claims, offset, duration) {
  return Math.min(duration, (claims.start ?? 0) + Math.max(0, offset - (claims.leadMs ?? 0)) / 1000)
}

function chapterList(res, chapters, index, bookId) {
  const page = chapters.slice(index, index + 5)
  if (!page.length) return send(res, speak('Ya llegaste al final del índice.'))
  const next = index + page.length
  const text = (index === 0 ? 'Índice. ' : '') + page.map((chapter) => chapter.label).join('. ') + '. ' +
    (next < chapters.length ? 'Di sigue para oír más, o el número de capítulo para saltar.' : 'Puedes decir un número de capítulo para saltar.')
  const prompt = speak(text)
  return send(res, { ...prompt, shouldEndSession: false, reprompt: { outputSpeech: speak('Di capítulo y el número.').outputSpeech } },
    { activeBookId: bookId, chapterIndexPage: next })
}

function mountAlexa(router) {
  mountAlexaOAuth(router, loadConfig)
  const lastBookByDevice = new Map()
  router.get(route + '/status', async (req, res) => {
    const config = await loadConfig()
    res.set('Cache-Control', 'no-store')
    return res.json({ enabled: !!config, paired: !!config?.alexaUserHash })
  })

  router.get(route + '/audio/:token.mp3', async (req, res, next) => {
    try {
      const config = await loadConfig()
      if (!config) return res.sendStatus(404)
      const claims = playbackClaims(config, req.params.token)
      if (!claims || claims.start === undefined) return res.sendStatus(404)
      let user
      if (claims.userId && usesOAuth(config) && await OAuth.activeGrant(claims.userId, claims.grantId)) {
        user = await OAuth.grantUser(claims.userId)
      } else if (!claims.userId && config.alexaUserHash && !config.oauth?.requireOAuth) {
        user = await getLegacyUser(config)
      }
      if (!user || !(await getCatalog(config, user, claims.id)).length) return res.sendStatus(404)
      const book = await getBook(user, claims.id)
      if (!book || claims.start >= book.duration) return res.sendStatus(404)

      res.type('audio/mpeg')
      res.set('Cache-Control', 'private, no-store, no-transform')
      res.set('Accept-Ranges', 'none')
      if (req.method === 'HEAD') return res.end()

      const abort = new AbortController()
      res.once('close', () => abort.abort())
      await pipeline(Readable.from(transcode(book, claims, abort.signal)), res)
    } catch (error) {
      if (!res.destroyed) next(error)
      else if (error.message.startsWith('MP3 encoder')) Logger.warn('[Alexa] ' + error.message)
    }
  })

  router.post(route, express.raw({ type: 'application/json', limit: '64kb' }), async (req, res, next) => {
    const config = await loadConfig()
    if (!config) return res.sendStatus(404)
    if (!Buffer.isBuffer(req.body)) return res.sendStatus(400)
    const raw = req.body.toString('utf8')
    let envelope
    try {
      envelope = JSON.parse(raw)
      const application = envelope.context?.System?.application || envelope.session?.application
      if (application?.applicationId !== config.skillId) return res.sendStatus(401)
      await timestamp.verify(raw)
      await signature.verify(raw, req.headers)
    } catch {
      return res.sendStatus(401)
    }

    const request = envelope.request
    const userId = envelope.context?.System?.user?.userId || envelope.session?.user?.userId
    if (typeof userId !== 'string' || !userId || !request?.type) return res.sendStatus(401)
    try {
      const alexaHash = hash(userId)
      const accessToken = envelope.context?.System?.user?.accessToken || envelope.session?.user?.accessToken
      const callback = request.type.startsWith('AudioPlayer.')
      if (request.type === 'AlexaSkillEvent.SkillDisabled') {
        if (usesOAuth(config)) await OAuth.revokeAlexaUser(alexaHash)
        return send(res)
      }

      let linked
      if (usesOAuth(config) && accessToken) linked = await OAuth.resolveAccess(accessToken, alexaHash)
      if (!linked && usesOAuth(config) && callback) {
        const claims = playbackClaims(config, request.token, true)
        if (claims?.alexaHash === alexaHash && await OAuth.activeGrant(claims.userId, claims.grantId)) {
          const user = await OAuth.grantUser(claims.userId)
          if (user) linked = { user, grantId: claims.grantId }
        }
      }
      const legacy = !linked && !accessToken && !config.oauth?.requireOAuth && config.alexaUserHash === alexaHash
      if (!linked && !legacy) {
        if (request.type !== 'LaunchRequest' && request.type !== 'IntentRequest') return send(res)
        if (usesOAuth(config)) return send(res, { ...speak('Vincula tu cuenta de Libros desde la aplicación de Alexa.'), card: { type: 'LinkAccount' } })
        if (config.alexaUserHash) return send(res, speak('Esta cuenta de Alexa no está vinculada a Libros.'))
        const code = await requestPairing(userId)
        return send(res, speak(code ? 'Para vincular Mi Biblioteca, escribe en la bandeja de Libros el código: ' + [...code].join(', ') : 'Ya existe una solicitud de vinculación. Intenta más tarde.'))
      }

      const user = linked?.user || await getLegacyUser(config)
      if (!user) return send(res, request.type === 'IntentRequest' || request.type === 'LaunchRequest'
        ? speak('Tu cuenta de Libros no está disponible.') : {})
      const identity = linked ? { userId: user.id, grantId: linked.grantId, alexaHash } : undefined
      const intent = request.intent?.name
      const stop = ['AMAZON.PauseIntent', 'AMAZON.StopIntent', 'AMAZON.CancelIntent', 'SalirDeBiblioteca'].includes(intent)
      const stopped = request.type === 'AudioPlayer.PlaybackStopped'
      const finished = request.type === 'AudioPlayer.PlaybackFinished'
      const playByTitle = ['ReproducirAudiolibro', 'ElegirAudiolibroPorTitulo', 'CambiarNarracion', 'CambiarNarradorActual'].includes(intent)
      const indexPage = envelope.session?.attributes?.chapterIndexPage
      const moreIndex = intent === 'ContinuarIndice' || (Number.isInteger(indexPage) &&
        ['AMAZON.NextIntent', 'AMAZON.ResumeIntent'].includes(intent))
      const nextChapter = ['AMAZON.NextIntent', 'CapituloSiguiente'].includes(intent) && !moreIndex
      const previousChapter = ['AMAZON.PreviousIntent', 'CapituloAnterior'].includes(intent)
      const chapterNumber = intent === 'IrACapitulo'
      const rewind = intent === 'RetrocederAudio'
      const seek = nextChapter || previousChapter || chapterNumber || rewind
      const index = intent === 'LeerIndice'
      const chapterStatus = intent === 'CapituloActual'
      const listLibraries = intent === 'ListarBibliotecas'
      const resume = intent === 'AMAZON.ResumeIntent' || intent === 'ReanudarAudiolibro'
      const play = playByTitle || seek || (resume && !moreIndex)
      const deviceId = JSON.stringify([alexaHash, user.id, envelope.context?.System?.device?.deviceId])
      const lastPlayback = lastBookByDevice.get(deviceId)
      const audio = envelope.context?.AudioPlayer
      const token = stopped || finished ? request.token : audio?.token
      const candidate = playbackClaims(config, token, true)
      const claims = candidate && (identity
        ? candidate.userId === identity.userId && candidate.grantId === identity.grantId && candidate.alexaHash === alexaHash
        : !candidate.userId) ? candidate : null
      const currentId = claims?.id || envelope.session?.attributes?.activeBookId || lastPlayback?.id
      if (request.type === 'AudioPlayer.PlaybackFailed') {
        const code = request.error?.type
        Logger.warn('[Alexa] Playback failed: ' + (/^MEDIA_ERROR_[A-Z_]+$/.test(code || '') ? code : 'unknown'))
        return send(res)
      }
      if (!stop && !stopped && !finished && !play && !index && !moreIndex && !chapterStatus && !listLibraries) {
        if (request.type !== 'LaunchRequest' && intent !== 'AMAZON.HelpIntent') return send(res)
        const prompt = speak('¿Qué libro quieres reproducir?')
        return send(res, { ...prompt, shouldEndSession: false, reprompt: { outputSpeech: prompt.outputSpeech } }, { activeBookId: currentId })
      }
      const offset = stop ? audio?.offsetInMilliseconds : request.offsetInMilliseconds
      if (listLibraries) {
        const libraries = await Database.libraryModel.findAll({ attributes: ['id', 'name'], order: [['displayOrder', 'ASC']] })
        const names = libraries.filter((library) => user.checkCanAccessLibrary(library.id)).map((library) => library.name)
        return send(res, speak(names.length ? 'Tus bibliotecas son: ' + names.join(', ') + '.' : 'Tu cuenta no tiene bibliotecas disponibles.'))
      }
      if (!currentId && (seek || index || moreIndex || chapterStatus)) {
        return send(res, speak('Primero elige un audiolibro.'))
      }
      const catalog = user ? await getCatalog(config, user, !playByTitle ? currentId || config.bookId : null) : []
      const current = catalog.find((group) => group.versions.some((version) => version.id === currentId))
      const slots = request.intent?.slots
      const titleSlot = slots?.consulta ?? slots?.titulo
      const title = normalize(titleSlot?.value)
      const resolvedTitles = (titleSlot?.resolutions?.resolutionsPerAuthority || [])
        .filter((authority) => authority.status?.code === 'ER_SUCCESS_MATCH')
        .flatMap((authority) => authority.values || [])
        .map((entry) => normalize(entry.value?.name))
        .filter(Boolean)
      const switching = intent === 'CambiarNarracion' || intent === 'CambiarNarradorActual' ||
        /^cambia (?:a |al |el narrador|la narracion)/.test(title)
      let selected
      if (!playByTitle) {
        selected = catalog.flatMap((group) => group.versions).find((version) => version.id === (currentId || config.bookId))
      } else {
        const requested = switching ? null : resolveBook(catalog, title) || resolvedTitles.map((name) => resolveBook(catalog, name)).find(Boolean)
        const pending = catalog.find((group) => group.key === envelope.session?.attributes?.pendingNarrator)
        const group = switching ? current : requested || pending
        if (!group) return send(res, speak(switching
          ? 'No tengo un audiolibro activo. Primero elige uno.'
          : 'No encontré ese audiolibro.'))
        const switchFrom = switching ? currentId : requested ? null : envelope.session?.attributes?.switchFrom
        const options = group.versions.filter((option) => option.id !== switchFrom)
        if (!options.length) return send(res, speak('No hay más narraciones disponibles.'))
        const spokenMatches = matchNarrator(options, title)
        const matches = spokenMatches.length ? spokenMatches : matchNarrator(options, resolvedTitles[0] || "")
        if (matches.length === 1) {
          selected = matches[0]
        } else if (!switchFrom && options.length === 1) {
          selected = options[0]
        } else {
          const names = [...new Set(options.map((option) => option.narrator).filter(Boolean))]
          if (!names.length) return send(res, speak('Las ediciones disponibles no tienen nombre de narrador en Libros.'))
          const prompt = speak('¿Cuál prefieres? ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' o ' : '') + names.at(-1) + '.')
          return send(res, { ...prompt, shouldEndSession: false, reprompt: { outputSpeech: prompt.outputSpeech } }, {
            activeBookId: currentId, pendingNarrator: group.key, switchFrom
          })
        }
      }
      const book = selected && await getBook(user, selected.id)
      if (book && (stop || stopped || finished) && claims && Number.isFinite(offset)) {
        const currentTime = finished ? book.duration : actualPosition(claims, offset, book.duration)
        if (lastPlayback?.token === token) lastPlayback.position = currentTime
        await book.user.createUpdateMediaProgressFromPayload({ libraryItemId: book.item.id, duration: book.duration, currentTime, progress: currentTime / book.duration, isFinished: finished })
      }
      if (stop) return send(res, { directives: [{ type: 'AudioPlayer.Stop' }], shouldEndSession: true })
      if (!book && (play || index || moreIndex || chapterStatus)) return send(res, speak('El audiolibro no está disponible.'))
      if (!play && !index && !moreIndex && !chapterStatus) return send(res)
      const progress = book.user.getOldMediaProgress(book.item.id)
      const position = Number(progress?.currentTime) || 0
      let start = progress?.isFinished || position >= book.duration ? 0 : Math.max(0, position)
      const livePosition = claims?.id === selected.id && Number.isFinite(audio?.offsetInMilliseconds)
        ? actualPosition(claims, audio.offsetInMilliseconds, book.duration)
        : lastPlayback?.id === selected.id ? lastPlayback.position : start
      let announcement = playByTitle ? 'Reproduciendo ' + selected.title + (selected.narrator ? ', ' + selected.narrator : '') + '.' : ''
      if (rewind) {
        const seconds = Number(slots?.segundos?.value)
        if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) return send(res, speak('Di cuántos segundos quieres retroceder, entre uno y tres mil seiscientos.'))
        start = Math.max(0, livePosition - seconds)
      } else if (seek || index || moreIndex || chapterStatus) {
        const chapters = bookChapters(book)
        if (!chapters.length) return send(res, speak('Esta edición no tiene capítulos registrados en Libros.'))
        const currentChapter = chapterAt(chapters, livePosition)
        const chapter = chapters[currentChapter]
        if (index || moreIndex) return chapterList(res, chapters, moreIndex && Number.isInteger(indexPage) ? indexPage : 0, selected.id)
        if (chapterStatus) {
          return send(res, speak('Vas en ' + chapter.label + '. Faltan ' + timeRemaining(chapter.end - livePosition) + ' para terminar esta sección.'))
        }
        const number = Number(slots?.numero?.value)
        const target = chapterNumber ? chapters.find((entry) => entry.number !== null && entry.number === number)
          : nextChapter ? chapters[currentChapter + 1]
            : chapters[Math.max(0, currentChapter - (livePosition - chapter.start <= 5 ? 1 : 0))]
        if (!target) return send(res, speak(nextChapter ? 'Estás en el último capítulo.' : 'No encontré ese número en el índice de esta edición.'))
        start = target.start
        if (chapterNumber) announcement = target.label + '.'
      }
      // Some Echo devices start the stream while Alexa is still speaking.
      const leadMs = announcement ? Math.min(15000, 900 + announcement.split(/\s+/).length * 500) : 0
      const streamToken = playbackToken(config, selected.id, start, leadMs, identity)
      lastBookByDevice.set(deviceId, { id: selected.id, position: start, token: streamToken })
      return send(res, {
        ...(announcement ? speak(announcement) : {}),
        directives: [{
          type: 'AudioPlayer.Play', playBehavior: 'REPLACE_ALL',
          audioItem: { stream: { url: config.origin + global.RouterBasePath + route + '/audio/' + streamToken + '.mp3', token: streamToken, offsetInMilliseconds: 0 } }
        }],
        shouldEndSession: true
      })
    } catch (error) {
      next(error)
    }
  })
}

module.exports = mountAlexa
