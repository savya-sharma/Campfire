import { createNoiseBuffer, createCrackleBuffers, rand, expRand } from './synth.js';

/**
 * Close-range campfire: a soft combustion roar + airy hiss bed, and a
 * stochastic crackle scheduler. Crackles arrive as a Poisson process whose
 * rate follows the visual fire (intensity × flicker) and a slowly wandering
 * "activity" level, so they come in natural bursts and lulls, never a loop.
 *
 * Everything feeds `output` (the fire bus → PositionalAudio at the fire).
 */
export function createFireSound(ctx, output, { recording = null } = {}) {
  const crackles = createCrackleBuffers(ctx);
  const sources = [];

  // ---------------------------------------------------------------- bed
  const roarGain = new GainNode(ctx, { gain: 0 });
  const hissGain = new GainNode(ctx, { gain: 0 });
  roarGain.connect(output);
  hissGain.connect(output);

  const loop = (buffer, ...chain) => {
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true });
    let node = src;
    for (const next of chain) node = node.connect(next);
    src.start(ctx.currentTime, rand(0, buffer.duration));   // random start → no two layers align
    sources.push(src);
  };

  const bed = recording ? createRecordingBed(ctx, recording, roarGain, sources) : null;
  if (!bed) {
    loop(createNoiseBuffer(ctx, 9), new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420, Q: 0.4 }), roarGain);
    loop(createNoiseBuffer(ctx, 7), new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2600, Q: 0.6 }), hissGain);
  }

  // ---------------------------------------------------------------- crackles
  let nextCrackle = ctx.currentTime + 0.3;
  let activity = 1;            // slow random walk → bursts and lulls
  let rateScale = 1;           // set from the visual fire in update()

  function playCrackle(when) {
    const roll = Math.random();
    // With a recording, the extras are only light, soft crackles: no pops.
    const type = bed
      ? (roll < 0.15 ? 'medium' : 'small')
      : (roll < 0.03 ? 'pop' : roll < 0.2 ? 'medium' : 'small');
    const list = crackles[type];
    const src = new AudioBufferSourceNode(ctx, {
      buffer: list[Math.floor(Math.random() * list.length)],
      playbackRate: rand(0.85, 1.25),
    });
    const highpass = new BiquadFilterNode(ctx, {
      type: 'highpass',
      frequency: type === 'pop' ? 70 : rand(250, 800),   // small crackles stay light, pops keep their body
    });
    const level = type === 'pop' ? rand(0.45, 0.7) : type === 'medium' ? rand(0.22, 0.42) : rand(0.06, 0.2);
    const gain = new GainNode(ctx, { gain: level * (bed ? 0.35 : 1) });
    src.connect(highpass).connect(gain).connect(output);
    src.start(when);
    src.onended = () => { src.disconnect(); highpass.disconnect(); gain.disconnect(); };
  }

  /** Called by the audio manager's look-ahead scheduler. */
  function schedule(until) {
    bed?.schedule(until);
    if (nextCrackle < ctx.currentTime) nextCrackle = ctx.currentTime + 0.02;
    while (nextCrackle < until) {
      playCrackle(nextCrackle);
      activity = Math.min(1.8, Math.max(0.3, activity + rand(-0.18, 0.18)));
      // The recording already crackles: synthesized ones only add the odd extra pop.
      const rate = (bed ? 0.8 : 7) * rateScale * activity;    // crackles per second
      nextCrackle += expRand(1 / Math.max(rate, 0.2));
    }
  }

  /** Follow the visual fire. */
  function update({ intensity, flicker }) {
    const now = ctx.currentTime;
    rateScale = intensity * flicker * flicker;
    // A recording carries its own dynamics, so the flicker only nudges it.
    const roar = bed ? intensity * (0.85 + 0.15 * flicker) : 0.9 * intensity * flicker;
    roarGain.gain.setTargetAtTime(roar, now, bed ? 0.6 : 0.12);   // slow sway, never a pump
    hissGain.gain.setTargetAtTime(0.16 * intensity * rand(0.7, 1.3), now, 0.08);
  }

  function dispose() {
    bed?.dispose();
    for (const s of sources) { s.stop(); s.disconnect(); }
    roarGain.disconnect();
    hissGain.disconnect();
  }

  return { schedule, update, dispose };
}

/**
 * Seamless loop for a long recorded fire bed. Instead of `loop: true` (which
 * clicks at the seam and includes MP3 encoder silence), overlapping copies are
 * started on the audio clock and joined with an equal-power crossfade.
 * The level is normalized from the buffer's RMS so any file sits in the mix.
 */
const BED_RMS = 0.07;      // target loudness of the bed before the roar gain
const CREST_DB = 12;       // crackle peaks are capped this far above the average level (soft, not snappy)
const RUMBLE_HZ = 130;     // below this the recording is mostly mic rumble, not fire
const XFADE = 3;           // seconds of overlap between copies
const HEAD = 0.5;          // skip MP3 padding / fade-in at the start…
const TAIL = 0.5;          // …and at the end

function createRecordingBed(ctx, buffer, output, sources) {
  const usable = buffer.duration - HEAD - TAIL;
  if (usable < XFADE * 3) return null;   // too short to crossfade: use the synthesized bed

  // Prepare the file once: remove mic rumble (most of this recording's energy
  // sits below 120 Hz), then cap the sharpest crackles, then match loudness,
  // all measured on what will actually be heard.
  highpassInPlace(buffer, RUMBLE_HZ);
  highpassInPlace(buffer, RUMBLE_HZ);              // twice → a steep 24 dB/oct cut
  limitPeaks(buffer, measureRms(buffer) * 10 ** (CREST_DB / 20));
  const level = new GainNode(ctx, { gain: Math.min(BED_RMS / measureRms(buffer), 8) });
  level.connect(output);

  const curveIn = new Float32Array(64).map((_, i) => Math.sin((i / 63) * Math.PI / 2));
  const curveOut = curveIn.slice().reverse();

  let nextStart = ctx.currentTime + 0.05;
  let first = true;

  function playSegment(when) {
    // Start anywhere in the file so every visit sounds different.
    const offset = first ? HEAD + Math.random() * usable * 0.6 : HEAD;
    const length = HEAD + usable - offset;
    const src = new AudioBufferSourceNode(ctx, { buffer });
    const fade = new GainNode(ctx, { gain: 0 });
    src.connect(fade).connect(level);
    fade.gain.setValueCurveAtTime(curveIn, when, XFADE);
    fade.gain.setValueCurveAtTime(curveOut, when + length - XFADE, XFADE);
    src.start(when, offset, length);
    sources.push(src);
    src.onended = () => {
      src.disconnect();
      fade.disconnect();
      const i = sources.indexOf(src);
      if (i !== -1) sources.splice(i, 1);
    };
    first = false;
    nextStart = when + length - XFADE;    // the next copy fades in as this one fades out
  }

  return {
    schedule(until) {
      if (nextStart < ctx.currentTime) nextStart = ctx.currentTime + 0.05;   // after a suspend
      while (nextStart < until + XFADE) playSegment(nextStart);
    },
    dispose() { level.disconnect(); },
  };
}

/**
 * One-time peak limiter, applied in place when the file loads. Field
 * recordings of fire have crackles 30 dB+ above the average; normalizing the
 * average would push them far past full scale. An instant-attack / ~60 ms
 * release envelope caps them at `ceiling` (no overshoot, no makeup gain),
 * keeping their shape so they still read as crackles.
 */
function limitPeaks(buffer, ceiling) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const release = Math.exp(-1 / (0.06 * buffer.sampleRate));
  let env = 0;
  for (let i = 0; i < buffer.length; i++) {
    let peak = 0;
    for (const data of channels) peak = Math.max(peak, Math.abs(data[i]));
    env = peak > env ? peak : env * release + peak * (1 - release);
    if (env > ceiling) {
      const g = ceiling / env;
      for (const data of channels) data[i] *= g;
    }
  }
}

/** 2nd-order (RBJ) high-pass, applied to every channel of a buffer in place. */
function highpassInPlace(buffer, frequency, q = 0.707) {
  const w = (2 * Math.PI * frequency) / buffer.sampleRate;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = b0;
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const x = d[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      d[i] = y;
    }
  }
}

/** RMS of a buffer (all channels), sampled sparsely: fast even for minutes of audio. */
function measureRms(buffer) {
  let sum = 0;
  let n = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 7) { sum += data[i] * data[i]; n++; }
  }
  return Math.sqrt(sum / Math.max(n, 1)) || 1;
}
