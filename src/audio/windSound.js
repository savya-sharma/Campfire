import { createNoiseBuffer, rand } from './synth.js';

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Night breeze + dry grass rustle, kept soft and in the background.
 *
 * The gusts follow the SAME function the grass vertex shader uses
 * (grass.js: smoothstep(-0.3, 1.0, sin(... - uTime * 0.7))), evaluated near
 * the fire, so what you hear matches what you see. On top of that a slow
 * random drift keeps the breeze from pulsing on a regular cycle.
 *
 *   wind    stereo, non-positional: a gentle, airy breeze. High-passed so
 *           there is no microphone-style rumble; level changes take seconds.
 *   grass   one mono layer per positional source. It only rustles while a
 *           gust passes (silent in the lulls), with a soft, slow texture.
 */
export function createWindSound(ctx, { windOutput, grassOutputs, recordings = {} }) {
  const sources = [];
  const loop = (buffer, ...chain) => {
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true });
    let node = src;
    for (const next of chain) node = node.connect(next);
    src.start(ctx.currentTime, rand(0, buffer.duration));
    sources.push(src);
    return src;
  };

  // ---------------------------------------------------------------- wind
  const windGain = new GainNode(ctx, { gain: 0 });     // follows the visual gusts
  const windDrift = new GainNode(ctx, { gain: 1 });    // slow random variation
  const windFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 600, Q: 0.5 });
  windGain.connect(windDrift).connect(windOutput);
  if (recordings.wind) {
    loop(recordings.wind, new BiquadFilterNode(ctx, { type: 'highpass', frequency: 120, Q: 0.5 }), windGain);
  } else {
    loop(createNoiseBuffer(ctx, 12, 2),
      new BiquadFilterNode(ctx, { type: 'highpass', frequency: 160, Q: 0.5 }),   // no rumble
      windFilter,
      new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1400, Q: 0.4 }),
      windGain);
  }
  let nextDrift = 0;

  // ---------------------------------------------------------------- grass
  const grass = grassOutputs.map((output) => {
    const level = new GainNode(ctx, { gain: 0 });       // only during gusts
    const texture = new GainNode(ctx, { gain: 0.8 });   // soft, irregular movement
    texture.connect(level).connect(output);
    if (recordings.grass) {
      loop(recordings.grass, texture);
    } else {
      loop(createNoiseBuffer(ctx, rand(8, 11)),
        new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1400, Q: 0.5 }),
        new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 4200, Q: 0.4 }),   // dry, never hissy
        texture);
    }
    return { level, texture, nextFlutter: 0 };
  });

  /** Slow random changes, scheduled ahead of time on the audio clock. */
  function schedule(until) {
    // Breeze: a new gentle target every few seconds, reached over seconds.
    if (nextDrift < ctx.currentTime) nextDrift = ctx.currentTime;
    while (nextDrift < until) {
      windDrift.gain.setTargetAtTime(rand(0.75, 1.15), nextDrift, 2.5);
      nextDrift += rand(3, 8);
    }
    // Grass: unhurried flutter, small range: no rhythmic swishing.
    for (const g of grass) {
      if (g.nextFlutter < ctx.currentTime) g.nextFlutter = ctx.currentTime;
      while (g.nextFlutter < until) {
        g.texture.gain.setTargetAtTime(rand(0.6, 1), g.nextFlutter, 0.35);
        g.nextFlutter += rand(0.5, 1.4);
      }
    }
  }

  /** Follow the visual wind. `time` is the scene time used by the grass shader. */
  function update({ time, wind, grassMotion }) {
    const now = ctx.currentTime;
    const gust = smoothstep(-0.3, 1, Math.sin(-time * 0.7));
    const windAmount = Math.min(Math.abs(wind), 1.5);

    windGain.gain.setTargetAtTime(0.7 + 0.25 * gust + 0.25 * windAmount, now, 1.5);
    windFilter.frequency.setTargetAtTime(500 + 200 * gust + 200 * windAmount, now, 1.5);

    // Grass speaks only when a gust actually moves it.
    const rustle = smoothstep(0.4, 1, gust) * grassMotion * (0.6 + 0.5 * windAmount);
    for (const g of grass) g.level.gain.setTargetAtTime(rustle, now, 0.8);
  }

  function dispose() {
    for (const s of sources) { s.stop(); s.disconnect(); }
    windGain.disconnect();
    windDrift.disconnect();
    for (const g of grass) { g.level.disconnect(); g.texture.disconnect(); }
  }

  return { schedule, update, dispose };
}
