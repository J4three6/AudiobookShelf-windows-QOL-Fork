const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { extractEpubFragments } = require('../audiobookshelf-read-listen/server/utils/epubSearchText')

const defaultRoot = 'E:\\Libros'
const defaultOutput = 'E:\\Libros\\indexado\\recuento-epub'
const description = 'Texto normalizado del orden de lectura EPUB: palabras separadas por espacios; caracteres Unicode, incluidos signos. Un espacio entre palabras y un salto de linea entre secciones. Sin HTML, imagenes ni OCR. Cada archivo se cuenta por separado, incluidas copias o ediciones repetidas. No se cuentan tokens de Qwen.'

function countFragments(fragments) {
  const ends = new Map()
  let words = 0, charactersWithoutSpaces = 0, textUtf8Bytes = 0
  for (const fragment of fragments) {
    const end = ends.get(fragment.section) || 0
    if (fragment.end <= end) continue
    const tokens = fragment.text.split(/\s+/u).filter(Boolean).slice(Math.max(0, end - fragment.start))
    for (const token of tokens) {
      words++
      charactersWithoutSpaces += [...token].length
      textUtf8Bytes += Buffer.byteLength(token, 'utf8')
    }
    ends.set(fragment.section, fragment.end)
  }
  // Normalized spaces and section separators each occupy one character/UTF-8 byte.
  const separators = Math.max(0, words - 1)
  return { words, characters: charactersWithoutSpaces + separators, charactersWithoutSpaces, textUtf8Bytes: textUtf8Bytes + separators }
}

function inside(candidate, parent) {
  const relative = path.relative(parent, candidate)
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
}

async function findEpubs(root, excluded) {
  if (!(await fs.stat(root)).isDirectory()) throw new Error('La ruta de libros debe ser una carpeta.')
  const files = [], pending = [root]
  while (pending.length) {
    const directory = pending.pop()
    if (excluded.some((entry) => inside(directory, entry))) continue
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name)
      // Do not follow junctions/symlinks into repeated or unrelated libraries.
      if (entry.isDirectory()) pending.push(fullPath)
      else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.epub') files.push(fullPath)
    }
  }
  return files.sort((a, b) => a.localeCompare(b))
}

async function scanLibrary(root, excluded, onProgress = () => {}, extract = extractEpubFragments) {
  const started = Date.now(), files = await findEpubs(root, excluded), books = []
  const totals = { files: files.length, counted: 0, failed: 0, epubBytes: 0, words: 0, characters: 0, charactersWithoutSpaces: 0, textUtf8Bytes: 0 }
  for (const [index, file] of files.entries()) {
    const book = { file, relativePath: path.relative(root, file) }
    try {
      const stat = await fs.stat(file)
      const counts = countFragments(await extract(file))
      const after = await fs.stat(file)
      if (stat.size !== after.size || stat.mtimeMs !== after.mtimeMs) throw new Error('El archivo cambio durante el recuento; vuelve a ejecutar la herramienta.')
      Object.assign(book, counts, { epubBytes: stat.size, status: 'ok' })
      for (const key of ['epubBytes', 'words', 'characters', 'charactersWithoutSpaces', 'textUtf8Bytes']) totals[key] += book[key]
      totals.counted++
    } catch (error) {
      Object.assign(book, { status: 'error', error: String(error.message).slice(0, 240) })
      totals.failed++
    }
    books.push(book)
    onProgress(index + 1, files.length, book)
  }
  return { version: 1, createdAt: new Date().toISOString(), root, definition: description, elapsedSeconds: (Date.now() - started) / 1000, totals, books }
}

function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+@\-\t\r]/u.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

function summary(report) {
  const { totals } = report
  const number = (value) => value.toLocaleString('es-MX')
  return ['RECUENTO DE EPUB', `Carpeta: ${report.root}`, `Fecha: ${report.createdAt}`, '',
    `EPUB encontrados: ${number(totals.files)}`, `Contados: ${number(totals.counted)}`, `Con error: ${number(totals.failed)}`,
    `Palabras: ${number(totals.words)}`, `Caracteres con espacios: ${number(totals.characters)}`,
    `Caracteres sin espacios: ${number(totals.charactersWithoutSpaces)}`, `Texto normalizado UTF-8: ${number(totals.textUtf8Bytes)} bytes`,
    `Tamano de los EPUB contados: ${number(totals.epubBytes)} bytes`, `Duracion del recuento: ${number(report.elapsedSeconds)} segundos`, '', description,
    'Los totales excluyen los archivos con error. Para estimar entrenamiento faltan el tokenizer de Qwen, las pasadas y una prueba de rendimiento.',
    ...report.books.filter((book) => book.status === 'error').map((book) => `ERROR: ${book.relativePath}: ${book.error}`), ''].join('\r\n')
}

async function writeReports(report, output) {
  await fs.mkdir(output, { recursive: true })
  const columns = ['Archivo', 'Palabras', 'Caracteres con espacios', 'Caracteres sin espacios', 'Bytes texto UTF-8', 'Bytes EPUB', 'Estado', 'Error']
  const rows = report.books.map((book) => [book.relativePath, book.words, book.characters, book.charactersWithoutSpaces, book.textUtf8Bytes, book.epubBytes, book.status, book.error])
  const formats = { json: JSON.stringify(report, null, 2) + '\n', csv: '\ufeff' + [columns, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n', txt: summary(report) }
  for (const [extension, content] of Object.entries(formats)) {
    const target = path.join(output, 'recuento-epub.' + extension), temporary = target + '.' + process.pid + '.tmp'
    await fs.writeFile(temporary, content, 'utf8')
    await fs.rename(temporary, target)
  }
}

function readOptions(args) {
  const options = { root: defaultRoot, output: defaultOutput }
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]
    if (argument === '--help') return { help: true }
    if (!['--root', '--output'].includes(argument) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error('Usa --root "carpeta de libros" y/o --output "carpeta de informes".')
    options[argument.slice(2)] = args[++index]
  }
  options.root = path.resolve(options.root)
  options.output = path.resolve(options.output)
  if (inside(options.root, options.output)) throw new Error('La carpeta de informes debe estar fuera o dentro de una subcarpeta de la biblioteca, no contener toda la biblioteca.')
  return options
}

async function main() {
  const options = readOptions(process.argv.slice(2))
  if (options.help) { console.log('Contar-EPUB.bat [--root "E:\\Libros"] [--output "E:\\Libros\\indexado\\recuento-epub"]'); return }
  try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* Priority is optional on restricted Windows accounts. */ }
  console.log('Leyendo EPUB en ' + options.root + '. No se usa Ollama ni se modifica la biblioteca.\n')
  const report = await scanLibrary(options.root, [path.resolve(defaultRoot, 'indexado'), options.output], (done, total, book) => console.log(`[${done}/${total}] ${book.status === 'ok' ? book.words.toLocaleString('es-MX') + ' palabras' : 'ERROR'}: ${book.relativePath}`))
  await writeReports(report, options.output)
  console.log('\n' + summary(report) + '\nInformes guardados en: ' + options.output)
  process.exitCode = !report.totals.files ? 1 : report.totals.failed ? 2 : 0
}

if (require.main === module) main().catch((error) => { console.error('No se completo el recuento: ' + error.message); process.exitCode = 1 })
module.exports = { countFragments, findEpubs, scanLibrary, writeReports, readOptions }
