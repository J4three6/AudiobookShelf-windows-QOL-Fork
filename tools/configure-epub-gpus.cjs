const fs = require('node:fs/promises')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { validateConfig } = require('../audiobookshelf-read-listen/server/utils/ollamaWorkerConfig')

async function detectConfig(modelsDirectory) {
  const candidates = [...new Set([process.env.LOCALAPPDATA, path.join(process.env.USERPROFILE, 'AppData/Local')])].filter(Boolean)
  const executable = (await Promise.all(candidates.map(async (root) => {
    const file = path.join(root, 'Programs/Ollama/ollama.exe')
    return await fs.access(file).then(() => file, () => null)
  }))).find(Boolean)
  if (!executable) throw new Error('Ollama is not installed in the current user profile')
  const devices = execFileSync('nvidia-smi.exe', ['--query-gpu=index,uuid,name', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true })
    .trim().split(/\r?\n/).map((line) => line.split(',').map((part) => part.trim())).slice(0, 2)
  if (devices.length !== 2) throw new Error('Two NVIDIA GPUs are required for this preset')
  return { version: 1, enabled: true, executable,
    modelsDirectory: modelsDirectory || process.env.OLLAMA_MODELS || path.join(process.env.USERPROFILE, '.ollama/models'),
    releasePrimaryModels: ['qwen3-embedding:4b', 'qwen3-embedding:0.6b'],
    workers: devices.map(([index, device, name], position) => ({ id: 'gpu-' + index, label: 'GPU ' + index + ' · ' + name, device, url: 'http://127.0.0.1:' + (13001 + position) })) }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 2 || args[0] !== '--models-directory')) throw new Error('Usage: node tools/configure-epub-gpus.cjs [--models-directory "absolute folder"]')
  const settingsPath = path.join(__dirname, '../audiobookshelf-read-listen/WindowsSettings.json')
  const settings = JSON.parse((await fs.readFile(settingsPath, 'utf8')).replace(/^\uFEFF/, ''))
  const directory = settings.epubSearchIndexDir
  if (!directory || !path.isAbsolute(directory)) throw new Error('WindowsSettings.json needs an absolute epubSearchIndexDir')
  const config = await detectConfig(args[1])
  validateConfig(config, 'http://' + (process.env.OLLAMA_HOST || '127.0.0.1:11434').replace(/^https?:\/\//, ''))
  await fs.access(config.modelsDirectory)
  const stores = await Promise.all(['manifests', 'manifests-v2'].map((name) => fs.readdir(path.join(config.modelsDirectory, name)).catch(() => [])))
  if (!stores.some((entries) => entries.length)) throw new Error('No installed model manifests found. Supply --models-directory "the actual Ollama models folder"')
  const destination = path.join(directory, 'gpu-workers.json')
  // Re-running the setup must not silently discard an edited machine configuration.
  try { await fs.writeFile(destination, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' }) }
  catch (error) { if (error.code !== 'EEXIST') throw error; throw new Error('gpu-workers.json already exists; edit it or back it up before running setup again') }
  process.stdout.write('Configuración guardada: ' + destination + '\nReinicia Libros para activar las dos GPU. Los índices existentes se conservan.\n')
}

main().catch((error) => { process.stderr.write(error.message + '\n'); process.exitCode = 1 })
