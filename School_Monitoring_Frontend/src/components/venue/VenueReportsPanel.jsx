import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * VenueReportsPanel - Laporan Kunjungan mingguan, bulanan, tahunan, atau rentang bebas.
 * Tampilan ringkas di layar; versi lengkap dan resmi diunduh sebagai PDF.
 */

const PERIODS = [
  { key: 'week', label: 'Mingguan' },
  { key: 'month', label: 'Bulanan' },
  { key: 'year', label: 'Tahunan' },
  { key: 'custom', label: 'Pilih tanggal' },
];

function todayJkt() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
const money = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const num = (n) => Math.round(Number(n) || 0).toLocaleString('id-ID');

function shift(period, date, step) {
  const d = new Date(`${date}T00:00:00Z`);
  if (period === 'week') d.setUTCDate(d.getUTCDate() + 7 * step);
  else if (period === 'year') d.setUTCFullYear(d.getUTCFullYear() + step);
  else d.setUTCMonth(d.getUTCMonth() + step, 1);
  return d.toISOString().slice(0, 10);
}

/** Periode berikutnya boleh dibuka bila awalnya tidak melewati hari ini (jadwal ke depan tetap terlihat 1 periode). */
function canNext(period, date, today) {
  const next = shift(period, date, 1);
  const n = period === 'year' ? 4 : period === 'month' ? 7 : 10;
  const limit = shift(period, today, 1);
  return next.slice(0, n) <= limit.slice(0, n);
}

export default function VenueReportsPanel({ showTitle = true }) {
  const today = todayJkt();
  const [period, setPeriod] = useState('month');
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyPdf, setBusyPdf] = useState(false);
  const [notice, setNotice] = useState('');

  const params = period === 'custom' ? { period, from, to } : { period, date };
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setNotice('');
    setError('');
    api.venueVisitReport(params)
      .then((d) => { if (alive) setReport(d.report); })
      .catch((err) => { if (alive) setError(err.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [paramKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function downloadPdf() {
    setBusyPdf(true);
    setError('');
    setNotice('');
    try {
      const name = await api.venueVisitReportPdf(params);
      setNotice(`PDF diunduh: ${name}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyPdf(false);
    }
  }

  const s = report ? report.summary : null;

  return (
    <div className="rp-wrap">
      <section className="rp-head">
        {showTitle ? (
          <div>
            <h2>Laporan Kunjungan</h2>
            <p>Pilih jenis laporan, lihat ringkasannya, lalu unduh PDF resmi yang lengkap.</p>
          </div>
        ) : <span />}
        <button type="button" className="btn btn-primary" disabled={busyPdf || !report} onClick={downloadPdf}>
          {busyPdf ? 'Membuat PDF...' : 'Unduh PDF'}
        </button>
      </section>

      <div className="rp-tabs" role="tablist" aria-label="Jenis laporan">
        {PERIODS.map((p) => (
          <button key={p.key} type="button" role="tab" aria-selected={period === p.key}
            className={`rp-tab${period === p.key ? ' is-active' : ''}`} onClick={() => setPeriod(p.key)}>
            {p.label}
          </button>
        ))}
      </div>

      {period === 'custom' ? (
        <div className="rp-range">
          <label className="field"><span className="label">Dari</span>
            <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field"><span className="label">Sampai</span>
            <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      ) : (
        <div className="rp-nav">
          <button type="button" className="btn btn-ghost" onClick={() => setDate(shift(period, date, -1))} aria-label="Periode sebelumnya">&larr;<span className="rp-nav-text"> Sebelumnya</span></button>
          <strong className="rp-title">{report ? report.period.title : '...'}</strong>
          <button type="button" className="btn btn-ghost" disabled={!canNext(period, date, today)}
            onClick={() => setDate(shift(period, date, 1))} aria-label="Periode berikutnya"><span className="rp-nav-text">Berikutnya </span>&rarr;</button>
        </div>
      )}

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {loading && !report ? <div className="skeleton" style={{ height: 160 }} /> : null}

      {s ? (
        <div className={`rp-body${loading ? ' is-loading' : ''}`}>
          <p className="rp-number">Nomor laporan: {report.number}</p>
          <div className="rp-stats">
            <article><span>Kunjungan terkonfirmasi</span><strong>{num(s.confirmed)}</strong>
              <small>{s.growthVisits == null ? `${num(s.requests)} permintaan masuk` : `${s.growthVisits >= 0 ? 'Naik' : 'Turun'} ${Math.abs(s.growthVisits)}% dari sebelumnya`}</small></article>
            <article><span>Peserta</span><strong>{num(s.participants)}</strong><small>{num(s.kids)} anak, {num(s.adults)} dewasa</small></article>
            <article><span>Hadir</span><strong>{num(s.present)}</strong><small>Kehadiran {s.attendanceRate}</small></article>
            <article><span>Bagian wisata</span><strong>{money(s.venueShare)}</strong><small>Nilai tiket {money(s.gross)}</small></article>
          </div>

          <section className="rp-card">
            <h3>Status kunjungan</h3>
            <dl className="rp-status">
              <div><dt>Selesai</dt><dd>{num(s.completed)}</dd></div>
              <div><dt>Akan datang</dt><dd>{num(s.upcoming)}</dd></div>
              <div><dt>Belum bayar</dt><dd>{num(s.pending)}</dd></div>
              <div><dt>Batal / ditolak</dt><dd>{num(s.cancelled)}</dd></div>
            </dl>
          </section>

          <section className="rp-card">
            <h3>Rincian per {report.timelineUnit}</h3>
            {report.timeline.length ? (
              <table className="rp-table no-stack">
                <thead><tr><th>{report.timelineUnit === 'bulan' ? 'Bulan' : 'Hari'}</th><th className="num">Kunjungan</th><th className="num">Peserta</th><th className="num">Nilai tiket</th></tr></thead>
                <tbody>
                  {report.timeline.map((t) => (
                    <tr key={t.key} className={t.visits ? '' : 'is-zero'}>
                      <td>{t.label}</td><td className="num">{num(t.visits)}</td><td className="num">{num(t.participants)}</td><td className="num">{money(t.gross)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="rp-empty">Belum ada kunjungan terkonfirmasi pada periode ini.</p>}
          </section>

          <section className="rp-card">
            <h3>Program terpopuler</h3>
            {report.byProgram.length ? (
              <ul className="rp-bars">
                {report.byProgram.slice(0, 6).map((x) => (
                  <li key={x.name}>
                    <span className="rp-bar-name">{x.name}</span>
                    <span className="rp-bar"><i style={{ width: `${Math.max(4, (x.participants / Math.max(1, report.byProgram[0].participants)) * 100)}%` }} /></span>
                    <span className="rp-bar-val">{num(x.participants)} peserta</span>
                  </li>
                ))}
              </ul>
            ) : <p className="rp-empty">Belum ada data.</p>}
          </section>

          <section className="rp-card">
            <h3>Daftar kunjungan ({report.visits.length})</h3>
            {report.visits.length ? (
              <ul className="rp-visits">
                {report.visits.map((v) => (
                  <li key={v.code}>
                    <div className="rp-visit-main">
                      <strong>{v.group}</strong>
                      <span>{v.dateLabel}{v.time ? `, ${v.time}` : ''} · {v.program}</span>
                    </div>
                    <div className="rp-visit-side">
                      <span className={`chip ${v.status === 'visited' ? 'chip-ok' : v.confirmed ? 'chip-info' : v.status === 'cancelled' ? 'chip-danger' : 'chip-warn'}`}>{v.statusLabel}</span>
                      <small>{num(v.participants)} peserta{v.confirmed ? `, ${num(v.present)} hadir` : ''}</small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="rp-empty">Tidak ada kunjungan pada periode ini.</p>}
          </section>

          <p className="rp-foot">PDF berisi kop resmi, ringkasan, rincian per {report.timelineUnit}, program, kategori rombongan, jam sesi, sebaran usia, daftar kunjungan, catatan, dan kolom tanda tangan.</p>
        </div>
      ) : null}
    </div>
  );
}
