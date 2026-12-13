const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const config = require('./config');
const apiRoutes = require('./routes');
const { notFound, errorHandler } = require('./middleware/auth');
const { ensureDirs } = require('./services/upload.service');

/**
 * Portal Nino & Nina Adventure - School Monitoring.
 *
 * Halaman utama untuk GURU, ANAK, dan ORANG TUA:
 *   - guru membuat akun anak, mengisi catatan sikap harian, mengunggah surat,
 *     dan mengajukan kunjungan ke venue;
 *   - orang tua masuk dengan kode akses yang dibuat guru.
 *
 * Venue (sekarang BPBD Jawa Barat) hanya menyediakan jadwal, paket, dan
 * persetujuan kunjungan melalui API integrasi.
 */
const app = express();

app.disable('x-powered-by');
// Batas 6 MB agar frame deteksi (base64) yang dikirim peramban guru + margin
// tetap tertampung; foto normal hanya ±60 KB.
app.use(express.json({ limit: '6mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

/**
 * Asal (origin) yang boleh memanggil API.
 * - Daftar CORS_ORIGINS di .env selalu diizinkan.
 * - Di luar mode production, semua port localhost/127.0.0.1 juga diizinkan,
 *   karena Vite otomatis pindah ke 5174, 5175, ... bila 5173 sedang dipakai.
 */
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (config.portal.corsOrigins.includes(origin)) return true;
  return config.env !== 'production' && LOOPBACK_ORIGIN.test(origin);
}

app.use(cors({
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    const err = new Error(
      `Alamat ${origin} belum diizinkan mengakses server portal. `
      + `Buka aplikasi dari ${config.portal.corsOrigins[0] || 'alamat resmi'} `
      + 'atau tambahkan alamat ini ke CORS_ORIGINS di file .env backend, lalu nyalakan ulang server.'
    );
    err.statusCode = 403;
    err.code = 'ORIGIN_NOT_ALLOWED';
    return callback(err);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Accept', 'x-admin-key', 'x-admin-venue', 'x-parent-code', 'x-parent-child'],
}));

ensureDirs();

app.get('/', (req, res) => {
  res.json({
    service: config.serviceName,
    brand: config.brand,
    venue: {
      code: config.venue.code,
      name: config.venue.name,
      kind: config.venue.kind,
    },
    version: '2.0.0',
    docs: {
      meta: 'GET /api/v1/meta',
      health: 'GET /api/v1/health',
      guru: [
        'GET  /api/v1/auth/schools',
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'GET  /api/v1/auth/me',
        'GET  /api/v1/children',
        'POST /api/v1/children',
        'POST /api/v1/children/import',
        'GET  /api/v1/children/export.xlsx',
        'GET  /api/v1/children/template.xlsx',
        'GET  /api/v1/bookings/options',
        'POST /api/v1/bookings/apply',
      ],
    },
  });
});

app.use('/api/v1', apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
