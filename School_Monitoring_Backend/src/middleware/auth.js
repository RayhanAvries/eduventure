const authService = require('../services/auth.service');
const childModel = require('../models/child.model');
const schoolModel = require('../models/school.model');
const subscriptionModel = require('../models/subscription.model');

/**
 * Middleware autentikasi portal.
 *
 * - Guru : cookie sesi bertanda tangan (HMAC).
 * - Orang tua / anak : kode akses (tanpa akun), divalidasi ke tabel anak.
 */

function requireTeacher(req, res, next) {
  const teacher = authService.currentTeacher(req);
  if (!teacher) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Sesi guru tidak ditemukan atau sudah berakhir. Silakan masuk kembali.',
    });
  }
  req.teacher = teacher;
  return next();
}

/**
 * Autentikasi pemesan tiket wisata terpadu:
 *   - Akun User / Guru (`teacher`)
 *   - Akun Keluarga / Orang Tua (`parent`) — memesan untuk anak-anaknya yang tidak punya akun login sendiri.
 */
function requireTicketActor(req, res, next) {
  const teacher = authService.currentTeacher(req);
  if (teacher) {
    req.teacher = teacher;
    req.ticketActor = { kind: 'teacher', teacher, buyerType: 'user' };
    return next();
  }
  // eslint-disable-next-line global-require
  const parentAuth = require('../services/parent-auth.service');
  const parent = parentAuth.current(req);
  if (parent) {
    req.parent = parent;
    req.ticketActor = { kind: 'parent', parent, buyerType: 'family' };
    return next();
  }
  return res.status(401).json({
    success: false,
    code: 'UNAUTHORIZED',
    message: 'Silakan masuk menggunakan akun User atau akun Keluarga / Orang Tua untuk melanjutkan.',
  });
}

/** Membaca kode akses dari body/query/param dan melampirkan anak ke request. */
function attachChildByCode(req, res, next) {
  // Header X-Parent-Code dipakai halaman belanja agar kode tidak muncul di URL.
  const raw = (req.get && req.get('x-parent-code'))
    || (req.body && req.body.code)
    || (req.query && req.query.code)
    || (req.params && req.params.code)
    || '';

  const normalized = String(raw).trim().toUpperCase();

  // Akun orang tua: anak dipilih lewat header X-Parent-Child (harus tertaut).
  if (!normalized) {
    // eslint-disable-next-line global-require
    const parentAuth = require('../services/parent-auth.service');
    const parent = parentAuth.current(req);
    const childId = parseInt((req.get && req.get('x-parent-child')) || (req.body && req.body.child_id) || '', 10);
    if (parent && Number.isFinite(childId)) {
      // eslint-disable-next-line global-require
      const linked = require('../models/parent-account.model').findLinkedChild(parent.id, childId);
      if (!linked) {
        return res.status(404).json({
          success: false,
          code: 'CHILD_NOT_LINKED',
          message: 'Anak ini belum tertaut di akun Anda atau kode aksesnya sudah dinonaktifkan wali kelas.',
        });
      }
      req.parent = parent;
      req.child = linked;
      return next();
    }
  }

  if (!normalized) {
    return res.status(400).json({
      success: false,
      code: 'CODE_REQUIRED',
      message: 'Kode akses wajib diisi.',
    });
  }

  const child = childModel.findByAccessCode(normalized);
  if (!child) {
    return res.status(404).json({
      success: false,
      code: 'CODE_NOT_FOUND',
      message: 'Kode akses tidak ditemukan atau sudah tidak aktif.',
    });
  }

  req.child = child;
  return next();
}

/** Menjaga agar guru hanya mengakses anak miliknya. */
function requireOwnChild(req, res, next) {
  const childId = parseInt(req.params.childId || req.params.id, 10);
  if (!Number.isFinite(childId)) {
    return res.status(400).json({ success: false, code: 'INVALID_ID', message: 'ID anak tidak valid.' });
  }

  const child = childModel.findByIdForTeacher(childId, req.teacher.id);
  if (!child) {
    return res.status(404).json({
      success: false,
      code: 'CHILD_NOT_FOUND',
      message: 'Data anak tidak ditemukan pada akun Anda.',
    });
  }

  req.child = child;
  return next();
}

function notFound(req, res) {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    message: `Rute ${req.method} ${req.originalUrl} tidak ditemukan.`,
  });
}

/**
 * Ubah galat teknis yang umum menjadi pesan yang jelas bagi pengguna.
 * Mengembalikan { status, code, message } atau null bila tidak dikenali.
 */
function describeKnownError(err) {
  // Body JSON rusak / terlalu besar (body-parser)
  if (err.type === 'entity.parse.failed') {
    return { status: 400, code: 'INVALID_JSON', message: 'Data yang dikirim tidak terbaca (format JSON rusak). Muat ulang halaman lalu kirim kembali.' };
  }
  if (err.type === 'entity.too.large') {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Data atau berkas yang dikirim terlalu besar. Kecilkan ukuran foto/berkas lalu coba lagi.' };
  }
  // SQLite: data ganda / relasi tidak valid / data wajib kosong
  const sqlCode = String(err.code || '');
  if (sqlCode.startsWith('SQLITE_CONSTRAINT')) {
    const text = String(err.message || '');
    const column = (text.match(/:\s*\w+\.(\w+)/) || [])[1] || '';
    const FIELD = {
      email: 'Email', npsn: 'NPSN', access_code: 'Kode akses', teacher_code: 'Kode guru',
      code: 'Kode', name: 'Nama', phone: 'Nomor telepon', nip: 'NIP', invoice_number: 'Nomor invoice',
    };
    const label = FIELD[column] || (column ? column.replace(/_/g, ' ') : 'Data');
    if (sqlCode === 'SQLITE_CONSTRAINT_UNIQUE' || sqlCode === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return { status: 409, code: 'DUPLICATE_DATA', message: `${label} tersebut sudah terdaftar. Gunakan ${label.toLowerCase()} lain atau masuk dengan akun yang sudah ada.` };
    }
    if (sqlCode === 'SQLITE_CONSTRAINT_NOTNULL') {
      return { status: 400, code: 'MISSING_FIELD', message: `${label} wajib diisi.` };
    }
    if (sqlCode === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return { status: 400, code: 'INVALID_REFERENCE', message: 'Data yang dirujuk (sekolah, kelas, atau akun) tidak ditemukan. Muat ulang halaman lalu coba lagi.' };
    }
    return { status: 400, code: 'INVALID_DATA', message: 'Data tidak memenuhi aturan penyimpanan. Periksa kembali isian Anda.' };
  }
  if (sqlCode === 'SQLITE_BUSY' || sqlCode === 'SQLITE_LOCKED') {
    return { status: 503, code: 'DATABASE_BUSY', message: 'Database sedang sibuk. Tunggu beberapa detik lalu coba lagi.' };
  }
  // Validasi dari model: `throw new Error('Email sudah terdaftar...')`.
  // Hanya Error polos tanpa kode/status; TypeError/ReferenceError (bug) tetap 500.
  if (err instanceof Error && err.name === 'Error' && !err.code && !err.statusCode && !err.status
    && err.message && !/^(Cannot|undefined|null|SQLITE)/i.test(err.message)) {
    return { status: 400, code: 'VALIDATION_ERROR', message: err.message };
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const known = describeKnownError(err);
  const status = known ? known.status : (err.statusCode || err.status || 500);
  const isServerError = status >= 500 && !known;

  if (isServerError) {
    // Nomor rujukan agar galat di layar pengguna bisa dicocokkan dengan log server.
    const ref = `ERR-${Date.now().toString(36).toUpperCase()}`;
    console.error(`[Portal] ${ref} ${req.method} ${req.originalUrl}`, err);
    return res.status(status).json({
      success: false,
      code: err.code && !/^SQLITE|^E[A-Z]+$/.test(String(err.code)) ? err.code : 'INTERNAL_ERROR',
      ref,
      message: `Server mengalami galat saat memproses ${req.method} ${req.originalUrl.split('?')[0]}. `
        + `Coba lagi beberapa saat. Bila berulang, laporkan kode ${ref} kepada Admin Kidversa.`,
    });
  }

  if (status === 403 && err.code === 'ORIGIN_NOT_ALLOWED') {
    console.warn(`[Portal] Akses ditolak dari ${req.headers.origin}: ${req.method} ${req.originalUrl}`);
  }

  return res.status(status).json({
    success: false,
    code: (known && known.code) || err.code || 'REQUEST_ERROR',
    message: (known && known.message) || err.message || 'Permintaan tidak dapat diproses.',
  });
}

/** Pastikan akun sekolah tidak ditangguhkan (baik Free maupun Pro boleh lewat). */
function requireActiveLicense(req, res, next) {
  try {
    if (!req.teacher || !req.teacher.school_id) return next();

    const school = schoolModel.findById(req.teacher.school_id);
    const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
    if (!publicSchool || publicSchool.licenseStatus !== 'suspended') return next();

    return res.status(403).json({
      success: false,
      code: 'LICENSE_INACTIVE',
      licenseStatus: publicSchool.licenseStatus,
      message: 'Akses sekolah sedang ditangguhkan. Hubungi superadmin Kidversa.',
    });
  } catch (err) {
    return next(err);
  }
}

/** Fitur berbayar / terkunci sesuai konfigurasi paket aktif sekolah. */
function requirePaidPlan(featureLabel = 'Fitur ini', featureKey = null) {
  return (req, res, next) => {
    try {
      if (!req.teacher) return next();
      if (!req.teacher.school_id) {
        const freeSchool = { isPaid: false, planTier: 'free', activePlanCode: 'free' };
        if (subscriptionModel.hasFeatureAccess(freeSchool, featureKey)) return next();
        return res.status(402).json({
          success: false,
          code: 'PAID_PLAN_REQUIRED',
          planTier: 'free',
          activePlanCode: 'free',
          featureKey: featureKey || null,
          feature: featureLabel,
          message: `${featureLabel} memerlukan sekolah dengan Paket Pro aktif. Gabung ke sekolah Anda atau minta Kepala Sekolah menarik akun Anda di /kepala-sekolah.`,
        });
      }

      const school = schoolModel.findById(req.teacher.school_id);
      const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
      if (publicSchool && subscriptionModel.hasFeatureAccess(publicSchool, featureKey)) return next();

      return res.status(402).json({
        success: false,
        code: 'PAID_PLAN_REQUIRED',
        planTier: publicSchool ? publicSchool.planTier : 'free',
        activePlanCode: publicSchool ? publicSchool.activePlanCode : 'free',
        featureKey: featureKey || null,
        feature: featureLabel,
        message: `${featureLabel} belum dibuka pada paket sekolah Anda. Fitur ini dibeli oleh Kepala Sekolah dari Admin Kidversa melalui portal /kepala-sekolah (menu Paket Rapor & Deteksi).`,
      });
    } catch (err) {
      return next(err);
    }
  };
}

/** Pastikan guru sudah terhubung ke sekolah (ditarik Kepsek atau gabung via kode sekolah). */
function requireSchoolAttached(req, res, next) {
  if (!req.teacher || !req.teacher.school_id) {
    return res.status(403).json({
      success: false,
      code: 'SCHOOL_REQUIRED',
      message: 'Fitur sekolah terkunci. Akun Anda belum terhubung ke sekolah mana pun. Minta Kepala Sekolah menarik akun Anda di /kepala-sekolah atau masukkan Kode Sekolah (SC-XXXXX).',
    });
  }
  return next();
}

module.exports = {
  requireActiveLicense,
  requireSchoolAttached,
  requirePaidPlan,
  requireTeacher,
  requireTicketActor,
  attachChildByCode,
  requireOwnChild,
  notFound,
  errorHandler,
};
