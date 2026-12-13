const express = require('express');
const controller = require('../controllers/store.controller');

const router = express.Router();

// Toko Resmi Admin Kidversa: terbuka untuk semua role (Guru,
// Kepala Sekolah, Pengelola Wisata, Orang Tua, & Umum).
router.get('/catalog', controller.catalog);
router.get('/addons', controller.addons);
router.post('/session/end', controller.endSession);
router.post('/orders', controller.createOrder);
router.post('/orders/:id/confirm', controller.confirmOrder);
router.post('/orders/:id/cancel', controller.cancelOrder);
router.get('/orders/track', controller.trackOrder);

module.exports = router;
