import * as THREE from 'three';
import { createFireSound } from './fireSound.js';
import { createWindSound } from './windSound.js';
import { createInsectSound } from './insectSound.js';
import { renderChirpBuffers, createImpulseResponse } from './synth.js';

/**
 * Real recordings (files in public/sound/). Each one replaces the procedural
 * bed of its layer; a missing file falls back to the procedural sound.
 * The fire recording is crossfade-looped and loudness-normalized in
 * fireSound.js, with a few synthesized pops on top for variation.
 */
const SOUND_DIR = `${import.meta.env.BASE_URL}sound/`;
const RECORDINGS = {
  fire: `${SOUND_DIR}burning-sound.mp3`,
  wind: null,
  grass: null,
  insects: null,
};

/**
 * Where sounds live in the world. The fire is close and central; grass rustle
 * comes from two patches of meadow; crickets sit far out in the dark.
 */
const LAYOUT = {
  fire: new THREE.Vector3(0, 0.4, 0),
  grass: [new THREE.Vector3(-4, 0.3, 1.5), new THREE.Vector3(3.5, 0.3, -3)],
  crickets: [
    new THREE.Vector3(-14, 0.3, -8),
    new THREE.Vector3(12, 0.3, -12),
    new THREE.Vector3(16, 0.3, 6),
    new THREE.Vector3(-9, 0.3, 15),
  ],
};

const FADE_IN = 2.0;    // time constants (seconds) for setTargetAtTime: a slow, gentle arrival
const FADE = 0.35;      // slider moves, mute
const FADE_ENV = 1.2;   // Environment toggle: ambience drifts in / out

/**
 * The mix, in one place. Bus gain = slider value × these trims.
 * Everything is set for a quiet background: the fire is the closest, warmest
 * layer; the breeze sits under it; grass and insects are barely there.
 */
const MIX = {
  fire: 1.4,
  wind: 0.33,
  grass: 0.2,
  insectBed: 0.085,
  crickets: 0.2,
  reverb: 0.45,
  reverbSend: 0.15,     // how much of each cricket goes into the (small) outdoor space
};

/**
 * Ambient audio for the scene. Starts only after a user gesture
 * (browser autoplay rules), creates exactly one AudioListener, and cleans up
 * everything in dispose().
 */
export function createAudioManager({ camera, scene }) {
  const settings = {
    muted: false,
    master: 0.6,        // comfortable background level (Reset returns here)
    fire: 1,
    ambientOn: true,
    ambient: 0.8,
    windGrass: 0.6,
    insects: 0.5,
  };

  let status = 'idle';               // idle → starting → on / muted
  const statusListeners = new Set();
  const setStatus = (s) => { status = s; statusListeners.forEach((fn) => fn(s)); };

  let listener = null;
  let ctx = null;
  let buses = null;
  let layers = null;
  let audioObjects = [];
  let schedulerId = 0;
  let lastUpdate = 0;
  let startPromise = null;
  let environmentOn = true;   // scene-level gate (Environment toggle); separate from the user's ambientOn

  // ---------------------------------------------------------------- start
  function start() {
    if (!startPromise) startPromise = doStart();
    return startPromise;
  }

  async function doStart() {
    setStatus('starting');
    listener = new THREE.AudioListener();         // the one and only listener
    camera.add(listener);
    ctx = listener.context;
    if (ctx.state !== 'running') await ctx.resume();

    // Master chain: cut sub-bass rumble, soften the very top, and a gentle
    // safety compressor that only touches rare peaks (the mix sits well below it).
    // (three's AudioListener takes one filter node, so the chain is wired by hand.)
    const rumbleCut = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 45, Q: 0.6 });
    const softTop = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 7500, gain: -4 });
    const safety = new DynamicsCompressorNode(ctx, { threshold: -14, knee: 10, ratio: 2.5, attack: 0.004, release: 0.3 });
    listener.setFilter(rumbleCut);                 // listener.gain → rumbleCut → destination
    rumbleCut.disconnect();
    rumbleCut.connect(softTop).connect(safety).connect(ctx.destination);
    listener.gain.gain.value = 0;

    // ---- buses (one GainNode per mixer channel)
    buses = {
      fire: new GainNode(ctx, { gain: 0 }),
      wind: new GainNode(ctx, { gain: 0 }),
      grass: LAYOUT.grass.map(() => new GainNode(ctx, { gain: 0 })),
      insectBed: new GainNode(ctx, { gain: 0 }),
      crickets: LAYOUT.crickets.map(() => new GainNode(ctx, { gain: 0 })),
      reverb: new GainNode(ctx, { gain: 0 }),
    };

    // Fire: warm tone. Roll off the top so crackles are soft, not sizzling,
    // and the lowest lows so the bed never booms.
    const fireTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6500, Q: 0.5 });
    buses.fire
      .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 90, Q: 0.5 }))
      .connect(fireTone);
    addPositional(fireTone, LAYOUT.fire, { ref: 4, rolloff: 1 });

    addGlobal(buses.wind);
    buses.grass.forEach((bus, i) => addPositional(bus, LAYOUT.grass[i], { ref: 4, rolloff: 0.6 }));
    addGlobal(buses.insectBed);
    buses.crickets.forEach((bus, i) => addPositional(bus, LAYOUT.crickets[i], { ref: 8, rolloff: 0.8 }));

    // Shared outdoor "space" for the distant crickets.
    const convolver = new ConvolverNode(ctx, { buffer: createImpulseResponse(ctx) });
    const reverbSend = new GainNode(ctx, { gain: MIX.reverbSend });
    reverbSend.connect(convolver).connect(buses.reverb);
    addGlobal(buses.reverb);

    // ---- sources (recordings if configured, procedural otherwise)
    const [recordings, chirps] = await Promise.all([loadRecordings(), renderChirpBuffers(ctx.sampleRate)]);

    layers = {
      fire: createFireSound(ctx, buses.fire, { recording: recordings.fire }),
      wind: createWindSound(ctx, { windOutput: buses.wind, grassOutputs: buses.grass, recordings }),
      insects: createInsectSound(ctx, {
        bedOutput: buses.insectBed,
        voiceOutputs: buses.crickets,
        reverbSend,
        chirps,
        recording: recordings.insects,
      }),
    };

    // Look-ahead scheduler: events are timed on the audio clock, the JS timer
    // only has to wake up often enough to queue the next 200 ms.
    const tick = () => {
      const until = ctx.currentTime + 0.2;
      layers.fire.schedule(until);
      if (settings.ambientOn && environmentOn) {
        layers.wind.schedule(until);
        layers.insects.schedule(until);
      }
    };
    tick();
    schedulerId = setInterval(tick, 50);

    document.addEventListener('visibilitychange', onVisibility);
    apply(FADE_IN);
    setStatus(settings.muted ? 'muted' : 'on');
  }

  function addPositional(node, position, { ref, rolloff }) {
    const sound = new THREE.PositionalAudio(listener);
    sound.panner.panningModel = 'equalpower';   // light, stable panning (no HRTF swirl)
    sound.setDistanceModel('inverse');          // physically plausible 1/distance falloff
    sound.setRefDistance(ref);
    sound.setRolloffFactor(rolloff);
    sound.setNodeSource(node);
    sound.position.copy(position);
    scene.add(sound);
    audioObjects.push(sound);
  }

  function addGlobal(node) {
    const sound = new THREE.Audio(listener);
    sound.setNodeSource(node);
    audioObjects.push(sound);
  }

  async function loadRecordings() {
    const loader = new THREE.AudioLoader();
    const entries = await Promise.all(Object.entries(RECORDINGS).map(async ([key, url]) => {
      if (!url) return [key, null];
      try {
        return [key, await loader.loadAsync(url)];
      } catch {
        console.warn(`[audio] could not load ${url}; using the procedural ${key} layer`);
        return [key, null];
      }
    }));
    return Object.fromEntries(entries);
  }

  // ---------------------------------------------------------------- mixing
  /** Ramp every bus to its target. Always smooth: no clicks, no jumps. */
  function apply(timeConstant = FADE) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const ramp = (param, value) => param.setTargetAtTime(value, now, timeConstant);
    const ambient = settings.ambientOn && environmentOn ? settings.ambient : 0;

    ramp(listener.gain.gain, settings.muted ? 0 : settings.master);
    ramp(buses.fire.gain, settings.fire * MIX.fire);
    ramp(buses.wind.gain, settings.windGrass * ambient * MIX.wind);
    buses.grass.forEach((b) => ramp(b.gain, settings.windGrass * ambient * MIX.grass));
    ramp(buses.insectBed.gain, settings.insects * ambient * MIX.insectBed);
    buses.crickets.forEach((b) => ramp(b.gain, settings.insects * ambient * MIX.crickets));
    ramp(buses.reverb.gain, settings.insects * ambient * MIX.reverb);

    if (status === 'on' || status === 'muted') setStatus(settings.muted ? 'muted' : 'on');
  }

  /** Called every frame; pushes the visual state into the sound ~10× a second. */
  function update(time, visual) {
    if (!layers || ctx.state !== 'running') return;
    const now = performance.now();
    if (now - lastUpdate < 100) return;
    lastUpdate = now;
    layers.fire.update(visual);
    layers.wind.update({ time, ...visual });
  }

  /** The scene's Environment master toggle: fades all ambient layers without touching their settings. */
  function setEnvironment(on) {
    if (environmentOn === on) return;
    environmentOn = on;
    apply(FADE_ENV);
  }

  function toggleMute() {
    settings.muted = !settings.muted;
    apply();
  }

  // Pause the audio clock in background tabs (saves CPU, no catch-up bursts).
  function onVisibility() {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  }

  // ---------------------------------------------------------------- cleanup
  function dispose() {
    clearInterval(schedulerId);
    document.removeEventListener('visibilitychange', onVisibility);
    if (layers) Object.values(layers).forEach((l) => l.dispose());
    for (const sound of audioObjects) {
      sound.disconnect();
      sound.removeFromParent();
    }
    audioObjects = [];
    if (listener) {
      camera.remove(listener);
      ctx.close();
    }
    layers = null;
    listener = null;
    ctx = null;
    startPromise = null;
    setStatus('idle');
  }

  return {
    settings,
    start,
    apply,
    update,
    toggleMute,
    setEnvironment,
    dispose,
    get status() { return status; },
    onStatus(fn) { statusListeners.add(fn); fn(status); return () => statusListeners.delete(fn); },
    get debug() { return { ctx, listener, buses }; },
  };
}
