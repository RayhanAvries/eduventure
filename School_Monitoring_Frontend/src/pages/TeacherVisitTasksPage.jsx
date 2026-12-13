import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api/client.js';
import BoothLauncher from '../components/booth/BoothLauncher.jsx';
import PayoutBankAccountCard from '../components/common/PayoutBankAccountCard.jsx';
import FacilitatorHonorCard from '../components/facilitator/FacilitatorHonorCard.jsx';
import { DateBadge, dayLabel, fullDate, useToasts } from '../components/facilitator/FxParts.jsx';
import '../styles/facilitator.css';

/**
 * Portal Fasilitator (/fasilitator/*), tanpa langkah-langkah:
 *   /fasilitator          Panggilan, lalu dua fokus: kunjungan kosong dan penilaian anak
 *   /fasilitator/riwayat  Riwayat tugas & Catatan BAP (alias lama: /fasilitator/bap)
 *   /fasilitator/rekening Rekening honor
 * Notifikasi memakai polling ringan (/facilitator/pulse) setiap 15 detik
 * saat halaman terlihat; perubahan memunculkan pesan dan notifikasi HP.
 */

const PULSE_MS = 15000;

function resolveSection(pathname = window.location.pathname) {
  if (pathname.startsWith('/fasilitator/bap') || pathname.startsWith('/fasilitator/riwayat')) return 'riwayat';
  if (pathname.startsWith('/fasilitator/rekening')) return 'rekening';
  return 'beranda';
}

function kindOf(sourceType) {
  if (sourceType === 'school_visit') return { label: 'School Visit', cls: 'is-sv' };
  if (sourceType === 'ticket_visit') return { label: 'Wisata', cls: '' };
  if (sourceType === 'manual' || sourceType === 'manual_call') return { label: 'Dari Admin', cls: '' };
  return { label: 'Tugas', cls: '' };
}

/** Peran dan asal tugas dari catatan panggilan. */
function roleOf(call) {
  return /^Tim/.test(call.note || '') ? 'Tim pos' : 'Fasilitator utama';
}

function originOf(call) {
  const note = call.note || '';
  if (/Admin/.test(note)) return 'Dari Admin';
  if (/otomatis/i.test(note)) return 'Otomatis';
  if (/sendiri/i.test(note)) return 'Diambil sendiri';
  return '';
}

/** Halaman penilaian anak per wahana untuk satu kunjungan. */
function assessHref(call) {
  return `/fasilitator/penilaian/${call.sourceType === 'school_visit' ? 'school-visit' : 'wisata'}/${call.sourceId}`;
}

function stripPrefix(title = '') {
  return String(title).replace(/^(School Visit|Kunjungan Wisata):\s*/i, '');
}

function groupByDay(items, dateKey) {
  const map = new Map();
  for (const item of items) {
    const key = String(item[dateKey] || '').slice(0, 10) || 'none';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return [...map.entries()];
}

function notifyDevice(title, body) {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted' || !document.hidden) return;
    // eslint-disable-next-line no-new
    new window.Notification(title, { body, tag: 'kidversa-fasilitator' });
  } catch (err) { /* notifikasi perangkat opsional */ }
}

/** Tanda kehadiran: muncul begitu QR PIC rombongan dipindai di pintu masuk. */
function Arrival({ item }) {
  if (!item.arrivedCount) return null;
  return <span className="fx-arrived">PIC sudah tiba · {item.arrivedCount}/{item.childCount} anak hadir</span>;
}

function progressText(progress) {
  return `${progress ? progress.assessed : 0}/${progress ? progress.total : 0} misi`;
}

export default function TeacherVisitTasksPage({ teacher, onTeacherSync }) {
  const [section, setSection] = useState(() => resolveSection());
  const [home, setHome] = useState(null);
  const [baps, setBaps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [focus, setFocus] = useState(() => new URLSearchParams(window.location.search).get('tab') || '');
  const [freshKeys, setFreshKeys] = useState(() => new Set());
  const [savingPayout, setSavingPayout] = useState(false);
  const [notifPerm, setNotifPerm] = useState(() => (typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'));
  const [assessVisit, setAssessVisit] = useState(null);
  const [assessBusy, setAssessBusy] = useState(false);
  const [assessError, setAssessError] = useState('');
  const [booth, setBooth] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const { push: pushToast, node: toastNode } = useToasts();
  const seen = useRef(null);
  const version = useRef('');

  useEffect(() => {
    const onPop = () => setSection(resolveSection());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const applyHome = useCallback((data, { announce = false } = {}) => {
    if (!data) return;
    const keys = new Set([
      ...(data.pendingCalls || []).map((c) => `call-${c.id}`),
      ...(data.openJobs || []).map((j) => `job-${j.key}`),
    ]);
    if (seen.current && announce) {
      const added = [...keys].filter((k) => !seen.current.has(k));
      if (added.length) {
        setFreshKeys(new Set(added));
        const newCalls = (data.pendingCalls || []).filter((c) => added.includes(`call-${c.id}`));
        const newJobs = (data.openJobs || []).filter((j) => added.includes(`job-${j.key}`));
        if (newCalls.length) {
          const text = newCalls.length === 1 ? `Panggilan baru: ${stripPrefix(newCalls[0].title)}` : `${newCalls.length} panggilan baru`;
          pushToast(text);
          notifyDevice('Panggilan fasilitator', text);
        }
        if (newJobs.length) {
          const text = newJobs.length === 1 ? `Tugas terbuka: ${newJobs[0].title}` : `${newJobs.length} tugas terbuka baru`;
          pushToast(text);
          notifyDevice('Tugas terbuka', text);
        }
      }
    }
    seen.current = keys;
    version.current = data.version || '';
    setHome(data);
  }, [pushToast]);

  const loadHome = useCallback(async ({ announce = false, signal } = {}) => {
    try {
      const data = await api.facilitatorHome(signal);
      applyHome(data, { announce });
      setLoadError('');
    } catch (err) {
      if (err.name !== 'AbortError') setLoadError(err.message);
    }
  }, [applyHome]);

  const loadBaps = useCallback(async (signal) => {
    try {
      const res = await api.facilitatorBaps(signal);
      setBaps((res && res.baps) || []);
    } catch (err) {
      if (err.name !== 'AbortError') setLoadError(err.message);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.all([loadHome({ signal: controller.signal }), section === 'riwayat' ? loadBaps(controller.signal) : null])
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [loadHome, loadBaps, section]);

  // Notifikasi realtime ringan: cek tanda versi, muat ulang bila berubah.
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (document.hidden || stopped) return;
      try {
        const pulse = await api.facilitatorPulse();
        if (!stopped && pulse && pulse.version && pulse.version !== version.current) {
          await loadHome({ announce: true });
        }
      } catch (err) { /* jaringan putus sesaat: coba lagi di putaran berikutnya */ }
    };
    const timer = window.setInterval(tick, PULSE_MS);
    const onVisible = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadHome]);

  async function act(key, fn, okText) {
    setBusy(key);
    try {
      const res = await fn();
      if (res && res.version) applyHome(res);
      else await loadHome();
      pushToast((res && res.message) || okText, 'ok');
      return res;
    } catch (err) {
      pushToast(err.message, 'error');
      return null;
    } finally {
      setBusy('');
    }
  }

  const respond = (call, status) => act(
    `call-${call.id}`,
    () => api.facilitatorRespondCall(call.id, { status }),
    status === 'hadir' ? 'Siap. Masuk ke jadwal Anda.' : 'Tercatat berhalangan.'
  );

  const claim = (job) => act(`job-${job.key}`, () => api.facilitatorClaim(job.sourceType, job.sourceId), 'Tugas diambil.');
  const joinTeam = (job) => act(`team-${job.key}`, () => api.facilitatorTeamJoin(job.sourceType, job.sourceId), 'Bergabung sebagai tim.');

  const toggleAuto = () => act(
    'auto',
    () => api.facilitatorSetPrefs({ autoAssign: !(home && home.prefs && home.prefs.autoAssign) }),
    'Pengaturan tersimpan.'
  );

  async function enableNotif() {
    if (!('Notification' in window)) return;
    const perm = await window.Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') pushToast('Notifikasi aktif. Kami kabari saat ada panggilan atau tugas baru.', 'ok');
  }

  async function savePayoutAccount(payload) {
    setSavingPayout(true);
    try {
      const data = await api.updateProfile(payload);
      if (onTeacherSync && data && data.teacher) onTeacherSync(data.teacher);
      pushToast('Rekening tersimpan.', 'ok');
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setSavingPayout(false);
    }
  }

  // ------------------------------------------------ penilaian School Visit
  async function openAssessment(visitId) {
    setAssessBusy(true);
    setAssessError('');
    try {
      const detail = await api.schoolVisitAssignmentDetail(visitId);
      setAssessVisit(detail);
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setAssessBusy(false);
    }
  }

  async function removePhoto(photo) {
    if (!assessVisit || !window.confirm('Hapus foto ini?')) return;
    setPhotoBusy(true);
    try {
      const detail = await api.schoolVisitDeletePhoto(assessVisit.visit.id, photo.id);
      setAssessVisit((prev) => (prev ? { ...prev, photos: detail.photos || [] } : prev));
    } catch (err) {
      setAssessError(err.message);
    } finally {
      setPhotoBusy(false);
    }
  }

  const pending = (home && home.pendingCalls) || [];
  const schedule = (home && home.schedule) || [];
  const openJobs = (home && home.openJobs) || [];
  const teamJobs = (home && home.teamJobs) || [];
  const programs = (home && home.programs) || [];
  const limit = (home && home.limit) || null;
  const past = (home && home.past) || [];
  const isCertified = Boolean(home && home.isCertified);
  const autoOn = Boolean(home && home.prefs && home.prefs.autoAssign);
  const firstName = String((teacher && teacher.name) || 'Fasilitator').split(' ')[0];
  const scheduleDays = useMemo(() => groupByDay(schedule, 'visitDate'), [schedule]);
  // Fasilitator bisa bertugas untuk banyak sekolah sekaligus.
  const schoolsServed = useMemo(() => [...new Set([...schedule, ...past]
    .map((j) => j.groupName || j.schoolName || j.institutionName)
    .filter(Boolean))], [schedule, past]);

  const hero = (
    <section className="fx-hero no-print">
      <div style={{ position: 'relative', zIndex: 1 }}>
        <h1>
          {section === 'beranda' && `Halo, ${firstName}`}
          {section === 'riwayat' && 'Riwayat tugas'}
          {section === 'rekening' && 'Rekening honor'}
        </h1>
        {section === 'beranda' ? null : (
          <p>{section === 'riwayat' ? 'Dari tugas yang Anda jalankan.' : 'Untuk pencairan honor.'}</p>
        )}
      </div>
      <div className="fx-hero-actions">
        {section === 'beranda' && isCertified ? (
          <button
            type="button"
            className={`fx-switch ${autoOn ? 'is-on' : ''}`}
            onClick={toggleAuto}
            disabled={busy === 'auto'}
            aria-pressed={autoOn}
            title="Tugas sesuai sertifikat dikirim otomatis."
          >
            <span className="fx-switch-track" />
            Tugas otomatis
          </button>
        ) : null}
        {section === 'beranda' && notifPerm === 'default' ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={enableNotif}>Aktifkan notifikasi</button>
        ) : null}
        {section === 'riwayat' ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>Cetak catatan tugas</button>
        ) : null}
      </div>
    </section>
  );

  if (loading && !home) {
    return (
      <main className="fx-page">
        {hero}
        <section className="fx-card"><div className="skeleton" style={{ width: '40%', height: 16 }} /><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></section>
      </main>
    );
  }

  // ---------------------------------------------------------------- kunci sertifikat
  const expired = programs.filter((p) => p.certExpired);
  const soon = programs.filter((p) => p.certExpiringSoon);
  const sv = (home && home.schoolVisit) || null;
  const nameOf = (p) => (p.courseType === 'school_visit' ? 'School Visit' : p.venueName);
  const lockCards = (
    <>
      {expired.map((p) => (
        <section key={p.id} className="fx-lock">
          <span className="fx-lock-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <div>
            <strong>{nameOf(p)} terkunci</strong>
            <span>Sertifikat habis.</span>
          </div>
          <a className="btn btn-primary" href={`/fasilitator/program?id=${p.id}`}>Perpanjang</a>
        </section>
      ))}
      {soon.map((p) => (
        <div key={p.id} className="alert alert-warn">
          Sertifikat {nameOf(p)} habis {p.certDaysLeft ? `dalam ${p.certDaysLeft} hari` : 'hari ini'}.
        </div>
      ))}
      {sv && !sv.certified && !expired.some((p) => p.courseType === 'school_visit') && sv.waiting ? (
        <section className="fx-lock is-soft">
          <div>
            <strong>{sv.waiting} School Visit mencari fasilitator</strong>
            <span>Perlu sertifikat School Visit.</span>
          </div>
          <a className="btn btn-ghost" href="/fasilitator/program?kategori=schoolvisit">Ikut pelatihan</a>
        </section>
      ) : null}
    </>
  );

  // ---------------------------------------------------------------- kartu
  const today = (home && home.today) || '';
  const tab = focus || (schedule.some((c) => String(c.visitDate).slice(0, 10) === today) || !openJobs.length ? 'nilai' : 'kosong');
  const place = (item) => [item.time || (item.visitTime || '').slice(0, 5), item.locationName, item.participantCount || item.participants ? `${item.participantCount || item.participants} anak` : ''].filter(Boolean).join(' · ');

  const limitNote = limit && (limit.paused || (limit.maxPerMonth && limit.usedThisMonth >= limit.maxPerMonth)) ? (
    <div className="alert alert-warn">
      {limit.paused ? 'Admin sedang menjeda tugas baru Anda.' : `Batas bulan ini penuh (${limit.usedThisMonth}/${limit.maxPerMonth}).`}
    </div>
  ) : null;

  const callsCard = pending.length ? (
    <section className="fx-calls" aria-label="Panggilan">
      {pending.map((call) => {
        const isBusy = busy === `call-${call.id}`;
        return (
          <article key={call.id} className={`fx-call ${freshKeys.has(`call-${call.id}`) ? 'is-new' : ''}`}>
            <DateBadge value={call.visitDate} />
            <div className="fx-call-body">
              <small>Panggilan{originOf(call) ? ` · ${originOf(call)}` : ''} · {roleOf(call)}</small>
              <strong>{stripPrefix(call.title)}</strong>
              <span>{place(call)}</span>
            </div>
            <div className="fx-call-actions">
              <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => respond(call, 'hadir')}>Bisa</button>
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => respond(call, 'tidak_hadir')}>Tidak</button>
            </div>
          </article>
        );
      })}
    </section>
  ) : null;

  const jobRow = (job, { label, run, key }) => {
    const isBusy = busy === key;
    return (
      <article key={key} className={`fx-row ${freshKeys.has(`job-${job.key}`) ? 'is-new' : ''}`}>
        <DateBadge value={job.date} />
        <div className="fx-row-body">
          <strong>{job.title}</strong>
          <span>{place(job)}</span>
          <span className={`fx-tag ${job.sourceType === 'school_visit' ? 'is-sv' : ''}`}>{job.kind}</span>
        </div>
        <button type="button" className="btn btn-primary" disabled={isBusy} onClick={run}>{isBusy ? '...' : label}</button>
      </article>
    );
  };

  const openList = (
    <>
      {openJobs.map((job) => jobRow(job, { label: 'Ambil', run: () => claim(job), key: `job-${job.key}` }))}
      {isCertified && teamJobs.length ? (
        <>
          <h3 className="fx-sub">Bantu tim</h3>
          {teamJobs.map((job) => jobRow(job, { label: 'Gabung', run: () => joinTeam(job), key: `team-${job.key}` }))}
        </>
      ) : null}
      {!openJobs.length && !(isCertified && teamJobs.length) ? (
        <div className="fx-empty">
          <strong>{isCertified ? 'Tidak ada kunjungan kosong' : 'Belum punya sertifikat'}</strong>
          {isCertified ? null : <a className="btn btn-primary btn-sm" href="/fasilitator/program">Pilih program</a>}
        </div>
      ) : null}
    </>
  );

  const assessList = schedule.length ? scheduleDays.map(([day, items]) => (
    <div className="fx-day" key={day}>
      <span className="fx-day-label">{day === today ? 'Hari ini' : day === 'none' ? 'Tanpa tanggal' : dayLabel(day)}</span>
      {items.map((c) => (
        <article key={c.id} className="fx-row is-assess">
          <div className="fx-row-body">
            <strong>{stripPrefix(c.title)}</strong>
            <span>{place(c)}</span>
            <Arrival item={c} />
          </div>
          <a className="btn btn-primary fx-assess" href={assessHref(c)}>Nilai anak</a>
          <div className="fx-row-links">
            {c.sourceType === 'school_visit' ? (
              <button type="button" className="fx-link" disabled={assessBusy} onClick={() => openAssessment(c.sourceId)}>Foto</button>
            ) : null}
            <button
              type="button"
              className="fx-link"
              disabled={busy === `call-${c.id}`}
              onClick={() => { if (window.confirm('Batalkan tugas ini? Tugas akan dibuka lagi untuk fasilitator lain.')) respond(c, 'tidak_hadir'); }}
            >
              Batalkan
            </button>
          </div>
        </article>
      ))}
    </div>
  )) : <div className="fx-empty"><strong>Belum ada anak untuk dinilai</strong></div>;

  const focusCard = (
    <section className="fx-card">
      <div className="fx-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'kosong'} onClick={() => setFocus('kosong')}>
          <b>{openJobs.length}</b> Kunjungan kosong
        </button>
        <button type="button" role="tab" aria-selected={tab === 'nilai'} onClick={() => setFocus('nilai')}>
          <b>{schedule.length}</b> Nilai anak
        </button>
      </div>
      {tab === 'kosong' ? openList : assessList}
    </section>
  );

  return (
    <>
      <main className="fx-page">
        {hero}
        {loadError ? <div className="alert alert-error">{loadError}</div> : null}

        {section === 'beranda' ? (
          <section className="fx-flow-card no-print" aria-label="Alur tugas fasilitator">
            <ol className="fx-flow">
              <li><b>1</b><span>Terima tugas</span></li>
              <li><b>2</b><span>Datang &amp; absen</span></li>
              <li><b>3</b><span>Nilai anak</span></li>
              <li><b>4</b><span>Selesai &amp; honor</span></li>
            </ol>
            <p>
              Tugas bisa datang dari sekolah mana saja.
              {schoolsServed.length ? ` Anda melayani ${schoolsServed.length} sekolah/rombongan: ${schoolsServed.slice(0, 3).join(', ')}${schoolsServed.length > 3 ? ', dan lainnya' : ''}.` : ''}
            </p>
          </section>
        ) : null}

        {section === 'beranda' ? (
          <div className="fx-focus">
            {limitNote}
            {callsCard}
            {focusCard}
            {lockCards}
          </div>
        ) : null}

        {section === 'riwayat' ? (
          <>
            {past.length ? (
              <section className="fx-card no-print">
                <div className="fx-card-head"><h2>Tugas selesai</h2></div>
                <div className="fx-history">
                  {past.map((c) => (
                    <div key={c.id} className="fx-history-row">
                      <span className="fx-muted">{fullDate(c.visitDate)}</span>
                      <strong>{stripPrefix(c.title)}</strong>
                      <span className={`fx-tag ${kindOf(c.sourceType).cls}`}>{kindOf(c.sourceType).label}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="fx-card">
              <div className="fx-card-head">
                <h2>Catatan kerja per tugas <span className={`fx-count ${baps.length ? '' : 'is-zero'}`}>{baps.length}</span></h2>
              </div>
              {baps.length === 0 ? (
                <div className="fx-empty"><strong>Belum ada catatan</strong></div>
              ) : (
                <div className="fx-history">
                  {baps.map((bap) => (
                    <div key={bap.id} className="fx-history-row">
                      <span className="fx-muted">{fullDate(bap.activityDate)}</span>
                      <div style={{ minWidth: 0 }}>
                        <strong>{bap.activityTitle}</strong>
                        <div className="fx-muted">{[bap.locationName, bap.workSummary].filter(Boolean).join(' · ')}</div>
                      </div>
                      <span className="fx-muted" style={{ fontSize: 11.5 }}>{bap.bapNumber}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}

        {section === 'rekening' ? (
          <div style={{ width: '100%' }}>
            <FacilitatorHonorCard />
            <PayoutBankAccountCard
              bankName={(teacher && teacher.payoutBankName) || ''}
              accountNumber={(teacher && teacher.payoutAccountNumber) || ''}
              accountHolder={(teacher && teacher.payoutAccountHolder) || ''}
              defaultHolder={(teacher && teacher.name) || ''}
              saving={savingPayout}
              onSave={savePayoutAccount}
            />
          </div>
        ) : null}
      </main>

      {toastNode}

      {assessVisit ? (
        <div className="fm-assess-overlay" role="dialog" aria-modal="true" aria-label="Foto School Visit">
          <div className="fm-assess-modal">
            <div className="fm-assess-head">
              <div>
                <span className="fm-role">Foto School Visit</span>
                <h2>{assessVisit.visit.schoolName}</h2>
                <p>{assessVisit.visit.program ? assessVisit.visit.program.title : '-'} · {assessVisit.visit.participants} peserta</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAssessVisit(null)}>Tutup</button>
            </div>

            {assessError ? <div className="alert alert-error">{assessError}</div> : null}

            <section className="sv-booth-sec">
              <div className="sv-booth-head">
                <div>
                  <strong>Foto photobooth</strong>
                  <p>Pilih nama anak di photobooth, fotonya masuk ke lembar mereka.</p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setBooth(true)}
                >
                  Buka photobooth
                </button>
              </div>
              {(assessVisit.photos || []).length ? (
                <div className="sv-booth-grid">
                  {assessVisit.photos.map((photo) => (
                    <figure key={photo.id}>
                      <img src={api.schoolVisitPhotoUrl(photo.url)} alt="Foto photobooth School Visit" loading="lazy" />
                      <button type="button" className="btn btn-ghost btn-sm" disabled={photoBusy} onClick={() => removePhoto(photo)}>Hapus</button>
                    </figure>
                  ))}
                </div>
              ) : <p className="hint">Belum ada foto.</p>}
            </section>

            <div className="fm-assess-actions">
              <span className="hint">Badge diberikan di menu Nilai Anak.</span>
              <button type="button" className="btn btn-primary" onClick={() => setAssessVisit(null)}>Selesai</button>
            </div>
          </div>
        </div>
      ) : null}

      {booth && assessVisit ? (
        <BoothLauncher create={() => api.facilitatorBooth('school_visit', assessVisit.visit.id)} onClose={() => { setBooth(false); openAssessment(assessVisit.visit.id); }} />
      ) : null}
    </>
  );
}

