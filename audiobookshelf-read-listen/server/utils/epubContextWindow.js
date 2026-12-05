const MAX_CONTEXT_WORDS = 2400
const MAX_CONTEXT_CHARACTERS = 14000

function expandContextWindow(fragments, position) {
  if (!Number.isInteger(position) || position < 0 || position >= fragments.length) return []
  return fragments.slice(Math.max(0, position - 1), position + 2).map((fragment) => ({ ...fragment, contextWindow: true }))
}

function mergeWindows(passages) {
  const groups = new Map()
  for (const passage of passages) {
    const key = JSON.stringify([passage.book?.id || '', passage.fileId ?? null])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(passage)
  }
  const result = []
  for (const group of groups.values()) {
    const merged = []
    for (const passage of group.sort((a, b) => a.section - b.section || a.start - b.start)) {
      const previous = merged.at(-1)
      const continuous = previous && previous.section === passage.section && previous.href === passage.href && previous.chapter === passage.chapter && passage.start <= previous.end
      if (!continuous) { merged.push({ ...passage }); continue }
      previous.graphMethod ||= passage.graphMethod
      if (passage.end <= previous.end) continue
      const suffix = passage.text.split(/\s+/u).slice(previous.end - passage.start)
      previous.text += (suffix.length ? ' ' : '') + suffix.join(' ')
      previous.end = passage.end
    }
    result.push(...merged)
  }
  return result
}

function selectContextWindows(passages, maximumSources) {
  if (!passages.some((passage) => passage.contextPassages?.length)) return passages.slice(0, maximumSources)
  let selected = []
  for (const center of passages.slice(0, maximumSources)) {
    const window = (center.contextPassages || [center]).map((part) => ({ ...part, book: center.book, fileId: center.fileId, graphMethod: center.graphMethod || null }))
    const candidate = mergeWindows([...selected, ...window])
    const words = candidate.reduce((sum, passage) => sum + passage.text.split(/\s+/u).length, 0)
    const characters = candidate.reduce((sum, passage) => sum + passage.text.length, 0)
    // Admit whole windows: truncating their tail can remove the speaker attribution we retrieved.
    if (candidate.length <= maximumSources && words <= MAX_CONTEXT_WORDS && characters <= MAX_CONTEXT_CHARACTERS) selected = candidate
  }
  return selected
}

module.exports = { expandContextWindow, selectContextWindows, MAX_CONTEXT_WORDS, MAX_CONTEXT_CHARACTERS }
