import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import TeacherTrainingAdminPanel from './TeacherTrainingAdminPanel.jsx';
import FacilitatorPlotAdmin from './FacilitatorPlotAdmin.jsx';
import VenueTrainingSettings from './VenueTrainingSettings.jsx';
import TrainingScoreRecap from './TrainingScoreRecap.jsx';
import FacilitatorCodesAdmin from './FacilitatorCodesAdmin.jsx';

/**
 * VenueTrainingHub - Admin mengurus pelatihan fasilitator PER WISATA.
 *
 * Satu halaman, berpusat pada wisata:
 *   daftar wisata (dengan tanda mana yang perlu perhatian)
 *   -> pilih satu wisata -> 4 langkah:
 *      1 Materi    : modul LMS khusus wisata itu
 *      2 Biaya     : biaya pelatihan satu wisata
 *      3 Peserta   : pendaftar, verifikasi bayar, sertifikat, penempatan
 *      4 Plotting  : kunjungan wisata itu yang butuh fasilitator
 *
 * Semua bagian memakai panel yang sama dengan menu lain, hanya dibatasi ke satu wisata.
 */

const STEPS = [
  { key: 'materi', no: 1, label: 'Materi & soal', hint: 'Video, bacaan, dan kuis untuk wisata ini' },
  { key: 'biaya', no: 2, label: 'Biaya & kelas', hint: 'Biaya, online/offline, masa berlaku' },
  { key: 'kode', no: 3, label: 'Kode offline', hint: 'Kode untuk peserta pelatihan tatap muka' },
  { key: 'peserta', no: 4, label: 'Peserta', hint: 'Pendaftar, bukti bayar, dan sertifikat' },
  { key: 'nilai', no: 5, label: 'Nilai', hint: 'Rekap nilai kuis fasilitator' },
  { key: 'plotting', no: 6, label: 'Plotting', hint: 'Fasilitator untuk kunjungan wisata ini' },
];

function Dot({ tone }) {
  return <span className={`vt-dot is-${tone}`} aria-hidden="true" />;
}

export default function VenueTrainingHub({ adminKey }) {
  const [courses, setCourses] = useState([]);
  const [svCourse, setSvCourse] = useState(null);
  const [trainings, setTrainings] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [step, setStep] = useState('materi');
  const [tool, setTool] = useState(''); // '' | 'recap' | 'codes' | 'general'

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([
        api.adminTeacherTrainings(adminKey),
        api.adminFacilitatorPlot(adminKey).catch(() => ({ jobs: [] })),
      ]);
      setCourses(t.courses || []);
      setSvCourse(t.svCourse ? { ...t.svCourse, venueId: 'sv', venueName: 'School Visit', venueKind: 'Datang ke sekolah', programs: [] } : null);
      setTrainings(t.trainings || []);
      setJobs(p.jobs || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (svCourse ? [svCourse, ...courses] : courses).map((c) => {
    const isSv = c.venueId === 'sv';
    const people = trainings.filter((r) => (isSv ? r.courseType === 'school_visit' : Number(r.course && r.course.venueId) === Number(c.venueId)));
    const review = people.filter((r) => r.status === 'ready' || (r.payment && r.payment.status === 'waiting_verification')).length;
    const certified = people.filter((r) => r.isCertified).length;
    const mine = jobs.filter((j) => (isSv ? j.sourceType === 'school_visit' : Number(j.venueId) === Number(c.venueId)));
    const empty = mine.filter((j) => j.state === 'kosong').length;
    const waiting = mine.filter((j) => j.state === 'menunggu').length;
    const needs = [];
    if (!c.specificModuleCount) needs.push('Belum ada materi khusus');
    if (!c.venueFeeSet) needs.push('Biaya belum diatur');
    if (review) needs.push(`${review} peserta perlu ditinjau`);
    if (empty) needs.push(`${empty} kunjungan belum ada fasilitator`);
    return { c, people: people.length, review, certified, jobs: mine.length, empty, waiting, needs };
  }), [courses, svCourse, trainings, jobs]);

  const kw = search.trim().toLowerCase();
  const shown = rows
    .filter((r) => !kw || `${r.c.venueName} ${r.c.city || ''}`.toLowerCase().includes(kw))
    .sort((a, b) => (b.needs.length - a.needs.length) || a.c.venueName.localeCompare(b.c.venueName));

  const current = selected ? rows.find((r) => String(r.c.venueId) === String(selected)) : null;

  if (loading) {
    return <section className="card"><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></section>;
  }

  if (current) {
    const { c } = current;
    const counts = {
      materi: c.specificModuleCount,
      biaya: c.venueFeeSet ? 'Sudah' : 'Belum',
      kode: c.trainingMode === 'online' ? 'Opsional' : 'Atur',
      peserta: current.people,
      nilai: c.quizCount ? `${c.quizCount} soal` : 'Belum',
      plotting: current.jobs,
    };
    const flags = {
      materi: c.specificModuleCount ? 'ok' : 'warn',
      biaya: c.venueFeeSet ? 'ok' : 'warn',
      kode: 'ok',
      peserta: current.review ? 'warn' : 'ok',
      nilai: c.quizCount ? 'ok' : 'warn',
      plotting: current.empty ? 'warn' : 'ok',
    };
    return (
      <div className="vm-stack vt-wrap">
        <section className="card">
          <button type="button" className="vt-back" onClick={() => { setSelected(null); setStep('materi'); }}>
            &lt; Semua wisata
          </button>
          <div className="vt-head">
            <div>
              <h2 className="card-title">{c.venueName}</h2>
              <p className="card-desc">{[c.venueKind, c.city].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="vt-head-stats">
              <span><b>{current.certified}</b> fasilitator bersertifikat</span>
              {c.venueId === 'sv' ? null : <span><b>{(c.programs || []).length}</b> program</span>}
            </div>
          </div>
          <div className="vt-steps" role="tablist" aria-label="Langkah pelatihan">
            {STEPS.filter((s) => c.venueId !== 'sv' || s.key !== 'plotting').map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={step === s.key}
                className={`vt-step ${step === s.key ? 'is-active' : ''}`}
                onClick={() => setStep(s.key)}
              >
                <span className="vt-step-no">{s.no}</span>
                <span className="vt-step-text">
                  <strong>{s.label}</strong>
                  <small>{s.hint}</small>
                </span>
                <span className="vt-step-count"><Dot tone={flags[s.key]} />{counts[s.key]}</span>
              </button>
            ))}
          </div>
          {current.needs.length ? (
            <ul className="vt-needs" aria-label="Yang perlu diselesaikan">
              {current.needs.map((n) => <li key={n}>{n}</li>)}
            </ul>
          ) : (
            <p className="vt-allgood">Semua langkah untuk wisata ini sudah siap.</p>
          )}
        </section>

        {step === 'materi' ? (
          <>
            {c.moduleCount > c.specificModuleCount ? (
              <div className="alert alert-info">
                {c.moduleCount - c.specificModuleCount} materi umum juga berlaku.
              </div>
            ) : null}
            <TeacherTrainingAdminPanel key={`m-${c.venueId}`} adminKey={adminKey} mode="modules" section="lms" fixedVenueId={c.venueId} onChanged={load} />
          </>
        ) : null}
        {step === 'biaya' ? (
          <VenueTrainingSettings key={`b-${c.venueId}`} adminKey={adminKey} course={c} onChanged={load} />
        ) : null}
        {step === 'kode' ? (
          <FacilitatorCodesAdmin key={`k-${c.venueId}`} adminKey={adminKey} scope={c.venueId} title={`Kode offline ${c.venueName}`} />
        ) : null}
        {step === 'nilai' ? <TrainingScoreRecap key={`n-${c.venueId}`} adminKey={adminKey} venueId={c.venueId} /> : null}
        {step === 'peserta' ? (
          <TeacherTrainingAdminPanel key={`p-${c.venueId}`} adminKey={adminKey} mode="trainings" fixedVenueId={c.venueId} onChanged={load} />
        ) : null}
        {step === 'plotting' ? (
          <FacilitatorPlotAdmin key={`f-${c.venueId}`} adminKey={adminKey} venueId={c.venueId} onChanged={load} />
        ) : null}
      </div>
    );
  }

  const totals = {
    venues: rows.length,
    needs: rows.filter((r) => r.needs.length).length,
    review: rows.reduce((n, r) => n + r.review, 0),
    empty: rows.reduce((n, r) => n + r.empty, 0),
  };

  return (
    <div className="vm-stack vt-wrap">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Pelatihan per wisata</h2>
            <p className="card-desc">Pilih wisata, lalu atur materi, biaya, kode, peserta, nilai, dan plotting khusus wisata itu.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Muat ulang</button>
        </div>
        <ol className="pl-steps" aria-label="Alur">
          <li><b>1</b> Isi materi</li>
          <li><b>2</b> Atur biaya</li>
          <li><b>3</b> Bagikan kode</li>
          <li><b>4</b> Terima peserta</li>
          <li><b>5</b> Lihat nilai</li>
          <li><b>6</b> Plot ke kunjungan</li>
        </ol>
        <div className="vt-totals">
          <span><b>{totals.venues}</b> wisata</span>
          <span className={totals.needs ? 'is-warn' : ''}><b>{totals.needs}</b> perlu perhatian</span>
          <span className={totals.review ? 'is-warn' : ''}><b>{totals.review}</b> peserta perlu ditinjau</span>
          <span className={totals.empty ? 'is-warn' : ''}><b>{totals.empty}</b> kunjungan belum ada fasilitator</span>
        </div>
        <div className="toolbar" style={{ marginTop: 12 }}>
          <input className="input grow" placeholder="Cari nama atau kota wisata" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </section>

      {error ? <div className="alert alert-error">{error}</div> : null}
      <div className="vt-tools" role="group" aria-label="Untuk semua wisata">
        {[['recap', 'Rekap nilai'], ['codes', 'Semua kode'], ['general', 'Materi umum']].map(([k, label]) => (
          <button key={k} type="button" className={`btn btn-sm ${tool === k ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={tool === k} onClick={() => setTool((t) => (t === k ? '' : k))}>
            {label}
          </button>
        ))}
      </div>
      {tool === 'recap' ? <TrainingScoreRecap adminKey={adminKey} /> : null}
      {tool === 'codes' ? <FacilitatorCodesAdmin adminKey={adminKey} title="Semua kode pelatihan" /> : null}
      {tool === 'general' ? <TeacherTrainingAdminPanel adminKey={adminKey} mode="modules" onChanged={load} /> : null}
      {!shown.length ? <section className="card"><div className="empty">Belum ada wisata yang cocok.</div></section> : null}

      <div className="vt-grid">
        {shown.map((r) => (
          <button key={r.c.venueId} type="button" className={`vt-card ${r.needs.length ? 'has-needs' : ''}`} onClick={() => { setSelected(r.c.venueId); setStep(r.needs.length && !r.c.specificModuleCount ? 'materi' : (r.review ? 'peserta' : (r.empty ? 'plotting' : 'materi'))); }}>
            <div className="vt-card-top">
              <strong>{r.c.venueName}</strong>
              <small>{[r.c.venueKind, r.c.city].filter(Boolean).join(' · ')}</small>
            </div>
            <dl className="vt-facts">
              <div><dt>Materi</dt><dd><Dot tone={r.c.specificModuleCount ? 'ok' : 'warn'} />{r.c.specificModuleCount || 'Belum ada'}</dd></div>
              <div><dt>Biaya</dt><dd><Dot tone={r.c.venueFeeSet ? 'ok' : 'warn'} />{r.c.venueFeeSet ? `Rp ${Number(r.c.trainingFee).toLocaleString('id-ID')}` : 'Belum diatur'}</dd></div>
              <div><dt>Peserta</dt><dd><Dot tone={r.review ? 'warn' : 'ok'} />{r.people}{r.review ? ` (${r.review} ditinjau)` : ''}</dd></div>
              <div><dt>Kunjungan</dt><dd><Dot tone={r.empty ? 'warn' : 'ok'} />{r.jobs}{r.empty ? ` (${r.empty} kosong)` : ''}</dd></div>
            </dl>
            <span className="vt-card-cta">{r.needs.length ? `${r.needs.length} hal perlu diselesaikan` : 'Semua siap'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
