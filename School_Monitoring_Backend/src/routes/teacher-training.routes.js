const express = require('express');
const controller = require('../controllers/teacher-training.controller');
const { requireTeacher } = require('../middleware/auth');

/**
 * Rute PELATIHAN & PENEMPATAN GURU PEMANDU (akun guru, cookie sesi guru).
 * Tidak ada akun terpisah: guru sendiri yang dilatih lalu ditempatkan.
 */
const router = express.Router();

router.use(requireTeacher);
router.get('/', controller.overview);
router.post('/enroll', controller.enroll);
router.put('/preferences', controller.updatePreferences);
router.post('/payment', controller.submitPayment);
router.post('/renew', controller.renew);
router.post('/modules/:moduleId/complete', controller.completeModule);
router.get('/facilitator/calls', controller.facilitatorCalls);
router.post('/facilitator/calls/:callId/respond', controller.respondFacilitatorCall);
router.get('/facilitator/bap', controller.facilitatorBaps);
const facilitatorPayroll = require('../controllers/facilitator-payroll.controller');
router.get('/facilitator/honor', facilitatorPayroll.mine);
router.get('/facilitator/honor/:period/bap.pdf', facilitatorPayroll.minePdf);
router.post('/redeem-code', controller.redeemCode);
router.get('/facilitator/home', controller.facilitatorHome);
router.get('/facilitator/pulse', controller.facilitatorPulse);
router.get('/facilitator/map', controller.facilitatorMap);
router.post('/facilitator/claim', controller.facilitatorClaim);
router.put('/facilitator/prefs', controller.facilitatorPrefs);
router.post('/facilitator/team-join', controller.facilitatorJoinTeam);
router.get('/facilitator/assess', controller.assessList);
router.get('/facilitator/assess/:type/:id', controller.assessSession);
router.post('/facilitator/assess/:type/:id/booth', controller.assessBooth);
router.put('/facilitator/assess/:type/:id/post', controller.assessPost);
router.put('/facilitator/assess/:type/:id/rate', controller.assessRate);

module.exports = router;
