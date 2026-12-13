import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import QrCode from '../components/passport/QrCode.jsx';
import { downloadPicTicketPng } from '../utils/eticketPng.js';

/**
 * E-tiket.
 *   /tiket/:code/e-tiket  pemesan: SATU E-Tiket PIC untuk seluruh rombongan,
 *                         diunduh sebagai satu PNG ukuran ponsel.
 *   /e-tiket/:token       QR per anak sudah dihapus; hanya pemberitahuan.
 */

export function MyETicketsPage({ code }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const load = useCallback(async (signal) => {
    try {
      setData(await api.myEtickets(code, signal));
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
    }
  }, [code]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Menunggu ACC Admin Kidversa: periksa ulang berkala, E-Tiket PIC aktif otomatis setelah disetujui.
  const waiting = data && ['pending_payment', 'waiting_verification', 'rejected'].includes(data.ticket.status);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setInterval(() => load(), 12000);
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  if (error) {
    return (
      <div className="et-page">
        <div className="alert alert-error">{error}</div>
        <a className="btn btn-ghost" href="/tiket">Kembali ke tiket saya</a>
      </div>
    );
  }
  if (!data) return <div className="et-page"><div className="skeleton" style={{ height: 480 }} /></div>;

  const { ticket, etickets = [] } = data;
  const isLocked = Boolean(data.locked || !['paid', 'visited'].includes(ticket.status));
  const count = ticket.participantCount || etickets.length;

  if (isLocked) {
    return (
      <div className="et-page" style={{ maxWidth: 640 }}>
        <div className="et-top">
          <a href={`/tiket/${encodeURIComponent(ticket.ticketCode)}`} className="tk-back">Kembali ke Detail Pesanan</a>
        </div>
        <section className="card" style={{ marginTop: 14 }}>
          <span className="chip chip-warn">Menunggu ACC Admin Kidversa</span>
          <h1 className="card-title" style={{ marginTop: 10 }}>E-Tiket Guru PIC belum diterbitkan</h1>
          <p className="card-desc">
            {ticket.status === 'rejected'
              ? `Bukti pembayaran ditolak Admin Kidversa: ${ticket.rejectionReason || '-'}. Silakan unggah ulang bukti transfer di halaman detail pesanan.`
              : 'Pembayaran Anda harus diperiksa dan di-ACC oleh Admin Kidversa terlebih dahulu sebelum E-Tiket Guru PIC diterbitkan.'}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            <a className="btn btn-primary" href={`/tiket/${encodeURIComponent(ticket.ticketCode)}`}>
              {ticket.status === 'rejected' ? 'Kirim ulang bukti bayar' : 'Lihat status verifikasi'}
            </a>
            <a className="btn btn-ghost" href="/tiket">Daftar Tiket Sekolah</a>
          </div>
        </section>
      </div>
    );
  }

  const qrValue = `${window.location.origin}/tiket/${encodeURIComponent(ticket.ticketCode)}`;
  const time = `${String(ticket.startTime || '').slice(0, 5)}${ticket.endTime ? ` - ${String(ticket.endTime).slice(0, 5)}` : ''} WIB`;

  async function savePng() {
    setSaving(true);
    setSaveError('');
    try {
      await downloadPicTicketPng(ticket, qrValue);
    } catch (err) {
      setSaveError(err.message || 'Gambar E-Tiket gagal dibuat.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="et-page" style={{ maxWidth: 560 }}>
      <div className="et-top no-print">
        <a href={`/tiket/${encodeURIComponent(ticket.ticketCode)}`} className="tk-back">Detail pesanan</a>
        <button type="button" className="btn btn-primary btn-sm" onClick={savePng} disabled={saving}>
          {saving ? 'Menyiapkan gambar...' : 'Unduh E-Tiket (PNG)'}
        </button>
      </div>
      {saveError ? <div className="alert alert-error">{saveError}</div> : null}

      <article className="et-card is-valid" style={{ marginTop: 12 }} aria-label={`E-Tiket PIC ${ticket.buyerName}`}>
        <header className="et-head">
          <div className="et-cover">
            {ticket.venue && ticket.venue.coverUrl ? <img src={ticket.venue.coverUrl} alt="" /> : <span>{((ticket.venue && ticket.venue.name) || 'W').slice(0, 1)}</span>}
          </div>
          <div className="et-head-text">
            <span className="et-kicker">E-TIKET ROMBONGAN · KIDVERSA</span>
            <strong>{ticket.venue ? ticket.venue.name : ticket.title}</strong>
            <small>{[ticket.venue && ticket.venue.city, ticket.institutionName].filter(Boolean).join(' · ')}</small>
          </div>
        </header>
        <div className="et-body">
          <div className="et-holder">
            <span>PIC / Penanggung Jawab Rombongan</span>
            <strong>{ticket.buyerName}</strong>
            <small>WA {ticket.buyerPhone || '-'} · {count} peserta</small>
          </div>
          <dl className="et-meta">
            <div><dt>Tanggal</dt><dd>{ticket.visitDate}</dd></div>
            <div><dt>Sesi</dt><dd>{[ticket.sessionTitle, time].filter(Boolean).join(' · ')}</dd></div>
            <div><dt>Program</dt><dd>{ticket.programName || ticket.title}</dd></div>
            <div><dt>Kode Pemesanan</dt><dd className="et-mono">{ticket.ticketCode}</dd></div>
          </dl>
        </div>
        <div className="et-perf" aria-hidden="true"><i /><span /><i /></div>
        <div className="et-qr-zone">
          <div className="et-qr">
            <QrCode value={qrValue} size={220} dark="#000000" title={`QR E-Tiket PIC ${ticket.buyerName}`} />
          </div>
          <div className="et-code">
            <small>Tunjukkan QR ini di loket masuk wisata</small>
            <strong className="et-mono">{ticket.ticketCode}</strong>
          </div>
          <p className="et-hint">Satu E-Tiket untuk seluruh rombongan. Petugas wisata memindai QR ini untuk check-in.</p>
        </div>
      </article>
    </div>
  );
}

// ------------------------------------------------------------------ QR per anak dihapus
/** Alamat lama /e-tiket/<kode> (QR per anak) sudah tidak berlaku. */
export function RetiredChildQrPage() {
  return (
    <div className="et-page et-public" style={{ maxWidth: 520 }}>
      <section className="card" style={{ marginTop: 24 }}>
        <span className="chip chip-muted">Tidak berlaku</span>
        <h1 className="card-title" style={{ marginTop: 10 }}>QR per anak sudah tidak digunakan</h1>
        <p className="card-desc">
          Masuk cukup dengan QR E-Tiket PIC di menu Tiket.
        </p>
        <a className="btn btn-primary" href="/tiket" style={{ marginTop: 12 }}>Buka Tiket Saya</a>
      </section>
    </div>
  );
}
