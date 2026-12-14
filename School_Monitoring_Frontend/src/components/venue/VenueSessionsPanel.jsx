import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import { todayIso, formatDate } from '../../utils/venue.js';
import '../../styles/venue-simple.css';

/**
 * VenueSessionsPanel - Jadwal Kunjungan (versi sederhana).
 *
 * Pengelola cukup mengatur tiga hal:
 *   1. Hari buka (Senin sampai Minggu).
 *   2. Jam sesi dan kuotanya: sama untuk setiap hari buka, atau berbeda per hari.
 *   3. Tanggal tutup (libur).
 * Sesi per tanggal dibuat otomatis oleh server. Di bawahnya tampil jadwal
 * jadwal per minggu, per bulan, atau setahun; sesi tertentu bisa ditutup atau dibuka.
 */

const DAYS = [
  { key: '1', label: 'Senin' },
  { key: '2', label: 'Selasa' },
  { key: '3', label: 'Rabu' },
  { key: '4', label: 'Kamis' },
  { key: '5', label: 'Jumat' },
  { key: '6', label: 'Sabtu' },
  { key: '0', label: 'Minggu' },
];

/** Rentang waktu: dipakai untuk batas pemesanan dan untuk melihat jadwal. */
const RANGES = [
  { key: 'minggu', label: 'Minggu', long: '1 minggu', days: 7 },
  { key: 'bulan', label: 'Bulan', long: '1 bulan', days: 30 },
  { key: 'tahun', label: 'Tahun', long: '1 tahun', days: 365 },
];

function rangeOfWindow(days) {
  const n = Number(days) || 30;
  if (n <= 7) return 'minggu';
  if (n <= 62) return 'bulan';
  return 'tahun';
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function newSlot(start = '08:00', end = '11:00', quota = 50) {
  return { start, end, quota };
}

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Jadwal server -> bentuk sederhana: hari buka + satu daftar jam sesi. */
function plainSlots(slots) {
  return (slots || []).map((x) => ({ start: x.start, end: x.end, quota: x.quota }));
}

function toSimple(s) {
  const days = (s && s.active && s.weekly && s.weekly.days) || null;
  if (!days) {
    const slots = [newSlot('08:00', '11:00'), newSlot('13:00', '16:00')];
    return {
      openDays: ['1', '2', '3', '4', '5', '6'],
      mode: 'sama',
      slots,
      perDay: Object.fromEntries(DAYS.map((d) => [d.key, plainSlots(slots)])),
      holidays: (s && s.holidays) || [],
      windowDays: (s && s.windowDays) || 30,
    };
  }
  const openDays = DAYS.map((d) => d.key).filter((k) => days[k] && days[k].open);
  const firstOpen = openDays.map((k) => days[k]).find((d) => d.slots && d.slots.length);
  const base = firstOpen ? plainSlots(firstOpen.slots) : [newSlot()];
  const perDay = Object.fromEntries(DAYS.map((d) => {
    const list = days[d.key] && days[d.key].slots && days[d.key].slots.length ? plainSlots(days[d.key].slots) : plainSlots(base);
    return [d.key, list];
  }));
  const same = openDays.every((k) => JSON.stringify(perDay[k]) === JSON.stringify(perDay[openDays[0]]));
  return {
    openDays,
    mode: same ? 'sama' : 'beda',
    slots: base,
    perDay,
    holidays: s.holidays || [],
    windowDays: s.windowDays || 30,
  };
}

function slotProblem(slots, where = '') {
  const pre = where ? `${where}, ` : '';
  if (!slots.length) return `${where || 'Jadwal'}: tambahkan minimal satu jam sesi.`;
  const starts = new Set();
  for (let i = 0; i < slots.length; i += 1) {
    const s = slots[i];
    if (!s.start || !s.end) return `${pre}sesi ${i + 1}: isi jam mulai dan jam selesai.`;
    if (s.end <= s.start) return `${pre}sesi ${i + 1}: jam selesai harus setelah jam mulai.`;
    if (starts.has(s.start)) return `${pre}ada dua sesi yang dimulai pukul ${s.start}.`;
    starts.add(s.start);
    if (!(Number(s.quota) >= 1)) return `${pre}sesi ${i + 1}: kuota minimal 1 orang.`;
  }
  return null;
}

function nextSlot(slots) {
  const last = slots[slots.length - 1];
  if (!last) return newSlot();
  const [h, m] = last.end.split(':').map(Number);
  const startMin = Math.min(22 * 60, h * 60 + m + 30);
  const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  return newSlot(fmt(startMin), fmt(Math.min(23 * 60 + 59, startMin + 120)), last.quota);
}

/** Baris jam sesi yang bisa diubah, ditambah, dan dihapus. */
function SlotRows({ slots, onChange, label = '' }) {
  const set = (i, part) => onChange(slots.map((s, j) => (j === i ? { ...s, ...part } : s)));
  return (
    <>
      <div className="vs-slots">
        {slots.map((s, i) => (
          <div key={i} className="vs-slot">
            <span className="vs-slot-no">Sesi {i + 1}</span>
            <input className="input" type="time" value={s.start} aria-label={`${label} jam mulai sesi ${i + 1}`} onChange={(e) => set(i, { start: e.target.value })} />
            <span className="vs-slot-sep">sampai</span>
            <input className="input" type="time" value={s.end} aria-label={`${label} jam selesai sesi ${i + 1}`} onChange={(e) => set(i, { end: e.target.value })} />
            <span className="vs-slot-quota">
              <input className="input" type="number" min="1" value={s.quota} aria-label={`${label} kuota sesi ${i + 1}`} onChange={(e) => set(i, { quota: e.target.value })} />
              <small>orang</small>
            </span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={slots.length === 1} onClick={() => onChange(slots.filter((_, j) => j !== i))}>
              Hapus
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...slots, nextSlot(slots)])}>Tambah sesi</button>
    </>
  );
}

function problemsOf(plan) {
  if (!plan.openDays.length) return 'Pilih minimal satu hari buka.';
  if (plan.mode === 'sama') return slotProblem(plan.slots);
  for (const d of DAYS) {
    if (plan.openDays.includes(d.key)) {
      const p = slotProblem(plan.perDay[d.key] || [], d.label);
      if (p) return p;
    }
  }
  return null;
}

export default function VenueSessionsPanel({ notify, onChanged }) {
  const [plan, setPlan] = useState(null);
  const [savedJson, setSavedJson] = useState('');
  const [active, setActive] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [closeDate, setCloseDate] = useState('');
  const [closeName, setCloseName] = useState('');

  // Tampilan jadwal: minggu ini, bulan ini, atau setahun (ringkas per bulan).
  // month diisi saat satu bulan dibuka dari tampilan Tahun.
  const [view, setView] = useState({ range: 'minggu', month: null });

  const viewSpan = useMemo(() => {
    const today = todayIso();
    if (view.month) {
      const start = `${view.month}-01`;
      return { from: start < today ? today : start, to: monthEnd(view.month) };
    }
    const r = RANGES.find((x) => x.key === view.range) || RANGES[0];
    return { from: today, to: addDays(today, r.days - 1) };
  }, [view]);

  const loadSessions = useCallback(async () => {
    try {
      const data = await api.venueSessions(viewSpan);
      setSessions(data.sessions || []);
    } catch (err) {
      setError(err.message);
    }
  }, [viewSpan]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueSchedule();
      const next = toSimple(data.schedule);
      setActive(Boolean(data.schedule && data.schedule.active));
      setPlan(next);
      setSavedJson(data.schedule && data.schedule.active ? JSON.stringify(next) : '');
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadSessions(); }, [loadSessions]);

  const dirty = plan ? JSON.stringify(plan) !== savedJson : false;
  const problem = plan ? problemsOf(plan) : null;

  function toggleDay(key) {
    setPlan((p) => ({ ...p, openDays: p.openDays.includes(key) ? p.openDays.filter((k) => k !== key) : [...p.openDays, key] }));
  }

  function setMode(mode) {
    setPlan((p) => {
      if (mode === p.mode) return p;
      if (mode === 'beda') {
        // Mulai dari jam yang sama, lalu tiap hari bisa diubah sendiri.
        return { ...p, mode, perDay: Object.fromEntries(DAYS.map((d) => [d.key, plainSlots(p.slots)])) };
      }
      const first = p.openDays.map((k) => p.perDay[k]).find((x) => x && x.length);
      return { ...p, mode, slots: first ? plainSlots(first) : p.slots };
    });
  }

  function setDaySlots(key, slots) {
    setPlan((p) => ({ ...p, perDay: { ...p.perDay, [key]: slots } }));
  }

  function copyToAll(key) {
    setPlan((p) => ({ ...p, perDay: Object.fromEntries(DAYS.map((d) => [d.key, plainSlots(p.perDay[key])])) }));
    notify(`Jam ${DAYS.find((d) => d.key === key).label} disalin ke semua hari. Jangan lupa simpan.`);
  }

  function addClosed(event) {
    event.preventDefault();
    if (!closeDate) return;
    if (closeDate < todayIso()) { setError('Tanggal tutup tidak boleh sebelum hari ini.'); return; }
    if (plan.holidays.some((h) => h.date === closeDate)) { setError(`${formatDate(closeDate)} sudah ada di daftar.`); return; }
    setPlan((p) => ({
      ...p,
      holidays: [...p.holidays, { date: closeDate, name: closeName.trim() || 'Tutup', mode: 'tutup', slots: [] }]
        .sort((a, b) => a.date.localeCompare(b.date)),
    }));
    setCloseDate('');
    setCloseName('');
    setError(null);
  }

  function removeClosed(date) {
    setPlan((p) => ({ ...p, holidays: p.holidays.filter((h) => h.date !== date) }));
  }

  async function save() {
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    try {
      const shape = (list) => [...list]
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((s, i) => ({ title: `Sesi ${i + 1}`, start: s.start, end: s.end, quota: Number(s.quota), audience: 'semua', packageId: '' }));
      const days = Object.fromEntries(DAYS.map((d) => {
        const open = plan.openDays.includes(d.key);
        const list = plan.mode === 'sama' ? plan.slots : (plan.perDay[d.key] || []);
        return [d.key, { open, slots: open ? shape(list) : [] }];
      }));
      const data = await api.venueSaveSchedule({ weekly: { days }, holidays: plan.holidays, windowDays: Number(plan.windowDays) || 30 });
      notify(data.message || 'Jadwal tersimpan.');
      await load();
      await loadSessions();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleSession(s) {
    setBusy(true);
    setError(null);
    try {
      await api.venueUpdateSession(s.id, { status: s.status === 'closed' ? 'open' : 'closed' });
      notify(s.status === 'closed' ? 'Sesi dibuka kembali.' : 'Sesi ditutup.');
      await loadSessions();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const byDate = useMemo(() => {
    const map = new Map();
    sessions.forEach((s) => {
      const list = map.get(s.visitDate) || [];
      list.push(s);
      map.set(s.visitDate, list);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sessions]);

  // Ringkasan per bulan untuk tampilan Tahun.
  const byMonth = useMemo(() => {
    const map = new Map();
    sessions.forEach((s) => {
      const ym = s.visitDate.slice(0, 7);
      const m = map.get(ym) || { ym, days: new Set(), sessions: 0, closed: 0, booked: 0, quota: 0 };
      m.days.add(s.visitDate);
      m.sessions += 1;
      if (s.status === 'closed') m.closed += 1;
      else { m.booked += Number(s.booked) || 0; m.quota += Number(s.quota) || 0; }
      map.set(ym, m);
    });
    return [...map.values()].sort((a, b) => a.ym.localeCompare(b.ym));
  }, [sessions]);

  if (loading && !plan) return <section className="card"><div className="vm-empty">Memuat jadwal...</div></section>;
  if (!plan) return <section className="card"><div className="alert alert-error">{error || 'Jadwal tidak dapat dimuat.'}</div></section>;

  const upcomingClosed = plan.holidays.filter((h) => h.date >= todayIso());

  return (
    <div className="vs-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Jadwal Kunjungan</h2>
            <p className="card-desc">Atur hari buka, jam sesi, dan libur.</p>
          </div>
        </div>

        {!active ? (
          <div className="alert alert-info">Jadwal belum diatur. Sesuaikan contoh di bawah, lalu tekan Simpan jadwal.</div>
        ) : null}

        <div className="vs-step">
          <div className="vs-step-no">1</div>
          <div className="vs-step-body">
            <h3>Hari buka</h3>
            <div className="vs-days">
              {DAYS.map((d) => {
                const on = plan.openDays.includes(d.key);
                return (
                  <button key={d.key} type="button" className={`vs-day ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggleDay(d.key)}>
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="vs-step">
          <div className="vs-step-no">2</div>
          <div className="vs-step-body">
            <h3>Jam sesi</h3>
            <div className="vs-switch" role="group" aria-label="Pengaturan jam sesi">
              <button type="button" className={plan.mode === 'sama' ? 'is-on' : ''} aria-pressed={plan.mode === 'sama'} onClick={() => setMode('sama')}>
                Sama setiap hari
              </button>
              <button type="button" className={plan.mode === 'beda' ? 'is-on' : ''} aria-pressed={plan.mode === 'beda'} onClick={() => setMode('beda')}>
                Berbeda per hari
              </button>
            </div>
            {plan.mode === 'sama' ? (
              <>
                <p className="hint">Jam berikut berlaku untuk semua hari buka.</p>
                <SlotRows slots={plan.slots} onChange={(slots) => setPlan((p) => ({ ...p, slots }))} />
              </>
            ) : (
              <>
                <p className="hint">Atur jam untuk masing-masing hari buka.</p>
                {plan.openDays.length ? (
                  <div className="vs-perday">
                    {DAYS.filter((d) => plan.openDays.includes(d.key)).map((d) => (
                      <div key={d.key} className="vs-perday-item">
                        <div className="vs-perday-head">
                          <strong>{d.label}</strong>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyToAll(d.key)}>Salin ke semua hari</button>
                        </div>
                        <SlotRows label={d.label} slots={plan.perDay[d.key] || []} onChange={(slots) => setDaySlots(d.key, slots)} />
                      </div>
                    ))}
                  </div>
                ) : <p className="hint">Pilih hari buka terlebih dahulu.</p>}
              </>
            )}
          </div>
        </div>

        <div className="vs-step">
          <div className="vs-step-no">3</div>
          <div className="vs-step-body">
            <h3>Tanggal tutup</h3>
            <form className="vs-toolbar" onSubmit={addClosed}>
              <input className="input" type="date" min={todayIso()} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} aria-label="Tanggal tutup" />
              <input className="input vs-grow" placeholder="Keterangan, misalnya Hari Raya" value={closeName} onChange={(e) => setCloseName(e.target.value)} />
              <button type="submit" className="btn btn-ghost btn-sm" disabled={!closeDate}>Tambah</button>
            </form>
            {upcomingClosed.length ? (
              <div className="vs-chips">
                {upcomingClosed.map((h) => (
                  <span key={h.date} className="vs-chip">
                    {formatDate(h.date)} · {h.name}
                    <button type="button" onClick={() => removeClosed(h.date)} aria-label={`Hapus ${formatDate(h.date)}`}>Hapus</button>
                  </span>
                ))}
              </div>
            ) : <p className="hint">Belum ada tanggal tutup.</p>}
          </div>
        </div>

        <div className="vs-step">
          <div className="vs-step-no">4</div>
          <div className="vs-step-body">
            <h3>Bisa dipesan untuk</h3>
            <div className="vs-switch" role="group" aria-label="Rentang pemesanan">
              {RANGES.map((r) => {
                const on = rangeOfWindow(plan.windowDays) === r.key;
                return (
                  <button key={r.key} type="button" className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => setPlan((p) => ({ ...p, windowDays: r.days }))}>
                    {r.long}
                  </button>
                );
              })}
            </div>
            <p className="hint">Pengunjung bisa memesan sampai {formatDate(addDays(todayIso(), Number(plan.windowDays) || 30))}.</p>
          </div>
        </div>

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

        <div className={`vs-savebar ${dirty || !active ? 'is-dirty' : ''}`}>
          <span>{problem || (dirty || !active ? 'Ada perubahan yang belum disimpan.' : 'Jadwal sudah tersimpan.')}</span>
          <div className="vm-head-actions">
            {dirty && active ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setPlan(JSON.parse(savedJson))}>Batalkan</button>
            ) : null}
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || Boolean(problem) || (!dirty && active)} onClick={save}>
              {busy ? 'Menyimpan...' : 'Simpan jadwal'}
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Lihat jadwal</h2>
            <p className="card-desc">Pantau kuota terisi dan tutup sesi tertentu bila perlu.</p>
          </div>
        </div>
        <div className="vs-switch" role="group" aria-label="Rentang tampilan jadwal">
          {RANGES.map((r) => {
            const on = view.range === r.key && !view.month;
            return (
              <button key={r.key} type="button" className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => setView({ range: r.key, month: null })}>
                {r.label}
              </button>
            );
          })}
        </div>
        {active && !view.month && (RANGES.find((r) => r.key === view.range) || RANGES[0]).days > (Number(plan.windowDays) || 30) ? (
          <p className="hint">Pemesanan dibuka sampai {formatDate(addDays(todayIso(), Number(plan.windowDays) || 30))}. Ubah di langkah 4 bila perlu.</p>
        ) : null}
        {view.month ? (
          <div className="vs-month-head">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setView({ range: 'tahun', month: null })}>Kembali</button>
            <strong>{monthLabel(view.month)}</strong>
          </div>
        ) : null}
        {!sessions.length ? (
          <div className="vm-empty">
            {active ? 'Tidak ada sesi pada rentang ini.' : 'Belum ada sesi. Simpan jadwal agar sesi dibuat otomatis.'}
          </div>
        ) : view.range === 'tahun' && !view.month ? (
          <div className="vs-months">
            {byMonth.map((m) => (
              <button key={m.ym} type="button" className="vs-month" onClick={() => setView({ range: 'tahun', month: m.ym })}>
                <strong>{monthLabel(m.ym)}</strong>
                <span>{m.days.size} hari · {m.sessions} sesi{m.closed ? ` · ${m.closed} tutup` : ''}</span>
                <span className="vs-month-fill">{m.booked}/{m.quota} orang</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="vs-upcoming">
            {byDate.map(([date, list]) => (
              <div key={date} className="vs-up-day">
                <strong className="vs-up-date">{formatDate(date)}</strong>
                <div className="vs-up-list">
                  {list.map((s) => (
                    <div key={s.id} className={`vs-up-slot ${s.status === 'closed' ? 'is-closed' : ''}`}>
                      <span className="vs-up-time">{s.startTime} - {s.endTime}</span>
                      <span className="vs-up-fill">{s.booked}/{s.quota} orang</span>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy || s.isPast} onClick={() => toggleSession(s)}>
                        {s.status === 'closed' ? 'Buka' : 'Tutup'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
