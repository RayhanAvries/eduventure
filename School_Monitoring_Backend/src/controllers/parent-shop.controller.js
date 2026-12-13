const parentOrders = require('../models/parent-order.model');
const teacherModel = require('../models/teacher.model');

/**
 * ParentShopController - pembelian oleh orang tua di Portal Orang Tua.
 *
 * Identitas orang tua = kode akses anak (header `X-Parent-Code` atau body
 * `code`), divalidasi oleh middleware `attachChildByCode` sehingga `req.child`
 * selalu anak pemilik kode. Orang tua hanya dapat melihat dan mengubah
 * pesanan milik anak tersebut.
 */

function handle(res, next, err, code) {
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({ success: false, code, message: err.message });
  }
  return next(err);
}

function parentProfile(child, parent = null) {
  const teacher = teacherModel.findById(child.teacher_id);
  return {
    childName: child.name,
    className: child.class_name,
    schoolName: teacher ? teacher.school_name || '' : '',
    parentName: (parent && parent.name) || child.parent_name || '',
    parentPhone: (parent && parent.phone) || child.parent_phone || '',
    parentEmail: (parent && parent.email) || '',
    hasAccount: Boolean(parent),
  };
}

/** Isi kontak pesanan dari akun orang tua bila form tidak mengirimnya. */
function withAccountContact(req) {
  const body = { ...(req.body || {}) };
  if (req.parent) {
    body.parentName = body.parentName || req.parent.name;
    body.parentPhone = body.parentPhone || req.parent.phone;
    body.parentEmail = body.parentEmail || req.parent.email;
  }
  return body;
}

/** GET /parent/shop/venues - wisata yang terbuka untuk umum/keluarga. */
function venues(req, res, next) {
  try {
    res.json({
      success: true,
      data: { profile: parentProfile(req.child, req.parent) },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /parent/shop/activities - kunjungan sekolah & School Visit anak. */
function activities(req, res, next) {
  try {
    res.json({
      success: true,
      data: { ...parentOrders.schoolActivities(req.child), profile: parentProfile(req.child, req.parent) },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /parent/shop/orders */
function orders(req, res, next) {
  try {
    res.json({ success: true, data: { orders: parentOrders.listForChild(req.child.id) } });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /parent/shop/orders
 * Body: { kind: 'wisata' | 'trip_addon' | 'school_visit', ...pilihan }
 */
function createOrder(req, res, next) {
  try {
    const body = withAccountContact(req);
    const kind = String(body.kind || '').trim();
    let order;
    if (kind === 'trip_addon') order = parentOrders.createTripAddonOrder(req.child, body);
    else if (kind === 'school_visit') order = parentOrders.createSchoolVisitOrder(req.child, body);
    else {
      return res.status(400).json({ success: false, code: 'ORDER_KIND_INVALID', message: 'Jenis pesanan tidak dikenal.' });
    }

    let message;
    if (order.status === 'reserved') {
      message = order.total > 0
        ? `Pesanan ${order.orderCode} tercatat. Bayar di lokasi saat datang dengan menunjukkan kode pesanan ini.`
        : `Pesanan ${order.orderCode} tercatat.`;
    } else if (order.status === 'paid') {
      message = `Pesanan ${order.orderCode} tercatat tanpa biaya.`;
    } else {
      message = `Pesanan ${order.orderCode} dibuat. Silakan transfer lalu kirim bukti pembayaran.`;
    }
    return res.status(201).json({ success: true, data: { order, message } });
  } catch (err) {
    return handle(res, next, err, 'ORDER_INVALID');
  }
}

/** POST /parent/shop/orders/:orderCode/proof  Body: { senderName, proofReference, transferDate, proofNote } */
function submitProof(req, res, next) {
  try {
    const order = parentOrders.submitProof(req.params.orderCode, req.child.id, req.body || {});
    res.json({
      success: true,
      data: {
        order,
        message: `Bukti pembayaran terkirim. ${order.verifierLabel} akan memeriksa dan mengonfirmasi pesanan Anda.`,
      },
    });
  } catch (err) {
    handle(res, next, err, 'PROOF_INVALID');
  }
}

/** POST /parent/shop/orders/:orderCode/cancel */
function cancelOrder(req, res, next) {
  try {
    const order = parentOrders.cancelByParent(req.params.orderCode, req.child.id);
    res.json({ success: true, data: { order, message: `Pesanan ${order.orderCode} dibatalkan.` } });
  } catch (err) {
    handle(res, next, err, 'CANCEL_INVALID');
  }
}

function sendDataImage(res, image) {
  const m = image && String(image).match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return res.status(404).json({ success: false, code: 'PHOTO_NOT_FOUND', message: 'Foto tidak ditemukan.' });
  res.setHeader('Content-Type', m[1]);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  return res.send(Buffer.from(m[2], 'base64'));
}

/** GET /parent/photos/:id/:key - gambar foto (tautan berkunci acak). */
function orderPhotoImage(req, res, next) {
  try {
    return sendDataImage(res, parentOrders.photoImage(parseInt(req.params.id, 10), req.params.key));
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  orderPhotoImage,
  venues,
  activities,
  orders,
  createOrder,
  submitProof,
  cancelOrder,
};
