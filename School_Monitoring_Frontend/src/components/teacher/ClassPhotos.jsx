import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import useLiveRefresh, { keepIfSame } from '../../hooks/useLiveRefresh.js';

/** Foto photobooth School Visit & wisata untuk guru; muncul otomatis, diunduh sebagai ZIP. */
export default function ClassPhotos() {
  const [visits, setVisits] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api.classPhotos().then((data) => { if (alive) setVisits(data.visits || []); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  useLiveRefresh(() => api.classPhotos(), (data) => setVisits((prev) => keepIfSame(prev, data.visits || [])), []);

  if (!visits.length) return null;

  async function download(visit) {
    setBusy(`${visit.type}-${visit.id}`);
    setError('');
    try {
      await api.classPhotosZip(visit.type, visit.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">Foto Kegiatan</h2>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <ul className="cph-list">
        {visits.map((v) => (
          <li key={`${v.type}-${v.id}`}>
            <div>
              <strong>{v.title}</strong>
              <small>
                {v.date ? new Date(`${String(v.date).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                {' · '}{v.count} foto
              </small>
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => download(v)}>
              {busy === `${v.type}-${v.id}` ? 'Menyiapkan...' : 'Unduh ZIP'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
