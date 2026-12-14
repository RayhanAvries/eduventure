import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../api/client.js';
import SchoolLocationPicker from '../components/map/SchoolLocationPicker.jsx';
import { formatDms } from '../components/map/Coordinates.jsx';
import KidversaAddonPicker, { placeKidversaAddonOrder } from '../components/store/KidversaAddonPicker.jsx';
import StarRating, { STAR_LABELS } from '../components/common/StarRating.jsx';
import ChildGroupPicker from '../components/common/ChildGroupPicker.jsx';
import EraporSchoolPanel from '../components/erapor/EraporSchoolPanel.jsx';
import SchoolVisitWizard, { FacilityChecklist, PayMethodPicker } from '../components/schoolvisit/SchoolVisitWizard.jsx';
import logoPutih from '../assets/brand/kidversa_putih.png';
import PaymentProofPanel from '../components/schoolvisit/PaymentProofPanel.jsx';
import WaInvoiceStatus from '../components/schoolvisit/WaInvoiceStatus.jsx';
import ProgramDetail from '../components/schoolvisit/ProgramDetail.jsx';
import '../styles/journey.css';
import FocusPage, { useFocusPage } from '../components/common/FocusPage.jsx';

/**
 * SchoolVisitPage - Kidversa School Visit (diselenggarakan oleh Kidversa).
 *
 * Fitur lengkap & profesional:
 *   - Katalog program dengan TARIF PER ANAK & TABEL SUSUNAN KEGIATAN (bukan deskriptif).
 *   - Kalkulasi biaya otomatis (Tarif per Anak x Jumlah Anak Terpilih + Admin).
 *   - Mendukung sesi Akun Sekolah (/login) maupun Kepala Sekolah (/kepala-sekolah).
 *   - Alur lengkap sampai konfirmasi bukti bayar, Cetak Invoice A4, dan Unduh PDF Invoice.
 */

const EMPTY = {
  programId: '',
  preferredDate: '',
  preferredTime: '08:00',
  paymentScheme: 'full',
  payer: 'sekolah',
  paymentMethod: '',
  picName: '',
  picPhone: '',
  picEmail: '',
  notes: '',
};

const DEFAULT_SOP_RULES = [
  {
    step: '01',
    title: 'Pilih pembayaran: DP 50% atau lunas',
    detail: 'Bayar lunas, atau DP 50% untuk mengunci tanggal dan guru pemandu. Pelunasan paling lambat 3 hari sebelum kunjungan.',
  },
  {
    step: '02',
    title: 'Transfer dan unggah bukti',
    detail: 'Transfer sesuai invoice ke rekening resmi PT Kidversa Edukasi Nusantara, lalu unggah bukti transfer.',
  },
  {
    step: '03',
    title: 'Verifikasi Admin & Foto Bukti Dihapus Otomatis',
    detail: 'Demi keamanan data rekening sekolah, foto bukti transfer dihapus otomatis begitu Admin menyetujui pembayaran (DP maupun Pelunasan).',
  },
  {
    step: '04',
    title: 'Tercatat di Invoice & Siap Cetak A4',
    detail: 'Nomor referensi, nominal, dan status lunas tetap tercatat pada invoice cetak A4 / PDF.',
  },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('id-ID', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function money(value) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function paymentLabel(request) {
  if (request && request.payer === 'orang_tua') {
    const c = request.parentCollection;
    if (request.paymentStatus === 'paid') return 'Iuran orang tua lunas';
    return c ? `Iuran orang tua: ${c.paidChildren}/${c.totalChildren} anak lunas` : 'Menunggu iuran orang tua';
  }
  if (!request) return '-';
  if (request.paymentStatus === 'paid') return 'Lunas Penuh (100%)';
  if (request.paymentStatus === 'waived') return 'Dibebaskan';
  if (request.paymentStatus === 'dp_paid') return 'DP 50% Disetujui (Perlu Pelunasan)';
  if (request.paymentStatus === 'waiting_verification') {
    if (request.paymentStage === 'settlement') return 'Verifikasi Pelunasan Sisa';
    if (request.paymentStage === 'dp') return 'Verifikasi Pembayaran DP 50%';
    return 'Menunggu Verifikasi Admin';
  }
  if (request.paymentStatus === 'rejected') return 'Bukti ditolak, unggah ulang';
  return request.paymentScheme === 'dp' ? 'Menunggu Pembayaran DP 50%' : 'Menunggu Pembayaran';
}

function paymentTone(request) {
  if (!request) return 'chip-muted';
  if (['paid', 'waived'].includes(request.paymentStatus)) return 'chip-ok';
  if (request.paymentStatus === 'dp_paid') return 'chip-info';
  if (request.paymentStatus === 'rejected') return 'chip-danger';
  return 'chip-warn';
}

function statusLabel(request) {
  if (!request) return '-';
  if (request.status === 'submitted') {
    if (['dp_paid', 'paid', 'waived'].includes(request.paymentStatus)) return 'Menunggu Jadwal Admin';
    if (request.paymentStatus === 'waiting_verification') return 'Menunggu Verifikasi Bayar';
    if (request.paymentStatus === 'rejected') return 'Pembayaran Ditolak';
    return 'Menunggu Pembayaran';
  }
  if (request.status === 'approved') return 'Disetujui & Dijadwalkan';
  if (request.status === 'completed') return 'Selesai Dilaksanakan';
  if (request.status === 'rejected') return 'Ditolak';
  return request.status;
}

function statusTone(request) {
  if (!request) return 'chip-muted';
  if (request.status === 'approved' || request.status === 'completed') return 'chip-ok';
  if (request.status === 'rejected') return 'chip-danger';
  return 'chip-warn';
}

function readProofFile(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      reject(new Error('Bukti pembayaran harus berupa gambar PNG, JPG, atau WEBP.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1200;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

const FALLBACK_CATEGORIES = [
  { code: 'siaga', label: 'Siaga Bencana', color: '#4E1D69' },
  { code: 'aman', label: 'Keselamatan Diri', color: '#B45309' },
  { code: 'sehat', label: 'Hidup Sehat', color: '#0D7A3E' },
  { code: 'keluarga', label: 'Keluarga & Digital', color: '#0369A1' },
];

/** Ikon garis sederhana per kelompok topik (SVG, tanpa emoji). */
function TopicIcon({ category, size = 22 }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {category === 'aman' ? (
        <path {...common} d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3zM9 12l2 2 4-4" />
      ) : category === 'sehat' ? (
        <path {...common} d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10zM9.5 11h5M12 8.5v5" />
      ) : category === 'keluarga' ? (
        <path {...common} d="M4 11l8-6 8 6M6 10v9h12v-9M10 19v-5h4v5" />
      ) : (
        <path {...common} d="M12 3l9 16H3L12 3zM12 10v4M12 16.5v.5" />
      )}
    </svg>
  );
}

const TIME_SLOTS = ['07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '13:00', '13:30', '14:00'];

function computeEndTime(startHHMM, durationMinutes) {
  const match = String(startHHMM || '08:00').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return '';
  const startTotal = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  const endTotal = startTotal + Math.max(15, parseInt(durationMinutes, 10) || 90);
  const hh = String(Math.floor(endTotal / 60) % 24).padStart(2, '0');
  const mm = String(endTotal % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function BenefitsList({ benefits }) {
  const items = Array.isArray(benefits) ? benefits : [];
  if (items.length === 0) return null;
  return (
    <div className="sv-benefits-box">
      <div className="sv-benefits-title">Hak &amp; Fasilitas yang Didapat Tiap Anak</div>
      <ul className="sv-benefits-list">
        {items.map((item, idx) => (
          <li key={idx}>
            <span className="sv-benefits-check">v</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActivityTable({ activities, totalMinutes = null }) {
  const rows = Array.isArray(activities) ? activities : [];
  if (rows.length === 0) {
    return <div className="empty">Belum ada rincian kegiatan terjadwal.</div>;
  }
  const summed = totalMinutes || rows.reduce((sum, act) => {
    const num = parseInt(act.durationMinutes ?? act.duration_minutes, 10);
    if (Number.isFinite(num) && num > 0) return sum + num;
    const m = String(act.duration || '').match(/(\d+)/);
    return sum + (m ? parseInt(m[1], 10) : 15);
  }, 0);
  return (
    <div className="table-wrap sv-act-table-wrap">
      <table className="data sv-act-table">
        <thead>
          <tr>
            <th style={{ width: 38 }}>No</th>
            <th style={{ width: 96 }}>Durasi</th>
            <th>Nama Kegiatan</th>
            <th>Materi / Keterangan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((act, idx) => (
            <tr key={`${act.no || idx}-${act.activity}`}>
              <td>{act.no || idx + 1}</td>
              <td><span className="sv-dur-pill">{act.duration || `${act.durationMinutes || 15} menit`}</span></td>
              <td><strong>{act.activity}</strong></td>
              <td className="vm-muted">{act.detail || '-'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}><strong>Total: {summed} menit</strong></td>
            <td colSpan={2} className="vm-muted">Dihitung otomatis dari penjumlahan {rows.length} rangkaian kegiatan.</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default function SchoolVisitPage({ brand, parentViewer = false }) {
  const [data, setData] = useState(null);
  const [session, setSession] = useState(null);
  const [schoolPoint, setSchoolPoint] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [classFilter, setClassFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [busy, setBusy] = useState(false);

  // Struktur halaman: 3 tab utama + formulir 4 langkah
  const [mainTab, setMainTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return ['program', 'invoice', 'history', 'erapor'].includes(t) ? t : 'program';
  });
  const [formStep, setFormStep] = useState(1);
  const [stepError, setStepError] = useState(null);
  const [childSearch, setChildSearch] = useState('');
  const [companionIds, setCompanionIds] = useState([]);
  const [facilityNeeds, setFacilityNeeds] = useState([]);
  const [kvSel, setKvSel] = useState({});
  const [kvOrderNumber, setKvOrderNumber] = useState(null);
  const [topicFilter, setTopicFilter] = useState('all');
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const detailRef = useRef(null);

  // Tambah anak langsung dari halaman School Visit
  const EMPTY_CHILD = { name: '', gender: 'L', className: '', entryStatus: 'aktif', nisn: '', parentName: '', parentPhone: '' };
  const [showAddChild, setShowAddChild] = useState(false);
  const [newChild, setNewChild] = useState(EMPTY_CHILD);
  const [addingChild, setAddingChild] = useState(false);
  const [addChildError, setAddChildError] = useState(null);

  // Invoice aktif (baru dibuat, dipilih dari riwayat, atau dilacak)
  const [activeInvoice, setActiveInvoice] = useState(null);
  const [paying, openPay, closePay] = useFocusPage();
  const [trackCode, setTrackCode] = useState('');
  const [trackError, setTrackError] = useState(null);
  const [copied, setCopied] = useState('');

  // Form konfirmasi pembayaran invoice
  const [proofRef, setProofRef] = useState('');
  const [proofDate, setProofDate] = useState(() => today());
  const [proofAmount, setProofAmount] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofImage, setProofImage] = useState(null);
  const [confirming, setConfirming] = useState(false);

  const formRef = useRef(null);
  const invoiceRef = useRef(null);
  const proofFileRef = useRef(null);

  const loadAll = useCallback(async (keepCode = null) => {
    setLoading(true);
    setError(null);
    try {
      const [catalog, current] = await Promise.all([
        api.schoolVisitCatalog(),
        api.schoolVisitSession(),
      ]);
      setData(catalog);
      setSession(current);
      if (current && current.school && current.school.latitude != null && current.school.longitude != null) {
        setSchoolPoint((prev) => prev || { lat: current.school.latitude, lng: current.school.longitude });
      }

      const first = (catalog.programs || [])[0];
      setForm((prev) => ({
        ...prev,
        programId: prev.programId || (first ? String(first.id) : ''),
        picName: prev.picName || current.headmaster?.name || current.teacher?.name || '',
        picPhone: prev.picPhone || current.teacher?.phone || current.school?.phone || '',
        picEmail: prev.picEmail || current.teacher?.email || current.school?.email || '',
      }));

      const reqs = (current && current.requests) || [];
      if (keepCode) {
        const match = reqs.find((r) => r.requestCode === keepCode || r.invoiceNumber === keepCode);
        if (match) setActiveInvoice(match);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeInvoice) {
      setProofAmount(String(activeInvoice.dueNowAmount ?? activeInvoice.price ?? ''));
    }
  }, [activeInvoice]);

  const programs = (data && data.programs) || [];
  const isAuthed = Boolean(session && session.authenticated);
  const needsSchool = Boolean(session && !session.authenticated && session.needsSchool);
  const canUse = Boolean(session && (session.authenticated || session.loggedIn));
  // Seperti membeli tiket wisata: wajib masuk dulu sebelum melihat dan memesan School Visit.
  const mustLogin = Boolean(!loading && session && !canUse && !parentViewer);
  useEffect(() => {
    if (mustLogin) window.location.replace(`/masuk?next=${encodeURIComponent('/school-visit')}`);
  }, [mustLogin]);
  const [bookFor, setBookFor] = useState(null); // 'school' | 'user'
  const bookingMode = bookFor || (isAuthed ? 'school' : 'user');
  const [showJoin, setShowJoin] = useState(false);
  const [wizardPage, setWizardPage] = useState(1);
  // Halaman detail topik (?topik=KODE), mendukung tombol Back browser.
  const [detailCode, setDetailCode] = useState(() => new URLSearchParams(window.location.search).get('topik') || '');
  useEffect(() => {
    const onPop = () => setDetailCode(new URLSearchParams(window.location.search).get('topik') || '');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const WIZARD_STEPS = [
    { key: 1, label: 'Topik' },
    { key: 2, label: 'Jadwal & peserta' },
    { key: 3, label: 'Tambahan' },
    { key: 4, label: 'Bayar' },
  ];

  async function handleUserBooked(res) {
    setActiveInvoice(res.request);
    setTrackCode(res.request.requestCode);
    setMainTab('invoice');
    setNotice(res.message);
    await loadAll(res.request.requestCode);
    window.setTimeout(() => invoiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }

  // Sudah login (atau baru kembali dari halaman masuk): langsung ke formulir pengajuan.
  const autoForm = useRef(false);
  useEffect(() => {
    if (autoForm.current || loading || !session) return;
    if ((isAuthed || needsSchool) && (window.location.hash === '#ajukan' || mainTab === 'program')) {
      autoForm.current = true;
      if (window.location.hash === '#ajukan' || needsSchool) {
        window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
      }
    }
  }, [loading, session, isAuthed, needsSchool, mainTab]);
  const paymentMethods = (data && data.paymentMethods) || [];
  const sopRules = (data && data.paymentSop && data.paymentSop.rules) || DEFAULT_SOP_RULES;
  const schedule = (data && data.schedule) || null;
  const availability = (data && data.availability) || [];
  const activeTimeSlots = (schedule && Array.isArray(schedule.timeSlots) && schedule.timeSlots.length > 0)
    ? schedule.timeSlots
    : TIME_SLOTS;
  const stats = (data && data.stats) || { programs: 0, schools: 0, teachers: 0 };
  const starLabels = (data && Array.isArray(data.starScale) && data.starScale.length)
    ? data.starScale.reduce((acc, l) => ({ ...acc, [l.stars]: l.label }), {})
    : STAR_LABELS;
  const categories = (data && Array.isArray(data.categories) && data.categories.length) ? data.categories : FALLBACK_CATEGORIES;
  const categoryCounts = useMemo(() => programs.reduce((acc, p) => ({ ...acc, [p.category]: (acc[p.category] || 0) + 1 }), {}), [programs]);
  const shownPrograms = topicFilter === 'all' ? programs : programs.filter((p) => p.category === topicFilter);
  const detailProgram = detailCode ? programs.find((p) => p.code === detailCode) || null : null;
  const focusProgram = programs.find((p) => String(p.id) === String(focusId))
    || programs.find((p) => String(p.id) === String(form.programId))
    || programs[0]
    || null;

  const selectedDateIssue = useMemo(() => {
    if (!form.preferredDate || !schedule) return null;
    const match = availability.find((a) => a.date === form.preferredDate);
    if (match && !match.available) return match.reason || 'Tanggal tidak tersedia';
    const d = new Date(`${form.preferredDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return null;
    const dow = d.getUTCDay();
    if (Array.isArray(schedule.openDays) && !schedule.openDays.includes(dow)) {
      const dayLabel = (schedule.days || []).find((x) => x.day === dow)?.name || 'hari tersebut';
      return `Tim Kidversa libur pada hari ${dayLabel}. Tersedia setiap: ${(schedule.openDayNames || []).join(', ')}.`;
    }
    if (Array.isArray(schedule.closedDates) && schedule.closedDates.includes(form.preferredDate)) {
      return `Tanggal ${form.preferredDate} ditandai tutup/libur khusus oleh Admin.`;
    }
    return null;
  }, [form.preferredDate, schedule, availability]);

  useEffect(() => {
    if (activeTimeSlots.length > 0 && !activeTimeSlots.includes(form.preferredTime)) {
      setForm((prev) => ({ ...prev, preferredTime: activeTimeSlots[0] }));
    }
  }, [activeTimeSlots, form.preferredTime]);
  const children = (session && session.children) || [];
  const schoolRequests = (session && session.requests) || [];

  // Sinkron otomatis dengan Admin Kidversa: status pesanan dicek berkala
  // (setiap 20 detik saat halaman terbuka, dan saat jendela kembali aktif).
  const lastStatus = useRef(null);
  useEffect(() => {
    if (!session || !(session.authenticated || session.loggedIn)) return undefined;
    const snapshot = (list) => Object.fromEntries((list || []).map((r) => [r.id, `${r.status}|${r.paymentStatus}`]));
    if (!lastStatus.current) lastStatus.current = snapshot(session.requests);
    let stopped = false;
    async function refresh() {
      if (stopped || document.hidden) return;
      try {
        const fresh = await api.schoolVisitSession();
        if (stopped) return;
        const before = lastStatus.current || {};
        const changed = (fresh.requests || []).filter((r) => before[r.id] && before[r.id] !== `${r.status}|${r.paymentStatus}`);
        lastStatus.current = snapshot(fresh.requests);
        setSession(fresh);
        setActiveInvoice((cur) => (cur ? (fresh.requests || []).find((r) => r.id === cur.id) || cur : cur));
        if (changed.length) {
          setNotice(changed.length === 1
            ? `Invoice ${changed[0].invoiceNumber} diperbarui Admin Kidversa: ${paymentLabel(changed[0])}.`
            : `${changed.length} invoice diperbarui Admin Kidversa.`);
        }
      } catch (err) { /* coba lagi pada putaran berikutnya */ }
    }
    const t = window.setInterval(refresh, 20000);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => { stopped = true; window.clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [Boolean(session && (session.authenticated || session.loggedIn))]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tab invoice tanpa invoice terbuka: buka pesanan terbaru otomatis.
  useEffect(() => {
    if (mainTab === 'invoice' && !activeInvoice && schoolRequests.length) setActiveInvoice(schoolRequests[0]);
  }, [mainTab, activeInvoice, schoolRequests]);

  const classList = useMemo(
    () => [...new Set(children.map((c) => c.className).filter(Boolean))],
    [children]
  );

  const visibleChildren = useMemo(() => {
    const needle = childSearch.trim().toLowerCase();
    return children.filter((c) => (!classFilter || c.className === classFilter)
      && (!needle || String(c.name || '').toLowerCase().includes(needle)));
  }, [children, classFilter, childSearch]);

  const selectedProgram = programs.find((item) => String(item.id) === String(form.programId));
  const selectedMethod = paymentMethods.find((item) => item.code === form.paymentMethod) || paymentMethods[0];
  const pricePerChild = selectedProgram ? (Number(selectedProgram.pricePerChild ?? selectedProgram.price) || 0) : 0;
  const participantCount = selectedIds.length;
  const subtotal = pricePerChild * participantCount;
  const parentPays = form.payer === 'orang_tua';
  const adminFee = parentPays ? 0 : (selectedMethod ? (Number(selectedMethod.adminFee) || 0) : 0);
  const totalAmount = subtotal + adminFee;
  const dpAmountPreview = form.paymentScheme === 'dp' ? Math.round(totalAmount * 0.5) : totalAmount;
  const remainingPreview = Math.max(0, totalAmount - dpAmountPreview);

  function goToForm() {
    setMainTab('program');
    if (session && (session.authenticated || session.loggedIn) && form.programId) {
      setWizardPage(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    window.setTimeout(() => document.getElementById('program')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  async function joinSchool(event) {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setJoinError(null);
    try {
      const res = await api.joinSchool(joinCode.trim());
      setNotice(res.message || 'Akun terhubung ke sekolah.');
      setJoinCode('');
      await loadAll();
      goToForm();
    } catch (err) {
      setJoinError(err.message);
    } finally {
      setJoining(false);
    }
  }

  function chooseProgram(program) {
    setForm((prev) => ({ ...prev, programId: String(program.id) }));
    setFocusId(program.id);
    if (detailCode) {
      const url = new URL(window.location.href);
      url.searchParams.delete('topik');
      window.history.replaceState({}, '', url);
      setDetailCode('');
    }
    if (session && (session.authenticated || session.loggedIn)) {
      setWizardPage(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function viewTopic(program) {
    setFocusId(program.id);
    const url = new URL(window.location.href);
    url.searchParams.set('topik', program.code);
    url.hash = '';
    window.history.pushState({}, '', url);
    setDetailCode(program.code);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeTopic() {
    const url = new URL(window.location.href);
    if (url.searchParams.has('topik')) {
      url.searchParams.delete('topik');
      window.history.pushState({}, '', url);
    }
    setDetailCode('');
    window.setTimeout(() => document.getElementById('program')?.scrollIntoView({ block: 'start' }), 40);
  }

  function openTab(key) {
    setMainTab(key);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stepProblem(step) {
    if (step === 1 && (!form.picName.trim() || !form.picPhone.trim())) return 'Isi nama dan nomor WhatsApp penanggung jawab.';
    if (step === 1 && !schoolPoint) return 'Tandai titik koordinat sekolah di peta agar tim Kidversa datang ke lokasi yang tepat.';
    if (step === 2 && selectedIds.length === 0) return 'Pilih minimal satu anak peserta.';
    if (step === 2 && selectedProgram && selectedIds.length > selectedProgram.maxParticipants) {
      return 'Jumlah anak melebihi kapasitas program (' + selectedProgram.maxParticipants + ' anak).';
    }
    if (step === 3 && !form.preferredDate) return 'Pilih tanggal pelaksanaan.';
    if (step === 3 && selectedDateIssue) return selectedDateIssue;
    return null;
  }

  function goStep(next) {
    if (next > formStep) {
      const problem = stepProblem(formStep);
      if (problem) { setStepError(problem); return; }
    }
    setStepError(null);
    setFormStep(next);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleAddChild(event) {
    event.preventDefault();
    setAddingChild(true);
    setAddChildError(null);
    try {
      const res = await api.schoolVisitAddChild({
        name: newChild.name,
        gender: newChild.gender,
        class_name: (session && session.assignedClass) || newChild.className,
        entry_status: newChild.entryStatus,
        nisn: newChild.nisn,
        parent_name: newChild.parentName,
        parent_phone: newChild.parentPhone,
      });
      const added = res.child;
      setSession((prev) => (prev ? {
        ...prev,
        children: [...(prev.children || []), { id: added.id, name: added.name, className: added.className, gender: added.gender, nisn: added.nisn }]
          .sort((a, b) => String(a.className).localeCompare(String(b.className), 'id') || a.name.localeCompare(b.name, 'id')),
      } : prev));
      setSelectedIds((prev) => [...new Set([...prev, added.id])]);
      setNotice(res.message);
      setNewChild({ ...EMPTY_CHILD, className: newChild.className });
      setShowAddChild(false);
    } catch (err) {
      setAddChildError(err.message);
    } finally {
      setAddingChild(false);
    }
  }

  function toggleChild(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function toggleAllVisible() {
    const visibleIds = visibleChildren.map((c) => c.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...visibleIds])]);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (!session || !session.authenticated) {
        throw new Error('Masuk sebagai akun sekolah atau kepala sekolah terlebih dahulu.');
      }
      if (selectedIds.length === 0) {
        throw new Error('Pilih minimal satu anak peserta.');
      }
      if (selectedProgram && selectedIds.length > selectedProgram.maxParticipants) {
        throw new Error(`Jumlah anak melebihi kapasitas maksimal (${selectedProgram.maxParticipants} peserta).`);
      }
      const result = await api.schoolVisitCreateRequest({
        program_id: Number(form.programId),
        preferred_date: form.preferredDate,
        preferred_time: form.preferredTime,
        payment_scheme: parentPays ? 'full' : form.paymentScheme,
        payment_method: form.paymentMethod || (paymentMethods[0] ? paymentMethods[0].code : ''),
        payer: form.payer,
        pic_name: form.picName,
        pic_phone: form.picPhone,
        pic_email: form.picEmail,
        notes: form.notes,
        child_ids: selectedIds,
        companion_teacher_ids: companionIds,
        facility_needs: facilityNeeds,
        school_latitude: schoolPoint ? schoolPoint.lat : null,
        school_longitude: schoolPoint ? schoolPoint.lng : null,
      });
      let kvMessage = '';
      try {
        const kvOrder = await placeKidversaAddonOrder({
          context: 'school_visit',
          selection: kvSel,
          label: `${selectedProgram ? selectedProgram.title : 'School Visit'} - ${result.request.schoolName}`,
          ref: result.request.requestCode,
          date: form.preferredDate,
          recipientName: form.picName,
          recipientPhone: form.picPhone,
        });
        if (kvOrder) {
          setKvOrderNumber(kvOrder.orderNumber);
          kvMessage = ` Add-ons ${kvOrder.orderNumber} juga dipesan, silakan bayar di Toko Kidversa.`;
        }
      } catch (e) {
        kvMessage = ` Add-ons belum terpesan: ${e.message}`;
      }
      setKvSel({});
      setActiveInvoice(result.request);
      setTrackCode(result.request.requestCode);
      setSelectedIds([]);
      setCompanionIds([]);
      setFacilityNeeds([]);
      setFormStep(1);
      setMainTab('invoice');
      setForm((prev) => ({ ...prev, preferredDate: '', preferredTime: '08:00', notes: '' }));
      setNotice(`${result.message}${kvMessage}`);
      await loadAll(result.request.requestCode);
      window.setTimeout(() => {
        invoiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handlePickProof(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    setError(null);
    try {
      const img = await readProofFile(file);
      setProofImage(img);
    } catch (err) {
      setError(err.message);
    } finally {
      if (proofFileRef.current) proofFileRef.current.value = '';
    }
  }

  async function handleConfirmPayment(event) {
    event.preventDefault();
    if (!activeInvoice) return;
    if (!proofImage) {
      setError('Unggah gambar bukti transfer (PNG/JPG/WEBP) untuk memverifikasi pembayaran.');
      return;
    }
    setConfirming(true);
    setError(null);
    try {
      const res = await api.schoolVisitConfirmPayment(activeInvoice.requestCode, {
        proof_reference: proofRef,
        proof_note: proofNote,
        proof_image: proofImage,
        paid_amount_reported: proofAmount ? Number(proofAmount) : (activeInvoice.dueNowAmount ?? activeInvoice.price),
        transfer_date: proofDate,
      });
      setActiveInvoice(res.request);
      setNotice(res.message);
      setProofRef('');
      setProofNote('');
      setProofImage(null);
      await loadAll(res.request.requestCode);
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirming(false);
    }
  }

  async function copy(key, value) {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(key);
      window.setTimeout(() => setCopied(''), 1800);
    } catch (err) { /* abaikan */ }
  }

  if (paying && activeInvoice && activeInvoice.payer !== 'orang_tua' && ['unpaid', 'rejected', 'dp_paid'].includes(activeInvoice.paymentStatus)) {
    return (
      <FocusPage title="Pembayaran" onBack={closePay}>
        <p className="vm-muted">{activeInvoice.invoiceNumber}</p>
        <div className="invoice-pay-grid no-print">
          <div className="invoice-instruction-box">
            <h3 className="card-title" style={{ fontSize: '0.92rem' }}>
              {activeInvoice.paymentStage === 'settlement'
                ? 'Pelunasan'
                : activeInvoice.paymentScheme === 'dp'
                  ? 'Bayar DP 50%'
                  : 'Bayar lunas'}
            </h3>
            <div className="invoice-copy-row">
              <div>
                <span>{activeInvoice.paymentIsQris ? 'Bayar dengan QRIS' : 'Rekening tujuan'}</span>
                <strong>{activeInvoice.paymentIsQris ? (activeInvoice.paymentChannelLabel || 'QRIS') : (activeInvoice.paymentTarget || '-')}</strong>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copy('target', activeInvoice.paymentTarget || '009812345001')}
              >
                {copied === 'target' ? 'Tersalin' : 'Salin'}
              </button>
            </div>
            <div className="invoice-copy-row">
              <div>
                <span>
                  {activeInvoice.paymentScheme === 'dp'
                    ? (activeInvoice.paymentStage === 'settlement' ? 'Sisa' : 'DP 50%')
                    : 'Nominal'}
                </span>
                <strong>{money(activeInvoice.dueNowAmount ?? activeInvoice.price)}</strong>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copy('amount', activeInvoice.dueNowAmount ?? activeInvoice.price)}
              >
                {copied === 'amount' ? 'Tersalin' : 'Salin Nominal'}
              </button>
            </div>
            {activeInvoice.paymentIsQris && activeInvoice.qrisImageUrl ? (
              <img className="pp-qris" src={activeInvoice.qrisImageUrl} alt={`QRIS ${activeInvoice.paymentChannelLabel || 'Kidversa'}`} />
            ) : null}
            <details className="pay-more">
            <summary>Cara bayar</summary>
            <ol className="invoice-steps">
              {(activeInvoice.instructions || []).map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ol>
          </details>
          </div>

          {canUse ? (
            <div className="invoice-confirm-box">
              <h3 className="card-title" style={{ fontSize: '0.92rem' }}>Unggah bukti</h3>
              <PaymentProofPanel
                request={activeInvoice}
                onUpdated={async (req) => {
                  setActiveInvoice(req);
                  await loadAll(req.requestCode);
                }}
              />
            </div>
          ) : (
            <div className="invoice-confirm-box">
              <h3 className="card-title" style={{ fontSize: '0.92rem' }}>Konfirmasi Pembayaran</h3>
              <p className="card-desc">
                Masuk akun sekolah untuk mengirim bukti.
              </p>
              <a className="btn btn-primary btn-sm" href="/" style={{ marginTop: 10 }}>
                Masuk Akun Sekolah
              </a>
            </div>
          )}
        </div>
      </FocusPage>
    );
  }

  return (
    <>
      <header className="app-header no-print">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <h1 className="app-title">Kidversa School Visit</h1>
              <p className="app-sub">Tim Kidversa datang ke sekolah Anda.</p>
            </div>
            <div className="header-actions">
              {isAuthed ? (
                <>
                  <span className="sv-who">
                    <span className="sv-who-dot" aria-hidden="true" />
                    <span>
                      <strong>{session.headmaster?.name || session.teacher?.name || 'Akun sekolah'}</strong>
                      <small>{session.school?.name || 'Terhubung'}</small>
                    </span>
                  </span>
                </>
              ) : needsSchool ? (
                <>
                  <span className="sv-who is-warn">
                    <span className="sv-who-dot" aria-hidden="true" />
                    <span>
                      <strong>{session.user?.name || 'Akun Anda'}</strong>
                      <small>Guru</small>
                    </span>
                  </span>
                </>
              ) : parentViewer ? (
                <a className="btn btn-primary btn-sm" href="/orang-tua#kegiatan">Kegiatan anak saya</a>
              ) : session ? (
                <a className="btn btn-primary btn-sm" href="/masuk?next=%2Fschool-visit%23ajukan">Masuk untuk memesan</a>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="page" style={mainTab === 'program' && wizardPage > 1 ? { maxWidth: 920 } : undefined}>
        <div className="no-print">
          {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
          {notice ? <div className="alert alert-ok" role="status">{notice}</div> : null}
          {kvOrderNumber ? (
            <div className="kv-addon" style={{ marginBottom: 14 }}>
              <div className="kv-addon-head">
                <div>
                  <h3>Add-ons: {kvOrderNumber}</h3>
                  <p>Dibayar terpisah ke rekening Kidversa dan diserahkan saat School Visit.</p>
                </div>
                <a className="btn btn-primary btn-sm" href={`/toko/pesanan/${encodeURIComponent(kvOrderNumber)}?dari=/school-visit`}>Bayar produk</a>
              </div>
            </div>
          ) : null}

          {parentViewer ? (
            <div className="alert alert-info">School Visit diajukan oleh sekolah. Jadwal anak dan pembayaran iurannya ada di menu <a href="/orang-tua#kegiatan">Kegiatan</a>.</div>
          ) : null}

          <nav className="sv-tabs" aria-label="Menu School Visit" style={parentViewer ? { display: 'none' } : undefined}>
            {[
              { key: 'program', label: 'Pesan', hint: '' },
              { key: 'invoice', label: 'Tagihan', hint: activeInvoice ? activeInvoice.invoiceNumber : '' },
              { key: 'history', label: 'Riwayat', hint: schoolRequests.length ? `${schoolRequests.length} pesanan` : '' },
              ...(session && session.authenticated ? [{ key: 'erapor', label: 'E-Rapor', hint: '' }] : []),
            ].map((t, i) => (
              <button
                key={t.key}
                type="button"
                className={'sv-tab ' + (mainTab === t.key ? 'is-active' : '')}
                aria-current={mainTab === t.key ? 'page' : undefined}
                onClick={() => openTab(t.key)}
              >
                <span className="sv-tab-text"><strong>{t.label}</strong>{t.hint ? <small>{t.hint}</small> : null}</span>
              </button>
            ))}
          </nav>

          {mainTab === 'erapor' && session && session.authenticated ? <EraporSchoolPanel /> : null}

          {mainTab === 'program' && !parentViewer ? (
            <nav className="stepper edu-stepper" aria-label="Langkah pengajuan School Visit">
              {WIZARD_STEPS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`stepper-item ${wizardPage === item.key ? 'is-active' : ''} ${wizardPage > item.key ? 'is-done' : ''}`}
                  disabled={item.key > wizardPage && !form.programId}
                  onClick={() => { if (item.key <= wizardPage || form.programId) setWizardPage(item.key); }}
                  aria-current={wizardPage === item.key ? 'step' : undefined}
                >
                  <span className="stepper-num">{item.key}</span>
                  <span className="stepper-label">{item.label}</span>
                </button>
              ))}
            </nav>
          ) : null}

          {mainTab === 'program' && wizardPage > 1 ? (
            <SchoolVisitWizard
              page={wizardPage}
              setPage={setWizardPage}
              programs={programs}
              programId={form.programId}
              onProgramChange={(id) => setForm((prev) => ({ ...prev, programId: String(id) }))}
              session={session}
              schedule={schedule}
              availability={availability}
              paymentMethods={paymentMethods}
              onCreated={(req, message) => {
                setActiveInvoice(req);
                setTrackCode(req.requestCode);
                setNotice(message);
                api.schoolVisitSession().then(setSession).catch(() => { });
              }}
            />
          ) : null}

          {mainTab === 'program' && wizardPage === 1 && detailProgram ? (
            <ProgramDetail
              program={detailProgram}
              onBack={closeTopic}
              onChoose={chooseProgram}
              chooseLabel={canUse ? 'Pilih topik ini' : parentViewer ? 'Lihat kegiatan anak' : 'Masuk untuk memesan'}
              chooseHref={canUse ? null : parentViewer ? '/orang-tua#kegiatan' : '/masuk?next=%2Fschool-visit%23ajukan'}
            />
          ) : null}

          {mainTab === 'program' && wizardPage === 1 && !detailProgram ? (
            <>
              {!canUse ? (
                <section className="sv-hero sv-hero-slim">
                  <div>
                    <h2>Kegiatan edukasi langsung di sekolah</h2>
                    <p>Pilih topik, tentukan jadwal, bayar. Tim kami yang datang.</p>
                    <div className="sv-hero-actions">
                      {needsSchool ? (
                        <button type="button" className="btn btn-primary" onClick={goToForm}>Pesan School Visit</button>
                      ) : null}
                    </div>
                  </div>
                </section>
              ) : null}
            </>
          ) : null}

          {mainTab === 'program' && wizardPage === 1 && !detailProgram ? (<>
            {/* 1. Pilihan Topik + Detail Topik (kegiatan, fasilitas, misi berbintang) */}
            <section className="sv-section" id="program">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Pilih topik</h2>
                </div>
              </div>

              <div className="sv-topic-filter" role="tablist" aria-label="Kelompok topik">
                <button type="button" role="tab" aria-selected={topicFilter === 'all'} className={topicFilter === 'all' ? 'is-on' : ''} onClick={() => setTopicFilter('all')}>
                  Semua <span>{programs.length}</span>
                </button>
                {categories.filter((c) => categoryCounts[c.code]).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    role="tab"
                    aria-selected={topicFilter === c.code}
                    className={topicFilter === c.code ? 'is-on' : ''}
                    style={{ '--topic': c.color }}
                    onClick={() => setTopicFilter(c.code)}
                  >
                    <TopicIcon category={c.code} size={16} /> {c.label} <span>{categoryCounts[c.code]}</span>
                  </button>
                ))}
              </div>

              {loading ? <div className="vm-empty">Memuat pilihan topik...</div> : null}

              <div className="sv-topic-grid">
                {shownPrograms.map((program) => {
                  const isSelected = String(program.id) === String(form.programId);
                  const isFocus = focusProgram && focusProgram.id === program.id;
                  return (
                    <article
                      key={program.id}
                      className={`sv-topic-card ${isSelected ? 'is-selected' : ''} ${isFocus ? 'is-focus' : ''}`}
                      style={{ '--topic': program.categoryColor || 'var(--purple)' }}
                    >
                      <div className="sv-topic-top">
                        <span className="sv-topic-icon"><TopicIcon category={program.category} /></span>
                        <span className="sv-topic-cat">{program.categoryLabel || 'Topik Kidversa'}</span>
                        {isSelected && !parentViewer ? <span className="sv-topic-picked">Dipilih</span> : null}
                      </div>
                      <h3><button type="button" className="sv-topic-title" onClick={() => viewTopic(program)}>{program.title}</button></h3>
                      <p className="sv-topic-price">
                        {program.pricePerChild ? <><strong>{money(program.pricePerChild)}</strong> / anak</> : <strong>Gratis</strong>}
                      </p>
                      <ul className="sv-topic-facts">
                        <li>{program.durationMinutes} menit</li>
                        <li>{(program.missions || []).length} misi</li>
                      </ul>
                      <div className="sv-topic-foot">
                        <div className="sv-topic-actions">
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => (parentViewer ? viewTopic(program) : chooseProgram(program))}>
                            {parentViewer ? 'Lihat topik' : isSelected ? 'Lanjutkan' : 'Pilih'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

            </section>

            {/* 2. Formulir Pengajuan Berbayar (Kalkulasi Per Anak) */}
            <section className="sv-section" id="ajukan" ref={formRef} style={parentViewer ? { display: 'none' } : undefined}>
              {canUse ? (
                <div className="sv-userbook">
                  {needsSchool ? (
                    <div className="card sv-joinbox">
                      <button type="button" className="sv-joinbox-toggle" aria-expanded={showJoin} onClick={() => setShowJoin(!showJoin)}>
                        Punya kode sekolah? Hubungkan akun Anda.
                      </button>
                      {showJoin ? (
                        <form onSubmit={joinSchool}>
                          <h3 className="card-title">Hubungkan akun ke sekolah</h3>
                          <p className="card-desc">
                            Anda sudah masuk sebagai <strong>{session.user?.name}</strong>, tetapi akun belum terhubung ke sekolah.
                            Masukkan kode sekolah (contoh <code>SC-AB12C</code>) dari kepala sekolah. Setelah terhubung, formulir pengajuan langsung terbuka.
                          </p>
                          <div className="sv-join">
                            <input
                              className="input"
                              value={joinCode}
                              placeholder="Kode sekolah, mis. SC-AB12C"
                              aria-label="Kode sekolah"
                              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                            />
                            <button type="submit" className="btn btn-primary" disabled={joining || !joinCode.trim()}>
                              {joining ? 'Menghubungkan...' : 'Hubungkan & lanjut'}
                            </button>
                          </div>
                          {joinError ? <p className="sv-inline-status is-error" role="alert">{joinError}</p> : null}
                          <p className="hint">Sekolah belum terdaftar? <a href="/daftar/sekolah">Daftarkan sekolah</a> terlebih dahulu.</p>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : !session ? (
                <div className="card"><div className="skeleton" style={{ height: 90 }} /></div>
              ) : !isAuthed ? (
                <div className="card sv-gate">
                  <div className="sv-gate-icon">SV</div>
                  <div>
                    <h2 className="card-title">Masuk untuk memesan</h2>
                    <div className="sv-gate-actions">
                      <a className="btn btn-primary" href="/masuk?next=%2Fschool-visit%23ajukan">Masuk</a>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="card">
                  <div className="card-head">
                    <div>
                      <div className="sv-bookfor" style={{ marginBottom: 8 }}>
                        <button type="button" className="is-on" aria-pressed="true">Untuk sekolah saya</button>
                        <button type="button" aria-pressed="false" onClick={() => setBookFor('user')}>Komunitas / lainnya</button>
                      </div>
                      <h2 className="card-title" style={{ marginTop: 6 }}>Formulir Pengajuan Kidversa School Visit</h2>
                      <p className="card-desc">
                        {session.school?.name} • {children.length} anak tersedia pada daftar siswa sekolah
                      </p>
                    </div>
                  </div>

                  <ol className="sv-stepper" aria-label="Langkah pengajuan">
                    {['Data sekolah & PIC', 'Peserta & guru pendamping', 'Jadwal & kegiatan', 'Pembayaran & invoice'].map((label, i) => {
                      const n = i + 1;
                      const state = n < formStep ? 'is-done' : n === formStep ? 'is-active' : '';
                      return (
                        <li key={label} className={'sv-step ' + state} aria-current={n === formStep ? 'step' : undefined}>
                          <button type="button" onClick={() => (n < formStep ? goStep(n) : null)} disabled={n > formStep}>
                            <span className="sv-step-num">{n}</span>
                            <span className="sv-step-label">{label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>

                  <form className="sv-form" onSubmit={submit}>
                    {/* Bagian 1: Data Sekolah & PIC */}
                    {formStep === 1 ? (
                      <div className="sv-form-section">
                        <h3>Data sekolah &amp; penanggung jawab</h3>
                        <div className="sv-school-box">
                          <div><span>Sekolah</span><strong>{session.school?.name || '-'}</strong></div>
                          <div><span>Kota / Kab</span><strong>{session.school?.city || '-'}</strong></div>
                          <div><span>Alamat</span><strong>{session.school?.address || '-'}</strong></div>
                          <div><span>Akses</span><strong>{session.actorRole === 'headmaster' ? 'Kepala Sekolah' : 'Akun Sekolah / Guru'}</strong></div>
                        </div>
                        <div className="form-grid-3" style={{ marginTop: 12 }}>
                          <div className="field">
                            <label className="label" htmlFor="sv-pic">Nama Penanggung Jawab *</label>
                            <input
                              id="sv-pic"
                              className="input"
                              required
                              value={form.picName}
                              onChange={(e) => setForm({ ...form, picName: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor="sv-phone">No WhatsApp PIC *</label>
                            <input
                              id="sv-phone"
                              className="input"
                              required
                              placeholder="08xxxxxxxxxx"
                              value={form.picPhone}
                              onChange={(e) => setForm({ ...form, picPhone: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor="sv-email">Email Invoice</label>
                            <input
                              id="sv-email"
                              type="email"
                              className="input"
                              value={form.picEmail}
                              onChange={(e) => setForm({ ...form, picEmail: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="sv-location">
                          <h3>Lokasi sekolah di peta *</h3>
                          <p className="card-desc">
                            Tandai gerbang sekolah.
                          </p>
                          <SchoolLocationPicker
                            value={schoolPoint}
                            onChange={setSchoolPoint}
                            city={session.school?.city || ''}
                          />
                        </div>
                      </div>

                    ) : null}

                    {/* Bagian 2: Pilih Peserta Anak & Guru Pendamping */}
                    {formStep === 2 ? (
                      <div className="sv-form-section">
                        <div className="sv-children-head">
                          <h3>Pilih anak peserta <span className="sv-count-pill">{participantCount} terpilih</span></h3>
                          <div className="sv-child-tools">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAddChild(true)}>
                              Tambah anak baru
                            </button>
                            {session.canImportExcel ? (
                              <a className="btn btn-ghost btn-sm" href="/?tab=children">Impor dari Excel</a>
                            ) : null}
                          </div>
                        </div>

                        {children.length === 0 ? (
                          <div className="sv-empty-children">
                            <strong>Belum ada data anak di sekolah ini.</strong>
                            <p>Tekan "Tambah anak baru". Kode orang tua otomatis.</p>
                          </div>
                        ) : (
                          <ChildGroupPicker children={children} selected={selectedIds} onChange={setSelectedIds} />
                        )}
                        <p className="hint">
                          Biaya: <strong>{participantCount} anak &times; {money(pricePerChild)} = {money(subtotal)}</strong>
                          {selectedProgram ? ` (maksimal ${selectedProgram.maxParticipants} anak)` : ''}.
                        </p>

                        <div className="sv-prep">
                          <div className="sv-prep-col">
                            <h4>Guru pendamping</h4>
                            <p className="hint" style={{ marginTop: 0 }}>Guru yang ikut mendampingi anak saat kegiatan.</p>
                            {(session.teachers || []).length === 0 ? (
                              <p className="hint">Belum ada akun guru di sekolah ini.</p>
                            ) : (
                              <div className="sv-chip-list">
                                {(session.teachers || []).map((t) => {
                                  const on = companionIds.includes(t.id);
                                  return (
                                    <button
                                      key={t.id}
                                      type="button"
                                      className={`sv-toggle-chip ${on ? 'is-on' : ''}`}
                                      aria-pressed={on}
                                      onClick={() => setCompanionIds((prev) => (on ? prev.filter((x) => x !== t.id) : [...prev, t.id]))}
                                    >
                                      {t.name}{t.assignedClass ? ` (${t.assignedClass})` : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                          <div className="sv-prep-col">
                            <FacilityChecklist options={session.facilityOptions || []} value={facilityNeeds} onChange={setFacilityNeeds} />
                            <label className="field" style={{ marginTop: 10, display: 'block' }}>
                              <span className="label">Catatan tambahan (opsional)</span>
                              <input
                                className="input"
                                placeholder="Mis. aula lantai 1, mulai setelah upacara"
                                value={form.notes}
                                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* Bagian 3: Jadwal, Program & Tabel Kegiatan */}
                    {formStep === 3 ? (
                      <div className="sv-form-section">
                        <h3>Program, jadwal &amp; susunan kegiatan</h3>
                        <div className="sv-form-grid">
                          <label className="field">
                            <span className="label">Program School Visit *</span>
                            <select
                              className="select"
                              required
                              value={form.programId}
                              onChange={(e) => setForm({ ...form, programId: e.target.value })}
                            >
                              {programs.map((program) => (
                                <option key={program.id} value={program.id}>
                                  {program.code}: {program.title}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            <span className="label">Tanggal Pelaksanaan Pilihan *</span>
                            <input
                              className="input"
                              type="date"
                              required
                              min={today()}
                              value={form.preferredDate}
                              onChange={(e) => setForm({ ...form, preferredDate: e.target.value })}
                            />
                            {selectedDateIssue ? (
                              <div className="alert alert-error" style={{ marginTop: 6, marginBottom: 0, padding: '8px 10px', fontSize: '0.78rem' }}>
                                {selectedDateIssue}
                              </div>
                            ) : schedule ? (
                              <span className="hint">Hari buka: {(schedule.openDayNames || []).join(', ')}</span>
                            ) : null}
                          </label>
                          <div className="field">
                            <span className="label">
                              Pilih Jam Mulai
                              {selectedProgram ? ` (Selesai otomatis pkl ${computeEndTime(form.preferredTime, selectedProgram.durationMinutes)} WIB)` : ''}
                            </span>
                            <select
                              className="select"
                              value={form.preferredTime}
                              onChange={(e) => setForm({ ...form, preferredTime: e.target.value })}
                            >
                              {activeTimeSlots.map((slot) => (
                                <option key={slot} value={slot}>
                                  {slot} WIB {selectedProgram ? `sampai ${computeEndTime(slot, selectedProgram.durationMinutes)} WIB (${selectedProgram.durationMinutes} mnt)` : ''}
                                </option>
                              ))}
                            </select>
                            <div className="sv-time-slots">
                              {activeTimeSlots.map((slot) => (
                                <button
                                  key={slot}
                                  type="button"
                                  className={`sv-time-slot ${form.preferredTime === slot ? 'is-selected' : ''}`}
                                  onClick={() => setForm({ ...form, preferredTime: slot })}
                                >
                                  {slot} WIB
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {availability.length > 0 ? (
                          <div style={{ marginTop: 12 }}>
                            <span className="label">Pilih Cepat Tanggal Kunjungan (14 Hari Terdekat)</span>
                            <div className="sv-avail-grid">
                              {availability.map((slot) => {
                                const selected = form.preferredDate === slot.date;
                                return (
                                  <button
                                    key={slot.date}
                                    type="button"
                                    disabled={!slot.available}
                                    className={`sv-avail-btn ${selected ? 'is-selected' : ''} ${!slot.available ? 'is-off' : ''}`}
                                    onClick={() => setForm({ ...form, preferredDate: slot.date })}
                                    title={slot.reason || `Tersisa ${slot.remainingSlots} slot`}
                                  >
                                    <span className="sv-avail-day">{slot.dayShort}</span>
                                    <strong>{slot.date.slice(8, 10)}/{slot.date.slice(5, 7)}</strong>
                                    <small>{slot.available ? `${slot.remainingSlots} slot` : (slot.isOpenDay ? (slot.isClosedDate ? 'Libur' : 'Penuh') : 'Tutup')}</small>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {selectedProgram ? (
                          <div style={{ marginTop: 10 }}>
                            <BenefitsList benefits={selectedProgram.benefits} />
                            <div className="sv-table-caption" style={{ marginTop: 12 }}>
                              Susunan Kegiatan Program Terpilih ({selectedProgram.title} • Total {selectedProgram.durationMinutes} menit)
                            </div>
                            <ActivityTable activities={selectedProgram.activities} totalMinutes={selectedProgram.durationMinutes} />
                          </div>
                        ) : null}
                      </div>

                    ) : null}

                    {/* Bagian 4: Skema DP/Lunas, Metode Pembayaran & Ringkasan Biaya per Anak */}
                    {formStep === 4 ? (
                      <div className="sv-form-section">
                        <h3>Cara bayar &amp; rincian tagihan</h3>
                        <div className="sv-review">
                          <div><span>Program</span><strong>{selectedProgram ? selectedProgram.title : '-'}</strong></div>
                          <div><span>Jadwal</span><strong>{formatDate(form.preferredDate)} &middot; {form.preferredTime} WIB</strong></div>
                          <div><span>Peserta</span><strong>{participantCount} anak</strong></div>
                          <div><span>Guru pendamping</span><strong>{companionIds.length ? (session.teachers || []).filter((t) => companionIds.includes(t.id)).map((t) => t.name).join(', ') : 'Belum dipilih'}</strong></div>
                        </div>
                        <div className="field" style={{ marginTop: 14 }}>
                          <span className="label">Siapa yang membayar?</span>
                          <div className="sv-scheme-grid">
                            <button
                              type="button"
                              className={`sv-scheme-card ${!parentPays ? 'is-selected' : ''}`}
                              onClick={() => setForm({ ...form, payer: 'sekolah' })}
                            >
                              <strong>Sekolah membayar</strong>
                              <small>Satu invoice untuk sekolah ({money(subtotal)} + biaya admin), bisa lunas atau DP 50%.</small>
                            </button>
                            <button
                              type="button"
                              className={`sv-scheme-card ${parentPays ? 'is-selected' : ''}`}
                              onClick={() => setForm({ ...form, payer: 'orang_tua' })}
                            >
                              <strong>Iuran orang tua per anak</strong>
                              <small>Dibayar orang tua per anak.</small>
                            </button>
                          </div>
                        </div>

                        {parentPays ? (
                          <div className="alert alert-info" style={{ marginTop: 12 }}>
                            Setelah diajukan, tagihan iuran {money(pricePerChild)} muncul otomatis di Portal Orang Tua untuk
                            {` ${participantCount} `}anak terpilih. Admin Kidversa memverifikasi setiap pembayaran, dan Anda bisa memantau
                            berapa anak yang sudah lunas di halaman Pembayaran &amp; invoice.
                          </div>
                        ) : null}

                        {!parentPays ? (
                          <>
                            <div className="sv-scheme-grid">
                              <button
                                type="button"
                                className={`sv-scheme-card ${form.paymentScheme === 'full' ? 'is-selected' : ''}`}
                                onClick={() => setForm({ ...form, paymentScheme: 'full' })}
                              >
                                <strong>Bayar Lunas Langsung (100%)</strong>
                                <small>Selesaikan 100% biaya di awal ({money(totalAmount)}). Proses administrasi selesai dalam satu tahap.</small>
                              </button>
                              <button
                                type="button"
                                className={`sv-scheme-card ${form.paymentScheme === 'dp' ? 'is-selected' : ''}`}
                                onClick={() => setForm({ ...form, paymentScheme: 'dp' })}
                              >
                                <strong>Uang Muka / DP 50% + Pelunasan H-3</strong>
                                <small>Kunci jadwal &amp; guru pemandu dengan DP 50% ({money(Math.round(totalAmount * 0.5))}). Sisa pelunasan dibayar maks. H-3.</small>
                              </button>
                            </div>

                            <PayMethodPicker methods={paymentMethods} value={form.paymentMethod || (paymentMethods[0] && paymentMethods[0].code) || ''} onChange={(code) => setForm({ ...form, paymentMethod: code })} />
                          </>
                        ) : null}

                        <div style={{ margin: '18px 0' }}>
                          <KidversaAddonPicker context="school_visit" visitDate={form.preferredDate} value={kvSel} onChange={setKvSel} suggestedQty={participantCount || 1} />
                        </div>

                        <div className="sv-checkout-bar">
                          <div className="sv-calc-lines">
                            <div>
                              <span>Tarif Program per Anak</span>
                              <strong>{money(pricePerChild)}</strong>
                            </div>
                            <div>
                              <span>Jumlah Peserta</span>
                              <strong>{participantCount} anak</strong>
                            </div>
                            <div>
                              <span>Subtotal ({participantCount} × {money(pricePerChild)})</span>
                              <strong>{money(subtotal)}</strong>
                            </div>
                            {!parentPays ? (
                              <div>
                                <span>Biaya Admin ({selectedMethod ? selectedMethod.label : '-'})</span>
                                <strong>{money(adminFee)}</strong>
                              </div>
                            ) : null}
                            <div className="sv-calc-total">
                              <span>{parentPays ? 'Total iuran dari semua orang tua' : 'Total Tagihan Keseluruhan'}</span>
                              <strong>{money(totalAmount)}</strong>
                            </div>
                            {form.paymentScheme === 'dp' && !parentPays ? (
                              <>
                                <div>
                                  <span><strong>DP 50% Dibayar Sekarang</strong></span>
                                  <strong style={{ color: 'var(--purple)' }}>{money(dpAmountPreview)}</strong>
                                </div>
                                <div>
                                  <span>Sisa Pelunasan (maks. H-3 pelaksanaan)</span>
                                  <strong>{money(remainingPreview)}</strong>
                                </div>
                              </>
                            ) : null}
                          </div>
                          <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={busy || selectedIds.length === 0 || children.length === 0 || Boolean(selectedDateIssue)}
                          >
                            {busy ? 'Mengirim pengajuan...' : parentPays ? 'Ajukan & kirim tagihan ke orang tua' : 'Ajukan & terbitkan invoice'}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {stepError ? <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{stepError}</div> : null}
                    <div className="sv-step-nav">
                      {formStep > 1 ? (
                        <button type="button" className="btn btn-ghost" onClick={() => goStep(formStep - 1)}>Kembali</button>
                      ) : <span />}
                      {formStep < 4 ? (
                        <button type="button" className="btn btn-primary" onClick={() => goStep(formStep + 1)}>
                          Lanjut ke langkah {formStep + 1}
                        </button>
                      ) : null}
                    </div>
                  </form>
                </div>
              )}
            </section>
          </>) : null}
        </div>

        {mainTab === 'invoice' && !activeInvoice ? (
          <section className="card sv-empty-tab no-print">
            <h2 className="card-title">Belum ada tagihan</h2>
            <div style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-primary" onClick={() => openTab('program')}>Pesan School Visit</button>
            </div>
          </section>
        ) : null}

        {/* 3. INVOICE RESMI (Siap Cetak A4 & Unduh PDF) */}
        {mainTab === 'invoice' && activeInvoice ? (
          <section className="card invoice-sheet sv-invoice-page" ref={invoiceRef}>
            {/* Progress Alur Pengajuan */}
            <div className="sv-flow-steps no-print">
              <div className="sv-flow-step is-done">
                <span>1</span>
                <strong>Pesan</strong>
              </div>
              <div className={`sv-flow-step ${['paid', 'waived'].includes(activeInvoice.paymentStatus) ? 'is-done' : activeInvoice.paymentStatus === 'waiting_verification' ? 'is-active' : 'is-active'}`}>
                <span>2</span>
                <strong>Bayar</strong>
              </div>
              <div className={`sv-flow-step ${['approved', 'completed'].includes(activeInvoice.status) ? 'is-done' : ''}`}>
                <span>3</span>
                <strong>Diverifikasi</strong>
              </div>
              <div className={`sv-flow-step ${activeInvoice.status === 'completed' ? 'is-done' : ''}`}>
                <span>4</span>
                <strong>Kunjungan</strong>
              </div>
            </div>

            <div className="sv-inv-band">
              <img src={logoPutih} alt="Kidversa" className="sv-inv-logo" />
              <div className="sv-inv-band-right">
                <strong>INVOICE PEMBAYARAN</strong>
                <span>{activeInvoice.invoiceNumber || activeInvoice.paymentCode}</span>
                {activeInvoice.letterNumber ? <small>No. surat {activeInvoice.letterNumber}</small> : null}
              </div>
            </div>
            <div className="sv-inv-sub">
              <div className="sv-inv-sub-text">
                <strong>{activeInvoice.program ? activeInvoice.program.title : 'School Visit'}</strong>
                <span>Total {money(activeInvoice.price)}</span>
              </div>
              <div className="sv-inv-sub-actions">
                <span className={`chip ${paymentTone(activeInvoice)}`}>{paymentLabel(activeInvoice)}</span>
                <span className={`chip ${statusTone(activeInvoice)}`}>{statusLabel(activeInvoice)}</span>
                <a
                  className="btn btn-ghost btn-sm no-print"
                  href={api.schoolVisitInvoicePdfUrl(activeInvoice.requestCode, activeInvoice.invoiceToken)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Unduh PDF
                </a>
              </div>
            </div>
            {canUse ? (
              <div className="no-print" style={{ marginTop: 12 }}>
                <WaInvoiceStatus request={activeInvoice} send={() => api.schoolVisitSendWhatsApp(activeInvoice.requestCode)} onUpdated={setActiveInvoice} />
              </div>
            ) : null}

            {activeInvoice.paymentStatus === 'rejected' && activeInvoice.rejectionReason ? (
              <div className="alert alert-error" style={{ marginTop: 12 }}>
                <strong>Ditolak:</strong> {activeInvoice.rejectionReason}. Unggah ulang bukti di bawah.
              </div>
            ) : null}

            {activeInvoice.paymentStatus === 'waiting_verification' ? (
              <div className="alert alert-info" style={{ marginTop: 12 }}>
                Bukti pembayaran diterima. Menunggu pemeriksaan Admin Kidversa.
              </div>
            ) : null}

            {activeInvoice.paymentStatus === 'dp_paid' ? (
              <div className="alert alert-info" style={{ marginTop: 12 }}>
                <strong>DP diterima.</strong> Lunasi sisa <strong>{money(activeInvoice.remainingAmount)}</strong> paling lambat H-3.
              </div>
            ) : null}

            {['paid', 'waived'].includes(activeInvoice.paymentStatus) ? (
              <div className="alert alert-ok" style={{ marginTop: 12 }}>
                <strong>{activeInvoice.paymentStatus === 'waived' ? 'Gratis.' : 'Lunas.'}</strong>{' '}
                {activeInvoice.scheduledDate
                  ? `Kunjungan ${formatDate(activeInvoice.scheduledDate)} pukul ${activeInvoice.scheduledTime || '-'}${activeInvoice.assignedTeacher?.name ? ` bersama ${activeInvoice.assignedTeacher.name}` : ''}.`
                  : 'Jadwal sedang disiapkan.'}
              </div>
            ) : null}

            <details className="sv-inv-details">
              <summary>Rincian invoice</summary>
            <div className="invoice-parties">
              <div>
                <span className="inv-label">Ditagihkan Kepada</span>
                <strong>{activeInvoice.schoolName}</strong>
                <p>{activeInvoice.schoolAddress || activeInvoice.city || '-'}</p>
                {activeInvoice.schoolLatitude != null ? (
                  <p>
                    Koordinat: {Number(activeInvoice.schoolLatitude).toFixed(6)}, {Number(activeInvoice.schoolLongitude).toFixed(6)}
                    {' '}({formatDms(activeInvoice.schoolLatitude, activeInvoice.schoolLongitude)})
                  </p>
                ) : null}
                <p>PIC: {activeInvoice.picName} • {activeInvoice.picPhone || '-'}</p>
                <p>Jadwal Pilihan: {formatDate(activeInvoice.scheduledDate || activeInvoice.preferredDate)} ({activeInvoice.scheduledTime || activeInvoice.preferredTime || '-'})</p>
                {(activeInvoice.companionTeachers || []).length > 0 ? (
                  <p>Guru pendamping: {activeInvoice.companionTeachers.map((t) => t.name).join(', ')}</p>
                ) : null}
                {(activeInvoice.facilityNeeds || []).length > 0 ? (
                  <p>Disiapkan sekolah: {activeInvoice.facilityNeeds.map((f) => f.label).join(', ')}</p>
                ) : null}
              </div>
              <div>
                <span className="inv-label">Penerima Pembayaran</span>
                <strong>PT Kidversa Edukasi Nusantara</strong>
                <p>Metode: {activeInvoice.paymentChannelLabel || 'Transfer Bank Resmi'}</p>
                <p>No. Tujuan / VA: <strong>{activeInvoice.paymentTarget || 'Rekening Resmi Kidversa'}</strong></p>
                {activeInvoice.assignedTeacher ? (
                  <p>Guru Pemandu: <strong>{activeInvoice.assignedTeacher.name}</strong></p>
                ) : null}
              </div>
            </div>

            {/* Tabel Rincian Biaya Per Anak */}
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Program Kidversa School Visit</th>
                    <th style={{ textAlign: 'center' }}>Jumlah Peserta</th>
                    <th style={{ textAlign: 'right' }}>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{activeInvoice.program ? `${activeInvoice.program.code}: ${activeInvoice.program.title}` : '-'}</strong>
                      <div className="vm-muted">Durasi {activeInvoice.program?.durationMinutes || 90} menit • Tim Kidversa datang ke sekolah</div>
                    </td>
                    <td style={{ textAlign: 'center' }}><strong>{activeInvoice.participants} anak</strong></td>
                    <td style={{ textAlign: 'right' }}>{money(activeInvoice.subtotal || activeInvoice.price)}</td>
                  </tr>
                  <tr>
                    <td colSpan={2}>Biaya Administrasi ({activeInvoice.paymentChannelLabel || 'Transfer'})</td>
                    <td style={{ textAlign: 'right' }}>{money(activeInvoice.adminFee || 0)}</td>
                  </tr>
                  <tr className="invoice-total-row">
                    <td colSpan={2}>
                      <strong>Total Tagihan Program</strong>
                      <span className="vm-muted" style={{ marginLeft: 8 }}>
                        ({activeInvoice.paymentScheme === 'dp' ? 'Skema DP 50% + Pelunasan' : 'Skema Lunas 100%'})
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}><strong>{money(activeInvoice.price)}</strong></td>
                  </tr>
                  {activeInvoice.paymentScheme === 'dp' ? (
                    <>
                      <tr>
                        <td colSpan={2}>Total Sudah Diverifikasi (DP 50%)</td>
                        <td style={{ textAlign: 'right' }}><strong>{money(activeInvoice.paidAmount || 0)}</strong></td>
                      </tr>
                      <tr>
                        <td colSpan={2}>
                          <strong>
                            {activeInvoice.paymentStatus === 'paid'
                              ? 'Sisa Tagihan'
                              : activeInvoice.paymentStage === 'settlement'
                                ? 'Tagihan Tahap Pelunasan (Sisa 50%)'
                                : 'Tagihan Tahap 1 (DP 50% Dibayar Sekarang)'}
                          </strong>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong style={{ color: 'var(--purple)' }}>{money(activeInvoice.dueNowAmount ?? 0)}</strong>
                        </td>
                      </tr>
                    </>
                  ) : null}
                </tbody>
              </table>
            </div>

            {/* Tabel Kegiatan, Hak Anak & Daftar Peserta */}
            {activeInvoice.program && (activeInvoice.program.benefits || []).length > 0 ? (
              <BenefitsList benefits={activeInvoice.program.benefits} />
            ) : null}

            {activeInvoice.program && (activeInvoice.program.activities || []).length > 0 ? (
              <div style={{ marginTop: 16 }}>
                <div className="sv-table-caption">
                  Tabel Susunan Kegiatan Program (Total {activeInvoice.program.durationMinutes || 90} menit otomatis)
                </div>
                <ActivityTable
                  activities={activeInvoice.program.activities}
                  totalMinutes={activeInvoice.program.durationMinutes}
                />
              </div>
            ) : null}

            {(activeInvoice.children || []).length > 0 ? (
              <div style={{ marginTop: 16 }}>
                <div className="sv-table-caption">Daftar Peserta Anak ({activeInvoice.children.length} siswa)</div>
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th style={{ width: 42 }}>No</th>
                        <th>Nama Anak</th>
                        <th>Kelas</th>
                        <th>L/P</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeInvoice.children.map((child, idx) => (
                        <tr key={child.id}>
                          <td>{idx + 1}</td>
                          <td><strong>{child.name}</strong></td>
                          <td>{child.className}</td>
                          <td>{child.gender === 'P' ? 'Perempuan' : 'Laki-laki'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            </details>

            {activeInvoice.payer === 'orang_tua' && activeInvoice.parentCollection ? (
              <div className="sv-parent-collect no-print">
                <h3 className="card-title" style={{ fontSize: '0.92rem' }}>Iuran orang tua</h3>
                <p className="card-desc">
                  Bagikan kode akses anak ke orang tua.
                </p>
                <div className="sv-collect-bar" aria-hidden="true">
                  <span style={{ width: `${activeInvoice.parentCollection.totalChildren ? Math.round((activeInvoice.parentCollection.paidChildren / activeInvoice.parentCollection.totalChildren) * 100) : 0}%` }} />
                </div>
                <div className="sv-review" style={{ marginTop: 10 }}>
                  <div><span>Sudah lunas</span><strong>{activeInvoice.parentCollection.paidChildren} dari {activeInvoice.parentCollection.totalChildren} anak</strong></div>
                  <div><span>Menunggu verifikasi</span><strong>{activeInvoice.parentCollection.waitingVerification} pembayaran</strong></div>
                  <div><span>Terkumpul</span><strong>{money(activeInvoice.parentCollection.paidAmount)}</strong></div>
                  <div><span>Target</span><strong>{money(activeInvoice.parentCollection.expectedAmount)}</strong></div>
                </div>
              </div>
            ) : null}

            {activeInvoice.payer !== 'orang_tua' && ['unpaid', 'rejected', 'dp_paid'].includes(activeInvoice.paymentStatus) ? (
              <button type="button" className="btn btn-primary no-print" style={{ marginTop: 12 }} onClick={() => openPay()}>
                Bayar {money(activeInvoice.dueNowAmount ?? activeInvoice.price)}
              </button>
            ) : null}

            {/* Ringkasan bukti & jejak audit penghapusan otomatis */}
            {activeInvoice.paymentStatus !== 'unpaid' && (activeInvoice.proofReference || activeInvoice.proofImage || activeInvoice.proofPurgedAt) ? (
              <div className="invoice-proof-summary">
                <div>
                  <span className="inv-label">Bukti pembayaran</span>
                  <div>Referensi: <strong>{activeInvoice.proofReference || '-'}</strong></div>
                  <div>Tanggal: <strong>{activeInvoice.transferDate || '-'}</strong> • Nominal Dilaporkan: <strong>{money(activeInvoice.paidAmountReported || activeInvoice.dueNowAmount || activeInvoice.price)}</strong></div>
                  {activeInvoice.proofNote ? <div>Catatan: {activeInvoice.proofNote}</div> : null}
                  {activeInvoice.proofPurgedAt ? (
                    <div className="sv-audit-inline" style={{ marginTop: 6 }}>
                      Sudah diperiksa Admin.
                    </div>
                  ) : null}
                </div>
                {activeInvoice.proofImage ? (
                  <img src={activeInvoice.proofImage} alt="Bukti pembayaran" className="invoice-proof-thumb" />
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {/* 4. Riwayat pesanan (status diperbarui otomatis) */}
        {mainTab === 'history' ? (
          <div className="no-print">
            {canUse && schoolRequests.length > 0 ? (
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2 className="card-title">Riwayat pesanan</h2>
                  </div>
                  <span className="chip">{schoolRequests.length} pengajuan</span>
                </div>
                <ul className="sv-hist">
                  {schoolRequests.map((req) => (
                    <li key={req.id} className="sv-hist-item">
                      <div className="sv-hist-top">
                        <strong>{req.program ? req.program.title : '-'}</strong>
                        <span className={`chip ${statusTone(req)}`}>{statusLabel(req)}</span>
                      </div>
                      <div className="vm-muted">{req.invoiceNumber} · {req.participants} anak · {money(req.price)}</div>
                      <div><span className={`chip ${paymentTone(req)}`}>{paymentLabel(req)}</span></div>
                      <div className="sv-hist-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setActiveInvoice(req);
                            openTab('invoice');
                          }}
                        >
                          Buka tagihan
                        </button>
                        <a
                          className="btn btn-ghost btn-sm"
                          href={api.schoolVisitInvoicePdfUrl(req.requestCode, req.invoiceToken)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          PDF
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {!canUse && session ? (
              <section className="card sv-empty-tab">
                <h2 className="card-title">Masuk untuk melihat pesanan</h2>
                <a className="btn btn-primary" href="/masuk?next=%2Fschool-visit%3Ftab%3Dhistory" style={{ marginTop: 10 }}>Masuk</a>
              </section>
            ) : null}
            {canUse && schoolRequests.length === 0 ? (
              <section className="card sv-empty-tab">
                <h2 className="card-title">Belum ada pesanan</h2>
              </section>
            ) : null}
          </div>
        ) : null}
      </main>

      {showAddChild ? (
        <div className="sv-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAddChild(false); }}>
          <div className="sv-modal" role="dialog" aria-modal="true" aria-labelledby="sv-add-title">
            <div className="sv-modal-head">
              <div>
                <h2 id="sv-add-title">Tambah anak baru</h2>
                <p>Anak langsung terpilih sebagai peserta.</p>
              </div>
              <button type="button" className="sv-modal-close" aria-label="Tutup" onClick={() => setShowAddChild(false)}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <form onSubmit={handleAddChild}>
              {addChildError ? <div className="alert alert-error" role="alert">{addChildError}</div> : null}
              <div className="field">
                <label className="label" htmlFor="ac-name">Nama lengkap anak *</label>
                <input id="ac-name" className="input" required autoFocus value={newChild.name} onChange={(e) => setNewChild({ ...newChild, name: e.target.value })} />
              </div>
              <div className="form-grid">
                <div className="field">
                  <span className="label" id="ac-gender">Jenis kelamin *</span>
                  <div className="auth-segment" role="radiogroup" aria-labelledby="ac-gender">
                    {[{ v: 'L', l: 'Laki-laki' }, { v: 'P', l: 'Perempuan' }].map((g) => (
                      <button
                        key={g.v}
                        type="button"
                        role="radio"
                        aria-checked={newChild.gender === g.v}
                        className={newChild.gender === g.v ? 'is-active' : ''}
                        onClick={() => setNewChild({ ...newChild, gender: g.v })}
                      >
                        {g.l}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="ac-class">Kelas *</label>
                  {session && session.assignedClass ? (
                    <input id="ac-class" className="input" value={session.assignedClass} readOnly />
                  ) : (
                    <select id="ac-class" className="select" required value={newChild.className} onChange={(e) => setNewChild({ ...newChild, className: e.target.value })}>
                      <option value="">Pilih kelas</option>
                      {((session && session.classes) || []).map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  )}
                  {session && (session.classes || []).length === 0 ? (
                    <p className="hint">Belum ada kelas. Kepala sekolah perlu membuat kelas di dashboard sekolah.</p>
                  ) : null}
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="ac-status">Status masuk</label>
                  <select id="ac-status" className="select" value={newChild.entryStatus} onChange={(e) => setNewChild({ ...newChild, entryStatus: e.target.value })}>
                    <option value="aktif">Siswa aktif</option>
                    <option value="baru">Siswa baru</option>
                    <option value="pindahan">Pindahan</option>
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="ac-nisn">NISN (opsional)</label>
                  <input id="ac-nisn" className="input" inputMode="numeric" value={newChild.nisn} onChange={(e) => setNewChild({ ...newChild, nisn: e.target.value })} />
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="ac-parent">Nama orang tua (opsional)</label>
                  <input id="ac-parent" className="input" value={newChild.parentName} onChange={(e) => setNewChild({ ...newChild, parentName: e.target.value })} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="ac-phone">WhatsApp orang tua (opsional)</label>
                  <input id="ac-phone" className="input" inputMode="tel" placeholder="08xxxxxxxxxx" value={newChild.parentPhone} onChange={(e) => setNewChild({ ...newChild, parentPhone: e.target.value })} />
                </div>
              </div>
              <div className="sv-modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setShowAddChild(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={addingChild}>
                  {addingChild ? 'Menyimpan...' : 'Simpan & pilih sebagai peserta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

    </>
  );
}
