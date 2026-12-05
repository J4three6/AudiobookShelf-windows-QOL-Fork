import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assertRemote, assertSafePath, inspectFiles, changedFiles, makeCommitId, validationCommands, run, fingerprint } from './commit-tools.mjs'

test('only the intended GitHub repository is accepted', () => {
  assert.doesNotThrow(() => assertRemote('https://github.com/UTMVH/read-listen.git'))
  assert.doesNotThrow(() => assertRemote('git@github.com:UTMVH/read-listen.git'))
  assert.throws(() => assertRemote('https://github.com/other/read-listen.git'))
})

test('runtime data, indices, books, credentials and nested Git backups cannot be staged', () => {
  for (const path of ['Data/config.json', 'Data-Read-Listen/users.json', '.env', 'a/.env.production', 'a/.git-upstream-viejo/config', 'a/node_modules/index.js', 'a/dist-server/index.js', 'a/client/dist-prefixed/index.html', 'indexado/queue.json', 'book.epub', 'book.m4b', 'db.sqlite-wal', 'a/WindowsSettings.json.previous', 'alexa-libros.json', 'private.key', '.release-local/state.json', '.commit-local/state.json', '../other/file']) {
    assert.throws(() => assertSafePath(path), undefined, path)
  }
  for (const path of ['audiobookshelf-read-listen/server/Auth.js', 'docs/adr/0003-one-click-commits.md', 'tools/push-changes.mjs', 'Logo.png']) assert.doesNotThrow(() => assertSafePath(path))
})

test('staged-only changes and filenames with spaces are preserved without shell parsing', () => {
  const git = (args) => args[0] === 'ls-files' ? 'server/a.js\0docs/my file.md\0' : 'server/b.js\0server/a.js\0'
  assert.deepEqual(changedFiles(git), ['docs/my file.md', 'server/a.js', 'server/b.js'])
})

test('secret-like contents are rejected even in an ordinary source filename', () => {
  const directory = mkdtempSync(join(tmpdir(), 'release-test-'))
  try {
    writeFileSync(join(directory, 'a.js'), 'const token = "' + 'ghp_' + 'x'.repeat(36) + '"')
    assert.throws(() => inspectFiles(directory, ['a.js']), /credencial/)
    writeFileSync(join(directory, 'a.js'), 'export const color = "blue"')
    assert.doesNotThrow(() => inspectFiles(directory, ['a.js', 'deleted.js']))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('validation includes tests, installed ESLint and a separate web build', () => {
  const commands = validationCommands('/app', '/temporary-client')
  assert.deepEqual(commands[0].args, ['test'])
  assert.deepEqual(commands[1].args, ['exec', '--no', '--', 'eslint', 'server', 'test'])
  assert.equal(commands[2].env.ABS_GENERATE_DIR, join('/temporary-client', 'dist'))
  assert.equal(commands[2].env.ABS_BUILD_SW_DEST, join('/temporary-client', 'sw.js'))
  assert.equal(commands[2].env.ROUTER_BASE_PATH, '/audiobookshelf')
})

test('the client directs generated service workers outside tracked source and copies them to the build', async () => {
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  const configPath = require.resolve('../audiobookshelf-read-listen/client/nuxt.config.js')
  const directory = mkdtempSync(join(tmpdir(), 'commit-sw-test-'))
  const previousDestination = process.env.ABS_BUILD_SW_DEST
  try {
    // The config reads its icon at import time; no other build hooks run in this test.
    process.env.ABS_BUILD_SW_DEST = join(directory, 'sw.js')
    delete require.cache[configPath]
    const config = require(configPath)
    assert.equal(config.pwa.workbox.swDest, process.env.ABS_BUILD_SW_DEST)
    const output = join(directory, 'dist')
    mkdirSync(join(output, '_nuxt'), { recursive: true })
    writeFileSync(process.env.ABS_BUILD_SW_DEST, '// generated worker fixture')
    await config.hooks['generate:done']({ distPath: output })
    assert.equal(readFileSync(join(output, 'sw.js'), 'utf8'), '// generated worker fixture')
    delete process.env.ABS_BUILD_SW_DEST
    delete require.cache[configPath]
    assert.equal(require(configPath).pwa.workbox.swDest, undefined)
  } finally {
    if (previousDestination === undefined) delete process.env.ABS_BUILD_SW_DEST
    else process.env.ABS_BUILD_SW_DEST = previousDestination
    delete require.cache[configPath]
    rmSync(directory, { recursive: true, force: true })
  }
})

test('failed child commands abort the pipeline', () => {
  assert.throws(() => run(process.execPath, ['-e', 'process.exit(7)'], process.cwd()))
})

test('edits to the same filenames invalidate the validated snapshot', () => {
  const directory = mkdtempSync(join(tmpdir(), 'release-test-'))
  try {
    writeFileSync(join(directory, 'a.js'), 'before')
    const previous = fingerprint(directory, ['a.js'])
    writeFileSync(join(directory, 'a.js'), 'after')
    assert.notEqual(fingerprint(directory, ['a.js']), previous)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('commit identifiers use a sortable UTC timestamp without changing the upstream version', () => {
  assert.equal(makeCommitId(new Date('2026-11-26T12:34:56Z')), 'read-listen-20261126-123456')
})

test('the launcher has no release creation or tag push commands', () => {
  const source = readFileSync(new URL('./push-changes.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /gh\(\[\s*['"]release['"]|git\(\[\s*['"]tag['"]|--tags|--follow-tags/)
  assert.match(source, /git\(\['push', '--no-follow-tags'/)
})
