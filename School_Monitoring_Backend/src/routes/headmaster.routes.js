const express = require('express');
const controller = require('../controllers/headmaster.controller');
const { requireTeacher } = require('../middleware/auth');
const { requireHeadmaster } = require('../middleware/headmaster');
const managementController = require('../controllers/avries.controller');

const router = express.Router();

// --- guru: mengambil kode akses kepala sekolah -----------------------------
router.get('/invite', requireTeacher, controller.invite);

// --- kepala sekolah: masuk/keluar -----------------------------------------
router.post('/login', controller.login);
router.post('/logout', controller.logout);

// --- kepala sekolah: dashboard --------------------------------------------
router.get('/me', requireHeadmaster, controller.me);
router.put('/me', requireHeadmaster, controller.update);

// --- kepala sekolah: kelola kelas ------------------------------------------
router.get('/classes', requireHeadmaster, controller.classes);
router.post('/classes', requireHeadmaster, controller.createClass);
router.post('/classes/seed', requireHeadmaster, controller.seedClasses);
router.delete('/classes/:classId', requireHeadmaster, controller.deleteClass);

// --- kepala sekolah: kelola akun guru sesuai kelasnya ---------------------
router.get('/teachers', requireHeadmaster, controller.teachers);
router.post('/teachers', requireHeadmaster, controller.createTeacher);
router.put('/teachers/:id', requireHeadmaster, controller.updateTeacher);

// --- kepala sekolah: ringkasan sekolah ------------------------------------
router.get('/monitoring', requireHeadmaster, controller.monitoring);

// --- kepala sekolah: monitoring layanan kunjungan Kidversa ---------------
router.get('/eduventure/engagements', requireHeadmaster, managementController.headmasterEngagements);
router.post('/eduventure/engagements/:id/respond', requireHeadmaster, managementController.headmasterRespond);

module.exports = router;
