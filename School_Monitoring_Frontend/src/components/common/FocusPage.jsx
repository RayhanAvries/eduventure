import React, { useCallback, useEffect, useState } from 'react';

/**
 * Halaman fokus untuk pembayaran dan proses sejenis: menggantikan isi halaman,
 * hanya ada tombol Kembali dan prosesnya. Tombol kembali ponsel juga berfungsi.
 */
let openHref = '';

/** Dipakai App: tombol kembali yang hanya menutup halaman fokus tidak memuat ulang halaman. */
export const isFocusPop = () => Boolean(openHref) && openHref === window.location.href;

export function useFocusPage() {
  const [value, setValue] = useState(null);

  useEffect(() => {
    if (value === null) return undefined;
    openHref = window.location.href;
    const onPop = () => setValue(null);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      openHref = '';
    };
  }, [value]);

  const open = useCallback((next = true) => {
    window.history.pushState({ focusPage: true }, '', window.location.href);
    setValue(next);
    window.scrollTo(0, 0);
  }, []);
  const close = useCallback(() => window.history.back(), []);

  return [value, open, close];
}

export default function FocusPage({ title, onBack, children }) {
  return (
    <div className="focus-page">
      <button type="button" className="focus-back no-print" onClick={onBack}>&larr; Kembali</button>
      <h1>{title}</h1>
      {children}
    </div>
  );
}
