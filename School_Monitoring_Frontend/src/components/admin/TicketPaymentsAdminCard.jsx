import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';

const money = (v) => `Rp${Number(v || 0).toLocaleString('id-ID')}`;

function tone(status) {
  if (status === 'paid' || status === 'visited') return 'chip-ok';
  if (status === 'waiting_verification' || status === 'pending_payment') return 'chip-warn';
  if (status === 'rejected' || status === 'cancelled') return 'chip-danger';
  return 'chip-muted';
}

const FILTERS = [
  { key: 'waiting_verification', label: 'Perlu verifikasi' },
  { key: 'pending_payment', label: 'Menunggu transfer' },
  { key: 'rejected', label: 'Perlu perbaikan' },
  { key: 'paid', label: 'Lunas & aktif' },
  { key: 'visited', label: 'Selesai' },
  { key: 'all', label: 'Semua' },
];

export default function TicketPaymentsAdminCard({ adminKey }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('waiting_verification');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [rejectId, setRejectId] = useState(null);
  const [reason, setReason] = useState('');
  const [previewProof, setPreviewProof] = useState(null);
  const [msg, setMsg] = useState('');
  const [waLink, setWaLink] = useState(null);
  const [schoolWa, setSchoolWa] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.adminTickets(adminKey);
      setRows(data.tickets || []);
    } catch (e) {
      setError(e.message || 'Gagal memuat tiket.');
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (ticket, action) => {
    if (action === 'verify') {
      const amount = ticket.grandTotal || ticket.total || 0;
      const who = ticket.institutionName || ticket.buyerName || '-';
      const ok = window.confirm(
        `Konfirmasi pembayaran LUNAS untuk tiket ${ticket.ticketCode} (${who}) sebesar ${money(amount)}?\n\nE-Tiket PIC & QR peserta akan langsung aktif.`
      );
      if (!ok) return;
    }
    if (action === 'reject' && reason.trim().length < 3) {
      setError('Alasan penolakan wajib diisi minimal 3 karakter agar PIC tahu apa yang perlu diperbaiki.');
      return;
    }
    setBusyId(ticket.id);
    setError('');
    setMsg('');
    try {
      const r = await api.adminTicketAction(adminKey, ticket.id, { action, reason });
      setMsg(r.message || (action === 'verify' ? 'Pembayaran disetujui. E-Tiket kini aktif.' : 'Pembayaran ditolak dan dikembalikan ke PIC.'));
      const wa = r.venueWa;
      setWaLink(wa && !wa.sent && wa.link ? { id: ticket.id, href: wa.link, code: ticket.ticketCode } : null);
      // Tautan tiket untuk sekolah bila WhatsApp otomatis belum aktif.
      setSchoolWa(r.wa && !r.wa.sent && r.wa.link ? { href: r.wa.link, code: ticket.ticketCode } : null);
      setRejectId(null);
      setReason('');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const resendWa = async (ticket) => {
    setBusyId(ticket.id);
    setError('');
    setMsg('');
    try {
      const r = await api.adminTicketNotifyVenue(adminKey, ticket.id, 'send');
      setMsg(r.message || 'Kabar ke wisata diproses.');
      const wa = r.venueWa;
      setWaLink(wa && !wa.sent && wa.link ? { id: ticket.id, href: wa.link, code: ticket.ticketCode } : null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  // Admin mengirim lewat WhatsApp sendiri (wa.me): catat sebagai terkirim.
  const markManualSent = async (ticket) => {
    try {
      await api.adminTicketNotifyVenue(adminKey, ticket.id, 'manual');
      await load();
    } catch (e) { /* status tetap, tidak menghalangi */ }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      const hay = [
        t.ticketCode,
        t.institutionName,
        t.buyerName,
        t.buyerPhone,
        t.venueName,
        t.senderName,
        t.proofReference,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [rows, filter, query]);

  const counts = useMemo(() => ({
    waiting_verification: rows.filter((r) => r.status === 'waiting_verification').length,
    pending_payment: rows.filter((r) => r.status === 'pending_payment').length,
    rejected: rows.filter((r) => r.status === 'rejected').length,
    paid: rows.filter((r) => r.status === 'paid').length,
    visited: rows.filter((r) => r.status === 'visited').length,
    all: rows.length,
  }), [rows]);

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Verifikasi Pembayaran Tiket Eduventure ({rows.length})</h2>
          <p className="card-desc">
            Cocokkan transfer, lalu konfirmasi lunas.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input"
            style={{ minWidth: 240 }}
            placeholder="Cari kode tiket, instansi, PIC, pengirim..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>Segarkan</button>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`tab ${filter === f.key ? 'is-active' : ''}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="tab-count">{counts[f.key] ?? 0}</span>
          </button>
        ))}
      </div>

      {msg ? <div className="alert alert-ok" style={{ marginBottom: 10 }}>{msg}</div> : null}
      {waLink ? (
        <div className="alert alert-info" style={{ marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Kirim kabar kunjungan {waLink.code} ke WhatsApp pengelola wisata.</span>
          <a
            className="btn btn-primary btn-sm"
            href={waLink.href}
            target="_blank"
            rel="noreferrer"
            onClick={() => { const t = rows.find((r) => r.id === waLink.id); if (t) markManualSent(t); setWaLink(null); }}
          >
            Kirim WhatsApp ke wisata
          </a>
        </div>
      ) : null}
      {schoolWa ? (
        <div className="alert alert-info" style={{ marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Kirim tautan tiket {schoolWa.code} ke WhatsApp sekolah.</span>
          <a className="btn btn-primary btn-sm" href={schoolWa.href} target="_blank" rel="noreferrer" onClick={() => setSchoolWa(null)}>
            Kirim tiket ke sekolah
          </a>
        </div>
      ) : null}
      {error ? <div className="alert alert-error" style={{ marginBottom: 10 }}>{error}</div> : null}
      {loading ? <div className="skeleton" style={{ height: 100 }} /> : null}
      {!loading && shown.length === 0 ? (
        <div className="empty-inline">Tidak ada pesanan pada filter/pencarian ini.</div>
      ) : null}

      {shown.length > 0 ? (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Tiket &amp; Rombongan</th>
                <th>Wisata &amp; Jadwal</th>
                <th>PIC &amp; Kontak</th>
                <th>Detail &amp; Bukti Transfer</th>
                <th>Total</th>
                <th>Status &amp; Riwayat</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => {
                const grand = t.grandTotal || t.total || 0;
                return (
                  <tr key={t.id}>
                    <td>
                      <strong className="et-mono">{t.ticketCode}</strong>
                      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>{t.institutionName || t.buyerName}</div>
                      <div className="hint" style={{ margin: 0 }}>{t.groupCategoryLabel || 'Rombongan'} · {t.participantCount} peserta</div>
                    </td>
                    <td>
                      {(t.venue && t.venue.name) || t.venueName || '-'}
                      <div className="hint" style={{ margin: 0 }}>{t.visitDate} · {String(t.startTime || '').slice(0, 5)}</div>
                      {t.addons ? (
                        <div className="hint" style={{ margin: '2px 0 0', color: '#92400e' }}>
                          + Add-on {t.addons.orderNumber} ({money(t.addons.totalAmount ?? t.addons.total ?? 0)})
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <strong>{t.buyerName}</strong>
                      <div className="hint" style={{ margin: 0 }}>{t.buyerPhone || '-'}</div>
                      {t.backupPicName ? <div className="hint" style={{ margin: 0 }}>Cadangan: {t.backupPicName}</div> : null}
                    </td>
                    <td>
                      {t.senderName ? (
                        <div>
                          <div><strong>{t.senderName}</strong> · {t.transferDate || '-'}</div>
                          {t.proofReference ? <div className="hint" style={{ margin: 0 }}>Ref: {t.proofReference}</div> : null}
                          {t.proofImage ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ marginTop: 4 }}
                              onClick={() => setPreviewProof(t)}
                            >
                              Lihat Foto Bukti
                            </button>
                          ) : (
                            <div className="hint" style={{ margin: '2px 0 0' }}>Tanpa lampiran foto</div>
                          )}
                        </div>
                      ) : (
                        <span className="hint">Belum ada bukti transfer</span>
                      )}
                    </td>
                    <td>
                      <strong>{money(grand)}</strong>
                      {t.addons ? <div className="hint" style={{ margin: 0 }}>Tiket: {money(t.total)}</div> : null}
                    </td>
                    <td>
                      <span className={`chip ${tone(t.status)}`}>{t.statusLabel}</span>
                      {t.verifiedBy ? (
                        <div className="hint" style={{ margin: '4px 0 0' }}>
                          Oleh {t.verifiedBy} {t.verifiedAt ? `(${String(t.verifiedAt).slice(0, 16).replace('T', ' ')})` : ''}
                        </div>
                      ) : null}
                      {t.rejectionReason ? (
                        <div style={{ fontSize: 12, color: '#991b1b', marginTop: 4 }}>
                          Alasan: {t.rejectionReason}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {t.status === 'waiting_verification' ? (
                        <div className="row-actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                          <button type="button" className="btn btn-primary btn-sm" disabled={busyId === t.id} onClick={() => act(t, 'verify')}>
                            Konfirmasi lunas
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === t.id} onClick={() => { setRejectId(t.id); setReason(''); }}>
                            Tolak
                          </button>
                        </div>
                      ) : ['paid', 'visited'].includes(t.status) ? (
                        <div className="row-actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                          <span className={`chip ${t.venueWa && t.venueWa.status === 'sent' ? 'chip-ok' : 'chip-warn'}`}>
                            {t.venueWa && t.venueWa.status === 'sent' ? 'WA wisata terkirim' : 'WA wisata belum terkirim'}
                          </span>
                          {t.venueWa && t.venueWa.status === 'failed' && t.venueWa.error ? (
                            <span className="hint" style={{ margin: 0, color: '#991b1b' }}>{t.venueWa.error}</span>
                          ) : null}
                          {t.venueWaLink ? (
                            <a
                              className="btn btn-ghost btn-sm"
                              href={t.venueWaLink}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => markManualSent(t)}
                            >
                              {t.venueWa && t.venueWa.status === 'sent' ? 'Kirim ulang via WhatsApp' : 'Kirim WhatsApp ke wisata'}
                            </a>
                          ) : null}
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === t.id} onClick={() => resendWa(t)}>
                            Kirim otomatis
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => api.adminTicketLetter(adminKey, t.id, t.ticketCode)}>
                            Surat Kunjungan
                          </button>
                        </div>
                      ) : (
                        <span className="hint">—</span>
                      )}
                      {rejectId === t.id ? (
                        <div className="tk-reject-inline" style={{ marginTop: 8 }}>
                          <input
                            className="input"
                            placeholder="Alasan penolakan (min 3 huruf)..."
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="btn btn-danger btn-sm" disabled={busyId === t.id || reason.trim().length < 3} onClick={() => act(t, 'reject')}>
                              Kirim penolakan
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejectId(null)}>Batal</button>
                          </div>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {previewProof ? (
        <div className="tk-modal-backdrop" onClick={() => setPreviewProof(null)} role="dialog" aria-modal="true">
          <div className="tk-modal card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div>
                <strong>Bukti Transfer · {previewProof.ticketCode}</strong>
                <div className="hint" style={{ margin: 0 }}>
                  {previewProof.senderName} ({previewProof.transferDate}) · Total {money(previewProof.grandTotal || previewProof.total)}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewProof(null)}>Tutup</button>
            </div>
            <img
              src={previewProof.proofImage}
              alt={`Bukti transfer ${previewProof.ticketCode}`}
              style={{ width: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: 10, border: '1px solid var(--border)' }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
