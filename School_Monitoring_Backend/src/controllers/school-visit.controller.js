const fs = require('fs');
const path = require('path');
const config = require('../config');
const schoolVisitModel = require('../models/school-visit.model');
const authService = require('../services/auth.service');
const schoolModel = require('../models/school.model');
const invoicePdfService = require('../services/school-visit-invoice.service');
const childModel = require('../models/child.model');
const classModel = require('../models/class.model');
const { schoolVisitPaymentMethods } = require('../models/school-visit.model');
const eraporService = require('../services/school-visit-erapor.service');
const excelService = require('../services/school-visit-excel.service');
const waService = require('../services/school-visit-wa.service');
const flowNotify = require('../services/booking-flow-notify.service');

/**
 * Kirim invoice ke WhatsApp di latar belakang (tidak menahan respons).
 * reason: 'created' | 'dp_verified' | 'paid' | 'manual'
 */
function deliverInvoiceInBackground(requestId, reason) {
  setImmediate(async () => {
    try {
      const fresh = schoolVisitModel.findRequestById(requestId);
      if (!fresh) return;
      const result = await waService.sendInvoice(fresh, reason);
      schoolVisitModel.recordWhatsApp(requestId, result);
    } catch (err) {
      try { schoolVisitModel.recordWhatsApp(requestId, { sent: false, error: err.message }); } catch (e) { /* abaikan */ }
    }
  });
}

/**
 * SchoolVisitController - Kidversa School Visit.
 *
 * Biaya dihitung PER ANAK. Pengajuan dapat dilakukan oleh kepala sekolah
 * (sesi /kepala-sekolah) maupun akun sekolah/guru yang login pada portal utama.
 * Setelah pengajuan dibuat, invoice resmi terbit dan dapat dikonfirmasi
 * pembayarannya lalu dicetak dalam format A4 atau diunduh sebagai PDF.
 */

function resolveActor(req) {
  const hm = authService.currentHeadmaster(req);
  if (hm) {
    return {
      role: 'headmaster',
      actor: hm.headmaster,
      headmaster: hm.headmaster,
      schoolId: hm.schoolId,
    };
  }
  const teacher = authService.currentTeacher(req);
  if (teacher && teacher.school_id) {
    return {
      role: 'teacher',
      actor: teacher,
      teacher,
      schoolId: teacher.school_id,
    };
  }
  return null;
}

function info(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        programs: schoolVisitModel.listPrograms({ activeOnly: true }),
        categories: schoolVisitModel.SCHOOL_VISIT_CATEGORIES,
        starScale: schoolVisitModel.getStarScale(),
        organizer: 'Kidversa',
        paymentMethods: schoolVisitPaymentMethods().map(({ image, ...m }) => m),
        paymentSop: schoolVisitModel.PAYMENT_SOP,
        schedule: schoolVisitModel.getScheduleConfig(),
        availability: schoolVisitModel.getUpcomingAvailability(14),
        stats: schoolVisitModel.stats(),
        mode: 'kidversa-comes-to-school',
        pricingModel: 'per_child',
        description: 'Tim Kidversa datang ke sekolah. Biaya dihitung per anak peserta.',
      },
    });
  } catch (err) {
    next(err);
  }
}

function session(req, res, next) {
  try {
    const resolved = resolveActor(req);
    if (!resolved) {
      // Sudah login sebagai guru/user tetapi belum terhubung ke sekolah:
      // halaman School Visit menawarkan gabung dengan kode sekolah.
      const loose = authService.currentTeacher(req);
      return res.json({
        success: true,
        data: {
          authenticated: false,
          loggedIn: Boolean(loose),
          needsSchool: Boolean(loose && !loose.school_id),
          user: loose ? { id: loose.id, name: loose.name, email: loose.email, phone: loose.phone || '', city: loose.city || '' } : null,
          canBookAsUser: Boolean(loose),
          organizerTypes: schoolVisitModel.ORGANIZER_TYPES,
          actorRole: null,
          school: null,
          children: [],
          requests: loose ? schoolVisitModel.listByUser(loose.id) : [],
        },
      });
    }
    const school = resolved.schoolId ? schoolModel.findById(resolved.schoolId) : null;
    res.json({
      success: true,
      data: {
        authenticated: true,
        actorRole: resolved.role,
        headmaster: resolved.headmaster ? {
          id: resolved.headmaster.id,
          name: resolved.headmaster.name,
          nip: resolved.headmaster.nip,
        } : null,
        teacher: resolved.teacher ? {
          id: resolved.teacher.id,
          name: resolved.teacher.name,
          email: resolved.teacher.email,
          phone: resolved.teacher.phone,
        } : null,
        school: school ? {
          id: school.id,
          name: school.name,
          city: school.city,
          address: school.address,
          email: school.email,
          phone: school.phone,
          latitude: school.latitude != null ? Number(school.latitude) : null,
          longitude: school.longitude != null ? Number(school.longitude) : null,
        } : null,
        children: resolved.schoolId ? schoolVisitModel.schoolChildren(resolved.schoolId) : [],
        requests: (() => {
          const own = resolved.teacher ? schoolVisitModel.listByUser(resolved.teacher.id) : [];
          const bySchool = resolved.schoolId ? schoolVisitModel.listBySchool(resolved.schoolId, school?.name) : [];
          const seen = new Set(bySchool.map((r) => r.id));
          return [...bySchool, ...own.filter((r) => !seen.has(r.id))];
        })(),
        canBookAsUser: Boolean(resolved.teacher),
        organizerTypes: schoolVisitModel.ORGANIZER_TYPES,
        user: resolved.teacher ? { id: resolved.teacher.id, name: resolved.teacher.name, email: resolved.teacher.email, phone: resolved.teacher.phone || '', city: resolved.teacher.city || '' } : null,
        classes: resolved.schoolId ? classModel.listBySchool(resolved.schoolId).map((c) => ({
          name: c.name,
          gradeLabel: c.gradeLabel || null,
        })) : [],
        teachers: resolved.schoolId ? schoolVisitModel.teacherOptions(resolved.schoolId) : [],
        facilityOptions: schoolVisitModel.getFacilityOptions({ activeOnly: true }),
        canAddChildren: Boolean(resolved.schoolId),
        canImportExcel: resolved.role === 'teacher',
        assignedClass: resolved.teacher ? (resolved.teacher.assigned_class || null) : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

function createRequest(req, res, next) {
  try {
    const body = req.body || {};
    const resolved = req.headmaster
      ? { headmaster: req.headmaster, schoolId: req.headmaster.school_id }
      : resolveActor(req);

    if (!resolved || !resolved.schoolId) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        message: 'Masuk sebagai akun sekolah atau kepala sekolah terlebih dahulu untuk mengajukan School Visit.',
      });
    }

    const request = schoolVisitModel.createRequest({
      ...body,
      headmaster: resolved.headmaster || null,
      teacher: resolved.teacher || null,
      schoolId: resolved.schoolId,
    });
    // Admin Kidversa dikabari; tagihan dikirim ke sekolah setelah Admin menyetujui.
    flowNotify.later(() => flowNotify.svRequested(request));
    res.status(201).json({
      success: true,
      data: {
        request,
        message: 'Pengajuan terkirim. Admin Kidversa akan meninjau, lalu tagihan dikirim lewat WhatsApp setelah disetujui.',
      },
    });
  } catch (err) {
    if (/minimal|tidak valid|tidak ditemukan|tidak aktif|sekolah|kepala sekolah|anak|kapasitas|Masuk|tutup|penuh|tersedia|Kuota|H-\d|orang tua/i.test(err.message)) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_VISIT_INVALID',
        message: err.message,
      });
    }
    next(err);
  }
}

/**
 * POST /api/v1/school-visit/children
 * Guru (terhubung sekolah) atau Kepala Sekolah menambah murid baru langsung
 * dari halaman School Visit. Kode akses orang tua NN-XXXXX dibuat otomatis.
 * Body: { name, gender: 'L'|'P', class_name, entry_status?, nisn?, parent_name?, parent_phone? }
 */
function addChild(req, res, next) {
  try {
    const resolved = resolveActor(req);
    if (!resolved || !resolved.schoolId) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        message: 'Masuk sebagai guru sekolah atau kepala sekolah untuk menambah data anak.',
      });
    }
    const school = schoolModel.findById(resolved.schoolId);
    const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
    if (publicSchool && publicSchool.licenseStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        code: 'LICENSE_INACTIVE',
        message: 'Akses sekolah sedang ditangguhkan. Hubungi Admin Kidversa.',
      });
    }

    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (name.length < 2) {
      return res.status(400).json({ success: false, code: 'INVALID_CHILD', message: 'Nama anak wajib diisi (minimal 2 huruf).' });
    }
    let className = String(body.class_name || body.className || '').trim();
    if (resolved.teacher && resolved.teacher.assigned_class) {
      if (className && className.toLowerCase() !== resolved.teacher.assigned_class.toLowerCase()) {
        return res.status(403).json({
          success: false,
          code: 'CLASS_FORBIDDEN',
          message: `Anda wali kelas ${resolved.teacher.assigned_class}. Tambah anak hanya untuk kelas tersebut.`,
        });
      }
      className = resolved.teacher.assigned_class;
    }
    const cls = classModel.findByName(resolved.schoolId, className);
    if (!cls) {
      return res.status(400).json({
        success: false,
        code: 'CLASS_NOT_FOUND',
        message: 'Pilih kelas yang sudah dibuat kepala sekolah.',
      });
    }

    // Anak selalu tercatat di bawah seorang guru. Guru: dirinya sendiri.
    // Kepala sekolah: wali kelas tersebut, atau guru aktif pertama di sekolah.
    let ownerTeacherId = resolved.teacher ? resolved.teacher.id : null;
    if (!ownerTeacherId) {
      const teachers = schoolVisitModel.teacherOptions(resolved.schoolId);
      const homeroom = teachers.find((t) => String(t.assignedClass || '').toLowerCase() === cls.name.toLowerCase());
      ownerTeacherId = homeroom ? homeroom.id : (teachers[0] ? teachers[0].id : null);
    }
    if (!ownerTeacherId) {
      return res.status(400).json({
        success: false,
        code: 'NO_TEACHER',
        message: 'Belum ada akun guru aktif di sekolah ini. Tambahkan guru terlebih dahulu di Dashboard Kepala Sekolah.',
      });
    }

    const parentPhone = String(body.parent_phone || body.parentPhone || '').trim();
    if (parentPhone && !/^[0-9+\-\s]{8,20}$/.test(parentPhone)) {
      return res.status(400).json({ success: false, code: 'INVALID_PHONE', message: 'Nomor WhatsApp orang tua tidak valid.' });
    }

    const child = childModel.create(ownerTeacherId, {
      name,
      gender: body.gender,
      class_name: cls.name,
      entry_status: body.entry_status || body.entryStatus,
      nisn: String(body.nisn || '').trim() || null,
      parent_name: String(body.parent_name || body.parentName || '').trim() || null,
      parent_phone: parentPhone || null,
    });

    res.status(201).json({
      success: true,
      data: {
        child: {
          id: child.id,
          name: child.name,
          className: child.class_name,
          gender: child.gender,
          nisn: child.nisn,
          accessCode: child.access_code,
        },
        message: `${child.name} berhasil ditambahkan ke ${child.class_name}. Kode orang tua: ${child.access_code}.`,
      },
    });
  } catch (err) {
    if (/wajib|sudah dipakai/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_CHILD', message: err.message });
    }
    next(err);
  }
}

async function confirmPayment(req, res, next) {
  try {
    const resolved = resolveActor(req);
    const user = authService.currentTeacher(req);
    const own = user ? schoolVisitModel.listByUser(user.id)
      .find((r) => r.requestCode === String(req.params.code).toUpperCase() || r.invoiceNumber === String(req.params.code).toUpperCase() || String(r.id) === String(req.params.code)) : null;
    if (!own && (!resolved || !resolved.schoolId)) {
      return res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        message: 'Masuk ke akun Anda untuk mengonfirmasi pembayaran.',
      });
    }
    const body = req.body || {};
    const updated = schoolVisitModel.confirmPayment(own ? own.id : req.params.code, own ? null : resolved.schoolId, {
      proofReference: body.proof_reference || body.proofReference,
      proofNote: body.proof_note || body.proofNote,
      proofImage: body.proof_image || body.proofImage,
      paidAmountReported: body.paid_amount_reported || body.paidAmountReported,
      transferDate: body.transfer_date || body.transferDate,
      stage: body.stage || null,
      payIntent: body.pay_intent || body.payIntent || null,
    });
    const wa = await flowNotify.svPaid(updated);
    res.json({
      success: true,
      data: {
        request: updated,
        wa,
        message: updated.paymentStage === 'settlement'
          ? 'Konfirmasi pelunasan sisa diterima. Gambar bukti sementara tersimpan untuk verifikasi Admin dan otomatis terhapus setelah disetujui.'
          : updated.paymentScheme === 'dp'
            ? 'Konfirmasi DP 50% diterima. Gambar bukti sementara tersimpan untuk verifikasi Admin dan otomatis terhapus setelah disetujui.'
            : 'Konfirmasi pembayaran diterima. Gambar bukti sementara tersimpan untuk verifikasi Admin dan otomatis terhapus setelah disetujui.',
      },
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: err.message });
    }
    if (err.statusCode === 409) {
      return res.status(409).json({ success: false, code: 'NOT_APPROVED', message: err.message });
    }
    if (/referensi|lunas|gambar|maksimal|bukti|valid|kosong|format/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'CONFIRM_INVALID', message: err.message });
    }
    next(err);
  }
}

function track(req, res, next) {
  try {
    const full = schoolVisitModel.findRequestByCode(req.params.code, { publicSafe: true });
    // Pelacakan publik hanya memuat status; data anak, kontak PIC, alamat dan
    // pemandu hanya untuk pemilik pesanan dan Admin.
    const request = full ? {
      requestCode: full.requestCode,
      invoiceNumber: full.invoiceNumber,
      schoolName: full.schoolName,
      city: full.city,
      program: full.program ? { id: full.program.id, title: full.program.title } : null,
      preferredDate: full.preferredDate,
      scheduledDate: full.scheduledDate,
      scheduledTime: full.scheduledTime,
      childCount: Array.isArray(full.children) ? full.children.length : 0,
      totalAmount: full.totalAmount,
      status: full.status,
      statusLabel: full.statusLabel,
      expiresAt: full.expiresAt,
      paidAt: full.paidAt,
    } : null;
    if (!request) {
      return res.status(404).json({
        success: false,
        code: 'SCHOOL_VISIT_NOT_FOUND',
        message: 'Kode pelacakan atau nomor invoice tidak ditemukan.',
      });
    }
    res.json({ success: true, data: { request } });
  } catch (err) {
    next(err);
  }
}

/** Pemilik pesanan: sekolah/kepala sekolah terkait, atau user pemesan. */
function ownsRequest(req, request) {
  if (!request) return false;
  const resolved = resolveActor(req);
  if (resolved && resolved.schoolId && request.schoolId && Number(request.schoolId) === Number(resolved.schoolId)) return true;
  const user = authService.currentTeacher(req);
  return Boolean(user && schoolVisitModel.listByUser(user.id).some((r) => r.id === request.id));
}

function invoicePdf(req, res, next) {
  try {
    const request = schoolVisitModel.findRequestByCode(req.params.code);
    // Kode pesanan bisa ditebak: PDF lewat kode hanya untuk pemilik yang login.
    // Tautan untuk dibagikan memakai token acak (/school-visit/invoice/:token).
    if (!request || !ownsRequest(req, request)) {
      return res.status(404).json({
        success: false,
        code: 'SCHOOL_VISIT_NOT_FOUND',
        message: 'Invoice tidak ditemukan.',
      });
    }
    invoicePdfService.streamInvoicePdf(res, request);
  } catch (err) {
    next(err);
  }
}

function serveIndicatorBadge(req, res, next) {
  try {
    const indicator = schoolVisitModel.findIndicator(parseInt(req.params.id, 10));
    if (!indicator || !indicator.badge_image) {
      return res.status(404).json({ success: false, code: 'BADGE_NOT_FOUND', message: 'Badge misi tidak ditemukan.' });
    }
    const target = path.resolve(config.uploadsDir, indicator.badge_image);
    const root = path.resolve(config.uploadsDir, 'sv-badges');
    if (!target.startsWith(root) || !fs.existsSync(target)) {
      return res.status(404).json({ success: false, code: 'BADGE_NOT_FOUND', message: 'Berkas badge tidak ditemukan.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Type', target.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    return res.sendFile(target);
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/school-visit/qris/:code/image - gambar QRIS (publik). */
function serveQrisImage(req, res, next) {
  try {
    const q = schoolVisitModel.findQris(req.params.code);
    if (!q || !q.image) return res.status(404).json({ success: false, code: 'QRIS_NOT_FOUND', message: 'QRIS tidak ditemukan.' });
    const target = path.resolve(config.uploadsDir, q.image);
    const root = path.resolve(config.uploadsDir, 'sv-qris');
    if (!target.startsWith(root) || !fs.existsSync(target)) {
      return res.status(404).json({ success: false, code: 'QRIS_NOT_FOUND', message: 'Berkas QRIS tidak ditemukan.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Type', target.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    return res.sendFile(target);
  } catch (err) {
    next(err);
  }
}

/* -------------------------------------------------------------------------
 * PENUGASAN GURU: guru yang ditugaskan Admin memandu & menilai kunjungan.
 * ----------------------------------------------------------------------- */

function requireAssignedTeacher(req, res) {
  const teacher = authService.currentTeacher(req);
  if (!teacher) {
    res.status(401).json({ success: false, code: 'UNAUTHENTICATED', message: 'Masuk sebagai guru terlebih dahulu.' });
    return null;
  }
  return teacher;
}

/** GET /api/v1/school-visit/assignments - kunjungan yang ditugaskan ke guru ini. */
function myAssignments(req, res, next) {
  try {
    const teacher = requireAssignedTeacher(req, res);
    if (!teacher) return undefined;
    return res.json({ success: true, data: { visits: schoolVisitModel.teacherVisits(teacher.id) } });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/school-visit/assignments/:id - detail + misi yang dinilai. */
function assignmentDetail(req, res, next) {
  try {
    const teacher = requireAssignedTeacher(req, res);
    if (!teacher) return undefined;
    const detail = schoolVisitModel.detailForTeacher(teacher.id, parseInt(req.params.id, 10));
    return res.json({ success: true, data: detail });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'SCHOOL_VISIT_ERROR', message: err.message });
    }
    return next(err);
  }
}

/** POST /api/v1/school-visit/assignments/:id/assessment */
function saveAssignmentAssessment(req, res, next) {
  try {
    const teacher = requireAssignedTeacher(req, res);
    if (!teacher) return undefined;
    const entries = Array.isArray((req.body || {}).entries) ? req.body.entries : [];
    if (entries.length === 0) {
      return res.status(400).json({ success: false, code: 'ASSESSMENT_EMPTY', message: 'Isi minimal satu misi.' });
    }
    const detail = schoolVisitModel.saveAssessment(parseInt(req.params.id, 10), entries, teacher);
    return res.json({ success: true, data: { ...detail, message: 'Penilaian School Visit tersimpan.' } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'ASSESSMENT_FAILED', message: err.message });
    }
    return next(err);
  }
}

/** POST /api/v1/school-visit/assignments/:id/photos - foto photobooth dari guru pemandu. */
/** DELETE /api/v1/school-visit/assignments/:id/photos/:photoId */
function deleteAssignmentPhoto(req, res, next) {
  try {
    const teacher = requireAssignedTeacher(req, res);
    if (!teacher) return undefined;
    const detail = schoolVisitModel.deletePhoto(parseInt(req.params.id, 10), parseInt(req.params.photoId, 10), teacher);
    return res.json({ success: true, data: { ...detail, message: 'Foto dihapus.' } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'PHOTO_FAILED', message: err.message });
    }
    return next(err);
  }
}

/** GET /api/v1/school-visit/photos/:id/:key - gambar foto (tautan berkunci acak). */
function servePhoto(req, res, next) {
  try {
    const image = schoolVisitModel.photoImage(parseInt(req.params.id, 10), req.params.key);
    const match = image && image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!match) {
      return res.status(404).json({ success: false, code: 'PHOTO_NOT_FOUND', message: 'Foto tidak ditemukan.' });
    }
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(Buffer.from(match[2], 'base64'));
  } catch (err) {
    return next(err);
  }
}

/* -------------------------------------------------------------------------
 * E-RAPOR SCHOOL VISIT
 * Guru kelas: anak yang dipegangnya. Kepala sekolah / akun sekolah: semua
 * anak di sekolah. Orang tua: anaknya sendiri (lewat rute /parent).
 * ----------------------------------------------------------------------- */

function eraporScope(req, res) {
  const resolved = resolveActor(req);
  if (!resolved || !resolved.schoolId) {
    res.status(401).json({ success: false, code: 'UNAUTHENTICATED', message: 'Masuk sebagai guru atau kepala sekolah terlebih dahulu.' });
    return null;
  }
  const school = schoolModel.findById(resolved.schoolId);
  return {
    schoolId: resolved.schoolId,
    schoolName: school ? school.name : null,
    teacherId: resolved.role === 'teacher' ? resolved.teacher.id : null,
    role: resolved.role,
  };
}

function scopedReports(scope, { visitId = null, className = null } = {}) {
  const list = schoolVisitModel.eraporList(scope.schoolId, { teacherId: scope.teacherId, schoolName: scope.schoolName });
  const reports = [];
  list.filter((v) => !visitId || Number(v.id) === Number(visitId)).forEach((v) => {
    v.children
      .filter((c) => !className || c.className === className)
      .forEach((c) => {
        const r = schoolVisitModel.childReport(v.id, c.id);
        if (r) reports.push(r);
      });
  });
  return reports;
}

/* -------------------------------------------------------------------------
 * EXCEL DATA ANAK / PESERTA (ekspor & impor)
 * ----------------------------------------------------------------------- */

/** POST /api/v1/school-visit/excel/export { mode, rows } -> .xlsx */
async function excelExport(req, res, next) {
  try {
    const body = req.body || {};
    const mode = body.mode === 'school' ? 'school' : 'user';
    const resolved = resolveActor(req);
    const classNames = mode === 'school' && resolved && resolved.schoolId
      ? classModel.listBySchool(resolved.schoolId).map((c) => c.name)
      : [];
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
    const buffer = await excelService.buildWorkbook(mode, rows, classNames);
    const name = rows.length
      ? (mode === 'school' ? 'Data-Anak-School-Visit.xlsx' : 'Data-Peserta-School-Visit.xlsx')
      : (mode === 'school' ? 'Template-Data-Anak-School-Visit.xlsx' : 'Template-Peserta-School-Visit.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/v1/school-visit/excel/import (multipart: file, mode)
 * user   : kembalikan baris peserta untuk diedit di layar.
 * school : cocokkan dengan data anak sekolah; anak baru ditambahkan ke kelasnya.
 */
async function excelImport(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ success: false, code: 'FILE_REQUIRED', message: 'Pilih berkas .xlsx terlebih dahulu.' });
    const mode = (req.body && req.body.mode) === 'school' ? 'school' : 'user';
    let parsed;
    try {
      parsed = await excelService.parseWorkbook(req.file.buffer, mode);
    } catch (err) {
      return res.status(400).json({ success: false, code: 'BAD_TEMPLATE', message: err.message });
    }
    if (mode === 'user') {
      return res.json({
        success: true,
        data: {
          participants: parsed.rows.map((r) => ({ fullName: r.name, gender: r.gender, age: r.age === '' ? '' : String(r.age) })),
          problems: parsed.problems,
          message: `${parsed.rows.length} peserta terbaca dari Excel.`,
        },
      });
    }

    const resolved = resolveActor(req);
    if (!resolved || !resolved.schoolId) {
      return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', message: 'Masuk sebagai guru sekolah atau kepala sekolah untuk mengimpor data anak.' });
    }
    const existing = schoolVisitModel.schoolChildren(resolved.schoolId);
    const key = (name, cls) => `${String(name).toLowerCase().replace(/\s+/g, ' ').trim()}|${String(cls || '').toLowerCase().trim()}`;
    const byNameClass = new Map(existing.map((c) => [key(c.name, c.className), c]));
    const byName = new Map();
    existing.forEach((c) => {
      const k = String(c.name).toLowerCase().replace(/\s+/g, ' ').trim();
      byName.set(k, byName.has(k) ? null : c); // null = nama ganda, perlu kelas
    });
    const teachers = schoolVisitModel.teacherOptions(resolved.schoolId);
    const selected = [];
    const problems = [...parsed.problems];
    let created = 0;
    for (const row of parsed.rows) {
      let child = row.className ? byNameClass.get(key(row.name, row.className)) : null;
      if (!child) child = byName.get(row.name.toLowerCase().replace(/\s+/g, ' ').trim()) || null;
      if (!child) {
        const cls = row.className ? classModel.findByName(resolved.schoolId, row.className) : null;
        if (!cls) { problems.push(`${row.name}: kelas "${row.className || '-'}" tidak ditemukan, anak tidak ditambahkan.`); continue; }
        if (resolved.teacher && resolved.teacher.assigned_class
          && resolved.teacher.assigned_class.toLowerCase() !== cls.name.toLowerCase()) {
          problems.push(`${row.name}: Anda wali kelas ${resolved.teacher.assigned_class}, tidak bisa menambah anak kelas ${cls.name}.`);
          continue;
        }
        let ownerId = resolved.teacher ? resolved.teacher.id : null;
        if (!ownerId) {
          const homeroom = teachers.find((t) => String(t.assignedClass || '').toLowerCase() === cls.name.toLowerCase());
          ownerId = homeroom ? homeroom.id : (teachers[0] ? teachers[0].id : null);
        }
        if (!ownerId) { problems.push(`${row.name}: belum ada guru aktif di sekolah.`); continue; }
        try {
          const made = childModel.create(ownerId, {
            name: row.name,
            gender: row.gender || 'L',
            class_name: cls.name,
            nisn: row.nisn || null,
            parent_name: row.parentName || null,
            parent_phone: /^[0-9+\-\s]{8,20}$/.test(row.parentPhone || '') ? row.parentPhone : null,
          });
          created += 1;
          child = { id: made.id };
        } catch (err) {
          problems.push(`${row.name}: ${err.message}`);
          continue;
        }
      }
      if (row.join) selected.push(child.id);
    }
    return res.json({
      success: true,
      data: {
        children: schoolVisitModel.schoolChildren(resolved.schoolId),
        selectedIds: [...new Set(selected)],
        created,
        problems,
        message: `${selected.length} anak dipilih dari Excel${created ? `, ${created} anak baru ditambahkan ke data sekolah` : ''}.`,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/* -------------------------------------------------------------------------
 * INVOICE PUBLIK BERTOKEN (dibuka dari tautan WhatsApp)
 * Token acak 32 karakter; data yang ditampilkan dibatasi (tanpa kontak,
 * daftar anak, atau bukti transfer). Percobaan token salah dibatasi per IP.
 * ----------------------------------------------------------------------- */
const tokenMisses = new Map();
const MISS_WINDOW_MS = 10 * 60 * 1000;
const MISS_LIMIT = 30;

function tooManyMisses(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const rec = tokenMisses.get(ip);
  if (rec && now - rec.start < MISS_WINDOW_MS && rec.count >= MISS_LIMIT) return true;
  return false;
}

function noteMiss(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const rec = tokenMisses.get(ip);
  if (!rec || now - rec.start >= MISS_WINDOW_MS) tokenMisses.set(ip, { start: now, count: 1 });
  else rec.count += 1;
  if (tokenMisses.size > 5000) tokenMisses.clear();
}

function secureHeaders(res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function findByToken(req, res) {
  secureHeaders(res);
  if (tooManyMisses(req)) {
    res.status(429).json({ success: false, code: 'TOO_MANY_ATTEMPTS', message: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.' });
    return null;
  }
  const request = schoolVisitModel.findRequestByInvoiceToken(req.params.token);
  if (!request) {
    noteMiss(req);
    res.status(404).json({ success: false, code: 'INVOICE_NOT_FOUND', message: 'Tautan invoice tidak valid atau sudah tidak berlaku.' });
    return null;
  }
  return request;
}

function maskName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return [parts[0], ...parts.slice(1).map((p) => `${p.charAt(0)}.`)].join(' ');
}

/** GET /api/v1/school-visit/invoice/:token - ringkasan invoice (data terbatas). */
function invoiceByToken(req, res, next) {
  try {
    const r = findByToken(req, res);
    if (!r) return undefined;
    return res.json({
      success: true,
      data: {
        invoice: {
          invoiceNumber: r.invoiceNumber,
          letterNumber: r.letterNumber || null,
          requestCode: r.requestCode,
          issuedAt: r.createdAt,
          dueAt: r.expiresAt || null,
          organizer: 'Kidversa',
          billedTo: r.schoolName,
          billedCity: r.city || '',
          picName: maskName(r.picName),
          programTitle: r.program ? r.program.title : 'Kidversa School Visit',
          programCode: r.program ? r.program.code : '',
          date: r.scheduledDate || r.preferredDate,
          time: r.scheduledTime || r.preferredTime || '',
          participants: r.participants,
          unitPrice: r.unitPrice,
          subtotal: r.subtotal,
          adminFee: r.adminFee,
          total: r.price,
          paymentScheme: r.paymentScheme,
          dpAmount: r.dpAmount,
          paidAmount: r.paidAmount,
          remainingAmount: r.remainingAmount,
          dueNowAmount: r.dueNowAmount,
          paymentStatus: r.paymentStatus,
          paymentStage: r.paymentStage,
          payer: r.payer,
          paymentChannelLabel: r.paymentChannelLabel,
          paymentTarget: r.paymentTarget,
          paymentIsQris: Boolean(r.paymentIsQris),
          qrisImageUrl: r.qrisImageUrl || null,
          status: r.status,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/school-visit/invoice/:token/pdf(?unduh=1) - PDF invoice. */
function invoicePdfByToken(req, res, next) {
  try {
    const r = findByToken(req, res);
    if (!r) return undefined;
    const name = r.invoiceNumber || `INV-${r.requestCode}`;
    // streamInvoicePdf menulis Content-Disposition inline; ganti bila diminta unduh.
    const original = res.setHeader.bind(res);
    res.setHeader = (key, value) => (String(key).toLowerCase() === 'content-disposition' && req.query.unduh
      ? original(key, `attachment; filename="${name}.pdf"`)
      : original(key, value));
    return invoicePdfService.streamInvoicePdf(res, r);
  } catch (err) {
    return next(err);
  }
}

/** POST /api/v1/school-visit/requests/:code/whatsapp - kirim ulang invoice ke WhatsApp. */
async function resendInvoiceWhatsApp(req, res, next) {
  try {
    const resolved = resolveActor(req);
    const user = authService.currentTeacher(req);
    const code = String(req.params.code || '').toUpperCase();
    const request = schoolVisitModel.findRequestByCode(code);
    const owns = request && (
      (resolved && resolved.schoolId && Number(request.schoolId) === Number(resolved.schoolId))
      || (user && schoolVisitModel.listByUser(user.id).some((r) => r.id === request.id))
    );
    if (!owns) return res.status(404).json({ success: false, code: 'SCHOOL_VISIT_NOT_FOUND', message: 'Invoice tidak ditemukan untuk akun Anda.' });
    const result = await waService.sendInvoice(request, 'manual');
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

/** POST /api/v1/school-visit/bookings - pesan tanpa harus terhubung ke sekolah. */
function createUserBooking(req, res, next) {
  try {
    const user = authService.currentTeacher(req);
    const request = schoolVisitModel.createUserRequest(req.body || {}, user);
    flowNotify.later(() => flowNotify.svRequested(request));
    return res.status(201).json({
      success: true,
      data: {
        request,
        message: 'Pesanan terkirim. Admin Kidversa akan meninjau, lalu tagihan dikirim lewat WhatsApp setelah disetujui.',
      },
    });
  } catch (err) {
    if (err.statusCode === 401) return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', message: err.message });
    return res.status(400).json({ success: false, code: 'BOOKING_INVALID', message: err.message });
  }
}

/** GET /api/v1/school-visit/erapor */
function eraporList(req, res, next) {
  try {
    const scope = eraporScope(req, res);
    if (!scope) return undefined;
    return res.json({
      success: true,
      data: {
        scope: scope.teacherId ? 'teacher' : 'school',
        visits: schoolVisitModel.eraporList(scope.schoolId, { teacherId: scope.teacherId, schoolName: scope.schoolName }),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/school-visit/erapor/:visitId/children/:childId (JSON pratinjau) */
function eraporChild(req, res, next) {
  try {
    const scope = eraporScope(req, res);
    if (!scope) return undefined;
    const report = scopedReports(scope, { visitId: req.params.visitId })
      .find((r) => Number(r.child.id) === Number(req.params.childId));
    if (!report) return res.status(404).json({ success: false, code: 'ERAPOR_NOT_FOUND', message: 'E-Rapor tidak ditemukan.' });
    return res.json({ success: true, data: { report } });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/school-visit/erapor/:visitId/children/:childId/pdf */
async function eraporChildPdf(req, res, next) {
  try {
    const scope = eraporScope(req, res);
    if (!scope) return undefined;
    const report = scopedReports(scope, { visitId: req.params.visitId })
      .find((r) => Number(r.child.id) === Number(req.params.childId));
    if (!report) return res.status(404).json({ success: false, code: 'ERAPOR_NOT_FOUND', message: 'E-Rapor tidak ditemukan.' });
    const pdf = await eraporService.renderPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.inline ? 'inline' : 'attachment'}; filename="${eraporService.fileNameFor(report)}"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/school-visit/erapor/zip?visit=&kelas= - unduh semua (ZIP). */
async function eraporZip(req, res, next) {
  try {
    const scope = eraporScope(req, res);
    if (!scope) return undefined;
    const visitId = req.query.visit ? parseInt(req.query.visit, 10) : null;
    const className = req.query.kelas ? String(req.query.kelas) : null;
    const reports = scopedReports(scope, { visitId, className });
    if (reports.length === 0) {
      return res.status(404).json({ success: false, code: 'ERAPOR_EMPTY', message: 'Belum ada E-Rapor untuk diunduh.' });
    }
    const label = [
      'E-Rapor-School-Visit',
      eraporService.safeName(scope.schoolName || 'Sekolah'),
      visitId ? eraporService.safeName(reports[0].programTitle) : 'Semua',
      className ? `Kelas-${eraporService.safeName(className)}` : null,
    ].filter(Boolean).join('_');
    return eraporService.streamZip(res, reports, `${label}.zip`);
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/parent/school-visit-erapor/:visitId(/pdf) - orang tua. */
async function eraporForParent(req, res, next) {
  try {
    const child = req.child;
    const report = child ? schoolVisitModel.childReport(parseInt(req.params.visitId, 10), child.id) : null;
    if (!report || report.status !== 'completed') {
      return res.status(404).json({ success: false, code: 'ERAPOR_NOT_FOUND', message: 'E-Rapor belum tersedia.' });
    }
    if (!req.path.endsWith('/pdf')) return res.json({ success: true, data: { report } });
    const pdf = await eraporService.renderPdf(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${eraporService.fileNameFor(report)}"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
}

/**
 * Rekomendasi tugas rumah (AI Ollama/Qwen) untuk orang tua.
 *   GET  .../homework      hasil tersimpan (null bila belum dibuat)
 *   POST .../homework      buat (ulang) dengan AI
 *   GET  .../homework/pdf  PDF A4 (dibuat otomatis bila belum ada)
 */
function parentReport(req) {
  const child = req.child;
  const report = child ? schoolVisitModel.childReport(parseInt(req.params.visitId, 10), child.id) : null;
  return report && report.status === 'completed' ? report : null;
}

async function homeworkForParent(req, res, next) {
  try {
    const report = parentReport(req);
    if (!report) return res.status(404).json({ success: false, code: 'ERAPOR_NOT_FOUND', message: 'E-Rapor belum tersedia.' });
    const homeworkAi = require('../services/homework-ai.service'); // eslint-disable-line global-require
    let rec = homeworkAi.find(report.visitId, report.child.id);
    if (req.method === 'POST') rec = await homeworkAi.generate(report);
    if (!req.path.endsWith('/pdf')) return res.json({ success: true, data: { homework: rec } });
    if (!rec) rec = await homeworkAi.generate(report);
    const pdf = await homeworkAi.renderPdf(report, rec);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${homeworkAi.fileNameFor(report)}"`);
    return res.send(pdf);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'HOMEWORK_AI_FAILED', message: err.message });
    return next(err);
  }
}

/** POST /api/v1/school-visit/assignments/:id/child-stars - bintang khusus satu anak. */
function saveAssignmentChildStars(req, res, next) {
  try {
    const teacher = requireAssignedTeacher(req, res);
    if (!teacher) return undefined;
    const body = req.body || {};
    const detail = schoolVisitModel.saveChildStars(
      parseInt(req.params.id, 10),
      parseInt(body.child_id ?? body.childId, 10),
      Array.isArray(body.entries) ? body.entries : [],
      teacher
    );
    return res.json({ success: true, data: { ...detail, message: 'Bintang anak tersimpan.' } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'CHILD_STARS_FAILED', message: err.message });
    }
    return next(err);
  }
}

module.exports = {
  homeworkForParent,
  serveQrisImage,
  info, session, createRequest, addChild, confirmPayment, track, invoicePdf, serveIndicatorBadge,
  myAssignments, assignmentDetail, saveAssignmentAssessment,
  deleteAssignmentPhoto, servePhoto,
  eraporList, eraporChild, eraporChildPdf, eraporZip, eraporForParent, saveAssignmentChildStars,
  createUserBooking, excelExport, excelImport, resendInvoiceWhatsApp, deliverInvoiceInBackground,
  invoiceByToken, invoicePdfByToken,
};
