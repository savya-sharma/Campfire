/**
 * Procedural sound material, built ONLY from shaped noise (no oscillators):
 * every natural sound here — fire roar, crackles, wind, grass, crickets — is
 * broadband noise that has been filtered and given an amplitude envelope.
 *
 * Everything is generated once at start-up into AudioBuffers; playback then
 * just re-uses those buffers with random variation.
 */

const rand = (a, b) => a + Math.random() * (b - a);
const expRand = (mean) => -Math.log(1 - Math.random()) * mean;

function normalize(data, peak) {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  if (max > 0) for (let i = 0; i < data.length; i++) data[i] *= peak / max;
}

/**
 * White noise. Each sample is independent, so the loop point is seamless:
 * there is nothing to "jump" at the seam.
 */
export function createNoiseBuffer(ctx, seconds, channels = 1) {
  const length = Math.floor(seconds * ctx.sampleRate);
  const buffer = ctx.createBuffer(channels, length, ctx.sampleRate);
  for (let c = 0; c < channels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) d[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * A pool of unique crackle sounds. A wood crackle is a short cluster of sharp
 * transients (tiny bursts of steam/gas splitting the wood); a pop has one
 * strong transient plus a short low "body". Each buffer is different, so the
 * fire never repeats an identical crackle.
 */
export function createCrackleBuffers(ctx, count = 48) {
  const sr = ctx.sampleRate;
  const pool = { small: [], medium: [], pop: [] };

  for (let k = 0; k < count; k++) {
    const type = k < count * 0.6 ? 'small' : k < count * 0.9 ? 'medium' : 'pop';
    const duration = type === 'pop' ? 0.35 : 0.25;
    const data = new Float32Array(Math.floor(duration * sr));

    const transients = type === 'small' ? 1 + Math.floor(rand(0, 4))
      : type === 'medium' ? 3 + Math.floor(rand(0, 7))
        : 1 + Math.floor(rand(0, 3));
    const meanGap = type === 'medium' ? 0.02 : 0.012;

    let t = 0.002;
    for (let n = 0; n < transients && t < duration - 0.03; n++) {
      const start = Math.floor(t * sr);
      const tau = rand(0.0003, 0.0015) * sr;           // click decay time
      const amp = rand(0.3, 1) * (n === 0 ? 1 : 0.7);
      const smooth = rand(0, 0.6);                      // per-click brightness (one-pole lowpass)
      let y = 0;
      for (let i = 0; i < tau * 6 && start + i < data.length; i++) {
        const x = (Math.random() * 2 - 1) * amp * Math.exp(-i / tau);
        y = y * smooth + x * (1 - smooth);
        data[start + i] += y;
      }
      t += expRand(meanGap) + 0.002;
    }

    if (type === 'pop') {
      // Low "thump": heavily low-passed noise with a short decay.
      let y = 0;
      const tau = rand(0.008, 0.016) * sr;
      for (let i = 0; i < 0.08 * sr; i++) {
        y = 0.985 * y + 0.015 * (Math.random() * 2 - 1);
        data[i] += y * Math.exp(-i / tau) * 7;
      }
    }

    normalize(data, 0.9);
    const buffer = ctx.createBuffer(1, data.length, sr);
    buffer.copyToChannel(data, 0);
    pool[type].push(buffer);
  }
  return pool;
}

/**
 * Cricket chirps: noise through two very narrow band-pass filters (a tonal
 * but slightly rough "ringing" like a real stridulation), shaped into 2–4
 * short pulses. Rendered offline once per variant.
 */
export async function renderChirpBuffers(sampleRate, variants = 6) {
  const buffers = [];
  for (let v = 0; v < variants; v++) {
    const duration = 0.3;
    const oc = new OfflineAudioContext(1, Math.ceil(duration * sampleRate), sampleRate);
    const src = oc.createBufferSource();
    src.buffer = createNoiseBuffer(oc, duration);

    const f = rand(3800, 4600);                       // a little lower = softer, less piercing
    const bp1 = new BiquadFilterNode(oc, { type: 'bandpass', frequency: f, Q: 22 });
    const bp2 = new BiquadFilterNode(oc, { type: 'bandpass', frequency: f, Q: 22 });
    const air = new BiquadFilterNode(oc, { type: 'lowpass', frequency: 5200, Q: 0.5 });   // distance dulls the edge
    const env = new GainNode(oc, { gain: 0 });

    const pulses = 2 + Math.floor(rand(0, 3));
    const pulseLength = rand(0.014, 0.02);
    const gap = rand(0.018, 0.03);
    for (let p = 0; p < pulses; p++) {
      const t0 = 0.01 + p * (pulseLength + gap);
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(1, t0 + pulseLength * 0.45);   // rounder onset, no click
      env.gain.linearRampToValueAtTime(0, t0 + pulseLength);
    }

    src.connect(bp1).connect(bp2).connect(air).connect(env).connect(oc.destination);
    src.start();
    const buffer = await oc.startRendering();
    normalize(buffer.getChannelData(0), 0.8);
    buffers.push(buffer);
  }
  return buffers;
}

/**
 * A soft outdoor "space" impulse response: decaying stereo noise, darkened
 * over time (high frequencies die first, like air absorption).
 */
export function createImpulseResponse(ctx, seconds = 1.6) {
  const length = Math.floor(seconds * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c);
    let y = 0;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const smooth = 0.2 + 0.75 * progress;           // gets darker as it decays
      y = y * smooth + (Math.random() * 2 - 1) * (1 - smooth);
      d[i] = y * Math.pow(1 - progress, 3);
    }
  }
  return buffer;
}

export { rand, expRand };
