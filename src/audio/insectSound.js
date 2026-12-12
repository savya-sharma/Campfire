import { createNoiseBuffer, rand } from './synth.js';

/**
 * Distant night insects:
 *   bed      an extremely quiet high shimmer (a far-off field of insects),
 *            slowly breathing in level
 *   voices   a few individual crickets far out in the meadow, each with its
 *            own pitch, tempo, song length and pauses, so they never sync up
 *
 * The fireflies stay silent on purpose; this soft bed is the only insect
 * "texture" near them.
 */
export function createInsectSound(ctx, { bedOutput, voiceOutputs, reverbSend, chirps, recording = null }) {
  const sources = [];

  // ---------------------------------------------------------------- bed
  const bedGain = new GainNode(ctx, { gain: 0 });
  bedGain.connect(bedOutput);
  const bedSource = new AudioBufferSourceNode(ctx, { buffer: recording ?? createNoiseBuffer(ctx, 10, 2), loop: true });
  if (recording) {
    bedSource.connect(bedGain);
  } else {
    // A wide, low-ish band: a far-off field of insects, not a whine.
    bedSource
      .connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 4400, Q: 1.4 }))
      .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6000, Q: 0.5 }))
      .connect(bedGain);
  }
  bedSource.start(ctx.currentTime, rand(0, bedSource.buffer.duration));
  sources.push(bedSource);
  let nextBreath = 0;

  // ---------------------------------------------------------------- crickets
  const voices = voiceOutputs.map((output) => ({
    output,
    chirp: chirps[Math.floor(Math.random() * chirps.length)],
    pitch: rand(0.97, 1.03),
    next: ctx.currentTime + rand(3, 12),   // crickets join one by one, not all at once
    chirpsLeft: 0,
    interval: 0.5,
    songLevel: 1,
  }));

  function playChirp(voice, when) {
    const src = new AudioBufferSourceNode(ctx, { buffer: voice.chirp, playbackRate: voice.pitch * rand(0.995, 1.005) });
    const gain = new GainNode(ctx, { gain: voice.songLevel * rand(0.75, 1) });
    src.connect(gain);
    gain.connect(voice.output);
    gain.connect(reverbSend);              // a little space → reads as "far away"
    src.start(when);
    src.onended = () => { src.disconnect(); gain.disconnect(); };
  }

  function schedule(until) {
    // Bed: slow, irregular breathing of the far-off insect field.
    if (nextBreath < ctx.currentTime) nextBreath = ctx.currentTime;
    while (nextBreath < until) {
      bedGain.gain.setTargetAtTime(rand(0.5, 1), nextBreath, 2.5);
      nextBreath += rand(3, 7);
    }

    for (const v of voices) {
      if (v.next < ctx.currentTime) v.next = ctx.currentTime + 0.05;
      while (v.next < until) {
        if (v.chirpsLeft <= 0) {
          // Start a new, short song after a long pause, at its own level.
          v.chirpsLeft = 3 + Math.floor(rand(0, 9));
          v.interval = rand(0.45, 0.8);
          v.songLevel = rand(0.45, 1);
          v.next += rand(5, 16);
          continue;
        }
        playChirp(v, v.next);
        v.chirpsLeft--;
        v.next += v.interval * rand(0.94, 1.06);
      }
    }
  }

  function dispose() {
    for (const s of sources) { s.stop(); s.disconnect(); }
    bedGain.disconnect();
  }

  return { schedule, dispose };
}
