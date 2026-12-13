import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * HomeworkAiCard - rekomendasi tugas rumah dari AI (Ollama/Qwen) berdasarkan
 * rapor School Visit. Orang tua bisa membuat, membuat ulang, dan mengunduh PDF A4.
 */
export default function HomeworkAiCard({ auth, visitId }) {
  const [rec, setRec] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | empty | working
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let alive = true;
    setRec(null);
    setError(null);
    setState('loading');
    api.parentHomework(auth, visitId)
      .then((d) => { if (alive) { setRec(d.homework); setState(d.homework ? 'ready' : 'empty'); } })
      .catch(() => { if (alive) setState('empty'); });
    return () => { alive = false; };
  }, [auth, visitId]);

  async function create() {
    setState('working');
    setError(null);
    try {
      const d = await api.parentHomeworkCreate(auth, visitId);
      setRec(d.homework);
      setState('ready');
    } catch (err) {
      setError(err.message);
      setState(rec ? 'ready' : 'empty');
    }
  }

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      const { blob, fileName } = await api.parentHomeworkPdf(auth, visitId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="card hw-card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Tugas rumah</h2>
          <p className="card-desc">Kegiatan untuk berlatih di rumah, disusun AI dari rapor anak.</p>
        </div>
        {state === 'ready' ? (
          <div className="hw-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={create}>Buat ulang</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={download} disabled={downloading}>
              {downloading ? 'Menyiapkan...' : 'Unduh PDF'}
            </button>
          </div>
        ) : null}
      </div>

      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      {state === 'loading' ? <div className="skeleton" style={{ height: 120 }} /> : null}
      {state === 'working' ? (
        <div className="hw-working" role="status">
          <span className="hw-spin" aria-hidden="true" />
          AI sedang menyusun tugas rumah. Biasanya kurang dari 1 menit.
        </div>
      ) : null}
      {state === 'empty' ? (
        <button type="button" className="btn btn-primary" onClick={create}>Buat rekomendasi tugas rumah</button>
      ) : null}

      {state === 'ready' && rec ? (
        <div className="hw-body">
          {rec.ringkasan ? <p className="hw-summary">{rec.ringkasan}</p> : null}
          <ol className="hw-tasks">
            {(rec.tugas || []).map((t, i) => (
              <li key={i} className="hw-task">
                <strong>{t.judul}</strong>
                <small>{[t.misi, t.waktu, t.bahan ? `Bahan: ${t.bahan}` : ''].filter(Boolean).join(' · ')}</small>
                <ol>{(t.langkah || []).map((s, n) => <li key={n}>{s}</li>)}</ol>
                {t.tujuan ? <em>{t.tujuan}</em> : null}
              </li>
            ))}
          </ol>
          {(rec.tips || []).length ? (
            <div className="hw-tips">
              <strong>Tips mendampingi</strong>
              <ul>{rec.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
