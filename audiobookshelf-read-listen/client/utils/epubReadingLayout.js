export function pageSwipe(start, touch, now) {
  if (!start || !touch || now - start.time > 650) return 0
  const dx = touch.clientX - start.x
  const dy = touch.clientY - start.y
  if (Math.abs(dx) < 32 || Math.abs(dx) <= Math.abs(dy) * 1.4) return 0
  return dx < 0 ? 1 : -1
}

export function pageMarginWidth(value) {
  const width = Number(value)
  return Number.isFinite(width) ? Math.min(96, Math.max(0, width)) : 36
}

export function visibleTextRect(rect, viewport, frame, complete) {
  if (!(rect.width > 0 && rect.height > 0)) return false
  const left = frame.left + rect.left
  const right = frame.left + rect.right
  const top = frame.top + rect.top
  const bottom = frame.top + rect.bottom
  const midpoint = (left + right) / 2
  return midpoint >= viewport.left && midpoint < viewport.right &&
    (complete ? top >= viewport.top - 1 && bottom <= viewport.bottom + 1 : bottom > viewport.top && top < viewport.bottom)
}
