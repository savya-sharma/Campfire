/**
 * Adaptive resolution (dynamic pixel ratio).
 *
 * The scene is fill-rate bound (per-pixel work dominates), so render
 * resolution is the most effective quality lever. Every second the median
 * frame time is checked:
 *   too slow  (< ~50 fps)          → step the pixel ratio down
 *   steady    (holding the display) → after a calm period, step back up
 * A level that just failed is not retried for a while, so it never oscillates.
 */
const STEP = 0.25;
const SLOW_MS = 1000 / 50;        // median frame slower than this → lower
const FAST_MS = 1000 / 57;        // median at/near a 60 Hz refresh → may raise
const WINDOW_MS = 1000;           // measurement window
const RAISE_AFTER = 5;            // calm windows needed before raising
const RETRY_MS = 30000;           // don't retry a failed level for this long

export function createAdaptiveResolution({ max, min, apply }) {
  let ratio = max;
  let frames = [];
  let windowStart = 0;
  let calm = 0;
  let failedRatio = Infinity;
  let failedUntil = 0;

  function set(next, now) {
    ratio = Math.min(max, Math.max(min, Math.round(next / STEP) * STEP));
    apply(ratio);
    frames = [];
    windowStart = now;
    calm = 0;
  }

  return {
    enabled: true,
    get ratio() { return ratio; },
    get scale() { return ratio / max; },

    /** Call once per frame with the raw frame interval (ms). */
    update(frameMs, now) {
      if (!this.enabled || frameMs > 250) return;     // ignore tab switches / hitches
      frames.push(frameMs);
      if (now - windowStart < WINDOW_MS) return;

      frames.sort((a, b) => a - b);
      const median = frames[frames.length >> 1];
      frames = [];
      windowStart = now;

      if (median > SLOW_MS && ratio > min) {
        failedRatio = ratio;
        failedUntil = now + RETRY_MS;
        set(ratio - STEP, now);
      } else if (median < FAST_MS && ratio < max) {
        calm++;
        const next = ratio + STEP;
        if (calm >= RAISE_AFTER && (next < failedRatio || now > failedUntil)) set(next, now);
      } else {
        calm = 0;
      }
    },

    /** Back to full resolution (e.g. when switched off). */
    reset(now = performance.now()) { failedRatio = Infinity; set(max, now); },
  };
}
