const express = require('express');
const shop = require('../controllers/parent-shop.controller');
const account = require('../controllers/parent-account.controller');
const passport = require('../controllers/passport.controller');
const schoolVisitController = require('../controllers/school-visit.controller');
const parentAuth = require('../services/parent-auth.service');
const { attachChildByCode } = require('../middleware/auth');

const router = express.Router();

// Akun orang tua (daftar, masuk, tautkan anak dengan kode dari wali kelas).
router.post('/account/register', account.register);
router.post('/account/login', account.login);
router.post('/account/logout', account.logout);
router.get('/account/me', account.me);
router.put('/account/profile', parentAuth.requireParent, account.updateProfile);
router.put('/account/password', parentAuth.requireParent, account.changePassword);
router.post('/account/children/preview', account.previewChild);
router.post('/account/children/register', parentAuth.requireParent, account.registerChild);
router.post('/account/children', parentAuth.requireParent, account.linkChild);
router.put('/account/children/:childId/school', parentAuth.requireParent, account.updateChildSchool);
router.delete('/account/children/:childId', parentAuth.requireParent, account.unlinkChild);

// Eduventure Journey Digital anak + tautan QR.
router.get('/passport', attachChildByCode, passport.forParent);
router.post('/passport/reset', attachChildByCode, passport.resetForParent);
router.put('/passport/photo', attachChildByCode, passport.savePhoto);
router.delete('/passport/photo', attachChildByCode, passport.deletePhoto);
router.get('/account/passports', parentAuth.requireParent, passport.familyForAccount);

// E-Rapor Kidversa School Visit anak (pratinjau & PDF).
router.get('/school-visit-erapor/:visitId', attachChildByCode, schoolVisitController.eraporForParent);
router.get('/school-visit-erapor/:visitId/pdf', attachChildByCode, schoolVisitController.eraporForParent);
router.get('/school-visit-erapor/:visitId/homework', attachChildByCode, schoolVisitController.homeworkForParent);
router.post('/school-visit-erapor/:visitId/homework', attachChildByCode, schoolVisitController.homeworkForParent);
router.get('/school-visit-erapor/:visitId/homework/pdf', attachChildByCode, schoolVisitController.homeworkForParent);

// Belanja orang tua: wisata keluarga, add-on kunjungan sekolah, iuran School Visit.
router.get('/shop/venues', attachChildByCode, shop.venues);
router.get('/shop/activities', attachChildByCode, shop.activities);
router.get('/shop/orders', attachChildByCode, shop.orders);
router.post('/shop/orders', attachChildByCode, shop.createOrder);
router.post('/shop/orders/:orderCode/proof', attachChildByCode, shop.submitProof);
router.post('/shop/orders/:orderCode/cancel', attachChildByCode, shop.cancelOrder);
router.get('/photos/:id/:key', shop.orderPhotoImage);

module.exports = router;
