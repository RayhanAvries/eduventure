import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api/client.js';
import ChildGroupPicker from '../common/ChildGroupPicker.jsx';
import useAutoLocation from './useAutoLocation.js';
import KidversaAddonPicker, { placeKidversaAddonOrder } from '../store/KidversaAddonPicker.jsx';
import PaymentProofPanel from './PaymentProofPanel.jsx';
import WaInvoiceStatus from './WaInvoiceStatus.jsx';

/**
 * SchoolVisitWizard - halaman 2 sampai 4 pemesanan Kidversa School Visit.
 *   2. Data   : penyelenggara, jadwal, data anak/peserta (+ Excel ekspor/impor)
 *   3. Produk : add-on Toko Kidversa (selalu dibayar lunas, tanpa DP)
 *   4. Bayar  : DP 50% atau lunas, lalu form bukti DP / pelunasan terpisah
 * Mode 'school' memakai data anak sekolah; mode 'user' untuk komunitas,
 * lembaga, keluarga, dll. (peserta diisi manual).
 */

const ORG_TYPES = [
  { code: 'komunitas', label: 'Komunitas' },
  { code: 'sekolah', label: 'Sekolah / madrasah' },
  { code: 'tpa', label: 'TPA / PAUD / bimbel' },
  { code: 'lembaga', label: 'Lembaga / perusahaan' },
  { code: 'keluarga', label: 'Keluarga / arisan' },
  { code: 'lainnya', label: 'Lainnya' },
];
const EMPTY_ROW = { fullName: '', gender: '', age: '' };

function money(v) {
  return `Rp ${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
}

function longDate(iso) {
  if (!iso) return '-';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function rowProblems(rows) {
  const out = [];
  rows.forEach((p, i) => {
    if (String(p.fullName || '').trim().length < 2) out.push(`Peserta ${i + 1}: isi nama.`);
    else if (!['L', 'P'].includes(p.gender)) out.push(`Peserta ${i + 1}: pilih jenis kelamin.`);
    else if (p.age === '' || !Number.isInteger(Number(p.age)) || Number(p.age) < 0 || Number(p.age) > 120) out.push(`Peserta ${i + 1}: isi umur.`);
  });
  return out;
}

/** Ruang & fasilitas yang diminta Kidversa; guru mencentang yang tersedia. */
export function FacilityChecklist({ options, value, onChange }) {
  const toggle = (code) => onChange(value.includes(code) ? value.filter((x) => x !== code) : [...value, code]);
  return (
    <div className="sv-facility">
      <span className="label">Fasilitas yang tersedia di sekolah</span>
      <div className="sv-check-list">
        {options.map((f) => (
          <label key={f.code} className={`sv-check ${value.includes(f.code) ? 'is-on' : ''}`}>
            <input type="checkbox" checked={value.includes(f.code)} onChange={() => toggle(f.code)} />
            <span>
              {f.label}
              {f.note ? <small>{f.note}</small> : null}
            </span>
          </label>
        ))}
      </div>
      <small className="vm-muted">{value.length} dari {options.length} tersedia</small>
    </div>
  );
}

/** Pilihan rekening bank / QRIS resmi Kidversa. */
export function PayMethodPicker({ methods, value, onChange }) {
  return (
    <div className="sv-paymethods" role="radiogroup" aria-label="Rekening atau QRIS">
      {methods.map((m) => (
        <button
          key={m.code}
          type="button"
          role="radio"
          aria-checked={value === m.code}
          className={`sv-paymethod ${value === m.code ? 'is-on' : ''}`}
          onClick={() => onChange(m.code)}
        >
          <span className="sv-paymethod-kind">{m.isQris ? 'QRIS' : 'Transfer bank'}</span>
          <strong>{m.isQris ? (m.label || 'QRIS') : (m.bankName || m.label)}</strong>
          {m.isQris
            ? <small>{m.merchantName || 'Pindai kode QR dari aplikasi bank / e-wallet'}</small>
            : <small>No. rek {m.accountNumber || '-'} a.n. {m.accountHolder}</small>}
          {m.adminFee ? <small>Biaya admin {new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(m.adminFee)}</small> : null}
        </button>
      ))}
    </div>
  );
}

export default function SchoolVisitWizard({
  page, setPage, programs, programId, onProgramChange, session, schedule, availability, paymentMethods, onCreated,
}) {
  const isSchool = Boolean(session && session.authenticated);
  const [mode, setMode] = useState(isSchool ? 'school' : 'user');
  const school = session && session.school;
  const user = (session && (session.user || session.teacher)) || {};
  const program = programs.find((p) => String(p.id) === String(programId)) || programs[0] || null;

  // --- halaman 2: data
  const [org, setOrg] = useState({ type: 'komunitas', name: '', address: '', city: user.city || '' });
  // Lokasi otomatis dari alamat (tanpa pin peta).
  const schoolPoint = school && school.latitude != null ? { lat: school.latitude, lng: school.longitude } : null;
  const autoLoc = useAutoLocation(
    mode === 'school' ? (school && school.address) || (school && school.name) || '' : (org.address || org.name),
    mode === 'school' ? (school && school.city) || '' : org.city,
    { enabled: mode === 'user' || !schoolPoint },
  );
  const point = mode === 'school' && schoolPoint ? schoolPoint : autoLoc.point;
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [children, setChildren] = useState((session && session.children) || []);
  const [selectedIds, setSelectedIds] = useState([]);
  const [rows, setRows] = useState([{ ...EMPTY_ROW }]);
  const [companionIds, setCompanionIds] = useState([]);
  const [facility, setFacility] = useState([]);
  const [pic, setPic] = useState({
    name: (session && session.headmaster && session.headmaster.name) || user.name || '',
    phone: user.phone || (school && school.phone) || '',
    email: user.email || (school && school.email) || '',
  });
  const [notes, setNotes] = useState('');
  const [excelBusy, setExcelBusy] = useState('');
  const [excelMsg, setExcelMsg] = useState(null);
  const fileRef = useRef(null);

  // --- halaman 3 & 4
  const [addons, setAddons] = useState({});
  const [addonItems, setAddonItems] = useState([]);
  const [payer, setPayer] = useState('sekolah');
  const [scheme, setScheme] = useState('dp');
  const [method, setMethod] = useState('');
  const [created, setCreated] = useState(null);
  const [addonOrder, setAddonOrder] = useState(null);
  const [addonError, setAddonError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const slots = (schedule && schedule.timeSlots) || [];
  const openDates = (availability || []).filter((a) => a.available);
  useEffect(() => { if (!time && slots.length) setTime(slots[0]); }, [slots, time]);
  useEffect(() => { if (!method && paymentMethods.length) setMethod(paymentMethods[0].code); }, [paymentMethods, method]);
  useEffect(() => { setChildren((session && session.children) || []); }, [session]);
  useEffect(() => {
    api.storeAddons('school_visit').then((d) => setAddonItems(d.items || [])).catch(() => setAddonItems([]));
  }, []);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }, [page]);

  const count = mode === 'school' ? selectedIds.length : rows.length;
  const price = program ? Number(program.pricePerChild ?? program.price) || 0 : 0;
  const pm = paymentMethods.find((m) => m.code === method) || null;
  const adminFee = mode === 'school' && payer === 'orang_tua' ? 0 : (pm ? Number(pm.adminFee) || 0 : 0);
  const subtotal = price * count;
  const total = subtotal + adminFee;
  const dpNow = Math.round(total * 0.5);
  const addonTotal = addonItems.reduce((s, i) => s + (Number(addons[i.id]) || 0) * (i.discountPct ? i.memberPrice : i.price), 0);
  const maxP = program ? program.maxParticipants : 100;

  const dateIssue = useMemo(() => {
    if (!date) return null;
    const match = (availability || []).find((a) => a.date === date);
    if (match && !match.available) return match.reason || 'Tanggal tidak tersedia.';
    if (schedule) {
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (!(schedule.openDays || []).includes(dow)) return 'Hari ini layanan tutup.';
      if ((schedule.closedDates || []).includes(date)) return 'Tanggal ini libur layanan.';
    }
    return null;
  }, [date, availability, schedule]);

  function setCount(n) {
    const next = Math.max(1, Math.min(maxP, n));
    setRows((prev) => (next > prev.length ? [...prev, ...Array.from({ length: next - prev.length }, () => ({ ...EMPTY_ROW }))] : prev.slice(0, next)));
  }

  function validatePage2() {
    if (!program) return 'Pilih topik di halaman 1.';
    if (mode === 'user') {
      if (org.name.trim().length < 3) return 'Isi nama komunitas / lembaga.';
      if (org.address.trim().length < 5 || org.city.trim().length < 2) return 'Isi alamat lengkap dan kota lokasi kegiatan.';
    }
    if (!date) return 'Pilih tanggal kunjungan.';
    if (dateIssue) return dateIssue;
    if (!time) return 'Pilih jam mulai.';
    if (mode === 'school') {
      if (!selectedIds.length) return 'Pilih minimal satu anak peserta.';
      if (selectedIds.length > maxP) return `Maksimal ${maxP} anak untuk topik ini.`;
    } else {
      const p = rowProblems(rows);
      if (p.length) return p.slice(0, 2).join(' ');
    }
    if (String(pic.phone).replace(/\D/g, '').length < 8) return 'Isi nomor WhatsApp penanggung jawab (minimal 8 digit).';
    return null;
  }

  function next() {
    setError(null);
    if (page === 2) {
      const problem = validatePage2();
      if (problem) { setError(problem); return; }
    }
    setPage(page + 1);
  }

  async function exportExcel() {
    setExcelBusy('export');
    setExcelMsg(null);
    try {
      const data = mode === 'school'
        ? children.map((c) => ({ name: c.name, gender: c.gender, className: c.className, nisn: c.nisn, join: selectedIds.includes(c.id) }))
        : rows.filter((r) => r.fullName.trim()).map((r) => ({ fullName: r.fullName, gender: r.gender, age: r.age }));
      await api.schoolVisitExcelExport(mode, data);
    } catch (err) {
      setExcelMsg({ tone: 'error', text: err.message });
    } finally {
      setExcelBusy('');
    }
  }

  async function templateExcel() {
    setExcelBusy('template');
    try { await api.schoolVisitExcelExport(mode, []); } catch (err) { setExcelMsg({ tone: 'error', text: err.message }); } finally { setExcelBusy(''); }
  }

  async function importExcel(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setExcelBusy('import');
    setExcelMsg(null);
    try {
      const res = await api.schoolVisitExcelImport(file, mode);
      if (mode === 'school') {
        setChildren(res.children || []);
        setSelectedIds(res.selectedIds || []);
      } else {
        const list = (res.participants || []).slice(0, maxP);
        if (list.length) setRows(list);
      }
      const extra = (res.problems || []).length ? ` Catatan: ${res.problems.slice(0, 3).join(' ')}` : '';
      setExcelMsg({ tone: (res.problems || []).length ? 'warn' : 'ok', text: `${res.message}${extra}` });
    } catch (err) {
      setExcelMsg({ tone: 'error', text: err.message });
    } finally {
      setExcelBusy('');
    }
  }

  async function createOrder() {
    setError(null);
    const problem = validatePage2();
    if (problem) { setError(problem); setPage(2); return; }
    setBusy(true);
    try {
      let res;
      if (mode === 'school') {
        res = await api.schoolVisitCreateRequest({
          program_id: program.id,
          child_ids: selectedIds,
          preferred_date: date,
          preferred_time: time,
          payment_scheme: payer === 'orang_tua' ? 'full' : scheme,
          payer,
          payment_method: method,
          pic_name: pic.name,
          pic_phone: pic.phone,
          pic_email: pic.email,
          notes,
          companion_teacher_ids: companionIds,
          facility_needs: facility,
          school_latitude: point ? point.lat : null,
          school_longitude: point ? point.lng : null,
        });
      } else {
        res = await api.schoolVisitCreateBooking({
          programId: program.id,
          organizerType: org.type,
          organizerName: org.name.trim(),
          address: org.address.trim(),
          city: org.city.trim(),
          latitude: point ? point.lat : null,
          longitude: point ? point.lng : null,
          preferredDate: date,
          preferredTime: time,
          participants: rows.map((r) => ({ fullName: r.fullName.trim(), gender: r.gender, age: Number(r.age) })),
          picName: pic.name,
          picPhone: pic.phone,
          picEmail: pic.email,
          paymentScheme: scheme,
          paymentMethod: method,
          notes,
        });
      }
      setCreated(res.request);
      if (addonTotal > 0) {
        try {
          const order = await placeKidversaAddonOrder({
            context: 'school_visit',
            selection: addons,
            label: `School Visit ${res.request.schoolName} (${res.request.requestCode})`,
            ref: res.request.requestCode,
            date,
            recipientName: pic.name,
            recipientPhone: pic.phone,
          });
          setAddonOrder(order);
        } catch (err) {
          setAddonError(err.message);
        }
      }
      onCreated(res.request, res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const facilityOptions = (session && session.facilityOptions) || [];
  const teacherOptions = (session && session.teachers) || [];

  return (
    <div className="svw">
      {page === 2 ? (
        <div className="svw-page">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderRadius: 12, background: '#faf5ff', border: '1px solid #e9d5ff' }}>
            <div>
              <strong>{program ? program.title : '-'}</strong>
              <span className="vm-muted"> · {program ? `${program.durationMinutes} menit` : ''}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPage(1)}>Ganti</button>
          </div>

          {isSchool ? (
            <div className="tk-mode" role="tablist" aria-label="Pihak penyelenggara">
              <button type="button" role="tab" aria-selected={mode === 'school'} className={mode === 'school' ? 'is-on' : ''} onClick={() => setMode('school')}>Sekolah saya</button>
              <button type="button" role="tab" aria-selected={mode === 'user'} className={mode === 'user' ? 'is-on' : ''} onClick={() => setMode('user')}>Komunitas / lainnya</button>
            </div>
          ) : null}

          <section className="card">
            <div className="tk-step"><span>1</span><h2 className="card-title">Lokasi &amp; kontak</h2></div>
            {mode === 'school' ? (
              <div style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid var(--line)', marginBottom: 12 }}>
                <strong>{school ? school.name : '-'}</strong>
                <div className="vm-muted" style={{ fontSize: 13 }}>{[school && school.address, school && school.city].filter(Boolean).join(', ') || 'Alamat sekolah belum diisi'}</div>
              </div>
            ) : (
              <>
                <div className="ub-types" role="radiogroup" aria-label="Jenis penyelenggara">
                  {((session && session.organizerTypes) || ORG_TYPES).map((t) => (
                    <button key={t.code} type="button" role="radio" aria-checked={org.type === t.code} className={org.type === t.code ? 'is-on' : ''} onClick={() => setOrg({ ...org, type: t.code })}>{t.label}</button>
                  ))}
                </div>
                <div className="ub-grid">
                  <label className="field ub-wide"><span className="label">Nama komunitas / lembaga *</span><input className="input" value={org.name} placeholder="Contoh: Komunitas Ayah Bunda Ceria" onChange={(e) => setOrg({ ...org, name: e.target.value })} /></label>
                  <label className="field ub-wide"><span className="label">Alamat lokasi kedatangan tim Kidversa *</span><input className="input" value={org.address} placeholder="Nama jalan, nomor, RT/RW, kelurahan" onChange={(e) => setOrg({ ...org, address: e.target.value })} /></label>
                  <label className="field"><span className="label">Kota / kabupaten *</span><input className="input" value={org.city} onChange={(e) => setOrg({ ...org, city: e.target.value })} /></label>
                </div>
              </>
            )}
            <div className="ub-grid">
              <label className="field"><span className="label">Penanggung jawab</span><input className="input" value={pic.name} onChange={(e) => setPic({ ...pic, name: e.target.value })} /></label>
              <label className="field"><span className="label">Nomor WhatsApp *</span><input className="input" inputMode="tel" placeholder="08xxxxxxxxxx" value={pic.phone} onChange={(e) => setPic({ ...pic, phone: e.target.value })} /></label>
              <label className="field"><span className="label">Email (opsional)</span><input className="input" type="email" value={pic.email} onChange={(e) => setPic({ ...pic, email: e.target.value })} /></label>
            </div>
            {!(mode === 'school' && schoolPoint) && ['searching', 'approx', 'notfound'].includes(autoLoc.status) ? (
            <div className={`svw-loc is-${autoLoc.status}`} role="status">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z" /></svg>
              <span>
                {autoLoc.status === 'searching' ? 'Mencari lokasi...'
                  : autoLoc.status === 'approx' ? 'Lengkapi alamat agar tim mudah menemukan lokasi.'
                    : 'Lokasi belum ditemukan. Periksa alamat dan kota.'}
              </span>
            </div>
            ) : null}

            <div className="tk-step tk-step-sub"><span>2</span><h2 className="card-title">Tanggal &amp; jam</h2></div>
            <div className="ub-dates">
              {openDates.slice(0, 10).map((a) => (
                <button key={a.date} type="button" className={date === a.date ? 'is-on' : ''} onClick={() => setDate(a.date)}>
                  <small>{a.dayShort}</small>
                  <strong>{new Date(`${a.date}T00:00:00`).getDate()}</strong>
                  <small>{new Date(`${a.date}T00:00:00`).toLocaleDateString('id-ID', { month: 'short' })}</small>
                </button>
              ))}
              <label className="ub-date-other"><small>Tanggal lain</small><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            </div>
            {date ? <p className={`hint ${dateIssue ? 'ub-bad' : ''}`}>{dateIssue || longDate(date)}</p> : null}
            <div className="tk-sessions" style={{ marginTop: 10 }}>
              {slots.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`tk-session ${time === s ? 'is-on' : ''}`}
                  onClick={() => setTime(s)}
                  aria-pressed={time === s}
                >
                  <strong>{s} WIB</strong>
                </button>
              ))}
            </div>

            <div className="tk-step tk-step-sub">
              <span>3</span>
              <h2 className="card-title">Peserta ({count})</h2>
            </div>
            {mode === 'user' ? (
              <div className="ub-count" style={{ marginBottom: 12 }}>
                <button type="button" aria-label="Kurangi peserta" disabled={count <= 1} onClick={() => setCount(count - 1)}>-</button>
                <input type="number" min="1" max={maxP} value={count} aria-label="Jumlah peserta" onChange={(e) => setCount(parseInt(e.target.value, 10) || 1)} />
                <button type="button" aria-label="Tambah peserta" disabled={count >= maxP} onClick={() => setCount(count + 1)}>+</button>
              </div>
            ) : null}

            <div className="svw-excel">
              <small className="vm-muted">Pakai Excel? Unduh, isi, lalu unggah.</small>
              <div className="svw-excel-actions">
                {mode === 'school' ? (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(excelBusy)} onClick={exportExcel}>{excelBusy === 'export' ? 'Menyiapkan...' : 'Unduh Excel'}</button>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(excelBusy)} onClick={templateExcel}>{excelBusy === 'template' ? 'Menyiapkan...' : 'Unduh Excel'}</button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(excelBusy)} onClick={() => fileRef.current && fileRef.current.click()}>{excelBusy === 'import' ? 'Membaca...' : 'Unggah Excel'}</button>
                <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={importExcel} />
              </div>
            </div>
            {excelMsg ? <p className={`sv-inline-status is-${excelMsg.tone}`} role="status">{excelMsg.text}</p> : null}

            {mode === 'school' ? (
              children.length ? (
                <ChildGroupPicker children={children} selected={selectedIds} onChange={setSelectedIds} />
              ) : (
                <div className="tk-empty">
                  Belum ada data anak. Unggah Excel atau tambahkan di <a href="/anak">Data Anak</a>.
                </div>
              )
            ) : (
              <div className="ub-rows">
                <div className="ub-row ub-row-head"><span>No</span><span>Nama lengkap</span><span>Jenis kelamin</span><span>Umur</span></div>
                {rows.map((r, i) => (
                  <div className="ub-row" key={i}>
                    <span className="ub-no">{i + 1}</span>
                    <input className="input" value={r.fullName} placeholder="Nama peserta" aria-label={`Nama peserta ${i + 1}`} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, fullName: e.target.value } : x)))} />
                    <div className="ub-gender" role="radiogroup" aria-label={`Jenis kelamin peserta ${i + 1}`}>
                      {['L', 'P'].map((g) => (
                        <button key={g} type="button" role="radio" aria-checked={r.gender === g} className={r.gender === g ? 'is-on' : ''} onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, gender: g } : x)))}>{g}</button>
                      ))}
                    </div>
                    <input className="input" type="number" min="0" max="120" value={r.age} placeholder="Umur" aria-label={`Umur peserta ${i + 1}`} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, age: e.target.value } : x)))} />
                  </div>
                ))}
              </div>
            )}

            {mode === 'school' && (teacherOptions.length || facilityOptions.length) ? (
              <div className="svw-extra" style={{ marginTop: 14 }}>
                {teacherOptions.length ? (
                  <div>
                    <span className="label">Guru pendamping</span>
                    <div className="ub-types">
                      {teacherOptions.map((t) => (
                        <button key={t.id} type="button" className={companionIds.includes(t.id) ? 'is-on' : ''} onClick={() => setCompanionIds(companionIds.includes(t.id) ? companionIds.filter((x) => x !== t.id) : [...companionIds, t.id])}>{t.name}</button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {facilityOptions.length ? (
                  <FacilityChecklist options={facilityOptions} value={facility} onChange={setFacility} />
                ) : null}
              </div>
            ) : null}
            <label className="field" style={{ marginTop: 12 }}><span className="label">Catatan (opsional)</span><textarea className="textarea" rows={2} value={notes} placeholder="Mis. kegiatan di aula lantai 2" onChange={(e) => setNotes(e.target.value)} /></label>
          </section>
        </div>
      ) : null}

      {page === 3 ? (
        <div className="svw-page">
          <section className="card">
            <div className="tk-step"><span>3</span><h2 className="card-title">Tambahan (opsional)</h2></div>
            <p className="card-desc">Produk dibawa tim saat datang, tanpa ongkir. Boleh dilewati.</p>
            <KidversaAddonPicker context="school_visit" visitDate={date} value={addons} onChange={setAddons} suggestedQty={Math.max(1, count)} />
            {addonItems.length === 0 ? <div className="tk-empty">Belum ada produk tambahan.</div> : null}
          </section>
        </div>
      ) : null}

      {page === 4 ? (
        <div className="svw-page svw-pay">
          {!created ? (
            <section className="card">
              <div className="tk-step"><span>4</span><h2 className="card-title">Bayar</h2></div>

              <dl className="svw-dl">
                <div><dt>{program ? program.title : '-'}</dt><dd>{date ? `${longDate(date)}, ${time} WIB` : '-'}</dd></div>
                <div><dt>Program untuk {count} anak</dt><dd>{money(subtotal)}</dd></div>
                {adminFee ? <div><dt>Biaya admin</dt><dd>{money(adminFee)}</dd></div> : null}
                <div className="svw-dl-total"><dt>Total</dt><dd>{money(total)}</dd></div>
              </dl>

              {mode === 'school' ? (
                <div className="ub-scheme" style={{ marginTop: 12 }}>
                  <button type="button" className={payer === 'sekolah' ? 'is-on' : ''} onClick={() => setPayer('sekolah')}>Dibayar sekolah</button>
                  <button type="button" className={payer === 'orang_tua' ? 'is-on' : ''} onClick={() => setPayer('orang_tua')}>Iuran orang tua</button>
                </div>
              ) : null}

              {!(mode === 'school' && payer === 'orang_tua') ? (
                <>
                  <div className="svw-scheme" style={{ marginTop: 14 }}>
                    <button type="button" className={scheme === 'full' ? 'is-on' : ''} onClick={() => setScheme('full')}>
                      <strong>Lunas</strong>
                      <span>{money(total)}</span>
                    </button>
                    <button type="button" className={scheme === 'dp' ? 'is-on' : ''} onClick={() => setScheme('dp')}>
                      <strong>DP 50%</strong>
                      <span>{money(dpNow)}</span>
                      <small>Sisa lunas H-3</small>
                    </button>
                  </div>
                  <span className="label" style={{ display: 'block', marginTop: 14 }}>Bayar ke</span>
                  {paymentMethods.length === 0 ? (
                    <div className="alert alert-warn">Rekening dan QRIS belum diatur Admin Kidversa.</div>
                  ) : (
                    <PayMethodPicker methods={paymentMethods} value={method} onChange={setMethod} />
                  )}
                </>
              ) : <p className="hint">Tagihan tiap anak muncul di Portal Orang Tua.</p>}

              {addonTotal > 0 ? (
                <div className="svw-addon-note">
                  <strong>Tambahan: {money(addonTotal)}</strong>
                  <span>Dibayar lunas terpisah.</span>
                </div>
              ) : null}

              <div className="svw-paynow">
                <span>Dibayar sekarang</span>
                <strong>{money((mode === 'school' && payer === 'orang_tua' ? 0 : (scheme === 'dp' ? dpNow : total)) + addonTotal)}</strong>
              </div>
              {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
              <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={createOrder}>{busy ? 'Memproses...' : 'Pesan & bayar'}</button>
            </section>
          ) : (
            <>
              <section className="card">
                <span className="chip chip-ok">Pesanan dibuat</span>
                <h3 className="card-title" style={{ marginTop: 6 }}>{created.invoiceNumber}</h3>
                <div className="sv-auto-invoice">
                  <div>
                    <strong>{created.status === 'submitted' ? 'Pesanan terkirim ke Admin Kidversa' : 'Invoice terkirim otomatis ke WhatsApp'}</strong>
                    <span>{created.letterNumber || ''}</span>
                  </div>
                  <a className="btn btn-ghost btn-sm" href={api.schoolVisitInvoicePdfUrl(created.requestCode, created.invoiceToken)} target="_blank" rel="noreferrer">PDF</a>
                </div>
                {created.status !== 'submitted' ? <WaInvoiceStatus compact request={created} send={() => api.schoolVisitSendWhatsApp(created.requestCode)} /> : null}
                <PaymentProofPanel request={created} onUpdated={(req) => setCreated(req)} />
              </section>
              {addonOrder || addonError ? (
                <section className="card svw-addon-pay">
                  <h3 className="card-title">Bayar tambahan</h3>
                  {addonOrder ? (
                    <>
                      <p className="card-desc">{addonOrder.orderNumber}</p>
                      <a className="btn btn-primary" href={`/toko/pesanan/${encodeURIComponent(addonOrder.orderNumber)}?dari=/school-visit`}>Bayar tambahan</a>
                    </>
                  ) : <div className="alert alert-error">{addonError}</div>}
                </section>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {!(page === 4 && created) ? (
        <div className="svw-nav">
          <button type="button" className="btn btn-ghost" onClick={() => { setError(null); setPage(page - 1); }}>Kembali</button>
          {error && page !== 4 ? <span className="sv-inline-status is-error" role="alert">{error}</span> : <span className="svw-nav-sum">{count} peserta · {money(total)}</span>}
          {page < 4 ? <button type="button" className="btn btn-primary" onClick={next}>{page === 3 ? 'Lanjut bayar' : 'Lanjut'}</button> : <span />}
        </div>
      ) : null}
    </div>
  );
}
