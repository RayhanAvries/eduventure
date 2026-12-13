const express = require('express');
const controller = require('../controllers/ticket.controller');
const { requireTicketActor } = require('../middleware/auth');
const { sheetUpload } = require('../services/upload.service');

/**
 * Rute tiket wisata terpadu (/api/v1/tickets).
 * Katalog & template publik; pembelian mendukung akun User & akun Keluarga (Orang Tua).
 */
const router = express.Router();

router.get('/catalog/:venueCode', controller.catalog);
router.get('/template.xlsx', controller.template);
router.post('/participants/parse', sheetUpload, controller.parseParticipants);

router.use(requireTicketActor);

router.get('/', controller.mine);
router.post('/', controller.create);
// Eduventure Journey Digital anak dipegang Orang Tua; akun User memakai /tickets/journey.
router.get('/photos/:photoId', controller.photo);
router.get('/journey', controller.journeyBook);
router.get('/:code', controller.detail);
router.get('/:code/etickets', controller.myEtickets);
router.get('/:code/participants.csv', controller.exportParticipantsCsv);
router.get('/:code/letter', controller.letter);
router.get('/:code/letter-signer', controller.letterSigner);
router.put('/:code/letter-signer', controller.saveLetterSigner);
router.delete('/:code/letter-signer', controller.deleteLetterSigner);
router.put('/:code/participants', controller.updateParticipants);
router.post('/:code/request-approval', controller.requestApproval);
router.post('/:code/proof', controller.submitProof);
router.post('/:code/cancel', controller.cancel);
// Foto photobooth diambil fasilitator lewat Photobooth; pemesan hanya melihat & menghapus.
router.delete('/:code/photos/:photoId', controller.deletePhoto);

module.exports = router;
