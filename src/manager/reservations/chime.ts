// The reservation reminder's sound: made in the browser (no sound file). A warm ding-dong the front staff hear
// clearly, but calm, so customers don't take it for an alarm. Nothing like the kitchen's siren.

let audio: AudioContext | null = null;
/** Everything goes through this: a compressor and limiter keep the sound full and clear without crackling. */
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

/** A ring: notes ([start s, Hz]) and the overtones each note is made of ([times the note, level, fade s]).
 *  Warm, mid-range sounds: clear to the staff, but nothing like an alarm. */
type Sound = { notes: [number, number][]; ring: number; partials: [number, number, number][] };
export const SOUNDS: Record<'doorbell' | 'marimba', Sound> = {
  // Front-desk ding-dong: two warm bell notes, E5 then C5, with a bell's soft overtone.
  doorbell: { notes: [[0, 659.25], [0.55, 523.25]], ring: 2.2, partials: [[1, 1, 1.8], [2.76, 0.35, 0.6], [5.4, 0.12, 0.25]] },
  // Marimba: a short friendly tune, like a phone's gentle ringtone.
  marimba: { notes: [[0, 523.25], [0.18, 659.25], [0.36, 783.99], [0.72, 659.25], [0.9, 783.99], [1.08, 1046.5]], ring: 2.0, partials: [[1, 1, 0.7], [4, 0.3, 0.12], [9.9, 0.08, 0.04]] },
};
/** The sound the front app plays (the owner's pick). */
export const SOUND: Sound = SOUNDS.doorbell;

/** The compressor + limiter output, made once. */
function output(ctx: AudioContext): AudioNode {
  if (out) return out;
  try {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 8;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const boost = ctx.createGain();
    boost.gain.value = 1.8; // make up what the compressor takes off
    // A soft limiter last: clear and full without crackling (peaks stay just under full scale).
    const limit = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = (Math.tanh((i / 512 - 1) * 1.5) * 0.95) / Math.tanh(1.5);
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

/** One ring, in seconds. */
const RING_S = SOUND.ring;

/** Plays the sound once. */
export function playChime(): void {
  plays++;
  const ctx = audioContext();
  if (!ctx) return;
  setLoud(true);
  setTimeout(() => setLoud(false), RING_S * 1000 + 300);
  try {
    const dest = output(ctx);
    const t0 = ctx.currentTime + 0.05;
    for (const [at, f] of SOUND.notes) {
      for (const [mul, level, fade] of SOUND.partials) {
        const t = t0 + at;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * mul;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(level, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + fade + 0.02);
      }
    }
  } catch {
    // no sound: the card still shows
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
