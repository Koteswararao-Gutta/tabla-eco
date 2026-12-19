// Front app and manager app frame: the tabs. Owned by the foundation; each tab lives in its own folder.
// Front app (#/front, for front staff): Catering and Reservations. It also chimes 30 minutes before a reservation.
// Manager app (#/manager): everything in the front app (no chime), plus Screens and More (☰), which holds Staff.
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
        {/* Staff lives in ☰ More now; old Staff links still open it. */}
        {!front && <Route path="staff/*" element={<Navigate to={base + '/more/staff'} replace />} />}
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
            { to: base + '/reservations', label: 'Reservations' },
            { to: base + '/screens', label: 'Screens' },
            { to: base + '/more', label: '☰', name: 'More', narrow: true },
          ]}
        />
      )}
    </AppModeProvider>
  );
}
