// Front app only: 30 minutes before a reservation, a bell rings over and over and a big card covers the
// screen on every tab, so the front staff get the table ready. "Got it" stops it on every front device.
// The screen is kept awake while the front app is open, so it can ring. With the app closed, the phone
// alert (server, 30 minutes before) is what reaches them.
import { useEffect, useState } from 'react';
import { store, useNow } from '@shared/data';
import { timeLabel } from '../catering/orders';
import { useReservations, type Res } from './data';
import { chimeSoundOn, onChimeSound, startChime, stopChime, wakeChime } from './chime';
import { dueChimes, peopleText, untilText } from './reservations';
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
  useWakeLock();
  const list = useReservations();
  const now = useNow(15_000);
  const due = list ? dueChimes(list, now) : [];

  // Rings over and over, without stopping, until someone taps "Got it" (or marks them arrived).
  const ringing = due.length > 0;
  useEffect(() => {
    if (!ringing) return;
    startChime();
    return stopChime;
  }, [ringing]);

  if (due.length === 0) return null;
  const gotIt = () => {
    stopChime();
    due.forEach((r: Res) => store.updateDoc('reservations', r.id, { frontAckFor: r.dueAt, updatedAt: store.now() }).catch(() => {}));
  };
  return (
    <div className="r-remind" role="alertdialog" aria-label="Reservation coming up" data-testid="reservation-reminder">
      <div className="r-remind-in">
        <p className="r-remind-title">
          <span aria-hidden="true">🔔 </span>
          {due.length > 1 ? `${due.length} reservations coming up` : `Reservation ${untilText(due[0].dueAt, now)}`}
        </p>
        <ul className="r-remind-list">
          {due.map((r) => (
            <li key={r.id}>
              <b>{r.name}</b>
              <span>
                {peopleText(r.people)} · {timeLabel(r.dueAt)}
                {due.length > 1 && <span className="r-remind-when"> ({untilText(r.dueAt, now)})</span>}
              </span>
            </li>
          ))}
        </ul>
        <button type="button" className="t-btn accent block r-remind-btn" onClick={gotIt}>
          Got it
        </button>
      </div>
    </div>
  );
}

/** Keeps the screen on while the front app is open (where the browser allows it), so it can ring. */
function useWakeLock(): void {
  useEffect(() => {
    type Lock = { release: () => Promise<void> };
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
    if (!wl) return;
    let lock: Lock | null = null;
    let alive = true;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      wl.request('screen').then(
        (l) => {
          if (alive) lock = l;
          else l.release().catch(() => {});
        },
        () => {},
      );
    };
    take();
    document.addEventListener('visibilitychange', take); // the lock goes when the app is hidden; take it back
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', take);
      lock?.release().catch(() => {});
    };
  }, []);
}
