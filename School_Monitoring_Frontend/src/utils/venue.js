/** Utilitas halaman Pengelola Wisata (tanpa emoji). */

export function formatDate(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

export function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function todayIso() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function monthStartIso() {
  return `${todayIso().slice(0, 7)}-01`;
}

export function statusLabel(status, visitStatus) {
  if (visitStatus === 'CHECKED_IN') return 'Check-in';
  if (visitStatus === 'COMPLETED') return 'Selesai';
  return {
    PENDING: 'Menunggu',
    APPROVED: 'Disetujui',
    REJECTED: 'Ditolak',
    REVISION_REQUIRED: 'Perlu perbaikan',
    CANCELLED: 'Dibatalkan',
    FAILED: 'Gagal',
  }[status] || status || '-';
}

export function statusChip(status, visitStatus) {
  if (visitStatus === 'COMPLETED') return 'chip-ok';
  if (visitStatus === 'CHECKED_IN') return 'chip-ok';
  if (status === 'APPROVED') return 'chip-ok';
  if (status === 'PENDING') return 'chip-warn';
  if (status === 'REVISION_REQUIRED') return 'chip-warn';
  if (status === 'REJECTED' || status === 'CANCELLED' || status === 'FAILED') return 'chip-danger';
  return 'chip-muted';
}

export function venueKindLabel(kind) {
  return kind || 'Eduwisata';
}

export function visitorSummary(booking) {
  if (!booking) return '';
  return `${booking.studentCount || 0} siswa, ${booking.teacherCount || 0} guru`;
}
