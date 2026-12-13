const config = require('../config');

/**
 * NotificationService - Kabar pembaruan kunjungan lewat WhatsApp.
 *
 * Dua jalur:
 *   1. OTOMATIS  : bila `WA_PROVIDER`/token diisi (Fonnte atau gateway lokal),
 *                  pesan langsung dikirim ke nomor PIC.
 *   2. MANUAL    : bila gateway belum diatur, portal mengembalikan tautan
 *                  wa.me agar guru tetap dapat mengirim dengan satu klik.
 *
 * Pengiriman tidak pernah membuat proses utama gagal (best effort).
 */

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

function waLink(phone, message) {
  const target = normalizePhone(phone);
  if (!target) return null;
  return `https://wa.me/${target}?text=${encodeURIComponent(message || '')}`;
}

function statusLabel(status) {
  return {
    PENDING: 'menunggu persetujuan',
    APPROVED: 'DISETUJUI',
    REVISION_REQUIRED: 'perlu perbaikan',
    REJECTED: 'ditolak',
    CANCELLED: 'dibatalkan',
    FAILED: 'gagal dikirim',
  }[status] || status;
}

function buildUpdateMessage({ booking, status, notes, venueName }) {
  const lines = [
    `*Pembaruan Kunjungan*`,
    `Kode: ${booking.booking_code || booking.bookingCode || '-'}`,
    `Tujuan: ${venueName || booking.venue_name || '-'}`,
    `Status: ${statusLabel(status)}`,
  ];
  if (booking.visit_date || booking.visitDate) {
    lines.push(`Jadwal: ${booking.visit_date || booking.visitDate}`);
  }
  if (notes) lines.push(`Catatan pengelola: ${notes}`);
  lines.push('');
  lines.push('Terima kasih.');
  return lines.join('\n');
}

function buildConfirmationMessage({ booking, venueName }) {
  return [
    '*Pengajuan Kunjungan Terkirim*',
    `Kode: ${booking.booking_code || booking.bookingCode || '-'}`,
    `Tujuan: ${venueName || booking.venue_name || '-'}`,
    `Jadwal: ${booking.visit_date || booking.visitDate || '-'}`,
    `Jumlah anak: ${booking.student_count || booking.studentCount || '-'}`,
    '',
    'Kami akan mengabari kembali setelah ada pembaruan status.',
  ].join('\n');
}

async function sendViaFonnte(phone, message) {
  const target = normalizePhone(phone);
  const response = await fetch('https://api.fonnte.com/send', {
    method: 'POST',
    headers: {
      Authorization: config.wa.token,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ target, message, countryCode: '62' }),
  });
  if (!response.ok) throw new Error(`Fonnte HTTP ${response.status}`);
  const body = await response.json().catch(() => ({}));
  if (body && body.status === false) {
    throw new Error(body.reason || 'Fonnte menolak permintaan.');
  }
  return true;
}

async function sendViaGateway(phone, message) {
  const response = await fetch(config.wa.gatewayUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.wa.token ? { Authorization: config.wa.token } : {}),
    },
    body: JSON.stringify({
      target: normalizePhone(phone),
      message,
      sender: config.wa.sender || undefined,
    }),
  });
  if (!response.ok) throw new Error(`Gateway HTTP ${response.status}`);
  return true;
}

/**
 * Mengirim pesan WhatsApp.
 * @returns {Promise<{sent:boolean, via:string, link:string|null, error?:string}>}
 */
async function sendWhatsApp(phone, message) {
  const link = waLink(phone, message);
  const hasGateway = (config.wa.provider === 'fonnte' && config.wa.token)
    || (config.wa.provider === 'gateway' && config.wa.gatewayUrl);

  if (!normalizePhone(phone)) {
    return { sent: false, via: 'none', link: null, error: 'Nomor WhatsApp tidak tersedia.' };
  }
  if (!hasGateway) {
    return { sent: false, via: 'manual', link, error: 'Gateway WhatsApp belum diatur.' };
  }

  try {
    if (config.wa.provider === 'fonnte') {
      await sendViaFonnte(phone, message);
    } else {
      await sendViaGateway(phone, message);
    }
    return { sent: true, via: config.wa.provider, link };
  } catch (err) {
    return { sent: false, via: config.wa.provider, link, error: err.message };
  }
}

/** Kabar pembaruan status kunjungan. */
async function notifyStatusChange({ booking, status, notes, venueName, phone }) {
  const message = buildUpdateMessage({ booking, status, notes, venueName });
  const target = phone || booking.pic_phone || booking.picPhone;
  const result = await sendWhatsApp(target, message);
  return { ...result, message };
}

/** Konfirmasi saat pengajuan terkirim. */
async function notifySubmitted({ booking, venueName, phone }) {
  const message = buildConfirmationMessage({ booking, venueName });
  const target = phone || booking.pic_phone || booking.picPhone;
  const result = await sendWhatsApp(target, message);
  return { ...result, message };
}

module.exports = {
  normalizePhone,
  waLink,
  statusLabel,
  buildUpdateMessage,
  buildConfirmationMessage,
  sendWhatsApp,
  notifyStatusChange,
  notifySubmitted,
};
