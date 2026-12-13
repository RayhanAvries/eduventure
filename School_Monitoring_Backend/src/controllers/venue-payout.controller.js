const venueModel = require('../models/venue.model');
const payoutModel = require('../models/venue-payout.model');

/** Laporan uang & setoran wisata: admin mengelola, pengelola wisata hanya melihat. */
function handle(res, next, err) {
  if (err && err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'PAYOUT_INVALID', message: err.message });
  return next(err);
}

function venueOr404(req, res) {
  const venue = venueModel.findVenueById(parseInt(req.params.venueId, 10));
  if (!venue) {
    res.status(404).json({ success: false, code: 'VENUE_NOT_FOUND', message: 'Wisata tidak ditemukan.' });
    return null;
  }
  return venue;
}

const range = (q) => ({ from: String(q.from || '').slice(0, 10) || null, to: String(q.to || '').slice(0, 10) || null });

/** GET /admin/venue-payouts - saldo setiap wisata. */
function adminOverview(req, res, next) {
  try {
    const venues = venueModel.db.prepare('SELECT * FROM portal_venues ORDER BY name').all();
    res.json({ success: true, data: { venues: payoutModel.overview(venues) } });
  } catch (err) { handle(res, next, err); }
}

/** GET /admin/venues/:venueId/payouts */
function adminSummary(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return;
    res.json({ success: true, data: payoutModel.summary(venue, range(req.query)) });
  } catch (err) { handle(res, next, err); }
}

/** POST /admin/venues/:venueId/payouts */
function adminCreate(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return;
    const payout = payoutModel.create(venue.id, req.body || {});
    res.status(201).json({ success: true, message: 'Setoran dicatat.', data: { payout } });
  } catch (err) { handle(res, next, err); }
}

/** DELETE /admin/venue-payouts/:id */
function adminRemove(req, res, next) {
  try {
    payoutModel.remove(parseInt(req.params.id, 10));
    res.json({ success: true, message: 'Setoran dihapus.' });
  } catch (err) { handle(res, next, err); }
}

/** PUT /admin/venues/:venueId/payout-settings */
function adminSettings(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return;
    payoutModel.saveSettings(venue.id, req.body || {});
    res.json({ success: true, message: 'Pengaturan setoran disimpan.', data: payoutModel.summary(venueModel.findVenueById(venue.id), range(req.query)) });
  } catch (err) { handle(res, next, err); }
}

/** GET /venue/payouts - laporan setoran untuk pengelola wisata (hanya baca). */
function venueSummary(req, res, next) {
  try {
    res.json({ success: true, data: payoutModel.summary(req.venue, range(req.query)) });
  } catch (err) { handle(res, next, err); }
}

module.exports = { adminOverview, adminSummary, adminCreate, adminRemove, adminSettings, venueSummary };
