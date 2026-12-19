// The reservation reminder's bell: made in the browser (no sound file). As loud as the device allows, in the
// high notes small phone and tablet speakers play loudest, but still a bell, nothing like the kitchen's siren.

let audio: AudioContext | null = null;
/** Everything goes through this: a compressor and limiter keep the bell at full loudness without crackling.
 *  Rendered, it is about 2.4 times as loud (RMS) as the first bell, and higher, where phone speakers are louder. */
let out: AudioNode | null = null;

function audioContext(): AudioContext | null {
  try {
    if (!audio) {
      // iPhone and iPad: play like a music app, so the bell sounds even with the silent switch on (iOS 17+).
      try {
        const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'playback';
      } catch {
        // older iOS: the silent switch mutes it
      }
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audio = new Ctx();
    }
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    return audio;
  } catch {
    return null;
  }
}

/** Call on a tap: browsers keep sound off until the screen is touched once. */
export function wakeChime(): void {
  audioContext();
}

/** Sound is on (or there is no sound output at all, which a tap can't fix). */
export const chimeSoundOn = (): boolean => !audio || audio.state === 'running';

/** Calls `cb` whenever sound turns on or off. */
export function onChimeSound(cb: () => void): () => void {
  const ctx = audioContext();
  if (!ctx) return () => {};
  ctx.addEventListener('statechange', cb);
  return () => ctx.removeEventListener('statechange', cb);
}

/** Peak loudness of each note, before the compressor (which keeps the sum from clipping). */
export const CHIME_VOLUME = 1;
/** E6, G#6, B6, E7: a bright rising bell, in the range phone and tablet speakers play loudest. */
const NOTES = [1318.5, 1661.2, 1975.5, 2637];

/** The compressor + full-volume output, made once. */
function output(ctx: AudioContext): AudioNode {
  if (out) return out;
  try {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.knee.value = 6;
    comp.ratio.value = 20;
    comp.attack.value = 0.001;
    comp.release.value = 0.15;
    const boost = ctx.createGain();
    boost.gain.value = 2.4; // make up what the compressor takes off
    // A soft limiter last: as loud as it goes without crackling (peaks stay just under full scale).
    const limit = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = (Math.tanh((i / 512 - 1) * 2) * 0.98) / Math.tanh(2);
    limit.curve = curve;
    comp.connect(boost).connect(limit).connect(ctx.destination);
    out = comp;
  } catch {
    out = ctx.destination;
  }
  return out;
}

/** Times the chime played on this device (for tests). */
let plays = 0;
export const chimePlays = () => plays;

/** The Android app's volume switch (the Tabla app on a tablet): full volume while it rings, then back. */
function setLoud(on: boolean): void {
  try {
    (window as unknown as { TablaAlarm?: { loud?: (on: boolean) => void } }).TablaAlarm?.loud?.(on);
  } catch {
    // not in the app: the device's own volume applies
  }
}

const STEP_S = 0.22;
const FADE_S = 0.9;
/** One ring: the four notes up, twice. */
const RING_S = 2 * NOTES.length * STEP_S + FADE_S;

/** Plays the bell once (the four notes up, twice: about 2.7 seconds). */
export function playChime(): void {
  plays++;
  const ctx = audioContext();
  if (!ctx) return;
  setLoud(true);
  setTimeout(() => setLoud(false), RING_S * 1000 + 300);
  try {
    const dest = output(ctx);
    [...NOTES, ...NOTES].forEach((f, i) => {
      const t = ctx.currentTime + 0.05 + i * STEP_S;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(CHIME_VOLUME, t + 0.01);
      g.gain.setValueAtTime(CHIME_VOLUME, t + 0.12); // hold, so it carries
      g.gain.exponentialRampToValueAtTime(0.0001, t + FADE_S); // then a bell's fade
      g.connect(dest);
      // A bright bell: the note as a triangle wave plus a quieter square an octave up, for bite.
      for (const [type, freq, level] of [['triangle', f, 1], ['square', f * 2, 0.25]] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        const lv = ctx.createGain();
        lv.gain.value = level;
        o.connect(lv).connect(g);
        o.start(t);
        o.stop(t + FADE_S + 0.05);
      }
    });
  } catch {
    // no sound: the banner still shows
  }
}

// ---------- ringing until someone taps "Got it" ----------

/** A short pause between rings, so it rings over and over without blurring into one tone. */
export const RING_GAP_MS = 1200;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Rings over and over until stopChime (does nothing if already ringing). */
export function startChime(): void {
  if (timer) return;
  const tick = () => {
    playChime();
    timer = setTimeout(tick, RING_S * 1000 + RING_GAP_MS);
  };
  tick();
}

export function stopChime(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  setLoud(false);
}
