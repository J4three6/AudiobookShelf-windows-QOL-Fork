const path = require('node:path')

function localUrl(value) {
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('GPU worker endpoints must use an explicit local HTTP port')
  return url.origin
}

function validateConfig(value, primaryUrl) {
  if (!value || value.enabled === false) return null
  if (value.version !== 1 || !path.isAbsolute(value.executable || '') || !Array.isArray(value.workers) || value.workers.length < 1 || value.workers.length > 2) throw new Error('Invalid GPU worker configuration')
  if (value.modelsDirectory && !path.isAbsolute(value.modelsDirectory)) throw new Error('Invalid Ollama models directory')
  const urls = new Set([localUrl(primaryUrl)]), ids = new Set(), devices = new Set()
  const workers = value.workers.map((worker) => {
    const url = localUrl(worker.url)
    if (!/^[a-z0-9-]{1,30}$/.test(worker.id || '') || !/^(?:GPU-[a-f0-9-]{36}|\d+)$/i.test(worker.device || '') || urls.has(url) || ids.has(worker.id) || devices.has(worker.device)) throw new Error('GPU workers need unique IDs, devices and ports')
    urls.add(url); ids.add(worker.id); devices.add(worker.device)
    return { id: worker.id, label: String(worker.label || worker.id).slice(0, 80), device: worker.device, url }
  })
  const releasePrimaryModels = value.releasePrimaryModels || []
  if (!Array.isArray(releasePrimaryModels) || releasePrimaryModels.some((name) => typeof name !== 'string' || !/^[A-Za-z0-9._:/-]{1,100}$/.test(name))) throw new Error('Invalid primary model release list')
  return { executable: value.executable, modelsDirectory: value.modelsDirectory, workers, releasePrimaryModels }
}

module.exports = { validateConfig, localUrl }
