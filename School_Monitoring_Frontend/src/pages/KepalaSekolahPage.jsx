import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import { useRolePath, SignInRedirect } from '../utils/rolePaths.js';
import AppShell from '../components/layout/AppShell.jsx';
import { headmasterGroups } from '../components/layout/HeadmasterShell.jsx';
import SignatureField from '../components/common/SignatureField.jsx';
import SchoolEngagementsCard from '../components/avries/AvriesEngagementsCard.jsx';

const hmLoadEngagements = () => api.headmasterManagementEngagements();
const hmRespondEngagement = (id, payload) => api.headmasterManagementRespond(id, payload);

/**
 * KepalaSekolahPage - dashboard Kepala Sekolah (/kepala-sekolah), dibuat ringkas.
 *
 *   1. Beranda : kode sekolah, jumlah kelas/guru/siswa, dan School Visit sekolah.
 *   2. Kelas   : tambah atau hapus kelas.
 *   3. Guru    : buat akun guru, atur kelas yang diampu, aktif/nonaktif.
 *   4. Profil  : nama, NIP, dan tanda tangan untuk surat kunjungan.
 */

const TABS = ['monitoring', 'classes', 'teachers', 'profile'];

const PAY_LABEL = {
  paid: 'Lunas',
  waived: 'Lunas',
  dp_paid: 'DP 50%',
  waiting_verification: 'Dicek admin',
};

export default function KepalaSekolahPage({ brand }) {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null);
  // Belum masuk -> /masuk (terpadu); sudah masuk -> /kepala-sekolah.
  useRolePath('kepalaSekolah', Boolean(session), !booting);
  const [tab, setTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return TABS.includes(t) ? t : 'monitoring';
  });
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);
  const [busy, setBusy] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const [monitoring, setMonitoring] = useState(null);
  const [classes, setClasses] = useState([]);
  const [levelConfig, setLevelConfig] = useState(null);
  const [teachers, setTeachers] = useState([]);

  const [gradeLevel, setGradeLevel] = useState('');
  const [classCode, setClassCode] = useState('A');

  const [teacherForm, setTeacherForm] = useState({ name: '', email: '', phone: '', password: '', assigned_class: '' });
  const [createdCreds, setCreatedCreds] = useState(null);

  const [form, setForm] = useState({ name: '', nip: '' });
  const [signature, setSignature] = useState(null);

  const [welcome, setWelcome] = useState(() => {
    try {
      const raw = window.sessionStorage.getItem('nn.school.welcome');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  });

  const refreshAll = useCallback(async () => {
    const [mon, cls, tch] = await Promise.all([
      api.headmasterMonitoring().catch(() => null),
      api.headmasterClasses().catch(() => null),
      api.headmasterTeachers().catch(() => null),
    ]);
    setMonitoring(mon);
    const list = (cls && cls.classes) || [];
    setClasses(list);
    setLevelConfig((cls && cls.levelConfig) || null);
    if (cls && cls.levelConfig && cls.levelConfig.grades && cls.levelConfig.grades.length) {
      setGradeLevel((prev) => prev || String(cls.levelConfig.grades[0].value));
    }
    if (list.length) {
      setTeacherForm((prev) => (prev.assigned_class ? prev : { ...prev, assigned_class: list[0].name }));
    }
    setTeachers((tch && tch.teachers) || []);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.headmasterMe();
        setSession(data);
        setForm({ name: data.headmaster.name || '', nip: data.headmaster.nip || '' });
        setSignature(data.headmaster.signature || null);
        await refreshAll();
      } catch (err) {
        setSession(null);
      } finally {
        setBooting(false);
      }
    })();
  }, [refreshAll]);

  function goTab(key) {
    setTab(key);
    setError(null);
    setOk(null);
  }

  /** Jalankan aksi dengan status sibuk, pesan hasil, lalu muat ulang data. */
  async function run(key, action) {
    setBusy(key);
    setError(null);
    setOk(null);
    try {
      const message = await action();
      if (message) setOk(message);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function logout() {
    try { await api.headmasterLogout(); } catch (err) { /* abaikan */ }
    window.location.assign('/masuk');
  }

  async function copyText(key, text) {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch (err) { /* abaikan */ }
  }

  function dismissWelcome() {
    setWelcome(null);
    try { window.sessionStorage.removeItem('nn.school.welcome'); } catch (e) { /* abaikan */ }
  }

  function addClass(event) {
    event.preventDefault();
    if (!gradeLevel) return;
    run('add-class', async () => {
      const data = await api.headmasterCreateClass({
        grade_level: Number(gradeLevel),
        class_code: classCode.trim().toUpperCase(),
      });
      return data.message;
    });
  }

  function createTeacher(event) {
    event.preventDefault();
    setCreatedCreds(null);
    run('create-teacher', async () => {
      const res = await api.headmasterCreateTeacher(teacherForm);
      setCreatedCreds({ ...res.teacher, initialPassword: teacherForm.password });
      setTeacherForm((prev) => ({ ...prev, name: '', email: '', phone: '', password: '' }));
      return res.message;
    });
  }

  function randomPass() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < 8; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
    setTeacherForm((prev) => ({ ...prev, password: out }));
  }

  async function saveProfile(event) {
    event.preventDefault();
    setBusy('profile');
    setError(null);
    setOk(null);
    try {
      // Selalu kirim tanda tangan: kosong berarti dihapus.
      const data = await api.headmasterUpdate({ name: form.name, nip: form.nip, signature: signature || '' });
      setSession((prev) => ({ ...prev, headmaster: { ...prev.headmaster, ...data.headmaster } }));
      setSignature(data.headmaster.signature || null);
      setOk('Data kepala sekolah tersimpan.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  if (booting) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <div className="login-head">
            <div className="kicker">Kepala Sekolah</div>
            <div className="skeleton" style={{ width: '60%', height: 18 }} />
          </div>
          <div className="login-body">
            <div className="skeleton" />
            <div className="skeleton" style={{ width: '70%' }} />
          </div>
        </div>
      </div>
    );
  }

  if (!session) return <SignInRedirect />;

  const school = session.school || {};
  const headmaster = session.headmaster || {};
  const summary = (monitoring && monitoring.summary) || {
    totalClasses: classes.length,
    totalTeachers: teachers.length,
    activeTeachers: teachers.filter((t) => t.status === 'active').length,
    totalChildren: 0,
    totalSchoolVisits: 0,
  };
  const schoolVisits = (monitoring && monitoring.schoolVisits) || [];
  const gradeOptions = (levelConfig && levelConfig.grades)
    || [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `Kelas ${n}` }));

  return (
    <AppShell
      brand={brand}
      roleLabel="Kepala Sekolah"
      user={{ name: headmaster.name || 'Kepala Sekolah', subtitle: school.schoolName || headmaster.code || '' }}
      groups={headmasterGroups({ classCount: classes.length, teacherCount: teachers.length })}
      activeKey={tab}
      onSelect={goTab}
      onLogout={logout}
    >
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <h1 className="app-title">{school.schoolName || 'Kepala Sekolah'}</h1>
              <p className="app-sub">{headmaster.name || 'Kepala Sekolah'}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="page page-narrow">
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {ok ? <div className="alert alert-ok" role="status">{ok}</div> : null}

        {tab === 'monitoring' ? (
          <>
            {welcome ? (
              <div className="alert alert-ok" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <span>
                  <strong>{welcome.schoolName}</strong> aktif. Masuk berikutnya pakai{' '}
                  {welcome.headmasterEmail ? (<>email <code>{welcome.headmasterEmail}</code> atau </>) : null}
                  kode <code>{welcome.headmasterCode}</code>.
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={dismissWelcome}>Tutup</button>
              </div>
            ) : null}

            <section className="card">
              <h2 className="card-title">Kode sekolah</h2>
              <p className="card-desc">Bagikan ke guru agar akunnya tersambung ke sekolah.</p>
              <div className="toolbar" style={{ marginTop: 12 }}>
                <strong className="vm-code" style={{ fontSize: 18 }}>{school.accessCode || '-'}</strong>
                {school.accessCode ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => copyText('school', school.accessCode)}>
                    {copiedKey === 'school' ? 'Tersalin' : 'Salin kode'}
                  </button>
                ) : null}
              </div>

              <div className="vm-stats" style={{ marginTop: 16 }}>
                <article className="vm-stat">
                  <span className="vm-stat-label">Kelas</span>
                  <strong>{summary.totalClasses}</strong>
                </article>
                <article className="vm-stat">
                  <span className="vm-stat-label">Guru aktif</span>
                  <strong>{summary.activeTeachers}</strong>
                  <small>dari {summary.totalTeachers}</small>
                </article>
                <article className="vm-stat">
                  <span className="vm-stat-label">Siswa</span>
                  <strong>{summary.totalChildren}</strong>
                </article>
              </div>

              {!headmaster.hasSignature ? (
                <p className="hint" style={{ marginTop: 12 }}>
                  Tanda tangan belum diisi.{' '}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => goTab('profile')}>Isi di Profil</button>
                </p>
              ) : null}
            </section>

            <section className="card">
              <div className="card-head">
                <h2 className="card-title">School Visit</h2>
                <a className="btn btn-primary btn-sm" href="/school-visit">Ajukan</a>
              </div>
              {schoolVisits.length === 0 ? (
                <div className="empty" style={{ marginTop: 10 }}>Belum ada pengajuan.</div>
              ) : (
                <div className="table-wrap" style={{ marginTop: 10 }}>
                  <table className="data">
                    <thead>
                      <tr><th>Program</th><th>Peserta</th><th>Bayar</th><th>Tanggal</th></tr>
                    </thead>
                    <tbody>
                      {schoolVisits.slice(0, 8).map((v) => (
                        <tr key={v.id}>
                          <td>{v.program ? v.program.title : v.invoiceNumber}</td>
                          <td>{v.participants} anak</td>
                          <td>
                            <span className={`chip ${['paid', 'waived'].includes(v.paymentStatus) ? 'chip-ok' : 'chip-warn'}`}>
                              {PAY_LABEL[v.paymentStatus] || 'Belum bayar'}
                            </span>
                          </td>
                          <td>{v.scheduledDate || v.preferredDate || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <SchoolEngagementsCard load={hmLoadEngagements} respond={hmRespondEngagement} />
          </>
        ) : null}

        {tab === 'classes' ? (
          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Kelas ({classes.length})</h2>
              {classes.length === 0 ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy === 'seed'}
                  onClick={() => run('seed', async () => (await api.headmasterSeedClasses({})).message)}
                >
                  {busy === 'seed' ? 'Membuat...' : 'Buat kelas standar'}
                </button>
              ) : null}
            </div>

            <form onSubmit={addClass} className="toolbar" style={{ marginTop: 12 }}>
              <select
                className="select"
                value={gradeLevel}
                onChange={(event) => setGradeLevel(event.target.value)}
                aria-label="Tingkat"
              >
                {gradeOptions.map((g) => (
                  <option key={g.value} value={g.value}>{g.label}</option>
                ))}
              </select>
              <input
                className="input"
                style={{ maxWidth: 120 }}
                value={classCode}
                onChange={(event) => setClassCode(event.target.value.toUpperCase())}
                placeholder="A"
                maxLength={16}
                aria-label="Kode kelas"
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'add-class' || !gradeLevel}>
                {busy === 'add-class' ? 'Menambah...' : 'Tambah kelas'}
              </button>
            </form>

            {classes.length === 0 ? (
              <div className="empty" style={{ marginTop: 12 }}>Belum ada kelas.</div>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead>
                    <tr><th>Kelas</th><th>Wali kelas</th><th>Siswa</th><th style={{ textAlign: 'right' }}>Aksi</th></tr>
                  </thead>
                  <tbody>
                    {classes.map((row) => (
                      <tr key={row.id}>
                        <td><strong>{row.name}</strong></td>
                        <td>{row.homeroomTeacherName || <span className="vm-muted">Belum ada</span>}</td>
                        <td>{row.studentCount} anak</td>
                        <td className="actions">
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busy === `class-${row.id}` || row.studentCount > 0}
                            title={row.studentCount > 0 ? 'Masih ada siswa' : 'Hapus kelas'}
                            onClick={() => run(`class-${row.id}`, async () => {
                              await api.headmasterDeleteClass(row.id);
                              return `Kelas ${row.name} dihapus.`;
                            })}
                          >
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        {tab === 'teachers' ? (
          <>
            <section className="card">
              <h2 className="card-title">Tambah guru</h2>
              <p className="card-desc">
                Guru yang sudah punya akun cukup memasukkan kode sekolah <strong>{school.accessCode || '-'}</strong> di Profil.
              </p>
              <form onSubmit={createTeacher} style={{ marginTop: 12 }}>
                <div className="form-grid">
                  <label className="field">
                    <span className="label">Nama guru</span>
                    <input
                      className="input"
                      required
                      value={teacherForm.name}
                      onChange={(e) => setTeacherForm((prev) => ({ ...prev, name: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Kelas</span>
                    {classes.length > 0 ? (
                      <select
                        className="select"
                        required
                        value={teacherForm.assigned_class}
                        onChange={(e) => setTeacherForm((prev) => ({ ...prev, assigned_class: e.target.value }))}
                      >
                        {classes.map((cls) => (
                          <option key={cls.id} value={cls.name}>{cls.name}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="input"
                        required
                        placeholder="Contoh: 4A"
                        value={teacherForm.assigned_class}
                        onChange={(e) => setTeacherForm((prev) => ({ ...prev, assigned_class: e.target.value }))}
                      />
                    )}
                  </label>
                  <label className="field">
                    <span className="label">Email</span>
                    <input
                      type="email"
                      className="input"
                      required
                      value={teacherForm.email}
                      onChange={(e) => setTeacherForm((prev) => ({ ...prev, email: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span className="label">No WhatsApp</span>
                    <input
                      className="input"
                      placeholder="08xxxxxxxxxx"
                      value={teacherForm.phone}
                      onChange={(e) => setTeacherForm((prev) => ({ ...prev, phone: e.target.value }))}
                    />
                  </label>
                </div>
                <div className="toolbar" style={{ marginTop: 6 }}>
                  <input
                    type="text"
                    className="input grow"
                    required
                    minLength={6}
                    placeholder="Kata sandi awal (min. 6 karakter)"
                    aria-label="Kata sandi awal"
                    value={teacherForm.password}
                    onChange={(e) => setTeacherForm((prev) => ({ ...prev, password: e.target.value }))}
                  />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={randomPass}>Acak</button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'create-teacher'}>
                    {busy === 'create-teacher' ? 'Membuat...' : 'Buat akun'}
                  </button>
                </div>
              </form>

              {createdCreds ? (
                <div className="sv-audit-inline" style={{ marginTop: 14, padding: 12, display: 'grid', gap: 6 }}>
                  <strong>Akun siap: {createdCreds.name}</strong>
                  <div>Email: <strong>{createdCreds.email}</strong> · Sandi awal: <strong>{createdCreds.initialPassword}</strong></div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => copyText(
                        'cred',
                        `Akun Guru ${school.schoolName}\nKelas: ${createdCreds.assignedClass}\nMasuk: ${window.location.origin}/masuk\nEmail: ${createdCreds.email}\nSandi awal: ${createdCreds.initialPassword}`,
                      )}
                    >
                      {copiedKey === 'cred' ? 'Tersalin' : 'Salin pesan untuk guru'}
                    </button>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="card">
              <h2 className="card-title">Guru ({teachers.length})</h2>
              {teachers.length === 0 ? (
                <div className="empty" style={{ marginTop: 12 }}>Belum ada guru.</div>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data">
                    <thead>
                      <tr><th>Nama</th><th>Kelas</th><th>Status</th><th style={{ textAlign: 'right' }}>Aksi</th></tr>
                    </thead>
                    <tbody>
                      {teachers.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.name}</strong>
                            <div className="vm-muted">{t.email}</div>
                          </td>
                          <td>
                            {classes.length > 0 ? (
                              <select
                                className="select"
                                aria-label={`Kelas ${t.name}`}
                                disabled={busy === `t-${t.id}`}
                                value={t.assignedClass || ''}
                                onChange={(e) => run(`t-${t.id}`, async () => (
                                  (await api.headmasterUpdateTeacher(t.id, { assigned_class: e.target.value })).message
                                ))}
                              >
                                <option value="">Belum ada</option>
                                {classes.map((cls) => (
                                  <option key={cls.id} value={cls.name}>{cls.name}</option>
                                ))}
                              </select>
                            ) : (t.assignedClass || '-')}
                          </td>
                          <td>
                            <span className={`chip ${t.status === 'active' ? 'chip-ok' : 'chip-muted'}`}>
                              {t.status === 'active' ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="actions">
                            <button
                              type="button"
                              className={`btn btn-sm ${t.status === 'active' ? 'btn-ghost' : 'btn-primary'}`}
                              disabled={busy === `t-${t.id}`}
                              onClick={() => run(`t-${t.id}`, async () => (
                                (await api.headmasterUpdateTeacher(t.id, { status: t.status === 'active' ? 'inactive' : 'active' })).message
                              ))}
                            >
                              {t.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}

        {tab === 'profile' ? (
          <form onSubmit={saveProfile}>
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Profil & tanda tangan</h2>
                <span className={`chip ${headmaster.hasSignature ? 'chip-ok' : 'chip-warn'}`}>
                  {headmaster.hasSignature ? 'Sudah TTD' : 'Belum TTD'}
                </span>
              </div>
              <p className="card-desc">Dipakai pada surat kunjungan resmi.</p>
              <div className="form-grid" style={{ marginTop: 12 }}>
                <label className="field">
                  <span className="label">Nama lengkap</span>
                  <input
                    className="input"
                    required
                    value={form.name}
                    onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </label>
                <label className="field">
                  <span className="label">NIP (opsional)</span>
                  <input
                    className="input"
                    value={form.nip}
                    onChange={(event) => setForm((prev) => ({ ...prev, nip: event.target.value }))}
                  />
                </label>
              </div>
              <div className="field">
                <span className="label">Tanda tangan</span>
                <SignatureField value={signature} onChange={setSignature} />
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy === 'profile'}>
                {busy === 'profile' ? 'Menyimpan...' : 'Simpan'}
              </button>
              {headmaster.code ? (
                <p className="hint" style={{ marginTop: 12 }}>Kode masuk Kepala Sekolah: <strong>{headmaster.code}</strong></p>
              ) : null}
            </section>
          </form>
        ) : null}
      </main>
    </AppShell>
  );
}
