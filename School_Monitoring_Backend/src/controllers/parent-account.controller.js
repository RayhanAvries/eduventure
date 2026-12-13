const parentAccounts = require('../models/parent-account.model');
const parentAuth = require('../services/parent-auth.service');

/**
 * ParentAccountController - daftar, masuk, dan menautkan anak.
 *
 *   POST /parent/account/register         { name, email, phone, password, code? }
 *   POST /parent/account/login            { email, password }
 *   POST /parent/account/logout
 *   GET  /parent/account/me               profil + daftar anak tertaut
 *   PUT  /parent/account/profile          { name, phone }
 *   PUT  /parent/account/password         { oldPassword, newPassword }
 *   POST /parent/account/children/preview { code }  -> nama anak (belum ditautkan)
 *   POST /parent/account/children         { code, relation? }
 *   DELETE /parent/account/children/:childId
 *   POST /parent/account/children/register { name, birthDate, gender, schoolName?, className?, relation?, force? }
 *   PUT  /parent/account/children/:childId/school { schoolName, className }
 */

// Pembatas percobaan sederhana (login & tebak kode).
const attempts = new Map();
function tooMany(req, bucket, max = 15) {
  const key = `${bucket}:${req.ip || 'local'}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now > entry.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + 60000 });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

function limited(res) {
  return res.status(429).json({ success: false, code: 'TOO_MANY_ATTEMPTS', message: 'Terlalu banyak percobaan. Coba lagi dalam satu menit.' });
}

function handle(res, next, err, code) {
  if (err && err.statusCode) return res.status(err.statusCode).json({ success: false, code, message: err.message });
  return next(err);
}

function mePayload(parent) {
  return {
    parent: parentAccounts.shapeParent(parent),
    children: parentAccounts.listChildren(parent.id),
  };
}

function register(req, res, next) {
  try {
    if (tooMany(req, 'parent-register', 10)) return limited(res);
    const body = req.body || {};
    const code = String(body.code || '').trim();
    // Validasi kode dulu agar akun tidak dibuat bila kode salah.
    if (code) parentAccounts.previewChild(code);
    const parent = parentAccounts.register(body);
    let linked = null;
    if (code) linked = parentAccounts.linkChild(parent.id, code, body.relation);
    require('./sign-in.controller').clearAllSessions(res);
    parentAuth.issueCookie(res, parent);
    return res.status(201).json({
      success: true,
      data: {
        ...mePayload(parent),
        message: linked
          ? `Akun dibuat dan ${linked.firstName} sudah tertaut.`
          : 'Akun dibuat. Tautkan anak Anda dengan kode dari wali kelas.',
      },
    });
  } catch (err) {
    return handle(res, next, err, 'PARENT_REGISTER_INVALID');
  }
}

function login(req, res, next) {
  try {
    if (tooMany(req, 'parent-login')) return limited(res);
    const body = req.body || {};
    const parent = parentAccounts.authenticate(body.email, body.password);
    if (!parent) {
      return res.status(401).json({ success: false, code: 'PARENT_LOGIN_FAILED', message: 'Email atau kata sandi tidak sesuai.' });
    }
    require('./sign-in.controller').clearAllSessions(res);
    parentAuth.issueCookie(res, parent);
    return res.json({ success: true, data: mePayload(parent) });
  } catch (err) {
    return next(err);
  }
}

function logout(req, res) {
  parentAuth.clearCookie(res);
  res.clearCookie('nn.store.sid', { path: '/' });
  // Masuk terpadu: tutup juga sesi peran lain.
  require('./sign-in.controller').clearAllSessions(res);
  res.json({ success: true, data: { message: 'Anda sudah keluar.' } });
}

function me(req, res) {
  const parent = parentAuth.current(req);
  if (!parent) return res.json({ success: true, data: { parent: null, children: [] } });
  return res.json({ success: true, data: mePayload(parent) });
}

function updateProfile(req, res, next) {
  try {
    const parent = parentAccounts.updateProfile(req.parent.id, req.body || {});
    res.json({ success: true, data: { ...mePayload(parent), message: 'Profil tersimpan.' } });
  } catch (err) {
    handle(res, next, err, 'PARENT_PROFILE_INVALID');
  }
}

function changePassword(req, res, next) {
  try {
    const body = req.body || {};
    parentAccounts.changePassword(req.parent.id, body.oldPassword, body.newPassword);
    res.json({ success: true, data: { message: 'Kata sandi diperbarui.' } });
  } catch (err) {
    handle(res, next, err, 'PARENT_PASSWORD_INVALID');
  }
}

function previewChild(req, res, next) {
  try {
    if (tooMany(req, 'parent-code', 20)) return limited(res);
    const { summary } = parentAccounts.previewChild((req.body || {}).code);
    return res.json({ success: true, data: { child: summary } });
  } catch (err) {
    return handle(res, next, err, 'CODE_NOT_FOUND');
  }
}

function linkChild(req, res, next) {
  try {
    if (tooMany(req, 'parent-code', 20)) return limited(res);
    const body = req.body || {};
    const child = parentAccounts.linkChild(req.parent.id, body.code, body.relation);
    return res.status(201).json({
      success: true,
      data: { child, ...mePayload(req.parent), message: `${child.firstName} berhasil ditautkan ke akun Anda.` },
    });
  } catch (err) {
    return handle(res, next, err, 'CHILD_LINK_INVALID');
  }
}

function registerChild(req, res, next) {
  try {
    if (tooMany(req, 'parent-register-child', 10)) return limited(res);
    const body = req.body || {};
    const child = parentAccounts.registerChild(req.parent.id, body, body.relation);
    return res.status(201).json({
      success: true,
      data: {
        child,
        ...mePayload(req.parent),
        message: `Lembar Eduventure ${child.firstName} dibuat. Kode akses orang tua: ${child.accessCode}.`,
      },
    });
  } catch (err) {
    if (err && err.code === 'CHILD_ALREADY_EXISTS') {
      return res.status(409).json({ success: false, code: err.code, message: err.message });
    }
    return handle(res, next, err, 'CHILD_REGISTER_INVALID');
  }
}

function updateChildSchool(req, res, next) {
  try {
    const child = parentAccounts.updateChildSchool(req.parent.id, parseInt(req.params.childId, 10), req.body || {});
    return res.json({ success: true, data: { child, ...mePayload(req.parent), message: 'Data sekolah anak diperbarui.' } });
  } catch (err) {
    return handle(res, next, err, 'CHILD_SCHOOL_INVALID');
  }
}

function unlinkChild(req, res, next) {
  try {
    const ok = parentAccounts.unlinkChild(req.parent.id, parseInt(req.params.childId, 10));
    if (!ok) return res.status(404).json({ success: false, code: 'CHILD_NOT_LINKED', message: 'Anak tidak tertaut di akun ini.' });
    return res.json({ success: true, data: { ...mePayload(req.parent), message: 'Tautan anak dilepas.' } });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  register, login, logout, me, updateProfile, changePassword, previewChild, linkChild, unlinkChild, registerChild, updateChildSchool,
};
