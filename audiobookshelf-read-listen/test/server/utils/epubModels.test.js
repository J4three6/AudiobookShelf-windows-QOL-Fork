const { expect } = require('chai')
const sinon = require('sinon')
const { EpubSearchManager } = require('../../../server/managers/EpubSearchManager')
const models = require('../../../server/utils/epubModels')
const { normalizeModel } = require('../../../server/utils/epubAnswer')

describe('Independent EPUB model roles', () => {
  let previousEmbedding, previousIndex
  beforeEach(() => {
    previousEmbedding = process.env.ABS_EPUB_EMBEDDING_MODEL
    previousIndex = process.env.ABS_EPUB_GRAPH_MODEL
    delete process.env.ABS_EPUB_EMBEDDING_MODEL
    delete process.env.ABS_EPUB_GRAPH_MODEL
  })
  afterEach(() => {
    for (const [key, value] of [['ABS_EPUB_EMBEDDING_MODEL', previousEmbedding], ['ABS_EPUB_GRAPH_MODEL', previousIndex]]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    sinon.restore()
  })

  it('defaults to 4b embeddings, non-answering Qwen indexing and GPT-OSS answers', () => {
    expect(new EpubSearchManager().model).to.equal('qwen3-embedding:4b')
    expect(models.indexingModel()).to.equal('qwen3:8b')
    expect(normalizeModel(undefined)).to.equal('gpt-oss:20b')
  })

  it('validates server-only overrides separately from the web answer setting', () => {
    process.env.ABS_EPUB_EMBEDDING_MODEL = 'custom-embedding:latest'
    process.env.ABS_EPUB_GRAPH_MODEL = 'custom-index:latest'
    expect(new EpubSearchManager().model).to.equal('custom-embedding:latest')
    expect(models.indexingModel()).to.equal('custom-index:latest')
    process.env.ABS_EPUB_EMBEDDING_MODEL = 'bad model; command'
    process.env.ABS_EPUB_GRAPH_MODEL = ''
    expect(models.embeddingModel()).to.equal(models.DEFAULT_EMBEDDING_MODEL)
    expect(models.indexingModel()).to.equal(models.DEFAULT_INDEX_MODEL)
  })

  it('requests 4b embeddings for both indexing and query vectors with the existing dimensions', async () => {
    const manager = new EpubSearchManager()
    const request = sinon.stub(manager, 'ollama').resolves({ embeddings: [Array(256).fill(0)] })
    await manager.embed('A query or source passage')
    expect(request.firstCall.args[0]).to.equal('/api/embed')
    expect(request.firstCall.args[1]).to.include({ model: 'qwen3-embedding:4b', dimensions: 256, truncate: false })
  })

  it('invalidates base and graph inputs when the embedding model changes', async () => {
    const manager = new EpubSearchManager({ model: 'qwen3-embedding:0.6b' })
    const fs = require('node:fs/promises')
    sinon.stub(fs, 'stat').resolves({ size: 100, mtimeMs: 123 })
    const file = { metadata: { path: 'book.epub' } }
    const before = await manager.signature(file)
    manager.model = models.DEFAULT_EMBEDDING_MODEL
    expect(await manager.signature(file)).not.to.equal(before)
  })
})
