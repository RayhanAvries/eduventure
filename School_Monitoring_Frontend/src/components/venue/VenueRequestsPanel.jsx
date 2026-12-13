import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function dayDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[d.getUTCDay()]}, ${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}
const hhmm = (v) => (v ? String(v).slice(0, 5) : '');
const rupiah = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

/**
 * Permintaan kunjungan: sekolah sudah mengirim surat bertanda tangan kepala
 * sekolah. Pengelola cukup melihat surat lalu Setujui / Tolak. Setelah setuju,
 * sekolah otomatis menerima WhatsApp berisi jumlah dan tautan pembayaran.
 */
export default function VenueRequestsPanel({ notify, onChanged }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);
  const [declining, setDeclining] = useState(0);
  const [reason, setReason] = useState('');
  const [waLink, setWaLink] = useState(null);
  const focus = new URLSearchParams(window.location.search).get('permintaan') || '';

  const load = useCallback(() => {
    api.venueRequests()
      .then((d) => { setItems(d.requests || []); setError(''); })
      .catch((err) => setError(err.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decide(t, approve) {
    setBusy(t.id);
    setError('');
    try {
      const d = await api.venueDecideRequest(t.id, approve, approve ? '' : reason);
      const manual = d.wa && !d.wa.sent && d.wa.link;
      setWaLink(manual ? { href: d.wa.link, school: t.institutionName || t.buyerName } : null);
      if (notify) notify(manual ? `${approve ? 'Kunjungan disetujui.' : 'Permintaan ditolak.'} Tekan tombol Kirim WhatsApp untuk mengabari sekolah.` : d.message);
      setDeclining(0);
      setReason('');
      load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(0);
    }
  }

  return (
    <section className="vr-panel">
      <div className="vr-head">
        <h2>Permintaan kunjungan</h2>
        <p>Lihat surat dari sekolah, lalu setujui atau tolak. Sekolah membayar ke Kidversa setelah Anda setuju.</p>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {waLink ? (
        <div className="vr-wa">
          <span>Kabari {waLink.school} lewat WhatsApp.</span>
          <a className="btn btn-primary" href={waLink.href} target="_blank" rel="noreferrer" onClick={() => setWaLink(null)}>Kirim WhatsApp</a>
        </div>
      ) : null}
      {items === null ? <div className="skeleton" style={{ height: 120 }} /> : null}
      {items && items.length === 0 ? (
        <div className="vr-empty">Belum ada permintaan baru. Kabar permintaan juga dikirim ke WhatsApp wisata.</div>
      ) : null}
      <div className="vr-list">
        {(items || []).map((t) => (
          <article key={t.id} className={`vr-card${focus && focus === t.ticketCode ? ' is-focus' : ''}`}>
            <div className="vr-top">
              <strong className="vr-name">{t.institutionName || t.buyerName}</strong>
              <span className="chip chip-warn">Perlu keputusan</span>
            </div>
            <dl className="vr-facts">
              <div><dt>Hari</dt><dd>{dayDate(t.visitDate)}</dd></div>
              <div><dt>Jam</dt><dd>{[hhmm(t.startTime), hhmm(t.endTime)].filter(Boolean).join(' - ')}{t.sessionTitle ? ` · ${t.sessionTitle}` : ''}</dd></div>
              <div><dt>Peserta</dt><dd>{t.participantCount} orang</dd></div>
              <div><dt>Program</dt><dd>{t.programName || t.title}</dd></div>
              <div><dt>PIC</dt><dd>{t.buyerName}{t.buyerPhone ? ` · ${t.buyerPhone}` : ''}</dd></div>
              <div><dt>Nilai</dt><dd>{rupiah(t.total)}</dd></div>
            </dl>
            {declining === t.id ? (
              <div className="vr-decline">
                <label className="field">
                  <span className="label">Alasan singkat (dikirim ke sekolah)</span>
                  <input className="input" maxLength={200} value={reason} placeholder="Contoh: sesi sudah penuh, mohon pilih jam lain" onChange={(e) => setReason(e.target.value)} />
                </label>
                <div className="vr-actions">
                  <button type="button" className="btn btn-ghost" disabled={busy === t.id} onClick={() => { setDeclining(0); setReason(''); }}>Batal</button>
                  <button type="button" className="btn btn-danger" disabled={busy === t.id || reason.trim().length < 3} onClick={() => decide(t, false)}>
                    {busy === t.id ? 'Mengirim...' : 'Kirim penolakan'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="vr-actions">
                <a className="btn btn-ghost" href={api.venueTicketLetterUrl(t.id)} target="_blank" rel="noreferrer">Lihat surat</a>
                <button type="button" className="btn btn-ghost" disabled={busy === t.id} onClick={() => setDeclining(t.id)}>Tolak</button>
                <button type="button" className="btn btn-primary" disabled={busy === t.id} onClick={() => decide(t, true)}>
                  {busy === t.id ? 'Menyimpan...' : 'Setujui'}
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
