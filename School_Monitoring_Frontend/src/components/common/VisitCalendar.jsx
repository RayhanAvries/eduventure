import React, { useEffect, useMemo, useState } from 'react';

/**
 * VisitCalendar - kalender bulanan untuk memilih tanggal kunjungan.
 *
 * Props:
 *   days      : Map tanggal (YYYY-MM-DD) -> { open: jumlah sesi yang masih bisa dipesan,
 *               remaining: total sisa kuota sesi yang bisa dipesan, reason: alasan bila tidak bisa }
 *   holidays  : [{ date, name, closed }] dari pengaturan hari libur pengelola
 *   value     : tanggal terpilih
 *   onChange  : (tanggal) => void
 *   today     : tanggal hari ini (YYYY-MM-DD), opsional
 *   lastDate  : tanggal terakhir yang bisa dipesan, opsional
 */

const DOW = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthKey(iso) {
  return String(iso).slice(0, 7);
}

function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function longDate(iso) {
  if (!iso) return '-';
  return new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

/** Ringkas daftar sesi menjadi ketersediaan per tanggal. */
export function summarizeDays(sessions, isOpen) {
  const map = new Map();
  sessions.forEach((s) => {
    const date = String(s.visitDate || s.visit_date).slice(0, 10);
    const entry = map.get(date) || { open: 0, remaining: 0, total: 0, reason: '' };
    entry.total += 1;
    const st = isOpen(s);
    if (st.open) {
      entry.open += 1;
      entry.remaining += Number(s.remainingSeats ?? s.remaining_seats) || 0;
    } else if (!entry.reason) {
      entry.reason = st.reason || 'Tidak tersedia';
    }
    map.set(date, entry);
  });
  return map;
}

export default function VisitCalendar({ days, holidays = [], value, onChange, today, lastDate }) {
  const base = today || localToday();
  const dates = useMemo(() => [...days.keys()].sort(), [days]);
  const firstOpen = useMemo(() => dates.find((d) => days.get(d).open > 0), [dates, days]);
  const lastMonth = monthKey(lastDate || dates[dates.length - 1] || base);
  const firstMonth = monthKey(base);
  const [month, setMonth] = useState(monthKey(value || firstOpen || base));

  useEffect(() => {
    if (value && monthKey(value) !== month) setMonth(monthKey(value));
    // Hanya ikut berpindah ketika tanggal terpilih berganti.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const holidayMap = useMemo(() => new Map(holidays.map((h) => [h.date, h])), [holidays]);

  const cells = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Senin sebagai awal minggu
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out = [];
    for (let i = 0; i < lead; i += 1) out.push(null);
    for (let d = 1; d <= count; d += 1) out.push(`${month}-${String(d).padStart(2, '0')}`);
    return out;
  }, [month]);

  return (
    <div className="vc">
      <div className="vc-head">
        <button type="button" className="vc-nav" onClick={() => setMonth(shiftMonth(month, -1))}
          disabled={month <= firstMonth} aria-label="Bulan sebelumnya">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <strong>{monthLabel(month)}</strong>
        <button type="button" className="vc-nav" onClick={() => setMonth(shiftMonth(month, 1))}
          disabled={month >= lastMonth} aria-label="Bulan berikutnya">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
        </button>
      </div>
      <div className="vc-grid" role="grid" aria-label={`Kalender ${monthLabel(month)}`}>
        {DOW.map((d) => <div key={d} className="vc-dow" role="columnheader">{d}</div>)}
        {cells.map((date, i) => {
          if (!date) return <div key={`b${i}`} aria-hidden="true" />;
          const info = days.get(date);
          const holiday = holidayMap.get(date);
          const past = date < base;
          const beyond = lastDate ? date > lastDate : false;
          let cls = '';
          let note = '';
          let clickable = false;
          if (past) note = '';
          else if (info && info.open > 0) { cls = 'is-open'; note = `Sisa ${info.remaining}`; clickable = true; }
          else if (holiday && holiday.closed) { cls = 'is-holiday'; note = 'Libur'; }
          else if (info) { cls = 'is-full'; note = info.reason === 'Penuh' || info.reason === 'Kuota penuh' ? 'Penuh' : 'Tutup'; clickable = true; }
          else if (!beyond) note = 'Tutup';
          if (date === value) cls += ' is-on';
          if (date === base) cls += ' is-today';
          const label = `${longDate(date)}${holiday ? `, ${holiday.name}` : ''}${note ? `, ${note}` : ''}`;
          return (
            <button
              key={date}
              type="button"
              role="gridcell"
              className={`vc-cell ${cls}`}
              disabled={!clickable}
              aria-selected={date === value}
              aria-label={label}
              title={holiday ? holiday.name : (info && !info.open ? info.reason : '')}
              onClick={() => onChange(date)}
            >
              <strong>{Number(date.slice(8))}</strong>
            </button>
          );
        })}
      </div>
      {value && days.get(value) ? (
        <p className="vc-picked">
          <strong>{longDate(value)}</strong>
          <span>{days.get(value).open > 0 ? `Sisa ${days.get(value).remaining}` : (days.get(value).reason || 'Tutup')}</span>
        </p>
      ) : (
        <div className="vc-legend">
          <span><i className="is-open" /> Tersedia</span>
          <span><i className="is-full" /> Tutup</span>
        </div>
      )}
    </div>
  );
}
