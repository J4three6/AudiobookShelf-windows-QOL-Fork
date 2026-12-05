import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'

export const repository = 'UTMVH/read-listen'
export const remoteUrl = 'https://github.com/UTMVH/read-listen.git'

export function run(command, args, cwd, { live = false, env = process.env } = {}) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', stdio: live ? 'inherit' : 'pipe', windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(result.error?.message || `${command} ${args.slice(0, 2).join(' ')}: ${result.stderr || 'fallo; revisa la salida anterior'}`)
  return (result.stdout || '').trim()
}

export function assertRemote(url) {
  if (![remoteUrl, remoteUrl.slice(0, -4), 'git@github.com:UTMVH/read-listen.git'].includes(url)) throw new Error('origin no apunta a UTMVH/read-listen. No se publicara en otro repositorio.')
}

export function assertSafePath(file) {
  const normalized = file.replaceAll('\\', '/')
  const forbidden = /(^|\/)(?:\.git(?:[-.][^/]*)?|\.(?:release|commit)-local|\.env(?:\.[^/]*)?|Data(?:-Read-Listen)?|ReadListen-Updates|node_modules|windows-runtime|dist(?:-server|-prefixed|-root-[^/]+)?|\.nuxt|indexado|coverage|bin|obj)(\/|$)/i
  if (normalized.startsWith('/') || normalized.split('/').includes('..') || forbidden.test(normalized) || /(?:WindowsSettings\.json|alexa-.*\.json|credentials|id_rsa|id_ed25519|\.sqlite(?:-.*)?$|\.(?:exe|dll|epub|mobi|pdf|m4b|mp3|bin|pem|key)$)/i.test(normalized)) {
    throw new Error(`Archivo privado o generado entre los cambios: ${file}. No se subira.`)
  }
}

export function inspectFiles(root, files) {
  for (const file of files) {
    assertSafePath(file)
    const path = join(root, file)
    if (!existsSync(path)) continue // Deleted source files are legitimate changes.
    if (lstatSync(path).isSymbolicLink()) throw new Error(`Revisa el enlace simbolico antes de publicar: ${file}`)
    if (lstatSync(path).size > 20 * 1024 * 1024) throw new Error(`Archivo mayor de 20 MB: ${file}. Revisalo antes de publicar.`)
    const text = readFileSync(path).toString('utf8')
    if (/(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)/.test(text)) throw new Error(`Posible credencial en ${file}. Retirala antes de publicar.`)
  }
}

export function changedFiles(git) {
  return [...new Set(git(['ls-files', '--modified', '--deleted', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean).concat(git(['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)))].sort()
}

export function makeCommitId(date = new Date()) {
  return 'read-listen-' + date.toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.\d+Z$/, '')
}

export function fingerprint(root, files) {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(file + '\0')
    hash.update(existsSync(join(root, file)) ? readFileSync(join(root, file)) : '<deleted>')
    hash.update('\0')
  }
  return hash.digest('hex')
}

export function validationCommands(app, tempDirectory) {
  const npm = (args, cwd = app, env) => ({ args, cwd, env })
  return [
    npm(['test']),
    npm(['exec', '--no', '--', 'eslint', 'server', 'test']),
    npm(['run', 'generate'], join(app, 'client'), { ...process.env, ROUTER_BASE_PATH: '/audiobookshelf', ABS_GENERATE_DIR: join(tempDirectory, 'dist'), ABS_BUILD_SW_DEST: join(tempDirectory, 'sw.js') })
  ]
}
