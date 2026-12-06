export function splitTtsParagraph(text, max = 600) {
  const chunks = []
  let start = 0
  let end = 0
  for (const match of text.matchAll(/\S+/gu)) {
    const offset = match.index
    if (end > start && offset + match[0].length - start > max) {
      chunks.push({ text: text.slice(start, end), offset: start })
      end = start
    }
    if (end === start) start = offset
    end = offset + match[0].length
    if (end - start > max) {
      let part = ''
      for (const character of match[0]) {
        if (part.length + character.length > max) {
          chunks.push({ text: part, offset: start })
          start += part.length
          part = ''
        }
        part += character
      }
    }
  }
  if (end > start) chunks.push({ text: text.slice(start, end), offset: start })
  return chunks
}

export function ttsWords(text) {
  return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’‑-][\p{L}\p{M}\p{N}]+)*/gu)]
}

export function ttsWordCues(text, duration) {
  const words = ttsWords(text)
  const end = Math.max(text.trimEnd().length, 1)
  return words.map((word, index) => ({ offset: word.index, seconds: index === 0 ? 0 : duration * word.index / end }))
}

export function ttsWordRange(contents, sentenceRange, offset) {
  const doc = contents.document
  const walker = doc.createTreeWalker(sentenceRange.commonAncestorContainer, 4)
  const single = walker.currentNode.nodeType === 3 ? walker.currentNode : null
  const nodes = []
  let text = ''
  for (let node = single || walker.nextNode(); node; node = walker.nextNode()) {
    if (!sentenceRange.intersectsNode(node) || node.parentElement?.closest('[hidden], [aria-hidden="true"], nav, script, style')) continue
    const start = node === sentenceRange.startContainer ? sentenceRange.startOffset : 0
    const end = node === sentenceRange.endContainer ? sentenceRange.endOffset : node.length
    nodes.push({ node, start, offset: text.length, length: end - start })
    text += node.data.slice(start, end)
  }
  const word = ttsWords(text).find((match) => offset >= match.index && offset < match.index + match[0].length)
  if (!word) return null
  const last = word.index + word[0].length
  const start = nodes.find(({ offset, length }) => offset + length > word.index)
  const end = nodes.find(({ offset, length }) => offset + length >= last)
  const range = doc.createRange()
  range.setStart(start.node, start.start + word.index - start.offset)
  range.setEnd(end.node, end.start + last - end.offset)
  return range
}

const sentenceSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null

export function ttsSentenceSegments(text) {
  if (sentenceSegmenter) return [...sentenceSegmenter.segment(text)]
  return [...text.matchAll(/[^.!?…]+[.!?…]*|[.!?…]+/gu)].map((match) => ({ segment: match[0], index: match.index }))
}

function paragraphTextNodes(doc, block) {
  const walker = doc.createTreeWalker(block, 4)
  const nodes = []
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('[hidden], [aria-hidden="true"], nav, script, style')) continue
    nodes.push({ node, offset: text.length })
    text += node.data
  }
  return { nodes, text }
}

export function ttsSentences(contents) {
  const { document: doc } = contents
  const selector = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, dd, dt, div'
  let blocks = [...doc.body.querySelectorAll(selector)].filter((node) => !node.querySelector(selector))
  if (!blocks.length) blocks = [doc.body]

  return blocks.flatMap((block) => {
    const { nodes, text } = paragraphTextNodes(doc, block)
    const lang = block.closest('[lang]')?.getAttribute('lang') || doc.documentElement.getAttribute('xml:lang')
    return ttsSentenceSegments(text).flatMap(({ segment, index }) => {
      const spoken = segment.trim()
      if (!spoken) return []
      const first = index + segment.length - segment.trimStart().length
      const last = first + spoken.length
      const start = nodes.find(({ node, offset }) => offset + node.length > first)
      const end = nodes.find(({ node, offset }) => offset + node.length >= last)
      const range = doc.createRange()
      range.setStart(start.node, first - start.offset)
      range.setEnd(end.node, last - end.offset)
      const cfi = contents.cfiFromRange(range)
      const endRange = range.cloneRange()
      endRange.collapse(false)
      const endCfi = contents.cfiFromRange(endRange)
      range.collapse(true)
      return [{ cfi, endCfi, startCfi: contents.cfiFromRange(range), spoken, text, lang }]
    })
  })
}

export function ttsWordAtPoint(doc, x, y) {
  const position = doc.caretPositionFromPoint?.(x, y)
  const caret = position || doc.caretRangeFromPoint?.(x, y)
  const node = position?.offsetNode || caret?.startContainer
  if (node?.nodeType !== 3) return null
  const offset = position?.offset ?? caret.startOffset
  const range = doc.createRange()
  // A rendered word rectangle distinguishes words from nearby whitespace.
  for (const match of ttsWords(node.data)) {
    const end = match.index + match[0].length
    if (offset < match.index || offset > end) continue
    range.setStart(node, match.index)
    range.setEnd(node, end)
    if (Array.from(range.getClientRects()).some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) {
      range.collapse(true)
      return range
    }
  }
  return null
}
