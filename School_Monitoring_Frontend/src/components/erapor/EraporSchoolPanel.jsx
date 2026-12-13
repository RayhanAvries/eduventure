import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import EraporCard from './EraporCard.jsx';
import StarRating from '../common/StarRating.jsx';

/**
 * EraporSchoolPanel - kumpulan E-Rapor Kidversa School Visit.
 *   Guru kelas      : anak yang dipegangnya
 *   Kepala sekolah  : semua anak di sekolah
 * Unduh per anak (PDF), per kelas, per kegiatan, atau semuanya (ZIP).
 */

function longDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

function byClass(children) {
  const map = new Map();
  children.forEach((c) => {
    const key = c.className || '';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(c);
  });
  return [...map.entries()]
    .map(([cls, items]) => ({ cls, items: items.sort((a, b) => a.name.localeCompare(b.name)), teachers: [...new Set(items.map((c) => c.teacherName).filter(Boolean))] }))
    .sort((a, b) => a.cls.localeCompare(b.cls, 'id', { numeric: true }));
}

export default function EraporSchoolPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api.schoolVisitErapor(ctrl.signal).then(setData).catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, []);

  const visits = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return ((data && data.visits) || []).map((v) => ({
      ...v,
      shown: v.children.filter((c) => !needle || c.name.toLowerCase().includes(needle)),
    }));
  }, [data, search]);

  const totalChildren = ((data && data.visits) || []).reduce((s, v) => s + v.children.length, 0);

  async function openPreview(visit, child) {
    setPreviewBusy(true);
    try {
      const res = await api.schoolVisitEraporChild(visit.id, child.id);
      setPreview(res.report);
    } catch (err) {
      setError(err.message);
    } finally {
      setPreviewBusy(false);
    }
  }

  if (error && !data) return <div className="alert alert-error">{error}</div>;
  if (!data) return <section className="card"><div className="skeleton" style={{ height: 160 }} /></section>;

  return (
    <section className="card erp">
      <div className="card-head">
        <div>
          <span className="chip chip-info">{data.scope === 'teacher' ? 'Anak yang Anda pegang' : 'Semua anak di sekolah'}</span>
          <h2 className="card-title" style={{ marginTop: 6 }}>E-Rapor Kidversa School Visit</h2>
          <p className="card-desc">
            Terbit setelah kunjungan selesai.
          </p>
        </div>
        {totalChildren ? (
          <a className="btn btn-primary" href={api.schoolVisitEraporZipUrl()} download>
            Unduh semua (ZIP, {totalChildren} E-Rapor)
          </a>
        ) : null}
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {visits.length === 0 ? (
        <div className="sv-empty-children">
          <strong>Belum ada E-Rapor.</strong>
          <p>Muncul setelah kunjungan selesai dan dinilai.</p>
        </div>
      ) : (
        <>
          <div className="erp-tools">
            <input className="input" placeholder="Cari nama anak" value={search} onChange={(e) => setSearch(e.target.value)} />
            <span className="hint">ZIP berisi PDF per anak dan rekap bintang.</span>
          </div>
          {visits.map((v) => (
            <article className="erp-visit" key={v.id}>
              <header className="erp-visit-head">
                <div>
                  <strong>{v.programTitle}</strong>
                  <span>{longDate(v.date)} · Guru pemandu {v.guideName || '-'} · {v.children.length} anak</span>
                </div>
                <a className="btn btn-ghost btn-sm" href={api.schoolVisitEraporZipUrl({ visit: v.id })} download>Unduh kegiatan ini (ZIP)</a>
              </header>
              {byClass(v.shown).map((g) => (
                <div className="erp-class" key={g.cls || 'none'}>
                  <div className="erp-class-head">
                    <strong>{g.cls ? `Kelas ${g.cls}` : 'Belum ada kelas'}</strong>
                    <small>{g.teachers.length ? `Guru: ${g.teachers.join(', ')}` : ''} · {g.items.length} anak</small>
                    {g.cls ? <a className="btn btn-ghost btn-sm" href={api.schoolVisitEraporZipUrl({ visit: v.id, kelas: g.cls })} download>ZIP kelas ini</a> : null}
                  </div>
                  <div className="erp-rows">
                    {g.items.map((c) => {
                      const avg = Math.round(c.average || 0);
                      return (
                        <div className="erp-row" key={c.id}>
                          <span className="cgp-avatar">{c.name.charAt(0)}</span>
                          <div className="erp-row-name">
                            <strong>{c.name}</strong>
                            <small>{c.totalStars}/{c.maxStars} bintang · rata-rata {c.average || 0}</small>
                          </div>
                          <StarRating value={avg} size={14} />
                          <button type="button" className="btn btn-ghost btn-sm" disabled={previewBusy} onClick={() => openPreview(v, c)}>Lihat</button>
                          <a className="btn btn-ghost btn-sm" href={api.schoolVisitEraporPdfUrl(v.id, c.id)} download>PDF</a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {v.shown.length === 0 ? <p className="hint">Tidak ada anak yang cocok dengan pencarian.</p> : null}
            </article>
          ))}
        </>
      )}

      {preview ? (
        <div className="erp-modal" role="dialog" aria-modal="true" aria-label="Pratinjau E-Rapor" onClick={() => setPreview(null)}>
          <div className="erp-modal-inner" onClick={(e) => e.stopPropagation()}>
            <EraporCard report={preview} />
            <div className="erp-modal-actions">
              <a className="btn btn-primary btn-sm" href={api.schoolVisitEraporPdfUrl(preview.visitId, preview.child.id)} download>Unduh PDF</a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreview(null)}>Tutup</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
