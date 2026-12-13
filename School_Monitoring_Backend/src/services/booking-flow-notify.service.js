const config = require('../config');
const { getDatabase } = require('../models/database');
const venueModel = require('../models/venue.model');
const { sendWhatsApp, normalizePhone } = require('./notification.service');

/**
 * WhatsApp otomatis untuk alur pemesanan (Eduventure wisata & School Visit).
 *
 *  Wisata : sekolah kirim surat -> pengelola wisata
 *           pengelola setuju     -> sekolah (jumlah bayar + tautan bayar)
 *           sekolah kirim bukti  -> Admin Kidversa
 *           admin verifikasi     -> sekolah (tautan tiket, tanpa refund)
 *  School Visit: sama, tetapi yang menyetujui adalah Admin Kidversa.
 *
 * Bila gateway WhatsApp belum diatur, hasilnya berisi tautan wa.me agar
 * pengirim cukup menekan satu tombol. Setiap pesan dicatat di portal_wa_outbox.
 */

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function longDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[d.getUTCDay()]}, ${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}
function clock(value) { return value ? String(value).slice(0, 5).replace(':', '.') : ''; }
function money(value) { return `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`; }
function url(path) { return `${config.portal.baseUrl}${path}`; }

// ------------------------------------------------------------------ pengaturan
function setting(key) {
  const row = getDatabase().prepare('SELECT value FROM portal_app_settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function saveSetting(key, value) {
  getDatabase().prepare(`
    INSERT INTO portal_app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value == null ? null : String(value), new Date().toISOString());
}
/** Nomor WhatsApp Admin Kidversa penerima kabar pembayaran baru. */
function adminPhone() {
  return setting('admin_whatsapp') || process.env.ADMIN_WHATSAPP || '';
}
function setAdminPhone(phone) {
  const digits = String(phone || '').replace(/[^0-9+]/g, '');
  if (digits && normalizePhone(digits).length < 10) {
    const err = new Error('Nomor WhatsApp admin minimal 10 digit.');
    err.statusCode = 400;
    throw err;
  }
  saveSetting('admin_whatsapp', digits || null);
  return adminPhone();
}

// ------------------------------------------------------------------ kirim + catat
async function deliver(kind, ref, phone, message) {
  let result;
  try {
    result = await sendWhatsApp(phone, message);
  } catch (err) {
    result = { sent: false, via: 'error', link: null, error: err.message };
  }
  try {
    getDatabase().prepare(`
      INSERT INTO portal_wa_outbox (kind, ref, target, message, sent, link, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(kind, String(ref || ''), normalizePhone(phone) || null, message, result.sent ? 1 : 0, result.link || null, result.error || null, new Date().toISOString());
  } catch (err) { /* pencatatan tidak boleh menggagalkan alur */ }
  return { sent: Boolean(result.sent), link: result.link || null, error: result.error || null, to: kind.split('.').pop() };
}

// ------------------------------------------------------------------ Eduventure wisata
function venuePhone(venue) {
  if (venue && normalizePhone(venue.whatsapp)) return venue.whatsapp;
  if (!venue) return '';
  const owner = getDatabase().prepare(`
    SELECT phone FROM portal_venue_managers
    WHERE venue_id = ? AND role = 'owner' AND status = 'active' AND phone IS NOT NULL AND phone <> ''
    ORDER BY id ASC LIMIT 1
  `).get(venue.id);
  return owner ? owner.phone : '';
}

function ticketFacts(row) {
  const venue = venueModel.findVenueById(row.venue_id) || {};
  const session = row.session_id ? venueModel.findSession(row.session_id, row.venue_id) : null;
  const time = [clock(row.start_time), clock(row.end_time)].filter(Boolean).join(' - ');
  return {
    venue,
    group: row.institution_name || row.buyer_name || 'Rombongan',
    date: longDate(row.visit_date),
    session: [session && session.title, time ? `${time} WIB` : ''].filter(Boolean).join(', ') || '-',
  };
}

/** 1. Sekolah mengirim surat permohonan -> pengelola wisata. */
function ticketRequested(row) {
  const f = ticketFacts(row);
  const message = [
    '*Permintaan Kunjungan Baru*',
    '',
    `Yth. Pengelola ${f.venue.name || 'Wisata'},`,
    `${f.group} ingin berkunjung:`,
    '',
    `Hari/Tanggal : ${f.date}`,
    `Jam/Sesi     : ${f.session}`,
    `Peserta      : ${row.participant_count} orang`,
    `PIC          : ${row.buyer_name || '-'}${row.buyer_phone ? ` (${row.buyer_phone})` : ''}`,
    '',
    'Surat permohonan bertanda tangan kepala sekolah sudah terlampir. Mohon lihat dan setujui di sini:',
    url(`/pengelola-wisata?tab=requests&permintaan=${encodeURIComponent(row.ticket_code)}`),
    '',
    'Terima kasih.',
    'Kidversa',
  ].join('\n');
  return deliver('ticket.venue', row.ticket_code, venuePhone(f.venue), message);
}

/** 2. Pengelola menyetujui / menolak -> sekolah. */
function ticketDecided(row, approved, reason = '') {
  const f = ticketFacts(row);
  const message = approved
    ? [
      '*Kunjungan Disetujui*',
      '',
      `Halo ${row.buyer_name || 'Bapak/Ibu'},`,
      `${f.venue.name || 'Pengelola wisata'} menyetujui kunjungan ${f.group}:`,
      '',
      `Hari/Tanggal : ${f.date}`,
      `Jam/Sesi     : ${f.session}`,
      `Peserta      : ${row.participant_count} orang`,
      `*Total bayar : ${money(row.total)}*`,
      '',
      'Lanjutkan pembayaran ke rekening resmi Kidversa lewat tautan ini:',
      url(`/tiket/${encodeURIComponent(row.ticket_code)}/bayar`),
      '',
      'Pembayaran diverifikasi Admin Kidversa. Tiket yang sudah dibayar tidak dapat direfund.',
      '',
      'Salam, Kidversa',
    ].join('\n')
    : [
      '*Kunjungan Belum Bisa Diterima*',
      '',
      `Halo ${row.buyer_name || 'Bapak/Ibu'},`,
      `${f.venue.name || 'Pengelola wisata'} belum bisa menerima kunjungan ${f.date} (${f.session}).`,
      reason ? `Alasan: ${reason}` : '',
      '',
      'Silakan pilih tanggal atau sesi lain di Kidversa. Belum ada biaya yang ditagihkan.',
      url('/tiket'),
    ].filter((l) => l !== null).join('\n');
  return deliver('ticket.school', row.ticket_code, row.buyer_phone, message);
}

/** 3. Sekolah mengirim bukti bayar -> Admin Kidversa. */
function ticketPaid(row) {
  const f = ticketFacts(row);
  const message = [
    '*Bukti Bayar Tiket Masuk*',
    '',
    `${f.group} mengirim bukti pembayaran.`,
    `Wisata   : ${f.venue.name || '-'}`,
    `Tanggal  : ${f.date} (${f.session})`,
    `Total    : ${money(row.total)}`,
    `Kode     : ${row.ticket_code}`,
    '',
    'Periksa dan setujui di panel admin:',
    url('/admin'),
  ].join('\n');
  return deliver('ticket.admin', row.ticket_code, adminPhone(), message);
}

/** 4. Admin memverifikasi pembayaran -> sekolah menerima tiket. */
function ticketIssued(row) {
  const f = ticketFacts(row);
  const message = [
    '*Pembayaran Diterima, Tiket Aktif*',
    '',
    `Halo ${row.buyer_name || 'Bapak/Ibu'},`,
    `Pembayaran kunjungan ${f.group} ke ${f.venue.name || 'wisata'} sudah diverifikasi.`,
    '',
    `Hari/Tanggal : ${f.date}`,
    `Jam/Sesi     : ${f.session}`,
    '',
    'Buka tiket rombongan (tunjukkan QR saat tiba):',
    url(`/tiket/${encodeURIComponent(row.ticket_code)}/e-tiket`),
    '',
    'Catatan: tiket yang sudah dibayar tidak dapat direfund.',
    '',
    'Sampai jumpa, Kidversa',
  ].join('\n');
  return deliver('ticket.school', row.ticket_code, row.buyer_phone, message);
}

// ------------------------------------------------------------------ School Visit
function svFacts(r) {
  return {
    date: longDate(r.scheduledDate || r.preferredDate),
    time: clock(r.scheduledTime || r.preferredTime) ? `${clock(r.scheduledTime || r.preferredTime)} WIB` : '-',
    program: (r.program && r.program.title) || 'School Visit',
  };
}

/** Sekolah mengajukan School Visit -> Admin Kidversa. */
function svRequested(r) {
  const f = svFacts(r);
  const message = [
    '*Permintaan School Visit Baru*',
    '',
    `Sekolah : ${r.schoolName}`,
    `Program : ${f.program}`,
    `Tanggal : ${f.date}, ${f.time}`,
    `Anak    : ${r.participants} anak`,
    `PIC     : ${r.picName || '-'}${r.picPhone ? ` (${r.picPhone})` : ''}`,
    '',
    'Tinjau dan setujui di panel admin:',
    url('/admin'),
  ].join('\n');
  return deliver('sv.admin', r.requestCode, adminPhone(), message);
}

/** Admin menyetujui / menolak -> sekolah. */
function svDecided(r, approved, reason = '') {
  const f = svFacts(r);
  const due = Number(r.dueNowAmount) || Number(r.price) || 0;
  const message = approved
    ? [
      '*School Visit Disetujui*',
      '',
      `Halo ${r.picName || 'Bapak/Ibu'},`,
      `Kunjungan Kidversa ke ${r.schoolName} disetujui:`,
      '',
      `Program : ${f.program}`,
      `Tanggal : ${f.date}, ${f.time}`,
      `Anak    : ${r.participants} anak`,
      `*Bayar sekarang: ${money(due)}*${r.paymentScheme === 'dp' ? ' (DP 50%)' : ''}`,
      '',
      'Lihat tagihan dan kirim bukti bayar di sini:',
      url(`/invoice/${encodeURIComponent(r.invoiceToken || '')}`),
      '',
      'Pembayaran yang sudah diverifikasi tidak dapat direfund.',
      '',
      'Salam, Tim Kidversa School Visit',
    ].join('\n')
    : [
      '*School Visit Belum Bisa Dijadwalkan*',
      '',
      `Halo ${r.picName || 'Bapak/Ibu'},`,
      `Permintaan School Visit ${r.schoolName} (${f.date}) belum bisa kami terima.`,
      reason ? `Alasan: ${reason}` : '',
      '',
      'Silakan ajukan tanggal lain. Belum ada biaya yang ditagihkan.',
    ].join('\n');
  return deliver('sv.school', r.requestCode, r.picPhone, message);
}

/** Sekolah mengirim bukti bayar School Visit -> Admin Kidversa. */
function svPaid(r) {
  const f = svFacts(r);
  const message = [
    '*Bukti Bayar School Visit Masuk*',
    '',
    `Sekolah : ${r.schoolName}`,
    `Tanggal : ${f.date}, ${f.time}`,
    `Nominal : ${money(r.paidAmountReported || r.dueNowAmount || r.price)}`,
    `Kode    : ${r.requestCode}`,
    '',
    'Periksa dan setujui di panel admin:',
    url('/admin'),
  ].join('\n');
  return deliver('sv.admin', r.requestCode, adminPhone(), message);
}

/** Admin memverifikasi pembayaran School Visit -> sekolah. */
function svIssued(r, { dpOnly = false } = {}) {
  const f = svFacts(r);
  const message = [
    dpOnly ? '*DP School Visit Diterima*' : '*Pembayaran School Visit Lunas*',
    '',
    `Halo ${r.picName || 'Bapak/Ibu'},`,
    `Kunjungan Kidversa ke ${r.schoolName} sudah terkonfirmasi.`,
    '',
    `Program : ${f.program}`,
    `Tanggal : ${f.date}, ${f.time}`,
    dpOnly ? `Sisa pelunasan: ${money(r.remainingAmount)} (paling lambat H-3).` : '',
    '',
    'Bukti kunjungan & invoice:',
    url(`/invoice/${encodeURIComponent(r.invoiceToken || '')}`),
    '',
    'Catatan: pembayaran yang sudah diverifikasi tidak dapat direfund.',
    '',
    'Sampai jumpa, Tim Kidversa School Visit',
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  return deliver('sv.school', r.requestCode, r.picPhone, message);
}

// ------------------------------------------------------------------ Fasilitator
/** Admin menjadwalkan fasilitator pada kunjungan: kabari fasilitator beserta datanya. */
function facilitatorAssigned(person, job, role = 'lead') {
  if (!person || !person.phone) return Promise.resolve({ sent: false, link: null, error: 'Nomor fasilitator kosong', to: 'facilitator' });
  const message = [
    `Halo ${person.name}, Anda dijadwalkan Admin Kidversa sebagai ${role === 'team' ? 'tim pos' : 'fasilitator utama'}.`,
    '',
    `Kegiatan : ${job.kind === 'school_visit' || job.sourceType === 'school_visit' ? 'School Visit' : 'Kunjungan Wisata'} - ${job.title}`,
    `Tanggal  : ${longDate(job.date)}${job.time ? `, pukul ${clock(job.time)}` : ''}`,
    `Lokasi   : ${job.locationName || job.venueName || '-'}`,
    `Rombongan: ${job.groupName || '-'} (${job.participants || 0} peserta)`,
    '',
    `Mohon konfirmasi "Bisa hadir" di beranda fasilitator: ${url('/fasilitator')}`,
    'Terima kasih.',
  ].join('\n');
  return deliver('facilitator.assign', job.key, person.phone, message);
}

/** Jalankan pengiriman tanpa menahan respons; hasil dicatat di outbox. */
function later(fn) {
  setImmediate(() => { Promise.resolve().then(fn).catch(() => {}); });
}

module.exports = {
  adminPhone,
  setAdminPhone,
  ticketRequested,
  ticketDecided,
  ticketPaid,
  ticketIssued,
  svRequested,
  svDecided,
  svPaid,
  svIssued,
  facilitatorAssigned,
  later,
  longDate,
};
