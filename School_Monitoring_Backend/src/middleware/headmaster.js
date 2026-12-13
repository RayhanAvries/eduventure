const authService = require('../services/auth.service');

/** Memastikan permintaan berasal dari dashboard kepala sekolah. */
function requireHeadmaster(req, res, next) {
  const session = authService.currentHeadmaster(req);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Sesi kepala sekolah tidak ditemukan. Silakan masuk dengan kode akses.',
    });
  }

  req.headmaster = session.headmaster;
  req.teacherId = session.teacherId;
  return next();
}

module.exports = { requireHeadmaster };
