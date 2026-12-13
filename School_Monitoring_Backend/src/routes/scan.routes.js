const express = require('express');
const controller = require('../controllers/scan.controller');
const { requireTeacher } = require('../middleware/auth');

/** Scan Tiket untuk akun User yang dipercaya pengelola wisata (petugas scan). */
const router = express.Router();
router.use(requireTeacher);
router.get('/venues', controller.myVenues);
router.post('/venues/:venueId', controller.scanAsOfficer);

module.exports = router;
