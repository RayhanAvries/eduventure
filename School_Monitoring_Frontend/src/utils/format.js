/** Utilitas bersama halaman kunjungan. */

export function waHref(number, text) {
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text || '')}`;
}

export function formatDateLong(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

export function statusLabel(status) {
  return {
    PENDING: 'Menunggu persetujuan',
    APPROVED: 'Disetujui',
    REVISION_REQUIRED: 'Perlu perbaikan',
    REJECTED: 'Ditolak',
    CANCELLED: 'Dibatalkan',
    FAILED: 'Gagal dikirim',
  }[status] || status;
}

export function statusClass(status) {
  if (status === 'APPROVED') return 'chip-ok';
  if (status === 'REJECTED' || status === 'FAILED' || status === 'CANCELLED') return 'chip-danger';
  if (status === 'REVISION_REQUIRED') return 'chip-warn';
  return 'chip';
}
