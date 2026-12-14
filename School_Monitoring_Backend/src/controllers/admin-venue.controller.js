const venueModel = require('../models/venue.model');

/**
 * Admin Kidversa mengelola tempat wisata:
 *   - menambah wisata baru beserta akun pengelola pertamanya,
 *   - menambah lebih dari satu akun pengelola untuk satu wisata,
 *   - mengganti kata sandi, menonaktifkan, atau menghapus akun,
 *   - menghapus wisata.
 * Semua akun pengelola berperan sama (owner) dan masuk lewat halaman /mitra.
 */

function bad(res, message, status = 400) {
  return res.status(status).json({ success: false, message });
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function venueOr404(req, res) {
  const venue = venueModel.findVenueById(parseInt(req.params.venueId, 10));
  if (!venue) bad(res, 'Wisata tidak ditemukan.', 404);
  return venue;
}

function accounts(venueId) {
  return venueModel.listManagers(venueId).filter((m) => m.role === 'owner');
}

/** POST /admin/venues { venueName, city, ownerName, email, password } */
function createVenue(req, res, next) {
  try {
    const body = req.body || {};
    const venueName = String(body.venueName || '').trim();
    const city = String(body.city || '').trim();
    const ownerName = String(body.ownerName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (venueName.length < 3) return bad(res, 'Nama wisata minimal 3 huruf.');
    if (city.length < 3) return bad(res, 'Isi kota atau kabupaten.');
    if (ownerName.length < 3) return bad(res, 'Nama pengelola minimal 3 huruf.');
    if (!validEmail(email)) return bad(res, 'Email belum benar.');
    if (password.length < 6) return bad(res, 'Kata sandi minimal 6 karakter.');
    if (venueModel.findManagerByEmail(email)) return bad(res, 'Email ini sudah dipakai akun wisata lain.', 409);
    const venue = venueModel.createVenueWithOwner({
      venueName, city, ownerName, email, password, phone: body.phone, kind: body.kind || 'Eduwisata',
    });
    return res.status(201).json({ success: true, message: 'Wisata ditambahkan.', data: { venue: venueModel.shapeVenue(venue) } });
  } catch (err) {
    return next(err);
  }
}

/** DELETE /admin/venues/:venueId */
function deleteVenue(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return undefined;
    venueModel.deleteVenue(venue.id);
    return res.json({ success: true, message: `${venue.name} dihapus.` });
  } catch (err) {
    return next(err);
  }
}

/** GET /admin/venues/:venueId/accounts */
function listAccounts(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return undefined;
    return res.json({ success: true, data: { accounts: accounts(venue.id) } });
  } catch (err) {
    return next(err);
  }
}

/** POST /admin/venues/:venueId/accounts { name, email, password, phone } */
function createAccount(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return undefined;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (name.length < 3) return bad(res, 'Nama minimal 3 huruf.');
    if (!validEmail(email)) return bad(res, 'Email belum benar.');
    if (String(body.password || '').length < 6) return bad(res, 'Kata sandi minimal 6 karakter.');
    if (venueModel.findManagerByEmail(email)) return bad(res, 'Email ini sudah dipakai akun wisata.', 409);
    venueModel.createManager(venue.id, { name, email, password: body.password, phone: body.phone, role: 'owner' });
    return res.status(201).json({ success: true, message: 'Akun ditambahkan.', data: { accounts: accounts(venue.id) } });
  } catch (err) {
    return next(err);
  }
}

/** PUT /admin/venues/:venueId/accounts/:id { name?, password?, status? } */
function updateAccount(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return undefined;
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const list = accounts(venue.id);
    const target = list.find((a) => a.id === id);
    if (!target) return bad(res, 'Akun tidak ditemukan.', 404);
    if (body.status === 'inactive' && list.filter((a) => a.status === 'active' && a.id !== id).length === 0) {
      return bad(res, 'Sisakan minimal satu akun aktif untuk wisata ini.');
    }
    if (body.password !== undefined && String(body.password).length > 0 && String(body.password).length < 6) {
      return bad(res, 'Kata sandi minimal 6 karakter.');
    }
    venueModel.updateManager(id, venue.id, {
      name: body.name,
      password: body.password,
      status: body.status,
    });
    return res.json({ success: true, message: 'Akun diperbarui.', data: { accounts: accounts(venue.id) } });
  } catch (err) {
    return next(err);
  }
}

/** DELETE /admin/venues/:venueId/accounts/:id */
function deleteAccount(req, res, next) {
  try {
    const venue = venueOr404(req, res);
    if (!venue) return undefined;
    const id = parseInt(req.params.id, 10);
    const list = accounts(venue.id);
    if (!list.some((a) => a.id === id)) return bad(res, 'Akun tidak ditemukan.', 404);
    if (list.length <= 1) return bad(res, 'Wisata harus punya minimal satu akun.');
    venueModel.deleteManager(id, venue.id);
    return res.json({ success: true, message: 'Akun dihapus.', data: { accounts: accounts(venue.id) } });
  } catch (err) {
    return next(err);
  }
}

module.exports = { createVenue, deleteVenue, listAccounts, createAccount, updateAccount, deleteAccount };
