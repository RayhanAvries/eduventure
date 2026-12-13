const express = require('express');
const controller = require('../controllers/venue-manager.controller');
const raportController = require('../controllers/venue-raport.controller');
const managementController = require('../controllers/avries.controller');
const venueAuth = require('../services/venue-auth.service');
const uploadService = require('../services/upload.service');
const ticketController = require('../controllers/ticket.controller');

/**
 * Rute PORTAL PENGELOLA WISATA (/pengelola-wisata).
 *
 * Autentikasi memakai cookie terpisah `nn.venue.sid`. Pemilik (owner) dapat
 * mengelola profil, paket, jadwal, dan staf. Guru pendamping hanya dapat melihat
 * kunjungan dan memperbarui status kunjungan.
 */
const router = express.Router();

// --- publik ---------------------------------------------------------------
router.get('/auth/me', controller.me);
router.post('/auth/register', controller.register);
router.post('/auth/login', controller.login);
router.post('/auth/logout', controller.logout);

// --- seluruh rute berikut memerlukan sesi pengelola ----------------------
router.use(venueAuth.requireManager);

router.get('/dashboard', controller.dashboard);
router.put('/auth/password', controller.changePassword);

// profil & pengaturan hanya pemilik
router.get('/profile', controller.profile);
router.put('/profile', venueAuth.requireProfileOwner, controller.updateProfile);
router.put('/profile/map', venueAuth.requireVenueOwner, controller.updateMap);
router.put('/profile/photobooth-frame', venueAuth.requireVenueOwner, controller.savePhotoboothFrame);
router.delete('/profile/photobooth-frame', venueAuth.requireVenueOwner, controller.savePhotoboothFrame);
router.put('/profile/stamp-image', venueAuth.requireVenueOwner, controller.saveStampImage);
router.delete('/profile/stamp-image', venueAuth.requireVenueOwner, controller.saveStampImage);

// paket
router.get('/packages', controller.listPackages);
router.post('/packages', venueAuth.requireOwner, controller.createPackage);
router.put('/packages/:id', venueAuth.requireOwner, controller.updatePackage);
router.delete('/packages/:id', venueAuth.requireOwner, controller.deletePackage);

// add-on (makan siang, suvenir, dll.)
router.get('/addons', controller.listAddons);
router.post('/addons', venueAuth.requireOwner, controller.createAddon);
router.put('/addons/:id', venueAuth.requireOwner, controller.updateAddon);
router.delete('/addons/:id', venueAuth.requireOwner, controller.deleteAddon);

// pesanan orang tua (wisata keluarga & add-on kunjungan sekolah)

// tiket pengunjung umum (akun User): peserta, verifikasi, datang, cap misi
router.get('/tickets', ticketController.venueList);
// permintaan kunjungan: pengelola menyetujui surat sebelum sekolah membayar
router.get('/requests', ticketController.venueRequests);
router.post('/requests/:id/decision', ticketController.venueDecide);
router.post('/tickets/scan', ticketController.venueScan);
// petugas scan (akun User yang dipercaya), diatur pemilik wisata
const scanController = require('../controllers/scan.controller');
router.get('/scan-officers', scanController.listOfficers);
router.post('/scan-officers', venueAuth.requireOwner, scanController.addOfficer);
router.delete('/scan-officers/:id', venueAuth.requireOwner, scanController.removeOfficer);
router.post('/tickets/:id/action', ticketController.venueAction);
router.get('/tickets/photos/:photoId', ticketController.venuePhoto);
router.get('/tickets/:id/letter', ticketController.venueLetter);
// jenis tiket (harga per jenis) dikelola pemilik wisata
router.get('/ticket-types', ticketController.venueTypes);
router.post('/ticket-types', venueAuth.requireOwner, ticketController.venueCreateType);
router.put('/ticket-types/:id', venueAuth.requireOwner, ticketController.venueUpdateType);
router.delete('/ticket-types/:id', venueAuth.requireOwner, ticketController.venueDeleteType);

// jadwal
router.get('/schedule', controller.getSchedule);
router.put('/schedule', venueAuth.requireOwner, controller.saveSchedule);
router.get('/sessions', controller.listSessions);
router.post('/sessions', venueAuth.requireOwner, controller.createSession);
router.post('/sessions/bulk', venueAuth.requireOwner, controller.createSessionsBulk);
router.put('/sessions/:id', venueAuth.requireOwner, controller.updateSession);
router.delete('/sessions/:id', venueAuth.requireOwner, controller.deleteSession);

// kunjungan sekolah
// koordinasi dua arah dengan tim Kidversa (kunjungan Dikelola Kidversa)

// Raport digital: misi stage, badge, penilaian, kartu PDF
router.get('/raport/indicators', raportController.listIndicators);
router.post('/raport/indicators', venueAuth.requireOwner, raportController.createIndicator);
router.put('/raport/indicators/:id', venueAuth.requireOwner, raportController.updateIndicator);
router.delete('/raport/indicators/:id', venueAuth.requireOwner, raportController.deleteIndicator);
router.get('/raport/indicators/:id/badge', raportController.serveBadge);
router.post(
  '/raport/indicators/:id/badge',
  venueAuth.requireOwner,
  uploadService.badgeUpload,
  raportController.uploadBadge
);
router.delete('/raport/indicators/:id/badge', venueAuth.requireOwner, raportController.deleteBadge);


// guru pendamping (ditempatkan Admin dari guru tersertifikasi)
router.get('/staff', venueAuth.requireOwner, controller.listStaff);
router.post('/staff', venueAuth.requireOwner, controller.createStaff);
router.put('/staff/:id', venueAuth.requireOwner, controller.updateStaff);
router.delete('/staff/:id', venueAuth.requireOwner, controller.deleteStaff);

// laporan
router.get('/reports', controller.reports);
router.get('/reports/visits', controller.visitReport);
router.get('/reports/visits.pdf', controller.visitReportPdf);
router.get('/payouts', require('../controllers/venue-payout.controller').venueSummary);

// Jasa manajemen (bayar paket atau tukar kode gratis) - pemilik
router.get('/management-service', managementController.venueManagementService);
router.post('/management-service/order', venueAuth.requireOwner, managementController.venueOrderService);
router.post('/management-service/confirm', venueAuth.requireOwner, managementController.venueConfirmService);
router.post('/management-service/orders/:id/confirm', venueAuth.requireOwner, managementController.venueConfirmService);
router.post('/management-service/orders/:id/cancel', venueAuth.requireOwner, managementController.venueCancelService);
router.put('/management-service/mode', venueAuth.requireOwner, managementController.venueSetMode);
router.post('/management-service/redeem', venueAuth.requireOwner, managementController.venueRedeemCode);

module.exports = router;
