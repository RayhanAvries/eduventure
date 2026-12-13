const express = require('express');
const controller = require('../controllers/teacher-member.controller');
const authService = require('../services/auth.service');
const { requireActiveLicense } = require('../middleware/auth');

const router = express.Router();

/** Program Member khusus akun Guru (cookie `nn.sid`). */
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

router.use(requireTeacher, requireActiveLicense);

router.get('/overview', controller.overview);
router.post('/checkout', controller.checkout);
router.post('/transactions/:id/confirm', controller.confirmTransaction);
router.post('/transactions/:id/cancel', controller.cancelTransaction);

router.post('/merchandise/orders', controller.createMerchOrder);
router.post('/merchandise/orders/:id/confirm', controller.confirmMerchOrder);
router.post('/merchandise/orders/:id/cancel', controller.cancelMerchOrder);

module.exports = router;
