const express = require('express');
const regions = require('../data/indonesia-regions');
const topics = require('../data/education-topics');
const venueModel = require('../models/venue.model');
const ticketModel = require('../models/ticket.model');
const address = require('../services/address.service');
const teacherMemberModel = require('../models/teacher-member.model');
const teacherTrainingModel = require('../models/teacher-training.model');
const passportController = require('../controllers/passport.controller');

/**
 * Rute PUBLIK tanpa login (dipakai landing page, form pendaftaran, peta).
 *
 *   GET /api/v1/regions?q=&province=&limit=     cari kabupaten/kota
 *   GET /api/v1/regions/provinces               38 provinsi + koordinat ibu kota
 *   GET /api/v1/public/venues?province=&city=&q= wisata aktif untuk peta
 *   GET /api/v1/public/venues/:code             detail lokasi + titik pos
 *   GET /api/v1/public/education-topics?province=  topik edukasi per wilayah (Pelatihan Guru Pemandu)
 *   GET /api/v1/public/address/districts?province=&city=            kecamatan
 *   GET /api/v1/public/address/villages?province=&city=&district=   kelurahan/desa + kode pos
 *   GET /api/v1/public/address/postal/:code                         wilayah dari kode pos
 *
 * Hanya data yang memang ditampilkan ke publik (tanpa kontak pribadi pengelola).
 */
const regionRouter = express.Router();
const publicRouter = express.Router();

regionRouter.get('/provinces', (req, res) => {
  res.json({ success: true, data: { provinces: regions.listProvinces(), totals: regions.TOTALS } });
});

regionRouter.get('/', (req, res) => {
  const results = regions.searchRegions({
    q: req.query.q,
    province: req.query.province,
    limit: req.query.limit,
  });
  res.json({ success: true, data: { regions: results, totals: regions.TOTALS } });
});

function publicMapVenue(venue) {
  return {
    id: venue.id,
    code: venue.code,
    name: venue.name,
    kind: venue.kind,
    city: venue.city,
    province: venue.province,
    address: venue.address,
    description: venue.description,
    latitude: venue.latitude,
    longitude: venue.longitude,
    mapZoom: venue.mapZoom,
    mapPins: venue.mapPins,
    packageCount: venue.packageCount,
    // Harga mulai dari jenis tiket wisata (bila sudah diatur).
    minPrice: ticketModel.minPrice(venue.id) ?? venue.minPrice,
    coverUrl: venue.coverUrl || null,
    hasPhotobooth: Boolean(venue.hasPhotobooth),
    managedByKidversa: Boolean(venue.managedByKidversa),
    managementLabel: venue.managementLabel || '',
  };
}

// E-tiket per pengunjung dari QR (kode acak 10 karakter).
publicRouter.get('/e-ticket/:token', require('../controllers/ticket.controller').publicEticket);
// Lembar Eduventure Journey dari QR e-tiket peserta (publik, tanpa data pemesan).
publicRouter.get('/journey/:token', require('../controllers/ticket.controller').publicJourney);
publicRouter.get('/journey-verify/:hash', require('../controllers/ticket.controller').verifyJourney);
publicRouter.get('/journey/:token/photos/:photoId', require('../controllers/ticket.controller').publicJourneyPhoto);

// Gambar produk Toko Kidversa yang diunggah Admin sebagai file gambar.
publicRouter.get('/store/items/:id/image', (req, res, next) => {
  try {
    const file = teacherMemberModel.storeItemImage(parseInt(req.params.id, 10));
    if (!file) return res.status(404).end();
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(file.buffer);
  } catch (err) {
    return next(err);
  }
});

// Lampiran materi LMS Pelatihan Fasilitator & Template/Verifikasi Sertifikat Resmi.
publicRouter.get('/training-modules/:id/attachment', (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!teacherTrainingModel.attachmentTokenOk(id, req.query.v, req.query.t)) return res.status(404).end();
    const file = teacherTrainingModel.moduleAttachmentFile(id);
    if (!file) return res.status(404).end();
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.name)}"`);
    return res.send(file.buffer);
  } catch (err) {
    return next(err);
  }
});

publicRouter.get('/training-certificate/template', (req, res, next) => {
  try {
    const img = teacherTrainingModel.certTemplateImage();
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(img.buffer);
  } catch (err) {
    return next(err);
  }
});

publicRouter.get('/training-certificates/:code', (req, res, next) => {
  try {
    const result = teacherTrainingModel.verifyCertificate(req.params.code);
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

// Foto sampul wisata (kotak gambar di peta halaman utama).
publicRouter.get('/venues/:code/cover', (req, res, next) => {
  try {
    const row = venueModel.findVenueByCode(req.params.code);
    const match = row && row.cover_image
      ? String(row.cover_image).match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)
      : null;
    if (!match || row.status !== 'active') return res.status(404).end();
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    return next(err);
  }
});

// Frame photobooth wisata (PNG transparan, dipasang di depan kamera).
publicRouter.get('/venues/:code/photobooth-frame', (req, res, next) => {
  try {
    const row = venueModel.findVenueByCode(req.params.code);
    const match = row && row.photobooth_frame
      ? String(row.photobooth_frame).match(/^data:(image\/png);base64,(.+)$/)
      : null;
    if (!match) return res.status(404).end();
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    return next(err);
  }
});

// Gambar latar kartu Surat Izin Petualang (desain Admin Kidversa).
publicRouter.get('/venues/:code/sip-card-bg', (req, res, next) => {
  try {
    const row = venueModel.findVenueByCode(req.params.code);
    const match = row && row.sip_card_bg
      ? String(row.sip_card_bg).match(/^data:(image\/(?:png|jpeg));base64,(.+)$/)
      : null;
    if (!match) return res.status(404).end();
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    return next(err);
  }
});

// Cap wisata (PNG transparan) untuk Eduventure Journey Digital.
publicRouter.get('/venues/:code/stamp', (req, res, next) => {
  try {
    const row = venueModel.findVenueByCode(req.params.code);
    const match = row && row.stamp_image
      ? String(row.stamp_image).match(/^data:(image\/png);base64,(.+)$/)
      : null;
    if (!match) return res.status(404).end();
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    return next(err);
  }
});

// Cap misi kecil (badge misi wisata) untuk Eduventure Journey Digital.
publicRouter.get('/venues/:code/missions/:id/badge', (req, res, next) => {
  try {
    const fs = require('fs'); // eslint-disable-line global-require
    const path = require('path'); // eslint-disable-line global-require
    const config = require('../config'); // eslint-disable-line global-require
    const raportModel = require('../models/raport.model'); // eslint-disable-line global-require
    const row = venueModel.findVenueByCode(req.params.code);
    const indicator = row ? raportModel.findIndicator(parseInt(req.params.id, 10), row.id) : null;
    if (!indicator || !indicator.badge_image) return res.status(404).end();
    const target = path.resolve(config.uploadsDir, indicator.badge_image);
    const badgeRoot = path.resolve(config.uploadsDir, 'badges');
    if (!target.startsWith(badgeRoot) || !fs.existsSync(target)) return res.status(404).end();
    res.setHeader('Content-Type', target.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(target);
  } catch (err) {
    return next(err);
  }
});

publicRouter.get('/venues', (req, res, next) => {
  try {
    const venues = venueModel.listMapVenues({
      province: req.query.province,
      city: req.query.city,
      q: req.query.q,
    }).map(publicMapVenue);
    res.json({ success: true, data: { venues } });
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/venues/:code', (req, res, next) => {
  try {
    const row = venueModel.findVenueByCode(req.params.code);
    if (!row || row.status !== 'active') {
      return res.status(404).json({ success: false, code: 'VENUE_NOT_FOUND', message: 'Wisata tidak ditemukan.' });
    }
    const match = venueModel.listMapVenues({}).find((v) => v.code === row.code);
    res.json({ success: true, data: { venue: publicMapVenue(match || venueModel.publicVenue(row)) } });
  } catch (err) {
    next(err);
  }
});

// Eduventure Journey Digital dari QR Adventure Card (token acak, data diringkas).
publicRouter.get('/passport/:token', passportController.forPublic);

publicRouter.get('/education-topics', (req, res) => {
  res.json({ success: true, data: { topics: topics.topicsForRegion(req.query.province) } });
});

// Profil kartu member dari QR (selalu data terbaru, tanpa kontak pribadi).
// Tier member yang aktif, untuk beranda. Mengikuti pengaturan admin (Member).
publicRouter.get('/member-plans', (req, res, next) => {
  try {
    const plans = teacherMemberModel.listPlans().map((p) => ({
      code: p.code,
      name: p.name,
      tagline: p.tagline,
      price: p.price,
      durationMonths: p.durationMonths,
      trainingDiscountPct: p.trainingDiscountPct,
      merchandiseDiscountPct: p.merchandiseDiscountPct,
      badge: p.badge,
      recommended: p.recommended,
      perks: Array.isArray(p.perks) ? p.perks : [],
    }));
    res.json({ success: true, data: { plans } });
  } catch (err) { next(err); }
});

publicRouter.get('/member-card/:token', (req, res) => {
  const profile = teacherMemberModel.publicCardProfile(req.params.token);
  if (!profile) {
    return res.status(404).json({
      success: false,
      code: 'MEMBER_CARD_NOT_FOUND',
      message: 'Kartu member tidak ditemukan. QR mungkin rusak atau kartu sudah diganti.',
    });
  }
  res.set('Cache-Control', 'no-store');
  return res.json({ success: true, data: { profile } });
});

function addressUnavailable(res) {
  return res.status(503).json({
    success: false,
    code: 'POSTAL_DATA_MISSING',
    message: 'Data kecamatan dan kode pos belum terpasang di server. Jalankan: node scripts/build-postal-data.js <kodepos.json>.',
  });
}

publicRouter.get('/address/districts', (req, res) => {
  if (!address.isAvailable()) return addressUnavailable(res);
  const { province = '', city = '' } = req.query;
  if (!province || !city) {
    return res.status(400).json({ success: false, code: 'ADDRESS_INCOMPLETE', message: 'Pilih provinsi dan kota/kabupaten terlebih dahulu.' });
  }
  return res.json({ success: true, data: { districts: address.listDistricts(province, city) } });
});

publicRouter.get('/address/villages', (req, res) => {
  if (!address.isAvailable()) return addressUnavailable(res);
  const { province = '', city = '', district = '' } = req.query;
  if (!province || !city || !district) {
    return res.status(400).json({ success: false, code: 'ADDRESS_INCOMPLETE', message: 'Pilih kecamatan terlebih dahulu.' });
  }
  return res.json({ success: true, data: { villages: address.listVillages(province, city, district) } });
});

publicRouter.get('/address/postal/:code', (req, res) => {
  if (!address.isAvailable()) return addressUnavailable(res);
  const code = String(req.params.code || '').trim();
  if (!/^\d{5}$/.test(code)) {
    return res.status(400).json({ success: false, code: 'INVALID_POSTAL_CODE', message: 'Kode pos harus 5 digit angka.' });
  }
  const matches = address.lookupPostalCode(code);
  if (!matches.length) {
    return res.status(404).json({ success: false, code: 'POSTAL_CODE_NOT_FOUND', message: `Kode pos ${code} tidak ditemukan. Periksa kembali atau pilih wilayah secara manual.` });
  }
  return res.json({ success: true, data: { matches } });
});

// Photobooth v2: dipanggil server photobooth memakai kode sesi dari portal.
const boothMisses = new Map();
function boothRoute(handler) {
  return (req, res, next) => {
    const now = Date.now();
    const miss = (boothMisses.get(req.ip) || []).filter((t) => now - t < 5 * 60 * 1000);
    if (miss.length >= 20) return res.status(429).json({ success: false, error: { message: 'Terlalu banyak kode salah. Coba lagi beberapa menit.' } });
    try {
      return res.json({ success: true, data: handler(require('../models/booth.model'), req) });
    } catch (err) {
      if (err.statusCode === 404) boothMisses.set(req.ip, [...miss, now]);
      if (!err.statusCode) return next(err);
      return res.status(err.statusCode).json({ success: false, error: { message: err.message } });
    }
  };
}
publicRouter.get('/booth-device', boothRoute((booth, req) => booth.deviceHome(req.get('x-booth-token'), req.query.semua === '1')));
publicRouter.get('/booth/:code', boothRoute((booth, req) => booth.publicSession(req.params.code)));
publicRouter.post('/booth/:code/scan', boothRoute((booth, req) => booth.scan(req.params.code, (req.body || {}).text)));
publicRouter.post('/booth/:code/photos', boothRoute((booth, req) => booth.addPhoto(req.params.code, (req.body || {}).image, (req.body || {}).childKeys)));

module.exports = { regionRouter, publicRouter };
