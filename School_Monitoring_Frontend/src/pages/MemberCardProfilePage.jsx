import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import { formatLongDate } from '../components/member/MemberIdCard.jsx';
import '../styles/member.css';

/**
 * MemberCardProfilePage - halaman publik saat QR kartu member dipindai (/m/:token).
 *
 * Data dibaca langsung dari server setiap kali dibuka dan diperbarui otomatis
 * tiap 30 detik, sehingga status (aktif / berakhir) dan masa berlaku selalu
 * terbaru. Tidak menampilkan email, nomor telepon, NIP, atau alamat.
 */
const REFRESH_MS = 30000;

const TIER_TONE = { silver: 'is-silver', gold: 'is-gold', platinum: 'is-platinum' };

export default function MemberCardProfilePage({ brand, token }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.memberCardProfile(token);
      setProfile(res.profile);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const active = profile && profile.isMemberActive && profile.accountActive;

  return (
    <div className="mcp-shell">
      <main className="mcp-card" aria-live="polite">
        <div className="mcp-brand">
          <span className="mcp-logo" aria-hidden="true">{(brand?.name || 'K').trim()[0]}</span>
          <div>
            <strong>{brand?.name || 'Kidversa'}</strong>
            <span>Verifikasi Kartu Member Guru</span>
          </div>
        </div>

        {loading ? (
          <div className="skeleton" style={{ height: 180, borderRadius: 14 }} />
        ) : error ? (
          <div className="mcp-status is-invalid">
            <strong>Kartu tidak dapat diverifikasi</strong>
            <p>{error}</p>
          </div>
        ) : (
          <>
            <div className={`mcp-status ${active ? 'is-valid' : 'is-expired'}`}>
              <strong>{active ? 'Member aktif dan sah' : profile.status === 'expired' ? 'Masa member sudah berakhir' : 'Belum menjadi member aktif'}</strong>
              <p>
                {active
                  ? `Berlaku sampai ${formatLongDate(profile.expiresAt)}.`
                  : 'Kartu ini tidak sedang berlaku. Keuntungan member tidak dapat dipakai.'}
              </p>
            </div>

            <div className={`mcp-person ${TIER_TONE[profile.tier] || ''}`}>
              <h1>{profile.name}</h1>
              <p className="mcp-tier">{profile.tierLabel}{profile.tagline ? ` - ${profile.tagline}` : ''}</p>
            </div>

            <dl className="mcp-details">
              <div><dt>Asal sekolah</dt><dd>{profile.schoolName || 'Guru mandiri'}</dd></div>
              <div><dt>Kota</dt><dd>{profile.city || '-'}</dd></div>
              <div><dt>Kode guru</dt><dd>{profile.teacherCode || '-'}</dd></div>
              <div><dt>Bidang</dt><dd>{profile.specialty || '-'}</dd></div>
              <div><dt>Member sejak</dt><dd>{profile.activatedAt ? formatLongDate(profile.activatedAt) : '-'}</dd></div>
              <div><dt>Berlaku sampai</dt><dd>{profile.expiresAt ? formatLongDate(profile.expiresAt) : '-'}</dd></div>
            </dl>

            <p className="mcp-foot">
              Diperiksa {new Date(profile.checkedAt).toLocaleString('id-ID')}.
            </p>
          </>
        )}

        <div className="mcp-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Periksa ulang</button>
          <a className="btn btn-ghost btn-sm" href="/">Beranda Kidversa</a>
        </div>
      </main>
    </div>
  );
}
