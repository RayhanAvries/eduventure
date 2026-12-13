const payroll = require('../models/facilitator-payroll.model');
const bapPdf = require('../services/facilitator-bap.service');

function fail(res, err, next) {
  if (err && err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
  return next(err);
}

function sendPdf(res, bap) {
  const doc = bapPdf.createBap(bap);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${bapPdf.fileName(bap)}"`);
  doc.pipe(res);
  doc.end();
}

// --------------------------------------------------------------- Admin
function directory(req, res, next) {
  try { res.json({ success: true, data: payroll.directory() }); } catch (err) { fail(res, err, next); }
}
function month(req, res, next) {
  try { res.json({ success: true, data: payroll.month(req.query.period) }); } catch (err) { fail(res, err, next); }
}
function saveRates(req, res, next) {
  try {
    const rates = payroll.saveRates(req.body || {});
    res.json({ success: true, data: { rates, message: 'Tarif honor disimpan. BAP yang belum disetujui memakai tarif baru.' } });
  } catch (err) { fail(res, err, next); }
}
function approve(req, res, next) {
  try {
    const b = req.body || {};
    const bap = payroll.approve(b.period, parseInt(req.params.teacherId, 10), { adjustment: b.adjustment, adjustmentNote: b.adjustmentNote });
    res.json({ success: true, data: { bap, message: `BAP ${bap.bapNumber} disetujui.` } });
  } catch (err) { fail(res, err, next); }
}
function markPaid(req, res, next) {
  try {
    const b = req.body || {};
    const bap = payroll.markPaid(b.period, parseInt(req.params.teacherId, 10), { transferRef: b.transferRef });
    res.json({ success: true, data: { bap, message: `Honor ${bap.name} ditandai sudah dibayar.` } });
  } catch (err) { fail(res, err, next); }
}
function reopen(req, res, next) {
  try {
    const bap = payroll.reopen((req.body || {}).period, parseInt(req.params.teacherId, 10));
    res.json({ success: true, data: { bap, message: 'Persetujuan dibatalkan. Rincian dihitung ulang.' } });
  } catch (err) { fail(res, err, next); }
}
function adminPdf(req, res, next) {
  try { sendPdf(res, payroll.one(req.query.period, parseInt(req.params.teacherId, 10))); } catch (err) { fail(res, err, next); }
}

// --------------------------------------------------------------- Fasilitator
function mine(req, res, next) {
  try {
    const list = payroll.listForTeacher(req.teacher.id);
    // Bulan berjalan: perkiraan honor yang sedang terkumpul.
    const current = payroll.one(undefined, req.teacher.id);
    res.json({ success: true, data: { baps: list, current: current.status === 'draft' ? current : null, rates: payroll.rates() } });
  } catch (err) { fail(res, err, next); }
}
function minePdf(req, res, next) {
  try {
    const bap = payroll.one(req.params.period, req.teacher.id);
    if (bap.status === 'draft') return res.status(409).json({ success: false, message: 'BAP bulan ini belum disetujui Admin Kidversa.' });
    return sendPdf(res, bap);
  } catch (err) { return fail(res, err, next); }
}

module.exports = { directory, month, saveRates, approve, markPaid, reopen, adminPdf, mine, minePdf };
