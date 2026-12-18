// The reservations both apps load: the last 2 weeks (for "Past") and everything ahead.
import { useState } from 'react';
import { store, useCollection, type Reservation, type WithId } from '@shared/data';
import { dayStart } from '../catering/orders';

export type Res = WithId<Reservation>;

/** Live reservations from 14 days ago to a year ahead. `null` while loading. */
export function useReservations(): Res[] | null {
  // Taken once, so the list doesn't listen again every minute (a screen left open keeps a few more days).
  const [range] = useState(() => {
    const now = store.now();
    return { dueFrom: dayStart(now, -14), dueTo: dayStart(now, 400) };
  });
  return useCollection('reservations', range);
}
