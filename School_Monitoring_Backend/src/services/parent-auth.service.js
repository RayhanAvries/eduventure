const config = require('../config');
const authService = require('./auth.service');
const parentAccounts = require('../models/parent-account.model');

/**
 * Sesi akun orang tua (cookie `nn.parent.sid`, HMAC, tanpa tabel sesi).
 */
const PARENT_COOKIE = 'nn.parent.sid';

function issueCookie(res, parent) {
  const token = authService.sign({ pid: parent.id, exp: Date.now() + config.portal.sessionTtlMs });
  res.cookie(PARENT_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: config.portal.sessionTtlMs,
    path: '/',
  });
}

function clearCookie(res) {
  res.clearCookie(PARENT_COOKIE, { path: '/' });
}

/** @returns {object|null} baris orang tua yang sedang login. */
function current(req) {
  const raw = req.cookies ? req.cookies[PARENT_COOKIE] : null;
  const payload = authService.verify(raw);
  if (!payload || !payload.pid) return null;
  const parent = parentAccounts.findById(payload.pid);
  if (!parent || parent.status !== 'active') return null;
  return parent;
}

function requireParent(req, res, next) {
  const parent = current(req);
  if (!parent) {
    return res.status(401).json({
      success: false,
      code: 'PARENT_AUTH_REQUIRED',
      message: 'Sesi berakhir. Silakan masuk kembali ke akun orang tua.',
    });
  }
  req.parent = parent;
  return next();
}

module.exports = { PARENT_COOKIE, issueCookie, clearCookie, current, requireParent };
