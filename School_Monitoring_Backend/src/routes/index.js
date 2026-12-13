const express = require('express');
const auth = require('./auth.routes');
const children = require('./children.routes');
const headmaster = require('./headmaster.routes');
const parent = require('./parent.routes');
const admin = require('./admin.routes');
const venueManager = require('./venue-manager.routes');
const schoolVisit = require('./school-visit.routes');
const teacherMember = require('./teacher-member.routes');
const teacherTraining = require('./teacher-training.routes');
const store = require('./store.routes');
const meta = require('../controllers/meta.controller');
const publicRoutes = require('./public.routes');
const tickets = require('./ticket.routes');

const router = express.Router();

// Publik
router.get('/health', meta.health);
router.get('/meta', meta.meta);
router.use('/regions', publicRoutes.regionRouter);
router.use('/public', publicRoutes.publicRouter);

// Superadmin Kidversa (kunci admin)
router.use('/admin', admin);

// Guru (cookie sesi)
router.use('/auth', auth);
router.use('/children', children);
router.use('/class-photos', require('./class-photos.routes'));

// Kepala sekolah (kode akses -> dashboard sendiri)
router.use('/headmaster', headmaster);

// Pengelola wisata & staf lapangannya (cookie sesi sendiri)
router.use('/venue', venueManager);
// Alias sesuai penamaan portal (/pengelola-wisata); cookie & handler sama.
router.use('/venue-manager', venueManager);

// Katalog publik Kidversa School Visit
router.use('/school-visit', schoolVisit);

// Membership eksklusif guru (Silver, Gold, Platinum), E-Book & Merchandise
router.use('/teacher-member', teacherMember);

// Pelatihan & penempatan Guru Pemandu (akun guru)
router.use('/teacher-training', teacherTraining);

// Toko Resmi Admin Kidversa untuk semua role
router.use('/store', store);

// Tiket wisata akun User (peta halaman utama)
router.use('/tickets', tickets);

// Scan Tiket oleh petugas yang dipercaya pengelola wisata
router.use('/scan', require('./scan.routes'));

// Orang tua / anak (kode akses)
router.use('/parent', parent);

module.exports = router;
