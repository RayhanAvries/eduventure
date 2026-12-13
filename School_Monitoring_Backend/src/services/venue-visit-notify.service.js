const config = require('../config');
const { getDatabase } = require('../models/database');
const venueModel = require('../models/venue.model');
const { sendWhatsApp, waLink, normalizePhone } = require('./notification.service');

/**
 * Kabar kunjungan rombongan untuk pengelola wisata.
 *
 * Setelah Admin Kidversa mengonfirmasi pembayaran tiket rombongan, WhatsApp Admin
 * Kidversa mengirim pesan ke nomor WhatsApp wisata berisi ringkasan kunjungan dan
 * tautan ke halaman Kunjungan Sekolah (lengkap dengan Surat Kunjungan).
 *
 *   - Gateway WhatsApp diatur (Fonnte/gateway): pesan terkirim otomatis.
 *   - Belum diatur: tersedia tautan wa.me agar Admin mengirim dengan satu klik.
 * Hasil dicatat di tiket: venue_wa_status ('sent' | 'manual' | 'failed'), venue_wa_at, venue_wa_error.
 */

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function longDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[d.getUTCDay()]}, ${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

function clock(value) {
  return value ? String(value).slice(0, 5).replace(':', '.') : '';
}

/** Halaman satu kunjungan di Portal Pengelola Wisata. */
function visitUrl(row) {
  return `${config.portal.baseUrl}/pengelola-wisata?kunjungan=${encodeURIComponent(row.ticket_code)}`;
}

/** Nomor tujuan: WhatsApp wisata, atau nomor pemilik (owner) wisata. */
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

function buildMessage(row) {
  const db = getDatabase();
  const venue = venueModel.findVenueById(row.venue_id) || {};
  const session = row.session_id ? venueModel.findSession(row.session_id, row.venue_id) : null;
  const pkg = row.package_id ? venueModel.findPackage(row.package_id, row.venue_id) : null;
  const people = db.prepare('SELECT age FROM portal_ticket_participants WHERE ticket_id = ?').all(row.id);
  const kids = people.filter((p) => Number(p.age) < 18).length;
  const adults = people.length - kids;
  const group = row.institution_name || row.buyer_name || 'Rombongan';
  const time = [clock(row.start_time), clock(row.end_time)].filter(Boolean).join(' - ');
  const sessionText = [session && session.title, time ? `${time} WIB` : ''].filter(Boolean).join(', ');

  return [
    '*Kunjungan Rombongan Baru - Kidversa*',
    '',
    `Yth. Pengelola ${venue.name || 'Wisata'},`,
    'Pembayaran rombongan berikut sudah dikonfirmasi oleh Admin Kidversa:',
    '',
    `Rombongan : ${group}`,
    `Tanggal   : ${longDate(row.visit_date)}`,
    `Sesi      : ${sessionText || '-'}`,
    `Program   : ${(pkg && pkg.name) || row.title || '-'}`,
    `Peserta   : ${kids} anak${adults ? `, ${adults} pendamping` : ''}`,
    `PIC       : ${row.buyer_name || '-'}${row.buyer_phone ? ` (${row.buyer_phone})` : ''}`,
    `Kode      : ${row.ticket_code}`,
    '',
    'Data kunjungan sudah masuk ke menu Kunjungan Sekolah. Detail lengkap dan Surat Kunjungan:',
    visitUrl(row),
    '',
    'Terima kasih.',
    'Admin Kidversa',
  ].join('\n');
}

function record(rowId, status, error = null) {
  const ts = new Date().toISOString();
  getDatabase().prepare('UPDATE portal_tickets SET venue_wa_status = ?, venue_wa_at = ?, venue_wa_error = ? WHERE id = ?')
    .run(status, ts, error, rowId);
}

/** Tautan wa.me + pesan, tanpa mengirim. */
function manualLink(row) {
  const venue = venueModel.findVenueById(row.venue_id);
  const phone = venuePhone(venue);
  return { phone, link: phone ? waLink(phone, buildMessage(row)) : null };
}

/**
 * Kirim kabar ke wisata. Tidak pernah melempar error.
 * @returns {Promise<{sent:boolean, via:string, link:string|null, phone:string, error?:string}>}
 */
async function notifyVenue(row) {
  try {
    const venue = venueModel.findVenueById(row.venue_id);
    const phone = venuePhone(venue);
    if (!phone) {
      record(row.id, 'failed', 'Nomor WhatsApp wisata belum diisi di Profil Wisata.');
      return { sent: false, via: 'none', link: null, phone: '', error: 'Nomor WhatsApp wisata belum diisi di Profil Wisata.' };
    }
    const result = await sendWhatsApp(phone, buildMessage(row));
    if (result.sent) record(row.id, 'sent');
    else if (result.via === 'manual') record(row.id, 'manual', result.error || null);
    else record(row.id, 'failed', result.error || 'Gagal mengirim.');
    return { ...result, phone };
  } catch (err) {
    try { record(row.id, 'failed', err.message); } catch (e) { /* abaikan */ }
    return { sent: false, via: 'error', link: null, phone: '', error: err.message };
  }
}

module.exports = { notifyVenue, manualLink, buildMessage, visitUrl, record };
