const express = require('express')
const passport = require('passport')
const Logger = require('../Logger')
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto')
const RateLimiterFactory = require('../utils/rateLimiterFactory')
const Store = require('../utils/alexaOAuthStore')

const base = '/alexa/oauth'
const cookie = 'librosAlexaLink'
const formBody = express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 16 })
const authorizationHosts = new Set(['pitangui.amazon.com', 'layla.amazon.com', 'alexa.amazon.co.jp'])
const cookieLifetime = 10 * 60 * 1000

const equals = (a, b) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
const html = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
const configured = (config) => !!(config?.oauth?.enabled === true && config.oauth.clientId && /^[a-f0-9]{64}$/.test(config.oauth.clientSecretHash) &&
  Array.isArray(config.oauth.redirectUris) && config.oauth.redirectUris.length)
const route = (suffix) => (global.RouterBasePath || '') + base + suffix

function validRedirect(value, config) {
  if (typeof value !== 'string' || !config.oauth.redirectUris.includes(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash &&
      authorizationHosts.has(url.hostname) && /^\/api\/skill\/link\/[A-Za-z0-9_-]+$/.test(url.pathname)
  } catch {
    return false
  }
}

function safeHeaders(res) {
  res.set({
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  })
}

function sign(config, body) {
  return createHmac('sha256', config.secret).update('alexa-oauth-form:').update(body).digest('base64url')
}

function wrapForm(config, fields) {
  const body = Buffer.from(JSON.stringify(fields)).toString('base64url')
  return body + '.' + sign(config, body)
}

function unwrapForm(config, value, nonce, sameOrigin) {
  if (typeof value !== 'string' || value.length > 16384) return null
  const [body, signature, unexpected] = value.split('.')
  if (!body || !signature || unexpected !== undefined || !equals(sign(config, body), signature)) return null
  try {
    const fields = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    const sameBrowser = typeof nonce === 'string' ? fields.nonce === nonce : sameOrigin
    return fields.expires > Date.now() && sameBrowser && validRedirect(fields.redirect, config) ? fields : null
  } catch {
    return null
  }
}

function page(title, content) {
  return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    html(title) + '</title><style>body{font:1rem system-ui;margin:0;background:#f4f4f1;color:#17231b}main{max-width:27rem;margin:8vh auto;padding:1.5rem}label{display:block;margin-top:1rem}input:not([type=hidden]),button{box-sizing:border-box;width:100%;font:inherit;padding:.75rem;margin-top:.3rem;border-radius:.4rem}input{border:1px solid #788178;background:white}button{margin-top:1rem;background:#285c38;color:white;border:0}a{color:#285c38}</style><main><h1>' +
    html(title) + '</h1>' + content + '</main></html>'
}

function form(res, signed, redirect, error) {
  const alexaOrigin = new URL(redirect).origin
  res.set({
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' " + alexaOrigin
  })
  const message = error ? '<p role="alert">No pudimos iniciar sesión. Verifica tus datos de Libros.</p>' : ''
  return res.status(error ? 401 : 200).type('html').send(page('Vincular Mi Biblioteca',
    '<p>Inicia sesión en Libros para que Alexa pueda consultar tus bibliotecas, reproducir tus audiolibros y guardar tu avance.</p>' +
    message + '<form method="post" action="' + html(route('/authorize')) + '">' +
    '<input type="hidden" name="flow" value="' + html(signed) + '">' +
    '<label>Usuario de Libros<input name="username" autocomplete="username" required maxlength="200"></label>' +
    '<label>Contraseña<input name="password" type="password" autocomplete="current-password" required maxlength="512"></label>' +
    '<button>Vincular cuenta</button></form><p><a href="' + html(route('/privacy')) + '">Política de privacidad</a></p>'))
}

function decodeFormField(value) {
  return decodeURIComponent(value.replace(/\+/g, ' '))
}

function credentials(req) {
  const authorization = req.get('authorization')
  if (!authorization) return [req.body?.client_id, req.body?.client_secret]
  if (req.body?.client_id !== undefined || req.body?.client_secret !== undefined) return []
  const match = /^Basic ([A-Za-z0-9+/=]{1,2048})$/i.exec(authorization)
  if (!match) return []
  try {
    const data = Buffer.from(match[1], 'base64').toString('utf8')
    const delimiter = data.indexOf(':')
    return delimiter > 0 ? [decodeFormField(data.slice(0, delimiter)), decodeFormField(data.slice(delimiter + 1))] : []
  } catch {
    return []
  }
}

function oauthError(res, status, error) {
  Logger.warn('[Alexa OAuth] Token exchange rejected: ' + error)
  if (status === 401) res.set('WWW-Authenticate', 'Basic realm="Mi Biblioteca"')
  return res.status(status).json({ error })
}

function mountAlexaOAuth(router, loadConfig) {
  router.get(base + '/authorize', async (req, res, next) => {
    try {
      safeHeaders(res)
      const config = await loadConfig()
      if (!configured(config)) return res.sendStatus(404)
      const { client_id: clientId, redirect_uri: redirect, response_type: type, state, scope, code_challenge: challenge, code_challenge_method: method } = req.query
      const invalid = [
        [clientId !== config.oauth.clientId, 'client_id'],
        [!validRedirect(redirect, config), 'redirect_uri'],
        [type !== 'code', 'response_type'],
        [typeof state !== 'string' || !state || state.length > 8192, 'state'],
        [method !== 'S256' || typeof challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(challenge), 'pkce'],
        [scope !== undefined && scope !== '' && scope !== Store.scope, 'scope']
      ].filter(([failed]) => failed).map(([, field]) => field)
      if (invalid.length) {
        Logger.warn('[Alexa OAuth] Authorization rejected: ' + invalid.join(', ') + (invalid.includes('state') ? ' (length: ' + (typeof state === 'string' ? state.length : 'missing or duplicated') + ')' : ''))
        return res.status(400).send('Solicitud de vinculación inválida.')
      }
      const nonce = randomBytes(24).toString('base64url')
      const signed = wrapForm(config, { redirect, state, challenge, nonce, expires: Date.now() + cookieLifetime })
      res.cookie(cookie, nonce, { path: route('/authorize'), secure: true, httpOnly: true, sameSite: 'lax', maxAge: cookieLifetime })
      return form(res, signed, redirect, false)
    } catch (error) {
      next(error)
    }
  })

  router.post(base + '/authorize', formBody, RateLimiterFactory.getAuthRateLimiter(), async (req, res, next) => {
    try {
      safeHeaders(res)
      const config = await loadConfig()
      if (!configured(config)) return res.sendStatus(404)
      const signed = req.body?.flow
      const nonce = req.cookies?.[cookie]
      const origin = req.get('Origin')
      const fetchSite = req.get('Sec-Fetch-Site')
      // Some Alexa in-app browsers do not retain the cookie between these two requests.
      // A browser-proven same-origin POST can use the signed form without the cookie.
      const sameOrigin = fetchSite !== 'cross-site' && (origin === config.origin ||
        ((!origin || origin === 'null') && fetchSite === 'same-origin'))
      const fields = unwrapForm(config, signed, nonce, sameOrigin)
      if (!fields) {
        Logger.warn('[Alexa OAuth] Form rejected: signed=' + (typeof signed === 'string') +
          ', cookie=' + (typeof nonce === 'string') + ', sameOrigin=' + sameOrigin)
        return res.status(400).send('La solicitud expiró. Vuelve a abrir la vinculación desde la app de Alexa.')
      }
      if (!global.ServerSettings?.authActiveAuthMethods?.includes('local')) return res.sendStatus(503)
      if (typeof req.body.username !== 'string' || req.body.username.length > 200 ||
        typeof req.body.password !== 'string' || !req.body.password || req.body.password.length > 512) return form(res, signed, fields.redirect, true)
      passport.authenticate('local', { session: false }, async (error, user) => {
        if (error) return next(error)
        if (!user?.isActive || user.isLocked) return form(res, signed, fields.redirect, true)
        try {
          const code = await Store.issueCode(user.id, fields.redirect, fields.challenge)
          const redirect = new URL(fields.redirect)
          redirect.searchParams.set('state', fields.state)
          redirect.searchParams.set('code', code)
          res.clearCookie(cookie, { path: route('/authorize'), secure: true, httpOnly: true, sameSite: 'lax' })
          return res.redirect(303, redirect.href)
        } catch (issueError) {
          next(issueError)
        }
      })(req, res, next)
    } catch (error) {
      next(error)
    }
  })

  router.post(base + '/token', formBody, async (req, res, next) => {
    try {
      safeHeaders(res)
      const config = await loadConfig()
      if (!configured(config)) return res.sendStatus(404)
      if (!req.is('application/x-www-form-urlencoded') || !req.body) return oauthError(res, 400, 'invalid_request')
      const [id, secret] = credentials(req)
      if (id !== config.oauth.clientId || typeof secret !== 'string' || !equals(Store.digest(secret), config.oauth.clientSecretHash)) {
        return oauthError(res, 401, 'invalid_client')
      }
      let result
      if (req.body.grant_type === 'authorization_code') {
        const { code, redirect_uri: redirectUri, code_verifier: verifier } = req.body
        if (!validRedirect(redirectUri, config) || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
          return oauthError(res, 400, 'invalid_grant')
        }
        result = await Store.exchangeCode({ code, redirectUri, verifier: createHash('sha256').update(verifier).digest('base64url') })
      } else if (req.body.grant_type === 'refresh_token') {
        result = await Store.refreshAccess(req.body.refresh_token)
      } else {
        return oauthError(res, 400, 'unsupported_grant_type')
      }
      return result ? res.json(result) : oauthError(res, 400, 'invalid_grant')
    } catch (error) {
      next(error)
    }
  })

  router.get(base + '/privacy', async (req, res, next) => {
    try {
      safeHeaders(res)
      const config = await loadConfig()
      if (!configured(config) || !config.oauth.privacyContact) return res.sendStatus(404)
      return res.type('html').send(page('Privacidad de Mi Biblioteca',
        '<p>Mi Biblioteca conecta Alexa con el servidor de Audiobookshelf administrado por el operador de Libros.</p>' +
        '<p>La vinculación guarda identificadores de cuenta y credenciales de acceso de alcance limitado. La skill procesa tus solicitudes de voz transcritas, el catálogo permitido por tu cuenta, las narraciones que seleccionas y tu posición de reproducción. La contraseña de Libros se introduce en el sitio de Libros; Alexa recibe credenciales de vinculación, no esa contraseña.</p>' +
        '<p>Libros puede guardar el usuario y la dirección IP en sus registros de inicio de sesión para diagnosticar problemas y detectar intentos fallidos.</p>' +
        '<p>Alexa recibe los datos necesarios para responder y reproducir el audiolibro solicitado. Tu avance se guarda en tu cuenta de Libros. Puedes deshabilitar la skill desde la app de Alexa. Para solicitar acceso, corrección o eliminación de datos de Mi Biblioteca, contacta con el operador en ' +
        '<!--email_off-->' + html(config.oauth.privacyContact) + '<!--/email_off-->.</p>'))
    } catch (error) {
      next(error)
    }
  })
}

module.exports = { configured, mountAlexaOAuth }

