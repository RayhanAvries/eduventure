const crypto = require('crypto');
const config = require('../config');
const teacherModel = require('../models/teacher.model');
const headmasterModel = require('../models/headmaster.model');

/**
 * AuthService - Sesi guru di portal.
 *
 * Cookie ditandatangani HMAC-SHA256 (stateless, tanpa tabel sesi), berisi
 * `teacherId` dan waktu kedaluwarsa. Tidak ada data sensitif di dalam cookie.
 * Logout cukup dengan menghapus cookie.
 */

const COOKIE = config.portal.cookieName;

function base64url(input) {
  return Buffer.from(input).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64url(input) {
  const normalized = String(input).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function sign(payload) {
  const body = base64url(JSON.stringify(payload));
  const mac = crypto
    .createHmac('sha256', config.portal.sessionSecret)
    .update(body)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${body}.${mac}`;
}

function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [body, mac] = parts;
  const expected = crypto
    .createHmac('sha256', config.portal.sessionSecret)
    .update(body)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(fromBase64url(body));
    if (!payload || (!payload.tid && !payload.hid && !payload.mid && !payload.fid && !payload.pid)) return null;
    if (Number(payload.exp) < Date.now()) return null;
    return payload;
  } catch (err) {
    return null;
  }
}

function issueCookie(res, teacher) {
  const token = sign({
    tid: teacher.id,
    email: teacher.email,
    exp: Date.now() + config.portal.sessionTtlMs,
  });

  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: config.portal.sessionTtlMs,
    path: '/',
  });

  return token;
}

function clearCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

// ===========================================================================
// KEPALA SEKOLAH (dashboard sendiri, cookie terpisah)
// ===========================================================================
const HM_COOKIE = 'nn.hm.sid';

function issueHeadmasterCookie(res, headmaster) {
  const token = sign({
    hid: headmaster.id,
    tid: headmaster.teacher_id || 0,
    sid: headmaster.school_id || 0,
    exp: Date.now() + config.portal.sessionTtlMs,
  });

  res.cookie(HM_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: config.portal.sessionTtlMs,
    path: '/',
  });

  return token;
}

function clearHeadmasterCookie(res) {
  res.clearCookie(HM_COOKIE, { path: '/' });
}

/**
 * Mengambil kepala sekolah yang sedang login.
 * @returns {{headmaster: object, teacherId: number}|null}
 */
function currentHeadmaster(req) {
  const raw = req.cookies ? req.cookies[HM_COOKIE] : null;
  const payload = verify(raw);
  if (!payload || !payload.hid) return null;

  const headmaster = headmasterModel.findById(payload.hid);
  if (!headmaster) return null;

  return { headmaster, teacherId: headmaster.teacher_id, schoolId: headmaster.school_id };
}

/**
 * Mengambil guru yang sedang login dari cookie.
 * @returns {object|null} data guru (tanpa password) atau null.
 */
function currentTeacher(req) {
  const raw = req.cookies ? req.cookies[COOKIE] : null;
  const payload = verify(raw);
  if (!payload) return null;
  const teacher = teacherModel.findById(payload.tid);
  if (!teacher || teacher.status !== 'active') return null;
  return teacher;
}

module.exports = {
  COOKIE,
  HM_COOKIE,
  sign,
  verify,
  issueCookie,
  clearCookie,
  currentTeacher,
  issueHeadmasterCookie,
  clearHeadmasterCookie,
  currentHeadmaster,
};
