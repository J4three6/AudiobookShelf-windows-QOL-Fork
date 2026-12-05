const fs = require('node:fs/promises')
const { openSync, closeSync } = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { validateConfig } = require('../utils/ollamaWorkerConfig')

async function assertFree(url) {
  const address = new URL(url)
  await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(Number(address.port), address.hostname, () => server.close(resolve))
  })
}

class OllamaWorkerPool {
  constructor(directory, primaryUrl, launch = spawn) {
    this.directory = directory
    this.primaryUrl = primaryUrl
    this.launch = launch
    this.slots = []
    this.enabled = false
  }

  get available() { return this.slots.filter((slot) => slot.ready) }

  async request(url, route, body, timeout = 10000) {
    const response = await fetch(url + route, { ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeout) })
    if (!response.ok) throw new Error('Local GPU worker request failed')
    return response.json()
  }

  async start() {
    let config
    try { config = validateConfig(JSON.parse((await fs.readFile(path.join(this.directory, 'gpu-workers.json'), 'utf8')).replace(/^\uFEFF/, '')), this.primaryUrl) }
    catch (error) { if (error.code === 'ENOENT') return; throw error }
    if (!config) return
    this.enabled = true
    await fs.access(config.executable)
    await this.unload(this.primaryUrl, config.releasePrimaryModels).catch(() => {})
    for (const definition of config.workers) {
      const slot = { ...definition, ready: false, error: null, child: null }
      this.slots.push(slot)
      try { await this.startSlot(slot, config) }
      catch { slot.error = 'start-failed' }
    }
  }

  async startSlot(slot, config) {
    await assertFree(slot.url) // Never adopt or terminate an unrelated process already using a port.
    const logs = path.join(this.directory, 'gpu-workers', 'logs')
    await fs.mkdir(logs, { recursive: true })
    const descriptor = openSync(path.join(logs, slot.id + '.log'), 'a')
    try {
      slot.child = this.launch(process.execPath, [path.join(__dirname, '../utils/ollamaWorkerHost.js'), config.executable], {
        windowsHide: true, stdio: ['ignore', descriptor, descriptor, 'ipc'],
        env: { ...process.env, ABS_EPUB_WORKER_PARENT_PID: String(process.pid), OLLAMA_HOST: new URL(slot.url).host, CUDA_VISIBLE_DEVICES: slot.device,
          ...(config.modelsDirectory ? { OLLAMA_MODELS: config.modelsDirectory } : {}),
          OLLAMA_MAX_LOADED_MODELS: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_KEEP_ALIVE: '-1', OLLAMA_DEBUG: 'false',
          OLLAMA_VULKAN: 'false', OLLAMA_NO_CLOUD: 'true', OLLAMA_NOPRUNE: 'true' }
      })
    } finally { closeSync(descriptor) }
    slot.child.once('error', () => { slot.error = 'start-failed' })
    slot.child.once('exit', () => { slot.ready = false })
    for (let attempt = 0; attempt < 80; attempt++) {
      if (slot.error || slot.child.exitCode !== null) throw new Error('GPU worker exited')
      try { await this.request(slot.url, '/api/version', null, 500); slot.ready = true; return }
      catch { await delay(250) }
    }
    throw new Error('GPU worker did not become ready')
  }

  async unload(url, onlyModels) {
    if (onlyModels && !onlyModels.length) return
    const loaded = await this.request(url, '/api/ps')
    for (const model of loaded.models || []) {
      if (!onlyModels || onlyModels.includes(model.name)) await this.request(url, '/api/generate', { model: model.name, keep_alive: 0 }, 30000)
    }
  }

  async yieldMemory() {
    if (!this.enabled) return
    if (!this.yielding) this.yielding = Promise.all(this.available.map((slot) => this.unload(slot.url))).finally(() => { this.yielding = null })
    await this.yielding
  }

  async stop() {
    await Promise.all(this.slots.filter((slot) => slot.child).map(async (slot) => {
      await this.unload(slot.url).catch(() => {})
      if (slot.child.exitCode !== null) return
      if (slot.child.connected) {
        const exited = new Promise((resolve) => slot.child.once('exit', resolve))
        slot.child.send('shutdown')
        await Promise.race([exited, delay(5000)])
        if (slot.child.exitCode !== null) { slot.ready = false; return }
      }
      // Terminate only the process tree launched by this pool, including its GPU runners.
      if (process.platform === 'win32' && slot.child.pid) {
        await new Promise((resolve) => {
          const killer = spawn('taskkill.exe', ['/PID', String(slot.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 })
          killer.once('error', resolve); killer.once('exit', resolve)
        })
      }
      if (slot.child.exitCode === null) slot.child.kill()
      slot.ready = false
    }))
  }

  status() { return this.slots.map(({ id, label, ready, error }) => ({ id, label, ready, error })) }
}

module.exports = OllamaWorkerPool
