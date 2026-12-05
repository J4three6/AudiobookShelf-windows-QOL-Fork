import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { run, repository, assertRemote, inspectFiles, changedFiles, makeCommitId, validationCommands, fingerprint } from './commit-tools.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const app = join(root, 'audiobookshelf-read-listen')
const local = join(root, '.commit-local')
const statePath = join(local, 'state.json')
const git = (args, live = false) => run('git', args, root, { live })
const gh = (args) => run('gh', args, root)
const save = (state) => { writeFileSync(statePath + '.tmp', JSON.stringify(state, null, 2)); renameSync(statePath + '.tmp', statePath) }
let locked = false

function preflight() {
  assertRemote(git(['remote', 'get-url', '--push', 'origin']))
  assertRemote(git(['remote', 'get-url', 'origin']))
  if (git(['diff', '--name-only', '--diff-filter=U'])) throw new Error('Hay conflictos de Git pendientes.')
  const files = changedFiles(git)
  inspectFiles(root, files)
  git(['diff', '--check'])
  console.log(`Cambios de codigo/documentacion: ${files.length}\n${files.join('\n')}`)
  return files
}

function validate() {
  console.log('Comprobando las herramientas de publicacion...')
  run(process.execPath, ['--test', 'tools/commit-tools.test.mjs'], root, { live: true })
  const temporary = mkdtempSync(join(tmpdir(), 'read-listen-check-'))
  try {
    for (const { args, cwd, env } of validationCommands(app, temporary)) {
      console.log(`Comprobando: npm ${args.join(' ')}`)
      // npm.cmd needs cmd.exe on Windows. Arguments here are fixed, never user text.
      if (process.platform === 'win32') run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm', ...args], cwd, { live: true, env })
      else run('npm', args, cwd, { live: true, env })
    }
  } finally {
    if (dirname(temporary) !== resolve(tmpdir()) || !temporary.startsWith(join(tmpdir(), 'read-listen-check-'))) throw new Error('Ruta temporal inesperada.')
    rmSync(temporary, { recursive: true, force: true })
  }
}

function prepare(files) {
  if (!files.length) { console.log('No hay cambios nuevos. No se creara otro commit.'); return null }
  if (git(['branch', '--show-current']) !== 'main') throw new Error('Para una publicacion nueva, cambia a main conservando tus cambios. Una publicacion pendiente se reanuda automaticamente.')
  git(['fetch', 'origin', 'main'], true)
  if (git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'origin/main'])) throw new Error('main local no coincide con GitHub. Integra los cambios pendientes antes de publicar; no se sobrescribira tu trabajo.')
  const permission = JSON.parse(gh(['repo', 'view', repository, '--json', 'viewerPermission'])).viewerPermission
  if (!['WRITE', 'MAINTAIN', 'ADMIN'].includes(permission)) throw new Error('Tu cuenta no tiene permiso de escritura en este repositorio.')
  const beforeValidation = fingerprint(root, files)
  validate()
  const finalFiles = preflight()
  if (beforeValidation !== fingerprint(root, finalFiles)) throw new Error('Los archivos cambiaron durante las comprobaciones. Vuelve a ejecutar cuando termines de editar.')
  const id = makeCommitId()
  const state = { id, branch: 'sync/' + id, base: git(['rev-parse', 'HEAD']), files: finalFiles, fingerprint: beforeValidation }
  save(state)
  return state
}

function commitAndPush(state) {
  let branch = git(['branch', '--show-current'])
  if (branch === 'main') {
    if (git(['rev-parse', 'HEAD']) !== state.base) throw new Error('main cambio desde la preparacion; revisa .commit-local/state.json.')
    git(['switch', '-c', state.branch], true)
    branch = state.branch
  }
  if (branch !== state.branch) throw new Error(`La publicacion pendiente usa ${state.branch}. Regresa a esa rama para continuar.`)
  if (!state.head) {
    // Recover if the process stopped after committing but before saving state.
    if (git(['rev-parse', 'HEAD']) === state.base) {
      const files = preflight()
      if (JSON.stringify(files) !== JSON.stringify(state.files) || fingerprint(root, files) !== state.fingerprint) throw new Error('Los archivos cambiaron desde la validacion. Revisa la publicacion pendiente antes de continuar.')
      git(['add', '--', ...files], true)
      git(['commit', '-m', `chore: sync project changes (${state.id})`], true)
    } else if (git(['rev-parse', 'HEAD^']) !== state.base || git(['log', '-1', '--format=%s']) !== `chore: sync project changes (${state.id})`) throw new Error('La rama contiene un commit inesperado. Revisa la publicacion pendiente.')
    state.head = git(['rev-parse', 'HEAD'])
    save(state)
  }
  if (git(['rev-parse', 'HEAD']) !== state.head || changedFiles(git).length) throw new Error('Hay cambios nuevos despues de preparar este commit. Guardalos por separado y vuelve a ejecutar.')
  git(['push', '--no-follow-tags', '-u', 'origin', state.branch], true)
}

async function mergeAndFinish(state) {
  const prs = JSON.parse(gh(['pr', 'list', '--repo', repository, '--head', state.branch, '--state', 'all', '--json', 'number,state,url']))
  let pr = prs.find((item) => item.state !== 'CLOSED')
  const notes = join(local, 'notes.md')
  writeFileSync(notes, `## Project changes ${state.id}\n\nValidated with server tests, ESLint and the web-client build.\n\nChanged files:\n${state.files.map((file) => '- ' + file).join('\n')}\n`)
  if (!pr) {
    console.log(gh(['pr', 'create', '--repo', repository, '--base', 'main', '--head', state.branch, '--title', `chore: sync project changes (${state.id})`, '--body-file', notes]))
    pr = JSON.parse(gh(['pr', 'view', state.branch, '--repo', repository, '--json', 'number,url']))
  }
  console.log(`Pull Request: ${pr.url}`)
  let status = JSON.parse(gh(['pr', 'view', String(pr.number), '--repo', repository, '--json', 'state,mergeCommit,headRefOid']))
  if (status.headRefOid !== state.head) throw new Error('El contenido del Pull Request cambio; revisalo antes de publicar.')
  if (status.state !== 'MERGED') gh(['pr', 'merge', String(pr.number), '--repo', repository, '--auto', '--squash', '--match-head-commit', state.head])
  const deadline = Date.now() + 10 * 60 * 1000
  while (status.state !== 'MERGED' && Date.now() < deadline) {
    if (status.state === 'CLOSED') throw new Error('El Pull Request fue cerrado sin integrar.')
    console.log('Esperando la integracion en GitHub (comprobaciones y revisiones requeridas)...')
    await delay(15000)
    status = JSON.parse(gh(['pr', 'view', String(pr.number), '--repo', repository, '--json', 'state,mergeCommit,headRefOid']))
  }
  if (status.state !== 'MERGED') throw new Error(`GitHub sigue esperando. Revisa ${pr.url} y vuelve a hacer doble clic para continuar.`)
  if (status.headRefOid !== state.head) throw new Error('El PR integrado difiere del commit validado. Revisa los cambios en GitHub.')
  console.log(`Commit integrado: https://github.com/${repository}/commit/${status.mergeCommit.oid}`)
  state.published = true
  save(state)
  finish()
}

function finish() {
  git(['fetch', 'origin', 'main'], true)
  if (changedFiles(git).length) throw new Error('Commit integrado, pero aparecieron cambios locales. Se conserva el estado para reanudar sin perderlos.')
  git(['switch', 'main'], true)
  git(['merge', '--ff-only', 'origin/main'], true)
  unlinkSync(statePath)
}

try {
  if (process.argv.some((arg) => !['--check', '--validate'].includes(arg) && arg !== process.argv[0] && arg !== process.argv[1])) throw new Error('Parametro desconocido. Usa --check para inspeccionar o --validate para comprobar sin subir cambios.')
  const files = preflight()
  if (process.argv.includes('--validate')) {
    const beforeValidation = fingerprint(root, files)
    validate()
    if (beforeValidation !== fingerprint(root, preflight())) throw new Error('Los archivos cambiaron durante las comprobaciones. Vuelve a ejecutar cuando termines de editar.')
    console.log('Validacion completa sin modificar el codigo fuente ni subir commits a GitHub.')
  } else if (!process.argv.includes('--check')) {
    mkdirSync(local, { recursive: true })
    const lockPath = join(local, 'lock')
    if (existsSync(lockPath)) {
      const pid = Number(readFileSync(lockPath, 'utf8'))
      try { process.kill(pid, 0); throw new Error('Ya hay otra publicacion ejecutandose.') }
      catch (error) { if (error.code !== 'ESRCH') throw error; unlinkSync(lockPath) }
    }
    const lock = openSync(lockPath, 'wx'); writeFileSync(lock, String(process.pid)); closeSync(lock); locked = true
    const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : prepare(files)
    if (state?.published) finish()
    else if (state) { commitAndPush(state); await mergeAndFinish(state) }
  } else console.log('Revision local completada. No se cambiaron ramas, commits ni GitHub.')
} catch (error) {
  console.error(`\nNo se completo la publicacion: ${error.message}\nLos cambios locales se conservan.`)
  process.exitCode = 1
} finally {
  if (locked) unlinkSync(join(local, 'lock'))
}
