const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(process.argv[2])
function replace(file, before, after) {
  const target = path.join(root, file)
  const text = fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n')
  if (text.split(before).length !== 2) throw new Error('Unexpected source in ' + file)
  fs.writeFileSync(target, text.replace(before, () => after))
}
replace('server/Server.js', "    require('./routers/AlexaRouter')(router)\n\n", '')
for (const file of ['routers/AlexaRouter.js', 'routers/AlexaOAuthRouter.js', 'utils/alexaOAuthStore.js', 'utils/alexaCatalog.js', 'utils/alexaChapters.js']) {
  fs.unlinkSync(path.join(root, 'server', file))
}
replace('index.js', 'const optionDefinitions = [', `if (process.argv[2] === '--qol-worker-host' && process.env.ABS_EPUB_WORKER_PARENT_PID) {
  require('./server/utils/ollamaWorkerHost').runHost(process.argv[3], Number(process.env.ABS_EPUB_WORKER_PARENT_PID))
} else {
const optionDefinitions = [`)
replace('index.js', "const ROUTER_BASE_PATH = process.env.ROUTER_BASE_PATH ?? '/audiobookshelf'", "const ROUTER_BASE_PATH = process.env.ROUTER_BASE_PATH ?? '/'")
fs.appendFileSync(path.join(root, 'index.js'), '\n}\n')
replace('server/managers/OllamaWorkerPool.js',
  "[path.join(__dirname, '../utils/ollamaWorkerHost.js'), config.executable]",
  "[process.pkg ? '--qol-worker-host' : path.join(__dirname, '../utils/ollamaWorkerHost.js'), config.executable]")
replace('server/utils/graphRagProcess.js',
  "    const worker = path.join(global.appRoot || path.resolve(__dirname, '../..'), 'graphrag', 'worker.py')",
  "    const appRoot = process.pkg ? path.dirname(process.execPath) : global.appRoot || path.resolve(__dirname, '../..')\n    const worker = path.join(appRoot, 'graphrag', 'worker.py')")
const packagePath = path.join(root, 'package.json')
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
pkg.pkg.assets.push('node_modules/sqlite3/build/Release/*.node', 'static/**/*')
fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n')
