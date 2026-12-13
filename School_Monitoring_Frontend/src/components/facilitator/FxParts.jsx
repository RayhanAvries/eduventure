import React, { useCallback, useRef, useState } from 'react';

/** Bagian kecil yang dipakai bersama halaman Portal Fasilitator. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function parseDay(value) {
  if (!value) return null;
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Hari ini", "Besok", atau "Sabtu, 12 Des". */
export function dayLabel(value) {
  const d = parseDay(value);
  if (!d) return 'Tanpa tanggal';
  const today = parseDay(todayKey());
  const diff = Math.round((d - today) / 86400000);
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Besok';
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short' });
}

export function fullDate(value) {
  const d = parseDay(value);
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function DateBadge({ value }) {
  const d = parseDay(value);
  const isToday = value && String(value).slice(0, 10) === todayKey();
  return (
    <div className={`fx-date ${isToday ? 'is-today' : ''}`} aria-hidden="true">
      <b>{d ? d.getDate() : '-'}</b>
      <span>{d ? MONTHS[d.getMonth()] : ''}</span>
    </div>
  );
}

/** Pesan singkat di pojok layar (hilang otomatis). */
export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback((text, tone = '') => {
    if (!text) return;
    seq.current += 1;
    const id = seq.current;
    setToasts((list) => [...list.slice(-3), { id, text, tone }]);
    window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4500);
  }, [dismiss]);
  const node = (
    <div className="fx-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`fx-toast ${t.tone ? `is-${t.tone}` : ''}`}>
          <span>{t.text}</span>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Tutup">Tutup</button>
        </div>
      ))}
    </div>
  );
  return { push, node };
}

export function ProgressBar({ done = 0, total = 0 }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="fx-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

export function programStatus(p) {
  if (p.certExpired) return { cls: 'is-auto', label: 'Perlu diperpanjang' };
  if (p.isCertified) return { cls: 'is-ok', label: 'Bersertifikat' };
  if (p.status === 'ready') return { cls: '', label: 'Menunggu sertifikat' };
  if (p.status === 'rejected') return { cls: 'is-auto', label: 'Ditolak' };
  if (p.status === 'inactive') return { cls: 'is-auto', label: 'Nonaktif' };
  const pay = p.paymentStatus || (p.payment && p.payment.status);
  const settled = p.isSettled ?? (p.payment && p.payment.isSettled);
  if (settled) return { cls: '', label: 'Sedang belajar' };
  if (pay === 'waiting_verification') return { cls: 'is-auto', label: 'Cek pembayaran' };
  if (pay === 'rejected') return { cls: 'is-auto', label: 'Bukti ditolak' };
  return { cls: 'is-auto', label: 'Belum dibuka' };
}
