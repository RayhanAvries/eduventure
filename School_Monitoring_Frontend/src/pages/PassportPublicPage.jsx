import React, { useEffect, useState } from 'react';
import api from '../api/client.js';
import JourneyBook from '../components/journey/JourneyBook.jsx';
import useLiveRefresh, { keepIfSame } from '../hooks/useLiveRefresh.js';

/**
 * PassportPublicPage - halaman saat QR Eduventure Journey Digital dipindai (/eduventure-journey/:token).
 * Menampilkan Eduventure Journey Digital anak.
 * Tanpa login. Nama anak disingkat dan kelas tidak ditampilkan.
 */
export default function PassportPublicPage({ brand, token }) {
  const [passport, setPassport] = useState(null);
  const [lembar, setLembar] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api.publicPassport(token, ctrl.signal)
      .then((d) => { setPassport(d.passport); setLembar(d.lembar || null); })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [token]);
  useLiveRefresh(
    (signal) => api.publicPassport(token, signal),
    (d) => { setPassport((prev) => keepIfSame(prev, d.passport)); setLembar((prev) => keepIfSame(prev, d.lembar || null)); },
    [token],
  );

  useEffect(() => {
    document.body.setAttribute('data-role', 'ortu');
    if (passport) document.title = `Eduventure Journey Digital ${passport.holder.firstName}`;
  }, [passport]);

  return (
    <div className="pp-public">
      <header className="pp-public-head">
        <strong>{brand && brand.productName ? brand.productName : 'Kidversa Adventure'}</strong>
        <span>Eduventure Journey Digital</span>
      </header>
      <main className="pp-public-main">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {!passport && !error ? <div className="card"><div className="skeleton" style={{ height: 360 }} /></div> : null}
        {passport ? (
          <>
            <div className="pp-public-title">
              <h1>{passport.holder.name}</h1>
              <p>
                {passport.holder.schoolName ? `${passport.holder.schoolName} · ` : ''}
                {lembar ? `${lembar.stats.venues} wisata · ${lembar.stats.missionBadges} badge misi · ${lembar.stats.programBadges} badge wisata` : `${passport.stats.destinations} destinasi`}
              </p>
            </div>
            <section className="card">
              {lembar ? <JourneyBook book={lembar} shareUrl={window.location.href} /> : null}
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
