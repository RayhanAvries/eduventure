const crypto = require('crypto');
const venueModel = require('../models/venue.model');

/**
 * LocalVenueService - jembatan venue yang dikelola DI DALAM portal.
 *
 * Venue eksternal (BPBD/EduVisit) tetap memakai `venue_client`. Venue baru
 * yang didaftarkan pemiliknya lewat `/pengelola-wisata` memakai data lokal: paket,
 * jadwal, dan persetujuan kunjungan tersimpan di database portal.
 */

function todayJakarta() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function makeBookingCode(venueCode) {
  const date = todayJakarta().replace(/-/g, '').slice(2);
  const random = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `VM-${String(venueCode || '').replace(/^VW-/, '')}-${date}-${random}`;
}

function listVenues() {
  return venueModel.listPublicVenues();
}

function findVenue(code) {
  const row = venueModel.findVenueByCode(code);
  if (!row || row.status !== 'active') return null;
  return row;
}

function info(row) {
  return venueModel.publicVenue(row);
}

/**
 * Katalog untuk guru (rombongan sekolah): hanya paket "Khusus sekolah" atau
 * "Umum & sekolah", jadwal yang sesuai paket tersebut, dan add-on sekolah.
 * Setiap jadwal membawa batas H- dari paketnya agar UI bisa menandai tanggal
 * yang sudah lewat batas pemesanan.
 */
function catalog(row) {
  // Program wisata membawa daftar wahananya agar sekolah tahu isi program sebelum memesan.
  let rides = [];
  try {
    rides = venueModel.db.prepare("SELECT id, name, description FROM portal_raport_indicators WHERE venue_id = ? AND status = 'active' ORDER BY sort_order ASC, id ASC").all(row.id);
  } catch (err) { rides = []; }
  const packages = venueModel.listPackages(row.id, { activeOnly: true })
    .filter((pkg) => venueModel.audienceAllows(pkg.audience, 'sekolah'))
    .map((pkg) => {
      const ids = (pkg.missionIds || []).map(Number);
      const list = ids.length ? rides.filter((r) => ids.includes(Number(r.id))) : rides;
      return { ...pkg, rides: list.map((r) => ({ id: r.id, name: r.name, description: r.description || '' })) };
    });
  const ids = new Set(packages.map((pkg) => Number(pkg.id)));
  // Jadwal khusus keluarga / pengunjung umum tidak ditawarkan ke rombongan sekolah.
  const sessions = venueModel.publicSessions(row.id)
    .filter((s) => venueModel.audienceAllows(s.audience, 'sekolah'))
    .filter((s) => !s.packageId || ids.has(Number(s.packageId)));
  return {
    venue: info(row),
    packages,
    sessions,
    calendar: venueModel.calendarInfo(row.id),
    addons: venueModel.listAddons(row.id, { activeOnly: true, buyer: 'sekolah' }),
    today: todayJakarta(),
  };
}

function findPackage(row, packageId) {
  return venueModel.findPackage(packageId, row.id);
}

function findSession(row, sessionId) {
  const session = venueModel.findSession(sessionId, row.id);
  if (!session) return null;
  return {
    ...session,
    booked: venueModel.bookedForSession(session.id),
    remaining: Math.max(0, Number(session.quota) - venueModel.bookedForSession(session.id)),
  };
}

/** Jumlah peserta yang sudah memakai kuota sesi (semua pengajuan aktif). */
function bookedForSession(sessionId) {
  return venueModel.bookedForSession(sessionId);
}

module.exports = {
  listVenues,
  findVenue,
  info,
  catalog,
  findPackage,
  findSession,
  bookedForSession,
  makeBookingCode,
  todayJakarta,
};
