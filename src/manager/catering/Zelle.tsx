import { useEffect, useRef, useState } from 'react';
import qrUrl from './zelle-qr.jpeg';

/**
 * The restaurant's Zelle QR code, full-screen, for a customer to scan at the counter. The picture is
 * the bank's own picture with only the empty white edges trimmed (nothing redrawn or drawn over it), so it scans.
 * Front and manager apps only: payments never reach the kitchen.
 */
export function ZelleButton() {
  const [open, setOpen] = useState(false);
  // Fetch the picture once the page opens, so the service worker keeps it and it opens offline too.
  useEffect(() => {
    new Image().src = qrUrl;
  }, []);
  return (
    <>
      <button type="button" className="t-btn c-zelle-btn" aria-label="Zelle QR code" title="Zelle QR code" onClick={() => setOpen(true)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2" />
          <rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2" />
          <rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2" />
          <path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 20.5h1M20.5 14v1" />
        </svg>
      </button>
      {open && <ZelleScreen onClose={() => setOpen(false)} />}
    </>
  );
}

function ZelleScreen({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  return (
    <div className="c-zelle" role="dialog" aria-modal="true" aria-label="Zelle QR code">
      <img className="c-zelle-img" src={qrUrl} alt="Zelle QR code to pay Tabla" draggable={false} />
      <button ref={close} type="button" className="t-btn c-zelle-close" onClick={onClose}>
        Close
      </button>
    </div>
  );
}
