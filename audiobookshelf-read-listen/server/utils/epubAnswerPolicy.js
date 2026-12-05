const metadataCache = new Map()
const CACHE_MS = 5 * 60 * 1000
const MAX_CACHED_MODELS = 32

function thinkingControl(model, metadata) {
  const values = metadata?.thinking?.values
  if (Array.isArray(values) && values.length) {
    if (values.includes('medium')) return 'medium'
    if (values.includes(true)) return true
    if (values.includes(metadata.thinking.default)) return metadata.thinking.default
    return values[0]
  }
  if (Array.isArray(metadata?.capabilities) && !metadata.capabilities.includes('thinking')) return false
  if (/gpt-oss/i.test(model)) return 'medium'
  if (metadata?.capabilities?.includes('thinking') || /(?:qwen3(?!-embedding)|deepseek-r1)/i.test(model)) return true
  return undefined
}

async function modelMetadata(url, model, signal) {
  const key = JSON.stringify([url, model])
  const cached = metadataCache.get(key)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.metadata
  try {
    const response = await fetch(url + '/api/show', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)])
    })
    if (!response.ok) return null
    const metadata = await response.json()
    if (!metadata.thinking && !Array.isArray(metadata.capabilities)) return null
    metadataCache.set(key, { at: Date.now(), metadata })
    while (metadataCache.size > MAX_CACHED_MODELS) metadataCache.delete(metadataCache.keys().next().value)
    return metadata
  } catch (error) {
    if (signal.aborted) throw error
    return null // Older Ollama versions may not expose thinking metadata.
  }
}

async function answerPolicy(url, model, expandedContext, signal) {
  const think = thinkingControl(model, await modelMetadata(url, model, signal))
  // Unknown/legacy models retain their native default and enough room for possible reasoning.
  const reasoning = think !== false
  return {
    ...(think === undefined ? {} : { think }),
    options: { temperature: 0.2, num_predict: reasoning ? 4096 : 700, num_ctx: reasoning ? 16384 : expandedContext ? 8192 : 4096 }
  }
}

module.exports = { thinkingControl, answerPolicy }
