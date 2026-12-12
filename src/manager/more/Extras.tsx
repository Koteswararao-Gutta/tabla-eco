// More > Automatic extras: how much raita goes with biryani (and salan with dum biryani), chutneys with samosas, chilli dip with
// tikkis and mint chutney with dry items. New orders and estimates add the extras with these amounts; saved
// orders keep what they have until a dish in them changes. Which dishes get extras is fixed in the code.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveSingleton, store, useSingleton, type CateringExtras } from '@shared/data';
import { PageHeader } from '@shared/ui';
import { extraAmounts, MAX_EXTRA_OZ, STARTING_EXTRAS, type ExtraAmounts } from '../catering/extras';
import '../catering/catering.css';
import '../catering/estimates.css';

/** One amount box: where it lives in ExtraAmounts, and what it says. */
type Box = { key: string; label: string; get: (a: ExtraAmounts) => number };

const GROUPS: { title: string; note: string; boxes: Box[] }[] = [
  {
    title: 'Biryani: Raita (and Salan with dum)',
    note: 'Ounces. Every biryani gets raita; a dum biryani also gets the same amount of salan. 48 oz is a quarter tray.',
    boxes: [
      { key: 'biryani.quarter', label: 'Quarter tray of biryani', get: (a) => a.biryani.quarter },
      { key: 'biryani.half', label: 'Half tray of biryani', get: (a) => a.biryani.half },
      { key: 'biryani.threeQuarter', label: '3/4 tray of biryani', get: (a) => a.biryani.threeQuarter },
      { key: 'biryani.full', label: 'Full tray of biryani', get: (a) => a.biryani.full },
    ],
  },
  {
    title: 'Samosa: Mint and Tamarind Chutney',
    note: 'Ounces of each.',
    boxes: [
      { key: 'samosa', label: 'For every 2 Punjabi samosas', get: (a) => a.samosa },
      { key: 'miniSamosa', label: 'For every 4 mini samosas', get: (a) => a.miniSamosa },
      { key: 'onionSamosa', label: 'For every 6 onion samosas', get: (a) => a.onionSamosa },
    ],
  },
  {
    title: 'Beetroot tikki and croquettes: Chilli Dip',
    note: 'Ounces.',
    boxes: [{ key: 'tikki', label: 'For every 4 pieces', get: (a) => a.tikki }],
  },
  {
    title: '65s and kebabs: Mint Chutney',
    note: 'Ounces.',
    boxes: [
      { key: 'dry.quarter', label: 'Quarter tray', get: (a) => a.dry.quarter },
      { key: 'dry.half', label: 'Half tray', get: (a) => a.dry.half },
      { key: 'dry.full', label: 'Full tray', get: (a) => a.dry.full },
    ],
  },
];
const BOXES = GROUPS.flatMap((g) => g.boxes);

type Draft = Record<string, string>;

const toDraft = (a: ExtraAmounts): Draft => Object.fromEntries(BOXES.map((b) => [b.key, String(b.get(a))]));

/** A box's number, or NaN when it isn't one the app can use (empty, negative or too big). */
const num = (t: string) => {
  const v = t.trim() === '' ? NaN : Number(t.trim());
  return Number.isFinite(v) && v >= 0 && v <= MAX_EXTRA_OZ ? Math.round(v * 100) / 100 : NaN;
};

export default function Extras() {
  const saved = useSingleton('cateringExtras');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [start, setStart] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  // Waits for the saved amounts (undefined while loading); none saved yet starts from the built-in ones.
  useEffect(() => {
    if (saved === undefined || draft) return;
    const d = toDraft(extraAmounts(saved));
    setDraft(d);
    setStart(JSON.stringify(d));
  }, [saved, draft]);

  if (!draft) {
    return (
      <main className="t-page">
        <Link className="mo-back" to="/manager/more">‹ More</Link>
        <PageHeader title="Automatic extras" />
        <p className="t-sub">Loading…</p>
      </main>
    );
  }

  const dirty = JSON.stringify(draft) !== start;
  const anyBad = BOXES.some((b) => Number.isNaN(num(draft[b.key])));
  const starting = toDraft(STARTING_EXTRAS);
  const isStarting = BOXES.every((b) => num(draft[b.key]) === num(starting[b.key]));
  const edit = (next: Draft) => {
    setDraft(next);
    setState('idle');
  };

  const save = async () => {
    if (anyBad) return;
    setState('saving');
    const v = (k: string) => num(draft[k]);
    const value: CateringExtras = {
      biryani: { quarter: v('biryani.quarter'), half: v('biryani.half'), threeQuarter: v('biryani.threeQuarter'), full: v('biryani.full') },
      samosa: v('samosa'),
      miniSamosa: v('miniSamosa'),
      onionSamosa: v('onionSamosa'),
      tikki: v('tikki'),
      dry: { quarter: v('dry.quarter'), half: v('dry.half'), full: v('dry.full') },
      updatedAt: store.now(),
    };
    try {
      await saveSingleton('cateringExtras', value);
      setStart(JSON.stringify(draft));
      setState('saved');
    } catch {
      setState('failed');
    }
  };

  return (
    <main className="t-page" data-testid="extras-page">
      <Link className="mo-back" to="/manager/more">‹ More</Link>
      <PageHeader title="Automatic extras" sub="How much is added to new orders and estimates. Saved orders don't change." />

      <div className="t-stack">
        {GROUPS.map((g) => (
          <section key={g.title} className="t-stack">
            <span>
              <h2 className="mo-h2">{g.title}</h2>
              <span className="mo-note">{g.note}</span>
            </span>
            <ul className="e-prices">
              {g.boxes.map((b) => {
                const value = draft[b.key];
                return (
                  <li key={b.key} className="e-price-row">
                    <span className="e-price-name">
                      {b.label}
                      {num(value) !== num(starting[b.key]) && <small>Started at {starting[b.key]} oz</small>}
                    </span>
                    <span className="e-price-box">
                      <input
                        className="t-input"
                        inputMode="decimal"
                        aria-label={`${g.title}, ${b.label}, ounces`}
                        value={value}
                        aria-invalid={Number.isNaN(num(value))}
                        onChange={(e) => edit({ ...draft, [b.key]: e.target.value })}
                        data-testid={`extra-${b.key}`}
                      />
                      <span aria-hidden="true">oz</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        <div className="c-form-foot">
          {anyBad && <p className="c-err c-err-summary">Please fix the amounts marked in red (0 to {MAX_EXTRA_OZ} oz).</p>}
          {state === 'failed' && (
            <p className="c-err c-err-summary" role="alert">
              Could not save. Please try again.
            </p>
          )}
          <button className="t-btn primary block" disabled={state === 'saving' || anyBad || !dirty} onClick={save} data-testid="save-extras">
            {state === 'saving' ? 'Saving…' : state === 'saved' && !dirty ? '✓ Saved' : 'Save amounts'}
          </button>
          {!isStarting && (
            <button className="t-btn block" onClick={() => edit(starting)} data-testid="starting-extras">
              Back to the starting amounts
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
