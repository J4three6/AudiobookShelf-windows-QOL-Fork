const { createHash } = require('node:crypto')

const METHODS = Object.freeze(['vector', 'standard', 'fast'])
const VERSION = 1

function graphSignature(signature, method, model, language = '') {
  if (!METHODS.includes(method) || method === 'vector') throw new Error('Invalid graph indexing method')
  return createHash('sha256').update(JSON.stringify([VERSION, signature, method, model, language])).digest('hex')
}

function graphScores(graph, vector, query) {
  const scores = new Map()
  if (!graph) return scores
  const cosine = (entry) => entry.vector?.length === vector.length ? entry.vector.reduce((sum, value, index) => sum + value * vector[index], 0) : 0
  const add = (entry, value) => {
    for (const index of entry.fragments || []) scores.set(index, Math.max(scores.get(index) || 0, value))
  }
  const normalized = query.normalize('NFKC').toLocaleLowerCase()
  const seeds = graph.nodes.map((node) => ({ node, score: cosine(node) + (normalized.includes(node.title.toLocaleLowerCase()) ? 0.3 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 8).filter(({ score }) => score >= 0.35)
  const titles = new Map(seeds.map(({ node, score }) => [node.title, score]))
  for (const { node, score } of seeds) add(node, score)
  for (const edge of graph.edges) {
    const weight = Math.max(titles.get(edge.source) || 0, titles.get(edge.target) || 0)
    if (weight) add(edge, weight * 0.8)
  }
  for (const entry of graph.communities) {
    const score = cosine(entry)
    if (score >= 0.4) add(entry, score * 0.65)
  }
  return scores
}

module.exports = { METHODS, VERSION, graphSignature, graphScores }
