const authService = require('./auth.service');
const venueModel = require('../models/venue.model');
const config = require('../config');
const crypto = require('crypto');

/**
 * Sesi PENGELOLA WISATA (mitra).
 *
 * Cookie terpisah dari guru/kelapa sekolah: `nn.venue.sid`, ditandatangani
 * dengan kunci yang sama (HMAC). Payload memuat `mid` (manager id) dan
 * `vid` (venue id); server selalu memeriksa ulang status akun dan venue.
 */
const COOKIE = 'nn.venue.sid';

function issueCookie(res, manager, venue) {
  const token = authService.sign({
    mid: manager.id,
    vid: venue.id,
    role: manager.role,
    exp: Date.now() + config.portal.sessionTtlMs,
  });

  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: config.portal.sessionTtlMs,
    path: '/',
  });

  return token;
}

function clearCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

/**
 * Mode ADMIN KIDVERSA: admin mengelola wisata (jadwal, program, tiket, peta, profil)
 * dari panel /admin dengan header `x-admin-key` + `x-admin-venue`. Pengelola wisata
 * sendiri hanya melihat laporan, kunjungan, dan scan tiket.
 */
function adminKeyValid(req) {
  const provided = String((req.headers && req.headers['x-admin-key']) || '').trim();
  const expected = String((config.admin && config.admin.key) || '');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function adminSession(req) {
  const venueId = parseInt(String((req.headers && req.headers['x-admin-venue']) || ''), 10);
  if (!venueId || !adminKeyValid(req)) return null;
  const venue = venueModel.findVenueById(venueId);
  if (!venue) return null;
  const owner = venueModel.db
    ? venueModel.db.prepare("SELECT * FROM portal_venue_managers WHERE venue_id = ? AND role = 'owner' ORDER BY id LIMIT 1").get(venueId)
    : null;
  const manager = {
    ...(owner || { id: 0, venue_id: venueId, name: 'Admin Kidversa', email: null, status: 'active' }),
    role: 'owner',
    isAdmin: true,
  };
  return { manager, venue, admin: true };
}

function current(req) {
  const asAdmin = adminSession(req);
  if (asAdmin) return asAdmin;
  const raw = req.cookies ? req.cookies[COOKIE] : null;
  const payload = authService.verify(raw);
  if (!payload || !payload.mid || !payload.vid) return null;

  const manager = venueModel.findManagerById(payload.mid);
  if (!manager || manager.status !== 'active') return null;

  const venue = venueModel.findVenueById(payload.vid);
  if (!venue || venue.status !== 'active') return null;
  if (Number(manager.venue_id) !== Number(venue.id)) return null;

  return { manager, venue };
}

function requireManager(req, res, next) {
  const session = current(req);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'VENUE_UNAUTHORIZED',
      message: 'Sesi pengelola wisata tidak ditemukan atau sudah berakhir. Silakan masuk kembali.',
    });
  }
  req.venueManager = session.manager;
  req.venue = session.venue;
  req.venueAdmin = Boolean(session.admin);
  return next();
}

const ADMIN_MANAGED_MESSAGE = 'Pengaturan wisata dikelola Admin Kidversa. Hubungi Admin Kidversa bila ada yang perlu diubah.';

/** Pengaturan wisata (jadwal, program, tiket, peta, profil, tim) hanya lewat panel Admin Kidversa. */
function requireOwner(req, res, next) {
  if (!req.venueAdmin) {
    return res.status(403).json({ success: false, code: 'ADMIN_MANAGED', message: ADMIN_MANAGED_MESSAGE });
  }
  return next();
}

/** Profil wisata (nama, alamat, foto, info): hanya pemilik wisata sendiri. */
function requireProfileOwner(req, res, next) {
  if (!req.venueAdmin && req.venueManager && req.venueManager.role === 'owner') return next();
  return res.status(403).json({ success: false, code: 'OWNER_ONLY', message: 'Profil wisata diubah oleh pengelola wisata lewat akunnya sendiri.' });
}

/** Peta, bingkai photobooth, gambar cap: pemilik wisata (atau Admin Kidversa). */
function requireVenueOwner(req, res, next) {
  if (req.venueAdmin || (req.venueManager && req.venueManager.role === 'owner')) return next();
  return res.status(403).json({ success: false, code: 'OWNER_ONLY', message: 'Profil wisata hanya bisa diubah pemilik wisata.' });
}

/** Penilaian anak & pemberian badge hanya oleh fasilitator, bukan pemilik/admin wisata. */
const FACILITATOR_ONLY_MESSAGE = 'Tempat wisata tidak menilai dan tidak memberi badge. Penilaian dilakukan fasilitator lewat Menu Fasilitator di akun User.';

function isFacilitator(req) {
  return Boolean(req.venueManager && req.venueManager.role === 'fasilitator');
}

function requireFacilitator(req, res, next) {
  if (!isFacilitator(req)) {
    return res.status(403).json({ success: false, code: 'FACILITATOR_ONLY', message: FACILITATOR_ONLY_MESSAGE });
  }
  return next();
}

module.exports = {
  COOKIE,
  requireProfileOwner,
  ADMIN_MANAGED_MESSAGE,
  FACILITATOR_ONLY_MESSAGE,
  isFacilitator,
  requireFacilitator,
  issueCookie,
  clearCookie,
  current,
  requireManager,
  requireOwner,
  requireVenueOwner,
};
