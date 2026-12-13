import React from 'react';
import { formatDate } from '../../utils/venue.js';

/**
 * VenueDashboardPanel - ringkasan operasional pengelola wisata.
 * Tidak memakai emoji; seluruh ikon diganti label teks.
 */
export default function VenueDashboardPanel({ data, loading, onNavigate, isOwner = true }) {
  if (loading && !data) {
    return (
      <section className="card">
        <div className="skeleton" style={{ width: '35%', height: 16 }} />
        <div className="skeleton" />
        <div className="skeleton" style={{ width: '70%' }} />
      </section>
    );
  }

  if (!data) return null;
  const stats = data.stats || {};
  const sessions = data.nextSessions || [];

  return (
    <div className="vm-stack">
      {onNavigate && data.counts && data.counts.pendingRequests ? (
        <section className="card vr-alert">
          <div>
            <strong>{data.counts.pendingRequests} permintaan kunjungan menunggu keputusan Anda</strong>
            <p className="card-desc">Lihat surat sekolah, lalu setujui atau tolak.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('requests')}>Lihat permintaan</button>
        </section>
      ) : null}
      {onNavigate ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Hari ini</h2>
              <p className="card-desc">
                Scan QR tiket di pintu masuk, lalu cek peserta di Kunjungan. Jadwal, program, harga, dan pembayaran
                diurus Admin Kidversa. Anda cukup melihat laporan.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a className="btn btn-primary btn-sm" href="/scan">Scan tiket</a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('bookings')}>
                Kunjungan
              </button>
              {isOwner ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('payouts')}>
                  Uang & Setoran
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Jadwal berikutnya</h2>
            </div>
          </div>
          {sessions.length === 0 ? (
            <div className="vm-empty">Belum ada jadwal dibuka.</div>
          ) : (
            <ul className="vm-session-mini">
              {sessions.map((session) => (
                <li key={session.id}>
                  <div>
                    <strong>{formatDate(session.visit_date)}</strong>
                    <span>{session.start_time}–{session.end_time}</span>
                  </div>
                  <span className={`chip ${session.status === 'closed' ? 'chip-danger' : 'chip-ok'}`}>
                    {session.status === 'closed' ? 'Ditutup' : `${session.remaining_seats} sisa`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

      <section className="card card-compact">
        <div className="vm-summary-strip">
          <div><span>Program</span><strong>{stats.packages || 0}</strong></div>
          <div><span>Jadwal</span><strong>{stats.sessions || 0}</strong></div>
        </div>
      </section>
    </div>
  );
}
