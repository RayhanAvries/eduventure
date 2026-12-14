const express = require('express');
const controller = require('../controllers/admin.controller');
const teacherMemberAdmin = require('../controllers/teacher-member-admin.controller');
const teacherTraining = require('../controllers/teacher-training.controller');
const managementController = require('../controllers/avries.controller');
const ticketController = require('../controllers/ticket.controller');
const { badgeUpload, signatureUpload, qrisUpload } = require('../services/upload.service');

const router = express.Router();

router.post('/auth/verify', controller.verifyAdminLogin);

router.use(controller.requireAdminKey);

router.post('/auth/rotate', controller.rotateAdminAccessKey);

router.get('/schools', controller.listSchools);
router.post('/schools/:id/license', controller.setLicense);

router.get('/transactions', controller.listTransactions);
router.get('/transactions/export.csv', controller.exportTransactionsCsv);
router.post('/transactions/:id/verify', controller.verifyTransaction);
router.post('/transactions/:id/reject', controller.rejectTransaction);

router.put('/payment-methods', controller.updatePaymentMethods);
router.get('/bank-accounts', controller.listBankAccounts);
router.post('/bank-accounts', controller.createBankAccount);
router.put('/bank-accounts/:code', controller.updateBankAccount);
router.delete('/bank-accounts/:code', controller.deleteBankAccount);

router.get('/accounts', controller.listAccounts);
router.get('/venues', controller.listVenues);
// Admin menambah, menghapus wisata, dan mengatur akun pengelolanya (bisa lebih dari satu).
const adminVenue = require('../controllers/admin-venue.controller');
router.post('/venues', adminVenue.createVenue);
router.delete('/venues/:venueId', adminVenue.deleteVenue);
router.get('/venues/:venueId/accounts', adminVenue.listAccounts);
router.post('/venues/:venueId/accounts', adminVenue.createAccount);
router.put('/venues/:venueId/accounts/:id', adminVenue.updateAccount);
router.delete('/venues/:venueId/accounts/:id', adminVenue.deleteAccount);
router.get('/whatsapp-admin', controller.getAdminWhatsapp);
router.put('/whatsapp-admin', controller.saveAdminWhatsapp);
// Setoran ke pengelola wisata (uang tiket masuk ke rekening Kidversa)
const venuePayout = require('../controllers/venue-payout.controller');
router.get('/venue-payouts', venuePayout.adminOverview);
router.delete('/venue-payouts/:id', venuePayout.adminRemove);
router.get('/venues/:venueId/payouts', venuePayout.adminSummary);
router.post('/venues/:venueId/payouts', venuePayout.adminCreate);
router.put('/venues/:venueId/payout-settings', venuePayout.adminSettings);
// Desain kartu Surat Izin Petualang (SIP) per wisata
router.get('/sip-cards', controller.listSipCards);
router.put('/sip-cards/:venueId', controller.updateSipCard);
router.put('/sip-cards/:venueId/stamp', controller.saveVenueStamp);
router.delete('/sip-cards/:venueId/stamp', controller.saveVenueStamp);

// Tiket wisata Dikelola Kidversa (uang masuk ke rekening Kidversa)
router.get('/tickets', ticketController.adminList);
router.get('/tickets/:id/letter', ticketController.adminLetter);
router.post('/tickets/:id/notify-venue', ticketController.adminNotifyVenue);
router.post('/tickets/:id/action', ticketController.adminAction);

router.get('/parent-payments', controller.listParentPayments);
router.post('/parent-payments/:id/action', controller.parentPaymentAction);
// Pelatihan & penempatan Guru Pemandu
router.get('/teacher-trainings', teacherTraining.adminList);
router.post('/teacher-trainings/:id/payment/verify', teacherTraining.adminVerifyPayment);
router.post('/teacher-trainings/:id/payment/reject', teacherTraining.adminRejectPayment);
router.post('/teacher-trainings/:id/certify', teacherTraining.adminCertify);
router.post('/teacher-trainings/:id/reject', teacherTraining.adminReject);
router.post('/teacher-trainings/:id/placement', teacherTraining.adminPlace);
router.post('/teacher-trainings/:id/call', teacherTraining.adminDispatchCall);
router.get('/training-modules', teacherTraining.listModules);
router.get('/training-scores', teacherTraining.adminScoreRecap);
// Photobooth: dipakai di mana saja (dikelola dari Setting aplikasi Photobooth).
const boothAdmin = (handler) => (req, res) => {
  try {
    res.json({ success: true, data: handler(require('../models/booth.model'), req) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: { message: err.message } });
  }
};
router.get('/booth-locations', boothAdmin((booth) => booth.adminLocations()));
router.post('/booth-locations/:key/device', boothAdmin((booth, req) => booth.pairDevice(req.params.key)));
router.put('/booth-locations/:key', boothAdmin((booth, req) => booth.saveLocation(req.params.key, req.body || {})));
router.put('/training-venues/:venueId', teacherTraining.adminUpdateVenueTraining);
router.post('/training-modules', teacherTraining.createModule);
router.put('/training-modules/:id', teacherTraining.updateModule);
router.delete('/training-modules/:id', teacherTraining.deleteModule);
router.put('/training-courses/:venueId/:packageId/fee', teacherTraining.adminUpdateCourseFee);
router.get('/training-certificate-template', teacherTraining.adminCertificateTemplate);
// Fasilitator bersertifikat & honor bulanan (BAP = Berita Acara Pembayaran)
const facilitatorPayroll = require('../controllers/facilitator-payroll.controller');
router.get('/facilitators', facilitatorPayroll.directory);
router.get('/facilitator-honor', facilitatorPayroll.month);
router.put('/facilitator-honor/rates', facilitatorPayroll.saveRates);
router.post('/facilitator-honor/:teacherId/approve', facilitatorPayroll.approve);
router.post('/facilitator-honor/:teacherId/paid', facilitatorPayroll.markPaid);
router.post('/facilitator-honor/:teacherId/reopen', facilitatorPayroll.reopen);
router.get('/facilitator-honor/:teacherId/bap.pdf', facilitatorPayroll.adminPdf);
router.get('/facilitator-plot', teacherTraining.adminPlotBoard);
router.post('/facilitator-plot/assign', teacherTraining.adminPlotAssign);
router.post('/facilitator-plot/unassign', teacherTraining.adminPlotUnassign);
router.get('/facilitator-limits', teacherTraining.adminListLimits);
router.put('/facilitator-limits/:teacherId', teacherTraining.adminSaveLimit);
router.get('/facilitator-codes', teacherTraining.adminListCodes);
router.post('/facilitator-codes', teacherTraining.adminCreateCode);
router.put('/facilitator-codes/:id', teacherTraining.adminUpdateCode);
router.delete('/facilitator-codes/:id', teacherTraining.adminDeleteCode);
router.put('/training-certificate-template', teacherTraining.adminSaveCertificateTemplate);

router.get('/school-visit-teachers', controller.listSchoolVisitTeachers);
router.get('/school-visits', controller.listSchoolVisits);
router.post('/school-visits', controller.createSchoolVisitByAdmin);
router.post('/school-visits/:id/whatsapp', controller.sendSchoolVisitWhatsApp);
router.get('/whatsapp-status', controller.whatsappStatus);
router.put('/school-visits/:id/schedule', controller.rescheduleSchoolVisit);
router.get('/school-visit-children', controller.listSchoolVisitChildren);
router.get('/school-visit-star-scale', controller.getSchoolVisitStarScale);
router.put('/school-visit-star-scale', controller.updateSchoolVisitStarScale);
router.get('/school-visits/:id', controller.detailSchoolVisit);
router.post('/school-visits/:id/payment', controller.markSchoolVisitPayment);
router.post('/school-visits/:id/approve', controller.approveSchoolVisit);
router.post('/school-visits/:id/reject', controller.rejectSchoolVisit);
router.post('/school-visits/:id/complete', controller.completeSchoolVisit);

router.get('/school-visit-programs', controller.listSchoolVisitPrograms);
router.post('/school-visit-programs', controller.createSchoolVisitProgram);
router.put('/school-visit-programs/:id', controller.updateSchoolVisitProgram);
router.delete('/school-visit-programs/:id', controller.deleteSchoolVisitProgram);
router.get('/school-visit-schedule', controller.getSchoolVisitSchedule);
router.put('/school-visit-schedule', controller.updateSchoolVisitSchedule);

// Ruang & fasilitas yang diminta Kidversa (dicentang guru saat mengajukan).
router.get('/school-visit-facilities', controller.listSchoolVisitFacilities);
router.put('/school-visit-facilities', controller.saveSchoolVisitFacilities);

// QRIS pembayaran School Visit.
router.get('/school-visit-qris', controller.listSchoolVisitQris);
router.post('/school-visit-qris', qrisUpload, controller.createSchoolVisitQris);
router.put('/school-visit-qris/:code', qrisUpload, controller.updateSchoolVisitQris);
router.delete('/school-visit-qris/:code', controller.deleteSchoolVisitQris);

// Tanda tangan Kidversa pada PDF invoice School Visit.
router.get('/school-visit-invoice-signature', controller.getInvoiceSignature);
router.put('/school-visit-invoice-signature', controller.updateInvoiceSignature);
router.post('/school-visit-invoice-signature/image', signatureUpload, controller.uploadInvoiceSignature);
router.delete('/school-visit-invoice-signature/image', controller.deleteInvoiceSignature);
router.get('/visit-letter-signature', controller.getLetterSigner);
router.put('/visit-letter-signature', controller.updateLetterSigner);
router.post('/visit-letter-signature/image', signatureUpload, controller.uploadLetterSignature);
router.delete('/visit-letter-signature/image', controller.deleteLetterSignature);

router.get('/school-visit-indicators', controller.listSchoolVisitIndicators);
router.post('/school-visit-indicators', controller.createSchoolVisitIndicator);
router.put('/school-visit-indicators/:id', controller.updateSchoolVisitIndicator);
router.post('/school-visit-indicators/:id/badge', badgeUpload, controller.uploadSchoolVisitIndicatorBadge);
router.delete('/school-visit-indicators/:id/badge', controller.deleteSchoolVisitIndicatorBadge);
router.delete('/school-visit-indicators/:id', controller.deleteSchoolVisitIndicator);

// Member Eksklusif Guru (Silver, Gold, Platinum), E-Book Google Books & Merchandise
router.get('/teacher-member/overview', teacherMemberAdmin.overview);
router.put('/teacher-member/config', teacherMemberAdmin.updateConfig);
router.put('/teacher-member/plans/:id', teacherMemberAdmin.updatePlan);
router.post('/teacher-member/ebooks', teacherMemberAdmin.createEbook);
router.put('/teacher-member/ebooks/:id', teacherMemberAdmin.updateEbook);
router.delete('/teacher-member/ebooks/:id', teacherMemberAdmin.deleteEbook);
router.post('/teacher-member/webinars', teacherMemberAdmin.createWebinar);
router.put('/teacher-member/webinars/:id', teacherMemberAdmin.updateWebinar);
router.delete('/teacher-member/webinars/:id', teacherMemberAdmin.deleteWebinar);
router.post('/teacher-member/merchandise', teacherMemberAdmin.createMerchandise);
router.put('/teacher-member/merchandise/:id', teacherMemberAdmin.updateMerchandise);
router.delete('/teacher-member/merchandise/:id', teacherMemberAdmin.deleteMerchandise);
router.post('/teacher-member/transactions/:id/verify', teacherMemberAdmin.verifyTx);
router.post('/teacher-member/transactions/:id/reject', teacherMemberAdmin.rejectTx);
router.post('/teacher-member/orders/:id/verify', teacherMemberAdmin.verifyOrder);
router.post('/teacher-member/orders/:id/reject', teacherMemberAdmin.rejectOrder);
router.post('/teacher-member/teachers/:id/grant', teacherMemberAdmin.grantTier);

// Kidversa School Eduventure Management
// Jasa manajemen wisata: paket, verifikasi pembayaran, mode venue
router.get('/eduventure/management', managementController.adminManagementOverview);
router.post('/eduventure/management/plans', managementController.adminCreatePlan);
router.put('/eduventure/management/plans/:id', managementController.adminUpdatePlan);
router.delete('/eduventure/management/plans/:id', managementController.adminDeletePlan);
router.post('/eduventure/management/vouchers', managementController.adminCreateVoucher);
router.put('/eduventure/management/vouchers/:id', managementController.adminUpdateVoucher);
router.delete('/eduventure/management/vouchers/:id', managementController.adminDeleteVoucher);
router.post('/eduventure/management/orders/:id/verify', managementController.adminVerifyOrder);
router.post('/eduventure/management/orders/:id/reject', managementController.adminRejectOrder);
// 6 tahap layanan kunjungan Dikelola Kidversa
// School Relationship Management (CRM sekolah)
router.get('/eduventure/schools', managementController.adminSchools);
router.post('/eduventure/engagements', managementController.adminCreateEngagement);
router.put('/eduventure/engagements/:id', managementController.adminUpdateEngagement);
router.delete('/eduventure/engagements/:id', managementController.adminDeleteEngagement);

module.exports = router;
