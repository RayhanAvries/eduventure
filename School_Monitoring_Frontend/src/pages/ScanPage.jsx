import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import VenueScanPanel from '../components/venue/VenueScanPanel.jsx';
import { ShellIcon } from '../components/layout/AppShell.jsx';
import { goToSignIn } from '../utils/rolePaths.js';

/**
 * ScanPage (/scan) - halaman Scan Tiket yang berdiri sendiri, ramah HP.
 *
 * Scan QR tidak harus oleh pemilik wisata. Yang boleh membuka halaman ini:
 *   1. Pengelola wisata (pemilik atau pendamping) yang sedang masuk.
 *   2. Akun User (guru, fasilitator, atau akun lain) yang ditambahkan
 *      pemilik wisata sebagai "Petugas Scan" di menu Tim & Petugas Scan.
 * Petugas scan hanya mencatat kehadiran. Tidak menilai, tidak memberi badge.
 */
export default function ScanPage() {
  const [state, setState] = useState({ loading: true });
  const [venueId, setVenueId] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const v = await api.venueMe();
        if (v && v.authenticated !== false && v.venue) {
          if (alive) setState({ loading: false, mode: 'venue', venue: v.venue, name: v.manager?.name });
          return;
        }
      } catch (err) { /* bukan pengelola wisata */ }
      try {
        const me = await api.me();
        if (!me || !me.teacher) throw new Error('belum masuk');
        const data = await api.scanMyVenues();
        const venues = data.venues || [];
        if (!alive) return;
        setState({ loading: false, mode: 'officer', venues, name: me.teacher.name });
        if (venues.length === 1) setVenueId(venues[0].id);
      } catch (err) {
        if (err && err.status === 401) { goToSignIn(); return; }
        if (alive) setState({ loading: false, mode: 'none', error: err.message });
      }
    })();
    return () => { alive = false; };
  }, []);

  const officerScan = useCallback((payload) => api.scanAsOfficer(venueId, payload), [venueId]);

  const backHref = state.mode === 'venue' ? '/pengelola-wisata' : '/';
  const backLabel = state.mode === 'venue' ? 'Portal Wisata' : 'Beranda';
  const officerVenue = state.mode === 'officer' ? (state.venues || []).find((v) => v.id === venueId) : null;

  return (
    <div className="scan-page">
      <header className="scan-top">
        <a className="scan-back" href={backHref}>
          <ShellIcon name="chevronLeft" size={20} />
          <span>{backLabel}</span>
        </a>
        <div className="scan-top-title">
          <strong>Scan Tiket</strong>
          <span>
            {state.mode === 'venue' ? state.venue.name : null}
            {officerVenue ? officerVenue.name : null}
            {state.mode === 'officer' && !officerVenue ? 'Petugas scan' : null}
          </span>
        </div>
      </header>

      <main className="scan-main">
        {state.loading ? <div className="skeleton" style={{ height: 160 }} /> : null}

        {state.mode === 'none' ? (
          <section className="card">
            <h2 className="card-title">Belum bisa membuka Scan Tiket</h2>
            <p className="card-desc">{state.error || 'Masuk dulu dengan akun Anda.'}</p>
            <a className="btn btn-primary" href="/masuk?next=/scan" style={{ marginTop: 12 }}>Masuk</a>
          </section>
        ) : null}

        {state.mode === 'officer' && state.venues.length === 0 ? (
          <section className="card">
            <h2 className="card-title">Anda belum ditugaskan scan</h2>
            <p className="card-desc">
              Fasilitator otomatis bisa scan di wisata tempat sertifikatnya masih aktif. Jika bukan fasilitator,
              minta pengelola wisata menambahkan email akun Anda di menu <strong>Tim &amp; Petugas Scan</strong>.
            </p>
          </section>
        ) : null}

        {state.mode === 'officer' && state.venues.length > 1 ? (
          <section className="card scan-pick">
            <h2 className="card-title">Pilih wisata</h2>
            <p className="card-desc">Anda dipercaya scan di beberapa wisata. Pilih tempat Anda bertugas hari ini.</p>
            <div className="scan-pick-list">
              {state.venues.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={`scan-pick-item ${venueId === v.id ? 'is-active' : ''}`}
                  aria-pressed={venueId === v.id}
                  onClick={() => setVenueId(v.id)}
                >
                  <ShellIcon name="pin" />
                  <span><strong>{v.name}</strong><small>{v.city || v.code}</small></span>
                  <ShellIcon name="chevronRight" size={16} />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {state.mode === 'venue' ? (
          <VenueScanPanel
            onOpenRoster={(code) => window.location.assign(`/pengelola-wisata?tab=bookings&kunjungan=${encodeURIComponent(code)}`)}
          />
        ) : null}

        {state.mode === 'officer' && venueId ? (
          <VenueScanPanel key={venueId} scanFn={officerScan} title={`Scan di ${officerVenue ? officerVenue.name : 'wisata'}`} />
        ) : null}
      </main>
    </div>
  );
}
