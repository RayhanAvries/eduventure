import { useEffect, useRef } from 'react';

const REFRESH_MS = 6000;

/** Pakai data lama bila isinya sama, agar tampilan tidak dirender ulang. */
export function keepIfSame(prev, next) {
  return prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
}

/**
 * Baca ulang data secara berkala (dan saat halaman dibuka lagi) tanpa memuat
 * ulang tampilan. Dipakai agar badge dari fasilitator langsung muncul.
 * Pemuatan pertama tetap tugas halaman; kegagalan di sini dicoba lagi nanti.
 */
export default function useLiveRefresh(fetcher, onData, deps, enabled = true) {
  const latest = useRef({ fetcher, onData });
  latest.current = { fetcher, onData };

  useEffect(() => {
    if (!enabled) return undefined;
    const ctrl = new AbortController();
    let busy = false;
    const refresh = () => {
      if (document.hidden || busy) return;
      busy = true;
      latest.current.fetcher(ctrl.signal)
        .then((data) => { if (!ctrl.signal.aborted) latest.current.onData(data); })
        .catch(() => {})
        .finally(() => { busy = false; });
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);
}
