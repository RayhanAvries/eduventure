const express = require('express');
const controller = require('../controllers/school-visit.controller');
const { sheetUpload } = require('../services/upload.service');

/**
 * Rute Kidversa School Visit.
 * Halaman, katalog, dan tabel kegiatan gratis; pengajuan membutuhkan sesi
 * kepala sekolah atau akun sekolah yang login, dengan biaya dihitung per anak.
 */
const router = express.Router();

router.get('/', controller.info);
router.get('/session', controller.session);
router.get('/indicators/:id/badge', controller.serveIndicatorBadge);
router.get('/qris/:code/image', controller.serveQrisImage);
router.get('/photos/:id/:key', controller.servePhoto);
router.post('/requests', controller.createRequest);
router.post('/bookings', controller.createUserBooking);
router.post('/excel/export', controller.excelExport);
router.post('/excel/import', sheetUpload, controller.excelImport);
router.post('/children', controller.addChild);
router.post('/requests/:code/confirm', controller.confirmPayment);
router.get('/requests/:code/invoice.pdf', controller.invoicePdf);
// Tautan invoice bertoken (dibagikan lewat WhatsApp).
router.get('/invoice/:token', controller.invoiceByToken);
router.get('/invoice/:token/pdf', controller.invoicePdfByToken);
router.post('/requests/:code/whatsapp', controller.resendInvoiceWhatsApp);
router.get('/requests/:code', controller.track);

// Guru yang ditugaskan Admin: daftar kunjungan & penilaian misi.
router.get('/assignments', controller.myAssignments);
router.get('/assignments/:id', controller.assignmentDetail);
router.post('/assignments/:id/assessment', controller.saveAssignmentAssessment);
router.post('/assignments/:id/child-stars', controller.saveAssignmentChildStars);

// E-Rapor School Visit untuk guru kelas / kepala sekolah.
router.get('/erapor', controller.eraporList);
router.get('/erapor/zip', controller.eraporZip);
router.get('/erapor/:visitId/children/:childId', controller.eraporChild);
router.get('/erapor/:visitId/children/:childId/pdf', controller.eraporChildPdf);
router.delete('/assignments/:id/photos/:photoId', controller.deleteAssignmentPhoto);

module.exports = router;
