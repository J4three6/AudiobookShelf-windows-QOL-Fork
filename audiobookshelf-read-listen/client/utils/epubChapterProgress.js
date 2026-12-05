// Use the chapter at the start of the visible page or spread.
export function getEpubChapterProgress(location, boundaries, locations, compare) {
  const { start, end, atEnd } = location
  const nextIndex = boundaries.findIndex((cfi) => compare(cfi, start.cfi) > 0)
  const chapterStart = boundaries[(nextIndex < 0 ? boundaries.length : nextIndex) - 1]
  if (!chapterStart) {
    // EPUBs without a usable TOC entry can still report progress within the current spine item.
    const { total } = start.displayed
    const page = start.index === end.index ? end.displayed.page : total
    return total > 0 ? Math.round((page / total) * 100) : null
  }

  const chapterEnd = boundaries[nextIndex]
  if (atEnd || (chapterEnd && compare(end.cfi, chapterEnd) >= 0)) return 100
  if (!locations?.length()) return null

  const first = locations.locationFromCfi(chapterStart)
  const last = chapterEnd ? locations.locationFromCfi(chapterEnd) : locations.length() - 1
  const visible = locations.locationFromCfi(end.cfi)
  if (last <= first) return 0
  return Math.min(100, Math.max(0, Math.round(((visible - first) / (last - first)) * 100)))
}
