const scanOfficers = require('../models/scan-officer.model');
const { runScan } = require('./ticket.controller');

/**
 * Halaman Scan Tiket untuk petugas yang dipercaya pengelola wisata.
 *   - Akun User (guru/fasilitator/lainnya): /api/v1/scan/... (cookie guru)
 *   - Pemilik wisata mengatur daftar petugas: /api/v1/venue/scan-officers
 */

function asInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

/** GET /api/v1/scan/venues - wisata tempat akun ini boleh scan. */
function myVenues(req, res, next) {
  try {
    res.json({ success: true, data: { venues: scanOfficers.venuesForTeacher(req.teacher.id) } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/scan/venues/:venueId - scan QR E-Tiket PIC sebagai petugas. */
function scanAsOfficer(req, res, next) {
  const venueId = asInt(req.params.venueId);
  if (!venueId || !scanOfficers.isOfficer(req.teacher.id, venueId)) {
    return res.status(403).json({
      success: false,
      code: 'NOT_SCAN_OFFICER',
      message: 'Akun Anda belum bisa scan tiket di wisata ini. Yang bisa scan: fasilitator bersertifikat aktif di wisata ini, atau akun yang ditambahkan pengelola wisata.',
    });
  }
  return runScan(venueId, req.body || {}, { by: req.teacher.name, actorRole: 'petugas' }, res, next);
}

/** GET /api/v1/venue/scan-officers - pemilik wisata melihat petugas scan. */
function listOfficers(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        officers: scanOfficers.listForVenue(req.venue.id),
        facilitators: scanOfficers.listFacilitatorsForVenue(req.venue.id),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/venue/scan-officers { email } */
function addOfficer(req, res, next) {
  try {
    const officers = scanOfficers.add(req.venue.id, (req.body || {}).email, req.venueManager ? req.venueManager.name : null);
    res.status(201).json({ success: true, data: { officers, message: 'Petugas scan ditambahkan.' } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'OFFICER_INVALID', message: err.message });
    return next(err);
  }
}

/** DELETE /api/v1/venue/scan-officers/:id */
function removeOfficer(req, res, next) {
  try {
    const ok = scanOfficers.remove(asInt(req.params.id), req.venue.id);
    if (!ok) return res.status(404).json({ success: false, code: 'OFFICER_NOT_FOUND', message: 'Petugas tidak ditemukan.' });
    res.json({ success: true, data: { officers: scanOfficers.listForVenue(req.venue.id), message: 'Petugas scan dihapus.' } });
  } catch (err) {
    next(err);
  }
  return undefined;
}

module.exports = { myVenues, scanAsOfficer, listOfficers, addOfficer, removeOfficer };
