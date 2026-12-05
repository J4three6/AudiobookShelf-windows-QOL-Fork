const { expect } = require('chai')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { EventEmitter } = require('node:events')
const OllamaWorkerPool = require('../../../server/managers/OllamaWorkerPool')

describe('Local GPU worker lifecycle', () => {
  let directory, pool, services, children, launches, calls
  async function service() {
    const server = http.createServer(async (req, res) => {
      let body = ''; for await (const part of req) body += part
      calls.push({ route: req.url, body: body && JSON.parse(body), port: server.address().port })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(req.url === '/api/ps' ? { models: [{ name: 'embedding' }, { name: 'other-chat' }] } : { version: 'test' }))
    })
    services.push(server)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    return 'http://127.0.0.1:' + server.address().port
  }
  async function config(primary) {
    const workers = []
    for (let i = 0; i < 2; i++) {
      const url = await service(); await new Promise((resolve) => services.at(-1).close(resolve))
      workers.push({ id: 'gpu' + i, device: String(i), label: 'GPU ' + i, url })
    }
    await fs.writeFile(path.join(directory, 'gpu-workers.json'), JSON.stringify({ version: 1, executable: process.execPath, workers, releasePrimaryModels: ['embedding'] }))
    pool = new OllamaWorkerPool(directory, primary, (executable, args, options) => {
      const child = new EventEmitter(); child.exitCode = null
      child.kill = () => { child.exitCode = 0; child.emit('exit', 0) }
      children.push(child); launches.push({ executable, args, options })
      const server = http.createServer((req, res) => {
        let body = ''; req.on('data', (part) => { body += part })
        req.on('end', () => {
          calls.push({ route: req.url, body: body && JSON.parse(body), port: server.address().port })
          res.end(JSON.stringify(req.url === '/api/ps' ? { models: [{ name: 'embedding' }] } : { version: 'test' }))
        })
      })
      services.push(server); server.listen(Number(new URL('http://' + options.env.OLLAMA_HOST).port), '127.0.0.1')
      return child
    })
  }
  beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'abs-gpu-pool-')); services = []; children = []; launches = []; calls = [] })
  afterEach(async () => {
    await pool?.stop()
    await Promise.all(services.map((server) => new Promise((resolve) => server.close(resolve))))
    await fs.rm(directory, { recursive: true, force: true }); pool = null
  })

  it('starts separate pinned, hidden servers, unloads only selected primary models and stops owned workers', async () => {
    const primary = await service(); await config(primary); await pool.start()
    expect(pool.available).to.have.length(2)
    expect(launches.map((entry) => entry.options.env.CUDA_VISIBLE_DEVICES)).to.deep.equal(['0', '1'])
    expect(launches.every((entry) => entry.options.windowsHide && entry.options.env.OLLAMA_MAX_LOADED_MODELS === '1')).to.equal(true)
    const primaryPort = Number(new URL(primary).port)
    expect(calls.filter((call) => call.port === primaryPort && call.route === '/api/generate').map((call) => call.body.model)).to.deep.equal(['embedding'])
    await pool.yieldMemory()
    expect(calls.filter((call) => call.port !== primaryPort && call.route === '/api/generate')).to.have.length(2)
    // Normal shutdown uses the retained child IPC handle, including in isolated Windows hosts.
    children.forEach((child) => { child.connected = true; child.send = (message) => { expect(message).to.equal('shutdown'); child.kill() } })
    await pool.stop()
    expect(children.every((child) => child.exitCode === 0)).to.equal(true)
  })

  it('refuses to adopt an occupied port and retains the other healthy GPU', async () => {
    const primary = await service(); await config(primary)
    const data = JSON.parse(await fs.readFile(path.join(directory, 'gpu-workers.json'), 'utf8'))
    data.workers[0].url = await service()
    await fs.writeFile(path.join(directory, 'gpu-workers.json'), JSON.stringify(data)); await pool.start()
    expect(pool.available).to.have.length(1)
    expect(pool.status()[0]).to.include({ ready: false, error: 'start-failed' })
    expect(launches).to.have.length(1)
  })

  it('leaves the legacy server alone when no GPU configuration exists', async () => {
    pool = new OllamaWorkerPool(directory, 'http://127.0.0.1:13000', () => { throw new Error('must not launch') })
    await pool.start(); expect(pool.enabled).to.equal(false)
  })
})
