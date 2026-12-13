import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import '../../styles/facilitator.css';

const MODE_LABEL = { online: 'Online', offline: 'Offline' };

function dateLabel(value) {
  return value ? new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function download(rows) {
  const head = ['Fasilitator', 'Kode', 'Wisata', 'Kelas', 'Status', 'Materi', 'Nilai rata-rata', 'Soal', 'Nilai terbaik', 'Percobaan', 'Berlaku sampai'];
  const lines = [head];
  for (const r of rows) {
    const base = [r.teacherName, r.teacherCode, r.venueName, MODE_LABEL[r.classMode], r.statusLabel,
      `${r.requiredCompleted}/${r.requiredTotal}`, r.scores.average];
    const items = r.scores.items.length ? r.scores.items : [null];
    for (const i of items) lines.push([...base, i ? i.title : '', i ? i.bestScore : '', i ? i.attempts : '', r.certExpiresAt]);
  }
  const blob = new Blob([`﻿${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'rekap-nilai-fasilitator.csv';
  link.click();
  URL.revokeObjectURL(url);
}

/** Rekap nilai kuis fasilitator (satu wisata, atau semua bila venueId kosong). */
export default function TrainingScoreRecap({ adminKey, venueId = null }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminTrainingScores(adminKey, venueId);
      setRows(res.rows || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey, venueId]);

  useEffect(() => { load(); }, [load]);

  const kw = search.trim().toLowerCase();
  const shown = rows.filter((r) => !kw || `${r.teacherName} ${r.venueName}`.toLowerCase().includes(kw));

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Rekap nilai fasilitator</h2>
          <p className="card-desc">Nilai terbaik tiap soal dan jumlah percobaan.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!shown.length} onClick={() => download(shown)}>Unduh CSV</button>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <input className="input" style={{ marginBottom: 10 }} placeholder="Cari nama atau wisata" value={search} onChange={(e) => setSearch(e.target.value)} />
      {loading ? <div className="skeleton" /> : null}
      {!loading && !shown.length ? <div className="empty">Belum ada peserta.</div> : null}
      <div className="vm-stack">
        {shown.map((r) => (
          <details key={r.trainingId} className="tr-score">
            <summary>
              <span className="tr-score-who">
                <strong>{r.teacherName}</strong>
                <small>{[venueId ? null : r.venueName, MODE_LABEL[r.classMode], r.viaCode ? `Kode ${r.viaCode}` : null].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="tr-score-num">{r.scores.average ?? '-'}</span>
              <span className={`chip ${r.status === 'certified' && r.statusLabel !== 'Sertifikat kedaluwarsa' ? 'chip-ok' : 'chip-muted'}`}>{r.statusLabel}</span>
            </summary>
            <p className="vm-muted">
              Materi wajib {r.requiredCompleted}/{r.requiredTotal}
              {r.certExpiresAt ? ` · Sertifikat berlaku sampai ${dateLabel(r.certExpiresAt)}` : ''}
            </p>
            {r.scores.items.length ? (
              <ul className="tr-score-list">
                {r.scores.items.map((i) => (
                  <li key={i.moduleId}>
                    <span>{i.title}<small>{i.attempts ? `${i.attempts}x dikerjakan · terakhir ${dateLabel(i.lastAt)}` : 'Belum dikerjakan'}</small></span>
                    <b className={i.passed ? 'is-pass' : ''}>{i.bestScore ?? '-'}</b>
                  </li>
                ))}
              </ul>
            ) : <p className="vm-muted">Wisata ini belum punya soal.</p>}
          </details>
        ))}
      </div>
    </section>
  );
}
