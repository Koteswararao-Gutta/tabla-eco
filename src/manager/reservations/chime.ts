// The reservation reminder's chime: bell notes made in the browser (no sound file). Loud enough for the front
// staff to hear across the counter, but a pleasant bell, nothing like the kitchen's siren.

let audio: AudioContext | null = null;

function audioContext(): AudioContext | null {
  try {
    if (!audio) {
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

/** Peak loudness of each note (1 is the maximum). */
export const CHIME_VOLUME = 0.7;
/** E5, G#5, B5: a soft rising major chord, played one note after another. */
const NOTES = [659.25, 830.61, 987.77];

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

/** One ring: the three notes up, twice. */
const RING_S = 2 * NOTES.length * 0.3 + 1.6;

/** Plays the chime once (the three notes twice, about 3.5 seconds). */
export function playChime(): void {
  plays++;
  const ctx = audioContext();
  if (!ctx) return;
  setLoud(true);
  setTimeout(() => setLoud(false), RING_S * 1000 + 300);
  try {
    [...NOTES, ...NOTES].forEach((f, i) => {
      const t = ctx.currentTime + 0.05 + i * 0.3;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(CHIME_VOLUME, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6); // a bell's slow fade
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 1.65);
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
