import React, { useEffect, useRef, useState } from 'react';
import api from '../api/client.js';

/**
 * SignInPage - satu halaman masuk untuk semua akun (/masuk).
 *
 * Pengguna tidak perlu memilih peran. Cukup isi email + kata sandi, atau
 * kode akses; server mengenali jenis akunnya lalu halaman ini mengarahkan
 * ke dashboard yang sesuai:
 *   email + kata sandi    -> User, Pengelola Wisata, atau Orang Tua
 *   HM-XXXXX              -> Kepala Sekolah
 *   kode akses anak       -> Orang Tua (tanpa akun)
 *   admin + kunci admin   -> Admin Kidversa
 *
 * Alamat lama /masuk/user, /masuk/kepala-sekolah, dst. tetap membuka
 * halaman ini, sehingga tautan dan bookmark lama tidak rusak.
 */

// Kode anak baru: 6-10 huruf kecil (mis. bakiro). Kode lama NN-XXXXX & HM-XXXXX tetap dikenali.
const CODE_PATTERN = /^(?:[A-Za-z]{2,3}-[A-Za-z0-9]{3,}|HM[A-Za-z0-9]{4,}|NN[A-Za-z0-9]{4,}|[a-z]{6,10})$/i;

/** Kunci penyimpanan yang dibaca halaman Admin & Orang Tua. */
const ADMIN_KEY_STORAGE = 'nn.admin.key';
const PARENT_CODE_STORAGE = 'nn.parent.code';

/** Awalan alamat milik tiap peran, dipakai untuk memeriksa ?next=. */
const ROLE_AREAS = {
  kepalaSekolah: ['/kepala-sekolah'],
  pengelolaWisata: ['/pengelola-wisata'],
  orangTua: ['/orang-tua'],
  admin: ['/admin'],
};
/** Halaman yang terbuka untuk semua peran (toko, School Visit). */
const SHARED_AREAS = ['/toko', '/school-visit'];
const OTHER_AREAS = ['/kepala-sekolah', '/pengelola-wisata', '/orang-tua', '/admin', '/masuk', '/daftar'];

function isAt(path, prefix) {
  const clean = path.split(/[?#]/)[0];
  return clean === prefix || clean.startsWith(`${prefix}/`);
}

/** Tujuan setelah masuk: ?next= bila cocok dengan peran, selain itu dashboard. */
function destinationFor(role, home) {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  const safe = next.startsWith('/') && !next.startsWith('//');
  if (safe && SHARED_AREAS.some((a) => isAt(next, a))) return next;
  if (safe) {
    const areas = ROLE_AREAS[role];
    if (areas ? areas.some((a) => isAt(next, a)) : !OTHER_AREAS.some((a) => isAt(next, a))) {
      return next;
    }
  }
  return home || '/';
}

/** Alamat lama per peran -> petunjuk singkat di atas formulir. */
function legacyHint() {
  const p = window.location.pathname;
  if (isAt(p, '/masuk/kepala-sekolah')) return 'Kepala sekolah cukup mengetik kode HM-XXXXX di bawah.';
  if (isAt(p, '/masuk/orang-tua')) return 'Orang tua bisa masuk dengan email, atau cukup kode anak dari wali kelas.';
  return '';
}

function storeSession(key, value) {
  try { window.sessionStorage.setItem(key, value); } catch (err) { /* abaikan */ }
}

export default function SignInPage({ brand }) {
  const [loginMode, setLoginMode] = useState(() => (
    isAt(window.location.pathname, '/masuk/kepala-sekolah') ? 'hmCode' : 'auto'
  )); // auto | hmCode | parentCode
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [active, setActive] = useState(null); // sesi yang sudah ada
  const [showHelp, setShowHelp] = useState(false);
  const idRef = useRef(null);
  const passRef = useRef(null);

  const trimmed = identifier.trim();
  const isCode = loginMode !== 'auto' || (!trimmed.includes('@') && CODE_PATTERN.test(trimmed));
  const needsPassword = !isCode;

  useEffect(() => {
    if (isAt(window.location.pathname, '/masuk/admin')) {
      window.location.replace('/admin');
    }
  }, []);

  // Sudah masuk? Tawarkan lanjut ke dashboard, tanpa memaksa.
  useEffect(() => {
    const controller = new AbortController();
    api.authSession(controller.signal)
      .then((data) => { if (data && data.role) setActive(data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (idRef.current) idRef.current.focus();
  }, []);

  function onKey(event) {
    if (event.getModifierState) setCapsOn(event.getModifierState('CapsLock'));
  }

  async function switchAccount() {
    try { await api.logout(); } catch (err) { /* tetap lanjut */ }
    try {
      window.sessionStorage.removeItem(ADMIN_KEY_STORAGE);
      window.sessionStorage.removeItem(PARENT_CODE_STORAGE);
    } catch (err) { /* abaikan */ }
    setActive(null);
    if (idRef.current) idRef.current.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (!trimmed) {
      setError(loginMode === 'auto' ? 'Isi alamat email Anda dulu.' : 'Isi kodenya dulu.');
      if (idRef.current) idRef.current.focus();
      return;
    }
    if (needsPassword && !password) {
      setError('Isi kata sandi Anda dulu.');
      if (passRef.current) passRef.current.focus();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.signIn({ identifier: trimmed, password: needsPassword ? password : '' });
      // Masuk baru: buang sisa identitas akun sebelumnya di tab ini.
      try {
        [PARENT_CODE_STORAGE, 'nn.parent.child', ADMIN_KEY_STORAGE, 'nn.school.welcome'].forEach((k) => window.sessionStorage.removeItem(k));
      } catch (err) { /* abaikan */ }
      if (data.role === 'admin' && data.adminKey) storeSession(ADMIN_KEY_STORAGE, data.adminKey);
      if (data.role === 'orangTua' && data.parentCode) storeSession(PARENT_CODE_STORAGE, data.parentCode);
      setSuccess(data);
      window.location.assign(destinationFor(data.role, data.home));
    } catch (err) {
      setError(err.message);
      setLoading(false);
      if (err.code === 'INVALID_CREDENTIALS' && passRef.current) {
        passRef.current.select();
      }
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card signin-simple">
        <main className="auth-main signin-main">
          <div className="signin-inner">
            <a href="/" className="signin-home">{brand.name}</a>
            <h2 className="auth-form-title">Masuk</h2>

            <div className="auth-segment" role="tablist" aria-label="Metode masuk" style={{ marginBottom: 14 }}>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'auto'}
                className={loginMode === 'auto' ? 'is-active' : ''}
                onClick={() => {
                  setLoginMode('auto');
                  setError(null);
                  window.setTimeout(() => idRef.current && idRef.current.focus(), 0);
                }}
              >
                Email
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'hmCode'}
                className={loginMode === 'hmCode' ? 'is-active' : ''}
                onClick={() => {
                  setLoginMode('hmCode');
                  setPassword('');
                  setError(null);
                  window.setTimeout(() => idRef.current && idRef.current.focus(), 0);
                }}
              >
                Kepala Sekolah
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'parentCode'}
                className={loginMode === 'parentCode' ? 'is-active' : ''}
                onClick={() => {
                  setLoginMode('parentCode');
                  setPassword('');
                  setError(null);
                  window.setTimeout(() => idRef.current && idRef.current.focus(), 0);
                }}
              >
                Kode Anak
              </button>
            </div>

            {active ? (
              <div className="signin-active" role="status">
                <div>
                  <strong>Anda sudah masuk sebagai {active.roleLabel}.</strong>
                  <span>Lanjutkan, atau pakai akun lain.</span>
                </div>
                <div className="signin-active-actions">
                  <a className="btn btn-primary btn-sm" href={destinationFor(active.role, active.home)}>Lanjutkan</a>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={switchAccount}>Pakai akun lain</button>
                </div>
              </div>
            ) : null}

            {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

            <form onSubmit={submit} className="auth-form" noValidate>
              <div className="field">
                <label className="label" htmlFor="si-id">
                  {loginMode === 'hmCode'
                    ? 'Kode Kepala Sekolah'
                    : loginMode === 'parentCode'
                      ? 'Kode Anak dari wali kelas'
                      : 'Alamat email'}
                </label>
                <input
                  id="si-id"
                  ref={idRef}
                  className={`input ${isCode ? 'auth-code-input' : ''}`}
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize={loginMode === 'hmCode' ? 'characters' : 'none'}
                  spellCheck={false}
                  placeholder={
                    loginMode === 'hmCode'
                      ? 'Contoh: HM-2JZQJ'
                      : loginMode === 'parentCode'
                        ? 'Contoh: bakiro'
                        : 'nama@email.com'
                  }
                  value={identifier}
                  onChange={(event) => { setIdentifier(event.target.value); if (error) setError(null); }}
                />
              </div>

              <div className={`signin-pass-wrap ${needsPassword ? 'is-open' : ''}`} aria-hidden={!needsPassword}>
                <div className="field">
                  <label className="label" htmlFor="si-pass">Kata sandi</label>
                  <div className="auth-pass">
                    <input
                      id="si-pass"
                      ref={passRef}
                      className="input"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      tabIndex={needsPassword ? 0 : -1}
                      onChange={(event) => { setPassword(event.target.value); if (error) setError(null); }}
                      onKeyUp={onKey}
                      onKeyDown={onKey}
                    />
                    <button
                      type="button"
                      className="auth-pass-btn"
                      onClick={() => setShowPass((v) => !v)}
                      aria-pressed={showPass}
                      tabIndex={needsPassword ? 0 : -1}
                    >
                      {showPass ? 'Sembunyikan' : 'Tampilkan'}
                    </button>
                  </div>
                  <div className="signin-pass-foot">
                    <span className="hint signin-caps" aria-live="polite">{capsOn ? 'Caps Lock sedang menyala.' : ''}</span>
                    <button
                      type="button"
                      className="auth-link signin-forgot"
                      onClick={() => setShowHelp((v) => !v)}
                      aria-expanded={showHelp}
                      tabIndex={needsPassword ? 0 : -1}
                    >
                      Lupa kata sandi?
                    </button>
                  </div>
                  {showHelp ? (
                    <div className="signin-help">Hubungi Admin untuk atur ulang.</div>
                  ) : null}
                </div>
              </div>

              <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={loading}>
                {loading ? (success ? 'Membuka halaman Anda...' : 'Sebentar...') : 'Masuk'}
              </button>
            </form>

            <p className="auth-switch-note">
              <a className="auth-link" href={`/daftar${window.location.search}`}>Daftar</a>
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
