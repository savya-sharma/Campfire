/**
 * Adaptive resolution (dynamic pixel ratio) + quality-tier signals.
 *
 * The scene is fill-rate bound (per-pixel work dominates), so render
 * resolution is the most effective quality lever. Every second the median
 * frame time is checked:
 *   too slow  (< ~50 fps)           → step the pixel ratio down
 *   steady    (holding the display)  → after a calm period, step back up
 * A level that just failed is not retried for a while, so it never oscillates.
 *
 * When the pixel ratio is already at the profile's floor and frames are still
 * slow for several seconds, `onFloor` fires (the quality manager drops one
 * profile). When it is at the ceiling with real, measurable headroom
 * (> 90 fps sustained, only possible on high-refresh displays) for a long
 * time, `onHeadroom` fires (the manager may raise one profile).
 *
 * Loading hitches (shader compiles, model uploads, resizes) must not count as
 * "slow": measurement is paused for a moment after start and after `hold()`.
 */
const STEP = 0.25;
const SLOW_MS = 1000 / 50;        // median frame slower than this → lower
const FAST_MS = 1000 / 57;        // median at/near a 60 Hz refresh → may raise
const HEADROOM_MS = 1000 / 90;    // clearly faster than needed
const WINDOW_MS = 1000;           // measurement window
const RAISE_AFTER = 5;            // calm windows needed before raising
const RETRY_MS = 30000;           // don't retry a failed level for this long
const FLOOR_AFTER = 3;            // slow windows at the floor before dropping a profile
const HEADROOM_AFTER = 20;        // fast windows at the ceiling before raising a profile
const WARMUP_MS = 3000;

export function createAdaptiveResolution({ max, min, apply, onFloor, onHeadroom }) {
  let ratio = max;
  let frames = [];
  let windowStart = 0;
  let calm = 0;
  let floorSlow = 0;
  let headroom = 0;
  let failedRatio = Infinity;
  let failedUntil = 0;
  let holdUntil = -1;             // -1 → set on the first update (warm-up)

  function set(next, now) {
    ratio = Math.min(max, Math.max(min, Math.round(next / STEP) * STEP));
    apply(ratio);
    frames = [];
    windowStart = now;
    calm = 0;
  }

  function resetCounters(now) {
    frames = [];
    windowStart = now;
    calm = floorSlow = headroom = 0;
  }

  return {
    enabled: true,
    /** While true nothing is measured (main.js: until the models have streamed in). */
    paused: false,
    get ratio() { return ratio; },
    get scale() { return ratio / max; },

    /** Call once per frame with the raw frame interval (ms). */
    update(frameMs, now) {
      if (holdUntil < 0) holdUntil = now + WARMUP_MS;
      if (!this.enabled || frameMs > 250) return;     // ignore tab switches / hitches
      if (this.paused) { holdUntil = Math.max(holdUntil, now + 1500); return; }   // + settle time after
      if (now < holdUntil) { windowStart = now; frames = []; return; }
      frames.push(frameMs);
      if (now - windowStart < WINDOW_MS) return;

      frames.sort((a, b) => a - b);
      const median = frames[frames.length >> 1];
      frames = [];
      windowStart = now;

      if (median > SLOW_MS) {
        headroom = 0;
        if (ratio > min) {
          failedRatio = ratio;
          failedUntil = now + RETRY_MS;
          set(ratio - STEP, now);
        } else if (++floorSlow >= FLOOR_AFTER) {
          floorSlow = 0;
          onFloor?.();
        }
        return;
      }
      floorSlow = 0;

      if (median < FAST_MS && ratio < max) {
        const next = ratio + STEP;
        if (++calm >= RAISE_AFTER && (next < failedRatio || now > failedUntil)) set(next, now);
      } else {
        calm = 0;
      }

      if (median < HEADROOM_MS && ratio >= max) {
        if (++headroom >= HEADROOM_AFTER) { headroom = 0; onHeadroom?.(); }
      } else {
        headroom = 0;
      }
    },

    /**
     * New profile range. Starts at the new maximum, or with `keepRatio` stays
     * at the current ratio clamped into the range (used when stepping DOWN a
     * profile, so it does not jump back up to a resolution that was too slow).
     */
    configure({ max: newMax, min: newMin, keepRatio = false }, now = performance.now()) {
      max = newMax;
      min = newMin;
      failedRatio = Infinity;
      resetCounters(now);
      set(keepRatio && this.enabled ? ratio : max, now);
    },

    /** Pause measuring (e.g. after a resize or a heavy upload). */
    hold(ms, now = performance.now()) {
      holdUntil = Math.max(holdUntil, now + ms);
      resetCounters(now);
    },

    /** Back to full resolution (e.g. when switched off). */
    reset(now = performance.now()) { failedRatio = Infinity; resetCounters(now); set(max, now); },
  };
}
