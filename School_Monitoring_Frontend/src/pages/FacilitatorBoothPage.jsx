import React, { useEffect, useState } from 'react';
import api from '../api/client.js';
import BoothLauncher from '../components/booth/BoothLauncher.jsx';
import { navigate } from '../utils/navigate.js';
import '../styles/facilitator.css';
import '../styles/booth.css';

/**
 * Photobooth fasilitator:
 *   /fasilitator/photobooth                      pilih kunjungan
 *   /fasilitator/photobooth/wisata/:id           buka photobooth kunjungan wisata
 *   /fasilitator/photobooth/school-visit/:id     buka photobooth School Visit
 */
const SLUG = { wisata: 'ticket_visit', 'school-visit': 'school_visit' };
const SLUG_OF = { ticket_visit: 'wisata', school_visit: 'school-visit' };

export default function FacilitatorBoothPage() {
  const match = window.location.pathname.match(/^\/fasilitator\/photobooth\/(wisata|school-visit)\/(\d+)/);
  const type = match ? SLUG[match[1]] : '';
  const id = match ? Number(match[2]) : 0;
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    api.facilitatorAssessList(ctrl.signal)
      .then((d) => setSessions(d.sessions || []))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, []);

  const current = (sessions || []).find((s) => s.sourceType === type && Number(s.sourceId) === id);

  if (type) {
    return (
      <main className="fx-page fb-page">
        <a className="fb-back" href="/fasilitator/photobooth">&larr; Pilih kunjungan lain</a>
        {current ? <h1 className="fb-title">{current.title}</h1> : null}
        <BoothLauncher inline create={() => api.facilitatorBooth(type, id)} />
      </main>
    );
  }

  return (
    <main className="fx-page fb-page">
      <h1 className="fb-title bl-title"><img src="/photobooth-icon.svg" alt="" width="44" height="44" />Photobooth</h1>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {sessions === null && !error ? <section className="fx-card"><div className="skeleton" /></section> : null}
      {sessions && !sessions.length ? (
        <div className="fx-empty">
          <strong>Belum ada kunjungan</strong>
          <a className="btn btn-primary" href="/fasilitator" style={{ marginTop: 10 }}>Ke Beranda</a>
        </div>
      ) : null}
      {sessions && sessions.length ? (
        <div className="fb-sessions">
          {sessions.map((s) => (
            <button
              key={`${s.sourceType}-${s.sourceId}`}
              type="button"
              className={`fb-session ${s.isToday ? 'is-today' : ''}`}
              onClick={() => navigate(`/fasilitator/photobooth/${SLUG_OF[s.sourceType]}/${s.sourceId}`)}
            >
              <span className="fb-session-top">
                <span className={`fx-tag ${s.sourceType === 'school_visit' ? 'is-sv' : ''}`}>{s.kind}</span>
                {s.isToday ? <span className="fa-today">Hari ini</span> : null}
              </span>
              <strong>{s.title}</strong>
              <span className="fx-muted">{s.place}</span>
              <span className="fb-session-foot">{s.childCount} anak</span>
            </button>
          ))}
        </div>
      ) : null}
    </main>
  );
}
