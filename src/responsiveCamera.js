import * as THREE from 'three';

/**
 * Responsive camera composition — independent of rendering quality.
 *
 * The desktop shot (38° FOV, 7.27 m from the fire) is height-bound: it shows
 * a fixed ~5 m tall slice of the world. Reusing it on a portrait phone either
 * crops the rocks (same FOV) or, with a blindly widened FOV, shrinks the fire
 * to a small object in the middle of empty grass. Instead each aspect ratio
 * has a composition keyframe, interpolated between:
 *
 *   fov          vertical field of view
 *   targetY      height of the orbit target: higher = the fire sits lower in
 *                the frame, leaving the tall portrait sky for flames, sparks, moon
 *   halfHeight   world half-height that must stay visible (landscape limit)
 *
 * and in every aspect the subject's half-width (fire + both rocks, which orbit
 * around it) must fit horizontally. The camera distance is the smaller of the
 * two fits, so the fire is as large as possible without cropping the scene.
 *
 * The orbit direction and the user's zoom are always kept; only the framing
 * changes, and it eases to the new values (rotating a phone glides, never jumps).
 *
 * UI avoidance: when the control panel covers a large part of the screen (an
 * open sheet on a phone, the card on a tablet), the image is lens-shifted
 * (camera.setViewOffset) so the subject is centred in the area still visible.
 * A lens shift moves the picture without changing perspective or orbit.
 */
//
// Note: in portrait the distance is set by the width fit, so the fire's size
// on screen depends only on the aspect, not on the FOV. The FOV there is
// chosen for the sky instead: wide enough that the moon (≈ 23° above the view
// centre) stays in frame, below the title, rather than being pushed off the top.
const FRAMING = [
  { aspect: 0.45, fov: 58, targetY: 1.0, halfHeight: 2.5 },    // phone portrait
  { aspect: 0.75, fov: 52, targetY: 0.9, halfHeight: 2.5 },    // tablet portrait
  { aspect: 1.33, fov: 40, targetY: 0.74, halfHeight: 2.5 },   // tablet landscape
  { aspect: 1.55, fov: 38, targetY: 0.70, halfHeight: 2.503 }, // laptop / desktop: the original shot (7.27 m)
  { aspect: 1.78, fov: 38, targetY: 0.70, halfHeight: 2.503 },
  { aspect: 2.3, fov: 36, targetY: 0.70, halfHeight: 2.3 },    // phone landscape / ultrawide
];
/** Fire + rocks seen from any orbit angle (rock centres sit ~1.39 m out, plus their size). */
const SUBJECT_HALF_WIDTH = 1.6;
/** Zoom limits relative to the composed distance (desktop: 3 m … 10 m). */
const ZOOM_IN = 3 / 7.27;
const ZOOM_OUT = 10 / 7.27;
const EASE = 6;          // 1/s — framing transitions settle in ~0.5 s
const SHIFT_EASE = 8;

function compose(aspect) {
  const keys = FRAMING;
  let a = keys[0];
  let b = keys[keys.length - 1];
  if (aspect <= a.aspect) b = a;
  else if (aspect >= b.aspect) a = b;
  else {
    for (let i = 0; i < keys.length - 1; i++) {
      if (aspect <= keys[i + 1].aspect) { a = keys[i]; b = keys[i + 1]; break; }
    }
  }
  const t = a === b ? 0 : THREE.MathUtils.smoothstep(aspect, a.aspect, b.aspect);
  const fov = THREE.MathUtils.lerp(a.fov, b.fov, t);
  const halfHeight = THREE.MathUtils.lerp(a.halfHeight, b.halfHeight, t);
  const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const distance = Math.max(halfHeight / tan, SUBJECT_HALF_WIDTH / (aspect * tan));
  return { fov, targetY: THREE.MathUtils.lerp(a.targetY, b.targetY, t), distance };
}

/**
 * @param {THREE.PerspectiveCamera} camera
 * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} controls
 * @param {{ onProjectionChange?: () => void }} [options]  called whenever FOV/aspect change
 */
export function createResponsiveCamera(camera, controls, { onProjectionChange } = {}) {
  const goal = compose(window.innerWidth / window.innerHeight);
  const current = { ...goal };
  let width = window.innerWidth;
  let height = window.innerHeight;
  let settled = false;

  const shift = { x: 0, y: 0 };
  const shiftGoal = { x: 0, y: 0 };
  let obstruction = null;     // () => DOMRect | null  (visible panel rect)
  let obstructionDirty = true;

  const offset = new THREE.Vector3();

  function applyFraming(previousDistance) {
    // Keep the orbit direction and the user's zoom factor; re-centre on the new target height.
    offset.copy(camera.position).sub(controls.target);
    const zoom = offset.length() / previousDistance;
    controls.target.set(0, current.targetY, 0);
    camera.position.copy(controls.target).addScaledVector(offset.normalize(), current.distance * zoom);
    controls.minDistance = current.distance * ZOOM_IN;
    controls.maxDistance = current.distance * ZOOM_OUT;
    camera.fov = current.fov;
    camera.aspect = width / height;
    applyShift();
  }

  function applyShift() {
    if (Math.abs(shift.x) < 0.5 && Math.abs(shift.y) < 0.5) camera.clearViewOffset();
    else camera.setViewOffset(width, height, shift.x, shift.y, width, height);
    camera.updateProjectionMatrix();
    onProjectionChange?.();
  }

  /** Where the subject should move so a large panel does not cover it. */
  function measureObstruction() {
    obstructionDirty = false;
    shiftGoal.x = shiftGoal.y = 0;
    const rect = obstruction?.();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const fracW = rect.width / width;
    const fracH = rect.height / height;
    const smooth = THREE.MathUtils.smoothstep;
    if (rect.top > height * 0.25 && rect.bottom >= height - 40 && fracW > 0.6) {
      // Bottom sheet: lift the subject into the space above it.
      const weight = smooth(fracH, 0.2, 0.35);
      shiftGoal.y = Math.min((height / 2 - rect.top / 2) * weight, height * 0.3);
    } else if (rect.left > width / 2 && fracH > 0.4) {
      // Side card: slide the subject left, out from under it.
      const weight = smooth(fracW, 0.21, 0.28);   // 0 on laptop/desktop: their shot is untouched
      shiftGoal.x = Math.min((width / 2 - rect.left / 2) * weight, width * 0.22);
    }
  }

  applyFraming(camera.position.distanceTo(controls.target));

  return {
    /** Current composed (un-zoomed) distance — for tests and debugging. */
    get framing() { return { ...current, shift: { ...shift } }; },

    /** A function returning the panel's on-screen rect, or null when hidden. */
    setObstruction(getRect) { obstruction = getRect; obstructionDirty = true; },
    /** The panel moved, opened, closed or was hidden. */
    invalidate() { obstructionDirty = true; },

    /** Window resized / rotated: compute the new composition and ease to it. */
    resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      Object.assign(goal, compose(width / height));
      settled = false;
      obstructionDirty = true;
      camera.aspect = width / height;
      applyShift();
    },

    /** Snap to the goal (first frame, tests). */
    snap() {
      const previous = current.distance;
      Object.assign(current, goal);
      if (obstructionDirty) measureObstruction();
      Object.assign(shift, shiftGoal);
      applyFraming(previous);
      settled = true;
    },

    update(dt) {
      if (obstructionDirty) measureObstruction();

      const shiftMoving = Math.abs(shiftGoal.x - shift.x) > 0.5 || Math.abs(shiftGoal.y - shift.y) > 0.5;
      if (shiftMoving) {
        const k = 1 - Math.exp(-SHIFT_EASE * dt);
        shift.x += (shiftGoal.x - shift.x) * k;
        shift.y += (shiftGoal.y - shift.y) * k;
      }

      if (!settled) {
        const previous = current.distance;
        const k = 1 - Math.exp(-EASE * dt);
        current.fov += (goal.fov - current.fov) * k;
        current.targetY += (goal.targetY - current.targetY) * k;
        current.distance += (goal.distance - current.distance) * k;
        if (Math.abs(goal.fov - current.fov) < 0.01 && Math.abs(goal.distance - current.distance) < 0.001
          && Math.abs(goal.targetY - current.targetY) < 0.001) {
          Object.assign(current, goal);
          settled = true;
        }
        applyFraming(previous);
      } else if (shiftMoving) {
        applyShift();
      }
    },
  };
}
