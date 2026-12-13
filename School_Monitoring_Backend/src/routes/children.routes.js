const express = require('express');
const controller = require('../controllers/children.controller');
const { requireTeacher, requireOwnChild, requireActiveLicense, requireSchoolAttached } = require('../middleware/auth');
const { sheetUpload } = require('../services/upload.service');

const router = express.Router();

// Seluruh rute anak membutuhkan sesi guru yang sudah terhubung ke sekolah.
router.use(requireTeacher, requireActiveLicense, requireSchoolAttached);

// Rute statis lebih dulu agar tidak tertutup oleh /:childId.
router.get('/classes', controller.classes);
router.post('/classes', controller.createClass);
router.post('/classes/seed', controller.seedClasses);
router.delete('/classes/:classId', controller.removeClass);
router.post('/promote-preview', controller.promotePreview);
router.post('/promote', controller.promote);
router.post('/transfer-class', controller.transferClass);
router.get('/export.xlsx', controller.exportXlsx);
router.get('/template.xlsx', controller.templateXlsx);
router.post('/import', sheetUpload, controller.importXlsx);

router.get('/', controller.list);
router.post('/', controller.create);
router.post('/lookup', controller.lookup);
router.post('/:childId/claim', controller.claim);


router.get('/:childId/history', requireOwnChild, controller.history);
router.put('/:childId', requireOwnChild, controller.update);
router.delete('/:childId', requireOwnChild, controller.remove);
router.post('/:childId/regenerate-code', requireOwnChild, controller.regenerateCode);

module.exports = router;
