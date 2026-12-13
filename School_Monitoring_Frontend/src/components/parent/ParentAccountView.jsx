import React, { useState } from 'react';
import api from '../../api/client.js';
import LinkChildCard from './LinkChildCard.jsx';

function shortDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' });
}

/**
 * Kartu satu anak: kode akses untuk dibagikan, orang tua lain yang
 * tertaut, riwayat sekolah/kelas (satu Eduventure Journey Digital seumur hidup), dan ubah
 * sekolah/kelas untuk anak yang didaftarkan sendiri oleh orang tua.
 */
function ChildCard({ child, busy, run, onAccountChange, setNotice }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [school, setSchool] = useState({
    action: 'naik_kelas',
    schoolName: child.schoolName || '',
    className: child.className || '',
    academicYear: child.academicYear || '2026/2027',
    notes: '',
  });
  const history = child.history || [];
  return (
    <div className="family-child">
      <div className="family-child-head">
        <span className="child-avatar" aria-hidden="true">{child.firstName ? child.firstName[0] : 'A'}</span>
        <div className="vm-list-main">
          <strong>{child.name} {child.entryStatus === 'lulus' ? <span className="chip chip-muted" style={{ fontSize: 10 }}>Lulus / Alumni</span> : null}</strong>
          <span>
            {[
              child.className ? `Kelas ${child.className}` : '',
              child.academicYear ? `TA ${child.academicYear}` : '',
              child.schoolName,
            ].filter(Boolean).join(' · ') || 'Sekolah belum diisi'}
          </span>
          <small>
            {child.previousClass ? `Sebelumnya: Kelas ${child.previousClass} · ` : ''}
            {child.teacherName ? `Wali Kelas: ${child.teacherName} · ` : ''}
            {child.relation ? `Anda sebagai ${child.relation}` : ''}
            {child.coParents && child.coParents.length
              ? ` · Juga tertaut: ${child.coParents.map((p) => `${p.name}${p.relation ? ` (${p.relation})` : ''}`).join(', ')}`
              : ''}
            {child.accessActive ? '' : ' · Kode dinonaktifkan wali kelas'}
          </small>
        </div>
        {child.accessCode ? (
          <div className="family-code" title="Bagikan ke ayah/ibu lainnya atau ke wali kelas baru">
            <span>Kode akses</span>
            <strong>{child.accessCode}</strong>
          </div>
        ) : null}
      </div>

      <div className="family-child-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Tutup riwayat kelas' : `Riwayat kelas & sekolah (${history.length})`}
        </button>
        {child.familyOwned ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(!editing)}>
            Naik / Pindah Kelas
          </button>
        ) : (
          <span className="chip chip-info" style={{ fontSize: 11 }}>Kelas dikelola Wali Kelas &amp; Kepsek</span>
        )}
        {child.accessCode && navigator.clipboard ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard.writeText(child.accessCode).catch(() => null); setNotice(`Kode ${child.accessCode} disalin.`); }}>
            Salin kode
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
          onClick={() => {
            if (!window.confirm(`Lepas tautan ${child.name} dari akun ini? Eduventure Journey Digital-nya tetap ada dan bisa ditautkan lagi dengan kode yang sama.`)) return;
            run(async () => {
              const data = await api.parentUnlinkChild(child.id);
              onAccountChange(data);
              setNotice(data.message);
            });
          }}>
          Lepas tautan
        </button>
      </div>

      {editing ? (
        <form className="family-school-form" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const data = await api.parentUpdateChildSchool(child.id, school);
            onAccountChange(data);
            setEditing(false);
            setNotice(data.message);
          });
        }}>
          <label className="field">
            <span className="label">Jenis Perubahan</span>
            <select className="select" value={school.action} onChange={(e) => setSchool({ ...school, action: e.target.value })}>
              <option value="naik_kelas">Naik Kelas</option>
              <option value="pindah_kelas">Pindah Kelas / Rombel</option>
              <option value="pindah_sekolah">Pindah Sekolah</option>
            </select>
          </label>
          <label className="field">
            <span className="label">Sekolah</span>
            <input className="input" value={school.schoolName} onChange={(e) => setSchool({ ...school, schoolName: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Kelas Tujuan</span>
            <input className="input" value={school.className} onChange={(e) => setSchool({ ...school, className: e.target.value })} placeholder="Contoh: 4A atau TK B" />
          </label>
          <label className="field">
            <span className="label">Tahun Ajaran</span>
            <input className="input" value={school.academicYear} onChange={(e) => setSchool({ ...school, academicYear: e.target.value })} placeholder="2026/2027" />
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span className="label">Catatan mutasi (opsional)</span>
            <input className="input" value={school.notes} onChange={(e) => setSchool({ ...school, notes: e.target.value })} placeholder="Contoh: Naik tingkat semester ganjil / pindah rombel" />
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Simpan Perubahan Kelas</button>
          <span className="hint">Badge tetap tersimpan walau pindah kelas.</span>
        </form>
      ) : null}

      {open ? (
        <ol className="family-history">
          {history.length === 0 ? <li className="is-empty">Belum ada riwayat.</li> : history.map((h, i) => (
            <li key={`${h.startedAt}-${i}`} className={h.current ? 'is-current' : ''}>
              <strong>
                {h.fromClassName && h.fromClassName !== h.className
                  ? `${h.fromClassName} -> ${h.className || '-'}`
                  : (h.className && h.className !== '-' ? `Kelas ${h.className}` : 'Tanpa kelas')}
                {h.schoolName ? ` · ${h.schoolName}` : ''}
              </strong>
              <small>
                {h.reasonLabel}
                {h.academicYear ? ` (${h.academicYear})` : ''}
                {h.teacherName ? ` · Wali Kelas: ${h.teacherName}` : ''}
                {' · '}
                {shortDate(h.startedAt)}{h.endedAt ? ` sampai ${shortDate(h.endedAt)}` : ' sampai sekarang'}
                {h.notes ? ` · "${h.notes}"` : ''}
              </small>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/**
 * ParentAccountView - profil orang tua, daftar anak tertaut, kata sandi.
 */
export default function ParentAccountView({ account, onAccountChange }) {
  const [profile, setProfile] = useState({ name: account.parent.name, phone: account.parent.phone });
  const [pass, setPass] = useState({ oldPassword: '', newPassword: '' });
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  async function run(fn) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page parent-page">
      <section className="parent-hero is-slim">
        <div className="parent-hero-text">
          <span className="parent-hero-eyebrow">Akun orang tua</span>
          <h1>{account.parent.name}</h1>
          <p>{account.parent.email}</p>
        </div>
      </section>
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {error ? <div className="alert alert-error">{error}</div> : null}

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Akun Keluarga &amp; Daftar Anak ({account.children.length} Anak)</h2>
            <p className="card-desc">
              Satu akun bisa untuk beberapa anak.
            </p>
          </div>
          {!adding ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>Tambah Anak Lain</button> : null}
        </div>
        <div className="family-list">
          {account.children.map((child) => (
            <ChildCard key={child.id} child={child} busy={busy} run={run} onAccountChange={onAccountChange} setNotice={setNotice} />
          ))}
        </div>
      </section>

      {adding ? (
        <LinkChildCard
          title="Tambah anak"
          onCancel={() => setAdding(false)}
          onLinked={(data) => { setAdding(false); onAccountChange(data, data.child); setNotice(data.message); }}
        />
      ) : null}

      <div className="two-col">
        <section className="card">
          <h2 className="card-title">Data diri</h2>
          <form onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const data = await api.parentUpdateProfile(profile);
              onAccountChange(data);
              setNotice(data.message);
            });
          }}>
            <label className="field">
              <span className="label">Nama lengkap</span>
              <input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Nomor WhatsApp</span>
              <input className="input" inputMode="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              <span className="hint">Dipakai otomatis di setiap pesanan.</span>
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy}>Simpan</button>
          </form>
        </section>
        <section className="card">
          <h2 className="card-title">Ganti kata sandi</h2>
          <form onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const data = await api.parentChangePassword(pass);
              setPass({ oldPassword: '', newPassword: '' });
              setNotice(data.message);
            });
          }}>
            <label className="field">
              <span className="label">Kata sandi lama</span>
              <input className="input" type="password" autoComplete="current-password" value={pass.oldPassword} onChange={(e) => setPass({ ...pass, oldPassword: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Kata sandi baru</span>
              <input className="input" type="password" autoComplete="new-password" minLength={6} value={pass.newPassword} onChange={(e) => setPass({ ...pass, newPassword: e.target.value })} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy || pass.newPassword.length < 6}>Ganti kata sandi</button>
          </form>
        </section>
      </div>
    </main>
  );
}
