/**
 * Entry point Portal Nino & Nina Adventure (School Monitoring).
 *
 * Jalankan: npm start  (port default 3100)
 *
 * Prasyarat:
 *   1. Aplikasi venue berjalan (BPBD/Kidversa di :3000) atau venue lokal /mitra
 *
 * Portal mengembalikan pesan jelas bila venue tidak dapat dihubungi.
 */

const app = require('./src/app');
const config = require('./src/config');
const { getDatabase, closeDatabase } = require('./src/models/database');
const { ensureDirs } = require('./src/services/upload.service');

getDatabase();
// Pindahkan pendaftar pelatihan lama ke akun guru (aman diulang, tidak menghapus data).
require('./src/models/teacher-training.model').migrateLegacy();
ensureDirs();

const server = app.listen(config.port, () => {
  console.log(`[Portal] ${config.brand.name} — ${config.brand.productName}`);
  console.log(`[Portal] Versi ${config.version} | kontrak: ${config.contract}`);
  console.log('[Portal] Registrasi: ISIAN TEKS (nama sekolah diketik, dibuat otomatis di venue)');
  console.log(`[Portal] Berjalan di http://localhost:${config.port}`);
  console.log(`[Portal] Admin (/admin) : Kode akses [${config.admin.keySource}] -> ${config.admin.key}`);
  console.log(`[Portal] Venue  : ${config.venue.name} (${config.venue.baseUrl})`);
  console.log(`[Portal] DB     : ${config.dbPath}`);
  console.log(`[Portal] Berkas : ${config.uploadsDir}`);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[Portal] Port ${config.port} sudah digunakan proses lain (kemungkinan server backend masih berjalan).`);
    console.error(`[Portal] Tutup proses Node pada port ${config.port} terlebih dahulu, atau ubah PORT di environment.`);
    closeDatabase();
    process.exit(1);
  }
  throw err;
});

function shutdown(signal) {
  console.log(`\n[Portal] ${signal} diterima, menutup layanan...`);
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;
