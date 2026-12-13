import React, { useCallback, useEffect, useState } from 'react';
import { formatDateLong } from '../../utils/format.js';

/**
 * SchoolEngagementsCard - undangan & program dari School Engagement (tahap 6)
 * yang dibagikan tim Kidversa ke sekolah. Guru/kepala sekolah dapat menanggapi.
 * Props: load() -> {engagements}, respond(id, payload).
 */
export default function SchoolEngagementsCard({ load, respond }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const refresh = useCallback(async () => {
    try {
      const res = await load();
      setItems(res.engagements || []);
    } catch (err) {
      setError(err.message);
      setItems([]);
    }
  }, [load]);

  useEffect(() => { refresh(); }, [refresh]);

  async function answer(id, response) {
    setBusy(`${id}-${response}`);
    setError(null);
    try {
      await respond(id, { response });
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  if (!items || items.length === 0) return null;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Undangan dari Kidversa</h2>
          <p className="card-desc">Kunjungan lanjutan dan program untuk sekolah Anda.</p>
        </div>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <div className="avr-eng-list">
        {items.map((item) => (
          <article className="avr-eng" key={item.id}>
            <div>
              <div className="avr-eng-top">
                <span className="chip chip-info">{item.kindLabel}</span>
                <span className={`chip ${item.status === 'interested' || item.status === 'scheduled' ? 'chip-ok' : item.status === 'declined' ? 'chip-muted' : 'chip-warn'}`}>
                  {item.statusLabel}
                </span>
              </div>
              <strong>{item.title}</strong>
              {item.notes ? <p className="vm-muted">{item.notes}</p> : null}
              {item.scheduledDate ? <small className="vm-muted">Rencana: {formatDateLong(item.scheduledDate)}</small> : null}
              {item.schoolResponse ? <small className="vm-muted"> • Tanggapan: {item.schoolResponse}</small> : null}
            </div>
            {['planned', 'contacted'].includes(item.status) ? (
              <div className="avr-eng-actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => answer(item.id, 'interested')}>
                  Berminat
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => answer(item.id, 'declined')}>
                  Belum sekarang
                </button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
