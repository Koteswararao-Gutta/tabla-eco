// Front app only: 30 minutes before a reservation, a soft chime and a banner at the top of every tab,
// so the front staff get the table ready. "Got it" stops it on every front device.
import { useEffect, useRef, useState } from 'react';
import { store, useNow } from '@shared/data';
import { timeLabel } from '../catering/orders';
import { useReservations, type Res } from './data';
import { chimeSoundOn, onChimeSound, playChime, wakeChime } from './chime';
import { CHIME_EVERY_MS, dueChimes, peopleText, untilText } from './reservations';
import './reservations.css';

/** Sound is on (the browser lets the chime play). Off until the screen is touched once. */
export function useChimeSound(): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const check = () => setOn(chimeSoundOn());
    const off = onChimeSound(check);
    check();
    return off;
  }, []);
  return on;
}

export function ReservationChime() {
  // Any tap anywhere lets the browser play the chime from then on.
  useEffect(() => {
    window.addEventListener('pointerdown', wakeChime, true);
    window.addEventListener('keydown', wakeChime, true);
    return () => {
      window.removeEventListener('pointerdown', wakeChime, true);
      window.removeEventListener('keydown', wakeChime, true);
    };
  }, []);
  const list = useReservations();
  const now = useNow(15_000);
  const due = list ? dueChimes(list, now) : [];
  const key = due.map((r) => r.id + ':' + r.dueAt).join(',');

  // Chime when a reminder comes up (or another joins it), then again every few minutes until "Got it".
  const last = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  useEffect(() => {
    if (!key) {
      last.current = { key: '', at: 0 };
      return;
    }
    const added = key.split(',').some((k) => !last.current.key.split(',').includes(k));
    if (added || now - last.current.at >= CHIME_EVERY_MS) {
      playChime();
      last.current = { key, at: now };
    } else last.current.key = key;
  }, [key, now]);

  if (due.length === 0) return null;
  const gotIt = () => due.forEach((r: Res) => store.updateDoc('reservations', r.id, { frontAckFor: r.dueAt, updatedAt: store.now() }).catch(() => {}));
  return (
    <div className="r-remind" role="alert" data-testid="reservation-reminder">
      <div className="r-remind-in">
        <span className="r-bell" aria-hidden="true">🔔</span>
        <ul className="r-remind-list">
          {due.map((r) => (
            <li key={r.id}>
              <b>{r.name}</b>, {peopleText(r.people)}, {timeLabel(r.dueAt)} <span className="r-remind-when">({untilText(r.dueAt, now)})</span>
            </li>
          ))}
        </ul>
        <button type="button" className="t-btn accent r-remind-btn" onClick={gotIt}>
          Got it
        </button>
      </div>
    </div>
  );
}
