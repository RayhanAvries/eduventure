import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import ChildGroupPicker from '../common/ChildGroupPicker.jsx';

/**
 * SchoolVisitCreateAdmin - Admin Kidversa membuat jadwal School Visit
 * langsung untuk sebuah sekolah, dalam 3 bagian:
 *   1. Sekolah & topik   2. Tanggal, jam & guru pemandu   3. Anak peserta & pembayaran
 * Aturan H-minus dan kuota harian tidak berlaku untuk Admin.
 */

const PAYMENT_OPTIONS = [
  { value: 'unpaid', label: 'Sekolah bayar lewat invoice', hint: 'Invoice terbit; guru ditugaskan setelah sekolah membayar.' },
  { value: 'paid', label: 'Sudah lunas', hint: 'Pembayaran diterima di luar sistem.' },
  { value: 'waived', label: 'Gratis / program khusus', hint: 'Tanpa biaya untuk sekolah.' },
  { value: 'parent_collect', label: 'Iuran orang tua', hint: 'Tiap orang tua membayar bagian anaknya.' },
];

function money(value) {
  return `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const EMPTY = {
  schoolId: '',
  programId: '',
  date: '',
  time: '',
  teacherId: '',
  paymentStatus: 'unpaid',
  picName: '',
  picPhone: '',
  notes: '',
  force: false,
};

export default function SchoolVisitCreateAdmin({ adminKey, programs, teachers, schedule, onCreated, onClose }) {
  const [schools, setSchools] = useState([]);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [form, setForm] = useState(() => ({ ...EMPTY, programId: programs[0] ? String(programs[0].id) : '', time: (schedule && schedule.timeSlots && schedule.timeSlots[0]) || '08:00' }));
  const [children, setChildren] = useState([]);
  const [childLoading, setChildLoading] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.adminSchools(adminKey).then((data) => setSchools(data.schools || [])).catch((err) => setError(err.message));
  }, [adminKey]);

  useEffect(() => {
    setSelected([]);
    if (!form.schoolId) { setChildren([]); return; }
    setChildLoading(true);
    api.adminSchoolVisitChildren(adminKey, form.schoolId)
      .then((data) => {
        const list = data.children || [];
        setChildren(list);
        setSelected(list.map((c) => c.id));
      })
      .catch((err) => setError(err.message))
      .finally(() => setChildLoading(false));
  }, [adminKey, form.schoolId]);

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const program = programs.find((p) => String(p.id) === String(form.programId)) || null;
  const school = schools.find((s) => String(s.id) === String(form.schoolId)) || null;
  const shownSchools = schools.filter((s) => !schoolSearch.trim()
    || `${s.name} ${s.city || ''}`.toLowerCase().includes(schoolSearch.trim().toLowerCase()));
  const pricePerChild = program ? Number(program.pricePerChild ?? program.price) || 0 : 0;
  const total = form.paymentStatus === 'waived' ? 0 : pricePerChild * selected.length;
  const slots = [...new Set([...((schedule && schedule.timeSlots) || []), form.time].filter(Boolean))].sort();

  const dayIssue = useMemo(() => {
    if (!form.date || !schedule) return null;
    const dow = new Date(`${form.date}T00:00:00Z`).getUTCDay();
    if (!(schedule.openDays || []).includes(dow)) return 'Hari ini ditandai tutup pada pengaturan jadwal.';
    if ((schedule.closedDates || []).includes(form.date)) return 'Tanggal ini ditandai libur khusus.';
    return null;
  }, [form.date, schedule]);

  const canAssignTeacher = form.paymentStatus !== 'unpaid';

  async function submit(event) {
    event.preventDefault();
    setError(null);
    if (!form.schoolId) { setError('Pilih sekolah terlebih dahulu.'); return; }
    if (!form.programId) { setError('Pilih topik School Visit.'); return; }
    if (!form.date) { setError('Isi tanggal kunjungan.'); return; }
    if (selected.length === 0) { setError('Pilih minimal satu anak peserta.'); return; }
    if (dayIssue && !form.force) { setError(`${dayIssue} Centang "Tetap jadwalkan" bila memang ingin dijadwalkan.`); return; }
    setBusy(true);
    try {
      const res = await api.adminCreateSchoolVisit(adminKey, {
        school_id: Number(form.schoolId),
        program_id: Number(form.programId),
        date: form.date,
        time: form.time,
        teacher_id: canAssignTeacher && form.teacherId ? Number(form.teacherId) : null,
        payment_status: form.paymentStatus,
        child_ids: selected,
        pic_name: form.picName,
        pic_phone: form.picPhone,
        admin_notes: form.notes,
        force: form.force,
      });
      onCreated(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card sv-create">
      <div className="card-head">
        <div>
          <span className="chip chip-info">Jadwal baru oleh Admin</span>
          <h2 className="card-title" style={{ marginTop: 6 }}>Buat School Visit</h2>
          <p className="card-desc">Jadwalkan kunjungan tanpa pengajuan sekolah.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Tutup</button>
      </div>

      <form className="sv-create-form" onSubmit={submit}>
        <fieldset className="sv-create-step">
          <legend><span>1</span> Sekolah &amp; topik</legend>
          <div className="vm-form-grid">
            <label className="field">
              <span className="label">Cari sekolah</span>
              <input className="input" placeholder="Ketik nama sekolah atau kota" value={schoolSearch} onChange={(e) => setSchoolSearch(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Sekolah *</span>
              <select className="select" required value={form.schoolId} onChange={(e) => set({ schoolId: e.target.value })}>
                <option value="">{schools.length ? `Pilih sekolah (${shownSchools.length})` : 'Memuat sekolah...'}</option>
                {shownSchools.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ''}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="label">Topik School Visit *</span>
              <select className="select" required value={form.programId} onChange={(e) => set({ programId: e.target.value })}>
                {programs.filter((p) => p.status !== 'inactive').map((p) => (
                  <option key={p.id} value={p.id}>{p.title} ({money(p.pricePerChild ?? p.price)}/anak)</option>
                ))}
              </select>
            </label>
          </div>
          {school ? <p className="hint">{[school.address, school.city].filter(Boolean).join(', ') || 'Alamat sekolah belum diisi.'}</p> : null}
        </fieldset>

        <fieldset className="sv-create-step">
          <legend><span>2</span> Tanggal, jam &amp; guru pemandu</legend>
          <div className="vm-form-grid">
            <label className="field">
              <span className="label">Tanggal kunjungan *</span>
              <input className="input" type="date" required min={todayIso()} value={form.date} onChange={(e) => set({ date: e.target.value, force: false })} />
            </label>
            <label className="field">
              <span className="label">Jam mulai *</span>
              <select className="select" value={form.time} onChange={(e) => set({ time: e.target.value })}>
                {slots.map((slot) => <option key={slot} value={slot}>{slot} WIB</option>)}
              </select>
            </label>
            <label className="field">
              <span className="label">Guru pemandu</span>
              <select className="select" value={canAssignTeacher ? form.teacherId : ''} disabled={!canAssignTeacher} onChange={(e) => set({ teacherId: e.target.value })}>
                <option value="">{canAssignTeacher ? 'Tugaskan nanti' : 'Tugaskan setelah sekolah membayar'}</option>
                {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.schoolName ? ` (${t.schoolName})` : ''}</option>)}
              </select>
            </label>
          </div>
          {dayIssue ? (
            <label className="sv-create-warn">
              <input type="checkbox" checked={form.force} onChange={(e) => set({ force: e.target.checked })} />
              <span>{dayIssue} Tetap jadwalkan pada tanggal ini.</span>
            </label>
          ) : null}
        </fieldset>

        <fieldset className="sv-create-step">
          <legend><span>3</span> Anak peserta &amp; pembayaran</legend>
          {!form.schoolId ? <p className="hint">Pilih sekolah dulu untuk menampilkan daftar anak.</p> : childLoading ? <p className="hint">Memuat anak...</p> : children.length === 0 ? (
            <p className="hint">Sekolah ini belum memiliki data anak aktif. Anak ditambahkan oleh guru/sekolah di portal.</p>
          ) : (
            <ChildGroupPicker children={children} selected={selected} onChange={setSelected} maxHeight={320} />
          )}

          <div className="sv-create-pay">
            {PAYMENT_OPTIONS.map((opt) => (
              <label key={opt.value} className={form.paymentStatus === opt.value ? 'is-on' : ''}>
                <input type="radio" name="sv-pay" value={opt.value} checked={form.paymentStatus === opt.value} onChange={() => set({ paymentStatus: opt.value })} />
                <strong>{opt.label}</strong>
                <small>{opt.hint}</small>
              </label>
            ))}
          </div>

          <div className="vm-form-grid">
            <label className="field"><span className="label">Nama PIC sekolah</span><input className="input" value={form.picName} onChange={(e) => set({ picName: e.target.value })} placeholder="Opsional" /></label>
            <label className="field"><span className="label">No. HP PIC</span><input className="input" value={form.picPhone} onChange={(e) => set({ picPhone: e.target.value })} placeholder="Opsional" /></label>
            <label className="field"><span className="label">Catatan Admin</span><input className="input" value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Opsional" /></label>
          </div>
        </fieldset>

        <div className="sv-create-summary">
          <div>
            <strong>{school ? school.name : 'Sekolah belum dipilih'}</strong>
            <span>
              {program ? program.title : '-'} · {form.date || 'tanggal belum diisi'} {form.time ? `${form.time} WIB` : ''} · {selected.length} anak
            </span>
            <span>Total {money(total)}{form.paymentStatus === 'parent_collect' ? ' (dibayar orang tua)' : ''}</span>
          </div>
          <div className="sv-create-actions">
            {error ? <span className="sv-inline-status is-error" role="alert">{error}</span> : null}
            <button type="button" className="btn btn-ghost" onClick={onClose}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Jadwal School Visit'}</button>
          </div>
        </div>
      </form>
    </section>
  );
}
