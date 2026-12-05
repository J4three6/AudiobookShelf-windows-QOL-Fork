const blocks = 'p,div,h1,h2,h3,h4,h5,h6,blockquote,li,section,pre,td,th,figcaption'
const heading = 'p,h1,h2,h3,h4,h5,h6'
const narrativeBlocks = 'p,h1,h2,h3,blockquote,li'
const sentenceSegmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })

const coverColors = new Map()

export function colorsFromCover(src) {
  if (coverColors.has(src)) return coverColors.get(src)
  const colors = sampleCover(src).catch(() => {
    coverColors.delete(src)
    return null
  })
  if (coverColors.size >= 24) coverColors.delete(coverColors.keys().next().value)
  coverColors.set(src, colors)
  return colors
}

export function contrastTextColor(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((part) => {
    const channel = parseInt(part, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b >= 0.179 ? '#000' : '#fff'
}

async function sampleCover(src) {
  const image = new Image()
  image.src = src
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  const totals = [0, 0, 0]
  const accents = [0, 0, 0]
  let weight = 0
  let darkWeight = 0
  let accentWeight = 0
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255
    for (let channel = 0; channel < 3; channel++) totals[channel] += data[i + channel] * alpha
    weight += alpha
    const max = Math.max(data[i], data[i + 1], data[i + 2])
    const min = Math.min(data[i], data[i + 1], data[i + 2])
    if (max < 40) darkWeight += alpha
    if (max >= 55 && max - min >= 24) {
      for (let channel = 0; channel < 3; channel++) accents[channel] += data[i + channel] * alpha
      accentWeight += alpha
    }
  }
  if (!weight) return null

  // A small colored illustration should supply the accent when black dominates the cover.
  const rgb = darkWeight >= weight * 0.6 && accentWeight >= 4
    ? accents.map((channel) => channel / accentWeight)
    : totals.map((channel) => channel / weight)
  // Lift very dark covers so the two highlights remain distinguishable.
  const lift = Math.max(0, 48 - Math.max(...rgb))
  const word = rgb.map((channel) => channel + lift)
  const toHex = (channels) => '#' + channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')
  return { word: toHex(word), sentence: toHex(word.map((channel) => channel * 0.72)) }
}

function legacyTimings(chapter) {
  const start = chapter.audioStartMs
  const end = chapter.audioEndMs
  const count = chapter.epubWordCount
  if (!Number.isInteger(count) || count < 1 || !Number.isFinite(start) || !(end > start)) return []
  const calibration = chapter.manualCalibration
  const manual = Number.isInteger(calibration?.wordIndex) && calibration.wordIndex >= 0 && calibration.wordIndex < count &&
    calibration.audioTimeMs >= start && calibration.audioTimeMs < end
  const candidates = (chapter.anchors || []).filter(({ wordStart, wordEnd, match }) =>
    Number.isInteger(wordStart) && Number.isInteger(wordEnd) && wordStart >= 0 && wordEnd > wordStart && wordEnd <= count &&
    Number.isFinite(match?.startMs) && match.startMs >= start && match.startMs < end &&
    (!manual || (wordStart > calibration.wordIndex && match.startMs > calibration.audioTimeMs)))
  candidates.sort((a, b) => (b.match.confidence || 0) - (a.match.confidence || 0))
  const intervals = []
  for (const anchor of candidates) {
    const first = [anchor.wordStart, anchor.match.startMs]
    const last = anchor.match.endMs > first[1] && anchor.match.endMs <= end ? [anchor.wordEnd, anchor.match.endMs] : first
    if (intervals.every(([a, b]) => (last[0] <= a[0] && last[1] <= a[1]) || (b[0] <= first[0] && b[1] <= first[1]))) intervals.push([first, last])
  }
  intervals.sort((a, b) => a[0][0] - b[0][0])
  const points = manual ? [[calibration.wordIndex, calibration.audioTimeMs]] : []
  for (const [first, last] of intervals) {
    if (points.at(-1)?.[0] === first[0]) points.pop()
    points.push(first)
    if (last !== first) points.push(last)
  }
  if (!points.length) return []
  if (!manual && points[0][0] > 0 && points[0][1] > start) points.unshift([0, start])
  if (points.at(-1)[0] < count) points.push([count, end])
  const timings = []
  for (let i = 1; i < points.length; i++) {
    const [fromWord, fromTime] = points[i - 1]
    const [toWord, toTime] = points[i]
    if (toTime <= fromTime) continue
    const msPerWord = (toTime - fromTime) / (toWord - fromWord)
    for (let index = fromWord; index < toWord; index++) {
      const wordTime = fromTime + (index - fromWord) * msPerWord
      timings.push([index, wordTime, wordTime + msPerWord])
    }
  }
  return timings
}


export function indexAlignment(chapters) {
  const timeline = []
  const indexed = chapters.filter((chapter) => chapter?.epubHref).map((chapter) => {
    const [href, fragment] = decodeURI(chapter.epubHref).split('#')
    const chapterIndex = { href, fragment, itemId: chapter.epubItemId, wordCount: chapter.epubWordCount, timings: new Map() }
    const timings = chapter.wordTimings?.length ? chapter.wordTimings : legacyTimings(chapter)
    for (const [index, start, end] of timings) {
      if (!Number.isInteger(index) || index < 0 || !Number.isFinite(start) || start < 0) continue
      const entry = { chapter: chapterIndex, index, start, end: Math.max(start, end || start) }
      chapterIndex.timings.set(index, entry)
      timeline.push(entry)
    }
    return chapterIndex
  })
  timeline.sort((a, b) => a.start - b.start)
  return { chapters: indexed, timeline }
}

export function wordAtTime(timeline, time) {
  let low = 0
  let high = timeline.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (timeline[mid].start <= time) low = mid + 1
    else high = mid
  }
  const entry = timeline[low - 1]
  return entry && time <= entry.end + 2000 ? entry : undefined
}

function collectGroups(contents, section, chapters, narrative = false) {
  const doc = contents.document
  const href = decodeURI(section.href)
  const matching = chapters.filter((chapter) => chapter.itemId === section.idref || href === chapter.href || href.endsWith('/' + chapter.href))
  const markers = new Map()
  let state = { words: [], chapter: matching.find((chapter) => !chapter.fragment) }
  const groups = new Map()
  if (state.chapter) groups.set(state.chapter, state.words)
  for (const chapter of matching) {
    if (!chapter.fragment) continue
    const target = doc.getElementById(chapter.fragment) || [...doc.getElementsByName(chapter.fragment)].find((element) => element.localName === 'a')
    if (target) markers.set(target.parentElement.closest(heading) || target, chapter)
  }

  let paragraph = []
  let lastBlock = null
  const flush = () => {
    if (narrative && lastBlock?.localName === 'p' && paragraph.length > 2 &&
      /^[A-ZÁÉÍÓÚÑ]$/u.test(paragraph[0].text) && /^[A-ZÁÉÍÓÚÑ]{1,12}(?:[,.!?;:].*)?$/u.test(paragraph[1].text)) {
      const [first, second] = paragraph
      first.text += second.text
      first.endNode = second.node
      first.end = second.end
      const start = state.words.length - paragraph.length
      state.words.splice(start + 1, 1)
      paragraph.splice(1, 1)
    }
    let cursor = 0
    const text = paragraph.map((word) => {
      word.position = cursor
      cursor += word.text.length + 1
      return word.text
    }).join(' ')
    let index = 0
    for (const sentence of sentenceSegmenter.segment(text)) {
      const first = index
      const end = sentence.index + sentence.segment.length
      while (index < paragraph.length && paragraph[index].position < end) index++
      const range = makeRange(paragraph[first], paragraph[index - 1])
      for (let i = first; i < index; i++) paragraph[i].sentence = range
    }
    paragraph = []
  }
  const walker = doc.createTreeWalker(doc.body, 5)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const chapter = markers.get(node)
    if (chapter) {
      flush()
      state = { words: [], chapter }
      groups.set(chapter, state.words)
      lastBlock = null
    }
    if (!state.chapter || node.nodeType !== 3 || node.parentElement.closest('script,style,nav,head,template')) continue
    let block = node.parentElement.closest(narrative ? narrativeBlocks : blocks)
    if (narrative) {
      if (!block) continue
      let ancestor
      while ((ancestor = block.parentElement.closest(narrativeBlocks))) block = ancestor
    }
    if (block !== lastBlock) flush()
    lastBlock = block
    for (const match of node.data.matchAll(/[^\s\u0085\u001c-\u001f]+/gu)) {
      const text = match[0].replace(/[\u00ad\u200b\u2060]/gu, '')
      if (!text) continue
      const word = { node, start: match.index, end: match.index + match[0].length, text }
      state.words.push(word)
      paragraph.push(word)
    }
  }
  flush()
  return groups
}

export function groupsInDocument(contents, section, chapters) {
  const groups = collectGroups(contents, section, chapters)
  for (const [chapter, words] of groups) {
    if (chapter.fragment || words.length === chapter.wordCount) continue
    const narrative = collectGroups(contents, section, [chapter], true).get(chapter)
    if (narrative?.length === chapter.wordCount) groups.set(chapter, narrative)
  }
  return groups
}

export function makeRange(first, last = first) {
  const range = first.node.ownerDocument.createRange()
  range.setStart(first.node, first.start)
  range.setEnd(last.endNode || last.node, last.end)
  return range
}

export function timeForWord(chapter, index) {
  const exact = chapter.timings.get(index)
  if (exact) return exact.start
  const timings = [...chapter.timings.values()].sort((a, b) => a.index - b.index)
  const next = timings.findIndex((entry) => entry.index > index)
  if (next === -1) return timings.at(-1)?.start
  if (next === 0) return timings[0]?.start
  const before = timings[next - 1]
  const after = timings[next]
  return before.start + (after.start - before.start) * (index - before.index) / (after.index - before.index)
}
