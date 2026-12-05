const MODEL_NAME_PATTERN = /^[A-Za-z0-9._:/-]{1,100}$/
const DEFAULT_ANSWER_MODEL = 'gpt-oss:20b'
const DEFAULT_INDEX_MODEL = 'qwen3:8b'
const DEFAULT_EMBEDDING_MODEL = 'qwen3-embedding:4b'

function normalizeModelName(value, fallback) {
  return typeof value === 'string' && MODEL_NAME_PATTERN.test(value.trim()) ? value.trim() : fallback
}

function embeddingModel() { return normalizeModelName(process.env.ABS_EPUB_EMBEDDING_MODEL, DEFAULT_EMBEDDING_MODEL) }
function indexingModel() { return normalizeModelName(process.env.ABS_EPUB_GRAPH_MODEL, DEFAULT_INDEX_MODEL) }

module.exports = { MODEL_NAME_PATTERN, DEFAULT_ANSWER_MODEL, DEFAULT_INDEX_MODEL, DEFAULT_EMBEDDING_MODEL, normalizeModelName, embeddingModel, indexingModel }
