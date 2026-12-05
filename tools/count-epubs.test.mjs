import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { countFragments, findEpubs, scanLibrary, writeReports, readOptions } = require('./count-epubs.cjs')

test('counts Unicode text once across overlapping passages and section boundaries', () => {
  const fragments = [
    { section: 0, start: 0, end: 3, text: 'El niño llegó.' },
    { section: 0, start: 1, end: 4, text: 'niño llegó. 😀' },
    { section: 1, start: 0, end: 1, text: 'Fin.' }
  ]
  const expected = 'El niño llegó. 😀\nFin.'
  assert.deepEqual(countFragments(fragments), { words: 5, characters: [...expected].length, charactersWithoutSpaces: [...expected.replace(/\s/gu, '')].length, textUtf8Bytes: Buffer.byteLength(expected) })
  assert.equal(countFragments([...fragments, fragments[0]]).words, 5)
})

test('validates CLI arguments and prevents report output from excluding the whole library', () => {
  assert.throws(() => readOptions(['--unknown']), /Usa/)
  assert.throws(() => readOptions(['--root']), /Usa/)
  assert.throws(() => readOptions(['--output', '--root', 'books']), /Usa/)
  assert.throws(() => readOptions(['--root', '/library/books', '--output', '/library']), /informes/)
  assert.deepEqual(readOptions(['--help']), { help: true })
})

test('scans nested EPUBs, excludes runtime folders, reports errors and writes text-free reports', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'epub-count-'))
  try {
    const excluded = join(directory, 'indexado'), output = join(excluded, 'reports'), nested = join(directory, 'Libros con espacios')
    await mkdir(excluded)
    await mkdir(nested)
    await writeFile(join(directory, 'first.epub'), 'fixture')
    await writeFile(join(nested, 'broken.EPUB'), 'fixture')
    await writeFile(join(excluded, 'ignored.epub'), 'fixture')
    await writeFile(join(directory, 'audio.mp3'), 'fixture')
    assert.equal((await findEpubs(directory, [excluded])).length, 2)
    const progress = []
    const extract = async (file) => {
      if (file.endsWith('broken.EPUB')) throw new Error('protected')
      return [{ section: 0, start: 0, end: 2, text: 'secret content' }]
    }
    const report = await scanLibrary(directory, [excluded], (done, total) => progress.push([done, total]), extract)
    assert.equal(report.totals.files, 2)
    assert.equal(report.totals.counted, 1)
    assert.equal(report.totals.failed, 1)
    assert.equal(report.totals.words, 2)
    assert.deepEqual(progress, [[1, 2], [2, 2]])
    await writeReports(report, output)
    const saved = JSON.parse(await readFile(join(output, 'recuento-epub.json'), 'utf8'))
    assert.deepEqual(saved.totals, report.totals)
    assert.ok(!(await readFile(join(output, 'recuento-epub.json'), 'utf8')).includes('secret content'))
    assert.match(await readFile(join(output, 'recuento-epub.txt'), 'utf8'), /Con error: 1/)
    assert.match(await readFile(join(output, 'recuento-epub.csv'), 'utf8'), /broken.EPUB/)
    await writeReports(report, output)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('handles an empty library and rejects a file passed as the root', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'epub-count-empty-'))
  try {
    assert.equal((await scanLibrary(directory, [])).totals.files, 0)
    const file = join(directory, 'file.txt')
    await writeFile(file, '')
    await assert.rejects(findEpubs(file, []), /carpeta/)
    await assert.rejects(findEpubs(join(directory, 'missing'), []), /ENOENT/)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
