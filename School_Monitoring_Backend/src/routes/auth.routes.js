const express = require('express');
const controller = require('../controllers/auth.controller');
const signInController = require('../controllers/sign-in.controller');
const { requireTeacher } = require('../middleware/auth');

const router = express.Router();

// Publik
router.get('/schools', controller.schools);
router.get('/school-by-code/:code', controller.lookupSchoolByCode);
router.post('/register-school', controller.registerSchool);
router.post('/register', controller.register);
router.post('/login', controller.login);
// Masuk terpadu: email/kode dikenali otomatis untuk semua peran.
router.post('/sign-in', signInController.signIn);
router.get('/session', signInController.session);
router.post('/logout', controller.logout);

// Butuh sesi guru / sekolah
router.get('/me', controller.me);
router.put('/profile', requireTeacher, controller.updateProfile);
router.post('/join-school', requireTeacher, controller.joinSchool);
router.post('/switch-school', requireTeacher, controller.switchSchool);
router.post('/open-headmaster', requireTeacher, controller.openHeadmaster);
router.post('/change-password', requireTeacher, controller.changePassword);
router.get('/school-accounts', requireTeacher, controller.listSchoolAccounts);
router.post('/school-accounts', requireTeacher, controller.createSchoolAccount);
router.put('/school-accounts/:id', requireTeacher, controller.updateSchoolAccount);

module.exports = router;
