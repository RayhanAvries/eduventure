/**
 * clear-accounts-keep-admin.js
 *
 * Menghapus SELURUH akun pengguna/operasional (Guru, Kepala Sekolah, Sekolah,
 * Kelas, Anak/Orang Tua, Fasilitator, Pemilik Wisata, Venue, serta seluruh
 * transaksi/log/dokumen terkait), dan mempertahankan HANYA akun Admin Kidversa
 * beserta konfigurasi master katalog (paket, rekening resmi admin, merchandise,
 * modul pelatihan, e-book, dan webinar).
 *
 * Jalankan:
 *   node scripts/clear-accounts-keep-admin.js
 */

const config = require('../src/config');
const { getDatabase, closeDatabase } = require('../src/models/database');

const ACCOUNT_AND_OPERATIONAL_TABLES = [
  // Observasi, deteksi, rapot, dan kunjungan
  'behavior_scores',
  'behavior_logs',
  'detection_observations',
  'detection_sessions',
  'detection_cameras',
  'insight_cache',
  'portal_raport_assessments',
  'portal_raport_indicators',
  'portal_raports',
  'portal_school_visit_assessments',
  'portal_school_visits',
  'portal_documents',
  'letter_numbers',
  'booking_requests',

  // Transaksi dan pesanan
  'school_transactions',
  'teacher_member_transactions',
  'merchandise_orders',

  // Pelatihan & entitas akun pengguna
  'portal_training_progress',
  'portal_facilitators',
  'portal_venue_managers',
  'portal_venue_packages',
  'portal_venue_sessions',
  'portal_venues',
  'portal_children',
  'portal_headmasters',
  'portal_teachers',
  'portal_classes',
  'portal_schools',
];

function clearAllAccountsExceptAdmin() {
  const db = getDatabase();
  const existingTables = new Set(
    db.prepare(`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    `).all().map((row) => row.name)
  );

  const deletedCounts = {};

  db.pragma('foreign_keys = OFF');
  const run = db.transaction(() => {
    for (const table of ACCOUNT_AND_OPERATIONAL_TABLES) {
      if (!existingTables.has(table)) continue;
      const before = db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
      db.prepare(`DELETE FROM "${table}"`).run();
      deletedCounts[table] = before;
      try {
        db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(table);
      } catch (err) {
        // abaikan bila tabel sqlite_sequence tidak ada
      }
    }
  });
  run();
  db.pragma('foreign_keys = ON');

  return deletedCounts;
}

function main() {
  console.log('='.repeat(72));
  console.log('HAPUS SEMUA AKUN KECUALI ADMIN KIDVERSA');
  console.log('='.repeat(72));

  const deleted = clearAllAccountsExceptAdmin();
  const totalRows = Object.values(deleted).reduce((sum, n) => sum + Number(n || 0), 0);

  for (const [table, count] of Object.entries(deleted)) {
    if (count > 0) console.log(`  HAPUS  ${table}: ${count} baris`);
  }

  console.log(`\nTotal baris akun/operasional dihapus: ${totalRows}`);
  console.log(`Akun tersisa: ${config.admin.name} (kunci: ${config.admin.key})`);
  console.log('='.repeat(72));

  closeDatabase();
}

main();
