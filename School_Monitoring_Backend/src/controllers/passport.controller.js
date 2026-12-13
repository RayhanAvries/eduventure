const passport = require('../services/passport.service');
const journey = require('../services/journey.service');

/**
 * PassportController - Eduventure Journey Digital.
 *   GET  /api/v1/parent/passport          orang tua (kode akses / akun)
 *   POST /api/v1/parent/passport/reset    buat tautan QR baru
 *   GET  /api/v1/public/passport/:token   publik dari QR Adventure Card
 */

function parentPayload(child) {
  const token = passport.ensureToken(child.id);
  const book = passport.passportBook(child, { audience: 'parent' });
  return {
    passport: book,
    // Eduventure Journey Digital (pengganti tampilan paspor).
    lembar: journey.toChildBook(book),
    token,
    path: `/eduventure-journey/${token}`,
  };
}

function forParent(req, res, next) {
  try {
    res.json({ success: true, data: parentPayload(req.child) });
  } catch (err) {
    next(err);
  }
}

function resetForParent(req, res, next) {
  try {
    passport.resetToken(req.child.id);
    res.json({
      success: true,
      data: { ...parentPayload(req.child), message: 'Tautan baru dibuat. QR lama tidak berlaku lagi; cetak ulang kartunya.' },
    });
  } catch (err) {
    next(err);
  }
}

function savePhoto(req, res, next) {
  try {
    passport.setPhoto(req.child.id, (req.body || {}).photo);
    const fresh = require('../models/child.model').findById(req.child.id); // eslint-disable-line global-require
    res.json({ success: true, data: { ...parentPayload(fresh), message: 'Foto penjelajah tersimpan di Eduventure Journey Digital.' } });
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ success: false, code: 'PHOTO_INVALID', message: err.message });
    return next(err);
  }
}

function deletePhoto(req, res, next) {
  try {
    passport.removePhoto(req.child.id);
    const fresh = require('../models/child.model').findById(req.child.id); // eslint-disable-line global-require
    res.json({ success: true, data: { ...parentPayload(fresh), message: 'Pas foto dihapus.' } });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/parent/account/passports - rak Eduventure Journey Digital semua anak di akun. */
function familyForAccount(req, res, next) {
  try {
    res.json({ success: true, data: passport.familyShelf(req.parent.id) });
  } catch (err) {
    next(err);
  }
}

function forPublic(req, res, next) {
  try {
    const child = passport.findChildByToken(req.params.token);
    if (!child) {
      return res.status(404).json({ success: false, code: 'PASSPORT_NOT_FOUND', message: 'Eduventure Journey Digital tidak ditemukan atau tautannya sudah diganti.' });
    }
    const book = passport.passportBook(child, { audience: 'public' });
    return res.json({ success: true, data: { passport: book, lembar: journey.toChildBook(book) } });
  } catch (err) {
    return next(err);
  }
}

module.exports = { forParent, resetForParent, forPublic, savePhoto, deletePhoto, familyForAccount };
