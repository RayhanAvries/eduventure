import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import ParentPaymentsAdminCard from './ParentPaymentsAdminCard.jsx';
import StarRating, { STAR_LABELS } from '../common/StarRating.jsx';
import SchoolVisitCreateAdmin from './SchoolVisitCreateAdmin.jsx';
import WaInvoiceStatus from '../schoolvisit/WaInvoiceStatus.jsx';
import SchoolVisitScheduleAdmin from './SchoolVisitScheduleAdmin.jsx';
import SchoolVisitInvoiceSignatureAdmin from './SchoolVisitInvoiceSignatureAdmin.jsx';
import SchoolVisitFacilitiesAdmin from './SchoolVisitFacilitiesAdmin.jsx';
import SchoolVisitQrisAdmin from './SchoolVisitQrisAdmin.jsx';
import BankAccountsManager from './BankAccountsManager.jsx';
import SchoolVisitMissionsAdmin from './SchoolVisitMissionsAdmin.jsx';

const TOPIC_CATEGORIES = [
  { code: 'siaga', label: 'Siaga Bencana' },
  { code: 'aman', label: 'Keselamatan Diri' },
  { code: 'sehat', label: 'Hidup Sehat' },
  { code: 'keluarga', label: 'Keluarga & Digital' },
];

/**
 * SchoolVisitAdminPanel - admin mengelola permintaan & program Kidversa School Visit.
 *
 *   - Biaya program ditentukan PER ANAK (`pricePerChild`).
 *   - Isi kegiatan dikelola dan ditampilkan dalam bentuk TABEL (`Durasi | Kegiatan | Keterangan`).
 *   - Verifikasi bukti pembayaran sekolah (Lunas / Tolak / Bebaskan) sebelum penjadwalan.
 */

const DURATION_OPTIONS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 120];
const TIME_SLOTS = ['07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '13:00', '13:30', '14:00'];

function parseActivityMinutes(a, fallback = 20) {
  const num = parseInt(a && (a.durationMinutes ?? a.duration_minutes), 10);
  if (Number.isFinite(num) && num > 0) return num;
  const m = String((a && a.duration) || '').match(/(\d+)/);
  return m ? Math.max(5, parseInt(m[1], 10)) : fallback;
}

const EMPTY_ACTIVITY = { durationMinutes: 20, activity: '', detail: '' };

const PROGRAM_EMPTY = {
  category: 'siaga',
  id: null,
  code: '',
  title: '',
  description: '',
  audience: '',
  maxParticipants: 100,
  price: 25000,
  benefits: [
    'Sesi edukasi interaktif bersama guru pemandu Kidversa',
    'Perlengkapan & media simulasi kegiatan selama sesi berlangsung',
    'Penilaian capaian siswa & e-Sertifikat partisipasi tiap anak',
  ],
  activities: [{ ...EMPTY_ACTIVITY }],
  status: 'active',
  orderNum: 99,
};


const STATUS_LABEL = {
  submitted: 'Menunggu review',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

function statusChip(status) {
  if (status === 'approved' || status === 'completed') return 'chip-ok';
  if (status === 'rejected' || status === 'cancelled') return 'chip-danger';
  return 'chip-warn';
}

function today() { return new Date().toISOString().slice(0, 10); }

function money(value) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function paymentLabel(item) {
  if (item.paymentStatus === 'parent_collect') {
    const c = item.parentCollection;
    return c ? `Iuran orang tua ${c.paidChildren}/${c.totalChildren} anak` : 'Iuran orang tua';
  }
  if (item.paymentStatus === 'paid') return 'Lunas Penuh';
  if (item.paymentStatus === 'waived') return 'Dibebaskan';
  if (item.paymentStatus === 'dp_paid') return 'DP 50% Terbayar';
  if (item.paymentStatus === 'waiting_verification') {
    return item.paymentStage === 'settlement'
      ? 'Verifikasi Pelunasan'
      : item.paymentStage === 'dp'
        ? 'Verifikasi DP 50%'
        : 'Menunggu Verifikasi';
  }
  if (item.paymentStatus === 'rejected') return 'Ditolak';
  return 'Belum dibayar';
}

function paymentTone(item) {
  if (['paid', 'waived'].includes(item.paymentStatus)) return 'chip-ok';
  if (item.paymentStatus === 'dp_paid') return 'chip-info';
  if (item.paymentStatus === 'rejected') return 'chip-danger';
  return 'chip-warn';
}

/** Langkah alur School Visit: ACC admin -> sekolah bayar -> cek bukti -> siap berangkat. */
const STEPS = [
  { key: 'review', label: 'Perlu ACC', empty: 'Tidak ada permintaan baru.' },
  { key: 'proof', label: 'Cek bukti', empty: 'Tidak ada bukti bayar yang perlu dicek.' },
  { key: 'pay', label: 'Belum bayar', empty: 'Tidak ada tagihan yang menunggu.' },
  { key: 'ready', label: 'Siap jalan', empty: 'Belum ada kunjungan yang siap.' },
  { key: 'done', label: 'Selesai', empty: 'Belum ada kunjungan selesai.' },
  { key: 'closed', label: 'Batal', empty: 'Tidak ada.' },
];

function stepOf(item) {
  if (['rejected', 'cancelled'].includes(item.status)) return 'closed';
  if (item.status === 'completed') return 'done';
  if (item.paymentStatus === 'waiting_verification') return 'proof';
  if (item.status === 'submitted') return 'review';
  if (['unpaid', 'rejected'].includes(item.paymentStatus)) return 'pay';
  return 'ready';
}

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function dayDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAY_NAMES[d.getUTCDay()]}, ${+m[3]} ${MONTH_SHORT[+m[2] - 1]} ${m[1]}`;
}

/** Nomor WhatsApp Admin yang menerima kabar permintaan & bukti bayar baru. */
function AdminWhatsappCard({ adminKey }) {
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.adminWhatsapp(adminKey).then((d) => setPhone(d.phone || '')).catch(() => {});
  }, [adminKey]);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const d = await api.adminSaveWhatsapp(adminKey, phone);
      setPhone(d.phone || '');
      setMsg({ ok: true, text: d.message });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card">
      <h2 className="card-title">WhatsApp Admin</h2>
      <p className="card-desc">Nomor ini menerima kabar saat ada permintaan School Visit baru dan saat sekolah mengirim bukti bayar (tiket wisata juga).</p>
      {msg ? <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`}>{msg.text}</div> : null}
      <form className="sv-wa-form" onSubmit={save}>
        <input className="input" inputMode="tel" placeholder="Contoh 0812xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
      </form>
    </section>
  );
}

export default function SchoolVisitAdminPanel({ adminKey, section = 'requests' }) {
  const [requests, setRequests] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [indicators, setIndicators] = useState([]);
  const [scheduleCfg, setScheduleCfg] = useState(null);
  const [closedDateInput, setClosedDateInput] = useState('');
  const [stats, setStats] = useState({});
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [choices, setChoices] = useState({});
  const [programForm, setProgramForm] = useState(null);
  const [programFilter, setProgramFilter] = useState('');
  const [detail, setDetail] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [missionProgramId, setMissionProgramId] = useState(null);
  const [editSchedule, setEditSchedule] = useState({});
  const [stepFilter, setStepFilter] = useState(null);

  const notify = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 6000);
  };
  // WhatsApp otomatis belum aktif: buka tautan wa.me agar admin cukup menekan Kirim.
  const [waLink, setWaLink] = useState(null);
  const waText = (data, fallback) => {
    const wa = data && data.wa;
    if (wa && !wa.sent && wa.link) {
      setWaLink(wa.link);
      return `${data.message || fallback} WhatsApp otomatis belum aktif: tekan Kirim WhatsApp.`;
    }
    setWaLink(null);
    return (data && data.message) || fallback;
  };

  // Layar "Memuat" hanya saat pertama dibuka; muat ulang berikutnya tidak
  // mengosongkan panel agar posisi gulir & status simpan tetap terlihat.
  const load = useCallback(async () => {
    setError(null);
    try {
      const [visitData, programData, teacherData, indicatorData, schedData] = await Promise.all([
        api.adminSchoolVisits(adminKey),
        api.adminSchoolVisitPrograms(adminKey),
        api.adminSchoolVisitTeachers(adminKey),
        api.adminSchoolVisitIndicators(adminKey),
        api.adminSchoolVisitSchedule(adminKey),
      ]);
      setRequests(visitData.requests || []);
      setStats(visitData.stats || {});
      setPrograms(programData.programs || []);
      setIndicators(indicatorData.indicators || []);
      setScheduleCfg(schedData.schedule || null);
      const activeTeachers = teacherData.teachers || [];
      setTeachers(activeTeachers);
      const next = {};
      for (const item of visitData.requests || []) {
        next[item.id] = {
          teacherId: item.assignedTeacher ? item.assignedTeacher.id : '',
          date: item.scheduledDate || item.preferredDate || '',
          time: item.scheduledTime || item.preferredTime || '08:00',
        };
      }
      setChoices(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  // Sinkron otomatis dengan user: pesanan & bukti bayar baru muncul sendiri.
  const waitingRef = React.useRef(null);
  useEffect(() => {
    const t = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [load]);
  useEffect(() => {
    const waiting = requests.filter((r) => r.paymentStatus === 'waiting_verification').map((r) => r.id);
    if (waitingRef.current) {
      const fresh = waiting.filter((id) => !waitingRef.current.includes(id));
      if (fresh.length) notify(`${fresh.length} bukti pembayaran baru menunggu verifikasi.`);
    }
    waitingRef.current = waiting;
  }, [requests]); // eslint-disable-line react-hooks/exhaustive-deps

  async function approve(item) {
    const choice = choices[item.id] || {};
    if (!choice.teacherId) {
      setError('Pilih Guru Pemandu tersertifikasi. Guru disertifikasi di menu Pelatihan Guru.');
      return;
    }
    setBusy(`visit-${item.id}`);
    setError(null);
    try {
      const data = await api.adminApproveSchoolVisit(adminKey, item.id, {
        teacher_id: Number(choice.teacherId),
        scheduled_date: choice.date || item.preferredDate,
        scheduled_time: choice.time || '08:00',
      });
      notify(waText(data, 'School Visit disetujui.'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function slotOptions(current) {
    const base = (scheduleCfg && scheduleCfg.timeSlots && scheduleCfg.timeSlots.length) ? scheduleCfg.timeSlots : TIME_SLOTS;
    return [...new Set([...base, current].filter(Boolean))].sort();
  }

  async function reschedule(item) {
    const edit = editSchedule[item.id];
    if (!edit || !edit.date) { setError('Isi tanggal baru.'); return; }
    setBusy(`visit-${item.id}`);
    setError(null);
    try {
      const data = await api.adminRescheduleSchoolVisit(adminKey, item.id, {
        date: edit.date, time: edit.time, teacher_id: edit.teacherId ? Number(edit.teacherId) : null,
      });
      notify(data.message || 'Jadwal diperbarui.');
      setEditSchedule({ ...editSchedule, [item.id]: null });
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function reject(item) {
    const notes = window.prompt('Alasan penolakan (dikirim ke sekolah):', 'Jadwal sudah penuh, mohon pilih tanggal lain.');
    if (notes === null) return;
    setBusy(`visit-${item.id}`);
    setError(null);
    try {
      const data = await api.adminRejectSchoolVisit(adminKey, item.id, { admin_notes: notes });
      notify(waText(data, 'Permintaan ditolak.'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function complete(item) {
    if (!window.confirm(`Tandai School Visit ${item.schoolName} selesai?`)) return;
    setBusy(`visit-${item.id}`);
    setError(null);
    try {
      const data = await api.adminCompleteSchoolVisit(adminKey, item.id);
      notify(data.message || 'School Visit selesai.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function markPaid(item, status = 'paid') {
    let reason = '';
    if (status === 'rejected') {
      reason = window.prompt('Alasan penolakan pembayaran:', 'Bukti transfer tidak sesuai / nominal kurang.');
      if (reason === null) return;
    }
    setBusy(`visit-${item.id}`);
    setError(null);
    try {
      const data = await api.adminMarkSchoolVisitPayment(adminKey, item.id, { status, reason });
      notify(waText(data, 'Pembayaran diperbarui.'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  function openProgram(program = null) {
    setError(null);
    if (program) {
      const rows = (program.activities && program.activities.length > 0)
        ? program.activities.map((a) => ({
          durationMinutes: parseActivityMinutes(a, 15),
          activity: a.activity || '',
          detail: a.detail || '',
        }))
        : [{ ...EMPTY_ACTIVITY }];
      const benefits = (program.benefits && program.benefits.length > 0)
        ? [...program.benefits]
        : ['Pendampingan guru pemandu Kidversa', 'Media & perlengkapan simulasi siswa'];
      setProgramForm({
        id: program.id,
        code: program.code,
        title: program.title,
        description: program.description,
        audience: program.audience || '',
        category: program.category || 'siaga',
        maxParticipants: program.maxParticipants,
        price: program.pricePerChild ?? program.price ?? 25000,
        benefits,
        activities: rows,
        status: program.status,
        orderNum: program.orderNum,
      });
    } else {
      setProgramForm({
        ...PROGRAM_EMPTY,
        benefits: [...PROGRAM_EMPTY.benefits],
        activities: [{ ...EMPTY_ACTIVITY }],
      });
    }
  }

  function updateActivityRow(idx, field, value) {
    setProgramForm((prev) => {
      const next = [...(prev.activities || [])];
      next[idx] = { ...next[idx], [field]: field === 'durationMinutes' ? Math.max(5, parseInt(value, 10) || 15) : value };
      return { ...prev, activities: next };
    });
  }

  function addActivityRow() {
    setProgramForm((prev) => ({
      ...prev,
      activities: [...(prev.activities || []), { ...EMPTY_ACTIVITY }],
    }));
  }

  function removeActivityRow(idx) {
    setProgramForm((prev) => {
      const next = (prev.activities || []).filter((_, i) => i !== idx);
      return { ...prev, activities: next.length ? next : [{ ...EMPTY_ACTIVITY }] };
    });
  }

  function updateBenefitRow(idx, value) {
    setProgramForm((prev) => {
      const next = [...(prev.benefits || [])];
      next[idx] = value;
      return { ...prev, benefits: next };
    });
  }

  function addBenefitRow() {
    setProgramForm((prev) => ({
      ...prev,
      benefits: [...(prev.benefits || []), ''],
    }));
  }

  function removeBenefitRow(idx) {
    setProgramForm((prev) => {
      const next = (prev.benefits || []).filter((_, i) => i !== idx);
      return { ...prev, benefits: next.length ? next : [''] };
    });
  }

  async function saveProgram(event) {
    event.preventDefault();
    if (!programForm) return;
    setBusy('program-save');
    setError(null);
    try {
      const cleanedActivities = (programForm.activities || [])
        .map((row) => {
          const mins = Math.max(5, parseInt(row.durationMinutes, 10) || 15);
          return {
            durationMinutes: mins,
            duration: `${mins} menit`,
            activity: String(row.activity || '').trim(),
            detail: String(row.detail || '').trim() || '-',
          };
        })
        .filter((row) => row.activity);

      if (cleanedActivities.length === 0) {
        throw new Error('Isi minimal satu baris kegiatan pada tabel susunan kegiatan.');
      }

      const cleanedBenefits = (programForm.benefits || [])
        .map((item) => String(item || '').trim())
        .filter(Boolean);
      const calculatedTotalMinutes = cleanedActivities.reduce((sum, r) => sum + r.durationMinutes, 0);

      const payload = {
        code: programForm.code,
        title: programForm.title,
        description: programForm.description,
        audience: programForm.audience,
        category: programForm.category || 'siaga',
        duration_minutes: calculatedTotalMinutes,
        max_participants: Number(programForm.maxParticipants) || 100,
        price: Number(programForm.price) || 0,
        benefits: cleanedBenefits,
        activities: cleanedActivities,
        status: programForm.status,
        order_num: Number(programForm.orderNum) || 0,
      };
      if (programForm.id) await api.adminUpdateSchoolVisitProgram(adminKey, programForm.id, payload);
      else await api.adminCreateSchoolVisitProgram(adminKey, payload);
      notify('Program School Visit tersimpan.');
      setProgramForm(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deleteProgram(program) {
    if (!window.confirm(`Hapus program "${program.title}"?`)) return;
    setBusy(`program-${program.id}`);
    setError(null);
    try {
      await api.adminDeleteSchoolVisitProgram(adminKey, program.id);
      notify('Program dihapus.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function openDetail(visit) {
    setError(null);
    try {
      const result = await api.adminSchoolVisitDetail(adminKey, visit.id);
      setDetail(result);
      window.setTimeout(() => document.getElementById('sv-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <div className="vm-empty">Memuat School Visit...</div>;

  return (
    <div className="vm-stack">
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {waLink ? (
        <div className="vr-wa">
          <span>Kabari sekolah lewat WhatsApp.</span>
          <a className="btn btn-primary" href={waLink} target="_blank" rel="noreferrer" onClick={() => setWaLink(null)}>Kirim WhatsApp</a>
        </div>
      ) : null}
      {notice || error ? (
        <div className={`sv-toast ${error ? 'is-error' : ''}`} role="status">
          <span>{error || notice}</span>
          <button type="button" onClick={() => { setNotice(null); setError(null); }}>Tutup</button>
        </div>
      ) : null}

      {section === 'requests' ? (() => {
        const counts = STEPS.reduce((acc, st) => ({ ...acc, [st.key]: requests.filter((r) => stepOf(r) === st.key).length }), {});
        const active = stepFilter || ['review', 'proof', 'pay', 'ready'].find((k) => counts[k]) || 'review';
        const stepInfo = STEPS.find((st) => st.key === active);
        const list = requests.filter((r) => stepOf(r) === active);
        const openCreate = () => { setShowCreate(true); window.setTimeout(() => document.getElementById('sv-create')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40); };
        return (
          <>
            <section className="sv-inbox-head">
              <div>
                <h1>School Visit</h1>
                <p>Alur: ACC admin, sekolah bayar, cek bukti, lalu berangkat. Setiap langkah mengirim WhatsApp otomatis.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={openCreate}>Buat School Visit</button>
            </section>

            {showCreate ? (
              <div id="sv-create">
                <SchoolVisitCreateAdmin
                  adminKey={adminKey}
                  programs={programs}
                  teachers={teachers}
                  schedule={scheduleCfg}
                  onClose={() => setShowCreate(false)}
                  onCreated={async (res) => {
                    setShowCreate(false);
                    notify(res.message || 'School Visit dibuat.');
                    await load();
                  }}
                />
              </div>
            ) : null}

            <nav className="sv-steps" aria-label="Langkah School Visit">
              {STEPS.map((st) => (
                <button
                  key={st.key}
                  type="button"
                  className={`sv-step-tab${active === st.key ? ' is-active' : ''}${counts[st.key] && ['review', 'proof'].includes(st.key) ? ' is-todo' : ''}`}
                  onClick={() => setStepFilter(st.key)}
                >
                  <span>{st.label}</span>
                  <b>{counts[st.key] || 0}</b>
                </button>
              ))}
            </nav>

            {list.length === 0 ? <div className="sv-empty">{stepInfo.empty}</div> : null}

            <div className="sv-cards">
              {list.map((item) => {
                const step = stepOf(item);
                const choice = choices[item.id] || {};
                const isBusy = busy === `visit-${item.id}`;
                const setChoice = (patch) => setChoices({ ...choices, [item.id]: { ...choice, ...patch } });
                const dpStage = item.paymentScheme === 'dp' && item.paymentStage !== 'settlement';
                return (
                  <article className="sv-card" key={item.id}>
                    <div className="sv-card-top">
                      <strong className="sv-card-name">{item.schoolName}</strong>
                      <span className={`chip ${step === 'review' || step === 'proof' ? 'chip-warn' : step === 'closed' ? 'chip-danger' : step === 'pay' ? 'chip-muted' : 'chip-ok'}`}>
                        {STEPS.find((st) => st.key === step).label}
                      </span>
                    </div>
                    <dl className="sv-card-facts">
                      <div><dt>Tanggal</dt><dd>{dayDate(item.scheduledDate || item.preferredDate)}, {(item.scheduledTime || item.preferredTime || '-').slice(0, 5)}</dd></div>
                      <div><dt>Program</dt><dd>{item.program ? item.program.title : '-'}</dd></div>
                      <div><dt>Anak</dt><dd>{item.participants} anak</dd></div>
                      <div><dt>Total</dt><dd>{money(item.price)}{item.paymentScheme === 'dp' ? ' (DP 50%)' : ''}</dd></div>
                      <div><dt>PIC</dt><dd>{item.picName || '-'}{item.picPhone ? ` · ${item.picPhone}` : ''}</dd></div>
                      {item.assignedTeacher ? <div><dt>Guru pemandu</dt><dd>{item.assignedTeacher.name}</dd></div> : null}
                    </dl>

                    {step === 'review' ? (
                      <div className="sv-card-do">
                        <div className="sv-card-fields">
                          <label className="field">
                            <span className="label">Guru pemandu</span>
                            <select className="select" value={choice.teacherId || ''} onChange={(e) => setChoice({ teacherId: e.target.value })}>
                              <option value="">{teachers.length ? 'Pilih guru' : 'Belum ada guru tersertifikasi'}</option>
                              {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                          </label>
                          <label className="field">
                            <span className="label">Tanggal</span>
                            <input className="input" type="date" min={today()} value={choice.date || ''} onChange={(e) => setChoice({ date: e.target.value })} />
                          </label>
                          <label className="field">
                            <span className="label">Jam</span>
                            <select className="select" value={choice.time || '08:00'} onChange={(e) => setChoice({ time: e.target.value })}>
                              {slotOptions(choice.time || '08:00').map((slot) => <option key={slot} value={slot}>{slot} WIB</option>)}
                            </select>
                          </label>
                        </div>
                        <div className="sv-card-actions">
                          <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => reject(item)}>Tolak</button>
                          <button type="button" className="btn btn-primary" disabled={isBusy || !choice.teacherId} onClick={() => approve(item)}>
                            {isBusy ? 'Menyimpan...' : 'Setujui & kirim tagihan'}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {step === 'proof' ? (
                      <div className="sv-card-do">
                        <p className="sv-card-note">
                          Sekolah melaporkan transfer <strong>{money(item.paidAmountReported || item.dueNowAmount || item.price)}</strong>
                          {' '}({item.paymentStage === 'settlement' ? 'pelunasan' : item.paymentStage === 'dp' ? 'DP 50%' : 'bayar penuh'}){item.transferDate ? `, tanggal ${item.transferDate}` : ''}.
                        </p>
                        {item.proofImage ? (
                          <a className="sv-card-proof" href={item.proofImage} target="_blank" rel="noreferrer">
                            <img src={item.proofImage} alt={`Bukti bayar ${item.schoolName}`} />
                          </a>
                        ) : <p className="sv-card-note">Foto bukti tidak tersedia.</p>}
                        <div className="sv-card-actions">
                          <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => markPaid(item, 'rejected')}>Tolak bukti</button>
                          <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => markPaid(item, dpStage ? 'dp_paid' : 'paid')}>
                            {isBusy ? 'Menyimpan...' : dpStage ? 'Terima DP 50%' : 'Terima pembayaran'}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {step === 'pay' ? (
                      <div className="sv-card-do">
                        <p className="sv-card-note">
                          {item.paymentStatus === 'rejected' ? 'Bukti sebelumnya ditolak. ' : ''}
                          Tagihan {money(item.dueNowAmount || item.price)} sudah dikirim. Menunggu sekolah membayar.
                        </p>
                        <WaInvoiceStatus compact request={item} send={() => api.adminSendSchoolVisitWhatsApp(adminKey, item.id)} />
                      </div>
                    ) : null}

                    {step === 'ready' ? (
                      <div className="sv-card-do">
                        {item.paymentStatus === 'dp_paid' ? (
                          <p className="sv-card-note">DP diterima. Sisa pelunasan {money(item.remainingAmount)} dibayar paling lambat H-3.</p>
                        ) : null}
                        {item.paymentStatus === 'parent_collect' && item.parentCollection ? (
                          <p className="sv-card-note">Iuran orang tua: {item.parentCollection.paidChildren}/{item.parentCollection.totalChildren} anak sudah bayar.</p>
                        ) : null}
                        {editSchedule[item.id] ? (
                          <div className="sv-card-fields">
                            <label className="field"><span className="label">Tanggal</span>
                              <input className="input" type="date" value={editSchedule[item.id].date} onChange={(e) => setEditSchedule({ ...editSchedule, [item.id]: { ...editSchedule[item.id], date: e.target.value } })} />
                            </label>
                            <label className="field"><span className="label">Jam</span>
                              <select className="select" value={editSchedule[item.id].time} onChange={(e) => setEditSchedule({ ...editSchedule, [item.id]: { ...editSchedule[item.id], time: e.target.value } })}>
                                {slotOptions(editSchedule[item.id].time).map((slot) => <option key={slot} value={slot}>{slot} WIB</option>)}
                              </select>
                            </label>
                            <label className="field"><span className="label">Guru pemandu</span>
                              <select className="select" value={editSchedule[item.id].teacherId} onChange={(e) => setEditSchedule({ ...editSchedule, [item.id]: { ...editSchedule[item.id], teacherId: e.target.value } })}>
                                {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                              </select>
                            </label>
                          </div>
                        ) : null}
                        <div className="sv-card-actions">
                          {editSchedule[item.id] ? (
                            <>
                              <button type="button" className="btn btn-ghost" onClick={() => setEditSchedule({ ...editSchedule, [item.id]: null })}>Batal</button>
                              <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => reschedule(item)}>Simpan jadwal</button>
                            </>
                          ) : (
                            <>
                              <button type="button" className="btn btn-ghost" onClick={() => setEditSchedule({
                                ...editSchedule,
                                [item.id]: {
                                  date: item.scheduledDate || item.preferredDate || '',
                                  time: item.scheduledTime || '08:00',
                                  teacherId: item.assignedTeacher ? String(item.assignedTeacher.id) : '',
                                },
                              })}
                              >
                                Ubah jadwal
                              </button>
                              <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => complete(item)}>Tandai selesai</button>
                            </>
                          )}
                        </div>
                      </div>
                    ) : null}

                    {step === 'done' ? (
                      <div className="sv-card-actions">
                        <button type="button" className="btn btn-primary" onClick={() => openDetail(item)}>Lihat penilaian</button>
                      </div>
                    ) : null}

                    <details className="sv-more">
                      <summary>Rincian lainnya</summary>
                      <div className="sv-more-body">
                        <p><strong>Kode:</strong> {item.invoiceNumber || item.requestCode}{item.letterNumber ? ` · Surat ${item.letterNumber}` : ''}</p>
                        <p><strong>Alamat:</strong> {item.schoolAddress || item.city || '-'}
                          {item.schoolLatitude != null ? (
                            <> · <a href={`https://www.google.com/maps/dir/?api=1&destination=${item.schoolLatitude},${item.schoolLongitude}`} target="_blank" rel="noopener noreferrer">Petunjuk arah</a></>
                          ) : null}
                        </p>
                        <p><strong>Rincian biaya:</strong> {item.participants} anak x {money(item.unitPrice)}{item.adminFee > 0 ? ` + admin ${money(item.adminFee)}` : ''} = {money(item.price)}</p>
                        <p><strong>Pembayaran:</strong> {paymentLabel(item)}{item.paymentScheme === 'dp' ? ` · masuk ${money(item.paidAmount || 0)}, sisa ${money(item.remainingAmount || 0)}` : ''}</p>
                        <p><strong>Peserta:</strong> {item.bookedByUser
                          ? ((item.participantList || []).map((x) => x.fullName).join(', ') || '-')
                          : ((item.children || []).map((c) => c.name).join(', ') || '-')}
                        </p>
                        {item.notes ? <p><strong>Catatan sekolah:</strong> {item.notes}</p> : null}
                        <div className="sv-card-actions sv-card-actions-start">
                          <a className="btn btn-ghost btn-sm" href={api.schoolVisitInvoicePdfUrl(item.requestCode, item.invoiceToken)} target="_blank" rel="noreferrer">Invoice PDF</a>
                          {['approved', 'completed'].includes(item.status) ? (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDetail(item)}>Penilaian</button>
                          ) : null}
                          {['unpaid', 'rejected', 'waiting_verification'].includes(item.paymentStatus) && !['rejected', 'cancelled'].includes(item.status) ? (
                            <button type="button" className="btn btn-ghost btn-sm" disabled={isBusy} onClick={() => { if (window.confirm('Bebaskan biaya School Visit ini?')) markPaid(item, 'waived'); }}>Bebaskan biaya</button>
                          ) : null}
                        </div>
                      </div>
                    </details>
                  </article>
                );
              })}
            </div>

            <ParentPaymentsAdminCard adminKey={adminKey} onChanged={load} />
          </>
        );
      })() : null}

      {section === 'schedule' ? (
        <SchoolVisitScheduleAdmin adminKey={adminKey} onSaved={(cfg) => setScheduleCfg(cfg)} />
      ) : null}

      {section === 'settings' ? (
        <>
          <AdminWhatsappCard adminKey={adminKey} />
          <SchoolVisitFacilitiesAdmin adminKey={adminKey} />
          <BankAccountsManager adminKey={adminKey} />
          <SchoolVisitQrisAdmin adminKey={adminKey} />
          <SchoolVisitInvoiceSignatureAdmin adminKey={adminKey} />
        </>
      ) : null}

      {section === 'topics' ? (
      <section className="card" id="sv-program">
        <div className="card-head">
          <div>
            <h2 className="card-title">Topik School Visit</h2>
            <p className="card-desc">Tarif, kegiatan, dan misi bintang.</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openProgram()}>Tambah Program</button>
        </div>

        {programForm ? (() => {
          const autoTotalMinutes = (programForm.activities || []).reduce(
            (sum, row) => sum + (parseInt(row.durationMinutes, 10) || 0),
            0
          );
          return (
            <form className="vm-form" onSubmit={saveProgram}>
              <div className="vm-form-grid">
                <label className="field"><span className="label">Kode</span><input className="input" value={programForm.code} placeholder="Otomatis" onChange={(event) => setProgramForm({ ...programForm, code: event.target.value })} /></label>
                <label className="field"><span className="label">Judul Program *</span><input className="input" required value={programForm.title} onChange={(event) => setProgramForm({ ...programForm, title: event.target.value })} /></label>
                <label className="field"><span className="label">Sasaran</span><input className="input" value={programForm.audience} onChange={(event) => setProgramForm({ ...programForm, audience: event.target.value })} /></label>
                <label className="field"><span className="label">Kelompok Topik</span><select className="select" value={programForm.category || 'siaga'} onChange={(event) => setProgramForm({ ...programForm, category: event.target.value })}>{TOPIC_CATEGORIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
                <div className="field">
                  <span className="label">Total Durasi Otomatis</span>
                  <div className="sv-auto-duration-box">
                    <strong>{autoTotalMinutes} menit</strong>
                    <span>Dari {(programForm.activities || []).length} kegiatan</span>
                  </div>
                </div>
                <label className="field"><span className="label">Maks. peserta</span><input className="input" type="number" min="1" value={programForm.maxParticipants} onChange={(event) => setProgramForm({ ...programForm, maxParticipants: event.target.value })} /></label>
                <label className="field"><span className="label">Biaya per Anak (Rp) *</span><input className="input" type="number" min="0" step="1000" value={programForm.price} onChange={(event) => setProgramForm({ ...programForm, price: event.target.value })} /></label>
                <label className="field"><span className="label">Urutan</span><input className="input" type="number" min="0" value={programForm.orderNum} onChange={(event) => setProgramForm({ ...programForm, orderNum: event.target.value })} /></label>
                <label className="field"><span className="label">Status</span><select className="select" value={programForm.status} onChange={(event) => setProgramForm({ ...programForm, status: event.target.value })}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></label>
              </div>
              <label className="field"><span className="label">Ringkasan Singkat Program *</span><textarea className="textarea" rows={2} required value={programForm.description} onChange={(event) => setProgramForm({ ...programForm, description: event.target.value })} /></label>

              {/* Editor Fasilitas / Yang Didapat Anak */}
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span className="label" style={{ marginBottom: 0 }}>Hak &amp; Fasilitas yang Didapat Anak (per harga anak)</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={addBenefitRow}>+ Tambah Fasilitas Anak</button>
                </div>
                <div className="sv-benefit-editor-list">
                  {(programForm.benefits || []).map((benefit, bIdx) => (
                    <div className="sv-benefit-editor-row" key={bIdx}>
                      <span className="sv-sop-step">{bIdx + 1}</span>
                      <input
                        className="input"
                        placeholder="Contoh: Lembar aktivitas & e-Sertifikat partisipasi siswa"
                        value={benefit}
                        onChange={(e) => updateBenefitRow(bIdx, e.target.value)}
                      />
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeBenefitRow(bIdx)}>Hapus</button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tabel Editor Isi Kegiatan (Durasi Pilihan Menit -> Total Otomatis) */}
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span className="label" style={{ marginBottom: 0 }}>
                    Tabel Isi Kegiatan * (Total Durasi Otomatis: <strong>{autoTotalMinutes} menit</strong>)
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={addActivityRow}>+ Tambah Baris Kegiatan</button>
                </div>
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th style={{ width: 34 }}>No</th>
                        <th style={{ width: 138 }}>Durasi (Menit)</th>
                        <th style={{ width: 220 }}>Nama Kegiatan</th>
                        <th>Materi / Keterangan</th>
                        <th style={{ width: 64 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(programForm.activities || []).map((row, idx) => {
                        const mins = parseInt(row.durationMinutes, 10) || 15;
                        const options = DURATION_OPTIONS.includes(mins)
                          ? DURATION_OPTIONS
                          : [...DURATION_OPTIONS, mins].sort((a, b) => a - b);
                        return (
                          <tr key={idx}>
                            <td>{idx + 1}</td>
                            <td>
                              <select
                                className="select"
                                value={mins}
                                onChange={(e) => updateActivityRow(idx, 'durationMinutes', e.target.value)}
                              >
                                {options.map((m) => (
                                  <option key={m} value={m}>{m} menit</option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <input
                                className="input"
                                placeholder="Nama kegiatan"
                                required
                                value={row.activity}
                                onChange={(e) => updateActivityRow(idx, 'activity', e.target.value)}
                              />
                            </td>
                            <td>
                              <input
                                className="input"
                                placeholder="Tujuan atau uraian singkat kegiatan"
                                value={row.detail}
                                onChange={(e) => updateActivityRow(idx, 'detail', e.target.value)}
                              />
                            </td>
                            <td>
                              <button type="button" className="btn btn-danger btn-sm" onClick={() => removeActivityRow(idx)}>
                                Hapus
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2}><strong>Total: {autoTotalMinutes} menit</strong></td>
                        <td colSpan={3} className="vm-muted">Dihitung otomatis dari penjumlahan seluruh durasi rangkaian kegiatan.</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div className="vm-form-actions"><button type="button" className="btn btn-ghost" onClick={() => setProgramForm(null)}>Batal</button><button type="submit" className="btn btn-primary" disabled={busy === 'program-save'}>Simpan Program</button></div>
            </form>
          );
        })() : null}

        <div className="vm-stack" style={{ marginTop: 12 }}>
          {programs.map((program) => (
            <article className="admin-module" key={program.id}>
              <div>
                <span className="vm-code">{program.code}</span>
                <strong>{program.title}</strong>
                <span className="vm-muted">
                  Total {program.durationMinutes} menit ({(program.activities || []).length} sesi) • maks. {program.maxParticipants} anak • <strong>{money(program.pricePerChild ?? program.price)} / anak</strong> • {(program.benefits || []).length} fasilitas anak • {program.status === 'active' ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <div className="actions">
                <button
                  type="button"
                  className={`btn btn-sm ${missionProgramId === program.id ? 'btn-primary' : 'btn-ghost'}`}
                  aria-expanded={missionProgramId === program.id}
                  onClick={() => setMissionProgramId(missionProgramId === program.id ? null : program.id)}
                >
                  Misi bintang ({indicators.filter((i) => i.active && (!i.programId || Number(i.programId) === Number(program.id))).length})
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openProgram(program)}>Ubah</button>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy === `program-${program.id}`} onClick={() => deleteProgram(program)}>Hapus</button>
              </div>
              {missionProgramId === program.id ? (
                <div className="sv-mprog-slot">
                  <SchoolVisitMissionsAdmin adminKey={adminKey} programs={programs} indicators={indicators} onChanged={load} program={program} />
                </div>
              ) : null}
            </article>
          ))}
          {indicators.some((i) => i.programId && !programs.some((p) => Number(p.id) === Number(i.programId))) ? (
            <article className="admin-module">
              <div>
                <strong>Misi tanpa topik</strong>
                <span className="vm-muted">Ada misi yang topiknya sudah dihapus.</span>
              </div>
              <div className="actions">
                <button type="button" className={`btn btn-sm ${missionProgramId === 'orphan' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMissionProgramId(missionProgramId === 'orphan' ? null : 'orphan')}>Kelola</button>
              </div>
              {missionProgramId === 'orphan' ? (
                <div className="sv-mprog-slot">
                  <SchoolVisitMissionsAdmin adminKey={adminKey} programs={programs} indicators={indicators} onChanged={load} program="orphan" />
                </div>
              ) : null}
            </article>
          ) : null}
        </div>
      </section>
      ) : null}

      {detail && section === 'requests' ? (
        <section className="card" id="sv-detail">
          <div className="card-head">
            <div>
              <h2 className="card-title">Hasil Penilaian: {detail.visit.schoolName}</h2>
              <p className="card-desc">{detail.visit.program ? detail.visit.program.title : '-'} • {detail.visit.assessmentProgress.assessed}/{detail.visit.assessmentProgress.total} misi</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>Tutup</button>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Misi</th><th>Bintang</th><th>Catatan</th></tr></thead>
              <tbody>
                {detail.indicators.map((indicator) => (
                  <tr key={indicator.id}>
                    <td><strong>{indicator.name}</strong><div className="vm-muted">{indicator.code}</div></td>
                    <td>
                      {indicator.stars ? (
                        <>
                          <StarRating value={indicator.stars} size={16} />
                          <div className="vm-muted">{indicator.stars} bintang · {STAR_LABELS[indicator.stars]}</div>
                        </>
                      ) : 'Belum dinilai'}
                      
                    </td>
                    <td>{indicator.note || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(detail.photos || []).length ? (
            <div className="sv-booth-sec">
              <div className="sv-booth-head"><div><strong>Foto photobooth ({detail.photos.length})</strong><p>Tampil di Lembar Eduventure setiap anak peserta.</p></div></div>
              <div className="sv-booth-grid">
                {detail.photos.map((photo) => (
                  <figure key={photo.id}><img src={api.schoolVisitPhotoUrl(photo.url)} alt="Foto photobooth School Visit" loading="lazy" /></figure>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
