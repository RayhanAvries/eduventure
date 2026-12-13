const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');

/**
 * UploadService - Penyimpanan berkas portal (surat & lampiran).
 *
 * Berkas disimpan di luar folder publik dan hanya dapat diunduh melalui
 * endpoint ber-sesi guru. Nama berkas diacak agar tidak dapat ditebak.
 */

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const ALLOWED_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx']);

function ensureDirs() {
  if (!fs.existsSync(config.uploadsDir)) {
    fs.mkdirSync(config.uploadsDir, { recursive: true });
  }
}

function safeExtension(originalName) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  return ALLOWED_EXT.has(ext) ? ext : '.pdf';
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    ensureDirs();
    cb(null, config.uploadsDir);
  },
  filename(req, file, cb) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const random = crypto.randomBytes(8).toString('hex');
    cb(null, `${stamp}_${random}${safeExtension(file.originalname)}`);
  },
});

function fileFilter(req, file, cb) {
  const mime = String(file.mimetype || '');
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  if (ALLOWED_MIME.has(mime) || ALLOWED_EXT.has(ext)) return cb(null, true);
  return cb(new Error('Format berkas tidak didukung. Gunakan PDF, JPG, PNG, DOC, atau DOCX.'));
}

const limits = { fileSize: Math.max(1, config.portal.maxUploadMb) * 1024 * 1024 };

const documentsUpload = multer({ storage, fileFilter, limits }).fields([
  { name: 'letter', maxCount: 1 },
  { name: 'supporting', maxCount: 3 },
]);

const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Math.max(1, config.portal.maxUploadMb) * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (ext === '.xlsx') return cb(null, true);
    return cb(new Error('Berkas impor harus berformat .xlsx.'));
  },
}).single('file');

const badgeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    const okExt = ['.png', '.jpg', '.jpeg'].includes(ext);
    const okMime = ['image/png', 'image/jpeg'].includes(mime);
    if (okExt && okMime) return cb(null, true);
    return cb(new Error('Badge harus berupa gambar PNG atau JPG maksimal 2 MB.'));
  },
}).single('badge');

const signatureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (['.png', '.jpg', '.jpeg'].includes(ext) && ['image/png', 'image/jpeg'].includes(mime)) return cb(null, true);
    return cb(new Error('Tanda tangan harus berupa gambar PNG atau JPG maksimal 1 MB.'));
  },
}).single('signature');

const qrisUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (['.png', '.jpg', '.jpeg'].includes(ext) && ['image/png', 'image/jpeg'].includes(mime)) return cb(null, true);
    return cb(new Error('Gambar QRIS harus PNG atau JPG maksimal 2 MB.'));
  },
}).single('image');

/** Membungkus multer agar galatnya menjadi JSON yang rapi. */
function wrap(handler) {
  return (req, res, next) => {
    handler(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `Ukuran berkas melebihi ${config.portal.maxUploadMb} MB.`
        : err.message || 'Gagal mengunggah berkas.';
      return res.status(400).json({ success: false, code: 'UPLOAD_ERROR', message });
    });
  };
}

ensureDirs();

module.exports = {
  ensureDirs,
  documentsUpload: wrap(documentsUpload),
  sheetUpload: wrap(sheetUpload),
  badgeUpload: wrap(badgeUpload),
  signatureUpload: wrap(signatureUpload),
  qrisUpload: wrap(qrisUpload),
  ALLOWED_EXT,
  ALLOWED_MIME,
};
