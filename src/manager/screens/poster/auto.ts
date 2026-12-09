// Runs the menu board updates on the device that keeps the app open all day (the kitchen tablet).
import { useEffect, useRef } from 'react';
import { store, useCollection, useDoc } from '@shared/data';
import { boardStatus, cleanUpBoards, findBoards, updateBoard } from './boards';

/** Waits this long after a change, so several changes in a row become one update. */
const SETTLE_MS = 60_000;
/** After a board couldn't be saved (no internet, ...), try it again after this long. */
const RETRY_MS = 30 * 60_000;

let running = false;
const lastTry = new Map<string, number>();

/** Keeps the menu boards on the TVs up to date with the Toast menu. Use once, on the kitchen tablet. */
export function useBoardAutoUpdate(): void {
  const menu = useDoc('toastMenu', 'current');
  const slots = useCollection('slots');
  const pictures = useCollection('pictures');
  const latest = useRef({ menu, slots, pictures });
  latest.current = { menu, slots, pictures };

  const due = !!menu && !!slots && !!pictures && findBoards(slots, pictures, menu).some((b) => {
    const s = boardStatus(b);
    return s === 'redraw' || s === 'relayout';
  });

  useEffect(() => {
    if (!due) return;
    const t = setTimeout(() => void run(), SETTLE_MS);
    return () => clearTimeout(t);
    // Restarted on every change of the data, so it runs once things are quiet.
  }, [due, menu, slots, pictures]);

  const run = async () => {
    const { menu: m, slots: s, pictures: p } = latest.current;
    if (running || !m || !s || !p) return;
    running = true;
    try {
      for (const b of findBoards(s, p, m)) {
        const status = boardStatus(b);
        if (status !== 'redraw' && status !== 'relayout') continue;
        const key = `${b.id}:${status}:${b.info.menuKey}`;
        if (store.now() - (lastTry.get(key) ?? 0) < RETRY_MS) continue;
        lastTry.set(key, store.now());
        try {
          await updateBoard(b, s);
        } catch (e) {
          console.warn('menu board update', e);
        }
      }
      const fresh = latest.current;
      if (fresh.slots && fresh.pictures) await cleanUpBoards(fresh.slots, fresh.pictures, store.now());
    } finally {
      running = false;
    }
  };
}
