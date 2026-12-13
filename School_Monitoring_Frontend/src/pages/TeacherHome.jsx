import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';
import FacilitatorShortcut from '../components/facilitator/FacilitatorShortcut.jsx';
import ChildrenPanel from '../components/teacher/ChildrenPanel.jsx';
import ClassPhotos from '../components/teacher/ClassPhotos.jsx';

/**
 * TeacherHome - Portal & Halaman Terpisah Praktik Kelas Guru.
 *
 * Setiap fungsi memiliki halaman sendiri di sidebar (tidak dicampur dalam satu layar):
 *   - `/`          : Dashboard Guru (ringkasan kelas ampuan + pintasan)
 *   - `/anak`      : Data Anak & Kelas
 *   - `/school-visit`: School Visit
 */

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }).format(new Date())
  );
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function resolveViewFromLocation() {
  const { pathname, search } = window.location;
  if (pathname.startsWith('/anak')) return 'children';
  if (new URLSearchParams(search).get('tab') === 'children') return 'children';
  return 'dashboard';
}

function resolveInitialClassFilter() {
  return new URLSearchParams(window.location.search).get('kelas') || '';
}

const VIEW_META = {
  dashboard: {
    title: 'Dashboard Guru',
    subtitle: 'Ringkasan kelas yang Anda ampu dan akses cepat.',
  },
  children: {
    title: 'Data Anak & Kelas',
    subtitle: 'Kelola daftar murid per kelas, kode akses orang tua, kenaikan kelas, dan impor Excel.',
  },
};

export default function TeacherHome({ teacher, meta, brand, onLogout, onTeacherSync }) {
  const [view, setView] = useState(resolveViewFromLocation);
  const [initialClassFilter] = useState(resolveInitialClassFilter);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(teacher?.hasSchool));
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [welcome, setWelcome] = useState(() => {
    try {
      const raw = window.sessionStorage.getItem('nn.school.welcome');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  });

  const hasSchool = Boolean(teacher?.hasSchool);
  const membership = teacher?.membership || {};

  const loadChildren = useCallback(async () => {
    if (!hasSchool) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await api.children());
    } catch (err) {
      if (err.status === 401) {
        onLogout();
        return;
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [hasSchool, onLogout]);

  useEffect(() => { loadChildren(); }, [loadChildren]);

  useEffect(() => {
    const syncView = () => setView(resolveViewFromLocation());
    window.addEventListener('popstate', syncView);
    return () => window.removeEventListener('popstate', syncView);
  }, []);

  function notify(message, type = 'ok') {
    setNotice({ message, type });
    window.setTimeout(() => setNotice(null), 4500);
  }

  function dismissWelcome() {
    setWelcome(null);
    try { window.sessionStorage.removeItem('nn.school.welcome'); } catch (e) { /* abaikan */ }
  }

  async function handleJoinSchool(event) {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const res = await api.joinSchool(joinCode);
      if (onTeacherSync && res.teacher) onTeacherSync(res.teacher);
      notify(res.message);
      setJoinCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setJoining(false);
    }
  }

  const children = (data && data.children) || [];
  const classes = (data && data.classes) || [];
  const totals = (data && data.totals) || { total: 0, activeCount: 0, withCode: 0 };

  /** Agregasi progres per kelas yang diampu guru (satu atau lebih kelas). */
  const classCards = useMemo(() => {
    const map = new Map();
    for (const cl of classes) {
      if (!cl.className) continue;
      map.set(cl.className, {
        className: cl.className,
        gradeLabel: cl.gradeLabel || '',
        total: 0,
      });
    }
    for (const ch of children) {
      if (ch.entryStatus === 'lulus') continue;
      const cls = ch.className || 'Tanpa Kelas';
      if (!map.has(cls)) {
        map.set(cls, {
          className: cls,
          gradeLabel: ch.gradeLabel || '',
          total: 0,
        });
      }
      const entry = map.get(cls);
      entry.total += 1;
    }
    if (teacher?.assignedClass) {
      for (const clsName of String(teacher.assignedClass).split(',').map((s) => s.trim()).filter(Boolean)) {
        if (!map.has(clsName)) {
          map.set(clsName, {
            className: clsName,
            gradeLabel: '',
            total: 0,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [classes, children, teacher]);

  const firstName = String(teacher.name || 'Guru').split(' ')[0];
  const activeCount = totals.activeCount ?? children.filter((c) => c.entryStatus !== 'lulus').length;
  const pageInfo = hasSchool ? (VIEW_META[view] || VIEW_META.dashboard) : null;

  return (
    <>
      <header className="app-header th-header no-print">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <h1 className="app-title">
                {hasSchool ? (view === 'dashboard' ? `${greeting()}, ${firstName}` : pageInfo.title) : `${greeting()}, ${firstName}`}
              </h1>
              <p className="app-sub">
                {hasSchool
                  ? [teacher.schoolName, teacher.assignedClass ? `Kelas ${teacher.assignedClass}` : ''].filter(Boolean).join(' · ')
                  : 'Belum terhubung ke sekolah'}
              </p>
            </div>
            <div className="header-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {hasSchool && view !== 'dashboard' ? (
                <a className="btn btn-ghost btn-sm" href="/">&larr; Beranda</a>
              ) : null}
              <a
                className={membership.isMemberActive ? `tier-pill tier-${membership.tier}` : 'btn btn-ghost btn-sm'}
                href={membership.isMemberActive ? '/member' : '/profil?tab=member'}
              >
                {membership.isMemberActive ? String(membership.tierLabel || '').replace(/^(Member\s+)?/, 'Member ') : 'Jadi member Kidversa'}
              </a>
            </div>
          </div>
        </div>
      </header>

      <main className="page">
        {hasSchool && view !== 'dashboard' ? null : <FacilitatorShortcut />}
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {notice ? (
          <div className={`alert ${notice.type === 'error' ? 'alert-error' : 'alert-ok'}`} role="status">
            {notice.message}
          </div>
        ) : null}

        {welcome ? (
          <section className="card welcome-banner">
            <div className="card-head">
              <div>
                <span className="chip chip-ok">Sekolah berhasil didaftarkan</span>
                <h2 className="card-title" style={{ marginTop: 8 }}>Selamat datang, {welcome.schoolName}</h2>
                <p className="card-desc">Simpan dua kode ini.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={dismissWelcome}>Tutup</button>
            </div>
            <div className="welcome-codes">
              <div><span>Kode sekolah (untuk guru)</span><strong>{welcome.schoolCode}</strong></div>
              <div><span>Kode kepala sekolah</span><strong>{welcome.headmasterCode}</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <a className="btn btn-primary btn-sm" href="/kepala-sekolah">Buka dashboard sekolah</a>
              </div>
            </div>
          </section>
        ) : null}

        {hasSchool ? (
          loading && !data ? (
            <div className="card">
              <div className="skeleton" style={{ width: '45%', height: 16 }} />
              <div className="skeleton" />
              <div className="skeleton" style={{ width: '72%' }} />
            </div>
          ) : view === 'dashboard' ? (
            /* ============================================================ */
            /* DASHBOARD KHUSUS GURU (1 ATAU LEBIH KELAS AMPUAN)            */
            /* ============================================================ */
            <>
              <section className="tq-grid" aria-label="Menu cepat">
                <a className="tq-tile is-primary" href="/anak">
                  <strong>Data Anak</strong>
                  <small>{activeCount} anak aktif</small>
                </a>
                <a className="tq-tile" href="/tiket/beli">
                  <strong>Pilih Wisata</strong>
                  <small>Eduventure</small>
                </a>
                <a className="tq-tile" href="/tiket">
                  <strong>Tiket Saya</strong>
                  <small>Pesanan wisata</small>
                </a>
                <a className="tq-tile" href="/school-visit">
                  <strong>School Visit</strong>
                  <small>Ajukan kunjungan</small>
                </a>
              </section>

              <ClassPhotos />

              <section className="card" style={{ marginTop: 16 }}>
                <h2 className="card-title">Kelas Anda</h2>
                {classCards.length === 0 ? (
                  <div className="empty" style={{ marginTop: 12 }}>
                    Belum ada anak di kelas Anda.
                    <div style={{ marginTop: 10 }}>
                      <a className="btn btn-primary" href="/anak">Tambah anak</a>
                    </div>
                  </div>
                ) : (
                  <div className="tdash-classes">
                    {classCards.map((c) => {
                      const encoded = encodeURIComponent(c.className);
                      return (
                        <article className="tdash-class-card" key={c.className}>
                          <div className="tdash-class-head">
                            <strong style={{ fontSize: '1.05rem' }}>{c.className}</strong>
                            <span className="chip chip-muted">{c.total} anak</span>
                          </div>
                          <div className="tdash-class-actions">
                            <a className="btn btn-primary btn-sm" href={`/anak?kelas=${encoded}`}>Data Anak</a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          ) : view === 'children' ? (
            /* ============================================================ */
            /* HALAMAN TERPISAH: DATA ANAK & KELAS                          */
            /* ============================================================ */
            <ChildrenPanel
              data={data}
              children={children}
              classes={classes}
              brand={brand}
              teacher={teacher}
              reload={loadChildren}
              notify={notify}
              initialClassFilter={initialClassFilter}
            />
          ) : null
        ) : (
          /* ---------- Akun guru belum terhubung sekolah ---------- */
          <>
            <section className="card th-onboard">
              <div className="th-onboard-head">
                <h2>Gabung ke sekolah</h2>
                <p className="card-desc">Masukkan kode sekolah dari kepala sekolah (contoh SC-12345).</p>
              </div>
              <form onSubmit={handleJoinSchool} className="th-join">
                <label className="sr-only" htmlFor="th-join-code">Kode sekolah</label>
                <input
                  id="th-join-code"
                  className="input auth-code-input"
                  placeholder="SC-XXXXX"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                />
                <button type="submit" className="btn btn-primary" disabled={joining || !joinCode.trim()}>
                  {joining ? 'Menghubungkan...' : 'Gabung'}
                </button>
              </form>
              <p className="card-desc" style={{ marginTop: 14 }}>
                Belum punya kode? Beri kepala sekolah kode guru Anda: <strong>{teacher.teacherCode || '-'}</strong>
              </p>
            </section>
          </>
        )}
      </main>
    </>
  );
}
