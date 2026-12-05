function bookChapters(book) {
  const chapters = (book.item.media.getChapters() || [])
    .filter((chapter) => Number.isFinite(chapter.start) && chapter.start >= 0 && chapter.start < book.duration)
    .sort((a, b) => a.start - b.start)
  let nextNumber = 1
  return chapters.map((chapter, index) => {
    const title = chapter.title?.trim() || ''
    const extra = /^(?:opening|closing|intro(?:duction)?\b|introducci[oó]n\b|cr[eé]ditos\b|pr[oó]logo\b|prologue\b|ep[ií]logo\b|epilogue\b|dedicat|dedicatoria\b|preface\b|prefacio\b|agradecimientos\b|acknowledg|outro\b|end credits\b)/iu.test(title)
    const explicit = /^(?:(?:cap[ií]tulo|chapter)\s+(\d+)\b|(\d+)[.:\-–—)\s])/iu.exec(title)
    const number = explicit ? Number(explicit[1] || explicit[2]) : extra ? null : nextNumber
    if (number !== null) nextNumber = number + 1
    const end = Math.min(book.duration, chapters[index + 1]?.start ?? chapter.end ?? book.duration)
    return { start: chapter.start, end, number, label: title || 'Capítulo ' + number }
  })
}

function chapterAt(chapters, position) {
  return Math.max(0, chapters.findLastIndex((chapter) => chapter.start <= position))
}

function timeRemaining(seconds) {
  const total = Math.max(0, Math.ceil(seconds))
  if (total < 60) return total === 1 ? 'un segundo' : total + ' segundos'
  const minutes = Math.ceil(total / 60)
  return minutes === 1 ? 'un minuto' : minutes + ' minutos'
}

module.exports = { bookChapters, chapterAt, timeRemaining }

