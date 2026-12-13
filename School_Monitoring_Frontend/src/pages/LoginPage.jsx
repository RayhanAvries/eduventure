import React, { useEffect, useRef, useState } from 'react';
import api from '../api/client.js';
import RegionAutocomplete from '../components/common/RegionAutocomplete.jsx';
import AddressFields, { EMPTY_ADDRESS, addressError } from '../components/common/AddressFields.jsx';

/**
 * LoginPage - Halaman DAFTAR (masuk ada di SignInPage, /masuk).
 *
 * Alur (konsep berbayar):
 *   1. KEPALA SEKOLAH mendaftarkan sekolah lebih dulu -> dapat kode sekolah
 *      dan kode kepala sekolah.
 *   2. Superadmin Kidversa mengaktifkan lisensi.
 *   3. GURU bergabung memakai kode sekolah.
 *
 * Alamat (tiap tab punya alamat sendiri):
 *   /daftar, /daftar/user  daftar akun pribadi / guru
 *   /daftar/sekolah        daftarkan sekolah (kepala sekolah)
 * Pendaftaran pengelola wisata (/daftar/wisata) dan orang tua
 * (/daftar/orang-tua) ada di portal masing-masing.
 */
const LEVELS = [
  { value: 'PAUD', label: 'PAUD / TK' },
  { value: 'SD', label: 'SD / MI' },
  { value: 'SMP', label: 'SMP / MTs' },
  { value: 'SMA', label: 'SMA / SMK / MA' },
];

const MODES = [
  { key: 'register', label: 'Saya Guru / Umum', path: '/daftar/user' },
  { key: 'school', label: 'Saya Kepala Sekolah', path: '/daftar/sekolah' },
];

function modeFromPath(pathname = window.location.pathname) {
  if (pathname.startsWith('/daftar/sekolah')) return 'school';
  return 'register';
}

/** Teks panel kiri berubah mengikuti tab agar pengguna tahu apa yang didapat. */
const MODE_INTRO = {
  register: {
    title: 'Buat akun baru',
    lead: 'Cukup 4 isian: nama, email, kata sandi, dan kota. Selebihnya boleh diisi nanti.',
    points: ['Gratis dan cepat', 'Bisa langsung beli tiket wisata', 'Punya kode sekolah? Boleh dimasukkan sekarang atau nanti'],
  },
  school: {
    title: 'Daftarkan sekolah Anda',
    lead: 'Untuk Kepala Sekolah. Setelah mendaftar, Anda langsung masuk dan mendapat kode yang bisa dibagikan ke guru.',
    points: ['Langsung masuk, tanpa menunggu', 'Dapat kode untuk guru bergabung', 'Siap mengatur kelas dan guru'],
  },
};

const EMPTY_TEACHER = {
  name: '',
  email: '',
  password: '',
  phone: '',
  nip: '',
  nuptk: '',
  specialty: '',
  city: '',
  education_level: 'SD',
  school_code: '',
  assigned_class: '',
};
const EMPTY_SCHOOL = {
  school_name: '',
  city: '',
  school_address: '',
  address_parts: EMPTY_ADDRESS,
  education_level: 'SD',
  headmaster_name: '',
  headmaster_nip: '',
  phone: '',
  account_name: '',
  email: '',
  password: '',
};

export default function LoginPage({ brand, onLoggedIn }) {
  const [mode, setMode] = useState(() => modeFromPath()); // login | register | school
  const [teacherForm, setTeacherForm] = useState(EMPTY_TEACHER);
  const [schoolForm, setSchoolForm] = useState(EMPTY_SCHOOL);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const errorRef = useRef(null);

  // Formulir panjang: gulir ke pesan galat agar pengguna langsung melihatnya.
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      errorRef.current.focus({ preventScroll: true });
    }
  }, [error]);
  const [notice, setNotice] = useState(null);
  const [registered, setRegistered] = useState(null);
  const [schoolLookup, setSchoolLookup] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Tombol kembali/maju peramban tetap sinkron dengan tab.
  useEffect(() => {
    const onPop = () => setMode(modeFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function switchMode(next) {
    const target = MODES.find((item) => item.key === next);
    if (target && window.location.pathname !== target.path) {
      window.history.pushState({}, '', `${target.path}${window.location.search}`);
    }
    setMode(next);
    setError(null);
    setNotice(null);
    setRegistered(null);
  }

  async function lookupCode(rawCode) {
    const clean = String(rawCode || '').trim().toUpperCase();
    setSchoolLookup(null);
    setLookupError('');
    if (clean.length < 5) return;
    try {
      const info = await api.schoolByCode(clean);
      setSchoolLookup(info);
      if (info.classes && info.classes.length > 0) {
        setTeacherForm((prev) => ({
          ...prev,
          assigned_class: prev.assigned_class || info.classes[0].name,
        }));
      }
    } catch (err) {
      setLookupError(err.message);
    }
  }

  async function submitTeacher(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await api.register({
        ...teacherForm,
        school_code: teacherForm.school_code.trim().toUpperCase(),
      });
      onLoggedIn(data.teacher);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function submitSchool(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    const addrProblem = addressError(schoolForm.address_parts);
    if (addrProblem) {
      setError(`Alamat sekolah belum lengkap: ${addrProblem}`);
      setLoading(false);
      return;
    }
    try {
      const data = await api.registerSchool({
        ...schoolForm,
        city: schoolForm.address_parts.city,
        country: schoolForm.address_parts.country,
        province: schoolForm.address_parts.province,
        district: schoolForm.address_parts.district,
        village: schoolForm.address_parts.village,
        postal_code: schoolForm.address_parts.postalCode,
        street: schoolForm.address_parts.street,
        account_name: schoolForm.headmaster_name,
      });
      if (data.autoLoggedInHeadmaster) {
        try {
          window.sessionStorage.setItem('nn.school.welcome', JSON.stringify({
            schoolName: data.school.name,
            schoolCode: data.codes.schoolCode,
            headmasterCode: data.codes.headmasterCode,
            headmasterEmail: data.headmaster?.email || schoolForm.email || '',
          }));
        } catch (e) { /* abaikan */ }
        window.location.replace('/kepala-sekolah');
        return;
      }
      if (data.teacher && data.autoLoggedIn) {
        onLoggedIn(data.teacher);
        return;
      }
      setRegistered(data);
      setNotice(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const intro = MODE_INTRO[mode] || MODE_INTRO.register;
  const ticketIntent = /^\/tiket\//.test(new URLSearchParams(window.location.search).get('next') || '');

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
            <div>
              <strong>{brand.name}</strong>
              <span>{brand.tagline}</span>
            </div>
          </div>
          <h1 className="auth-title">{intro.title}</h1>
          <p className="auth-lead">{intro.lead}</p>
          <ul className="auth-points">
            {intro.points.map((point) => (
              <li key={point}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
                {point}
              </li>
            ))}
          </ul>

          <div className="auth-hub">
            <div className="auth-hub-title">Sudah punya akun?</div>
            <a className="signin-aside-cta" href={`/masuk${window.location.search}`}>
              <span>
                <strong>Masuk</strong>
                <small>Satu halaman masuk untuk semua akun</small>
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </a>
          </div>
        </aside>

        <main className="auth-main">
          <div className="auth-tabs auth-tabs-2" role="tablist" aria-label="Jenis pendaftaran">
            {MODES.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={mode === item.key}
                className={`auth-tab ${mode === item.key ? 'is-active' : ''}`}
                onClick={() => switchMode(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {ticketIntent ? (
            <div className="alert alert-info">
              Buat akun dulu, lalu Anda langsung diarahkan ke pembelian tiket. Sudah punya akun? <a href={`/masuk${window.location.search}`}>Masuk</a>.
            </div>
          ) : null}
          {error ? <div className="alert alert-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</div> : null}
          {notice ? <div className="alert alert-info">{notice}</div> : null}

          {mode === 'register' ? (
            <form onSubmit={submitTeacher} className="auth-form">
              <h2 className="auth-form-title">Buat akun</h2>
              <p className="auth-form-sub">
                Isi yang bertanda * saja. Sisanya boleh dilewati.
              </p>
              <div className="auth-section-label">1. Siapa Anda</div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="t-name">Nama lengkap *</label>
                  <input
                    id="t-name" className="input" required autoComplete="name"
                    value={teacherForm.name}
                    onChange={(event) => setTeacherForm((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="t-phone">Nomor WhatsApp (boleh kosong)</label>
                  <input
                    id="t-phone" className="input" placeholder="08xxxxxxxxxx" inputMode="tel" autoComplete="tel"
                    value={teacherForm.phone}
                    onChange={(event) => setTeacherForm((prev) => ({ ...prev, phone: event.target.value }))}
                  />
                </div>
              </div>
              <RegionAutocomplete
                id="t-city"
                value={teacherForm.city}
                onChange={({ city }) => setTeacherForm((prev) => ({ ...prev, city }))}
              />

              <div className="auth-section-label">2. Untuk masuk nanti</div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="t-email">Email *</label>
                  <input
                    id="t-email" type="email" className="input" required autoComplete="email"
                    value={teacherForm.email}
                    onChange={(event) => setTeacherForm((prev) => ({ ...prev, email: event.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="t-pass">Kata sandi *</label>
                  <div className="auth-pass">
                    <input
                      id="t-pass" type={showPass ? 'text' : 'password'} className="input" required minLength={6} autoComplete="new-password"
                      value={teacherForm.password}
                      onChange={(event) => setTeacherForm((prev) => ({ ...prev, password: event.target.value }))}
                    />
                    <button type="button" className="auth-pass-btn" onClick={() => setShowPass((v) => !v)} aria-pressed={showPass}>
                      {showPass ? 'Sembunyikan' : 'Tampilkan'}
                    </button>
                  </div>
                  <p className="hint">Minimal 6 huruf atau angka. Mudah diingat, tapi jangan dibagikan.</p>
                </div>
              </div>
              <details style={{ marginTop: 14 }} className="auth-more">
                <summary>Punya kode sekolah atau data mengajar? (boleh dilewati)</summary>
                <div className="field" style={{ marginTop: 12 }}>
                  <label className="label" htmlFor="t-code">Kode sekolah dari Kepala Sekolah</label>
                  <div className="auth-inline">
                    <input
                      id="t-code" className="input auth-code-input" placeholder="SC-XXXXX"
                      value={teacherForm.school_code}
                      onChange={(event) => {
                        const val = event.target.value.toUpperCase();
                        setTeacherForm((prev) => ({ ...prev, school_code: val }));
                        if (val.length >= 8) lookupCode(val);
                        else { setSchoolLookup(null); setLookupError(''); }
                      }}
                    />
                    <button type="button" className="btn btn-ghost" onClick={() => lookupCode(teacherForm.school_code)}>
                      Periksa
                    </button>
                  </div>
                  {schoolLookup ? (
                    <div className="alert alert-ok" style={{ marginTop: 8, marginBottom: 0 }}>
                      Terhubung ke <strong>{schoolLookup.school.name}</strong> ({schoolLookup.school.city}, jenjang {schoolLookup.school.educationLevel})
                    </div>
                  ) : null}
                  {lookupError ? (
                    <div className="alert alert-error" style={{ marginTop: 8, marginBottom: 0 }}>{lookupError}</div>
                  ) : null}
                </div>
                <div className="field">
                  <label className="label" htmlFor="t-level">Mengajar di jenjang</label>
                  <select
                    id="t-level" className="select"
                    value={teacherForm.education_level}
                    onChange={(event) => setTeacherForm((prev) => ({ ...prev, education_level: event.target.value }))}
                  >
                    {LEVELS.map((lvl) => (
                      <option key={lvl.value} value={lvl.value}>{lvl.label}</option>
                    ))}
                  </select>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="t-nip">NIP</label>
                    <input
                      id="t-nip" className="input" inputMode="numeric"
                      value={teacherForm.nip}
                      onChange={(event) => setTeacherForm((prev) => ({ ...prev, nip: event.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="t-nuptk">NUPTK</label>
                    <input
                      id="t-nuptk" className="input" inputMode="numeric"
                      value={teacherForm.nuptk}
                      onChange={(event) => setTeacherForm((prev) => ({ ...prev, nuptk: event.target.value }))}
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="t-specialty">Bidang / mapel mengajar</label>
                  <input
                    id="t-specialty" className="input" placeholder="Mis. Guru kelas, IPA, Bahasa Indonesia"
                    value={teacherForm.specialty}
                    onChange={(event) => setTeacherForm((prev) => ({ ...prev, specialty: event.target.value }))}
                  />
                </div>
              </details>
              <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={loading}>
                {loading ? 'Sebentar...' : (teacherForm.school_code.trim() ? 'Daftar dan gabung sekolah' : 'Daftar sekarang')}
              </button>
              <p className="auth-switch-note">
                Sudah punya akun? <a className="auth-link" href={`/masuk${window.location.search}`}>Masuk</a>
              </p>
            </form>
          ) : null}

          {mode === 'school' ? (
            registered ? (
              <div className="auth-form">
                <div className="alert alert-ok">
                  <strong>{registered.data.school.name}</strong> berhasil terdaftar.
                </div>
                <div className="invite-box">
                  <div>
                    <span className="label">Kode sekolah (bagikan ke guru Anda)</span>
                    <div className="invite-code">{registered.data.codes.schoolCode}</div>
                  </div>
                </div>
                <div className="invite-box">
                  <div>
                    <span className="label">Kode Kepala Sekolah (simpan, dipakai untuk masuk)</span>
                    <div className="invite-code">{registered.data.codes.headmasterCode}</div>
                  </div>
                  <a className="btn btn-primary btn-sm" href="/kepala-sekolah">Buka halaman sekolah</a>
                </div>
                <p className="hint">
                  Guru bergabung setelah sekolah diaktifkan Admin.
                </p>
                <a className="btn btn-ghost btn-block" href="/masuk">
                  Ke halaman masuk
                </a>
              </div>
            ) : (
              <form onSubmit={submitSchool} className="auth-form">
                <h2 className="auth-form-title">Daftarkan sekolah</h2>
                <p className="auth-form-sub">
               Isi data sekolah dan akun.</p>

                <div className="auth-section-label">1. Sekolah Anda</div>
                <div className="field">
                  <label className="label" htmlFor="s-name">Nama sekolah *</label>
                  <input
                    id="s-name" className="input" required placeholder="Mis. SD Negeri 1 Bandung"
                    value={schoolForm.school_name}
                    onChange={(event) => setSchoolForm((prev) => ({ ...prev, school_name: event.target.value }))}
                  />
                </div>
                <fieldset className="auth-fieldset">
                  <legend className="label">Alamat sekolah</legend>
                  <AddressFields
                    idPrefix="s-addr"
                    required
                    streetLabel="Jalan dan nomor sekolah"
                    value={schoolForm.address_parts}
                    onChange={(parts, fullText) => setSchoolForm((prev) => ({
                      ...prev,
                      address_parts: parts,
                      city: parts.city,
                      school_address: fullText,
                    }))}
                  />
                </fieldset>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="s-phone">Nomor WhatsApp sekolah (boleh kosong)</label>
                    <input
                      id="s-phone" className="input" placeholder="08xxxxxxxxxx" inputMode="tel"
                      value={schoolForm.phone}
                      onChange={(event) => setSchoolForm((prev) => ({ ...prev, phone: event.target.value }))}
                    />
                  </div>
                </div>
                <div className="field">
                  <span className="label" id="s-level-label">Jenjang</span>
                  <div className="auth-segment" role="radiogroup" aria-labelledby="s-level-label">
                    {LEVELS.map((level) => (
                      <button
                        key={level.value}
                        type="button"
                        role="radio"
                        aria-checked={schoolForm.education_level === level.value}
                        className={schoolForm.education_level === level.value ? 'is-active' : ''}
                        onClick={() => setSchoolForm((prev) => ({ ...prev, education_level: level.value }))}
                      >
                        {level.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="s-head">Nama kepala sekolah *</label>
                    <input
                      id="s-head" className="input" required
                      value={schoolForm.headmaster_name}
                      onChange={(event) => setSchoolForm((prev) => ({ ...prev, headmaster_name: event.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-nip">NIP (boleh kosong)</label>
                    <input
                      id="s-nip" className="input" inputMode="numeric"
                      value={schoolForm.headmaster_nip}
                      onChange={(event) => setSchoolForm((prev) => ({ ...prev, headmaster_nip: event.target.value }))}
                    />
                  </div>
                </div>

                <div className="auth-section-label">2. Untuk masuk nanti</div>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="s-email">Email *</label>
                    <input
                      id="s-email"
                      type="email"
                      className="input"
                      required
                      placeholder="kepsek@sekolah.sch.id"
                      value={schoolForm.email}
                      onChange={(event) => setSchoolForm((prev) => ({ ...prev, email: event.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-pass">Kata sandi *</label>
                    <div className="auth-pass">
                      <input
                        id="s-pass"
                        type={showPass ? 'text' : 'password'}
                        className="input"
                        required
                        minLength={6}
                        placeholder="Minimal 6 huruf atau angka"
                        value={schoolForm.password}
                        onChange={(event) => setSchoolForm((prev) => ({ ...prev, password: event.target.value }))}
                      />
                      <button type="button" className="auth-pass-btn" onClick={() => setShowPass((v) => !v)}>
                        {showPass ? 'Sembunyikan' : 'Tampilkan'}
                      </button>
                    </div>
                  </div>
                </div>
                <p className="hint" style={{ marginTop: -4 }}>
                  Anda juga akan mendapat kode HM-XXXXX sebagai cara masuk alternatif.
                </p>

                <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={loading}>
                  {loading ? 'Sebentar...' : 'Daftarkan sekolah'}
                </button>
                <p className="auth-switch-note">
                  Sudah punya akun? <a className="auth-link" href="/masuk">Masuk</a>
                </p>
              </form>
            )
          ) : null}
          <div className="auth-footer-links">
            <span>Mengelola tempat wisata? <a href="/daftar/wisata">Daftar sebagai pengelola wisata</a></span>
            <span>Orang tua siswa? <a href="/daftar/orang-tua">Daftar sebagai orang tua</a></span>
          </div>
        </main>
      </div>
    </div>
  );
}
