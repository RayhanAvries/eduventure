const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const schoolModel = require('../models/school.model');
const venueModel = require('../models/venue.model');
const accountDirectory = require('../models/account-directory.model');
const teacherTraining = require('../models/teacher-training.model');
const schoolVisitModel = require('../models/school-visit.model');
const waInvoice = require('../services/school-visit-wa.service');
const subscriptionModel = require('../models/subscription.model');
const transactionLedger = require('../services/transaction-ledger.service');
const parentOrders = require('../models/parent-order.model');

/**
 * AdminController - SUPERADMIN KIDVERSA.
 *
 * Mengelola lisensi sekolah (konsep berbayar): daftar sekolah, aktivasi,
 * perpanjangan, dan penangguhan. Dilindungi kunci admin
 * (`PORTAL_ADMIN_KEY`, header `x-admin-key`).
 */

function safeAdminMatch(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireAdminKey(req, res, next) {
  // Hanya dari header: kunci di URL atau isi form bisa tercatat di log dan riwayat peramban.
  const provided = String((req.headers && req.headers['x-admin-key']) || '').trim();

  if (!safeAdminMatch(provided, config.admin.key)) {
    return res.status(401).json({
      success: false,
      code: 'ADMIN_UNAUTHORIZED',
      message: 'Kode akses admin tidak valid.',
    });
  }
  return next();
}

/** POST /api/v1/admin/auth/verify - verifikasi kode akses pada halaman login /admin. */
function verifyAdminLogin(req, res) {
  const provided = String((req.body && req.body.key) || '').trim();
  if (!safeAdminMatch(provided, config.admin.key)) {
    return res.status(401).json({
      success: false,
      code: 'ADMIN_UNAUTHORIZED',
      message: 'Kode akses admin tidak sesuai. Periksa kembali kode acak dari server.',
    });
  }
  return res.json({
    success: true,
    data: { authenticated: true, admin: config.admin.name },
  });
}

/** POST /api/v1/admin/auth/rotate - buat kode akses acak baru untuk /admin. */
function rotateAdminAccessKey(req, res) {
  const nextKey = config.admin.rotateKey();
  console.log(`[Portal] Admin (/admin) : Kode akses diputar -> ${nextKey}`);
  return res.json({
    success: true,
    data: {
      adminKey: nextKey,
      message: 'Kode akses acak baru berhasil dibuat dan disimpan.',
    },
  });
}

/** GET /api/v1/admin/schools */
function listSchools(req, res, next) {
  try {
    const rows = schoolModel.listAll({ status: req.query.status });
    res.json({
      success: true,
      data: {
        schools: rows.map((row) => ({
          ...schoolModel.toPublicSchool(row),
          teacherCount: schoolModel.countTeachers(row.id),
        })),
        admin: config.admin.name,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/schools/:id/license */
function setLicense(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const status = String(body.status || 'active');
    if (!['active', 'suspended', 'pending'].includes(status)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_STATUS',
        message: 'Status lisensi harus active, suspended, atau pending.',
      });
    }

    const updated = schoolModel.setLicense(id, {
      status,
      planTier: body.plan_tier || body.planTier,
      months: body.months,
      approvedBy: config.admin.name,
      notes: body.notes,
    });

    if (!updated) {
      return res.status(404).json({
        success: false,
        code: 'SCHOOL_NOT_FOUND',
        message: 'Sekolah tidak ditemukan.',
      });
    }

    res.json({
      success: true,
      data: {
        school: schoolModel.toPublicSchool(updated),
        message: status === 'active'
          ? `Lisensi ${updated.name} diaktifkan.`
          : `Status ${updated.name} diubah menjadi ${status}.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/accounts */
function listAccounts(req, res, next) {
  try {
    const data = accountDirectory.listAccounts();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/venues */
function listVenues(req, res, next) {
  try {
    res.json({
      success: true,
      data: { venues: venueModel.listVenues({ status: 'active' }) },
    });
  } catch (err) {
    next(err);
  }
}

function sipCardVenue(v) {
  return {
    id: v.id,
    code: v.code,
    name: v.name,
    kind: v.kind,
    city: v.city,
    status: v.status,
    stampImageUrl: v.stampImageUrl,
    coverUrl: v.coverUrl,
    sipCard: v.sipCard,
  };
}

/** PUT/DELETE /api/v1/admin/sip-cards/:venueId/stamp - cap digital wisata (PNG). */
function saveVenueStamp(req, res, next) {
  try {
    const id = parseInt(req.params.venueId, 10);
    if (!venueModel.findVenueById(id)) {
      return res.status(404).json({ success: false, code: 'VENUE_NOT_FOUND', message: 'Wisata tidak ditemukan.' });
    }
    const remove = req.method === 'DELETE';
    const image = remove ? null : String((req.body && req.body.image) || '');
    if (!remove && !image) {
      return res.status(400).json({ success: false, code: 'IMAGE_REQUIRED', message: 'Pilih gambar cap dulu.' });
    }
    venueModel.setStampImage(id, image);
    const venue = venueModel.listVenues().find((v) => v.id === id);
    return res.json({ success: true, data: { venue: sipCardVenue(venue) } });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/admin/sip-cards - semua wisata beserta desain kartu Surat Izin Petualang. */
function listSipCards(req, res, next) {
  try {
    const venues = venueModel.listVenues().map(sipCardVenue);
    res.json({ success: true, data: { venues } });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/v1/admin/sip-cards/:venueId
 * Body: { design: {...}, background?: dataUrl | null }
 * background tidak dikirim = gambar latar tetap; null = dihapus.
 */
function updateSipCard(req, res, next) {
  try {
    const id = parseInt(req.params.venueId, 10);
    const current = venueModel.findVenueById(id);
    if (!current) {
      return res.status(404).json({ success: false, code: 'VENUE_NOT_FOUND', message: 'Wisata tidak ditemukan.' });
    }
    const body = req.body || {};
    const hasBg = Object.prototype.hasOwnProperty.call(body, 'background');
    const row = venueModel.setSipCard(id, body.design || {}, hasBg ? body.background : undefined);
    const shaped = venueModel.shapeVenue(row);
    return res.json({
      success: true,
      data: {
        venue: { id: shaped.id, code: shaped.code, name: shaped.name, kind: shaped.kind, city: shaped.city, status: shaped.status, stampImageUrl: shaped.stampImageUrl, coverUrl: shaped.coverUrl, sipCard: shaped.sipCard },
        message: `Desain kartu SIP ${shaped.name} tersimpan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
}

/** GET /api/v1/admin/school-visit-teachers - guru pemandu tersertifikasi yang bisa ditugaskan. */
function listSchoolVisitTeachers(req, res, next) {
  try {
    res.json({ success: true, data: { teachers: teacherTraining.listCertifiedTeachers() } });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/school-visits */
function listSchoolVisits(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        requests: schoolVisitModel.listRequests({ status: req.query.status || null }),
        stats: schoolVisitModel.stats(),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/school-visits/:id/payment */
async function markSchoolVisitPayment(req, res, next) {
  try {
    const body = req.body || {};
    const status = ['waived', 'rejected', 'dp_paid'].includes(body.status) ? body.status : 'paid';
    const request = schoolVisitModel.markPayment(parseInt(req.params.id, 10), {
      status,
      adminNotes: body.admin_notes,
      reason: body.reason,
    });
    if (!request) {
      return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Permintaan tidak ditemukan.' });
    }
    // Kabari pemesan lewat WhatsApp: DP diterima / lunas (invoice terbaru).
    // eslint-disable-next-line global-require
    const flowNotify = require('../services/booking-flow-notify.service');
    const wa = status === 'dp_paid' || status === 'paid'
      ? await flowNotify.svIssued(request, { dpOnly: status === 'dp_paid' })
      : null;
    res.json({
      success: true,
      data: {
        request,
        wa,
        message: status === 'waived'
          ? 'Biaya School Visit dibebaskan dan lampiran gambar bukti dihapus.'
          : status === 'rejected'
            ? 'Konfirmasi pembayaran School Visit ditolak.'
            : status === 'dp_paid'
              ? 'Pembayaran DP 50% disetujui. Gambar bukti transfer otomatis dihapus dari server.'
              : 'Pembayaran School Visit ditandai LUNAS dan gambar bukti transfer otomatis dihapus dari server.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/school-visits/:id/approve */
async function approveSchoolVisit(req, res, next) {
  try {
    const body = req.body || {};
    const request = schoolVisitModel.approve(parseInt(req.params.id, 10), {
      scheduledDate: body.scheduled_date,
      scheduledTime: body.scheduled_time,
      teacherId: body.teacher_id,
      adminNotes: body.admin_notes,
    });
    // eslint-disable-next-line global-require
    const wa = await require('../services/booking-flow-notify.service').svDecided(request, true);
    res.json({
      success: true,
      data: { request, wa, message: 'School Visit disetujui. Sekolah menerima WhatsApp berisi tagihan.' },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'SCHOOL_VISIT_FAILED', message: err.message });
    }
    next(err);
  }
}

function svError(res, err, next, code = 'SCHOOL_VISIT_FAILED') {
  if (err.statusCode) return res.status(err.statusCode).json({ success: false, code, message: err.message });
  return next(err);
}

/** POST /api/v1/admin/school-visits - Admin membuat School Visit untuk sekolah. */
function createSchoolVisitByAdmin(req, res, next) {
  try {
    const request = schoolVisitModel.adminCreate(req.body || {});
    // eslint-disable-next-line global-require
    require('./school-visit.controller').deliverInvoiceInBackground(request.id, 'created');
    res.status(201).json({
      success: true,
      data: {
        request,
        message: request.status === 'approved'
          ? `School Visit ${request.schoolName} dijadwalkan ${request.scheduledDate} pukul ${request.scheduledTime}.`
          : `School Visit ${request.schoolName} dibuat. Tugaskan guru pemandu untuk mengunci jadwal.`,
      },
    });
  } catch (err) {
    svError(res, err, next);
  }
}

/** POST /api/v1/admin/school-visits/:id/whatsapp - kirim invoice ke WhatsApp pemesan. */
async function sendSchoolVisitWhatsApp(req, res, next) {
  try {
    const request = schoolVisitModel.findRequestById(parseInt(req.params.id, 10));
    if (!request) return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Permintaan tidak ditemukan.' });
    const result = await waInvoice.sendInvoice(request, 'manual');
    const updated = schoolVisitModel.recordWhatsApp(request.id, result);
    return res.status(result.sent ? 200 : 502).json({
      success: result.sent,
      code: result.sent ? undefined : 'WA_FAILED',
      message: result.sent
        ? `Invoice dikirim ke WhatsApp ${result.target}${result.withPdf ? ' (PDF terlampir)' : ' (dengan tautan unduh PDF)'}.`
        : `Gagal mengirim ke WhatsApp: ${result.error}`,
      data: { request: updated },
    });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/admin/whatsapp-status - status akun Fonnte. */
async function whatsappStatus(req, res, next) {
  try {
    const cap = await waInvoice.capability(true);
    res.json({
      success: true,
      data: {
        enabled: waInvoice.enabled(),
        connected: Boolean(cap.connected),
        attachment: Boolean(cap.attachment),
        package: cap.package || '',
        quota: cap.quota || '',
        error: cap.error || null,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/admin/school-visits/:id/schedule - ubah tanggal/jam/guru. */
function rescheduleSchoolVisit(req, res, next) {
  try {
    const body = req.body || {};
    const request = schoolVisitModel.reschedule(parseInt(req.params.id, 10), {
      date: body.date, time: body.time, teacherId: body.teacher_id,
    });
    res.json({ success: true, data: { request, message: 'Jadwal School Visit diperbarui.' } });
  } catch (err) {
    svError(res, err, next);
  }
}

/** GET /api/v1/admin/school-visit-children?school_id= - anak peserta yang bisa dipilih. */
function listSchoolVisitChildren(req, res, next) {
  try {
    const schoolId = parseInt(req.query.school_id, 10);
    res.json({ success: true, data: { children: schoolId ? schoolVisitModel.schoolChildren(schoolId) : [] } });
  } catch (err) {
    next(err);
  }
}

/** GET/PUT /api/v1/admin/school-visit-star-scale - arti bintang 1-5. */
function getSchoolVisitStarScale(req, res, next) {
  try {
    res.json({ success: true, data: { levels: schoolVisitModel.getStarScale() } });
  } catch (err) {
    next(err);
  }
}

function updateSchoolVisitStarScale(req, res, next) {
  try {
    const levels = schoolVisitModel.updateStarScale((req.body || {}).levels);
    res.json({ success: true, data: { levels, message: 'Arti bintang 1-5 tersimpan.' } });
  } catch (err) {
    svError(res, err, next, 'STAR_SCALE_INVALID');
  }
}

/** POST /api/v1/admin/school-visits/:id/reject */
async function rejectSchoolVisit(req, res, next) {
  try {
    const request = schoolVisitModel.reject(parseInt(req.params.id, 10), {
      adminNotes: (req.body || {}).admin_notes,
    });
    if (!request) {
      return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Permintaan tidak ditemukan.' });
    }
    // eslint-disable-next-line global-require
    const wa = await require('../services/booking-flow-notify.service').svDecided(request, false, (req.body || {}).admin_notes || '');
    res.json({ success: true, data: { request, wa, message: 'Permintaan School Visit ditolak. Sekolah sudah dikabari.' } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/school-visits/:id/complete */
function completeSchoolVisit(req, res, next) {
  try {
    const request = schoolVisitModel.complete(parseInt(req.params.id, 10));
    if (!request) {
      return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Permintaan tidak ditemukan.' });
    }
    res.json({ success: true, data: { request, message: 'School Visit ditandai selesai.' } });
  } catch (err) {
    next(err);
  }
}

/** GET/POST /api/v1/admin/school-visit-programs */
function listSchoolVisitPrograms(req, res, next) {
  try {
    res.json({
      success: true,
      data: { programs: schoolVisitModel.listPrograms() },
    });
  } catch (err) {
    next(err);
  }
}

function createSchoolVisitProgram(req, res, next) {
  try {
    const body = req.body || {};
    if (String(body.title || '').trim().length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_TITLE', message: 'Judul program minimal 3 karakter.' });
    }
    const program = schoolVisitModel.createProgram(body);
    res.status(201).json({
      success: true,
      data: { program: schoolVisitModel.shapeProgram(program), message: 'Program School Visit dibuat.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode program sudah dipakai.' });
    }
    next(err);
  }
}

function updateSchoolVisitProgram(req, res, next) {
  try {
    const program = schoolVisitModel.updateProgram(parseInt(req.params.id, 10), req.body || {});
    if (!program) {
      return res.status(404).json({ success: false, code: 'PROGRAM_NOT_FOUND', message: 'Program tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: { program: schoolVisitModel.shapeProgram(program), message: 'Program diperbarui.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode program sudah dipakai.' });
    }
    next(err);
  }
}

function deleteSchoolVisitProgram(req, res, next) {
  try {
    const removed = schoolVisitModel.deleteProgram(parseInt(req.params.id, 10));
    if (!removed) {
      return res.status(404).json({ success: false, code: 'PROGRAM_NOT_FOUND', message: 'Program tidak ditemukan.' });
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ success: false, code: 'PROGRAM_USED', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/admin/school-visits/:id */
function detailSchoolVisit(req, res, next) {
  try {
    const detail = schoolVisitModel.detailForAdmin(parseInt(req.params.id, 10));
    if (!detail) {
      return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Permintaan tidak ditemukan.' });
    }
    res.json({ success: true, data: detail });
  } catch (err) {
    next(err);
  }
}

/** GET/POST /api/v1/admin/school-visit-indicators */
function listSchoolVisitIndicators(req, res, next) {
  try {
    res.json({
      success: true,
      data: { indicators: schoolVisitModel.listIndicators() },
    });
  } catch (err) {
    next(err);
  }
}

function createSchoolVisitIndicator(req, res, next) {
  try {
    const body = req.body || {};
    if (String(body.name || '').trim().length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Nama misi minimal 3 karakter.' });
    }
    const indicator = schoolVisitModel.createIndicator(body);
    res.status(201).json({
      success: true,
      data: { indicator: schoolVisitModel.shapeIndicator(indicator), message: 'Misi School Visit dibuat.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode misi sudah dipakai.' });
    }
    next(err);
  }
}

function updateSchoolVisitIndicator(req, res, next) {
  try {
    const indicator = schoolVisitModel.updateIndicator(parseInt(req.params.id, 10), req.body || {});
    if (!indicator) {
      return res.status(404).json({ success: false, code: 'INDICATOR_NOT_FOUND', message: 'Misi tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: { indicator: schoolVisitModel.shapeIndicator(indicator), message: 'Misi diperbarui.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode misi sudah dipakai.' });
    }
    next(err);
  }
}

function svBadgeDir() {
  const dir = path.join(config.uploadsDir, 'sv-badges');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function removeSvBadgeFile(relPath) {
  if (!relPath) return;
  try {
    const target = path.resolve(config.uploadsDir, relPath);
    const root = path.resolve(config.uploadsDir, 'sv-badges');
    if (target.startsWith(root) && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch (err) { /* abaikan */ }
}

/* -------------------------------------------------------------------------
 * RUANG & FASILITAS SCHOOL VISIT
 * ----------------------------------------------------------------------- */
function listSchoolVisitFacilities(req, res, next) {
  try {
    res.json({ success: true, data: { facilities: schoolVisitModel.getFacilityOptions() } });
  } catch (err) {
    next(err);
  }
}

function saveSchoolVisitFacilities(req, res, next) {
  try {
    const facilities = schoolVisitModel.saveFacilityOptions((req.body || {}).facilities);
    res.json({ success: true, data: { facilities, message: 'Daftar ruang & fasilitas tersimpan.' } });
  } catch (err) {
    svError(res, err, next, 'FACILITY_INVALID');
  }
}

/* -------------------------------------------------------------------------
 * QRIS SCHOOL VISIT
 * ----------------------------------------------------------------------- */
function qrisPayload(item) {
  return item ? {
    code: item.code,
    label: item.label,
    merchantName: item.merchantName,
    active: item.enabled,
    hasImage: Boolean(item.image),
    imageUrl: item.imageUrl,
    updatedAt: item.updatedAt,
  } : null;
}

function saveQrisImage(file) {
  if (!file) return null;
  const dir = path.join(config.uploadsDir, 'sv-qris');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const ext = file.mimetype === 'image/png' ? '.png' : '.jpg';
  const fileName = path.join('sv-qris', `qris-${crypto.randomBytes(6).toString('hex')}${ext}`);
  fs.writeFileSync(path.join(config.uploadsDir, fileName), file.buffer);
  return fileName;
}

function removeQrisFile(relPath) {
  if (!relPath) return;
  try {
    const target = path.resolve(config.uploadsDir, relPath);
    const root = path.resolve(config.uploadsDir, 'sv-qris');
    if (target.startsWith(root) && fs.existsSync(target)) fs.unlinkSync(target);
  } catch (err) { /* abaikan */ }
}

function listSchoolVisitQris(req, res, next) {
  try {
    res.json({ success: true, data: { qris: schoolVisitModel.listQris({ includeInactive: true }).map(qrisPayload) } });
  } catch (err) {
    next(err);
  }
}

function createSchoolVisitQris(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'QRIS_IMAGE_REQUIRED', message: 'Unggah gambar QRIS (PNG/JPG).' });
    }
    const body = req.body || {};
    const image = saveQrisImage(req.file);
    const { item } = schoolVisitModel.upsertQris(null, {
      label: body.label, merchantName: body.merchantName, active: body.active !== undefined ? body.active : true, image,
    });
    res.status(201).json({ success: true, data: { qris: qrisPayload(item), message: 'QRIS ditambahkan.' } });
  } catch (err) {
    svError(res, err, next, 'QRIS_INVALID');
  }
}

function updateSchoolVisitQris(req, res, next) {
  try {
    const body = req.body || {};
    const image = saveQrisImage(req.file);
    const { item, previousImage } = schoolVisitModel.upsertQris(String(req.params.code || '').toUpperCase(), {
      label: body.label, merchantName: body.merchantName, active: body.active, image,
    });
    removeQrisFile(previousImage);
    res.json({ success: true, data: { qris: qrisPayload(item), message: 'QRIS diperbarui.' } });
  } catch (err) {
    svError(res, err, next, 'QRIS_INVALID');
  }
}

function deleteSchoolVisitQris(req, res, next) {
  try {
    const removed = schoolVisitModel.deleteQris(String(req.params.code || '').toUpperCase());
    if (!removed) return res.status(404).json({ success: false, code: 'QRIS_NOT_FOUND', message: 'QRIS tidak ditemukan.' });
    removeQrisFile(removed.image);
    res.json({ success: true, data: { message: 'QRIS dihapus.' } });
  } catch (err) {
    next(err);
  }
}

/* -------------------------------------------------------------------------
 * TANDA TANGAN INVOICE SCHOOL VISIT
 * ----------------------------------------------------------------------- */
function signatureDataUrl(relPath) {
  if (!relPath) return null;
  try {
    const target = path.resolve(config.uploadsDir, relPath);
    const root = path.resolve(config.uploadsDir, 'sv-signature');
    if (!target.startsWith(root) || !fs.existsSync(target)) return null;
    const mime = target.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${fs.readFileSync(target).toString('base64')}`;
  } catch (err) {
    return null;
  }
}

function removeSignatureFile(relPath) {
  if (!relPath) return;
  try {
    const target = path.resolve(config.uploadsDir, relPath);
    const root = path.resolve(config.uploadsDir, 'sv-signature');
    if (target.startsWith(root) && fs.existsSync(target)) fs.unlinkSync(target);
  } catch (err) { /* abaikan */ }
}

function signaturePayload(sig, message) {
  return {
    signature: {
      name: sig.name,
      title: sig.title,
      city: sig.city,
      hasImage: Boolean(sig.image),
      imageDataUrl: signatureDataUrl(sig.image),
      updatedAt: sig.updatedAt,
    },
    message,
  };
}

// ---- Tanda tangan CEO Kidversa pada Surat Kunjungan ----------------------
function getLetterSigner(req, res, next) {
  try {
    res.json({ success: true, data: signaturePayload(schoolVisitModel.getLetterSigner()) });
  } catch (err) {
    next(err);
  }
}

function updateLetterSigner(req, res, next) {
  try {
    const body = req.body || {};
    const sig = schoolVisitModel.saveLetterSigner({ name: body.name, title: body.title, city: body.city });
    res.json({ success: true, data: signaturePayload(sig, 'Penanda tangan Surat Kunjungan tersimpan.') });
  } catch (err) {
    next(err);
  }
}

function uploadLetterSignature(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'SIGNATURE_REQUIRED', message: 'Pilih gambar tanda tangan PNG atau JPG.' });
    }
    const dir = path.join(config.uploadsDir, 'sv-signature');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const ext = req.file.mimetype === 'image/png' ? '.png' : '.jpg';
    const fileName = path.join('sv-signature', `ceo-${crypto.randomBytes(6).toString('hex')}${ext}`);
    fs.writeFileSync(path.join(config.uploadsDir, fileName), req.file.buffer);
    const current = schoolVisitModel.getLetterSigner();
    const sig = schoolVisitModel.saveLetterSigner({ image: fileName });
    removeSignatureFile(current.image);
    res.json({ success: true, data: signaturePayload(sig, 'Tanda tangan CEO berhasil diunggah.') });
  } catch (err) {
    next(err);
  }
}

function deleteLetterSignature(req, res, next) {
  try {
    const current = schoolVisitModel.getLetterSigner();
    removeSignatureFile(current.image);
    const sig = schoolVisitModel.saveLetterSigner({ image: null });
    res.json({ success: true, data: signaturePayload(sig, 'Tanda tangan CEO dihapus.') });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/school-visit-invoice-signature */
function getInvoiceSignature(req, res, next) {
  try {
    res.json({ success: true, data: signaturePayload(schoolVisitModel.getInvoiceSignature()) });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/admin/school-visit-invoice-signature - nama & jabatan penanda tangan. */
function updateInvoiceSignature(req, res, next) {
  try {
    const body = req.body || {};
    const sig = schoolVisitModel.saveInvoiceSignature({ name: body.name, title: body.title, city: body.city });
    res.json({ success: true, data: signaturePayload(sig, 'Penanda tangan invoice tersimpan.') });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/school-visit-invoice-signature/image */
function uploadInvoiceSignature(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'SIGNATURE_REQUIRED', message: 'Pilih gambar tanda tangan PNG atau JPG.' });
    }
    const dir = path.join(config.uploadsDir, 'sv-signature');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const ext = req.file.mimetype === 'image/png' ? '.png' : '.jpg';
    const fileName = path.join('sv-signature', `ttd-${crypto.randomBytes(6).toString('hex')}${ext}`);
    fs.writeFileSync(path.join(config.uploadsDir, fileName), req.file.buffer);
    const current = schoolVisitModel.getInvoiceSignature();
    const sig = schoolVisitModel.saveInvoiceSignature({ image: fileName });
    removeSignatureFile(current.image);
    res.json({ success: true, data: signaturePayload(sig, 'Tanda tangan berhasil diunggah.') });
  } catch (err) {
    next(err);
  }
}

/** DELETE /api/v1/admin/school-visit-invoice-signature/image */
function deleteInvoiceSignature(req, res, next) {
  try {
    const current = schoolVisitModel.getInvoiceSignature();
    removeSignatureFile(current.image);
    const sig = schoolVisitModel.saveInvoiceSignature({ image: null });
    res.json({ success: true, data: signaturePayload(sig, 'Tanda tangan dihapus.') });
  } catch (err) {
    next(err);
  }
}

function deleteSchoolVisitIndicator(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const current = schoolVisitModel.findIndicator(id);
    const removed = schoolVisitModel.deleteIndicator(id);
    if (!removed) {
      return res.status(404).json({ success: false, code: 'INDICATOR_NOT_FOUND', message: 'Misi tidak ditemukan.' });
    }
    if (current && current.badge_image) removeSvBadgeFile(current.badge_image);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ success: false, code: 'INDICATOR_USED', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/admin/school-visit-indicators/:id/badge */
function uploadSchoolVisitIndicatorBadge(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const current = schoolVisitModel.findIndicator(id);
    if (!current) {
      return res.status(404).json({ success: false, code: 'INDICATOR_NOT_FOUND', message: 'Misi tidak ditemukan.' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'BADGE_REQUIRED', message: 'Pilih gambar badge PNG atau JPG ukuran 5cm × 5cm.' });
    }
    const ext = req.file.mimetype === 'image/png' ? '.png' : '.jpg';
    const fileName = path.join('sv-badges', `sv-mission-${id}-${crypto.randomBytes(5).toString('hex')}${ext}`);
    svBadgeDir();
    fs.writeFileSync(path.join(config.uploadsDir, fileName), req.file.buffer);
    removeSvBadgeFile(current.badge_image);
    const updated = schoolVisitModel.setIndicatorBadge(id, fileName);
    res.json({
      success: true,
      data: {
        indicator: schoolVisitModel.shapeIndicator(updated),
        message: 'Badge 5cm × 5cm misi berhasil diperbarui.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** DELETE /api/v1/admin/school-visit-indicators/:id/badge */
function deleteSchoolVisitIndicatorBadge(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const current = schoolVisitModel.findIndicator(id);
    if (!current) {
      return res.status(404).json({ success: false, code: 'INDICATOR_NOT_FOUND', message: 'Misi tidak ditemukan.' });
    }
    if (!current.badge_image) {
      return res.status(400).json({ success: false, code: 'BADGE_EMPTY', message: 'Misi belum memiliki gambar badge.' });
    }
    removeSvBadgeFile(current.badge_image);
    const updated = schoolVisitModel.clearIndicatorBadge(id);
    res.json({
      success: true,
      data: {
        indicator: schoolVisitModel.shapeIndicator(updated),
        message: 'Gambar badge misi dihapus.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/transactions */
function listTransactions(req, res, next) {
  try {
    const ledger = transactionLedger.listAllForAdmin({
      category: req.query.category || null,
      status: req.query.status || null,
      search: req.query.search || '',
    });
    res.json({
      success: true,
      data: {
        transactions: subscriptionModel.listAll({ status: req.query.status || null }),
        stats: subscriptionModel.stats(),
        allTransactions: ledger.allTransactions,
        unifiedStats: ledger.unifiedStats,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/admin/transactions/export.csv */
function exportTransactionsCsv(req, res, next) {
  try {
    const ledger = transactionLedger.listAllForAdmin({
      category: req.query.category || null,
      status: req.query.status || null,
      search: req.query.search || '',
    });
    const csv = transactionLedger.toCsv(ledger.allTransactions);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rekap-transaksi-kidversa.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/transactions/:id/verify */
function verifyTransaction(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const tx = subscriptionModel.verifyPaid(id, {
      verifiedBy: config.admin.name,
      notes: (req.body || {}).notes,
    });
    if (!tx) {
      return res.status(404).json({ success: false, code: 'TX_NOT_FOUND', message: 'Transaksi tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        transaction: tx,
        message: `Transaksi ${tx.invoiceNumber} diverifikasi lunas dan Paket Pro sekolah diaktifkan.`,
      },
    });
  } catch (err) {
    if (/dibatalkan/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'TX_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/admin/transactions/:id/reject */
function rejectTransaction(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const tx = subscriptionModel.rejectTransaction(id, {
      verifiedBy: config.admin.name,
      reason: (req.body || {}).reason,
    });
    if (!tx) {
      return res.status(404).json({ success: false, code: 'TX_NOT_FOUND', message: 'Transaksi tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        transaction: tx,
        message: `Transaksi ${tx.invoiceNumber} ditolak.`,
      },
    });
  } catch (err) {
    if (/lunas/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'TX_INVALID', message: err.message });
    }
    next(err);
  }
}

/** PUT /api/v1/admin/payment-methods */
function updatePaymentMethods(req, res, next) {
  try {
    const list = (req.body || {}).paymentMethods || (req.body || {}).payment_methods;
    const paymentMethods = subscriptionModel.updatePaymentMethods(list);
    res.json({
      success: true,
      data: {
        paymentMethods,
        bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: true }),
        message: 'Kanal pembayaran resmi berhasil diperbarui.',
      },
    });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ success: false, code: 'PAYMENT_METHODS_INVALID', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/admin/bank-accounts */
function listBankAccounts(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: true }),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/bank-accounts */
function createBankAccount(req, res, next) {
  try {
    const account = subscriptionModel.upsertBankAccount(req.body || {}, null);
    res.status(201).json({
      success: true,
      data: {
        account,
        bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: true }),
        message: `Rekening ${account.bankName} (${account.accountNumber}) berhasil ditambahkan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'BANK_ACCOUNT_INVALID', message: err.message });
    }
    next(err);
  }
}

/** PUT /api/v1/admin/bank-accounts/:code */
function updateBankAccount(req, res, next) {
  try {
    const account = subscriptionModel.upsertBankAccount(req.body || {}, req.params.code);
    res.json({
      success: true,
      data: {
        account,
        bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: true }),
        message: `Rekening ${account.bankName} (${account.accountNumber}) berhasil diperbarui.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'BANK_ACCOUNT_INVALID', message: err.message });
    }
    next(err);
  }
}

/** DELETE /api/v1/admin/bank-accounts/:code */
function deleteBankAccount(req, res, next) {
  try {
    const removed = subscriptionModel.deleteBankAccount(req.params.code);
    if (!removed) {
      return res.status(404).json({ success: false, code: 'BANK_ACCOUNT_NOT_FOUND', message: 'Rekening bank tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        deleted: true,
        bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: true }),
        message: 'Rekening bank resmi dihapus.',
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'BANK_ACCOUNT_INVALID', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/admin/school-visit-schedule */
function getSchoolVisitSchedule(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        schedule: schoolVisitModel.getScheduleConfig(),
        availability: schoolVisitModel.getUpcomingAvailability(14),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/admin/school-visit-schedule */
function updateSchoolVisitSchedule(req, res, next) {
  try {
    const schedule = schoolVisitModel.updateScheduleConfig(req.body || {});
    res.json({
      success: true,
      data: {
        schedule,
        availability: schoolVisitModel.getUpcomingAvailability(14),
        message: `Jadwal layanan Kidversa School Visit diperbarui (${schedule.openDayNames.join(', ')}).`,
      },
    });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ success: false, code: 'SCHEDULE_INVALID', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/admin/parent-payments - iuran School Visit dari orang tua. */
function listParentPayments(req, res, next) {
  try {
    const status = String(req.query.status || '').trim() || null;
    res.json({ success: true, data: { payments: parentOrders.listForAdmin({ status }) } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/parent-payments/:id/action  Body: { action: verify|reject|cancel, reason? } */
function parentPaymentAction(req, res, next) {
  try {
    const action = String((req.body && req.body.action) || '').trim();
    const payment = parentOrders.adminAction(parseInt(req.params.id, 10), action, {
      reason: req.body && req.body.reason,
    });
    const messages = {
      verify: 'Iuran dikonfirmasi lunas.',
      reject: 'Bukti iuran ditolak. Orang tua diminta mengirim ulang.',
      cancel: 'Iuran dibatalkan.',
    };
    res.json({ success: true, data: { payment, message: messages[action] || 'Iuran diperbarui.' } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'PARENT_PAYMENT_INVALID', message: err.message });
    }
    return next(err);
  }
}

/** GET/PUT /api/v1/admin/whatsapp-admin - nomor WhatsApp Admin penerima kabar pesanan. */
function getAdminWhatsapp(req, res) {
  // eslint-disable-next-line global-require
  const flow = require('../services/booking-flow-notify.service');
  res.json({ success: true, data: { phone: flow.adminPhone() } });
}
function saveAdminWhatsapp(req, res, next) {
  try {
    // eslint-disable-next-line global-require
    const phone = require('../services/booking-flow-notify.service').setAdminPhone((req.body || {}).phone);
    res.json({ success: true, data: { phone, message: 'Nomor WhatsApp admin disimpan.' } });
  } catch (err) {
    svError(res, err, next, 'WA_INVALID');
  }
}

module.exports = {
  getAdminWhatsapp, saveAdminWhatsapp,
  sendSchoolVisitWhatsApp, whatsappStatus,
  createSchoolVisitByAdmin, rescheduleSchoolVisit, listSchoolVisitChildren,
  getSchoolVisitStarScale, updateSchoolVisitStarScale,
  requireAdminKey,
  listParentPayments,
  parentPaymentAction,
  listSchools,
  setLicense,
  listTransactions,
  exportTransactionsCsv,
  verifyTransaction,
  rejectTransaction,
  updatePaymentMethods,
  listBankAccounts,
  createBankAccount,
  updateBankAccount,
  deleteBankAccount,
  listAccounts,
  listVenues,
  listSchoolVisitTeachers,
  listSchoolVisits,
  approveSchoolVisit,
  rejectSchoolVisit,
  completeSchoolVisit,
  detailSchoolVisit,
  markSchoolVisitPayment,
  listSchoolVisitIndicators,
  createSchoolVisitIndicator,
  updateSchoolVisitIndicator,
  listSipCards,
  updateSipCard,
  saveVenueStamp,
  uploadSchoolVisitIndicatorBadge,
  getInvoiceSignature, updateInvoiceSignature, uploadInvoiceSignature, deleteInvoiceSignature,
  getLetterSigner, updateLetterSigner, uploadLetterSignature, deleteLetterSignature,
  listSchoolVisitFacilities, saveSchoolVisitFacilities,
  listSchoolVisitQris, createSchoolVisitQris, updateSchoolVisitQris, deleteSchoolVisitQris,
  deleteSchoolVisitIndicatorBadge,
  deleteSchoolVisitIndicator,
  listSchoolVisitPrograms,
  createSchoolVisitProgram,
  updateSchoolVisitProgram,
  deleteSchoolVisitProgram,
  getSchoolVisitSchedule,
  updateSchoolVisitSchedule,
  verifyAdminLogin,
  rotateAdminAccessKey,
};
