const { QueryTypes, Transaction } = require('sequelize')
const { createHash, randomBytes } = require('node:crypto')
const Database = require('../Database')

const ACCESS_SECONDS = 3600
const SESSION_MS = 365 * 24 * 3600 * 1000
const CODE_MS = 5 * 60 * 1000
const scope = 'audiobooks:play'
const digest = (value) => createHash('sha256').update(value).digest('hex')
const opaque = () => randomBytes(32).toString('base64url')
const isOpaque = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)

let initialized
let instance

async function db() {
  const conn = Database.sequelize
  if (conn !== instance) {
    instance = conn
    initialized = undefined
  }
  if (!initialized) {
    initialized = conn.query("CREATE TABLE IF NOT EXISTS alexaOAuthTokens (" +
      "digest TEXT PRIMARY KEY, kind TEXT NOT NULL, userId TEXT NOT NULL, grantId TEXT NOT NULL, " +
      "expires INTEGER NOT NULL, redirectUri TEXT, challenge TEXT, alexaUserHash TEXT)", { logging: false })
      .then(() => conn.query('CREATE INDEX IF NOT EXISTS alexaOAuthGrantIndex ON alexaOAuthTokens (grantId, kind)', { logging: false }))
      .catch((error) => { initialized = undefined; throw error })
  }
  await initialized
  return conn
}

const options = (replacements, transaction) => ({ replacements, transaction, logging: false })

async function insert(conn, token, kind, userId, grantId, expires, redirectUri, challenge, tx) {
  await conn.query('INSERT INTO alexaOAuthTokens (digest, kind, userId, grantId, expires, redirectUri, challenge) ' +
    'VALUES (:digest, :kind, :userId, :grantId, :expires, :redirectUri, :challenge)',
  options({ digest: digest(token), kind, userId, grantId, expires, redirectUri: redirectUri ?? null, challenge: challenge ?? null }, tx))
}

async function lookup(conn, token, kind, tx) {
  if (!isOpaque(token)) return null
  const rows = await conn.query('SELECT * FROM alexaOAuthTokens WHERE digest = :digest AND kind = :kind AND expires > :now',
    { ...options({ digest: digest(token), kind, now: Date.now() }, tx), type: QueryTypes.SELECT })
  return rows[0] || null
}

async function issueCode(userId, redirectUri, challenge) {
  const conn = await db()
  const token = opaque()
  await insert(conn, token, 'code', userId, opaque(), Date.now() + CODE_MS, redirectUri, challenge)
  return token
}

async function issueAccess(conn, userId, grantId, tx) {
  const token = opaque()
  await insert(conn, token, 'access', userId, grantId, Date.now() + ACCESS_SECONDS * 1000, null, null, tx)
  return token
}

async function grantUser(userId) {
  const user = await Database.userModel.getUserById(userId)
  return user?.isActive && !user.isLocked ? user : null
}

async function exchangeCode({ code, redirectUri, verifier }) {
  const conn = await db()
  const pending = await lookup(conn, code, 'code')
  if (!pending || pending.redirectUri !== redirectUri || pending.challenge !== verifier || !await grantUser(pending.userId)) return null
  return conn.transaction({ type: Transaction.TYPES.IMMEDIATE, logging: false }, async (tx) => {
    const record = await lookup(conn, code, 'code', tx)
    if (!record || record.redirectUri !== redirectUri || record.challenge !== verifier) return null
    await conn.query('DELETE FROM alexaOAuthTokens WHERE digest = :digest', options({ digest: record.digest }, tx))
    const refresh = opaque()
    await insert(conn, refresh, 'refresh', record.userId, record.grantId, Date.now() + SESSION_MS, null, null, tx)
    const access = await issueAccess(conn, record.userId, record.grantId, tx)
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: ACCESS_SECONDS, scope }
  })
}

async function refreshAccess(refresh) {
  const conn = await db()
  const record = await lookup(conn, refresh, 'refresh')
  if (!record || !await grantUser(record.userId)) return null
  return conn.transaction({ type: Transaction.TYPES.IMMEDIATE, logging: false }, async (tx) => {
    const current = await lookup(conn, refresh, 'refresh', tx)
    if (!current) return null
    await conn.query("DELETE FROM alexaOAuthTokens WHERE expires <= :now", options({ now: Date.now() }, tx))
    await conn.query('UPDATE alexaOAuthTokens SET expires = :expires WHERE digest = :digest',
      options({ expires: Date.now() + SESSION_MS, digest: current.digest }, tx))
    const access = await issueAccess(conn, current.userId, current.grantId, tx)
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: ACCESS_SECONDS, scope }
  })
}

async function activeGrant(userId, grantId) {
  if (typeof userId !== 'string' || !isOpaque(grantId)) return false
  const conn = await db()
  const rows = await conn.query("SELECT 1 FROM alexaOAuthTokens WHERE kind = 'refresh' AND grantId = :grantId AND userId = :userId AND expires > :now LIMIT 1",
    { ...options({ userId, grantId, now: Date.now() }), type: QueryTypes.SELECT })
  return !!rows.length
}

async function resolveAccess(token, alexaUserHash) {
  if (!isOpaque(token)) return null
  const conn = await db()
  const record = await lookup(conn, token, 'access')
  if (!record) return null
  await conn.query("UPDATE alexaOAuthTokens SET alexaUserHash = :alexaUserHash WHERE kind = 'refresh' AND grantId = :grantId AND alexaUserHash IS NULL",
    options({ alexaUserHash, grantId: record.grantId }))
  const rows = await conn.query("SELECT userId FROM alexaOAuthTokens WHERE kind = 'refresh' AND grantId = :grantId AND alexaUserHash = :alexaUserHash AND expires > :now",
    { ...options({ grantId: record.grantId, alexaUserHash, now: Date.now() }), type: QueryTypes.SELECT })
  if (!rows.length || rows[0].userId !== record.userId) return null
  const user = await grantUser(record.userId)
  return user ? { user, grantId: record.grantId } : null
}

async function revokeAlexaUser(alexaUserHash) {
  const conn = await db()
  await conn.query("DELETE FROM alexaOAuthTokens WHERE grantId IN (SELECT grantId FROM alexaOAuthTokens WHERE kind = 'refresh' AND alexaUserHash = :alexaUserHash)",
    options({ alexaUserHash }))
}

module.exports = { digest, scope, issueCode, exchangeCode, refreshAccess, activeGrant, resolveAccess, revokeAlexaUser, grantUser }
