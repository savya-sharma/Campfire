/**
 * Shared viewport uniforms for every point-sprite shader (embers, sparks,
 * fireflies, stars, smoke).
 *
 * gl_PointSize is in DRAWING-BUFFER pixels, so a size written for one screen
 * is wrong on another: bigger on a short phone screen, wrong after adaptive
 * resolution changes the pixel ratio, wrong when the portrait camera widens
 * its field of view. These uniforms carry the live values instead:
 *
 *   uPixelRatio   the renderer's CURRENT pixel ratio (not the device's)
 *   uPointScale   pixel ratio × viewport height × projection scale, relative
 *                 to the reference view the particle sizes were tuned in
 *                 (900 px tall CSS viewport, 38° vertical FOV): a particle
 *                 keeps its size relative to the scene on every screen.
 *   uViewScale    0.5 × drawing-buffer height (world size → pixels, used with
 *                 projectionMatrix[1][1] in the shader)
 */
const REF_HEIGHT = 900;
const REF_PROJ = 1 / Math.tan((38 / 2) * (Math.PI / 180));

export const viewportUniforms = {
  uPixelRatio: { value: 1 },
  uPointScale: { value: 1 },
  uViewScale: { value: 450 },
};

/** Call after any resize, pixel-ratio change or FOV change. */
export function updateViewport({ cssHeight, pixelRatio, fov }) {
  const proj = 1 / Math.tan((fov / 2) * (Math.PI / 180));
  viewportUniforms.uPixelRatio.value = pixelRatio;
  viewportUniforms.uPointScale.value = pixelRatio * (cssHeight / REF_HEIGHT) * (proj / REF_PROJ);
  viewportUniforms.uViewScale.value = 0.5 * cssHeight * pixelRatio;
}
