const crypto = require('crypto');
const teacherModel = require('../models/teacher.model');
const schoolModel = require('../models/school.model');
const headmasterModel = require('../models/headmaster.model');
const childModel = require('../models/child.model');
const parentAccounts = require('../models/parent-account.model');
const venueModel = require('../models/venue.model');
const authService = require('../services/auth.service');
const venueAuth = require('../services/venue-auth.service');
const parentAuth = require('../services/parent-auth.service');
const config = require('../config');

/**
 * Masuk terpadu (satu pintu untuk semua peran).
 *
 * Pengguna cukup mengetik email + kata sandi, atau kode akses. Server yang
 * mengenali jenis akunnya:
 *   - email + kata sandi  -> akun User, Pengelola Wisata, atau Orang Tua
 *                            (semua akun dengan email & sandi yang cocok ikut
 *                            dibukakan sesinya, lalu diarahkan ke yang utama)
 *   - kode HM-XXXXX       -> Kepala Sekolah
 *   - kode akses anak     -> Orang Tua (lihat laporan anak tanpa akun)
 *   - "admin" + kunci     -> Admin Kidversa
 *
 * Endpoint:
 *   POST /api/v1/auth/sign-in   { identifier, password }
 *   GET  /api/v1/auth/session   sesi aktif (untuk melewati halaman masuk)
 */

const HOME = {
  user: '/',
  kepalaSekolah: '/kepala-sekolah',
  pengelolaWisata: '/pengelola-wisata',
  orangTua: '/orang-tua',
  admin: '/admin',
};

const LABEL = {
  user: 'Guru',
  kepalaSekolah: 'Kepala Sekolah',
  pengelolaWisata: 'Pengelola Wisata',
  orangTua: 'Orang Tua',
  admin: 'Admin Kidversa',
};

// --- pembatas percobaan sederhana (per IP, 20 percobaan / 10 menit) --------
const WINDOW_MS = 10 * 60 * 1000;
const MAX_TRIES = 20;
const attempts = new Map();

function tooMany(req) {
  const ip = req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    attempts.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_TRIES;
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function fail(res, status, code, message) {
  return res.status(status).json({ success: false, code, message });
}

function ok(res, role, extra = {}) {
  return res.json({
    success: true,
    data: { role, roleLabel: LABEL[role], home: HOME[role], ...extra },
  });
}

/** Coba akun Kepala Sekolah lewat Email + Kata Sandi. */
function matchHeadmaster(email, password) {
  const hm = headmasterModel.findByEmail(email);
  if (!hm || !headmasterModel.verifyPassword(password, hm.password_hash)) return null;
  if (hm.school_id) {
    const school = schoolModel.findById(hm.school_id);
    const pub = school ? schoolModel.toPublicSchool(school) : null;
    if (pub && pub.licenseStatus === 'suspended') {
      return { blocked: 'Akses sekolah Anda sedang ditangguhkan. Hubungi Admin Kidversa.' };
    }
  }
  return { role: 'kepalaSekolah', issue: (res) => authService.issueHeadmasterCookie(res, hm) };
}

/** Coba akun User (guru/pengikut). */
function matchTeacher(email, password) {
  const teacher = teacherModel.findByEmail(email);
  if (!teacher || !teacherModel.verifyPassword(password, teacher.password_hash)) return null;
  if (teacher.status !== 'active') {
    return { blocked: 'Akun Anda tidak aktif. Hubungi pengelola sekolah atau Admin Kidversa.' };
  }
  if (teacher.school_id) {
    const school = schoolModel.findById(teacher.school_id);
    const pub = school ? schoolModel.toPublicSchool(school) : null;
    if (pub && pub.licenseStatus === 'suspended') {
      return { blocked: 'Akses sekolah Anda sedang ditangguhkan. Hubungi Admin Kidversa.' };
    }
  }
  return { role: 'user', issue: (res) => authService.issueCookie(res, teacher) };
}

/** Coba akun Pengelola Wisata. */
function matchVenueManager(email, password) {
  const manager = venueModel.findManagerByEmail(email);
  if (!manager || !venueModel.verifyManagerPassword(password, manager.password_hash)) return null;
  if (manager.status !== 'active') {
    return { blocked: 'Akun pengelola wisata Anda tidak aktif. Hubungi pemilik wisata.' };
  }
  const venue = venueModel.findVenueById(manager.venue_id);
  if (!venue || venue.status !== 'active') {
    return { blocked: 'Wisata Anda sedang tidak aktif. Hubungi Admin Kidversa.' };
  }
  return { role: 'pengelolaWisata', issue: (res) => venueAuth.issueCookie(res, manager, venue) };
}

/** Coba akun Orang Tua. */
function matchParent(email, password) {
  const parent = parentAccounts.authenticate(email, password);
  if (!parent) return null;
  return { role: 'orangTua', issue: (res) => parentAuth.issueCookie(res, parent) };
}

/** POST /api/v1/auth/sign-in */
function signIn(req, res, next) {
  try {
    if (tooMany(req)) {
      return fail(res, 429, 'TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan masuk. Coba lagi dalam beberapa menit.');
    }

    const body = req.body || {};
    const identifier = String(body.identifier || body.email || '').trim();
    const password = String(body.password || '');

    if (!identifier) {
      return fail(res, 400, 'IDENTIFIER_REQUIRED', 'Isi email atau kode akses Anda.');
    }

    // --- email + kata sandi --------------------------------------------------
    if (identifier.includes('@')) {
      if (!password) {
        return fail(res, 400, 'PASSWORD_REQUIRED', 'Isi kata sandi Anda.');
      }
      const email = identifier.toLowerCase();
      const results = [
        matchHeadmaster(email, password),
        matchTeacher(email, password),
        matchVenueManager(email, password),
        matchParent(email, password),
      ].filter(Boolean);

      const usable = results.filter((r) => r.role);
      if (usable.length === 0) {
        const blocked = results.find((r) => r.blocked);
        if (blocked) return fail(res, 403, 'ACCOUNT_BLOCKED', blocked.blocked);
        return fail(res, 401, 'INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.');
      }

      // Masuk baru menggantikan sesi lama (agar tidak terbawa akun sebelumnya).
      clearAllSessions(res);
      // Semua akun yang cocok ikut dibuka; yang pertama jadi tujuan utama.
      usable.forEach((r) => r.issue(res));
      return ok(res, usable[0].role, { roles: usable.map((r) => r.role) });
    }

    // --- Admin Kidversa: "admin" + kunci admin --------------------------------
    if (identifier.toLowerCase() === 'admin') {
      if (!password) {
        return fail(res, 400, 'PASSWORD_REQUIRED', 'Isi kunci admin pada kolom kata sandi.');
      }
      if (!safeEqual(password, config.admin.key)) {
        return fail(res, 401, 'INVALID_CREDENTIALS', 'Kunci admin tidak sesuai.');
      }
      return ok(res, 'admin', { adminKey: config.admin.key });
    }

    // --- kode akses ------------------------------------------------------------
    const code = identifier.toUpperCase().replace(/\s+/g, '');

    const headmaster = headmasterModel.findByCode(code);
    if (headmaster) {
      clearAllSessions(res);
      authService.issueHeadmasterCookie(res, headmaster);
      return ok(res, 'kepalaSekolah', { name: headmaster.name || null });
    }

    // Kode anak tidak membedakan huruf besar/kecil (kode baru huruf kecil, mis. bakiro).
    const child = childModel.findByAccessCode(identifier);
    if (child) {
      clearAllSessions(res);
      return ok(res, 'orangTua', { parentCode: child.access_code });
    }

    if (/^SC-?/.test(code)) {
      return fail(res, 400, 'SCHOOL_CODE', 'Ini Kode Sekolah untuk guru mendaftar di halaman Daftar. Kepala Sekolah masuk memakai Email & Kata Sandi atau Kode Kepala Sekolah (HM-XXXXX).');
    }

    return fail(res, 401, 'UNKNOWN_IDENTIFIER', 'Email atau kode akses tidak dikenali. Periksa kembali penulisannya.');
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/auth/session - sesi yang sedang aktif (urut prioritas). */
function session(req, res) {
  const active = [];
  const t = authService.currentTeacher(req);
  if (t) active.push('user');
  if (venueAuth.current(req)) active.push('pengelolaWisata');
  if (authService.currentHeadmaster(req)) active.push('kepalaSekolah');
  if (parentAuth.current(req)) active.push('orangTua');
  const role = active[0] || null;
  const roleLabel = role === 'user'
    ? (t && t.school_id ? 'Guru' : 'Akun Pribadi')
    : (role ? LABEL[role] : null);
  res.json({
    success: true,
    data: { role, roleLabel, home: role ? HOME[role] : null, roles: active },
  });
}

/**
 * Keluar dari semua sesi sekaligus. Satu kali masuk bisa membuka beberapa
 * sesi (mis. akun User + Pengelola Wisata dengan email yang sama), jadi
 * tombol Keluar di portal mana pun menutup semuanya.
 */
function clearAllSessions(res) {
  authService.clearCookie(res);
  authService.clearHeadmasterCookie(res);
  venueAuth.clearCookie(res);
  parentAuth.clearCookie(res);
  res.clearCookie('nn.facilitator.sid', { path: '/' });
  res.clearCookie('nn.store.sid', { path: '/' });
}

module.exports = { signIn, session, clearAllSessions };
