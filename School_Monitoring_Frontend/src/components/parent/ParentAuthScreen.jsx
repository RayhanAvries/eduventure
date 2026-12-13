import React, { useState } from 'react';
import api from '../../api/client.js';

const TABS = [
  { key: 'login', label: 'Masuk' },
  { key: 'register', label: 'Daftar akun' },
  { key: 'code', label: 'Pakai kode saja' },
];

const POINTS = [
  'Lihat perkembangan anak dari sekolah',
  'Lihat petualangan dan kartu SIP anak',
  'Bayar kunjungan dan belanja dengan mudah',
];

/**
 * ParentAuthScreen - pendaftaran akun Portal Orang Tua (/daftar/orang-tua).
 * Masuk (email atau kode anak) memakai halaman masuk terpadu /masuk.
 *
 * - Masuk     : email + kata sandi.
 * - Daftar    : data orang tua + kode anak (nama anak ditarik otomatis).
 * - Kode saja : cara lama tanpa akun (untuk melihat sekilas).
 */
export default function ParentAuthScreen({ brand, initialCode = '', onAccount, onCode, codeError, codeLoading }) {
  // Masuk (email atau kode anak) kini lewat /masuk; layar ini khusus pendaftaran.
  const [tab, setTab] = useState('register');
  const [login, setLogin] = useState({ email: '', password: '' });
  const [reg, setReg] = useState({ name: '', email: '', phone: '', password: '', code: '', relation: 'Ibu' });
  const [codeInput, setCodeInput] = useState(initialCode);
  const [childPreview, setChildPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [showPass, setShowPass] = useState(false);

  function switchTab(key) {
    setTab(key);
    setError(null);
  }

  async function submitLogin(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAccount(await api.parentLogin(login));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function previewChild() {
    if (reg.code.trim().length < 4) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.parentPreviewChild(reg.code.trim().toLowerCase());
      setChildPreview(data.child);
    } catch (err) {
      setChildPreview(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAccount(await api.parentRegister({ ...reg, code: reg.code.trim().toLowerCase() }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function submitCode(event) {
    event.preventDefault();
    onCode(codeInput);
  }

  const shownError = tab === 'code' ? codeError : error;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <aside className="auth-aside">
          <a href="/" className="auth-back">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            Kembali ke beranda
          </a>
          <div className="auth-brand">
            <span className="rnav-logo" aria-hidden="true">{(brand.name || 'K').trim()[0]}</span>
            <div><strong>{brand.name}</strong><span>Portal orang tua</span></div>
          </div>
          <h1 className="auth-title">Pantau anak dalam satu akun</h1>
          <p className="auth-lead">Hubungkan anak dengan kode dari wali kelas.</p>
          <ul className="auth-points">
            {POINTS.map((point) => (
              <li key={point}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
                {point}
              </li>
            ))}
          </ul>
        </aside>

        <main className="auth-main">
          {shownError ? <div className="alert alert-error" role="alert">{shownError}</div> : null}

          {tab === 'login' ? (
            <form onSubmit={submitLogin} className="auth-form">
              <h2 className="auth-form-title">Masuk akun orang tua</h2>
              <p className="auth-form-sub">Gunakan email yang Anda pakai saat mendaftar.</p>
              <div className="field">
                <label className="label" htmlFor="pl-email">Email</label>
                <input id="pl-email" className="input" type="email" autoComplete="email" required
                  value={login.email} onChange={(e) => setLogin({ ...login, email: e.target.value })} />
              </div>
              <div className="field">
                <label className="label" htmlFor="pl-pass">Kata sandi</label>
                <input id="pl-pass" className="input" type={showPass ? 'text' : 'password'} autoComplete="current-password" required
                  value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />
                <label className="check-row" style={{ marginTop: 6 }}>
                  <input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
                  <span>Tampilkan kata sandi</span>
                </label>
              </div>
              <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={busy}>
                {busy ? 'Memeriksa...' : 'Masuk'}
              </button>
              <p className="auth-switch-note">
                Belum punya akun? <button type="button" className="link-btn" onClick={() => switchTab('register')}>Daftar sekarang</button>
              </p>
            </form>
          ) : null}

          {tab === 'register' ? (
            <form onSubmit={submitRegister} className="auth-form">
              <h2 className="auth-form-title">Buat akun orang tua</h2>
              <p className="auth-form-sub">Gratis. Isi yang bertanda * saja.</p>
              <div className="auth-section-label">1. Siapa Anda</div>
              <div className="field">
                <label className="label" htmlFor="pr-name">Nama lengkap *</label>
                <input id="pr-name" className="input" required autoComplete="name"
                  value={reg.name} onChange={(e) => setReg({ ...reg, name: e.target.value })} />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label className="label" htmlFor="pr-email">Email *</label>
                  <input id="pr-email" className="input" type="email" required autoComplete="email"
                    value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="pr-phone">Nomor WhatsApp *</label>
                  <input id="pr-phone" className="input" inputMode="tel" required placeholder="08xxxxxxxxxx" autoComplete="tel"
                    value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} />
                </div>
              </div>
              <div className="auth-section-label">2. Untuk masuk nanti</div>
              <div className="field">
                <label className="label" htmlFor="pr-pass">Kata sandi *</label>
                <input id="pr-pass" className="input" type={showPass ? 'text' : 'password'} required minLength={6} autoComplete="new-password"
                  value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} />
                <span className="hint">Minimal 6 huruf atau angka. Jangan dibagikan ke orang lain.</span>
              </div>

              <div className="auth-section-label">3. Hubungkan anak (boleh dilewati)</div>
              <div className="field">
                <label className="label" htmlFor="pr-code">Kode anak dari wali kelas</label>
                <div className="link-child-form" style={{ marginTop: 0 }}>
                  <input id="pr-code" className="input auth-code-input" placeholder="bakiro" autoComplete="off"
                    value={reg.code}
                    onChange={(e) => { setReg({ ...reg, code: e.target.value.toLowerCase() }); setChildPreview(null); }}
                    onBlur={previewChild} />
                  <button type="button" className="btn btn-ghost" onClick={previewChild} disabled={busy || reg.code.trim().length < 4}>
                    Periksa
                  </button>
                </div>
                {childPreview ? (
                  <div className="child-chip">
                    Anak ditemukan: <strong>{childPreview.name}</strong>
                    {childPreview.className ? ` · Kelas ${childPreview.className}` : ''}
                  </div>
                ) : (
                  <span className="hint">Belum punya kodenya? Kosongkan saja, bisa ditambah nanti.</span>
                )}
              </div>
              {reg.code ? (
                <div className="field">
                  <label className="label" htmlFor="pr-rel">Hubungan dengan anak</label>
                  <select id="pr-rel" className="select" value={reg.relation} onChange={(e) => setReg({ ...reg, relation: e.target.value })}>
                    <option>Ibu</option>
                    <option>Ayah</option>
                    <option>Wali</option>
                  </select>
                </div>
              ) : null}

              <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={busy}>
                {busy ? 'Sebentar...' : 'Daftar sekarang'}
              </button>
              <p className="auth-switch-note">
                Sudah punya akun atau kode anak? <a className="auth-link" href="/masuk">Masuk di sini</a>
              </p>
            </form>
          ) : null}

          {tab === 'code' ? (
            <form onSubmit={submitCode} className="auth-form">
              <h2 className="auth-form-title">Masuk dengan kode anak</h2>
              <p className="auth-form-sub">Tanpa akun. Cocok untuk melihat sekilas. Untuk belanja yang lebih praktis, buat akun.</p>
              <div className="field">
                <label className="label" htmlFor="p-code">Kode akses anak</label>
                <input id="p-code" className="input auth-code-input parent-code-input" placeholder="bakiro"
                  value={codeInput} autoComplete="off"
                  onChange={(e) => setCodeInput(e.target.value.toLowerCase())} />
              </div>
              <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={codeLoading}>
                {codeLoading ? 'Memeriksa kode...' : 'Buka portal anak'}
              </button>
              <p className="auth-switch-note">Kode hilang atau tidak berlaku? Hubungi wali kelas anak Anda.</p>
            </form>
          ) : null}
        </main>
      </div>
    </div>
  );
}
