import React, { useEffect, useRef, useState } from 'react';
import api from '../../api/client.js';

/**
 * SchoolVisitScheduleAdmin - jadwal layanan School Visit yang sederhana.
 * Empat hal saja: hari buka, jam mulai, kuota per hari, tanggal libur.
 * Setiap perubahan tersimpan otomatis (tanpa tombol Simpan).
 * Pengaturan lain (batas H-minus, catatan) ada di bagian "Lainnya".
 */

const DAYS = [
  { day: 1, name: 'Sen' }, { day: 2, name: 'Sel' }, { day: 3, name: 'Rab' }, { day: 4, name: 'Kam' },
  { day: 5, name: 'Jum' }, { day: 6, name: 'Sab' }, { day: 0, name: 'Min' },
];

function shortDate(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function XIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;
}

export default function SchoolVisitScheduleAdmin({ adminKey, onSaved }) {
  const [cfg, setCfg] = useState(null);
  const [newSlot, setNewSlot] = useState('');
  const [newClosed, setNewClosed] = useState('');
  const [status, setStatus] = useState(null);
  const [more, setMore] = useState(false);
  const timer = useRef(null);
  const latest = useRef(null);

  useEffect(() => {
    api.adminSchoolVisitSchedule(adminKey)
      .then((data) => setCfg(data.schedule))
      .catch((err) => setStatus({ tone: 'error', text: err.message }));
    return () => window.clearTimeout(timer.current);
  }, [adminKey]);

  async function persist(next) {
    setStatus({ tone: 'warn', text: 'Menyimpan...' });
    try {
      const res = await api.adminUpdateSchoolVisitSchedule(adminKey, {
        openDays: next.openDays,
        timeSlots: next.timeSlots,
        maxVisitsPerDay: Number(next.maxVisitsPerDay) || 1,
        closedDates: next.closedDates || [],
        minLeadDays: Number(next.minLeadDays) || 0,
        note: next.note || '',
      });
      if (latest.current === next) setCfg(res.schedule);
      setStatus({ tone: 'ok', text: 'Tersimpan otomatis' });
      if (onSaved) onSaved(res.schedule);
    } catch (err) {
      setStatus({ tone: 'error', text: `Gagal menyimpan: ${err.message}` });
    }
  }

  /** Ubah lalu simpan otomatis (teks ditunda sebentar agar tidak menyimpan tiap huruf). */
  function change(patch, delay = 0) {
    const next = { ...cfg, ...patch };
    latest.current = next;
    setCfg(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => persist(next), delay);
  }

  if (!cfg) {
    return (
      <section className="card" id="sv-jadwal">
        <h2 className="card-title">Jadwal Layanan</h2>
        {status ? <div className="alert alert-error">{status.text}</div> : <div className="skeleton" style={{ height: 120 }} />}
      </section>
    );
  }

  const openDays = cfg.openDays || [];
  const slots = cfg.timeSlots || [];
  const closed = cfg.closedDates || [];

  function toggleDay(day) {
    const set = new Set(openDays);
    if (set.has(day)) {
      if (set.size === 1) { setStatus({ tone: 'error', text: 'Minimal satu hari harus buka.' }); return; }
      set.delete(day);
    } else set.add(day);
    change({ openDays: [...set].sort() });
  }

  function addSlot() {
    const v = String(newSlot || '').slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(v)) { setStatus({ tone: 'error', text: 'Pilih jam dulu, misalnya 11:00.' }); return; }
    if (slots.includes(v)) { setStatus({ tone: 'error', text: `Jam ${v} sudah ada.` }); return; }
    change({ timeSlots: [...slots, v].sort() });
    setNewSlot('');
  }

  function removeSlot(v) {
    if (slots.length === 1) { setStatus({ tone: 'error', text: 'Minimal harus ada satu jam.' }); return; }
    change({ timeSlots: slots.filter((s) => s !== v) });
  }

  function addClosed() {
    if (!newClosed) return;
    change({ closedDates: [...new Set([...closed, newClosed])].sort() });
    setNewClosed('');
  }

  const quota = Number(cfg.maxVisitsPerDay) || 1;

  return (
    <section className="card svs" id="sv-jadwal">
      <div className="svs-head">
        <div>
          <h2 className="card-title">Jadwal Layanan</h2>
          <p className="card-desc">Klik untuk mengubah. Semua perubahan tersimpan otomatis.</p>
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>

      <div className="svs-row">
        <span className="svs-label">Hari buka</span>
        <div className="svs-days">
          {DAYS.map((d) => {
            const on = openDays.includes(d.day);
            return (
              <button key={d.day} type="button" aria-pressed={on} className={on ? 'is-on' : ''} onClick={() => toggleDay(d.day)}>
                {d.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="svs-row">
        <span className="svs-label">Jam mulai</span>
        <div className="svs-wrap">
          {slots.map((s) => (
            <span key={s} className="svs-chip">
              {s}
              <button type="button" aria-label={`Hapus jam ${s}`} onClick={() => removeSlot(s)}><XIcon /></button>
            </span>
          ))}
          <span className="svs-add">
            <input type="time" step="900" value={newSlot} onChange={(e) => setNewSlot(e.target.value)} aria-label="Jam baru" />
            <button type="button" onClick={addSlot}>Tambah</button>
          </span>
        </div>
      </div>

      <div className="svs-row">
        <span className="svs-label">Kuota per hari</span>
        <div className="svs-stepper">
          <button type="button" aria-label="Kurangi kuota" disabled={quota <= 1} onClick={() => change({ maxVisitsPerDay: quota - 1 }, 400)}>-</button>
          <strong>{quota}</strong>
          <button type="button" aria-label="Tambah kuota" disabled={quota >= 50} onClick={() => change({ maxVisitsPerDay: quota + 1 }, 400)}>+</button>
          <small>sekolah</small>
        </div>
      </div>

      <div className="svs-row">
        <span className="svs-label">Tanggal libur</span>
        <div className="svs-wrap">
          {closed.map((d) => (
            <span key={d} className="svs-chip is-closed">
              {shortDate(d)}
              <button type="button" aria-label={`Hapus libur ${d}`} onClick={() => change({ closedDates: closed.filter((x) => x !== d) })}><XIcon /></button>
            </span>
          ))}
          <span className="svs-add">
            <input type="date" value={newClosed} onChange={(e) => setNewClosed(e.target.value)} aria-label="Tanggal libur" />
            <button type="button" onClick={addClosed} disabled={!newClosed}>Tambah</button>
          </span>
        </div>
      </div>

      <button type="button" className="svs-more" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Sembunyikan pengaturan lain' : 'Pengaturan lain'}
      </button>
      {more ? (
        <div className="svs-moreb">
          <label className="field">
            <span className="label">Sekolah mengajukan paling lambat (hari sebelum kunjungan)</span>
            <input className="input" type="number" min="0" max="60" value={cfg.minLeadDays ?? 3} onChange={(e) => change({ minLeadDays: e.target.value }, 700)} />
          </label>
          <label className="field">
            <span className="label">Catatan untuk sekolah</span>
            <input className="input" value={cfg.note || ''} onChange={(e) => change({ note: e.target.value }, 900)} />
          </label>
        </div>
      ) : null}
    </section>
  );
}
