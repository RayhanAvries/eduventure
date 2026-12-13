import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * Honor bulanan untuk fasilitator: perkiraan bulan berjalan dan daftar
 * BAP (Berita Acara Pembayaran) yang sudah disetujui Admin, bisa diunduh PDF.
 */
const money = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

export default function FacilitatorHonorCard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    api.facilitatorHonor(ctrl.signal).then(setData).catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, []);

  async function download(period) {
    setBusy(period); setError('');
    try { await api.facilitatorBapPdf(period); } catch (err) { setError(err.message); } finally { setBusy(''); }
  }

  return (
    <section className="fx-card fh-mine">
      <div className="fx-card-head"><h2>Honor bulanan</h2></div>
      <p className="fh-note">Honor dibayar setiap bulan dengan <strong>BAP (Berita Acara Pembayaran)</strong>, yaitu surat resmi dari Admin Kidversa berisi rincian tugas dan jumlah honor Anda.</p>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {!data ? <div className="skeleton" style={{ height: 80 }} /> : (
        <>
          {data.current ? (
            <div className="fh-current">
              <span>Terkumpul {data.current.periodLabel}</span>
              <strong>{money(data.current.net)}</strong>
              <small>{data.current.tasks} tugas selesai. Menunggu persetujuan Admin di akhir bulan.</small>
            </div>
          ) : null}
          {data.baps.length ? (
            <ul className="fh-items">
              {data.baps.map((b) => (
                <li key={b.period}>
                  <span><strong>{b.periodLabel}</strong> · {money(b.net)}<br /><small>{b.bapNumber} · {b.statusLabel}</small></span>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === b.period} onClick={() => download(b.period)}>
                    {busy === b.period ? 'Menyiapkan...' : 'Unduh BAP'}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="fh-empty">Belum ada BAP. BAP muncul setelah Admin menyetujui honor bulanan Anda.</p>}
        </>
      )}
    </section>
  );
}
