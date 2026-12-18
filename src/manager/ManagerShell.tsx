// Front app and manager app frame: the tabs. Owned by the foundation; each tab lives in its own folder.
// Front app (#/front, for front staff): Catering and Reservations. It also chimes 30 minutes before a reservation.
// Manager app (#/manager): everything in the front app (no chime), plus Screens, Staff and More (☰).
import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { OfflineBanner, TabBar } from '@shared/ui';
import Catering from './catering';
import { AppModeProvider, type AppMode } from './mode';
import { LazyScreen } from '../LazyScreen';
import { ReservationChime } from './reservations/Chime';

// Catering is the first tab, so it comes with the app; the others load when first opened.
const Reservations = lazy(() => import('./reservations'));
const Screens = lazy(() => import('./screens'));
const Staff = lazy(() => import('./staff'));
const More = lazy(() => import('./more'));

export default function ManagerShell({ mode = 'manager' }: { mode?: AppMode }) {
  const base = '/' + mode;
  const front = mode === 'front';
  return (
    <AppModeProvider value={mode}>
      <Routes>
        <Route index element={<Navigate to="catering" replace />} />
        {!front && <Route path="screens/*" element={<LazyScreen fallback={null}><Screens /></LazyScreen>} />}
        <Route path="catering/*" element={<Catering />} />
        <Route path="reservations/*" element={<LazyScreen fallback={null}><Reservations /></LazyScreen>} />
        {!front && <Route path="staff/*" element={<LazyScreen fallback={null}><Staff /></LazyScreen>} />}
        {!front && <Route path="more/*" element={<LazyScreen fallback={null}><More /></LazyScreen>} />}
        <Route path="*" element={<Navigate to={base + '/catering'} replace />} />
      </Routes>
      <OfflineBanner />
      {/* Only the front staff hear the reservation chime; the manager app stays quiet. */}
      {front && <ReservationChime />}
      {front ? (
        <TabBar
          tabs={[
            { to: base + '/catering', label: 'Catering' },
            { to: base + '/reservations', label: 'Reservations' },
          ]}
        />
      ) : (
        <TabBar
          tabs={[
            { to: base + '/catering', label: 'Catering' },
            { to: base + '/reservations', label: 'Bookings', name: 'Reservations' },
            { to: base + '/screens', label: 'Screens' },
            { to: base + '/staff', label: 'Staff' },
            { to: base + '/more', label: '☰', name: 'More', narrow: true },
          ]}
        />
      )}
    </AppModeProvider>
  );
}
