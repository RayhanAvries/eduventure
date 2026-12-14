import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import { moneyIdr } from '../../utils/proof.js';
import QrCode from '../passport/QrCode.jsx';

/**
 * TeacherTrainingAdminPanel - Admin mengelola LMS Pelatihan Fasilitator per Wisata -> Program,
 * Verifikasi Pembayaran & Sertifikasi, serta Template & Image Safe Zone Sertifikat Resmi.
 */

const STATUS_FILTERS = [
  { value: '', label: 'Semua' },
  { value: 'ready', label: 'Siap Sertifikasi' },
  { value: 'training', label: 'Sedang Belajar / Bayar' },
  { value: 'certified', label: 'Tersertifikasi' },
  { value: 'rejected', label: 'Ditolak' },
];

const LESSON_LABELS = {
  video: 'Video YouTube',
  article: 'Artikel & Materi',
  document: 'Dokumen / Slide / PDF',
  quiz: 'Kuis Evaluasi',
};

const MODULE_EMPTY = {
  id: null,
  code: '',
  venueId: '',
  packageId: '',
  lessonType: 'video',
  youtubeUrl: '',
  attachmentName: '',
  attachmentMime: '',
  attachmentData: '',
  clearAttachment: false,
  quizQuestions: [],
  passingScore: 70,
  title: '',
  description: '',
  content: '',
  durationMinutes: 15,
  orderNum: 1,
  required: true,
  status: 'active',
};

function readAnyFileAsDataUrl(file, maxMb = 5) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('Pilih file.')); return; }
    if (file.size > maxMb * 1024 * 1024) { reject(new Error(`Ukuran file maksimal ${maxMb} MB.`)); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

function extractYtId(url) {
  const m = String(url || '').trim().match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})|^([A-Za-z0-9_-]{11})$/);
  return m ? (m[1] || m[2]) : null;
}

function statusChip(status) {
  if (status === 'certified') return 'chip-ok';
  if (status === 'ready') return 'chip-warn';
  if (status === 'rejected' || status === 'inactive') return 'chip-danger';
  return 'chip-muted';
}

function payChip(payment) {
  if (payment.isSettled) return 'chip-ok';
  if (payment.status === 'waiting_verification') return 'chip-warn';
  if (payment.status === 'rejected') return 'chip-danger';
  return 'chip-muted';
}

/** Pratinjau & Overlay Safe Zone Sertifikat Resmi Fasilitator. */
export function CertificateSafeZoneView({ template, data = {}, showGuides = true }) {
  const tpl = template || {};
  const top = Number(tpl.safeTopPct) || 12;
  const right = Number(tpl.safeRightPct) || 10;
  const bottom = Number(tpl.safeBottomPct) || 12;
  const left = Number(tpl.safeLeftPct) || 10;
  const isPortrait = tpl.orientation === 'portrait';
  const ratio = isPortrait ? '210 / 297' : '297 / 210';
  const qrPos = tpl.qrPosition || 'bottom-right';
  const verifyUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/v1/public/training-certificates/${encodeURIComponent(data.certificateCode || 'KVF-PREVIEW')}`
    : (data.certificateCode || 'KVF-PREVIEW');

  const safeStyle = {
    position: 'absolute',
    top: `${top}%`,
    right: `${right}%`,
    bottom: `${bottom}%`,
    left: `${left}%`,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    alignItems: 'center',
    textAlign: 'center',
    padding: '1% 2%',
    lineHeight: 1.2,
    color: tpl.textColor || '#1e1b4b',
    border: showGuides ? '2px dashed #10b981' : 'none',
    background: showGuides ? 'rgba(255, 255, 255, 0.25)' : 'transparent',
    boxSizing: 'border-box',
    overflow: 'hidden',
  };

  return (
    <div
      className="cert-canvas"
      style={{
        containerType: 'inline-size',
        position: 'relative',
        width: '100%',
        aspectRatio: ratio,
        borderRadius: 12,
        overflow: 'hidden',
        border: '1px solid #cbd5e1',
        background: tpl.imageUrl
          ? `center / cover no-repeat url("${tpl.imageUrl}")`
          : '#fbf8ff',
        boxShadow: '0 8px 26px rgba(15, 23, 42, 0.08)',
      }}
    >
      {!tpl.imageUrl ? (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: '3%',
            border: `4px double ${tpl.accentColor || '#4e1d69'}`,
            borderRadius: 8,
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {/* Visual area bleed / di luar batas aman cetak saat editor Safe Zone aktif */}
      {showGuides ? (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            borderTop: `${top}px`,
            boxShadow: 'inset 0 0 0 4px rgba(239, 68, 68, 0.35)',
          }}
        >
          <span style={{
            position: 'absolute', top: 6, left: 10, fontSize: 10, fontWeight: 700,
            padding: '2px 7px', borderRadius: 99, background: 'rgba(239, 68, 68, 0.88)', color: '#fff',
          }}>
            Area Margin / Bleed ({top}% / {right}% / {bottom}% / {left}%)
          </span>
          <span style={{
            position: 'absolute', top: `${top}%`, left: `${left}%`, transform: 'translate(6px, -50%)',
            fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: '#10b981', color: '#fff',
          }}>
            IMAGE SAFE ZONE (Teks &amp; QR Terjaga Aman Di Sini)
          </span>
        </div>
      ) : null}

      <div style={safeStyle}>
        <div style={{ width: '100%' }}>
          <div style={{ fontSize: 'min(13px, 2.03cqw)', fontWeight: 800, letterSpacing: '0.16em', color: tpl.accentColor || '#4e1d69' }}>
            {tpl.orgTitle || 'KIDVERSA EDUVENTURE INDONESIA'}
          </div>
          <div style={{ fontSize: 'min(26px, 4.06cqw)', fontWeight: 900, letterSpacing: '0.04em', marginTop: '0.6cqw' }}>
            {tpl.headline || 'SERTIFIKAT FASILITATOR RESMI'}
          </div>
          <div style={{ fontSize: 'min(12px, 1.88cqw)', opacity: 0.8, marginTop: '0.6cqw' }}>
            No. {data.certificateNumber || 'CERT-KV-01-001-0001'}
          </div>
        </div>

        <div style={{ width: '100%', margin: '0.6cqw 0' }}>
          <div style={{ fontSize: 'min(13px, 2.03cqw)', opacity: 0.85 }}>{tpl.subtitle || 'Diberikan dengan bangga kepada:'}</div>
          <div style={{ fontSize: 'min(32px, 5.00cqw)', fontWeight: 800, color: tpl.accentColor || '#4e1d69', margin: '0.6cqw 0' }}>
            {data.teacherName || 'Nama Guru Fasilitator'}
          </div>
          <div style={{ fontSize: 'min(14px, 2.19cqw)', lineHeight: 1.25, maxWidth: '92%', margin: '0 auto' }}>
            Telah menyelesaikan kurikulum LMS dan dinyatakan berkompeten sebagai <strong>Fasilitator Resmi</strong> untuk{' '}
            <strong>{data.venueName || 'Nama Tempat Wisata'}</strong> · Program <strong>{data.programName || 'Nama Program Wisata'}</strong>.
          </div>
        </div>

        <div style={{
          width: '100%',
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: qrPos === 'bottom-center' ? 'space-around' : (qrPos === 'bottom-left' ? 'space-between' : 'space-between'),
          flexDirection: qrPos === 'bottom-left' ? 'row-reverse' : 'row',
          gap: '2cqw',
        }}>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 'min(12px, 1.88cqw)', opacity: 0.78 }}>
              Diterbitkan pada {data.certifiedDate || new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
              {data.validUntil ? ` · Berlaku sampai ${data.validUntil}` : ''}
            </div>
            <div style={{ fontSize: 'min(15px, 2.34cqw)', fontWeight: 800, marginTop: '1.5cqw' }}>
              {tpl.signerName || 'Manajemen Kidversa Indonesia'}
            </div>
            <div style={{ fontSize: 'min(12px, 1.88cqw)', opacity: 0.82 }}>
              {tpl.signerRole || 'Direktur Program Eduventure'}
            </div>
          </div>

          {tpl.showQr !== false ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: '#fff', padding: '0.8cqw', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <QrCode className="cert-qr" value={verifyUrl} size={62} dark={tpl.accentColor || '#4e1d69'} quiet={1} title="QR Verifikasi Sertifikat Fasilitator" />
              <span style={{ fontSize: 'min(8px, 1.5cqw)', fontWeight: 700, color: '#475569', marginTop: 2 }}>{data.certificateCode || 'KVF-RESMI'}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function TeacherTrainingAdminPanel({ adminKey, mode = 'trainings', fixedVenueId = null, section = null, onChanged = null }) {
  // fixedVenueId + section dipakai halaman "Pelatihan per Wisata": satu wisata, satu bagian.
  const [subMode, setSubMode] = useState(section || 'lms'); // 'lms' | 'fees' | 'cert'
  const [trainings, setTrainings] = useState([]);
  const [modules, setModules] = useState([]);
  const [courses, setCourses] = useState([]);
  const [venues, setVenues] = useState([]);
  const [certTpl, setCertTpl] = useState(null);
  const [feeDrafts, setFeeDrafts] = useState({});
  const [placeChoice, setPlaceChoice] = useState({});
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [moduleForm, setModuleForm] = useState(null);

  const notify = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 4500);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [trainingData, venueData] = await Promise.all([
        api.adminTeacherTrainings(adminKey),
        api.adminVenues(adminKey),
      ]);
      const rows = trainingData.trainings || [];
      setTrainings(rows);
      setModules(trainingData.modules || []);
      const courseList = trainingData.courses || [];
      setCourses(courseList);
      setVenues(venueData.venues || []);
      if (trainingData.certificateTemplate) {
        setCertTpl({ ...trainingData.certificateTemplate, imageData: '', clearImage: false });
      }
      const choices = {};
      for (const row of rows) {
        choices[row.id] = (row.placement && row.placement.venue.id) || row.venueId || row.preferences.preferredVenueId || '';
      }
      setPlaceChoice(choices);
      const fees = {};
      for (const c of courseList) {
        for (const p of c.programs || []) {
          fees[`${c.venueId}:${p.packageId}`] = p.trainingFee;
        }
      }
      setFeeDrafts(fees);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  const packagesForFormVenue = useMemo(() => {
    if (!moduleForm || !moduleForm.venueId) return [];
    const c = courses.find((v) => Number(v.venueId) === Number(moduleForm.venueId));
    return c ? c.programs || [] : [];
  }, [courses, moduleForm]);

  async function act(row, action, payload = {}, confirmText = null) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(`${action}-${row.id}`);
    setError(null);
    try {
      const res = await api.adminTeacherTrainingAction(adminKey, row.id, action, payload);
      notify(res.message);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function rejectPayment(row) {
    const reason = window.prompt(`Alasan menolak bukti pembayaran ${row.teacher?.name}:`, 'Bukti transfer belum sesuai atau nominal kurang.');
    if (reason === null) return;
    act(row, 'payment/reject', { reason });
  }

  function rejectTraining(row) {
    const notes = window.prompt('Alasan penolakan (opsional):', '');
    if (notes === null) return;
    act(row, 'reject', { notes });
  }

  async function saveModule(event) {
    event.preventDefault();
    setBusy('module-save');
    setError(null);
    try {
      const forSv = moduleForm.venueId === 'sv';
      const payload = {
        code: moduleForm.code,
        courseType: forSv ? 'school_visit' : '',
        venue_id: !forSv && moduleForm.venueId ? Number(moduleForm.venueId) : null,
        package_id: !forSv && moduleForm.venueId && moduleForm.packageId ? Number(moduleForm.packageId) : null,
        lesson_type: moduleForm.lessonType || 'article',
        youtube_url: moduleForm.youtubeUrl || '',
        attachment_name: moduleForm.attachmentName || '',
        attachment_mime: moduleForm.attachmentMime || '',
        attachment_data: moduleForm.attachmentData || undefined,
        clearAttachment: Boolean(moduleForm.clearAttachment),
        quiz_questions: moduleForm.quizQuestions || [],
        passing_score: Number(moduleForm.passingScore) || 70,
        title: moduleForm.title,
        description: moduleForm.description,
        content: moduleForm.content,
        duration_minutes: Number(moduleForm.durationMinutes) || 15,
        order_num: Number(moduleForm.orderNum) || 0,
        required: Boolean(moduleForm.required),
        status: moduleForm.status,
      };
      if (moduleForm.id) await api.adminUpdateTrainingModule(adminKey, moduleForm.id, payload);
      else await api.adminCreateTrainingModule(adminKey, payload);
      notify('Modul LMS tersimpan.');
      setModuleForm(null);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function toggleModule(module) {
    setBusy(`module-${module.id}`);
    setError(null);
    try {
      const next = module.status === 'active' ? 'inactive' : 'active';
      await api.adminUpdateTrainingModule(adminKey, module.id, { status: next });
      notify(next === 'active' ? 'Materi diaktifkan.' : 'Materi dinonaktifkan.');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deleteModule(module) {
    if (!window.confirm(`Hapus modul "${module.title}"?`)) return;
    setBusy(`module-${module.id}`);
    setError(null);
    try {
      await api.adminDeleteTrainingModule(adminKey, module.id);
      notify('Modul dihapus.');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveCourseFee(venueId, packageId) {
    const key = `${venueId}:${packageId}`;
    setBusy(`fee-${key}`);
    setError(null);
    try {
      const val = feeDrafts[key];
      const res = await api.adminUpdateTrainingCourseFee(adminKey, venueId, packageId, val === '' ? null : Number(val));
      notify(res.message || 'Biaya pelatihan program diperbarui.');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function saveCertTemplate(event) {
    event.preventDefault();
    if (!certTpl) return;
    setBusy('cert-tpl');
    setError(null);
    try {
      const res = await api.adminSaveCertificateTemplate(adminKey, {
        orientation: certTpl.orientation,
        safeTopPct: Number(certTpl.safeTopPct),
        safeRightPct: Number(certTpl.safeRightPct),
        safeBottomPct: Number(certTpl.safeBottomPct),
        safeLeftPct: Number(certTpl.safeLeftPct),
        textColor: certTpl.textColor,
        accentColor: certTpl.accentColor,
        orgTitle: certTpl.orgTitle,
        headline: certTpl.headline,
        subtitle: certTpl.subtitle,
        signerName: certTpl.signerName,
        signerRole: certTpl.signerRole,
        qrPosition: certTpl.qrPosition,
        showQr: Boolean(certTpl.showQr),
        imageData: certTpl.imageData || undefined,
        clearImage: Boolean(certTpl.clearImage),
      });
      setCertTpl({ ...res.template, imageData: '', clearImage: false });
      notify(res.message || 'Template & Image Safe Zone sertifikat tersimpan.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const alerts = (
    <>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
    </>
  );

  if (mode === 'modules') {
    const filteredModules = modules.filter((m) => {
      if (fixedVenueId === 'sv') return m.courseType === 'school_visit';
      if (fixedVenueId) return String(m.venueId) === String(fixedVenueId);
      if (scopeFilter === 'all') return true;
      if (scopeFilter === 'general') return !m.venueId && !m.courseType;
      if (scopeFilter === 'sv') return m.courseType === 'school_visit';
      return String(m.venueId) === String(scopeFilter);
    });
    const ytPreviewId = moduleForm ? extractYtId(moduleForm.youtubeUrl) : null;

    return (
      <div className="vm-stack">
        {!section ? <section className="card card-compact">
          <div className="card-head">
            <div>
              <h2 className="card-title">LMS Modul Pelatihan, Tarif per Program &amp; Safe Zone Sertifikat</h2>
              <p className="card-desc">
                Materi, kuis, biaya, dan sertifikat.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className={`btn btn-sm ${subMode === 'lms' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubMode('lms')}>
                Kurikulum LMS ({modules.length})
              </button>
              <button type="button" className={`btn btn-sm ${subMode === 'fees' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubMode('fees')}>
                Biaya per Wisata/Program
              </button>
              <button type="button" className={`btn btn-sm ${subMode === 'cert' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSubMode('cert')}>
                Sertifikat &amp; Safe Zone
              </button>
            </div>
          </div>
        </section> : null}

        {alerts}

        {subMode === 'lms' ? (
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Materi LMS Pelatihan Fasilitator</h2>
                <p className="card-desc">
                  Bisa ditujukan untuk Umum atau spesifik ke <strong>Tempat Wisata -&gt; Program</strong> tertentu agar setiap wisata punya materi pelatihan berbeda.
                </p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setModuleForm({ ...MODULE_EMPTY, venueId: fixedVenueId ? String(fixedVenueId) : '' })}>
                + Tambah Materi LMS
              </button>
            </div>

            {moduleForm ? (
              <form className="vm-form" style={{ marginTop: 12, marginBottom: 16, padding: 16, borderRadius: 14, border: '1px solid var(--line)', background: '#faf8fd' }} onSubmit={saveModule}>
                <h3 style={{ marginTop: 0 }}>{moduleForm.id ? `Ubah Materi: ${moduleForm.title}` : 'Buat Materi LMS Baru'}</h3>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Target Tempat Wisata (Opsional)</span>
                    <select className="select" value={moduleForm.venueId || ''} disabled={Boolean(fixedVenueId)} onChange={(e) => setModuleForm({ ...moduleForm, venueId: e.target.value, packageId: '' })}>
                      {!fixedVenueId ? <option value="">Umum (Semua Pelatihan)</option> : null}
                      {!fixedVenueId || fixedVenueId === 'sv' ? <option value="sv">School Visit</option> : null}
                      {courses.filter((c) => !fixedVenueId || Number(c.venueId) === Number(fixedVenueId)).map((c) => <option key={c.venueId} value={c.venueId}>{c.venueName}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="label">Target Program di Wisata Ini</span>
                    <select className="select" value={moduleForm.packageId || ''} disabled={!moduleForm.venueId || moduleForm.venueId === 'sv'} onChange={(e) => setModuleForm({ ...moduleForm, packageId: e.target.value })}>
                      <option value="">Semua Program di Wisata Terpilih</option>
                      {packagesForFormVenue.map((p) => <option key={p.packageId} value={p.packageId}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="label">Jenis Materi LMS</span>
                    <select className="select" value={moduleForm.lessonType} onChange={(e) => setModuleForm({ ...moduleForm, lessonType: e.target.value })}>
                      <option value="video">Video Pembelajaran (YouTube)</option>
                      <option value="article">Artikel / Modul Teks</option>
                      <option value="document">Dokumen / PDF / Slide Upload</option>
                      <option value="quiz">Kuis Evaluasi Pilihan Ganda</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="label">Kode</span>
                    <input className="input" value={moduleForm.code} placeholder="Otomatis" onChange={(e) => setModuleForm({ ...moduleForm, code: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Judul Materi *</span>
                    <input className="input" required value={moduleForm.title} onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Durasi (menit)</span>
                    <input className="input" type="number" min="1" value={moduleForm.durationMinutes} onChange={(e) => setModuleForm({ ...moduleForm, durationMinutes: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Urutan</span>
                    <input className="input" type="number" min="0" value={moduleForm.orderNum} onChange={(e) => setModuleForm({ ...moduleForm, orderNum: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Status &amp; Syarat</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <select className="select" value={moduleForm.required ? '1' : '0'} onChange={(e) => setModuleForm({ ...moduleForm, required: e.target.value === '1' })}>
                        <option value="1">Wajib</option>
                        <option value="0">Opsional</option>
                      </select>
                      <select className="select" value={moduleForm.status} onChange={(e) => setModuleForm({ ...moduleForm, status: e.target.value })}>
                        <option value="active">Aktif</option>
                        <option value="inactive">Nonaktif</option>
                      </select>
                    </div>
                  </label>
                </div>

                <label className="field" style={{ marginTop: 8 }}>
                  <span className="label">Link Video YouTube (Opsional — Otomatis Menjadi Pemutar Video LMS)</span>
                  <input
                    className="input"
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/..."
                    value={moduleForm.youtubeUrl || ''}
                    onChange={(e) => setModuleForm({ ...moduleForm, youtubeUrl: e.target.value })}
                  />
                </label>
                {ytPreviewId ? (
                  <div style={{ marginTop: 8, maxWidth: 460 }}>
                    <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--line)' }}>
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${ytPreviewId}`}
                        title="Pratinjau YouTube LMS"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                        allowFullScreen
                      />
                    </div>
                  </div>
                ) : null}

                <div className="field" style={{ marginTop: 10 }}>
                  <span className="label">Upload File Materi / PDF / Slide / Gambar (Opsional, maks. 5 MB)</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                      Pilih File Materi
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.pptx,.docx,.txt"
                        style={{ display: 'none' }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            const dataUrl = await readAnyFileAsDataUrl(f, 5);
                            setModuleForm((prev) => ({
                              ...prev,
                              attachmentName: f.name,
                              attachmentMime: f.type,
                              attachmentData: dataUrl,
                              clearAttachment: false,
                            }));
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      />
                    </label>
                    {moduleForm.attachmentName && !moduleForm.clearAttachment ? (
                      <>
                        <span className="chip chip-ok">{moduleForm.attachmentName}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setModuleForm((prev) => ({ ...prev, attachmentData: '', attachmentName: '', clearAttachment: true }))}
                        >
                          Hapus Lampiran
                        </button>
                      </>
                    ) : <small className="vm-muted">Belum ada file lampiran.</small>}
                  </div>
                </div>

                <label className="field" style={{ marginTop: 8 }}>
                  <span className="label">Ringkasan Singkat</span>
                  <input className="input" value={moduleForm.description} onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })} />
                </label>
                <label className="field" style={{ marginTop: 8 }}>
                  <span className="label">Isi Materi / Panduan Lengkap</span>
                  <textarea className="textarea" rows={5} value={moduleForm.content} onChange={(e) => setModuleForm({ ...moduleForm, content: e.target.value })} placeholder="Tuliskan materi, SOP fasilitator di pos wahana, atau instruksi menonton video..." />
                </label>

                <div className="tq-editor">
                  <div className="tq-editor-head">
                    <div>
                      <strong>Soal</strong>
                      <p className="hint">Soal latihan langsung dicek dan menampilkan pembahasan, tidak dinilai. Soal kuis evaluasi dinilai dan wajib lulus.</p>
                    </div>
                    <label className="tq-pass">
                      <span>Nilai lulus</span>
                      <input className="input" type="number" min="0" max="100" value={moduleForm.passingScore ?? 70} onChange={(e) => setModuleForm({ ...moduleForm, passingScore: e.target.value })} />
                      <span>%</span>
                    </label>
                  </div>
                  {(moduleForm.quizQuestions || []).map((q, qi) => {
                    const setQ = (patch) => setModuleForm((prev) => ({
                      ...prev,
                      quizQuestions: prev.quizQuestions.map((x, idx) => (idx === qi ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)),
                    }));
                    return (
                      <div key={qi} className={`tq-item ${q.practice ? 'is-practice' : ''}`}>
                        <div className="tq-item-head">
                          <strong>Soal {qi + 1}</strong>
                          <div className="tq-kind" role="radiogroup" aria-label={`Jenis soal ${qi + 1}`}>
                            <button type="button" role="radio" aria-checked={!q.practice} className={!q.practice ? 'is-on' : ''} onClick={() => setQ({ practice: false })}>Kuis evaluasi</button>
                            <button type="button" role="radio" aria-checked={Boolean(q.practice)} className={q.practice ? 'is-on' : ''} onClick={() => setQ({ practice: true })}>Latihan</button>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm sv-danger-text"
                            onClick={() => setModuleForm((prev) => ({ ...prev, quizQuestions: prev.quizQuestions.filter((_, idx) => idx !== qi) }))}
                          >
                            Hapus soal
                          </button>
                        </div>
                        <textarea className="textarea" rows={2} placeholder="Tulis pertanyaan" value={q.question} onChange={(e) => setQ({ question: e.target.value })} />
                        <span className="hint">Pilih bulatan di depan jawaban yang benar.</span>
                        <div className="tq-options">
                          {(q.options || []).map((opt, oi) => (
                            <div key={oi} className={`tq-option ${Number(q.correctIndex) === oi ? 'is-correct' : ''}`}>
                              <input
                                type="radio"
                                name={`q-${qi}`}
                                checked={Number(q.correctIndex) === oi}
                                aria-label={`Jawaban benar: pilihan ${String.fromCharCode(65 + oi)}`}
                                onChange={() => setQ({ correctIndex: oi })}
                              />
                              <input className="input" placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`} value={opt} onChange={(e) => setQ((x) => ({ options: x.options.map((o, j) => (j === oi ? e.target.value : o)) }))} />
                              {q.options.length > 2 ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  aria-label={`Hapus pilihan ${String.fromCharCode(65 + oi)}`}
                                  onClick={() => setQ((x) => ({
                                    options: x.options.filter((_, j) => j !== oi),
                                    correctIndex: Number(x.correctIndex) > oi ? Number(x.correctIndex) - 1 : (Number(x.correctIndex) === oi ? 0 : Number(x.correctIndex)),
                                  }))}
                                >
                                  Hapus
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                        {(q.options || []).length < 6 ? (
                          <button type="button" className="btn btn-ghost btn-sm tq-add-opt" onClick={() => setQ((x) => ({ options: [...x.options, ''] }))}>Tambah pilihan</button>
                        ) : null}
                        <label className="field">
                          <span className="label">Pembahasan {q.practice ? '(tampil setelah menjawab)' : '(opsional)'}</span>
                          <textarea className="textarea" rows={2} maxLength={400} placeholder="Mengapa jawaban ini benar?" value={q.explanation || ''} onChange={(e) => setQ({ explanation: e.target.value })} />
                        </label>
                      </div>
                    );
                  })}
                  <div className="tq-add">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setModuleForm((prev) => ({ ...prev, quizQuestions: [...(prev.quizQuestions || []), { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', practice: true }] }))}
                    >
                      Tambah soal latihan
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setModuleForm((prev) => ({ ...prev, quizQuestions: [...(prev.quizQuestions || []), { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', practice: false }] }))}
                    >
                      Tambah soal kuis evaluasi
                    </button>
                  </div>
                </div>

                {error ? <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div> : null}
                <div className="vm-form-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="btn btn-ghost" onClick={() => setModuleForm(null)}>Batal</button>
                  <button type="submit" className="btn btn-primary" disabled={busy === 'module-save'}>
                    {moduleForm.id ? 'Simpan Perubahan Materi' : 'Simpan Materi LMS'}
                  </button>
                </div>
              </form>
            ) : null}

            {!fixedVenueId ? <div className="admin-filters" style={{ marginTop: 10 }}>
              <select className="select" value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)} style={{ maxWidth: 320 }}>
                <option value="all">Semua Kurikulum ({modules.length})</option>
                <option value="general">Umum / Dasar Semua Pelatihan</option>
                <option value="sv">School Visit</option>
                {courses.map((c) => <option key={c.venueId} value={c.venueId}>Wisata: {c.venueName}</option>)}
              </select>
            </div> : null}

            <div className="vm-stack" style={{ marginTop: 12 }}>
              {filteredModules.map((module) => (
                <article className="admin-module" key={module.id}>
                  <div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
                      <span className="vm-code">{module.code}</span>
                      <strong>{module.title}</strong>
                      <span className="chip">{LESSON_LABELS[module.lessonType] || module.lessonType}</span>
                      <span className={`chip ${module.venueId ? 'chip-warn' : 'chip-ok'}`}>{module.scopeLabel}</span>
                    </div>
                    <span className="vm-muted">
                      {module.durationMinutes} menit · {module.required ? 'Wajib' : 'Opsional'} · {module.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      {module.youtubeId ? ' · Ada Video YouTube' : ''}
                      {module.hasAttachment ? ` · File: ${module.attachmentName}` : ''}
                      {(() => {
                        const qs = module.quizQuestions || [];
                        const lat = qs.filter((q) => q.practice).length;
                        const kuis = qs.length - lat;
                        return `${lat ? ` · Latihan ${lat} soal` : ''}${kuis ? ` · Kuis ${kuis} soal (lulus ${module.passingScore}%)` : ''}`;
                      })()}
                    </span>
                  </div>
                  <div className="actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModuleForm({ ...MODULE_EMPTY, ...module, venueId: module.courseType === 'school_visit' ? 'sv' : (module.venueId || ''), packageId: module.packageId || '', attachmentData: '', clearAttachment: false })}>Ubah</button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy === `module-${module.id}`} onClick={() => toggleModule(module)}>{module.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy === `module-${module.id}`} onClick={() => deleteModule(module)}>Hapus</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {subMode === 'fees' ? (
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Pengaturan Biaya Pelatihan per Tempat Wisata</h2>
                <p className="card-desc">
                  Sekali bayar untuk semua program di wisata ini. Kosongkan untuk tarif umum.
                </p>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Tempat Wisata</th>
                    <th>Program yang termasuk</th>
                    <th>Modul LMS</th>
                    <th>Biaya Pelatihan (Rp)</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.filter((c) => !fixedVenueId || Number(c.venueId) === Number(fixedVenueId)).map((c) => {
                    const fKey = `${c.venueId}:0`;
                    return (
                      <tr key={fKey}>
                        <td><strong>{c.venueName}</strong><div className="vm-muted">{c.city || '-'}</div></td>
                        <td>{(c.programs || []).length ? (c.programs || []).map((p) => p.name).join(', ') : <span className="vm-muted">Belum ada program</span>}</td>
                        <td>{c.specificModuleCount} khusus ({c.moduleCount} total dgn umum)</td>
                        <td>
                          <input
                            className="input"
                            style={{ maxWidth: 160 }}
                            type="number"
                            min="0"
                            step="5000"
                            value={feeDrafts[fKey] ?? c.trainingFee}
                            onChange={(e) => setFeeDrafts((prev) => ({ ...prev, [fKey]: e.target.value }))}
                          />
                          {!c.venueFeeSet ? <div className="vm-muted">Mengikuti biaya program/tarif umum</div> : null}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy === `fee-${fKey}`}
                            onClick={() => saveCourseFee(c.venueId, 0)}
                          >
                            Simpan Biaya
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {subMode === 'cert' && certTpl ? (
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Desainer Sertifikat Resmi &amp; Image Safe Zone Fasilitator</h2>
                <p className="card-desc">
                  Unggah gambar desain sertifikat resmi Anda, lalu sesuaikan margin <strong>Image Safe Zone</strong> (kotak garis hijau) agar seluruh teks nama fasilitator, program, nomor sertifikat, dan QR keaslian selalu aman berada di dalam bingkai gambar tanpa terpotong.
                </p>
              </div>
            </div>

            <form className="vm-form" style={{ marginTop: 12 }} onSubmit={saveCertTemplate}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(340px, 1.35fr)', gap: 18, alignItems: 'start' }}>
                <div className="vm-stack">
                  <div className="field">
                    <span className="label">1. Upload Gambar Background Sertifikat Resmi (PNG / JPG / WEBP)</span>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                        {certTpl.imageUrl || certTpl.imageData ? 'Ganti Gambar Sertifikat' : 'Pilih File Gambar Sertifikat'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          style={{ display: 'none' }}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              const dataUrl = await readAnyFileAsDataUrl(f, 4.5);
                              setCertTpl((prev) => ({ ...prev, imageData: dataUrl, imageUrl: dataUrl, clearImage: false }));
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        />
                      </label>
                      {certTpl.imageUrl || certTpl.imageData ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setCertTpl((prev) => ({ ...prev, imageData: '', imageUrl: null, clearImage: true }))}
                        >
                          Reset ke Default
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="vm-form-grid">
                    <label className="field">
                      <span className="label">Orientasi</span>
                      <select className="select" value={certTpl.orientation} onChange={(e) => setCertTpl({ ...certTpl, orientation: e.target.value })}>
                        <option value="landscape">Landscape (A4 Mendatar)</option>
                        <option value="portrait">Portrait (A4 Tegak)</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="label">Posisi QR Keaslian</span>
                      <select className="select" value={certTpl.qrPosition} onChange={(e) => setCertTpl({ ...certTpl, qrPosition: e.target.value })}>
                        <option value="bottom-right">Pojok Kanan Bawah</option>
                        <option value="bottom-left">Pojok Kiri Bawah</option>
                        <option value="bottom-center">Tengah Sejajar TTD</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="label">Safe Margin Atas ({certTpl.safeTopPct}%)</span>
                      <input type="range" min="4" max="28" value={certTpl.safeTopPct} onChange={(e) => setCertTpl({ ...certTpl, safeTopPct: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      <span className="label">Safe Margin Bawah ({certTpl.safeBottomPct}%)</span>
                      <input type="range" min="4" max="28" value={certTpl.safeBottomPct} onChange={(e) => setCertTpl({ ...certTpl, safeBottomPct: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      <span className="label">Safe Margin Kiri ({certTpl.safeLeftPct}%)</span>
                      <input type="range" min="4" max="28" value={certTpl.safeLeftPct} onChange={(e) => setCertTpl({ ...certTpl, safeLeftPct: Number(e.target.value) })} />
                    </label>
                    <label className="field">
                      <span className="label">Safe Margin Kanan ({certTpl.safeRightPct}%)</span>
                      <input type="range" min="4" max="28" value={certTpl.safeRightPct} onChange={(e) => setCertTpl({ ...certTpl, safeRightPct: Number(e.target.value) })} />
                    </label>
                  </div>

                  <div className="vm-form-grid">
                    <label className="field"><span className="label">Judul Lembaga</span><input className="input" value={certTpl.orgTitle} onChange={(e) => setCertTpl({ ...certTpl, orgTitle: e.target.value })} /></label>
                    <label className="field"><span className="label">Judul Sertifikat</span><input className="input" value={certTpl.headline} onChange={(e) => setCertTpl({ ...certTpl, headline: e.target.value })} /></label>
                    <label className="field"><span className="label">Penandatangan</span><input className="input" value={certTpl.signerName} onChange={(e) => setCertTpl({ ...certTpl, signerName: e.target.value })} /></label>
                    <label className="field"><span className="label">Jabatan</span><input className="input" value={certTpl.signerRole} onChange={(e) => setCertTpl({ ...certTpl, signerRole: e.target.value })} /></label>
                    <label className="field"><span className="label">Warna Teks</span><input className="input" type="color" value={certTpl.textColor} onChange={(e) => setCertTpl({ ...certTpl, textColor: e.target.value })} /></label>
                    <label className="field"><span className="label">Warna Aksen</span><input className="input" type="color" value={certTpl.accentColor} onChange={(e) => setCertTpl({ ...certTpl, accentColor: e.target.value })} /></label>
                  </div>

                  <button type="submit" className="btn btn-primary" disabled={busy === 'cert-tpl'}>
                    {busy === 'cert-tpl' ? 'Menyimpan Template...' : 'Simpan Template & Safe Zone Sertifikat'}
                  </button>
                </div>

                <div>
                  <span className="label" style={{ display: 'block', marginBottom: 8 }}>Pratinjau Langsung Image Safe Zone</span>
                  <CertificateSafeZoneView template={certTpl} showGuides />
                </div>
              </div>
            </form>
          </section>
        ) : null}
      </div>
    );
  }

  const needsReview = (row) => row.status === 'ready' || row.payment.status === 'waiting_verification'
    || (row.classMode === 'offline' && row.payment.isSettled && row.status === 'training');
  const kw = search.trim().toLowerCase();
  const inFixed = (row) => (fixedVenueId === 'sv'
    ? row.courseType === 'school_visit'
    : Number(row.course && row.course.venueId) === Number(fixedVenueId));
  const groupName = (row) => (row.courseType === 'school_visit' ? 'School Visit' : row.course && row.course.venueId ? row.course.venueName : 'Umum');
  const shown = trainings.filter((row) => {
    if (filter && row.status !== filter) return false;
    const venueName = groupName(row);
    if (fixedVenueId && !inFixed(row)) return false;
    if (venueFilter && venueName !== venueFilter) return false;
    if (!kw) return true;
    const t = row.teacher || {};
    return `${t.name || ''} ${t.email || ''} ${t.teacherCode || ''}`.toLowerCase().includes(kw);
  });
  const scoped = fixedVenueId ? trainings.filter(inFixed) : trainings;
  const waitingCount = scoped.filter(needsReview).length;
  const certifiedCount = scoped.filter((row) => row.isCertified).length;
  const unplacedCount = scoped.filter((row) => row.isCertified && !row.placement && row.courseType !== 'school_visit').length;

  const venueNames = [];
  trainings.forEach((row) => {
    const n = groupName(row);
    if (!venueNames.includes(n)) venueNames.push(n);
  });
  const groups = new Map();
  shown.forEach((row) => {
    const n = groupName(row);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(row);
  });
  // Wisata dengan pekerjaan menunggu tampil paling atas.
  const groupList = [...groups.entries()].sort((x, y) => (
    y[1].filter(needsReview).length - x[1].filter(needsReview).length
  ));

  function renderRow(row) {
    const t = row.teacher || {};
    const pay = row.payment;
    const prog = row.progress || {};
    const pct = prog.requiredTotal ? Math.round((prog.requiredCompleted / prog.requiredTotal) * 100) : 0;
    const isSvRow = row.courseType === 'school_visit';
    const programName = row.course && (row.course.venueId || isSvRow) ? row.course.packageName : 'Pelatihan umum';
    const courseLabel = row.course && (row.course.venueId || isSvRow)
      ? `${row.course.venueName} · ${row.course.packageName}`
      : 'Pelatihan Umum';
    return (
      <article className="admin-facilitator" key={row.id}>
        <div className="admin-facilitator-main">
          <div className="admin-facilitator-head">
            <strong>{t.name}</strong>
            <span className={`chip ${row.certExpired ? 'chip-warn' : statusChip(row.status)}`}>{row.statusLabel}</span>
            <span className="chip chip-muted">{row.classMode === 'offline' ? 'Offline' : 'Online'}</span>
            <span className={`chip ${payChip(pay)}`}>{pay.statusLabel}</span>
          </div>
          <span className="vm-muted">
            {programName}
            {row.status === 'certified'
              ? ` · ${row.placement ? `Ditempatkan: ${row.placement.venue.name}` : 'Belum ditempatkan'}`
              : ` · Modul ${prog.requiredCompleted || 0}/${prog.requiredTotal || 0}`}
            {row.certExpiresAt ? ` · Berlaku sampai ${row.certExpiresAt}` : ''}
            {row.scores && row.scores.average !== null ? ` · Nilai ${row.scores.average}` : ''}
            {row.viaCode ? ` · Kode ${row.viaCode}` : ''}
          </span>
          {row.status !== 'certified' ? (
            <div className="fm-progress-row" style={{ marginTop: '0.6cqw' }}>
              <div className="fm-progress"><div className="fm-progress-bar" style={{ width: `${pct}%` }} /></div>
            </div>
          ) : null}
          <details className="admin-fx-more">
            <summary>Rincian</summary>
            <div className="admin-fx-detail">
              <span>{t.email} · {t.phone || 'tanpa telepon'} · {t.teacherCode || '-'}{t.schoolName ? ` · ${t.schoolName}` : ''}</span>
              {row.certificateNumber ? <span>Sertifikat: {row.certificateNumber}</span> : null}
              <span>
                Biaya: {moneyIdr(row.fee.finalFee)}{row.fee.discountPct ? ` (diskon ${row.fee.discountPct}%)` : ''}
                {pay.target ? ` · Tujuan: ${pay.target}` : ''}
                {pay.senderAccountName ? ` · Pengirim: ${[pay.senderBank, pay.senderAccountName].filter(Boolean).join(' a.n. ')}` : ''}
                {pay.proofReference ? ` · Ref: ${pay.proofReference}` : ''}
                {pay.paidAmountReported ? ` · Nominal: ${moneyIdr(pay.paidAmountReported)}` : ''}
              </span>
              {t.payoutAccountNumber ? <span>Rek. honor: {t.payoutBankName} {t.payoutAccountNumber}</span> : null}
              {pay.rejectionReason ? <span style={{ color: 'var(--red)' }}>Alasan tolak bayar: {pay.rejectionReason}</span> : null}
              {row.adminNotes ? <span>Catatan: {row.adminNotes}</span> : null}
              {pay.proofImage ? (
                <img src={pay.proofImage} alt={`Bukti pembayaran ${t.name}`} style={{ maxHeight: 140, borderRadius: 8, border: '1px solid var(--line)' }} />
              ) : null}
              {row.status !== 'rejected' ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => rejectTraining(row)}>Tolak pendaftaran</button>
              ) : null}
            </div>
          </details>
        </div>

        <div className="admin-facilitator-actions">
          {!pay.isSettled ? (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)}
                onClick={() => act(row, 'payment/verify', { status: 'paid' }, `Tandai pembayaran ${t.name} untuk ${courseLabel} sebesar ${moneyIdr(row.fee.finalFee)} sebagai lunas?`)}>
                {pay.status === 'waiting_verification' ? 'Verifikasi lunas' : 'Tandai lunas'}
              </button>
              {pay.status === 'waiting_verification' ? (
                <button type="button" className="btn btn-danger btn-sm" disabled={Boolean(busy)} onClick={() => rejectPayment(row)}>Tolak bukti</button>
              ) : null}
            </>
          ) : row.status !== 'certified' ? (
            <button type="button" className="btn btn-primary btn-sm"
              disabled={Boolean(busy) || !(prog.allRequiredCompleted || row.classMode === 'offline')}
              title={prog.allRequiredCompleted || row.classMode === 'offline' ? '' : 'Modul LMS wajib belum selesai'}
              onClick={() => act(row, 'certify', {}, `Terbitkan Sertifikat Resmi Fasilitator untuk ${t.name} pada ${courseLabel}?`)}>
              {row.classMode === 'offline' ? 'Sudah hadir, terbitkan' : prog.allRequiredCompleted ? 'Terbitkan sertifikat' : 'Menunggu modul'}
            </button>
          ) : row.certExpired ? (
            <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)}
              onClick={() => act(row, 'certify', {}, `Perpanjang sertifikat ${t.name} pada ${courseLabel}?`)}>
              Perpanjang sertifikat
            </button>
          ) : row.courseType === 'school_visit' ? (
            <span className="chip chip-ok">Siap ditugaskan School Visit</span>
          ) : (
            <>
              <select className="select" aria-label="Wisata penempatan" value={placeChoice[row.id] || ''}
                onChange={(e) => setPlaceChoice({ ...placeChoice, [row.id]: e.target.value })}>
                <option value="">Belum ditempatkan</option>
                {venues.map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
              </select>
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)}
                onClick={() => act(row, 'placement', { venue_id: placeChoice[row.id] ? Number(placeChoice[row.id]) : null })}>
                {placeChoice[row.id] ? 'Simpan' : 'Lepas'}
              </button>
            </>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="vm-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">{fixedVenueId ? 'Peserta pelatihan wisata ini' : 'Fasilitator per wisata'}</h2>
          </div>
        </div>
        <div className="vm-stats" style={{ marginTop: 10 }}>
          <article className="vm-stat is-warn"><span className="vm-stat-label">Perlu ditinjau</span><strong>{waitingCount}</strong></article>
          <article className="vm-stat"><span className="vm-stat-label">Bersertifikat</span><strong>{certifiedCount}</strong></article>
          <article className="vm-stat"><span className="vm-stat-label">Belum ditempatkan</span><strong>{unplacedCount}</strong></article>
        </div>
        <div className="toolbar" style={{ marginTop: 12 }}>
          <input className="input grow" placeholder="Cari nama atau email" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!fixedVenueId ? (
            <select className="select" value={venueFilter} onChange={(e) => setVenueFilter(e.target.value)} aria-label="Filter wisata">
              <option value="">Semua wisata</option>
              {venueNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          ) : null}
        </div>
        <div className="tabs" style={{ marginTop: 10 }}>
          {STATUS_FILTERS.map((f) => (
            <button key={f.value} type="button" className={`tab ${filter === f.value ? 'is-active' : ''}`} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {alerts}

      {loading ? <section className="card"><div className="empty">Memuat...</div></section> : null}
      {!loading && shown.length === 0 ? <section className="card"><div className="empty">Tidak ada fasilitator.</div></section> : null}

      {groupList.map(([name, rows]) => {
        const pendingHere = rows.filter(needsReview).length;
        return (
          <details className="card admin-fx-group" key={name} open={pendingHere > 0 || groupList.length === 1}>
            <summary>
              <strong>{name}</strong>
              <span className="chip chip-muted">{rows.length} orang</span>
              {pendingHere ? <span className="chip chip-warn">{pendingHere} perlu ditinjau</span> : null}
            </summary>
            <div className="vm-stack" style={{ marginTop: 10 }}>
              {rows.map(renderRow)}
            </div>
          </details>
        );
      })}
    </div>
  );
}
