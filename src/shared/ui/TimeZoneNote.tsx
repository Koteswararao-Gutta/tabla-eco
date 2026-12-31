// A tiny corner note on a TV that isn't on Arizona time, because the Android app's nightly reload and
// updates (4 AM) use the TV's own clock. Other screens need no note: the app always uses Arizona time.
import { useEffect, useState } from 'react';
import { deviceZoneIsWrong } from '../clock/timezone';

const MESSAGE = "Time zone isn't Arizona. Set it to Arizona (Phoenix) in this device's settings.";

function useHash(): string {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function TimeZoneNote() {
  const [wrong, setWrong] = useState(() => deviceZoneIsWrong());
  const tv = useHash().startsWith('#/tv/');
  useEffect(() => {
    // Other zones change with daylight saving, so look again every hour.
    const t = setInterval(() => setWrong(deviceZoneIsWrong()), 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);
  if (!wrong || !tv) return null;
  return (
    <div className="t-tz-tv" role="status" data-testid="tz-note">
      {MESSAGE}
    </div>
  );
}
