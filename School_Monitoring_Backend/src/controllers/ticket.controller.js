const ExcelJS = require('exceljs');
const venueAuth = require('../services/venue-auth.service');
const tickets = require('../models/ticket.model');
const path = require('path');
const fs = require('fs');
const venueModel = require('../models/venue.model');
const teacherModel = require('../models/teacher.model');
const config = require('../config');
const visitLetter = require('../services/visit-letter.service');
const venueNotify = require('../services/venue-visit-notify.service');
const flowNotify = require('../services/booking-flow-notify.service');

/**
 * Tiket wisata User.
 *   Publik : katalog wisata (tanggal, sesi, harga), template Excel peserta.
 *   User   : beli tiket, CRUD peserta, kirim bukti transfer, batal,
 *            photobooth, e-tiket. (Eduventure Journey Digital hanya dipegang Orang Tua.)
 *   Wisata : daftar tiket & peserta, verifikasi (bila rekening wisata),
 *            tandai datang (cap besar), cap per misi.
 *   Admin  : verifikasi tiket wisata Dikelola Kidversa.
 */

function sendError(res, err, next, code = 'TICKET_INVALID') {
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({ success: false, code, message: err.message });
  }
  return next(err);
}

function sendImage(res, row) {
  const match = row && String(row.image || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!match) return res.status(404).end();
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  return res.send(Buffer.from(match[2], 'base64'));
}

// ---------------------------------------------------------------- publik
function catalog(req, res, next) {
  try {
    const buyer = String((req.query && (req.query.buyer || req.query.audience)) || 'user_guru').trim().toLowerCase();
    res.json({ success: true, data: tickets.catalog(req.params.venueCode, { buyer }) });
  } catch (err) {
    sendError(res, err, next, 'VENUE_NOT_FOUND');
  }
}

/** GET /tickets/template.xlsx?venue=KODE - template data pemegang tiket. */
async function template(req, res, next) {
  try {
    const venue = req.query.venue ? venueModel.findVenueByCode(req.query.venue) : null;
    const typeNames = venue ? tickets.listTypes(venue.id, { activeOnly: true }).map((t) => t.name) : [];
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Kidversa';
    const ws = wb.addWorksheet('Peserta');
    ws.columns = [
      { header: 'No', key: 'no', width: 6 },
      { header: 'Jenis Tiket', key: 'type', width: 22 },
      { header: 'Nama Lengkap', key: 'name', width: 36 },
      { header: 'Jenis Kelamin', key: 'gender', width: 18 },
      { header: 'Umur', key: 'age', width: 10 },
    ];
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5B2A86' } };
    head.alignment = { vertical: 'middle' };
    head.height = 22;
    ws.addRow({ no: 1, type: typeNames[0] || '', name: 'Contoh: Aisyah Putri Ramadhani', gender: 'Perempuan', age: 8 });
    ws.addRow({ no: 2, type: typeNames[1] || typeNames[0] || '', name: 'Contoh: Budi Santoso', gender: 'Laki-laki', age: 35 });
    const typeList = typeNames.map((n) => n.replace(/[",]/g, ' ')).join(',');
    for (let r = 2; r <= 101; r += 1) {
      if (typeList && typeList.length < 250) {
        ws.getCell(`B${r}`).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`"${typeList}"`],
          showErrorMessage: true,
          errorTitle: 'Jenis tiket',
          error: 'Pilih jenis tiket dari daftar.',
        };
      }
      ws.getCell(`D${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Laki-laki,Perempuan"'],
        showErrorMessage: true,
        errorTitle: 'Jenis kelamin',
        error: 'Pilih Laki-laki atau Perempuan.',
      };
      ws.getCell(`E${r}`).dataValidation = {
        type: 'whole',
        operator: 'between',
        allowBlank: true,
        formulae: [0, 120],
        showErrorMessage: true,
        errorTitle: 'Umur',
        error: 'Umur berupa angka 0 sampai 120.',
      };
    }
    const help = wb.addWorksheet('Petunjuk');
    help.columns = [{ width: 90 }];
    [
      'Cara mengisi template peserta tiket wisata Kidversa',
      '1. Isi satu baris untuk satu pemegang tiket di lembar "Peserta", mulai baris 2.',
      `   Jenis Tiket: ${typeNames.length ? typeNames.join(', ') : 'sesuai pilihan di halaman wisata'}.`,
      '2. Nama Lengkap: sesuai identitas peserta.',
      '3. Jenis Kelamin: pilih Laki-laki atau Perempuan (boleh juga L / P).',
      '4. Umur: angka dalam tahun, misalnya 8.',
      '5. Hapus dua baris contoh sebelum mengunggah.',
      '6. Simpan berkas, lalu unggah di halaman pembelian tiket. Data masih bisa diubah setelah diunggah.',
    ].forEach((line, i) => {
      const row = help.addRow([line]);
      if (i === 0) row.font = { bold: true, size: 13 };
    });
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Template-Peserta-Tiket-Kidversa.xlsx"');
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
}

function cellText(cell) {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text);
    if (v.result !== undefined) return String(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
  }
  return String(v);
}

/** POST /tickets/participants/parse (multipart: file) -> daftar peserta untuk diedit di layar. */
async function parseParticipants(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, code: 'FILE_REQUIRED', message: 'Pilih berkas .xlsx terlebih dahulu.' });
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer);
    const ws = wb.getWorksheet('Peserta') || wb.worksheets[0];
    if (!ws) return res.status(400).json({ success: false, code: 'EMPTY_FILE', message: 'Berkas tidak berisi lembar data.' });

    // Cari baris judul yang memuat "nama".
    let headerRow = 0;
    const cols = { name: 0, gender: 0, age: 0, type: 0 };
    for (let r = 1; r <= Math.min(ws.rowCount, 10) && !headerRow; r += 1) {
      const row = ws.getRow(r);
      row.eachCell((cell, col) => {
        const t = cellText(cell).toLowerCase().trim();
        if (!cols.type && t.includes('jenis tiket')) cols.type = col;
        else if (!cols.name && t.includes('nama')) cols.name = col;
        else if (!cols.gender && (t.includes('kelamin') || t === 'jk' || t === 'l/p')) cols.gender = col;
        else if (!cols.age && (t.includes('umur') || t.includes('usia'))) cols.age = col;
      });
      if (cols.name) headerRow = r;
    }
    if (!headerRow) {
      return res.status(400).json({
        success: false,
        code: 'BAD_TEMPLATE',
        message: 'Kolom "Nama Lengkap" tidak ditemukan. Gunakan template Excel resmi dari halaman ini.',
      });
    }

    const venueCode = req.query.venue || (req.body && req.body.venueCode);
    const venue = venueCode ? venueModel.findVenueByCode(venueCode) : null;
    const validTypeNames = venue ? tickets.listTypes(venue.id, { activeOnly: true }).map((t) => t.name) : [];

    const participants = [];
    const problems = [];
    const rowIssues = [];
    const seenNames = new Map();

    for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const name = cellText(row.getCell(cols.name)).replace(/\s+/g, ' ').trim();
      const genderRaw = cols.gender ? cellText(row.getCell(cols.gender)).trim() : '';
      const ageRaw = cols.age ? cellText(row.getCell(cols.age)).trim() : '';
      const rawType = cols.type ? cellText(row.getCell(cols.type)).trim() : '';

      if (!name && !genderRaw && !ageRaw && !rawType) continue;
      if (/^contoh\s*:/i.test(name)) continue;

      if (!name || name.length < 2) {
        const msg = `Baris ${r}: nama lengkap kosong atau kurang dari 2 huruf.`;
        problems.push(msg);
        rowIssues.push({ row: r, type: 'empty_name', message: msg });
        continue;
      }

      const nameNorm = name.toLowerCase();
      if (seenNames.has(nameNorm)) {
        const firstRow = seenNames.get(nameNorm);
        const dupMsg = `Baris ${r} (${name}): data ganda, nama sama dengan baris ${firstRow}.`;
        problems.push(dupMsg);
        rowIssues.push({ row: r, type: 'duplicate', message: dupMsg, name });
      } else {
        seenNames.set(nameNorm, r);
      }

      if (rawType && validTypeNames.length > 0 && !validTypeNames.some((n) => n.toLowerCase() === rawType.toLowerCase())) {
        const typeMsg = `Baris ${r} (${name}): jenis tiket "${rawType}" tidak tersedia (${validTypeNames.join(', ')}).`;
        problems.push(typeMsg);
        rowIssues.push({ row: r, type: 'bad_ticket_type', message: typeMsg, name });
      }

      const gender = genderRaw ? tickets.normGender(genderRaw) : 'L';
      const age = ageRaw === '' ? 0 : Number(ageRaw.replace(',', '.'));
      if (genderRaw && !gender) {
        const gMsg = `Baris ${r} (${name}): jenis kelamin "${genderRaw}" belum dikenali (gunakan L/P).`;
        problems.push(gMsg);
        rowIssues.push({ row: r, type: 'bad_gender', message: gMsg, name });
      }
      if (ageRaw !== '' && !(Number.isFinite(age) && Math.floor(age) === age && age >= 0 && age <= 120)) {
        const aMsg = `Baris ${r} (${name}): umur "${ageRaw}" harus angka bulat 0-120.`;
        problems.push(aMsg);
        rowIssues.push({ row: r, type: 'bad_age', message: aMsg, name });
      }

      participants.push({
        rowNumber: r,
        ticketType: rawType,
        fullName: name.slice(0, 100),
        gender: gender || 'L',
        age: Number.isFinite(age) && Math.floor(age) === age && age >= 0 && age <= 120 ? age : 0,
      });
    }
    if (!participants.length) {
      return res.status(400).json({ success: false, code: 'EMPTY_FILE', message: 'Belum ada data peserta valid di berkas ini.' });
    }
    return res.json({
      success: true,
      data: {
        participants: participants.slice(0, 100),
        problems: problems.slice(0, 30),
        rowIssues: rowIssues.slice(0, 30),
        summary: {
          total: participants.length,
          problemCount: rowIssues.length,
          duplicateCount: rowIssues.filter((i) => i.type === 'duplicate').length,
        },
      },
    });
  } catch (err) {
    return res.status(400).json({ success: false, code: 'BAD_FILE', message: 'Berkas Excel tidak dapat dibaca. Pastikan formatnya .xlsx.' });
  }
}

// ---------------------------------------------------------------- user / keluarga
function ticketActorOf(req) {
  return req.ticketActor || req.teacher;
}

function create(req, res, next) {
  try {
    const ticket = tickets.create(ticketActorOf(req), req.body || {});
    res.status(201).json({ success: true, data: { ticket, message: 'Tiket dibuat. Selesaikan pembayaran agar tiket aktif.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function mine(req, res, next) {
  try {
    res.json({ success: true, data: { tickets: tickets.listForActor(ticketActorOf(req)) } });
  } catch (err) {
    next(err);
  }
}

function detail(req, res, next) {
  try {
    res.json({ success: true, data: { ticket: tickets.detailForTeacher(ticketActorOf(req), req.params.code) } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function updateParticipants(req, res, next) {
  try {
    const ticket = tickets.updateParticipants(ticketActorOf(req), req.params.code, (req.body || {}).participants);
    res.json({ success: true, data: { ticket, message: 'Data peserta disimpan.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

async function submitProof(req, res, next) {
  try {
    const ticket = tickets.submitProof(ticketActorOf(req), req.params.code, req.body || {});
    // Kabari Admin Kidversa bahwa ada bukti bayar baru.
    const wa = await flowNotify.ticketPaid(tickets.findById(ticket.id));
    res.json({ success: true, data: { ticket, wa, message: `Bukti transfer terkirim. ${ticket.verifierLabel} akan memeriksanya.` } });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/tickets/:code/request-approval - kirim surat permohonan ke pengelola wisata. */
async function requestApproval(req, res, next) {
  try {
    const actor = ticketActorOf(req);
    const current = tickets.findForActor(req.params.code, actor);
    if (!current) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    const signer = applicantSigner(current);
    const row = tickets.requestApproval(actor, req.params.code, { hasSignature: Boolean(signer.signature && signer.name) });
    const wa = await flowNotify.ticketRequested(row);
    const ticket = tickets.shape(tickets.findById(row.id));
    res.json({ success: true, data: { ticket, wa, message: 'Surat terkirim ke pengelola wisata. Anda akan menerima WhatsApp setelah disetujui.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** GET /api/v1/venue/requests - permintaan kunjungan yang menunggu persetujuan. */
function venueRequests(req, res, next) {
  try {
    res.json({ success: true, data: { requests: tickets.listRequestsForVenue(req.venue.id) } });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/requests/:id/decision  Body: { approve: boolean, reason? } */
async function venueDecide(req, res, next) {
  try {
    const body = req.body || {};
    const approve = body.approve === true || body.approve === 'true';
    const row = tickets.venueDecide(parseInt(req.params.id, 10), req.venue.id, approve, body.reason);
    const wa = await flowNotify.ticketDecided(row, approve, body.reason || '');
    res.json({
      success: true,
      data: {
        wa,
        message: approve
          ? 'Kunjungan disetujui. Sekolah menerima WhatsApp berisi tautan pembayaran.'
          : 'Permintaan ditolak. Sekolah sudah dikabari.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function cancel(req, res, next) {
  try {
    const ticket = tickets.cancel(ticketActorOf(req), req.params.code);
    res.json({ success: true, data: { ticket, message: 'Tiket dibatalkan.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function addPhoto(req, res, next) {
  try {
    const ticket = tickets.addPhoto(ticketActorOf(req), req.params.code, (req.body || {}).image);
    res.json({ success: true, data: { ticket, message: 'Foto tersimpan di tiket Anda.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function deletePhoto(req, res, next) {
  try {
    const ticket = tickets.deletePhoto(ticketActorOf(req), req.params.code, parseInt(req.params.photoId, 10));
    res.json({ success: true, data: { ticket, message: 'Foto dihapus.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function photo(req, res, next) {
  try {
    return sendImage(res, tickets.photoForTeacher(ticketActorOf(req), parseInt(req.params.photoId, 10)));
  } catch (err) {
    return next(err);
  }
}

function passport(req, res, next) {
  try {
    if (req.teacher || !req.parent) {
      return res.status(403).json({
        success: false,
        code: 'PARENT_ONLY',
        message: 'Eduventure Journey Digital hanya tersedia untuk akun Keluarga / Orang Tua.',
      });
    }
    const shelf = require('../services/passport.service').familyShelf(req.parent.id); // eslint-disable-line global-require
    return res.json({ success: true, data: { shelf } });
  } catch (err) {
    return next(err);
  }
}

/** GET /tickets/journey?holder=KEY - Eduventure Journey Digital (khusus akun Keluarga / Orang Tua). */
function journeyBook(req, res, next) {
  try {
    const journeyService = require('../services/journey.service'); // eslint-disable-line global-require
    const actor = ticketActorOf(req);
    if (!actor || actor.kind !== 'parent') {
      return res.status(403).json({
        success: false,
        code: 'PARENT_ONLY',
        message: 'Eduventure Journey Digital hanya tersedia untuk akun Keluarga / Orang Tua.',
      });
    }
    return res.json({ success: true, data: journeyService.bookForParentAccount(actor.parent, String(req.query.holder || '')) });
  } catch (err) {
    return next(err);
  }
}

/** GET /public/journey/:token - Lembar Eduventure dari QR e-tiket peserta. */
function publicJourney(req, res, next) {
  try {
    const book = require('../services/journey.service').bookForToken(req.params.token); // eslint-disable-line global-require
    if (!book) return res.status(404).json({ success: false, code: 'JOURNEY_NOT_FOUND', message: 'Lembar Eduventure tidak ditemukan. Periksa kode e-tiket.' });
    return res.json({ success: true, data: { book } });
  } catch (err) {
    return next(err);
  }
}

/** GET /public/journey/:token/photos/:photoId - foto photobooth di lembar publik. */
function publicJourneyPhoto(req, res, next) {
  try {
    return sendImage(res, require('../services/journey.service').publicPhoto(req.params.token, parseInt(req.params.photoId, 10))); // eslint-disable-line global-require
  } catch (err) {
    return next(err);
  }
}

/** GET /public/journey-verify/:hash - keaslian Lembar Jejak dari QR. */
function verifyJourney(req, res, next) {
  try {
    const out = require('../services/journey.service').verifySeal(req.params.hash); // eslint-disable-line global-require
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, data: out });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------- wisata
function venueList(req, res, next) {
  try {
    res.json({
      success: true,
      data: { tickets: tickets.listForVenue(req.venue.id), counts: tickets.venueCounts(req.venue.id) },
    });
  } catch (err) {
    next(err);
  }
}

const VENUE_MESSAGES = {
  verify: 'Pembayaran dikonfirmasi. Tiket lunas.',
  reject: 'Bukti pembayaran ditolak. Pembeli dapat mengirim ulang.',
  checkin: 'Pengunjung ditandai datang.',
  undo_checkin: 'Tanda datang dibatalkan.',
  post_award: 'Badge pos tersimpan.',
  mission: 'Badge misi diperbarui.',
  participant_checkin: 'Kehadiran peserta tercatat.',
  participant_undo_checkin: 'Tanda hadir dan badge wahana peserta dibatalkan.',
  cancel: 'Tiket dibatalkan.',
  recap: 'Rekap penilaian tersimpan.',
};

function venueAction(req, res, next) {
  try {
    const body = req.body || {};
    const action = String(body.action || '').trim();
    // Tempat wisata tidak menilai dan tidak memberi badge. Penilaian hanya
    // lewat Menu Fasilitator di akun User (/fasilitator/penilaian).
    if (['recap', 'post_award', 'mission'].includes(action)) {
      return res.status(403).json({ success: false, code: 'FACILITATOR_ONLY', message: venueAuth.FACILITATOR_ONLY_MESSAGE });
    }
    const ticket = tickets.venueAction(parseInt(req.params.id, 10), req.venue.id, action, {
      reason: body.reason,
      by: req.venueManager ? req.venueManager.name : 'Pengelola wisata',
      indicatorId: body.indicatorId,
      done: body.done !== false,
      participantId: body.participantId,
      entries: body.entries,
      participantIds: body.participantIds,
    });
    res.json({ success: true, data: { ticket, message: VENUE_MESSAGES[action] || 'Tiket diperbarui.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function venuePhoto(req, res, next) {
  try {
    return sendImage(res, tickets.photoForVenue(req.venue.id, parseInt(req.params.photoId, 10)));
  } catch (err) {
    return next(err);
  }
}

function venueTypes(req, res, next) {
  try {
    res.json({ success: true, data: { ticketTypes: tickets.listTypes(req.venue.id) } });
  } catch (err) {
    next(err);
  }
}

function venueCreateType(req, res, next) {
  try {
    const ticketType = tickets.createType(req.venue.id, req.body || {});
    res.status(201).json({ success: true, data: { ticketType, message: 'Jenis tiket ditambahkan.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function venueUpdateType(req, res, next) {
  try {
    const ticketType = tickets.updateType(parseInt(req.params.id, 10), req.venue.id, req.body || {});
    res.json({ success: true, data: { ticketType, message: 'Jenis tiket disimpan.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function venueDeleteType(req, res, next) {
  try {
    tickets.deleteType(parseInt(req.params.id, 10), req.venue.id);
    res.json({ success: true, data: { message: 'Jenis tiket dihapus.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

// ---------------------------------------------------------------- e-tiket
function publicEticket(req, res, next) {
  try {
    res.json({ success: true, data: { eticket: tickets.publicEticket(req.params.token) } });
  } catch (err) {
    sendError(res, err, next, 'ETICKET_NOT_FOUND');
  }
}

function myEtickets(req, res, next) {
  try {
    const data = tickets.eticketsForTeacher(ticketActorOf(req), req.params.code);
    // QR per anak dihapus: kode QR peserta tidak lagi dikirim ke pemesan.
    if (data && Array.isArray(data.etickets)) {
      data.etickets = data.etickets.map(({ token, qrToken, qrUrl, ...rest }) => rest);
    }
    res.json({ success: true, data });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /venue/tickets/scan  Body: { token, checkinAll? } - petugas/fasilitator memindai QR PIC atau pas anak. */
/**
 * Inti scan QR E-Tiket PIC, dipakai pengelola wisata dan petugas scan
 * (akun User yang dipercaya pengelola wisata, lihat scan.controller.js).
 */
function runScan(venueId, body, { by, actorRole }, res, next) {
  try {
    const raw = String((body && (body.token || body.code)) || '').trim();
    // Tidak ada override: QR terpakai, beda tanggal, atau beda sesi selalu ditolak.
    // QR bisa berisi:
    //   1) Tautan pas anak: .../e-tiket/<kode>
    //   2) Tautan tiket PIC: .../tiket/<kodeTiket> atau /tiket/<kodeTiket>/e-tiket
    //   3) Prefiks STMP:<kode> / PIC:<kodeTiket>, atau kode mentah TK-... / token e-tiket
    const eticketMatch = raw.match(/e-tiket\/([0-9A-Za-z]+)/i);
    const picMatch = raw.match(/\/tiket\/(TK-[0-9A-Za-z-]+)/i);
    const prefixMatch = raw.match(/^(?:STMP|PIC):([0-9A-Za-z_-]+)$/i);
    const token = eticketMatch
      ? eticketMatch[1]
      : (picMatch ? picMatch[1] : (prefixMatch ? prefixMatch[1] : raw));
    const result = tickets.scanEticket(venueId, token, {
      by,
      actorRole,
      force: false,
      forceReason: '',
      // Scan QR PIC langsung menghadirkan seluruh anak (bisa dimatikan dengan checkinAll:false).
      checkinAll: !body || body.checkinAll !== false,
      participantIds: body && Array.isArray(body.participantIds) ? body.participantIds : null,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    if (err && err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'SCAN_INVALID',
        message: err.message,
        eticket: err.eticket || undefined,
        ticket: err.ticket || undefined,
      });
    }
    return next(err);
  }
  return undefined;
}

function venueScan(req, res, next) {
  return runScan(req.venue.id, req.body || {}, {
    by: req.venueManager ? req.venueManager.name : 'Petugas wisata',
    actorRole: req.venueManager ? req.venueManager.role : 'fasilitator',
  }, res, next);
}

// ---------------------------------------------------------------- admin
function adminList(req, res, next) {
  try {
    const status = String(req.query.status || '').trim() || null;
    const list = tickets.listForAdmin({ status }).map((t) => {
      if (!['paid', 'visited'].includes(t.status)) return t;
      const { link } = venueNotify.manualLink(tickets.findById(t.id));
      return { ...t, venueWaLink: link };
    });
    res.json({ success: true, data: { tickets: list } });
  } catch (err) {
    next(err);
  }
}

function venueWaMessage(result) {
  if (result.sent) return 'WhatsApp ke pengelola wisata terkirim.';
  if (result.via === 'manual' && result.link) return 'Klik "Kirim WhatsApp ke wisata" untuk mengirim kabar ke pengelola wisata.';
  return `WhatsApp ke wisata belum terkirim: ${result.error || 'tidak diketahui'}.`;
}

async function adminAction(req, res, next) {
  try {
    const body = req.body || {};
    const action = String(body.action || '').trim();
    const id = parseInt(req.params.id, 10);
    let ticket = tickets.adminAction(id, action, { reason: body.reason });
    let venueWa = null;
    let message = action === 'verify' ? 'Pembayaran tiket dikonfirmasi lunas.' : 'Bukti pembayaran tiket ditolak.';
    if (action === 'verify') {
      // Otomatis: kabari pengelola wisata lewat WhatsApp Admin Kidversa.
      venueWa = await venueNotify.notifyVenue(tickets.findById(id));
      ticket = tickets.shape(tickets.findById(id), { withMissions: false, withPhotos: false, audience: 'admin' });
      message = `${message} ${venueWaMessage(venueWa)}`;
    }
    // Sekolah menerima tautan tiket (tanpa refund) setelah lunas.
    const wa = action === 'verify' ? await flowNotify.ticketIssued(tickets.findById(id)) : null;
    res.json({ success: true, data: { ticket, venueWa, wa, message } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function exportParticipantsCsv(req, res, next) {
  try {
    const ticket = tickets.detailForTeacher(ticketActorOf(req), req.params.code);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['No', 'Nama Lengkap', 'Jenis Tiket', 'Jenis Kelamin', 'Umur', 'Status Kehadiran', 'Kode Pas QR'].map(esc).join(',');
    const rows = (ticket.participants || []).map((p, idx) => [
      idx + 1,
      p.fullName,
      p.ticketTypeName || 'Tiket',
      p.genderLabel || p.gender,
      p.age,
      p.checkedInAt ? 'Sudah check-in' : 'Belum check-in',
      p.qrToken || '',
    ].map(esc).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Peserta-${ticket.ticketCode}.csv"`);
    res.send(`\uFEFF${[header, ...rows].join('\r\n')}`);
  } catch (err) {
    sendError(res, err, next);
  }
}

/* ----------------------------------------------------------------------- */
/* Surat Kunjungan (pemohon -> pengelola wisata, dikirim sistem)          */
/* ----------------------------------------------------------------------- */

const LEADER_ROLE = { school: 'Kepala Sekolah', community: 'Ketua Komunitas', other: 'Ketua Rombongan' };

/** Kepala sekolah: dari akun pemesan, atau guru lain di sekolah yang sama yang sudah mengisi data kepsek. */
function headmasterFor(teacher) {
  if (!teacher) return null;
  const has = (t) => t && (t.headmaster_name || t.headmaster_signature);
  if (has(teacher)) return teacher;
  if (!teacher.school_id) return null;
  const pool = teacherModel.listAllBySchool(teacher.school_id, { includeInactive: true }) || [];
  const ids = pool.map((t) => t.id);
  for (const id of ids) {
    const full = teacherModel.findById(id);
    if (full && full.headmaster_signature) return full;
  }
  for (const id of ids) {
    const full = teacherModel.findById(id);
    if (has(full)) return full;
  }
  return null;
}

/** Akun Kepala Sekolah yang terhubung dengan sekolah pemesan (bila ada). */
function linkedHeadmaster(teacher) {
  if (!teacher) return null;
  try {
    const headmasterModel = require('../models/headmaster.model'); // eslint-disable-line global-require
    const hm = (teacher.school_id ? headmasterModel.findBySchool(teacher.school_id) : null)
      || headmasterModel.findByTeacher(teacher.id);
    return hm && (hm.name || hm.signature) ? hm : null;
  } catch (err) {
    return null;
  }
}

/**
 * Penanda tangan pemohon yang berlaku untuk satu pemesanan.
 * Sekolah yang sudah terhubung dengan akun Kepala Sekolah: selalu ditandatangani
 * Kepala Sekolah (tidak bisa diganti pemesan). Selain itu: isian pemesan di tiket,
 * lalu data kepala sekolah yang tersimpan di akun guru.
 */
function applicantSigner(row) {
  const type = ['school', 'community', 'other'].includes(row.group_category) ? row.group_category : 'school';
  const teacher = row.teacher_id ? teacherModel.findById(row.teacher_id) : null;
  const linked = type === 'school' ? linkedHeadmaster(teacher) : null;
  if (linked) {
    return {
      type,
      teacher,
      source: 'headmaster',
      locked: true,
      role: LEADER_ROLE.school,
      name: linked.name || '',
      nip: linked.nip || '',
      signature: linked.signature || null,
    };
  }
  const head = type === 'school' ? headmasterFor(teacher) : null;
  const own = Boolean(row.letter_signer_name || row.letter_signer_signature);
  return {
    type,
    teacher,
    locked: false,
    source: own ? 'ticket' : head ? 'headmaster' : 'empty',
    role: (own && row.letter_signer_role) || LEADER_ROLE[type],
    name: own ? (row.letter_signer_name || '') : head ? (head.headmaster_name || '') : '',
    nip: own ? (row.letter_signer_nip || '') : head ? (head.headmaster_nip || '') : '',
    // Bila pemesan mengisi nama tanpa gambar, pakai tanda tangan kepala sekolah
    // selama namanya sama (atau nama dikosongkan).
    signature: own
      ? (row.letter_signer_signature
        || (head && head.headmaster_signature
          && (!row.letter_signer_name
            || String(row.letter_signer_name).trim().toLowerCase() === String(head.headmaster_name || '').trim().toLowerCase())
          ? head.headmaster_signature : null))
      : head ? (head.headmaster_signature || null) : null,
  };
}

function signerPayload(row) {
  const s = applicantSigner(row);
  return {
    type: s.type,
    source: s.source,
    locked: Boolean(s.locked),
    defaultRole: LEADER_ROLE[s.type],
    role: s.role,
    name: s.name,
    nip: s.nip,
    signature: s.signature,
  };
}

/** GET /api/v1/tickets/:code/letter-signer */
function letterSigner(req, res, next) {
  try {
    const row = tickets.findForActor(req.params.code, ticketActorOf(req));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    res.json({ success: true, data: { signer: signerPayload(row) } });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/tickets/:code/letter-signer  Body: { name, role?, nip?, signature? (data URL | null) } */
function saveLetterSigner(req, res, next) {
  try {
    const row = tickets.findForActor(req.params.code, ticketActorOf(req));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    if (applicantSigner(row).locked) {
      return res.status(409).json({ success: false, code: 'HEADMASTER_SIGNS', message: 'Surat ini ditandatangani Kepala Sekolah yang terhubung dengan sekolah Anda.' });
    }
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 100);
    const role = String(body.role || '').trim().slice(0, 60);
    const nip = String(body.nip || '').replace(/[^0-9 .-]/g, '').trim().slice(0, 30);
    if (name.length < 3) {
      return res.status(400).json({ success: false, code: 'NAME_REQUIRED', message: 'Isi nama lengkap penanda tangan (minimal 3 huruf).' });
    }
    let signature = row.letter_signer_signature || null;
    if (body.signature !== undefined) {
      const sig = String(body.signature || '').trim();
      if (sig && !/^data:image\/(png|jpe?g);base64,/i.test(sig)) {
        return res.status(400).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Tanda tangan harus berupa gambar PNG atau JPG.' });
      }
      if (sig.length > 900000) {
        return res.status(400).json({ success: false, code: 'SIGNATURE_TOO_LARGE', message: 'Ukuran tanda tangan terlalu besar (maks. sekitar 650 KB).' });
      }
      signature = sig || null;
    } else if (!signature) {
      // Belum pernah diisi: bawa tanda tangan kepala sekolah bila ada.
      signature = applicantSigner(row).signature || null;
    }
    tickets.db.prepare(`
      UPDATE portal_tickets
      SET letter_signer_name = ?, letter_signer_role = ?, letter_signer_nip = ?, letter_signer_signature = ?, updated_at = ?
      WHERE id = ?
    `).run(name, role || null, nip || null, signature, new Date().toISOString(), row.id);
    res.json({ success: true, data: { signer: signerPayload(tickets.findById(row.id)), message: 'Penanda tangan surat tersimpan.' } });
  } catch (err) {
    next(err);
  }
}

/** DELETE /api/v1/tickets/:code/letter-signer - hapus isian pemesan (kembali ke data kepala sekolah bila ada). */
function deleteLetterSigner(req, res, next) {
  try {
    const row = tickets.findForActor(req.params.code, ticketActorOf(req));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    tickets.db.prepare(`
      UPDATE portal_tickets
      SET letter_signer_name = NULL, letter_signer_role = NULL, letter_signer_nip = NULL, letter_signer_signature = NULL, updated_at = ?
      WHERE id = ?
    `).run(new Date().toISOString(), row.id);
    res.json({ success: true, data: { signer: signerPayload(tickets.findById(row.id)), message: 'Penanda tangan surat dihapus.' } });
  } catch (err) {
    next(err);
  }
}

function visitLetterData(row) {
  const venue = venueModel.findVenueById(row.venue_id) || {};
  const session = row.session_id ? venueModel.findSession(row.session_id, row.venue_id) : null;
  const pkg = row.package_id ? venueModel.findPackage(row.package_id, row.venue_id) : null;
  const signer = applicantSigner(row);
  const { type, teacher } = signer;
  const timeText = session && session.start_time ? `${String(session.start_time).slice(0, 5)} - ${String(session.end_time || '').slice(0, 5)}` : '';
  return {
    ticket: row,
    venue: { name: venue.name, city: venue.city, address: venue.address },
    sessionTitle: session ? (session.title || `Sesi ${timeText}`.trim()) : null,
    programName: pkg ? pkg.name : row.title,
    applicant: {
      type,
      name: row.institution_name || (type === 'school' && teacher ? teacher.school_name : '') || row.buyer_name,
      address: type === 'school' && teacher ? (teacher.school_address || '') : '',
      leaderRole: signer.role,
      leaderName: signer.name,
      leaderId: signer.nip,
      signature: signer.signature,
    },
    city: (teacher && teacher.city) || venue.city || '',
    participants: tickets.participants(row.id),
  };
}

function sendVisitLetter(res, row) {
  const safeCode = String(row.ticket_code || row.id).replace(/[^A-Za-z0-9-]/g, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="Surat-Kunjungan-${safeCode}.pdf"`);
  return visitLetter.streamLetter(res, visitLetterData(row));
}

/** GET /api/v1/tickets/:code/letter (pemesan) */
function letter(req, res, next) {
  try {
    const row = tickets.findForActor(req.params.code, ticketActorOf(req));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    return sendVisitLetter(res, row);
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/venue/tickets/:id/letter (pengelola wisata) */
function venueLetter(req, res, next) {
  try {
    const row = tickets.findById(parseInt(req.params.id, 10));
    if (!row || Number(row.venue_id) !== Number(req.venue.id)) {
      return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    }
    return sendVisitLetter(res, row);
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/v1/admin/tickets/:id/notify-venue
 * body.mode = 'send' (kirim ulang lewat gateway) | 'manual' (catat bahwa Admin mengirim lewat wa.me).
 */
async function adminNotifyVenue(req, res, next) {
  try {
    const row = tickets.findById(parseInt(req.params.id, 10));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    if (!['paid', 'visited'].includes(row.status)) {
      return res.status(409).json({ success: false, code: 'NOT_PAID', message: 'Kabar ke wisata dikirim setelah pembayaran dikonfirmasi lunas.' });
    }
    let venueWa;
    if ((req.body || {}).mode === 'manual') {
      venueNotify.record(row.id, 'sent', null);
      venueWa = { sent: true, via: 'manual' };
    } else {
      venueWa = await venueNotify.notifyVenue(row);
    }
    const ticket = tickets.shape(tickets.findById(row.id), { withMissions: false, withPhotos: false, audience: 'admin' });
    return res.json({ success: true, data: { ticket, venueWa, message: venueWaMessage(venueWa) } });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/admin/tickets/:id/letter (Admin Kidversa) */
function adminLetter(req, res, next) {
  try {
    const row = tickets.findById(parseInt(req.params.id, 10));
    if (!row) return res.status(404).json({ success: false, code: 'TICKET_NOT_FOUND', message: 'Pemesanan tidak ditemukan.' });
    return sendVisitLetter(res, row);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requestApproval,
  venueRequests,
  venueDecide,
  deleteLetterSigner,
  letterSigner,
  saveLetterSigner,
  letter,
  venueLetter,
  adminLetter,
  adminNotifyVenue,
  visitLetterData,
  catalog,
  template,
  parseParticipants,
  create,
  mine,
  detail,
  exportParticipantsCsv,
  updateParticipants,
  submitProof,
  cancel,
  addPhoto,
  deletePhoto,
  photo,
  passport,
  venueList,
  venueAction,
  journeyBook,
  publicJourney,
  publicJourneyPhoto,
  verifyJourney,
  venuePhoto,
  publicEticket,
  myEtickets,
  venueScan,
  runScan,
  venueTypes,
  venueCreateType,
  venueUpdateType,
  venueDeleteType,
  adminList,
  adminAction,
};
