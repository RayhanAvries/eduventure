const teacherModel = require('../models/teacher.model');
const childModel = require('../models/child.model');
const schoolModel = require('../models/school.model');
const subscriptionModel = require('../models/subscription.model');
const teacherMemberModel = require('../models/teacher-member.model');
const classModel = require('../models/class.model');
const { getLevelConfig } = require('../models/class.model');
const headmasterModel = require('../models/headmaster.model');
const teacherTrainingModel = require('../models/teacher-training.model');
const authService = require('../services/auth.service');
const venue = require('../services/venue_client');
const behavior = require('../services/behavior.service');
const config = require('../config');
const { getDatabase } = require('../models/database');
const addressService = require('../services/address.service');
const scanOfficers = require('../models/scan-officer.model');

/**
 * AuthController - Pendaftaran & masuk guru, serta daftar sekolah venue.
 *
 * Guru mendaftar sekali, memilih sekolah dari venue (mis. daftar sekolah BPBD),
 * lalu seluruh data anak dikelola di portal ini.
 */

/** Data kepala sekolah yang terhubung ke akun guru ini (untuk sekolah aktifnya). */
function headmasterForTeacher(teacher) {
  if (!teacher) return null;
  const hm = headmasterModel.findByTeacher(teacher.id);
  if (!hm) return null;
  if (hm.school_id && teacher.school_id && Number(hm.school_id) !== Number(teacher.school_id)) return null;
  return hm;
}

function publicTeacher(teacher) {
  const school = teacher.school_id ? schoolModel.findById(teacher.school_id) : null;
  const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
  const featureAccess = publicSchool
    ? subscriptionModel.resolveSchoolFeatureAccess(publicSchool)
    : subscriptionModel.resolveSchoolFeatureAccess({ isPaid: false, planTier: 'free', activePlanCode: 'free' });
  const certifiedTrainings = teacherTrainingModel.listRowsByTeacher(teacher.id)
    .filter((tr) => teacherTrainingModel.isCertActive(tr));

  return {
    id: teacher.id,
    name: teacher.name,
    email: teacher.email,
    phone: teacher.phone,
    nip: teacher.nip || null,
    nuptk: teacher.nuptk || null,
    specialty: teacher.specialty || null,
    venueCode: teacher.venue_code,
    venueSchoolId: teacher.venue_school_id,
    schoolId: teacher.school_id || null,
    hasSchool: Boolean(publicSchool),
    school: publicSchool,
    schoolCode: publicSchool ? publicSchool.accessCode : null,
    planTier: publicSchool ? publicSchool.planTier : 'free',
    activePlanCode: publicSchool ? publicSchool.activePlanCode : 'free',
    planLabel: publicSchool ? publicSchool.planLabel : 'Akun Free Guru Mandiri',
    isPaid: publicSchool ? publicSchool.isPaid : false,
    features: featureAccess,
    featureCatalog: subscriptionModel.FEATURE_CATALOG,
    planExpiresAt: publicSchool ? publicSchool.licenseExpiresAt : null,
    licenseStatus: publicSchool ? publicSchool.licenseStatus : 'active',
    licenseActive: publicSchool ? publicSchool.isActive : true,
    schoolName: teacher.school_name,
    city: teacher.city,
    schoolAddress: teacher.school_address,
    headmasterName: teacher.headmaster_name,
    headmasterNip: teacher.headmaster_nip,
    hasSignature: Boolean(teacher.headmaster_signature),
    signatureUpdatedAt: teacher.headmaster_signature ? teacher.updated_at : null,
    educationLevel: teacher.education_level,
    jenjang: behavior.normalizeJenjang(teacher.education_level),
    teacherCode: teacher.teacher_code || null,
    assignedClass: teacher.assigned_class || null,
    payoutBankName: teacher.payout_bank_name || null,
    payoutAccountNumber: teacher.payout_account_number || null,
    payoutAccountHolder: teacher.payout_account_holder || null,
    membership: teacherMemberModel.resolveMembership(teacher),
    isCertifiedFacilitator: certifiedTrainings.length > 0,
    certifiedFacilitatorCount: certifiedTrainings.length,
    // Super app: satu akun bisa di banyak sekolah, bisa kepala sekolah, bisa petugas scan.
    schools: teacherModel.listSchools(teacher.id),
    isHeadmaster: Boolean(headmasterForTeacher(teacher)),
    scanVenues: scanOfficers.venuesForTeacher(teacher.id),
    status: teacher.status,
    createdAt: teacher.created_at,
  };
}

/** Jenjang portal -> teks jenjang yang dipakai venue. */
function toVenueLevel(jenjang) {
  return {
    PAUD: 'TK/PAUD',
    SD: 'SD/MI',
    SMP: 'SMP/MTs',
    SMA: 'SMA/SMK/MA',
  }[jenjang] || 'SD/MI';
}

/** GET /api/v1/auth/schools - daftar sekolah venue (informatif). */
async function schools(req, res, next) {
  try {
    const list = await venue.listSchools();
    res.json({ success: true, data: list });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/auth/school-by-code/:code - cek kode sekolah & kelas tersedia untuk guru. */
function lookupSchoolByCode(req, res, next) {
  try {
    const school = schoolModel.findByCode(req.params.code);
    if (!school) {
      return res.status(404).json({
        success: false,
        code: 'SCHOOL_NOT_FOUND',
        message: 'Kode sekolah tidak ditemukan. Periksa kembali kode dari Kepala Sekolah.',
      });
    }
    const pub = schoolModel.toPublicSchool(school);
    const levelConfig = getLevelConfig(pub.educationLevel);
    const classes = classModel.listBySchool(school.id);
    res.json({
      success: true,
      data: {
        school: {
          id: pub.id,
          name: pub.name,
          city: pub.city,
          educationLevel: pub.educationLevel,
          accessCode: pub.accessCode,
          licenseStatus: pub.licenseStatus,
        },
        levelConfig,
        classes,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/auth/register-school
 *
 * KEPALA SEKOLAH mendaftar lebih dulu. Portal membuat sekolah (status
 * `pending`) + kode akses kepala sekolah. Akses diberikan setelah superadmin
 * (Kidversa) mengaktifkan lisensi.
 */
async function registerSchool(req, res, next) {
  try {
    const body = req.body || {};
    const schoolName = String(body.school_name || body.name || '').trim();
    const city = String(body.city || '').trim();
    // Alamat terstruktur (Negara > Provinsi > Kota > Kecamatan > Kelurahan > Kode pos)
    const addr = body.address_parts && typeof body.address_parts === 'object' ? body.address_parts : {};
    const country = String(addr.country || body.country || 'Indonesia').trim() || 'Indonesia';
    const province = String(addr.province || body.province || '').trim();
    const district = String(addr.district || body.district || '').trim();
    const village = String(addr.village || body.village || '').trim();
    const postalCode = String(addr.postalCode || body.postal_code || '').trim();
    const street = String(addr.street || body.street || '').trim();
    const address = String(body.school_address || (typeof body.address === 'string' ? body.address : '') || '').trim()
      || addressService.formatAddress({ street, village, district, city: String(body.city || '').trim(), province, postalCode, country });
    const level = behavior.normalizeJenjang(body.education_level || 'SD');
    const headmasterName = String(body.headmaster_name || '').trim();
    const headmasterNip = String(body.headmaster_nip || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const accountName = String(body.account_name || body.pic_name || headmasterName || '').trim();
    const wantsAccount = Boolean(email || password);

    if (schoolName.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_SCHOOL', message: 'Nama sekolah minimal 3 karakter.' });
    }
    if (city.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_CITY', message: 'Kota/Kabupaten wajib diisi.' });
    }
    if (country === 'Indonesia') {
      const addressProblem = addressService.validateIndonesianAddress({ province, city, district, village, postalCode });
      if (addressProblem) {
        return res.status(400).json({ success: false, code: 'INVALID_ADDRESS', message: addressProblem });
      }
    }
    if (headmasterName.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_HEADMASTER', message: 'Nama kepala sekolah minimal 3 karakter.' });
    }
    if (wantsAccount) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Format email akun login tidak valid.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: 'Kata sandi akun login minimal 6 karakter.' });
      }
      if (accountName.length < 3) {
        return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Nama penanggung jawab akun minimal 3 karakter.' });
      }
      if (teacherModel.findByEmail(email) || headmasterModel.findByEmail(email)) {
        return res.status(409).json({
          success: false,
          code: 'EMAIL_TAKEN',
          message: 'Email sudah terdaftar. Gunakan email lain atau masuk ke akun yang sudah ada.',
        });
      }
    }
    if (schoolModel.findByName(schoolName)) {
      return res.status(409).json({
        success: false,
        code: 'SCHOOL_EXISTS',
        message: 'Sekolah dengan nama ini sudah terdaftar. Bila ini sekolah Anda, kepala sekolah dapat masuk di /kepala-sekolah memakai kode HM-XXXXX, dan guru bergabung memakai kode sekolah SC-XXXXX. Lupa kode? Hubungi Admin Kidversa.',
      });
    }

    // Daftarkan ke venue eksternal lebih dulu (opsional, tidak menyimpan apa pun di portal).
    let venueSchoolId = null;
    if (wantsAccount && venue.hasExternalVenue()) {
      try {
        const ensured = await venue.ensureSchool({
          name: schoolName,
          city: city || 'Kota Belum Diisi',
          address: address || `${schoolName}, ${city}`,
          education_level: toVenueLevel(level),
          pic_name: accountName,
          pic_phone: phone || '-',
        });
        if (ensured && ensured.id) venueSchoolId = ensured.id;
      } catch (err) {
        console.warn(`[Portal] Sekolah "${schoolName}" belum dapat didaftarkan ke venue: ${err.message}`);
      }
    }

    // Sekolah, kepala sekolah, dan akun guru disimpan dalam SATU transaksi:
    // bila salah satu gagal, tidak ada data setengah jadi yang membuat
    // pendaftaran ulang ditolak "sekolah sudah terdaftar".
    const created = getDatabase().transaction(() => {
      const newSchool = schoolModel.create({
        name: schoolName,
        city,
        address: address || `${schoolName}, ${city}`,
        country,
        province: province || null,
        district: district || null,
        village: village || null,
        postalCode: postalCode || null,
        street: street || null,
        educationLevel: level,
        phone: phone || null,
        email: email || null,
        planTier: 'free',
        licenseStatus: 'active',
      });
      const newHeadmaster = headmasterModel.ensureForSchool(newSchool.id, {
        name: headmasterName,
        nip: headmasterNip || null,
        email: wantsAccount ? email : null,
        password: wantsAccount ? password : null,
      });
      return { school: newSchool, headmaster: newHeadmaster, teacher: null };
    })();

    const { school, headmaster, teacher } = created;
    require('./sign-in.controller').clearAllSessions(res);
    authService.issueHeadmasterCookie(res, headmaster);
    if (teacher) authService.issueCookie(res, teacher);

    res.status(201).json({
      success: true,
      data: {
        school: schoolModel.toPublicSchool(school),
        headmaster: {
          id: headmaster.id,
          name: headmaster.name,
          code: headmaster.access_code,
        },
        codes: {
          schoolCode: school.access_code,
          headmasterCode: headmaster.access_code,
        },
        teacher: teacher ? publicTeacher(teacher) : null,
        autoLoggedIn: true,
        autoLoggedInHeadmaster: true,
        message: `Sekolah ${school.name} terdaftar. Anda langsung masuk ke Dashboard Kepala Sekolah.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/auth/register
 *
 * Guru bergabung ke sekolah yang SUDAH DIDAFTARKAN memakai kode sekolah.
 * Tersedia baik pada akun Free maupun Pro (kecuali sekolah ditangguhkan).
 */
async function register(req, res, next) {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    const nip = String(body.nip || '').trim();
    const nuptk = String(body.nuptk || '').trim();
    const specialty = String(body.specialty || '').trim();
    const city = String(body.city || '').trim();
    const levelInput = behavior.normalizeJenjang(body.education_level || 'SD');
    const schoolCode = String(body.school_code || body.schoolCode || '').trim();
    const schoolIdInput = parseInt(body.school_id, 10);

    if (name.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Nama guru minimal 3 karakter.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Format email tidak valid.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: 'Kata sandi minimal 6 karakter.' });
    }

    const hasSchoolInput = Boolean(schoolCode) || Number.isFinite(schoolIdInput);
    const school = schoolCode
      ? schoolModel.findByCode(schoolCode)
      : (Number.isFinite(schoolIdInput) ? schoolModel.findById(schoolIdInput) : null);

    if (hasSchoolInput && !school) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_NOT_FOUND',
        message: 'Kode sekolah tidak ditemukan. Kosongkan kode sekolah jika ingin daftar dengan Akun Free Guru Mandiri.',
      });
    }

    const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
    if (publicSchool && publicSchool.licenseStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        code: 'LICENSE_INACTIVE',
        licenseStatus: publicSchool.licenseStatus,
        message: 'Akses sekolah sedang ditangguhkan. Hubungi superadmin Kidversa.',
      });
    }

    // Sinkronkan sekolah ke venue eksternal bila dikonfigurasi (best-effort).
    let venueSchoolId = null;
    if (school && venue.hasExternalVenue()) {
      try {
        const ensured = await venue.ensureSchool({
          name: school.name,
          city: school.city || 'Kota Belum Diisi',
          address: school.address || undefined,
          education_level: toVenueLevel(publicSchool.educationLevel),
          pic_name: name,
          pic_phone: phone || '-',
        });
        if (ensured && ensured.id) venueSchoolId = ensured.id;
      } catch (err) {
        console.warn(`[Portal] Sekolah "${school.name}" belum dapat didaftarkan ke venue: ${err.message}`);
      }
    }

    const teacher = teacherModel.create({
      name,
      email,
      password,
      phone: phone || null,
      nip: nip || null,
      nuptk: nuptk || null,
      specialty: specialty || null,
      venue_code: config.venue.code,
      venue_school_id: venueSchoolId,
      school_id: school ? school.id : null,
      school_name: school ? school.name : null,
      city: school ? school.city : (city || null),
      school_address: school ? school.address : null,
      education_level: publicSchool ? publicSchool.educationLevel : levelInput,
      assigned_class: null,
    });

    require('./sign-in.controller').clearAllSessions(res);
    authService.issueCookie(res, teacher);

    res.status(201).json({
      success: true,
      data: {
        teacher: publicTeacher(teacher),
        venueSchoolLinked: Boolean(venueSchoolId),
        message: school
          ? `Akun guru dibuat (Kode Guru: ${teacher.teacher_code}) dan tergabung ke ${school.name}.`
          : `Akun Free Guru Mandiri aktif (Kode Guru: ${teacher.teacher_code}). Anda dapat langsung memakai fitur Member, E-Book, Webinar, dan Merchandise.`,
      },
    });
  } catch (err) {
    if (/sudah terdaftar/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'EMAIL_TAKEN', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/auth/login */
async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const teacher = teacherModel.findByEmail(email);

    if (!teacher || !teacherModel.verifyPassword(password, teacher.password_hash)) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau kata sandi tidak sesuai.',
      });
    }
    if (teacher.status !== 'active') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INACTIVE',
        message: 'Akun guru tidak aktif. Hubungi pengelola portal.',
      });
    }

    // Konsep berbayar: hanya blokir bila sekolah ditangguhkan superadmin.
    if (teacher.school_id) {
      const school = schoolModel.findById(teacher.school_id);
      const publicSchool = school ? schoolModel.toPublicSchool(school) : null;
      if (publicSchool && publicSchool.licenseStatus === 'suspended') {
        return res.status(403).json({
          success: false,
          code: 'LICENSE_INACTIVE',
          licenseStatus: publicSchool.licenseStatus,
          school: publicSchool,
          message: 'Akses sekolah sedang ditangguhkan. Hubungi superadmin Kidversa.',
        });
      }
    }

    require('./sign-in.controller').clearAllSessions(res);
    authService.issueCookie(res, teacher);
    res.json({ success: true, data: { teacher: publicTeacher(teacher) } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/auth/logout */
function logout(req, res) {
  authService.clearCookie(res);
  // Identitas toko & cookie sesi portal lama ikut dihapus.
  res.clearCookie('nn.facilitator.sid', { path: '/' });
  res.clearCookie('nn.store.sid', { path: '/' });
  // Masuk terpadu: tutup juga sesi peran lain.
  require('./sign-in.controller').clearAllSessions(res);
  res.json({ success: true, data: { loggedOut: true } });
}

/** GET /api/v1/auth/me */
function me(req, res) {
  const teacher = authService.currentTeacher(req);
  if (!teacher) {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Belum masuk.' });
  }

  const children = childModel.listByTeacher(teacher.id, {});
  const classes = childModel.classSummary(teacher.id);

  res.json({
    success: true,
    data: {
      teacher: publicTeacher(teacher),
      stats: {
        children: children.length,
        classes: classes.length,
        loggedToday: children.filter((child) => child.hasLogToday).length,
      },
      brand: config.brand,
      venue: venue.describe(),
    },
  });
}

/** PUT /api/v1/auth/profile - khusus biodata & rekening honor akun guru (bukan data kepala sekolah) */
function updateProfile(req, res, next) {
  try {
    const body = { ...(req.body || {}) };
    delete body.assigned_class;
    delete body.assignedClass;
    delete body.headmaster_name;
    delete body.headmasterName;
    delete body.headmaster_nip;
    delete body.headmasterNip;
    delete body.headmaster_signature;
    delete body.headmasterSignature;

    const rawAccNo = body.payout_account_number ?? body.payoutAccountNumber;
    if (rawAccNo !== undefined && String(rawAccNo || '').trim()) {
      const cleanDigits = String(rawAccNo).replace(/[^0-9A-Za-z]/g, '');
      if (cleanDigits.length < 5) {
        return res.status(400).json({
          success: false,
          code: 'PAYOUT_ACCOUNT_INVALID',
          message: 'Nomor rekening penerima honor minimal 5 digit.',
        });
      }
    }

    const teacher = teacherModel.updateProfile(req.teacher.id, body);
    res.json({ success: true, data: { teacher: publicTeacher(teacher) } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/auth/change-password */
function changePassword(req, res, next) {
  try {
    const { oldPassword, newPassword } = req.body || {};
    teacherModel.changePassword(req.teacher.id, oldPassword, newPassword);
    res.json({ success: true, data: { changed: true } });
  } catch (err) {
    if (/tidak sesuai|minimal/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_PASSWORD', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/auth/school-accounts - daftar akun guru/operator milik sekolah ini */
function listSchoolAccounts(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.json({ success: true, data: { accounts: [publicTeacher(req.teacher)] } });
    }
    const rows = teacherModel.listAllBySchool(req.teacher.school_id, { includeInactive: true });
    res.json({
      success: true,
      data: {
        accounts: rows.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          teacherCode: row.teacher_code || null,
          assignedClass: row.assigned_class || null,
          status: row.status,
          createdAt: row.created_at,
          isSelf: Number(row.id) === Number(req.teacher.id),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/auth/school-accounts - buat akun login guru baru dari dalam dashboard sekolah */
function createSchoolAccount(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_REQUIRED',
        message: 'Akun belum terhubung ke data sekolah.',
      });
    }
    const school = schoolModel.findById(req.teacher.school_id);
    if (!school) {
      return res.status(404).json({ success: false, code: 'SCHOOL_NOT_FOUND', message: 'Sekolah tidak ditemukan.' });
    }

    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    const assignedClass = String(body.assigned_class || body.assignedClass || '').trim() || null;

    if (name.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Nama akun minimal 3 karakter.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Format email tidak valid.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: 'Kata sandi minimal 6 karakter.' });
    }

    const created = teacherModel.create({
      name,
      email,
      password,
      phone: phone || null,
      venue_code: req.teacher.venue_code || config.venue.code,
      venue_school_id: req.teacher.venue_school_id || null,
      school_id: school.id,
      school_name: school.name,
      city: school.city,
      school_address: school.address,
      education_level: school.education_level || req.teacher.education_level,
      assigned_class: assignedClass,
    });

    res.status(201).json({
      success: true,
      data: {
        account: {
          id: created.id,
          name: created.name,
          email: created.email,
          phone: created.phone,
          teacherCode: created.teacher_code,
          assignedClass: created.assigned_class,
          schoolCode: school.access_code,
          status: created.status,
          createdAt: created.created_at,
        },
        message: `Akun guru ${created.name}${created.assigned_class ? ` (Kelas ${created.assigned_class})` : ''} berhasil dibuat dengan Kode Guru ${created.teacher_code}.`,
      },
    });
  } catch (err) {
    if (/sudah terdaftar/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'EMAIL_TAKEN', message: err.message });
    }
    next(err);
  }
}

/** PUT /api/v1/auth/school-accounts/:id - hanya kepala sekolah yang mengatur penugasan kelas guru */
function updateSchoolAccount(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Akun belum terhubung ke data sekolah.' });
    }
    const patch = { ...(req.body || {}) };
    delete patch.assigned_class;
    delete patch.assignedClass;
    const updated = teacherModel.updateAccountForSchool(parseInt(req.params.id, 10), req.teacher.school_id, patch);
    if (!updated) {
      return res.status(404).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Akun guru tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        account: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          phone: updated.phone,
          teacherCode: updated.teacher_code,
          assignedClass: updated.assigned_class,
          status: updated.status,
          createdAt: updated.created_at,
        },
        message: `Data akun ${updated.name} diperbarui.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/auth/join-school - guru mandiri bergabung ke sekolah memakai kode sekolah SC-XXXXX */
function joinSchool(req, res, next) {
  try {
    const code = String((req.body && (req.body.school_code || req.body.schoolCode)) || '').trim();
    if (!code) {
      return res.status(400).json({ success: false, code: 'CODE_REQUIRED', message: 'Kode sekolah wajib diisi.' });
    }
    const school = schoolModel.findByCode(code);
    if (!school) {
      return res.status(404).json({ success: false, code: 'SCHOOL_NOT_FOUND', message: 'Kode sekolah tidak ditemukan.' });
    }
    const pub = schoolModel.toPublicSchool(school);
    if (pub.licenseStatus === 'suspended') {
      return res.status(403).json({ success: false, code: 'LICENSE_INACTIVE', message: 'Akses sekolah sedang ditangguhkan.' });
    }
    const updated = teacherModel.assignToSchool(req.teacher.id, school, req.teacher.assigned_class);
    res.json({
      success: true,
      data: {
        teacher: publicTeacher(updated),
        message: `Berhasil bergabung ke ${school.name}.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/auth/switch-school - pindah sekolah aktif (guru di banyak sekolah). */
function switchSchool(req, res, next) {
  try {
    const schoolId = parseInt((req.body && (req.body.school_id || req.body.schoolId)) || '', 10);
    const school = Number.isFinite(schoolId) ? schoolModel.findById(schoolId) : null;
    if (!school) {
      return res.status(404).json({ success: false, code: 'SCHOOL_NOT_FOUND', message: 'Sekolah tidak ditemukan.' });
    }
    const updated = teacherModel.switchSchool(req.teacher.id, school);
    if (!updated) {
      return res.status(403).json({ success: false, code: 'NOT_MEMBER', message: 'Anda belum bergabung di sekolah ini. Masukkan kode sekolahnya dulu.' });
    }
    res.json({ success: true, data: { teacher: publicTeacher(updated), message: `Sekarang memakai ${school.name}.` } });
  } catch (err) {
    next(err);
  }
  return undefined;
}

/** POST /api/v1/auth/open-headmaster - buka Dashboard Kepala Sekolah dari akun guru yang sama. */
function openHeadmaster(req, res, next) {
  try {
    const hm = headmasterForTeacher(req.teacher);
    if (!hm) {
      return res.status(403).json({ success: false, code: 'NOT_HEADMASTER', message: 'Akun ini belum tercatat sebagai kepala sekolah di sekolah aktif.' });
    }
    authService.issueHeadmasterCookie(res, hm);
    res.json({ success: true, data: { next: '/kepala-sekolah' } });
  } catch (err) {
    next(err);
  }
  return undefined;
}

module.exports = {
  switchSchool,
  openHeadmaster,
  registerSchool,
  schools,
  lookupSchoolByCode,
  register,
  login,
  logout,
  me,
  updateProfile,
  joinSchool,
  changePassword,
  listSchoolAccounts,
  createSchoolAccount,
  updateSchoolAccount,
  publicTeacher,
};
