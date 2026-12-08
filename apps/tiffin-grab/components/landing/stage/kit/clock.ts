// A recorder injects a virtual clock at window.__stageshow.clock before page code loads and steps it by 1/fps.
// Chrome's virtual time cannot: it runs no animation frames and leaves CSS animations in place.

export interface ClockControl {
  readonly fps: number
  /** Fixed frames when driven by step(). */
  readonly frame: number
  /** What performance.now() returns. */
  now(): number
  /** Per frame: due timers fire (with the work they queue), one rAF round, then CSS animations move. */
  step(frames?: number): Promise<void>
  advance(milliseconds: number): Promise<void>
  /** Also holds any CSS animation that started meanwhile. */
  settle(): Promise<void>
  requestLayoutFrame(callback: FrameRequestCallback): number
  cancelLayoutFrame(id: number): void
  readonly layoutPending: boolean
  flushLayout(): Promise<void>
}

type Host = { __stageshow?: { clock?: ClockControl } }

/** Resolves the page's global at call time, so a recorder's clock applies. */
export const clock = {
  now: (): number => performance.now(),
  raf: (fn: FrameRequestCallback): number => requestAnimationFrame(fn),
  cancelRaf: (id: number): void => cancelAnimationFrame(id),
  // Layout callbacks are separate: motion rAFs at a frozen time can still advance a per-callback spring.
  layoutRaf: (fn: FrameRequestCallback): number => clock.recording?.requestLayoutFrame(fn) ?? requestAnimationFrame(fn),
  cancelLayoutRaf: (id: number): void => {
    const recording = clock.recording
    if (recording) recording.cancelLayoutFrame(id)
    else cancelAnimationFrame(id)
  },
  timeout: (fn: () => void, ms: number): number => window.setTimeout(fn, ms),
  clearTimeout: (id: number): void => window.clearTimeout(id),
  get recording(): ClockControl | null {
    return typeof window === 'undefined' ? null : ((window as unknown as Host).__stageshow?.clock ?? null)
  },
}
