import React from 'react';

/**
 * AudienceChoice - pilihan "siapa yang boleh memesan" untuk program/paket & add-on:
 *   - 'semua'    : semua pemesan.
 *   - 'sekolah'  : khusus User / Guru / Sekolah.
 * Akun orang tua tidak memesan tiket, jadi pilihan "khusus keluarga" dihapus.
 */
export const AUDIENCE_OPTIONS = [
  { value: 'semua', label: 'Semua pemesan', desc: 'Guru, sekolah, dan pengunjung umum bisa memilihnya.' },
  { value: 'sekolah', label: 'Khusus guru & sekolah', desc: 'Tidak tampil untuk pengunjung umum.' },
];

export function audienceLabel(value) {
  if (value === 'umum') return 'Pengunjung umum';
  if (value === 'keluarga') return 'Khusus keluarga (tidak bisa dipesan)';
  const found = AUDIENCE_OPTIONS.find((item) => item.value === value);
  return found ? found.label : AUDIENCE_OPTIONS[0].label;
}

export function audienceTone(value) {
  if (value === 'keluarga' || value === 'umum') return 'chip-warn';
  if (value === 'sekolah') return 'chip-info';
  return 'chip-ok';
}

export default function AudienceChoice({ value, onChange, compact = false }) {
  return (
    <div className={`choice-grid ${compact ? 'is-compact' : ''}`} role="radiogroup">
      {AUDIENCE_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={`choice-card ${value === opt.value ? 'is-active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          <strong>{opt.label}</strong>
          {compact ? null : <span>{opt.desc}</span>}
        </button>
      ))}
    </div>
  );
}

export function formatRupiah(value) {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
}
