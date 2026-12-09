// Screens > + > Make a poster: a special (one dish, or anything typed) or a menu board (a Toast menu group),
// previewed as both TVs, then saved as a normal picture pair. Plus the "Menu changed" bar that makes boards again.
import { useEffect, useMemo, useRef, useState } from 'react';
import { newId, restartLoop, store, useCollection, useDoc, useNow, type ScreenId, type Slot, type Transition, type WithId } from '@shared/data';
import { Field, Segmented, Sheet } from '@shared/ui';
import { fromLocalInput, insertOrder, parseSeconds, screenName } from '../logic';
import { PictureInput } from '../parts';
import { autoLayout, boardItems, cleanName, pairFor, partsFor, priceText, searchMenu, type MenuGroup } from './logic';
import { boardPair, menuPhoto, savePair, specialPair, type Pair } from './make';
import { boardStatus, findBoards, undoable, undoBoard, updateBoard, type Board } from './boards';
import { loadImage, type Img } from './render';
import './poster.css';

type S = WithId<Slot>;
type Kind = 'special' | 'board';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'special', label: 'Special' },
  { value: 'board', label: 'Menu board' },
];

export function PosterSheet({ tv, sorted, after, onClose, onBack }: { tv: ScreenId; sorted: S[]; after: number; onClose: () => void; onBack: () => void }) {
  const menu = useDoc('toastMenu', 'current');
  const groups = useMemo(() => (menu?.groups ?? []).filter((g) => boardItems(g).length > 0), [menu]);
  const pair = pairFor(tv);
  const [kind, setKind] = useState<Kind>('special');

  // Special
  const [q, setQ] = useState('');
  const [dishId, setDishId] = useState<string | null>(null);
  const [top, setTop] = useState('Weekend special');
  const [name, setName] = useState('');
  const [line, setLine] = useState('');
  const [price, setPrice] = useState('');
  const [when, setWhen] = useState('');
  const [ends, setEnds] = useState('');
  const [photo, setPhoto] = useState<Img | null>(null);
  const [photoNote, setPhotoNote] = useState('');

  // Board
  const [groupId, setGroupId] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');

  const [seconds, setSeconds] = useState('15');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Pair | null>(null);
  const leftBox = useRef<HTMLDivElement>(null);
  const rightBox = useRef<HTMLDivElement>(null);

  const group = groups.find((g) => g.id === groupId) ?? null;
  const parts = group ? partsFor(boardItems(group).length) : 1;
  const layout = useMemo(() => (group ? autoLayout(group, parts) : null), [group, parts]);
  const [boardId] = useState(newId);
  const hits = useMemo(() => (q.trim() ? searchMenu(menu, q, 8) : []), [menu, q]);

  const pickDish = (id: string) => {
    const item = (menu?.groups ?? []).flatMap((g) => g.items ?? []).find((i) => i.id === id);
    if (!item) return;
    setDishId(id);
    setQ('');
    setName(cleanName(item.name));
    setLine(item.description?.trim() ?? '');
    setPrice(priceText(item.price));
    setPhoto(null);
    if ((item as { image?: string | null }).image) {
      setPhotoNote('Getting the menu photo…');
      void menuPhoto(id).then((img) => {
        setPhoto((cur) => cur ?? img);
        setPhotoNote(img ? '' : 'The menu photo could not be loaded. You can choose your own.');
      });
    } else setPhotoNote('This dish has no menu photo. You can choose your own.');
  };

  const pickGroup = (g: MenuGroup | null) => {
    setGroupId(g?.id ?? '');
    setTitle(g ? cleanName(g.name) : '');
    if (g) setSeconds((s) => (s === '15' ? '20' : s));
  };

  const ownPhoto = async (f: File) => {
    try {
      setPhoto(await loadImage(f));
      setPhotoNote('');
    } catch {
      setPhotoNote("That file isn't a photo that can be used. Choose a JPG or PNG.");
    }
  };

  const special = { top: top.trim(), name: name.trim(), line: line.trim(), price: price.trim(), when: when.trim(), photo };
  const ready = kind === 'special' ? !!special.name : !!group && !!title.trim();

  // Draw the preview a moment after the last change (part 1 of a long board).
  useEffect(() => {
    if (!ready) {
      setPreview(null);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const p = kind === 'special' ? await specialPair(special) : await boardPair(group!, { title: title.trim(), note: note.trim(), part: 0, layout: layout!, boardId });
        if (live) setPreview(p);
      } catch {
        if (live) setPreview(null);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, kind, special.top, special.name, special.line, special.price, special.when, photo, group, title, note, parts]);

  useEffect(() => {
    for (const [box, c] of [[leftBox.current, preview?.left], [rightBox.current, preview?.right]] as const) {
      if (!box) continue;
      box.replaceChildren();
      if (c) box.appendChild(c);
    }
  }, [preview]);

  const secs = parseSeconds(seconds);
  const save = async () => {
    if (busy) return;
    if (!ready) return setError(kind === 'special' ? 'Type a name for the poster first.' : 'Choose a menu category first.');
    if (secs == null) return setError('Seconds must be a whole number from 1 to 3600.');
    const endsAt = kind === 'special' && ends ? fromLocalInput(ends) : null;
    if (kind === 'special' && ends && endsAt == null) return setError('That end date is not a valid date.');
    if (endsAt != null && endsAt <= store.now()) return setError('That end date has already passed, so the poster would never show.');
    setBusy(true);
    setError('');
    try {
      const made: S[] = [];
      const count = kind === 'special' ? 1 : parts;
      for (let part = 0; part < count; part++) {
        const p = kind === 'special' ? await specialPair(special) : await boardPair(group!, { title: title.trim(), note: note.trim(), part, layout: layout!, boardId });
        const ids = await savePair(p, kind === 'special' ? special.name : title.trim() + (count > 1 ? ` ${part + 1}` : ''));
        const list = [...sorted, ...made].sort((a, b) => a.order - b.order);
        const at = made.length ? list.findIndex((s) => s.id === made[made.length - 1].id) : after;
        const id = newId();
        const transition: Transition = 'fade';
        const slot: Slot = { id, order: insertOrder(list, at), seconds: secs, transition, kind: kind === 'special' ? 'special' : 'menu', pictures: { [pair.left]: ids.left, [pair.right]: ids.right }, endsAt };
        await store.setDoc('slots', id, slot);
        made.push({ ...slot, id });
      }
      await restartLoop(made[0].id);
      onClose();
    } catch (e) {
      setError(e instanceof Error && /internet|online/i.test(e.message) ? e.message : 'The poster could not be saved. Check the internet and try again.');
      setBusy(false);
    }
  };

  return (
    <Sheet open title="Make a poster" onClose={onClose}>
      <div className="t-field" role="group" aria-label="Poster type">
        <span>Type</span>
        <Segmented label="Poster type" value={kind} options={KINDS} onChange={(k) => { setKind(k); setError(''); }} />
      </div>

      {kind === 'special' ? (
        <>
          <Field label="Dish from the menu (optional)">
            <input className="t-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={dishId ? 'Search for another dish' : 'Search, e.g. goat biryani'} data-testid="poster-search" />
          </Field>
          {hits.length > 0 && (
            <ul className="po-hits" data-testid="poster-hits">
              {hits.map((i) => (
                <li key={i.id}>
                  <button type="button" className="po-hit" onClick={() => pickDish(i.id)}>
                    <span>{cleanName(i.name)}</span>
                    <small>{[priceText(i.price), i.soldOut ? 'Sold out' : ''].filter(Boolean).join(' · ') || i.group}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Field label="Top line">
            <input className="t-input" value={top} onChange={(e) => setTop(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Name">
            <input className="t-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} data-testid="poster-name" />
          </Field>
          <Field label="Short line (optional)">
            <input className="t-input" value={line} onChange={(e) => setLine(e.target.value)} maxLength={140} placeholder="Served with raita and salan" />
          </Field>
          <div className="t-grid2">
            <Field label="Price (optional)">
              <input className="t-input" value={price} onChange={(e) => setPrice(e.target.value)} maxLength={14} placeholder="$18.99" />
            </Field>
            <Field label="When (optional)">
              <input className="t-input" value={when} onChange={(e) => setWhen(e.target.value)} maxLength={40} placeholder="Sat & Sun only" />
            </Field>
          </div>
          <div className="t-grid2">
            <PictureInput label={photo ? 'Change photo' : 'My photo'} onFile={ownPhoto} className="t-btn" testId="poster-photo" />
            <button type="button" className="t-btn" onClick={() => { setPhoto(null); setPhotoNote(''); }} disabled={!photo}>No photo</button>
          </div>
          {photoNote && <p className="sc-hint" data-testid="poster-photo-note">{photoNote}</p>}
        </>
      ) : (
        <>
          {menu === undefined ? (
            <p className="sc-hint">Loading the menu…</p>
          ) : !groups.length ? (
            <p className="sc-warn">The menu from Toast isn't here yet. The kitchen tablet reads it every hour.</p>
          ) : (
            <Field label="Menu category">
              <select className="t-input" value={groupId} onChange={(e) => pickGroup(groups.find((g) => g.id === e.target.value) ?? null)} data-testid="poster-group">
                <option value="">Choose…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{`${cleanName(g.name)} (${boardItems(g).length})`}</option>
                ))}
              </select>
            </Field>
          )}
          {group && (
            <>
              <Field label="Title">
                <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} data-testid="poster-title" />
              </Field>
              <Field label="Note on the right TV (optional)">
                <input className="t-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder="Every biryani comes with raita and salan" />
              </Field>
              <p className="sc-hint" data-testid="poster-board-line">
                {boardItems(group).length} dishes, split across {screenName(pair.left)} and {screenName(pair.right)}. Sold-out dishes show greyed out. When Toast changes, the board updates by itself.
                {parts > 1 ? ` That's too many for one picture, so it makes ${parts} pictures in a row.` : ''}
              </p>
            </>
          )}
        </>
      )}

      {ready && (
        <div className="po-preview" data-testid="poster-preview">
          <div className="po-tv">
            <div className="po-canvas" ref={leftBox} />
            <small>{screenName(pair.left)} (left)</small>
          </div>
          <div className="po-tv">
            <div className="po-canvas" ref={rightBox} />
            <small>{screenName(pair.right)} (right)</small>
          </div>
        </div>
      )}

      <Field label="Seconds on screen">
        <input className="t-input sc-seconds" inputMode="numeric" value={seconds} onChange={(e) => setSeconds(e.target.value)} aria-invalid={secs == null} />
      </Field>
      {kind === 'special' && (
        <Field label="Stop showing after (optional)">
          <input className="t-input sc-when" type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} />
        </Field>
      )}
      <p className="sc-hint">Saved as a normal picture on both TVs. You can change or remove it like any other picture.</p>
      {error && <p className="sc-error" role="alert">{error}</p>}
      <div className="sc-end">
        <button className="t-btn block primary" onClick={save} disabled={busy || !ready} data-testid="poster-save">{busy ? 'Saving…' : 'Add to TVs'}</button>
        <button className="t-btn block ghost" onClick={onBack}>Back</button>
      </div>
    </Sheet>
  );
}

/** On a menu TV page: boards that changed by themselves (with Undo), and boards that couldn't update by themselves
 *  or haven't yet (with Update). */
export function MenuChangedBar() {
  const menu = useDoc('toastMenu', 'current');
  const slots = useCollection('slots');
  const pictures = useCollection('pictures');
  const now = useNow(60_000);
  const boards = useMemo(() => (slots && pictures ? findBoards(slots, pictures, menu) : []), [slots, pictures, menu]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (!slots || !pictures) return null;
  // Waiting for the kitchen tablet: only after 2 hours is a board that hasn't updated worth a tap.
  const late = typeof menu?.changedAt === 'number' && now - menu.changedAt > 2 * 60 * 60_000;
  const stuck = boards.filter((b) => {
    const s = boardStatus(b);
    return s === 'failed' || ((s === 'redraw' || s === 'relayout') && late);
  });
  const undo = boards.filter((b) => boardStatus(b) !== 'failed' && undoable(b, now));
  if (!stuck.length && !undo.length) return null;
  const act = async (b: Board, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(b.id);
    setError('');
    try {
      await fn();
    } catch {
      setError('Could not save. Check the internet and try again.');
    }
    setBusy(null);
  };
  const name = (b: Board) => b.info.title || b.group?.name || 'Menu board';
  return (
    <>
      {undo.map((b) => (
        <div key={'u' + b.id} className="po-changed po-undo" role="status" data-testid="board-undo">
          <span>{name(b)} menu board was updated by itself (new or removed dishes on Toast).</span>
          <button className="t-btn" onClick={() => act(b, () => undoBoard(b, pictures))} disabled={!!busy}>{busy === b.id ? 'Undoing…' : 'Undo'}</button>
        </div>
      ))}
      {stuck.map((b) => (
        <div key={'s' + b.id} className="po-changed" role="status" data-testid="menu-changed">
          <span>
            {boardStatus(b) === 'failed' ? `${name(b)}: the menu changed on Toast, but the new board didn't look right, so the old one stays.` : `${name(b)}: the menu changed on Toast and the board isn't updated yet.`}
          </span>
          <button className="t-btn accent" onClick={() => act(b, () => updateBoard(b, slots, { manual: true }))} disabled={!!busy}>{busy === b.id ? 'Updating…' : 'Update'}</button>
        </div>
      ))}
      {error && <p className="sc-error" role="alert">{error}</p>}
    </>
  );
}
