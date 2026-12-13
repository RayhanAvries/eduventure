import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import EraporCard from '../erapor/EraporCard.jsx';
import HomeworkAiCard from './HomeworkAiCard.jsx';
import '../../styles/rapor-sv.css';

/**
 * Menu "School Visit" di portal orang tua, terpisah dari Eduventure Journey.
 * Pilih kegiatan, lihat Rapor Petualangan (bintang dan badge), unduh PDF A4,
 * dan lihat foto kegiatan.
 */

function formatDay(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

const visitIdOf = (v) => String(v.key).replace(/^sv/, '');

export default function ParentSchoolVisitView({ auth }) {
  const [visits, setVisits] = useState(null);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [report, setReport] = useState(null);
  const [reportState, setReportState] = useState('idle');
  const [downloading, setDownloading] = useState(false);
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api.parentPassport(auth, ctrl.signal)
      .then((data) => {
        const list = ((data && data.passport && data.passport.schoolVisits) || []).slice().reverse();
        setVisits(list);
        if (list.length) setSelected(list[0].key);
      })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [auth]);

  const visit = (visits || []).find((v) => v.key === selected) || null;

  useEffect(() => {
    setReport(null);
    if (!visit || !visit.hasErapor) { setReportState('none'); return undefined; }
    let alive = true;
    setReportState('loading');
    api.parentSchoolVisitErapor(auth, visitIdOf(visit))
      .then((res) => { if (alive) { setReport(res.report); setReportState('ready'); } })
      .catch(() => { if (alive) setReportState('none'); });
    return () => { alive = false; };
  }, [auth, visit]);

  useEffect(() => {
    if (!zoom) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setZoom(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  async function download() {
    if (!visit) return;
    setDownloading(true);
    setError(null);
    try {
      const { blob, fileName } = await api.parentSchoolVisitEraporPdf(auth, visitIdOf(visit));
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

  if (!visits) {
    return (
      <main className="page parent-page">
        {error ? <div className="alert alert-error">{error}</div> : <div className="card"><div className="skeleton" style={{ height: 320 }} /></div>}
      </main>
    );
  }

  if (!visits.length) {
    return (
      <main className="page parent-page">
        <section className="card tk-empty-card">
          <h2 className="card-title">Belum ada School Visit</h2>
          <p className="card-desc">Rapor dan foto muncul di sini setelah sekolah mengikuti Kidversa School Visit.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page parent-page">
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

      {visits.length > 1 ? (
        <section className="card">
          <h2 className="card-title">Pilih kegiatan</h2>
          <div className="psv-picker" role="radiogroup" aria-label="Kegiatan School Visit">
            {visits.map((v) => (
              <button
                key={v.key}
                type="button"
                role="radio"
                aria-checked={v.key === selected}
                className={`psv-pick ${v.key === selected ? 'is-on' : ''}`}
                onClick={() => setSelected(v.key)}
              >
                <strong>{v.title}</strong>
                <small>{formatDay(v.visitDate)}</small>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {visit ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Rapor Petualangan</h2>
              <p className="card-desc">{[visit.title, formatDay(visit.visitDate)].join(' · ')}</p>
            </div>
            {reportState === 'ready' ? (
              <button type="button" className="btn btn-primary" onClick={download} disabled={downloading}>
                {downloading ? 'Menyiapkan PDF...' : 'Unduh PDF'}
              </button>
            ) : null}
          </div>
          {reportState === 'loading' ? <div className="skeleton" style={{ height: 420 }} /> : null}
          {reportState === 'ready' ? <EraporCard report={report} /> : null}
          {reportState === 'none' ? (
            <p className="psv-wait">Rapor terbit setelah fasilitator selesai menilai dan kegiatan ditutup.</p>
          ) : null}
        </section>
      ) : null}

      {visit && reportState === 'ready' ? <HomeworkAiCard auth={auth} visitId={visitIdOf(visit)} /> : null}

      {visit && (visit.photos || []).length ? (
        <section className="card">
          <h2 className="card-title">Foto kegiatan</h2>
          <div className="svm-photos">
            {visit.photos.map((ph, i) => (
              <button type="button" key={ph.id} onClick={() => setZoom({ ...ph, index: i + 1 })}>
                <img src={api.schoolVisitPhotoUrl(ph.url)} alt={`Foto ${visit.title} ${i + 1}`} loading="lazy" />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {zoom ? (
        <div className="svm-zoom" role="dialog" aria-modal="true" aria-label="Foto kegiatan" onClick={() => setZoom(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={api.schoolVisitPhotoUrl(zoom.url)} alt={`Foto ${visit ? visit.title : ''} ${zoom.index}`} />
            <figcaption>
              <span>Foto {zoom.index}</span>
              <span>
                <a className="btn btn-ghost btn-sm" href={api.schoolVisitPhotoUrl(zoom.url)} download={`school-visit-${zoom.index}.jpg`}>Unduh</a>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setZoom(null)}>Tutup</button>
              </span>
            </figcaption>
          </figure>
        </div>
      ) : null}
    </main>
  );
}
