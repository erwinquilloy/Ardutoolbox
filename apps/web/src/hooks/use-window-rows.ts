// Draw only the rows near the screen, the way Mission Planner's grid does.
//
// The Parameters tab used to build a DOM row (about 19 elements) for every
// parameter, ~1,570 rows and ~30,000 elements on a plane, on every visit to the
// tab. The page scrolls as a document, not inside the table, so this works
// against window scroll: rows above and below the viewport become two spacer
// heights, and the rows in between are real.
//
// Row heights are not fixed (two-line descriptions, an expanded detail panel),
// so every drawn item is measured and its height remembered by key; unmeasured
// rows use an estimate. A list short enough to draw whole is not windowed.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

export interface WindowedRows {
  /** First and last (exclusive) item index to draw. */
  start: number
  end: number
  /** Pixels standing in for the items before `start` and from `end` on. */
  padTop: number
  padBottom: number
  /** Ref callback for each drawn item's outer element. */
  measure: (key: string) => (node: HTMLElement | null) => void
  windowed: boolean
}

interface Options {
  keys: readonly string[]
  /** Height guessed for a row nobody has measured yet. */
  estimate: number
  /** Extra pixels drawn above and below the screen. */
  overscan: number
  /** Below this many items everything is drawn. */
  minItems: number
  /** The element whose top edge is where item 0 starts. */
  containerRef: React.RefObject<HTMLElement | null>
}

export function useWindowRows({ keys, estimate, overscan, minItems, containerRef }: Options): WindowedRows {
  const heights = useRef(new Map<string, number>())
  const [version, setVersion] = useState(0)
  const [range, setRange] = useState({ top: 0, bottom: 1600 })
  const observer = useRef<ResizeObserver | null>(null)
  const nodes = useRef(new Map<string, HTMLElement>())
  const windowed = keys.length >= minItems

  const offsets = useMemo(() => {
    const out = new Float64Array(keys.length + 1)
    for (let i = 0; i < keys.length; i += 1) {
      out[i + 1] = out[i] + (heights.current.get(keys[i]) ?? estimate)
    }
    return out
    // `version` is the signal that remembered heights changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, estimate, version])

  const read = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const top = el.getBoundingClientRect().top
    // Distance of the screen's top edge below the table's first row; negative
    // while the table is still below the fold.
    const next = { top: -top - overscan, bottom: -top + window.innerHeight + overscan }
    setRange((prev) => (Math.abs(prev.top - next.top) < 120 && Math.abs(prev.bottom - next.bottom) < 120 ? prev : next))
  }, [containerRef, overscan])

  useLayoutEffect(() => {
    if (!windowed) return undefined
    read()
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        read()
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) window.cancelAnimationFrame(raf)
    }
  }, [windowed, read])

  // Content above the table (the staged-review block) changes where it starts.
  useEffect(() => {
    if (windowed) read()
  }, [windowed, read, keys])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver((entries) => {
      let changed = false
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.windowKey
        if (!key) continue
        const h = (entry.target as HTMLElement).getBoundingClientRect().height + 1 // + the grid gap
        if (Math.abs((heights.current.get(key) ?? 0) - h) > 0.5) {
          heights.current.set(key, h)
          changed = true
        }
      }
      if (changed) setVersion((v) => v + 1)
    })
    observer.current = ro
    for (const node of nodes.current.values()) ro.observe(node)
    return () => {
      ro.disconnect()
      observer.current = null
    }
  }, [])

  const measure = useCallback(
    (key: string) => (node: HTMLElement | null) => {
      const prev = nodes.current.get(key)
      if (prev && prev !== node) {
        observer.current?.unobserve(prev)
        nodes.current.delete(key)
      }
      if (node) {
        node.dataset.windowKey = key
        nodes.current.set(key, node)
        observer.current?.observe(node)
      }
    },
    []
  )

  if (!windowed) {
    return { start: 0, end: keys.length, padTop: 0, padBottom: 0, measure, windowed: false }
  }

  // First item whose bottom edge is below the range top; first whose top is past the bottom.
  const lower = (target: number) => {
    let lo = 0
    let hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (offsets[mid + 1] <= target) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const start = Math.min(lower(range.top), keys.length)
  const end = Math.min(keys.length, Math.max(start + 1, lower(range.bottom) + 1))
  return {
    start,
    end,
    padTop: offsets[start],
    padBottom: offsets[keys.length] - offsets[end],
    measure,
    windowed: true
  }
}
