import React, { useMemo, useState } from 'react';
import api from '../api/client.js';
import TeacherMemberPage from './TeacherMemberPage.jsx';

/**
 * ProfilePage - Pusat Akun & Program Member Guru (/profil).
 *
 * Menggabungkan biodata pribadi Guru, status penugasan sekolah, ubah kata sandi,
 * serta Kartu Tanda Anggota Resmi (85,60 × 53,98 mm) & Program Member dalam
 * satu halaman terpadu.
 *
 * Data Kepala Sekolah (nama, NIP, tanda tangan, & kelola akun) tetap
 * dipisahkan ke Dashboard Eksekutif Kepala Sekolah (/kepala-sekolah).
 */
const LEVELS = [
  { value: 'PAUD', label: 'PAUD / TK' },
  { value: 'SD', label: 'SD / MI' },
  { value: 'SMP', label: 'SMP / MTs' },
  { value: 'SMA', label: 'SMA / SMK / MA' },
];

function resolveInitialHub() {
  const params = new URLSearchParams(window.location.search);
  const reqTab = (params.get('tab') || '').toLowerCase();
  if (
    reqTab === 'member'
    || reqTab === 'membership'
    || params.get('buy') === '1'
    || params.has('plan')
  ) {
    return { section: 'member', memberTab: 'membership' };
  }
  return { section: 'profile', memberTab: 'membership' };
}

export default function ProfilePage({ teacher, brand, onUpdated, onLogout, defaultSection = '' }) {
  const initialHub = useMemo(() => {
    const resolved = resolveInitialHub();
    if (defaultSection === 'member' && !new URLSearchParams(window.location.search).get('tab')) {
      return { ...resolved, section: 'member' };
    }
    return resolved;
  }, [defaultSection]);

  const [section, setSection] = useState(initialHub.section);
  const [memberSubTab, setMemberSubTab] = useState(initialHub.memberTab);
  const hasSchool = Boolean(teacher?.hasSchool);
  const membership = teacher?.membership || {};

  const [form, setForm] = useState({
    name: teacher.name || '',
    phone: teacher.phone || '',
    nip: teacher.nip || '',
    nuptk: teacher.nuptk || '',
    specialty: teacher.specialty || '',
    city: teacher.city || '',
    education_level: teacher.educationLevel || 'SD',
  });
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [switching, setSwitching] = useState(false);
  const schools = Array.isArray(teacher?.schools) ? teacher.schools : [];
  const [saving, setSaving] = useState(false);
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function openMemberSection(targetSubTab = 'membership') {
    setMemberSubTab(targetSubTab);
    setSection('member');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setOk(null);
    try {
      const payload = {
        name: form.name,
        phone: form.phone,
        nip: form.nip,
        nuptk: form.nuptk,
        specialty: form.specialty,
      };
      if (!hasSchool) {
        payload.city = form.city;
        payload.education_level = form.education_level;
      }
      const data = await api.updateProfile(payload);
      onUpdated(data.teacher);
      setOk('Profil akun berhasil diperbarui.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleJoinSchool(event) {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setError(null);
    setOk(null);
    try {
      const res = await api.joinSchool(joinCode);
      onUpdated(res.teacher);
      setOk(res.message);
      setJoinCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setJoining(false);
    }
  }

  async function handleSwitchSchool(sc) {
    setSwitching(true);
    setError(null);
    setOk(null);
    try {
      const res = await api.switchSchool(sc.schoolId);
      onUpdated(res.teacher);
      setOk(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSwitching(false);
    }
  }

  async function handleChangePassword(event) {
    event.preventDefault();
    setError(null);
    setOk(null);
    if (pwForm.newPassword.length < 6) {
      setError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.');
      return;
    }
    setPwBusy(true);
    try {
      await api.changePassword({
        oldPassword: pwForm.oldPassword,
        newPassword: pwForm.newPassword,
      });
      setPwForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
      setOk('Kata sandi akun berhasil diubah.');
    } catch (err) {
      setError(err.message);
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <h1 className="app-title">Profil Saya</h1>
              <p className="app-sub">
                {teacher.name} &bull; Kode Guru: <strong>{teacher.teacherCode || '-'}</strong>
                {teacher.schoolName ? ` • ${teacher.schoolName}` : ' • Akun Pribadi'}
              </p>
            </div>
            <div className="header-actions">
              {onLogout ? (
                <button
                  type="button"
                  className="btn btn-logout btn-sm"
                  onClick={onLogout}
                  title="Keluar / Logout dari akun"
                >
                  Keluar
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="page">
        {/* Navigasi Profil: Data Diri & Rekening Honor | Beli & Perpanjang Program Member */}
        <section className="card" style={{ padding: '14px 18px', marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <nav className="tabs" style={{ margin: 0 }}>
              <button
                type="button"
                className={`tab ${section === 'profile' ? 'is-active' : ''}`}
                onClick={() => setSection('profile')}
              >
                Data diri &amp; sekolah
              </button>
              <button
                type="button"
                className={`tab ${section === 'member' ? 'is-active' : ''}`}
                onClick={() => setSection('member')}
              >
                Beli atau perpanjang member
              </button>
            </nav>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className={membership.isMemberActive ? `tier-pill tier-${membership.tier}` : 'chip chip-muted'}>
                {membership.isMemberActive ? `Member ${membership.tierLabel}` : 'Status: Non-Member'}
              </span>
            </div>
          </div>
        </section>

        {/* Alur status akun guru */}
        <section className="card career" aria-labelledby="career-title">
          <h2 id="career-title" className="card-title">Perjalanan Anda di Kidversa</h2>
          <ol className="career-steps">
            <li className="career-step is-done">
              <span className="career-num">1</span>
              <div>
                <strong>Guru Sekolah</strong>
                <p>{teacher.hasSchool ? `Terhubung ke ${teacher.schoolName}.` : 'Belum gabung sekolah.'}</p>
              </div>
            </li>
            <li className={`career-step ${membership.isMemberActive ? 'is-done' : 'is-next'}`}>
              <span className="career-num">2</span>
              <div>
                <strong>Member guru</strong>
                <p>
                  {membership.isMemberActive
                    ? `Member ${membership.tierLabel} aktif.`
                    : 'E-Book, webinar, dan kartu anggota.'}
                </p>
                {!membership.isMemberActive ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setSection('member')}>Pilih paket member</button>
                ) : null}
              </div>
            </li>
          </ol>
        </section>

        {section === 'member' ? (
          <>
            <TeacherMemberPage
              embedded
              mode="checkoutOnly"
              teacher={teacher}
              brand={brand}
              onTeacherSync={onUpdated}
              initialTab={memberSubTab}
            />
          </>
        ) : (
          <div style={{ display: 'grid', gap: 16 }}>
            {error ? <div className="alert alert-error">{error}</div> : null}
            {ok ? <div className="alert alert-ok">{ok}</div> : null}

            {/* Ringkasan akun guru */}
            <section className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Ringkasan Akun Guru</h2>
                  <p className="card-desc">
                    Satu akun untuk semua layanan.
                  </p>
                </div>
                <span className="vm-code">{teacher.teacherCode || 'GR-XXXXX'}</span>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openMemberSection('membership')}
                >
                  {membership.isMemberActive ? 'Lihat Kartu Anggota & Benefit' : 'Buka Kartu & Beli Program Member'}
                </button>
              </div>
            </section>

            {/* Biodata Pribadi Guru */}
            <form onSubmit={save}>
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Data Pribadi</h2>
                    <p className="card-desc">Identitas resmi akun User Anda di portal Kidversa.</p>
                  </div>
                </div>

                <div className="form-grid" style={{ marginTop: 12 }}>
                  <div className="field">
                    <label className="label" htmlFor="p-name">Nama Lengkap *</label>
                    <input
                      id="p-name"
                      className="input"
                      value={form.name}
                      required
                      onChange={(event) => update('name', event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="p-phone">No WhatsApp</label>
                    <input
                      id="p-phone"
                      className="input"
                      value={form.phone}
                      placeholder="08xxxxxxxxxx"
                      onChange={(event) => update('phone', event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="p-nip">NIP Guru</label>
                    <input
                      id="p-nip"
                      className="input"
                      value={form.nip}
                      placeholder="Contoh: 198801012015032001"
                      onChange={(event) => update('nip', event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="p-nuptk">NUPTK (Opsional)</label>
                    <input
                      id="p-nuptk"
                      className="input"
                      value={form.nuptk}
                      placeholder="Nomor NUPTK"
                      onChange={(event) => update('nuptk', event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="p-spec">Bidang / Mapel Mengajar</label>
                    <input
                      id="p-spec"
                      className="input"
                      value={form.specialty}
                      placeholder="Mis. Guru Kelas SD / PAUD"
                      onChange={(event) => update('specialty', event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="p-email">Email masuk</label>
                    <input
                      id="p-email"
                      className="input"
                      readOnly
                      value={teacher.email || '-'}
                    />
                  </div>
                </div>

                {!hasSchool ? (
                  <div className="form-grid" style={{ marginTop: 4 }}>
                    <div className="field">
                      <label className="label" htmlFor="p-city">Domisili (Kota / Kabupaten)</label>
                      <input
                        id="p-city"
                        className="input"
                        value={form.city}
                        placeholder="Contoh: Kota Bandung"
                        onChange={(event) => update('city', event.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="label">Jenjang Mengajar</label>
                      <div className="mood-row">
                        {LEVELS.map((level) => (
                          <button
                            key={level.value}
                            type="button"
                            className={`mood-btn ${form.education_level === level.value ? 'is-active' : ''}`}
                            onClick={() => update('education_level', level.value)}
                          >
                            {level.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div style={{ marginTop: 12 }}>
                  <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
                    {saving ? 'Menyimpan...' : 'Simpan Profil'}
                  </button>
                </div>
              </section>
            </form>

            {/* Sekolah saya: satu akun bisa di banyak sekolah */}
            <section className="card" id="sekolah">
              <h2 className="card-title">Sekolah saya</h2>
              <p className="card-desc">
                Satu akun bisa dipakai di beberapa sekolah. Pilih sekolah yang sedang Anda pakai.
                Data Anak mengikuti sekolah aktif.
              </p>

              {schools.length ? (
                <ul className="ms-list">
                  {schools.map((sc) => (
                    <li key={sc.schoolId} className={sc.isActive ? 'is-active' : ''}>
                      <span className="ms-mark" aria-hidden="true">{String(sc.name || 'S').trim()[0]}</span>
                      <span className="ms-text">
                        <strong>{sc.name}</strong>
                        <small>{[sc.city, sc.assignedClass ? `Kelas ${sc.assignedClass}` : null, sc.code].filter(Boolean).join(' · ')}</small>
                      </span>
                      {sc.isActive ? (
                        <span className="chip chip-ok">Dipakai</span>
                      ) : (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={switching} onClick={() => handleSwitchSchool(sc)}>
                          Pakai
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="vm-empty">Belum terhubung ke sekolah. Akun pribadi tetap bisa memesan wisata dan menjadi fasilitator.</div>
              )}

              <form onSubmit={handleJoinSchool} className="ms-join">
                <label className="label" htmlFor="ms-code">{schools.length ? 'Tambah sekolah lain' : 'Gabung ke sekolah'}</label>
                <div className="ms-join-row">
                  <input
                    id="ms-code"
                    className="input"
                    placeholder="Kode sekolah, mis. SC-AB3CD"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  />
                  <button type="submit" className="btn btn-primary" disabled={joining || !joinCode.trim()}>
                    {joining ? 'Menghubungkan...' : 'Gabung'}
                  </button>
                </div>
                <p className="hint">Minta kode sekolah ke kepala sekolah. Atau berikan Kode User Anda <code>{teacher.teacherCode}</code> agar kepala sekolah menambahkan Anda.</p>
              </form>
            </section>

            {/* Keamanan Akun Guru */}
            <section className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Keamanan Akun (Ubah Kata Sandi)</h2>
                  <p className="card-desc">Perbarui kata sandi akun login Anda secara berkala.</p>
                </div>
              </div>
              <form onSubmit={handleChangePassword} style={{ marginTop: 12 }}>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="pw-old">Kata Sandi Lama *</label>
                    <input
                      id="pw-old"
                      type="password"
                      className="input"
                      required
                      value={pwForm.oldPassword}
                      onChange={(e) => setPwForm((prev) => ({ ...prev, oldPassword: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="pw-new">Kata Sandi Baru (min. 6 karakter) *</label>
                    <input
                      id="pw-new"
                      type="password"
                      className="input"
                      required
                      minLength={6}
                      value={pwForm.newPassword}
                      onChange={(e) => setPwForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="pw-confirm">Konfirmasi Kata Sandi Baru *</label>
                    <input
                      id="pw-confirm"
                      type="password"
                      className="input"
                      required
                      minLength={6}
                      value={pwForm.confirmPassword}
                      onChange={(e) => setPwForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-ghost btn-sm" disabled={pwBusy}>
                  {pwBusy ? 'Memproses...' : 'Perbarui Kata Sandi'}
                </button>
              </form>
            </section>
          </div>
        )}
      </main>
    </>
  );
}
