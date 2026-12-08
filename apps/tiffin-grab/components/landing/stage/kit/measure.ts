export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
/** A data-target name (its center), a fraction of a named box, or a point in stage pixels. */
export type Target = string | Point | { at: string; x: number; y: number } | { wide: Target; compact: Target }

export const EMPTY: Rect = { x: 0, y: 0, width: 0, height: 0 }

export const nameOf = (t: Target) => (typeof t === 'string' ? t : 'at' in t ? t.at : null)

export const inset = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 })
export const box = (r: Rect) => ({ left: r.x, top: r.y, width: r.width, height: r.height })
export const between = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(b.x - a.x),
  height: Math.abs(b.y - a.y),
})
export const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height

// Scale is measured as drawn, not from the fit, so a stage inside a scaled parent still aims true.
export const drawnScale = (root: HTMLElement | null, fallback: number) => (root?.offsetWidth && root.getBoundingClientRect().width / root.offsetWidth) || fallback || 1

// One stage read per collection pass.
export function stageSpace(root: HTMLElement, fallback: number) {
  const bounds = root.getBoundingClientRect()
  return { left: bounds.left, top: bounds.top, scale: (root.offsetWidth && bounds.width / root.offsetWidth) || fallback || 1, borderX: root.clientLeft, borderY: root.clientTop }
}

export function rectOf(root: HTMLElement, el: HTMLElement, fallback: number, space = stageSpace(root, fallback)): Rect {
  const b = el.getBoundingClientRect()
  const { scale } = space
  // From inside the stage border, where absolute children are placed.
  return { x: (b.left - space.left) / scale - space.borderX, y: (b.top - space.top) / scale - space.borderY, width: b.width / scale, height: b.height / scale }
}

// Ignores the target's own press/hover scale, so overlays placed from it don't jitter.
export function targetRectOf(root: HTMLElement, el: HTMLElement, fallback: number, space = stageSpace(root, fallback)): Rect {
  const r = rectOf(root, el, fallback, space)
  const style = getComputedStyle(el)
  const t = style.transform
  const m = t && t !== 'none' ? t.match(/^matrix\(([^)]+)\)$/) : null
  if (!m) return r
  const [a, b, c, d, e, f] = m[1].split(',').map(Number)
  if (b || c || e || f || !a || !d) return r
  // offsetWidth rounds to whole pixels.
  const w = r.width / a
  const h = r.height / d
  const [ox, oy] = style.transformOrigin.split(' ').map(parseFloat)
  return { x: r.x - ox * (1 - a), y: r.y - oy * (1 - d), width: w, height: h }
}

// The untransformed layout box. Offsets round and exclude parent borders and scroll, so add them back on the way up.
const transformed = (n: Element) => {
  const c = getComputedStyle(n)
  return c.transform !== 'none' || (c.translate && c.translate !== 'none') || (c.scale && c.scale !== 'none') || (c.rotate && c.rotate !== 'none')
}
export function layoutRectOf(root: HTMLElement, el: HTMLElement): Rect {
  let still = true
  for (let a: Element | null = el; a && a !== root; a = a.parentElement) if (transformed(a)) { still = false; break }
  if (still) return rectOf(root, el, 1)
  let x = 0
  let y = 0
  let n: HTMLElement | null = el
  while (n && n !== root) {
    x += n.offsetLeft
    y += n.offsetTop
    const parent: Element | null = n.offsetParent
    if (!parent || !root.contains(parent)) break
    n = parent as HTMLElement
    if (n !== root) {
      x += n.clientLeft - n.scrollLeft
      y += n.clientTop - n.scrollTop
    }
  }
  return { x, y, width: el.offsetWidth, height: el.offsetHeight }
}

export function sameRects(a: Record<string, Rect>, b: Record<string, Rect>) {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => {
    const x = a[k]
    const y = b[k]
    return y && Math.abs(x.x - y.x) < 0.5 && Math.abs(x.y - y.y) < 0.5 && Math.abs(x.width - y.width) < 0.5 && Math.abs(x.height - y.height) < 0.5
  })
}

export function thumb(el: HTMLElement) {
  const wrap = el.parentElement
  if (!wrap?.classList.contains('ss-scroller')) return
  const h = el.clientHeight
  const total = el.scrollHeight
  const size = total > h ? Math.max(24, (h / total) * h) : 0
  const y = total > h ? (el.scrollTop / (total - h)) * (h - size) : 0
  wrap.style.setProperty('--ss-thumb-h', `${size}px`)
  wrap.style.setProperty('--ss-thumb-y', `${y}px`)
}
