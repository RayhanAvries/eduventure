import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';
import BankPaymentFlowCard from '../components/common/BankPaymentFlowCard.jsx';
import FocusPage, { useFocusPage } from '../components/common/FocusPage.jsx';
import TeacherRegionPicker from '../components/teacher/TeacherRegionPicker.jsx';
import { CertificateSafeZoneView } from '../components/admin/TeacherTrainingAdminPanel.jsx';
import { ProgressBar, fullDate, programStatus, useToasts } from '../components/facilitator/FxParts.jsx';
import { moneyIdr } from '../utils/proof.js';
import {
  SchoolVisitStops,
  distanceKm,
  distanceLabel,
} from '../components/facilitator/ProgramLocations.jsx';
import '../styles/member.css';
import '../styles/facilitator.css';

/**
 * Program Fasilitator (/fasilitator/program), TANPA langkah-langkah.
 *   - Tanpa ?id : Program saya + semua program (bebas memilih apa saja).
 *   - Dengan ?id: satu halaman program: buka akses (kode gratis atau bayar),
 *                 materi, sertifikat, dan wilayah tugas.
 * Hanya pembayaran yang memakai langkah (di dalam BankPaymentFlowCard).
 * Alamat lama /fasilitator/pelatihan/* dan /pelatihan tetap terbuka di sini.
 */

const EMPTY_PREFS = { province: '', city: '', preferredVenueId: null, selectedTopics: [] };

const CATEGORY_INFO = {
  schoolvisit: {
    label: 'School Visit',
    lead: 'Bertugas dengan datang langsung ke sekolah pemesan, berpindah dari satu sekolah ke sekolah lain.',
  },
};

function money(v) {
  return `Rp ${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
}

/** Kartu ala kelas: pita warna berisi judul, isi singkat, lalu satu tombol. */
function ClassCard({ type, title, place, meta, children, footer, onOpen }) {
  const sv = type === 'schoolvisit';
  const Head = onOpen ? 'button' : 'div';
  return (
    <article className={`cl-card ${sv ? 'is-sv' : ''}`}>
      <Head
        {...(onOpen ? { type: 'button', onClick: onOpen } : {})}
        className="cl-card-band"
      >
        <span className="cl-card-kind">{sv ? 'School Visit' : 'Eduventure'}</span>
        <strong className="cl-card-title">{title}</strong>
        {place ? <span className="cl-card-place">{place}</span> : null}
      </Head>
      {meta || children ? (
        <div className="cl-card-body">
          {meta ? <span className="fx-muted">{meta}</span> : null}
          {children}
        </div>
      ) : null}
      <div className="cl-card-foot">{footer}</div>
    </article>
  );
}

const LESSON_LABELS = {
  video: 'Video',
  article: 'Bacaan',
  document: 'Dokumen',
  quiz: 'Kuis',
};

function numParam(params, key) {
  const raw = params.get(key);
  const n = raw ? Number(raw) : null;
  return Number.isFinite(n) && n > 0 ? n : null;
}

const MODE_LABEL = { online: 'Online', offline: 'Offline', both: 'Online / offline' };

/** Status kelas satu wisata untuk fasilitator yang sedang masuk. */
function venueStatus(v) {
  if (!v.enrollmentId) return { cls: '', label: 'Belum ikut' };
  return programStatus({
    ...v,
    status: v.enrollmentStatus,
    isSettled: ['paid', 'waived'].includes(v.paymentStatus),
  });
}

function routeId() {
  return numParam(new URLSearchParams(window.location.search), 'id');
}

/** Halaman daftar: beranda (pilih wisata), satu wisata, School Visit, atau satu program School Visit. */
function routeView() {
  const params = new URLSearchParams(window.location.search);
  const sv = numParam(params, 'sv');
  const k = params.get('kategori');
  return {
    sv,
    wisata: sv ? null : numParam(params, 'wisata'),
    kategori: sv ? 'schoolvisit' : (k === 'schoolvisit' ? k : null),
  };
}

function prefsFromTraining(training) {
  if (!training) return EMPTY_PREFS;
  const p = training.preferences || {};
  return {
    province: p.province || '',
    city: p.city || '',
    preferredVenueId: p.preferredVenueId || null,
    selectedTopics: (p.selectedTopics || []).map((t) => t.code),
  };
}

/**
 * Latihan soal: tiap soal langsung dicek setelah dijawab dan menampilkan
 * pembahasan dari Admin. Tidak dihitung ke skor.
 */
function PracticeQuiz({ questions }) {
  const items = questions.map((q, i) => ({ q, i })).filter((x) => x.q.practice);
  const [picked, setPicked] = useState({});
  const answered = items.filter(({ i }) => picked[i] !== undefined);
  const right = answered.filter(({ q, i }) => picked[i] === q.correctIndex).length;
  return (
    <div className="tq-practice">
      <div className="tq-head">
        <strong>Latihan soal</strong>
        <span className="fx-muted">{answered.length ? `${right} dari ${answered.length} benar` : 'Tidak dinilai. Jawaban langsung dicek.'}</span>
      </div>
      {items.map(({ q, i }, n) => {
        const choice = picked[i];
        const done = choice !== undefined;
        const ok = done && choice === q.correctIndex;
        return (
          <div key={i} className={`fx-quiz-q ${done ? (ok ? 'is-right' : 'is-wrong') : ''}`}>
            <strong>{n + 1}. {q.question}</strong>
            {(q.options || []).map((opt, oi) => {
              let cls = '';
              if (done && oi === q.correctIndex) cls = 'is-correct';
              else if (done && oi === choice) cls = 'is-miss';
              return (
                <button key={oi} type="button" className={`fx-choice tq-choice ${cls}`} disabled={done} onClick={() => setPicked((p) => ({ ...p, [i]: oi }))}>
                  <span>{opt}</span>
                  {cls === 'is-correct' ? <small>Jawaban benar</small> : cls === 'is-miss' ? <small>Pilihan Anda</small> : null}
                </button>
              );
            })}
            {done ? (
              <div className="tq-explain" role="status">
                <strong>{ok ? 'Benar.' : 'Belum tepat.'}</strong>
                {q.explanation ? <span> {q.explanation}</span> : null}
                {!ok ? (
                  <button type="button" className="fx-link" onClick={() => setPicked((p) => { const nx = { ...p }; delete nx[i]; return nx; })}>Coba lagi</button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export default function TeacherTrainingPage({ teacher }) {
  const [trainingId, setTrainingId] = useState(routeId);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [prefs, setPrefs] = useState(EMPTY_PREFS);
  const [openModule, setOpenModule] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizFeedback, setQuizFeedback] = useState(null);
  const [bankCode, setBankCode] = useState('');
  const [code, setCode] = useState('');
  const [showPay, openPay, closePay] = useFocusPage();
  const [showRegion, setShowRegion] = useState(false);
  const [search, setSearch] = useState('');
  const [view, setView] = useState(routeView);
  const [geo, setGeo] = useState({ busy: false, error: '', active: false, point: null });
  const { push: pushToast, node: toastNode } = useToasts();

  const apply = useCallback((next) => {
    setData(next);
    setPrefs(prefsFromTraining(next ? next.training : null));
  }, []);

  const load = useCallback(async (tid, signal) => {
    setLoading(true);
    try {
      apply(await api.teacherTraining(tid, signal));
      setLoadError('');
    } catch (err) {
      if (err.name !== 'AbortError') setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    const controller = new AbortController();
    load(trainingId, controller.signal);
    return () => controller.abort();
  }, [load, trainingId]);

  useEffect(() => {
    const onPop = () => { setTrainingId(routeId()); setView(routeView()); setSearch(''); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function navigate({ id = null, kategori = null, sv = null, wisata = null } = {}) {
    const params = new URLSearchParams();
    if (id) params.set('id', id);
    else if (sv) params.set('sv', sv);
    else if (wisata) params.set('wisata', wisata);
    else if (kategori) params.set('kategori', kategori);
    const qs = params.toString();
    const url = `/fasilitator/program${qs ? `?${qs}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== url) window.history.pushState({}, '', url);
    setTrainingId(id || null);
    setView({ sv: id ? null : sv, wisata: id || sv ? null : wisata, kategori: id ? null : (sv ? 'schoolvisit' : kategori) });
    setSearch('');
    setOpenModule(null);
    setQuizFeedback(null);
    setCode('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const go = (id) => navigate({ id });

  async function run(key, fn, { goTo = false } = {}) {
    setBusy(key);
    try {
      const next = await fn();
      apply(next);
      if (next && next.quizResult) setQuizFeedback(next.quizResult);
      if (next && next.message) pushToast(next.message, 'ok');
      if (goTo && next && next.training) go(next.training.id);
      return next;
    } catch (err) {
      pushToast(err.message, 'error');
      return null;
    } finally {
      setBusy('');
    }
  }

  // Satu wisata = satu pendaftaran & satu pembayaran ke Admin Kidversa (semua program di wisata itu).
  const choose = (venueId, classMode) => run(
    `enroll-${venueId || 'sv'}`,
    () => api.teacherTrainingEnroll({
      ...(venueId ? { venue_id: venueId } : { course_type: 'school_visit' }),
      ...(classMode ? { class_mode: classMode } : {}),
    }),
    { goTo: true }
  );

  const training = data && trainingId && data.training && Number(data.training.id) === Number(trainingId) ? data.training : null;
  const enrollments = (data && data.enrollments) || [];
  const courses = (data && data.courses) || [];

  const redeem = () => run('code', () => api.teacherTrainingRedeemCode({ code, training_id: training && training.id }), { goTo: !training })
    .then((res) => { if (res) setCode(''); });

  const renew = () => run('renew', () => api.teacherTrainingRenew({ training_id: training.id }));

  const pasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setCode(text.trim());
    } catch (err) {
      pushToast('Tempel manual: tekan lama pada kolom kode.', 'error');
    }
  };

  const submitPayment = (proof) => run('pay', () => api.teacherTrainingPayment({
    training_id: training.id,
    bank_account_code: proof.bankAccountCode || bankCode,
    sender_bank: proof.senderBank,
    sender_account_name: proof.senderAccountName,
    proof_reference: proof.proofReference,
    proof_note: proof.proofNote,
    proof_image: proof.proofImage,
    paid_amount_reported: proof.paidAmountReported,
    transfer_date: proof.transferDate,
  }));

  const completeModule = (mod) => {
    const quiz = mod.quizQuestions || [];
    const answers = quiz.map((_, idx) => quizAnswers[`${mod.id}-${idx}`] ?? -1);
    if (quiz.some((q, idx) => !q.practice && answers[idx] < 0)) {
      pushToast('Jawab semua soal kuis evaluasi dulu.', 'error');
      return null;
    }
    setQuizFeedback(null);
    return run(`module-${mod.id}`, () => api.teacherTrainingCompleteModule(mod.id, { training_id: training.id, answers }))
      .then((res) => {
        if (res && (!res.quizResult || res.quizResult.passed)) {
          const mods = (res.training && res.training.progress && res.training.progress.modules) || [];
          const nextMod = mods.find((m) => !m.completed);
          setOpenModule(nextMod ? nextMod.id : null);
          setQuizFeedback(null);
        }
      });
  };

  const savePrefs = () => run('prefs', () => api.teacherTrainingPreferences({
    training_id: training.id,
    province: prefs.province,
    city: prefs.city,
    preferred_venue_id: prefs.preferredVenueId,
    selected_topics: prefs.selectedTopics,
  }));

  // ------------------------------------------------ titik awal & jarak
  const locations = (data && data.locations) || { origin: null, schoolVisit: { programs: [], stops: [] } };
  const origin = geo.active && geo.point
    ? { ...geo.point, label: 'lokasi Anda saat ini', approx: false }
    : locations.origin;

  const venuesByDistance = useMemo(() => courses
    .map((v) => {
      const hasPoint = v.latitude !== null && v.latitude !== undefined;
      const km = hasPoint ? distanceKm(origin, { lat: v.latitude, lng: v.longitude }) : null;
      return { ...v, km, approx: Boolean(origin && origin.approx) };
    })
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)), [courses, origin]);

  const svStops = useMemo(() => ((locations.schoolVisit && locations.schoolVisit.stops) || [])
    .map((s) => ({
      ...s,
      km: s.lat !== null && s.lat !== undefined ? distanceKm(origin, { lat: s.lat, lng: s.lng }) : null,
      approx: Boolean(s.approx || (origin && origin.approx)),
    }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)), [locations, origin]);
  const svPrograms = (locations.schoolVisit && locations.schoolVisit.programs) || [];

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGeo((g) => ({ ...g, error: 'Perangkat ini tidak mendukung lokasi. Jarak dihitung dari wilayah tugas.' }));
      return;
    }
    setGeo((g) => ({ ...g, busy: true, error: '' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => setGeo({ busy: false, error: '', active: true, point: { lat: pos.coords.latitude, lng: pos.coords.longitude } }),
      () => setGeo((g) => ({ ...g, busy: false, error: 'Lokasi tidak bisa dibaca. Izinkan akses lokasi di browser, atau pakai wilayah tugas.' })),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const q = search.trim().toLowerCase();
  const catalog = useMemo(() => {
    return venuesByDistance.filter((venue) => {
      if (!(venue.programs || []).length) return false;
      const hay = `${venue.venueName} ${venue.city || ''} ${(venue.programs || []).map((p) => p.name).join(' ')}`.toLowerCase();
      return !q || hay.includes(q);
    });
  }, [venuesByDistance, q]);
  const svCatalog = useMemo(
    () => svPrograms.filter((p) => !q || `${p.title} ${p.categoryLabel || ''} ${p.description || ''}`.toLowerCase().includes(q)),
    [svPrograms, q]
  );
  const eduCount = courses.filter((v) => (v.programs || []).length).length;
  const svWaiting = svStops.reduce((n, s) => n + (Number(s.requestCount) || 0), 0);

  if (loading && !data) {
    return (
      <main className="fx-page">
        <section className="fx-card"><div className="skeleton" style={{ width: '40%', height: 16 }} /><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></section>
      </main>
    );
  }

  const codeBox = (
    <>
      <div className="fx-code-row">
        <input
          className="input"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) redeem(); }}
          placeholder="KV-XXXX-XXXX"
          aria-label="Kode dari Admin"
          autoComplete="off"
          spellCheck={false}
        />
        {navigator.clipboard && navigator.clipboard.readText ? (
          <button type="button" className="btn btn-ghost" onClick={pasteCode}>Tempel</button>
        ) : null}
      </div>
      <button type="button" className="btn btn-primary" style={{ marginTop: 8 }} disabled={!code.trim() || busy === 'code'} onClick={redeem}>
        {busy === 'code' ? 'Memeriksa...' : 'Pakai kode'}
      </button>
    </>
  );

  const svCourse = (data && data.svCourse) || null;
  const svFee = (svCourse && svCourse.feePreview) || { finalFee: 0 };
  const svCard = svCourse ? (
    <section className={`fx-card tr-sv ${svCourse.certExpired ? 'is-locked' : ''}`}>
      <div className="fx-card-head">
        <h2>Sertifikat School Visit</h2>
        <span className={`fx-tag ${svCourse.isCertified ? 'is-ok' : 'is-auto'}`}>
          {svCourse.isCertified ? 'Aktif' : svCourse.certExpired ? 'Terkunci' : 'Belum punya'}
        </span>
      </div>
      <p className="fx-muted" style={{ margin: 0 }}>
        {svCourse.isCertified
          ? (svCourse.certExpiresAt ? `Berlaku sampai ${fullDate(svCourse.certExpiresAt)}. Anda bisa mengambil tugas School Visit.` : 'Anda bisa mengambil tugas School Visit.')
          : svCourse.certExpired
            ? 'Masa berlaku habis. Ikuti lagi program sertifikat untuk membuka tugas School Visit.'
            : 'Wajib dimiliki sebelum mengambil tugas School Visit.'}
      </p>
      <dl className="tr-place">
        <div><dt>Kelas</dt><dd>{MODE_LABEL[svCourse.trainingMode]}</dd></div>
        <div><dt>Materi</dt><dd>{svCourse.moduleCount} materi, {svCourse.quizCount} soal</dd></div>
        <div><dt>Biaya</dt><dd>{svFee.finalFee ? moneyIdr(svFee.finalFee) : 'Gratis'}</dd></div>
        <div><dt>Berlaku</dt><dd>{svCourse.certValidMonths ? `${svCourse.certValidMonths} bulan` : 'Seterusnya'}</dd></div>
      </dl>
      <button
        type="button"
        className={`btn ${svCourse.isCertified ? 'btn-ghost' : 'btn-primary'}`}
        disabled={busy === 'enroll-sv'}
        onClick={() => (svCourse.enrollmentId ? go(svCourse.enrollmentId) : choose(null))}
      >
        {svCourse.isCertified ? 'Lihat sertifikat' : svCourse.enrollmentId ? (svCourse.certExpired ? 'Perpanjang sertifikat' : 'Lanjutkan pelatihan') : 'Ikuti program sertifikat'}
      </button>
    </section>
  ) : null;

  // ===================================================== daftar program
  if (!trainingId || !training) {
    const notFound = trainingId && !training && !loading
      ? <div className="alert alert-info">Program tidak ditemukan. Pilih dari daftar di bawah.</div>
      : null;
    const errorBox = loadError ? <div className="alert alert-error">{loadError}</div> : null;
    const searchBox = (placeholder) => (
      <input
        type="search"
        className="input cl-search"
        placeholder={placeholder}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
    );
    const backHome = (
      <button type="button" className="btn btn-ghost btn-sm fx-back" onClick={() => navigate()}>&larr; Semua wisata</button>
    );

    // ------------------------------------------- satu program School Visit
    if (view.sv) {
      const p = svPrograms.find((x) => Number(x.id) === Number(view.sv));
      const stopsFor = p ? svStops.filter((s) => (s.programTitles || []).includes(p.title)) : [];
      return (
        <>
          <main className="fx-page cl-page">
            <button type="button" className="btn btn-ghost btn-sm fx-back" onClick={() => navigate({ kategori: 'schoolvisit' })}>&larr; School Visit</button>
            {errorBox}
            {svCourse && !svCourse.isCertified ? svCard : null}
            {!p ? (
              <div className="fx-empty"><strong>Program tidak ditemukan</strong>Kembali ke daftar School Visit.</div>
            ) : (
              <>
                <section className="cl-banner is-sv">
                  <span className="cl-card-kind">School Visit{p.categoryLabel ? ` · ${p.categoryLabel}` : ''}</span>
                  <h1>{p.title}</h1>
                  {p.description ? <p>{p.description}</p> : null}
                </section>

                <div className="cl-facts">
                  <div><span>Durasi</span><strong>{p.durationMinutes} menit</strong></div>
                  <div><span>Peserta</span><strong>{p.maxParticipants ? `Maks. ${p.maxParticipants} anak` : 'Fleksibel'}</strong></div>
                  <div><span>Sekolah menunggu</span><strong>{stopsFor.reduce((n, s) => n + (Number(s.requestCount) || 0), 0)}</strong></div>
                </div>

                <section className="fx-card">
                  <div className="fx-card-head"><h2>Cara bertugas</h2></div>
                  <ol className="cl-howto">
                    <li>Punya sertifikat School Visit yang masih berlaku.</li>
                    <li>Ambil tugas di Beranda, atau ditugaskan Admin.</li>
                    <li>Datang ke sekolah, jalankan program, lalu isi laporan di tugas tersebut.</li>
                  </ol>
                  <a className="btn btn-primary" href="/fasilitator">Lihat tugas saya</a>
                </section>

                <section className="fx-card">
                  <div className="fx-card-head">
                    <h2>Sekolah yang menunggu <span className="fx-count">{stopsFor.length}</span></h2>
                    <span className="fx-muted">Urut dari yang terdekat</span>
                  </div>
                  <SchoolVisitStops stops={stopsFor} />
                  <a className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} href="/fasilitator/peta">Lihat di peta</a>
                </section>
              </>
            )}
          </main>
          {toastNode}
        </>
      );
    }

    // ------------------------------------------- halaman School Visit
    if (view.kategori === 'schoolvisit') {
      return (
        <>
          <main className="fx-page cl-page">
            {backHome}
            <section className="cl-banner is-sv">
              <span className="cl-card-kind">Kategori</span>
              <h1>School Visit</h1>
              <p>{CATEGORY_INFO.schoolvisit.lead}</p>
            </section>
            {errorBox}
            {svCard}

            <section className="cl-section">
              <div className="cl-bar">
                <h2 className="cl-title">Program School Visit <span className="fx-count">{svPrograms.length}</span></h2>
                {svPrograms.length > 6 ? searchBox('Cari program') : null}
              </div>
              {svCatalog.length === 0 ? (
                <div className="fx-empty"><strong>Belum ada program</strong>{q ? 'Coba kata lain.' : 'Admin sedang menyiapkannya.'}</div>
              ) : (
                <div className="cl-grid">
                  {svCatalog.map((p) => (
                    <ClassCard
                      key={p.id}
                      type="schoolvisit"
                      title={p.title}
                      place={p.categoryLabel || 'Datang ke sekolah'}
                      meta={[`${p.durationMinutes} menit`, p.maxParticipants ? `maks. ${p.maxParticipants} anak` : null].filter(Boolean).join(' · ')}
                      onOpen={() => navigate({ sv: p.id })}
                      footer={(
                        <>
                          <span className="fx-muted">{svCourse && svCourse.isCertified ? 'Bisa Anda ambil' : 'Perlu sertifikat'}</span>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate({ sv: p.id })}>Buka</button>
                        </>
                      )}
                    >
                      {p.description ? <p className="cl-card-desc">{p.description}</p> : null}
                    </ClassCard>
                  ))}
                </div>
              )}
            </section>

            <section className="fx-card">
              <div className="fx-card-head">
                <h2>Sekolah yang menunggu kunjungan <span className="fx-count">{svStops.length}</span></h2>
                <span className="fx-muted">Urut dari yang terdekat</span>
              </div>
              <SchoolVisitStops stops={svStops} />
              <a className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} href="/fasilitator/peta">Lihat di peta</a>
            </section>
          </main>
          {toastNode}
        </>
      );
    }

    // ------------------------------------------- satu wisata: kelas, materi, sertifikat
    if (view.wisata) {
      const venue = venuesByDistance.find((v) => Number(v.venueId) === Number(view.wisata));
      if (!venue) {
        return (
          <>
            <main className="fx-page cl-page">
              {backHome}
              {errorBox}
              <div className="fx-empty"><strong>Wisata tidak ditemukan</strong>Pilih dari daftar wisata.</div>
            </main>
            {toastNode}
          </>
        );
      }
      const fee = venue.feePreview || { finalFee: venue.trainingFee, baseFee: venue.trainingFee };
      const vs = venueStatus(venue);
      const k = `enroll-${venue.venueId}`;
      const dist = distanceLabel(venue.km, venue.approx);
      const progs = venue.programs || [];
      const outline = venue.moduleOutline || [];
      const enrolled = Boolean(venue.enrollmentId);
      const modes = venue.trainingMode === 'both' ? ['online', 'offline'] : [venue.trainingMode || 'online'];
      return (
        <>
          <main className="fx-page cl-page">
            {backHome}
            <section className="cl-banner">
              <span className="cl-card-kind">Eduventure{venue.city ? ` · ${venue.city}` : ''}{dist ? ` · ${dist}` : ''}</span>
              <h1>{venue.venueName}</h1>
              <p>Satu kelas untuk semua program di wisata ini. Selesaikan materinya, dapat sertifikat, lalu ambil tugas di sini.</p>
            </section>
            {errorBox}

            <div className="cl-facts">
              <div><span>Kelas</span><strong>{MODE_LABEL[venue.trainingMode] || 'Online'}</strong></div>
              <div><span>Materi</span><strong>{venue.moduleCount} materi{venue.quizCount ? ` · ${venue.quizCount} soal` : ''}</strong></div>
              <div>
                <span>Biaya</span>
                <strong>{fee.discountPct ? <s className="fx-muted">{moneyIdr(fee.baseFee)}</s> : null} {fee.finalFee ? moneyIdr(fee.finalFee) : 'Gratis'}</strong>
              </div>
              <div><span>Berlaku</span><strong>{venue.certValidMonths ? `${venue.certValidMonths} bulan` : 'Seterusnya'}</strong></div>
            </div>

            <section className="fx-card cl-venue-cta">
              <div className="fx-card-head">
                <h2>{enrolled ? 'Kelas Anda' : 'Ikuti kelas wisata ini'}</h2>
                <span className={`fx-tag ${vs.cls}`}>{vs.label}</span>
              </div>
              {enrolled ? (
                <button type="button" className="btn btn-primary" onClick={() => go(venue.enrollmentId)}>
                  {venue.isCertified ? 'Lihat sertifikat' : venue.certExpired ? 'Perpanjang sertifikat' : 'Buka kelas'}
                </button>
              ) : (
                <div className="cl-cta-row">
                  {modes.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`btn ${m === modes[0] ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={busy === k}
                      onClick={() => choose(venue.venueId, venue.trainingMode === 'both' ? m : undefined)}
                    >
                      {busy === k ? 'Memproses...' : modes.length > 1 ? `Ikuti kelas ${m}` : 'Ikuti kelas'}
                    </button>
                  ))}
                </div>
              )}
              {!enrolled ? (
                <p className="fx-muted" style={{ margin: '10px 0 0' }}>
                  {fee.finalFee ? 'Bayar sekali ke Admin Kidversa, atau pakai kode pelatihan offline.' : 'Gratis. Materi langsung terbuka.'}
                </p>
              ) : null}
            </section>

            {venue.trainingMode !== 'online' ? (
              <section className="fx-card">
                <div className="fx-card-head"><h2>Pelatihan offline</h2></div>
                <dl className="tr-place">
                  <div><dt>Tempat</dt><dd>{venue.trainingLocation || 'Diinformasikan Admin'}</dd></div>
                  {venue.trainingSchedule ? <div><dt>Jadwal</dt><dd>{venue.trainingSchedule}</dd></div> : null}
                </dl>
              </section>
            ) : null}

            <section className="fx-card">
              <div className="fx-card-head">
                <h2>Isi materi <span className="fx-count">{outline.length}</span></h2>
              </div>
              {outline.length ? (
                <ol className="cl-outline">
                  {outline.map((m) => (
                    <li key={m.id}>
                      <strong>{m.title}</strong>
                      <small>
                        {[LESSON_LABELS[m.lessonType] || 'Materi', m.durationMinutes ? `${m.durationMinutes} menit` : null, m.quizCount ? `${m.quizCount} soal` : null, m.isSpecific ? null : 'materi umum'].filter(Boolean).join(' · ')}
                      </small>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="fx-muted" style={{ margin: 0 }}>Admin sedang menyiapkan materi untuk wisata ini.</p>
              )}
            </section>

            {progs.length ? (
              <section className="fx-card">
                <div className="fx-card-head"><h2>Program di wisata ini <span className="fx-count">{progs.length}</span></h2></div>
                <ul className="cl-outline">
                  {progs.map((p) => (
                    <li key={p.packageId}>
                      <strong>{p.name}</strong>
                      {p.description ? <small>{p.description}</small> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {!venue.isCertified ? (
              <section className="fx-card">
                <div className="fx-card-head"><h2>Punya kode dari Admin?</h2></div>
                <p className="fx-muted" style={{ margin: '0 0 10px' }}>Untuk peserta pelatihan offline di wisata ini.</p>
                {codeBox}
              </section>
            ) : null}
          </main>
          {toastNode}
        </>
      );
    }

    // ------------------------------------------- beranda: pilih wisata
    const mine = enrollments;
    return (
      <>
        <main className="fx-page cl-page">
          <div className="cl-head">
            <h1>Pelatihan</h1>
            <p>Setiap wisata punya kelas dan sertifikat sendiri. Pilih wisata tempat Anda ingin bertugas.</p>
          </div>
          {errorBox}
          {notFound}

          {mine.length ? (
            <section className="cl-section">
              <h2 className="cl-title">Kelas saya <span className="fx-count">{mine.length}</span></h2>
              <div className="cl-rows">
                {mine.map((e) => {
                  const st = programStatus(e);
                  const isSv = e.courseType === 'school_visit';
                  return (
                    <button key={e.id} type="button" className={`cl-row ${isSv ? 'is-sv' : ''}`} onClick={() => go(e.id)}>
                      <span className="cl-row-text">
                        <strong>{isSv ? 'School Visit' : (e.course?.venueName || e.course?.packageName)}</strong>
                        <small>{isSv ? 'Datang ke sekolah' : 'Eduventure'}</small>
                      </span>
                      <span className={`fx-tag ${st.cls}`}>{st.label}</span>
                      <span className="cl-row-go" aria-hidden="true">&rsaquo;</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="cl-section">
            <div className="cl-bar">
              <h2 className="cl-title">Pilih wisata <span className="fx-count">{eduCount}</span></h2>
              {eduCount > 4 ? searchBox('Cari wisata atau kota') : null}
            </div>
            <div className="cl-lead">
              <span className="fx-muted">{origin ? `Urut dari yang terdekat dengan ${origin.label}.` : 'Semua wisata mitra.'}</span>
              <button type="button" className="fx-link" disabled={geo.busy} onClick={geo.active ? () => setGeo({ busy: false, error: '', active: false, point: null }) : useMyLocation}>
                {geo.busy ? 'Mencari lokasi...' : geo.active ? 'Pakai wilayah tugas' : 'Urutkan dari lokasi saya'}
              </button>
            </div>
            {geo.error ? <div className="alert alert-warn">{geo.error}</div> : null}
            {catalog.length === 0 ? (
              <div className="fx-empty"><strong>Tidak ada wisata</strong>{q ? 'Coba kata lain.' : 'Belum ada wisata dengan program aktif.'}</div>
            ) : (
              <div className="cl-rows">
                {catalog.map((venue) => {
                  const fee = venue.feePreview || { finalFee: venue.trainingFee };
                  const vs = venueStatus(venue);
                  const dist = distanceLabel(venue.km, venue.approx);
                  return (
                    <button key={venue.venueId} type="button" className="cl-row" onClick={() => navigate({ wisata: venue.venueId })}>
                      <span className="cl-row-text">
                        <strong>{venue.venueName}</strong>
                        <small>
                          {[venue.city, dist, `${venue.moduleCount} materi`, fee.finalFee ? moneyIdr(fee.finalFee) : 'Gratis'].filter(Boolean).join(' · ')}
                        </small>
                      </span>
                      {venue.enrollmentId ? <span className={`fx-tag ${vs.cls}`}>{vs.label}</span> : null}
                      <span className="cl-row-go" aria-hidden="true">&rsaquo;</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="cl-section">
            <h2 className="cl-title">Datang ke sekolah</h2>
            <div className="cl-rows">
              <button type="button" className="cl-row is-sv" onClick={() => navigate({ kategori: 'schoolvisit' })}>
                <span className="cl-row-text">
                  <strong>School Visit</strong>
                  <small>{svPrograms.length} program · {svWaiting} sekolah menunggu</small>
                </span>
                {svCourse ? <span className={`fx-tag ${svCourse.isCertified ? 'is-ok' : 'is-auto'}`}>{svCourse.isCertified ? 'Bersertifikat' : 'Perlu sertifikat'}</span> : null}
                <span className="cl-row-go" aria-hidden="true">&rsaquo;</span>
              </button>
            </div>
          </section>

          <details className="fx-card cl-code">
            <summary>Punya kode dari Admin?</summary>
            <p className="fx-muted" style={{ margin: '8px 0 10px' }}>Untuk peserta pelatihan offline. Sertifikat terbit otomatis setelah materi tuntas.</p>
            {codeBox}
          </details>
        </main>
        {toastNode}
      </>
    );
  }

  // ===================================================== satu program
  const settled = training.payment.isSettled;
  const progress = training.progress || { modules: [], requiredCompleted: 0, requiredTotal: 0 };
  const st = programStatus(training);
  const fee = training.fee || {};
  const waiting = training.payment.status === 'waiting_verification';
  const offline = training.classMode === 'offline';
  const venueInfo = training.venueTraining || {};
  const scores = training.scores || { items: [] };
  const canUseCode = !training.isCertified && !training.viaCode;
  const nextModule = progress.modules.find((m) => !m.completed) || null;
  const openLesson = (id) => {
    setOpenModule(id);
    setQuizFeedback(null);
    window.setTimeout(() => {
      const el = document.getElementById(`fx-mod-${id}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  if (showPay && !settled) {
    return (
      <FocusPage title="Pembayaran" onBack={closePay}>
        <BankPaymentFlowCard
          title={`Pembayaran ${training.course?.packageName}`}
          referenceLabel="Kode pelatihan"
          referenceCode={`TRG-${String(training.id).padStart(4, '0')}`}
          status={training.payment.status === 'unpaid' ? 'pending' : training.payment.status}
          totalAmount={fee.finalFee}
          bankAccounts={data.bankAccounts || []}
          selectedBankCode={bankCode || training.payment.method || ''}
          onSelectBankCode={setBankCode}
          allowBankSwitch
          paymentTarget={training.payment.target}
          paymentChannelLabel={training.payment.channelLabel}
          bankDetails={training.payment.bankDetails}
          defaultSenderName={teacher?.name || ''}
          initialSenderBank={training.payment.senderBank || ''}
          initialSenderAccountName={training.payment.senderAccountName || teacher?.name || ''}
          initialProofReference={training.payment.proofReference || ''}
          initialTransferDate={training.payment.transferDate || ''}
          initialProofNote={training.payment.proofNote || ''}
          rejectionReason={training.payment.rejectionReason || ''}
          existingProof={{
            proofReference: training.payment.proofReference,
            proofNote: training.payment.proofNote,
            senderBank: training.payment.senderBank,
            senderAccountName: training.payment.senderAccountName,
            paidAmountReported: training.payment.paidAmountReported,
            transferDate: training.payment.transferDate,
            proofImage: training.payment.proofImage,
            proofHash: training.payment.proofHash,
            proofClearedAt: training.payment.proofClearedAt,
            verifiedBy: training.payment.verifiedBy,
            verifiedAt: training.payment.verifiedAt,
          }}
          submitting={busy === 'pay'}
          submitLabel="Kirim bukti"
          onSubmitProof={submitPayment}
        />
        {toastNode}
      </FocusPage>
    );
  }

  return (
    <>
      <main className="fx-page">
        <button
          type="button"
          className="btn btn-ghost btn-sm fx-back no-print"
          onClick={() => (training.courseType === 'school_visit'
            ? navigate({ kategori: 'schoolvisit' })
            : (training.venueId ? navigate({ wisata: training.venueId }) : navigate()))}
        >
          &larr; {training.courseType === 'school_visit' ? 'School Visit' : (training.course?.venueName || 'Pelatihan')}
        </button>

        <section className="fx-hero no-print">
          <div style={{ position: 'relative', zIndex: 1, minWidth: 0 }}>
            <span className="fx-live" style={{ opacity: 0.9 }}>{training.course?.venueName}</span>
            <h1 style={{ marginTop: 6 }}>{training.course?.packageName}</h1>
            <div className="fx-stats">
              <span className="fx-stat">{st.label}</span>
              {settled ? <span className="fx-stat"><strong>{progress.requiredCompleted}/{progress.requiredTotal}</strong>materi wajib</span> : null}
            </div>
          </div>
          {settled && nextModule && !training.isCertified ? (
            <button type="button" className="btn cl-hero-btn" onClick={() => openLesson(nextModule.id)}>
              {progress.modules.some((m) => m.completed) ? 'Lanjutkan materi' : 'Mulai belajar'}
            </button>
          ) : null}
        </section>

        {!settled ? (
          <p className="cl-hint no-print">Buka program dulu dengan kode atau pembayaran. Setelah itu semua materi bisa dipelajari.</p>
        ) : null}

        {venueInfo.trainingMode === 'both' && !training.viaCode && !training.isCertified && !training.certExpired ? (
          <div className="tr-switch no-print" role="group" aria-label="Cara pelatihan">
            {['online', 'offline'].map((m) => (
              <button key={m} type="button" className={training.classMode === m ? 'is-on' : ''} aria-pressed={training.classMode === m} onClick={() => choose(training.venueId, m)}>
                Kelas {m}
              </button>
            ))}
          </div>
        ) : null}

        {offline && !training.isCertified ? (
          <section className="fx-card no-print">
            <div className="fx-card-head"><h2>Pelatihan offline</h2></div>
            <dl className="tr-place">
              <div><dt>Tempat</dt><dd>{venueInfo.trainingLocation || 'Diinformasikan Admin'}</dd></div>
              {venueInfo.trainingSchedule ? <div><dt>Jadwal</dt><dd>{venueInfo.trainingSchedule}</dd></div> : null}
            </dl>
            <p className="fx-muted" style={{ margin: '10px 0 0' }}>Datang ke lokasi untuk mendapat kode.</p>
            {settled && canUseCode ? <div style={{ marginTop: 12 }}>{codeBox}</div> : null}
          </section>
        ) : null}

        {training.viaCode && !training.isCertified && !training.certExpired ? (
          <div className="alert alert-info no-print">Kode {training.viaCode} diterima. Selesaikan materi.</div>
        ) : null}

        {training.certExpired ? (
          <section className="fx-card no-print">
            <div className="fx-card-head"><h2>Sertifikat sudah habis masa berlaku</h2></div>
            <p className="fx-muted" style={{ margin: '0 0 12px' }}>
              Berakhir {fullDate(training.certExpiresAt)}. Tugas {training.courseType === 'school_visit' ? 'School Visit' : 'wisata ini'} tidak bisa diambil sampai diperpanjang.
            </p>
            <button type="button" className="btn btn-primary" disabled={busy === 'renew'} onClick={renew}>
              {busy === 'renew' ? 'Membuka...' : 'Perpanjang sertifikat'}
            </button>
          </section>
        ) : null}

        {training.status === 'rejected' ? (
          <div className="alert alert-error">
            Ditolak Admin{training.adminNotes ? `: ${training.adminNotes}` : '.'}{' '}
            <button type="button" className="fx-link" onClick={() => choose(training.venueId)}>Daftar ulang</button>
          </div>
        ) : null}

        {/* ------------------------------------------------ buka akses */}
        {!settled && !training.certExpired ? (
          <section className="fx-card no-print">
            <div className="fx-card-head"><h2>Buka program</h2></div>
            <div className="fx-access">
              <div className="fx-option is-main">
                <h3>Punya kode?</h3>
                <span className="fx-muted">Kode pelatihan offline dari Admin. Tanpa bayar, sertifikat terbit otomatis.</span>
                {codeBox}
              </div>
              <div className="fx-option">
                <h3>Bayar</h3>
                <span className="fx-price">
                  {fee.discountPct ? <s>{moneyIdr(fee.baseFee)}</s> : null}
                  {moneyIdr(fee.finalFee)}
                </span>
                <span className="fx-muted">
                  {waiting ? 'Bukti sudah terkirim. Admin sedang memeriksa.' : fee.discountPct ? `Hemat ${fee.discountPct}% sebagai member.` : 'Transfer bank, lalu kirim bukti.'}
                </span>
                <button type="button" className="btn btn-ghost" onClick={() => openPay()}>
                  {waiting ? 'Lihat status' : 'Bayar sekarang'}
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------ sertifikat */}
        {training.isCertified ? (
          <section className="fx-card">
            <div className="fx-card-head">
              <h2>Sertifikat</h2>
              <div className="no-print" style={{ display: 'flex', gap: 8 }}>
                <a className="btn btn-primary btn-sm" href="/fasilitator">Lihat tugas</a>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>Cetak</button>
              </div>
            </div>
            <p className="fx-muted no-print" style={{ margin: '0 0 12px' }}>
              No. {training.certificateNumber || '-'} · {fullDate(training.certifiedAt)}
              {training.certExpiresAt ? ` · Berlaku sampai ${fullDate(training.certExpiresAt)}` : ' · Berlaku seterusnya'}
              {training.placement ? ` · Ditempatkan di ${training.placement.venue.name}` : ''}
            </p>
            {training.certExpiringSoon ? (
              <div className="alert alert-warn no-print">Sertifikat habis dalam {training.certDaysLeft} hari. Perpanjangan bisa dilakukan setelah masa berlaku berakhir.</div>
            ) : null}
            <div className="fx-cert-wrap">
              <CertificateSafeZoneView
                template={data.certificateTemplate}
                showGuides={false}
                data={{
                  certificateNumber: training.certificateNumber,
                  certificateCode: training.certificateCode,
                  teacherName: (training.teacher && training.teacher.name) || (teacher && teacher.name) || 'Fasilitator',
                  venueName: training.course?.venueName,
                  programName: training.course?.packageName,
                  certifiedDate: fullDate(training.certifiedAt),
                  validUntil: training.certExpiresAt ? fullDate(training.certExpiresAt) : '',
                }}
              />
            </div>
          </section>
        ) : training.status === 'ready' ? (
          <div className="alert alert-ok no-print">
            {offline ? 'Materi selesai. Sertifikat diterbitkan Admin setelah Anda hadir di pelatihan offline.' : 'Semua materi wajib selesai. Admin sedang meninjau sertifikat Anda.'}
          </div>
        ) : null}

        {/* ------------------------------------------------ rekap nilai */}
        {scores.items.length && settled ? (
          <section className="fx-card no-print">
            <div className="fx-card-head">
              <h2>Nilai saya</h2>
              <span className="fx-muted">{scores.average === null ? 'Belum ada nilai' : `Rata-rata ${scores.average}`}</span>
            </div>
            <ul className="tr-score-list">
              {scores.items.map((i) => (
                <li key={i.moduleId}>
                  <span>{i.title}<small>{i.questionCount} soal · lulus {i.passingScore} · {i.attempts ? `${i.attempts}x dikerjakan` : 'belum dikerjakan'}</small></span>
                  <b className={i.passed ? 'is-pass' : ''}>{i.bestScore ?? '-'}</b>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* ------------------------------------------------ materi */}
        <section className="fx-card no-print">
          <div className="fx-card-head">
            <h2>Materi</h2>
            {settled ? <span className="fx-muted">{progress.requiredCompleted} dari {progress.requiredTotal} wajib selesai</span> : <span className="fx-tag is-auto">Terkunci</span>}
          </div>
          {settled ? <div style={{ marginBottom: 12 }}><ProgressBar done={progress.requiredCompleted} total={progress.requiredTotal} /></div> : null}
          {progress.modules.length === 0 ? (
            <div className="fx-empty"><strong>Belum ada materi</strong>Admin sedang menyiapkannya.</div>
          ) : (
            <div className="fx-modules">
              {progress.modules.map((mod, idx) => {
                const isOpen = settled && openModule === mod.id;
                const quiz = mod.quizQuestions || [];
                const fb = isOpen && quizFeedback ? quizFeedback : null;
                return (
                  <div key={mod.id} id={`fx-mod-${mod.id}`} className={`fx-module ${isOpen ? 'is-open' : ''} ${mod.completed ? 'is-done' : ''}`}>
                    <button
                      type="button"
                      className="fx-module-head"
                      disabled={!settled}
                      aria-expanded={isOpen}
                      onClick={() => { setOpenModule(isOpen ? null : mod.id); setQuizFeedback(null); }}
                    >
                      <span className="fx-module-num">{mod.completed ? <svg viewBox="0 0 24 24" width="16" height="16" aria-label="Selesai"><path d="M4 12l5 5L20 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg> : idx + 1}</span>
                      <span className="fx-module-title">
                        <strong>{mod.title}</strong>
                        <span>{[LESSON_LABELS[mod.lessonType] || 'Materi', `${mod.durationMinutes} menit`, mod.required ? 'Wajib' : 'Pilihan'].join(' · ')}</span>
                      </span>
                      {mod.completed ? <span className="fx-tag is-ok">Selesai</span> : null}
                    </button>
                    {isOpen ? (
                      <div className="fx-module-body">
                        {mod.description ? <p className="fx-muted" style={{ margin: 0 }}>{mod.description}</p> : null}
                        {mod.youtubeEmbedUrl ? (
                          <div className="fx-video">
                            <iframe
                              title={mod.title}
                              src={mod.youtubeEmbedUrl}
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          </div>
                        ) : null}
                        {mod.content ? <div className="fx-reading">{mod.content}</div> : null}
                        {mod.hasAttachment && mod.attachmentUrl ? (
                          <a className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} href={mod.attachmentUrl} target="_blank" rel="noreferrer" download={mod.attachmentName || undefined}>
                            Unduh {mod.attachmentName || 'lampiran'}
                          </a>
                        ) : null}
                        {quiz.some((q) => q.practice) ? (
                          <PracticeQuiz questions={quiz} />
                        ) : null}
                        {quiz.some((q) => !q.practice) ? (
                          <>
                            <div className="tq-head">
                              <strong>Kuis evaluasi</strong>
                              <span className="fx-muted">Lulus mulai {mod.passingScore || 70}%. Boleh diulang.</span>
                            </div>
                            {fb ? (
                              <div className={`alert ${fb.passed ? 'alert-ok' : 'alert-warn'}`}>
                                Skor {fb.score}%{fb.totalQuestions ? ` (${fb.correctCount}/${fb.totalQuestions} benar)` : ''}.
                                {fb.passed ? ' Lulus.' : ` Minimal ${fb.passingScore || mod.passingScore}%. Coba lagi.`}
                              </div>
                            ) : null}
                            {quiz.map((q, qIdx) => (q.practice ? null : (
                              <div key={qIdx} className="fx-quiz-q">
                                <strong>{quiz.slice(0, qIdx + 1).filter((x) => !x.practice).length}. {q.question}</strong>
                                {(q.options || []).map((opt, optIdx) => {
                                  const key = `${mod.id}-${qIdx}`;
                                  const checked = quizAnswers[key] === optIdx;
                                  return (
                                    <label key={optIdx} className={`fx-choice ${checked ? 'is-checked' : ''}`}>
                                      <input type="radio" name={key} checked={checked} onChange={() => setQuizAnswers((prev) => ({ ...prev, [key]: optIdx }))} />
                                      <span>{opt}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )))}
                          </>
                        ) : null}
                        {!mod.completed ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ justifySelf: 'start' }}
                            disabled={busy === `module-${mod.id}` || ['rejected', 'inactive'].includes(training.status)}
                            onClick={() => completeModule(mod)}
                          >
                            {busy === `module-${mod.id}` ? 'Menyimpan...' : quiz.some((q) => !q.practice) ? 'Kirim jawaban kuis' : 'Tandai selesai'}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ------------------------------------------------ wilayah */}
        <section className="fx-card no-print">
          <div className="fx-card-head">
            <h2>Wilayah tugas</h2>
            <button type="button" className="fx-link" onClick={() => setShowRegion((v) => !v)}>{showRegion ? 'Tutup' : 'Atur'}</button>
          </div>
          {showRegion ? (
            <>
              <TeacherRegionPicker value={prefs} onChange={setPrefs} idPrefix="trn" />
              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn btn-primary" disabled={busy === 'prefs'} onClick={savePrefs}>
                  {busy === 'prefs' ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </>
          ) : (
            <span className="fx-muted">
              {[training.preferences?.city, training.preferences?.province].filter(Boolean).join(', ') || 'Belum diatur. Dipakai Admin saat menugaskan.'}
            </span>
          )}
        </section>
      </main>
      {toastNode}
    </>
  );
}
