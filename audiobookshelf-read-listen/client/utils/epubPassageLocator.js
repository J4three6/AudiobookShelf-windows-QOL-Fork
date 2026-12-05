/**
 * Finds where a search/RAG passage is inside an EPUB section rendered in the browser.
 *
 * The server indexed the section as whitespace-separated words (server/utils/epubSearchText.js) and
 * returns `start` (word index) plus `text`. The browser tokenizes the same section from the DOM,
 * which can differ slightly (punctuation, soft hyphens, inline tags, entities). Matching therefore:
 *   1. compares words ignoring case, accents and punctuation,
 *   2. looks for 7-word, then 4-word windows of the passage (sliding, in case its first words differ),
 *      picking the match nearest to `start`,
 *   3. falls back to `start` itself, so the reader lands near the passage instead of the chapter start.
 *
 * CommonJS so the mocha suite can test it (test/client/epubPassageLocator.test.js).
 */

function normalizeWord(word) {
  return String(word)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
}

/** Words that still carry letters/numbers, with their original index */
function comparable(words) {
  const result = []
  words.forEach((word, index) => {
    const value = normalizeWord(word)
    if (value) result.push({ value, index })
  })
  return result
}

function findNearest(haystack, lead, target) {
  let best = -1
  for (let i = 0; i + lead.length <= haystack.length; i++) {
    if (!lead.every((word, j) => haystack[i + j].value === word.value)) continue
    const index = haystack[i].index
    if (best < 0 || Math.abs(index - target) < Math.abs(best - target)) best = index
  }
  return best
}

/**
 * @param {string[]} tokens words of the section as rendered (one entry per DOM word)
 * @param {{ start: number, text: string }} passage
 * @returns {{ start: number, end: number } | null} token indexes (inclusive), null for an empty section
 */
function locatePassage(tokens, passage) {
  if (!tokens.length) return null
  const passageWords = String(passage.text || '').split(/\s+/).filter(Boolean)
  const length = Math.max(1, passageWords.length)
  const haystack = comparable(tokens)
  const wanted = comparable(passageWords)
  const target = Number.isFinite(passage.start) ? passage.start : 0

  // Long windows first (fewer false matches), sliding along the passage in case its first words differ
  for (const size of [7, 4]) {
    for (let offset = 0; offset < wanted.length; offset += size) {
      const lead = wanted.slice(offset, offset + size)
      if (lead.length < Math.min(size, 3) && offset > 0) break
      const index = findNearest(haystack, lead, target + lead[0].index)
      if (index < 0) continue
      const start = Math.max(0, index - lead[0].index)
      return { start, end: Math.min(start + length - 1, tokens.length - 1) }
    }
  }
  const start = Math.min(Math.max(0, target), tokens.length - 1)
  return { start, end: Math.min(start + length - 1, tokens.length - 1) }
}

module.exports = { locatePassage, normalizeWord }
