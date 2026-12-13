/**
 * reset-to-demo-accounts.js
 *
 * Menghapus SELURUH data operasional, lalu membuat satu akun demo untuk
 * setiap role. Data minimum yang dibuat hanya yang diperlukan agar akun valid:
 * satu sekolah, satu guru, satu kepala sekolah, satu anak, satu venue,
 * dan satu pemilik wisata.
 *
 * Jalankan:
 *   node scripts/reset-to-demo-accounts.js
 */

const bcrypt = require('bcryptjs');
const { getDatabase, closeDatabase } = require('../src/models/database');
const schoolModel = require('../src/models/school.model');
const teacherModel = require('../src/models/teacher.model');
const headmasterModel = require('../src/models/headmaster.model');
const childModel = require('../src/models/child.model');
const venueModel = require('../src/models/venue.model');

const DEMO = {
  school: {
    name: 'SDN Demo Kidversa',
    city: 'Kota Bandung',
    address: 'Jl. Demo No. 1, Bandung',
    educationLevel: 'SD',
    phone: '022-0000001',
    email: 'demo.sekolah@kidversa.local',
    headmasterName: 'Kepala Sekolah Demo',
  },
  teacher: {
    name: 'Guru Demo',
    email: 'demo.guru@kidversa.local',
    password: 'DemoGuru#2026',
    phone: '081200001001',
  },
  child: {
    name: 'Anak Demo',
    gender: 'P',
    className: '5A',
    accessCode: 'NN-DEMO1',
    parentName: 'Orang Tua Demo',
    parentPhone: '081200001002',
  },
  venue: {
    name: 'Venue Demo Kidversa',
    kind: 'Eduwisata Kesiapsiagaan',
    city: 'Kota Bandung',
    address: 'Jl. Demo No. 2, Bandung',
    description: 'Venue untuk akun demo.',
    whatsapp: '081200001003',
    ownerName: 'Pemilik Wisata Demo',
    email: 'demo.wisata@kidversa.local',
    password: 'DemoWisata#2026',
    phone: '081200001003',
  },
};

const db = getDatabase();

function wipeAllData() {
  db.pragma('foreign_keys = OFF');
  const tables = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
  `).all().map((row) => row.name);

  const run = db.transaction(() => {
    for (const table of tables) {
      db.prepare(`DELETE FROM "${table}"`).run();
    }
    try { db.prepare('DELETE FROM sqlite_sequence').run(); } catch (err) { /* abaikan */ }
  });
  run();
  db.pragma('foreign_keys = ON');
  return tables.length;
}

function seedDemoAccounts() {
  const school = schoolModel.create({
    name: DEMO.school.name,
    city: DEMO.school.city,
    address: DEMO.school.address,
    educationLevel: DEMO.school.educationLevel,
    phone: DEMO.school.phone,
    email: DEMO.school.email,
  });
  schoolModel.setLicense(school.id, {
    status: 'active',
    months: 12,
    approvedBy: 'Demo Kidversa',
    notes: 'Akun demo',
  });
  const activeSchool = schoolModel.findById(school.id);

  const teacher = teacherModel.create({
    name: DEMO.teacher.name,
    email: DEMO.teacher.email,
    password: DEMO.teacher.password,
    phone: DEMO.teacher.phone,
    school_id: activeSchool.id,
    school_name: activeSchool.name,
    city: activeSchool.city,
    school_address: activeSchool.address,
    education_level: activeSchool.education_level,
  });

  const headmaster = headmasterModel.ensureForSchool(activeSchool.id, {
    teacherId: teacher.id,
    name: DEMO.school.headmasterName,
    nip: '198001012006041001',
  });
  db.prepare('UPDATE portal_headmasters SET access_code = ?, name = ?, updated_at = ? WHERE id = ?')
    .run('HM-DEMO1', DEMO.school.headmasterName, new Date().toISOString(), headmaster.id);

  const child = childModel.create(teacher.id, {
    name: DEMO.child.name,
    gender: DEMO.child.gender,
    class_name: DEMO.child.className,
    access_code: DEMO.child.accessCode,
    parent_name: DEMO.child.parentName,
    parent_phone: DEMO.child.parentPhone,
    birth_date: '2016-04-10',
  });

  const venue = venueModel.createVenueWithOwner({
    venueName: DEMO.venue.name,
    kind: DEMO.venue.kind,
    city: DEMO.venue.city,
    address: DEMO.venue.address,
    description: DEMO.venue.description,
    whatsapp: DEMO.venue.whatsapp,
    email: DEMO.venue.email,
    ownerName: DEMO.venue.ownerName,
    password: DEMO.venue.password,
    phone: DEMO.venue.phone,
  });

  // Akun saja: hapus paket, jadwal, dan misi bawaan venue.
  db.prepare('DELETE FROM portal_venue_packages WHERE venue_id = ?').run(venue.id);
  db.prepare('DELETE FROM portal_venue_sessions WHERE venue_id = ?').run(venue.id);
  db.prepare('DELETE FROM portal_raport_indicators WHERE venue_id = ?').run(venue.id);

  const owner = venueModel.findManagerByEmail(DEMO.venue.email);
  return { school: activeSchool, teacher, headmaster: { code: 'HM-DEMO1' }, child, venue, owner };
}

function main() {
  console.log('='.repeat(76));
  console.log('RESET KE AKUN DEMO');
  console.log('='.repeat(76));
  const tables = wipeAllData();
  console.log(`Data dihapus dari ${tables} tabel.`);

  const result = seedDemoAccounts();
  console.log('\nAKUN DEMO');
  console.log(`Guru          : ${DEMO.teacher.email} / ${DEMO.teacher.password}`);
  console.log(`Kepala sekolah: ${result.headmaster.code} (${result.school.name})`);
  console.log(`Pemilik wisata: ${DEMO.venue.email} / ${DEMO.venue.password}`);
  console.log(`Orang tua     : ${DEMO.child.accessCode} (${DEMO.child.name})`);
  console.log('Admin         : kunci kidversa-admin-2026');
  console.log(`Sekolah       : ${result.school.name} (${result.school.access_code})`);
  console.log(`Venue         : ${result.venue.name} (${result.venue.code})`);
  console.log('='.repeat(76));
  closeDatabase();
}

main();
