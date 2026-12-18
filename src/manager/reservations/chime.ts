// The reservation reminder's soft chime: three gentle bell notes, made in the browser (no sound file).
// Quiet on purpose, and nothing like the kitchen's siren, so guests at the counter barely notice it.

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
export const CHIME_VOLUME = 0.22;
/** E5, G#5, B5: a soft rising major chord, played one note after another. */
const NOTES = [659.25, 830.61, 987.77];

/** Times the chime played on this device (for tests). */
let plays = 0;
export const chimePlays = () => plays;

/** Plays the chime once. */
export function playChime(): void {
  plays++;
  const ctx = audioContext();
  if (!ctx) return;
  try {
    NOTES.forEach((f, i) => {
      const t = ctx.currentTime + 0.05 + i * 0.28;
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
