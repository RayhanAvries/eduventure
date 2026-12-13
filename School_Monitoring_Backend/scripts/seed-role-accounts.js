/**
 * seed-role-accounts.js - satu akun untuk setiap role.
 *
 * Tidak membuat data demo tambahan: tanpa booking, misi, raport, perilaku,
 * atau School Visit. Hanya entitas minimum yang diperlukan agar akun valid.
 *
 * Jalankan: node scripts/seed-role-accounts.js
 */

const bcrypt = require('bcryptjs');
const { getDatabase, closeDatabase } = require('../src/models/database');
const schoolModel = require('../src/models/school.model');
const teacherModel = require('../src/models/teacher.model');
const headmasterModel = require('../src/models/headmaster.model');
const childModel = require('../src/models/child.model');
const venueModel = require('../src/models/venue.model');

const db = getDatabase();
const ACCOUNTS = {
  school: {
    name: 'SDN Role Kidversa',
    city: 'Kota Bandung',
    address: 'Jl. Role No. 1, Bandung',
    educationLevel: 'SD',
    phone: '022-0000001',
    email: 'role.sekolah@kidversa.local',
    headmasterName: 'Kepala Sekolah Role',
  },
  teacher: {
    name: 'Guru Role',
    email: 'role.guru@kidversa.local',
    password: 'RoleGuru#2026',
    phone: '081200001001',
  },
  child: {
    name: 'Anak Role',
    gender: 'P',
    className: '5A',
    accessCode: 'NN-ROLE1',
    parentName: 'Orang Tua Role',
    parentPhone: '081200001002',
  },
  venue: {
    name: 'Venue Role Kidversa',
    kind: 'Eduwisata Kesiapsiagaan',
    city: 'Kota Bandung',
    address: 'Jl. Role No. 2, Bandung',
    description: 'Venue untuk akun role.',
    whatsapp: '081200001003',
    ownerName: 'Pemilik Wisata Role',
    email: 'role.wisata@kidversa.local',
    password: 'RoleWisata#2026',
    phone: '081200001003',
  },
};

function ensureSchool() {
  let school = schoolModel.findByName(ACCOUNTS.school.name);
  if (!school) {
    school = schoolModel.create({
      name: ACCOUNTS.school.name,
      city: ACCOUNTS.school.city,
      address: ACCOUNTS.school.address,
      educationLevel: ACCOUNTS.school.educationLevel,
      phone: ACCOUNTS.school.phone,
      email: ACCOUNTS.school.email,
    });
  }
  schoolModel.setLicense(school.id, {
    status: 'active',
    months: 12,
    approvedBy: 'Role Account',
    notes: 'Akun role',
  });
  return schoolModel.findById(school.id);
}

function ensureTeacher(school) {
  let teacher = teacherModel.findByEmail(ACCOUNTS.teacher.email);
  if (!teacher) {
    teacher = teacherModel.create({
      name: ACCOUNTS.teacher.name,
      email: ACCOUNTS.teacher.email,
      password: ACCOUNTS.teacher.password,
      phone: ACCOUNTS.teacher.phone,
      school_id: school.id,
      school_name: school.name,
      city: school.city,
      school_address: school.address,
      education_level: school.education_level,
    });
  }
  db.prepare('UPDATE portal_teachers SET password_hash = ?, school_id = ?, school_name = ?, updated_at = ? WHERE id = ?')
    .run(bcrypt.hashSync(ACCOUNTS.teacher.password, 10), school.id, school.name, new Date().toISOString(), teacher.id);
  return teacherModel.findByEmail(ACCOUNTS.teacher.email);
}

function ensureHeadmaster(school, teacher) {
  let headmaster = headmasterModel.findBySchool(school.id);
  if (!headmaster) {
    headmaster = headmasterModel.ensureForSchool(school.id, {
      teacherId: teacher.id,
      name: ACCOUNTS.school.headmasterName,
      nip: '198001012006041001',
    });
  }
  const code = 'HM-ROLE1';
  const other = headmasterModel.findByCode(code);
  if (!other || Number(other.id) === Number(headmaster.id)) {
    db.prepare('UPDATE portal_headmasters SET access_code = ?, name = ?, updated_at = ? WHERE id = ?')
      .run(code, ACCOUNTS.school.headmasterName, new Date().toISOString(), headmaster.id);
  }
  return headmasterModel.findBySchool(school.id);
}

function ensureChild(teacher) {
  let child = childModel.findByAccessCode(ACCOUNTS.child.accessCode);
  if (!child) {
    child = childModel.create(teacher.id, {
      name: ACCOUNTS.child.name,
      gender: ACCOUNTS.child.gender,
      class_name: ACCOUNTS.child.className,
      access_code: ACCOUNTS.child.accessCode,
      parent_name: ACCOUNTS.child.parentName,
      parent_phone: ACCOUNTS.child.parentPhone,
      birth_date: '2016-04-10',
    });
  } else {
    db.prepare('UPDATE portal_children SET teacher_id = ?, name = ?, access_code_active = 1, updated_at = ? WHERE id = ?')
      .run(teacher.id, ACCOUNTS.child.name, new Date().toISOString(), child.id);
    child = childModel.findById(child.id);
  }
  return child;
}

function ensureVenue() {
  let venue = venueModel.listVenues().find((item) => item.name === ACCOUNTS.venue.name);
  if (!venue) {
    venue = venueModel.createVenueWithOwner({
      venueName: ACCOUNTS.venue.name,
      kind: ACCOUNTS.venue.kind,
      city: ACCOUNTS.venue.city,
      address: ACCOUNTS.venue.address,
      description: ACCOUNTS.venue.description,
      whatsapp: ACCOUNTS.venue.whatsapp,
      email: ACCOUNTS.venue.email,
      ownerName: ACCOUNTS.venue.ownerName,
      password: ACCOUNTS.venue.password,
      phone: ACCOUNTS.venue.phone,
    });
  }
  const owner = venueModel.findManagerByEmail(ACCOUNTS.venue.email);
  if (owner) {
    db.prepare('UPDATE portal_venue_managers SET password_hash = ?, name = ?, role = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(
        bcrypt.hashSync(ACCOUNTS.venue.password, 10),
        ACCOUNTS.venue.ownerName,
        'owner',
        'active',
        new Date().toISOString(),
        owner.id
      );
  }

  // Akun role saja: hapus paket/sesi bawaan agar tidak ada data contoh.
  db.prepare('DELETE FROM portal_venue_sessions WHERE venue_id = ?').run(venue.id);
  db.prepare('DELETE FROM portal_venue_packages WHERE venue_id = ?').run(venue.id);
  return { venue: venueModel.findVenueById(venue.id), owner: venueModel.findManagerByEmail(ACCOUNTS.venue.email) };
}

function main() {
  const school = ensureSchool();
  const teacher = ensureTeacher(school);
  const headmaster = ensureHeadmaster(school, teacher);
  const child = ensureChild(teacher);
  const { venue, owner } = ensureVenue();

  console.log('='.repeat(72));
  console.log('AKUN ROLE KIDVERSA');
  console.log('='.repeat(72));
  console.log(`Guru         : ${teacher.email} / ${ACCOUNTS.teacher.password}`);
  console.log(`Kepala sekolah: ${headmaster.access_code} (${school.name})`);
  console.log(`Pemilik wisata: ${owner.email} / ${ACCOUNTS.venue.password}`);
  console.log(`Orang tua     : ${child.access_code} (${child.name})`);
  console.log('Admin         : kunci kidversa-admin-2026');
  console.log(`Sekolah       : ${school.name} (${school.access_code})`);
  console.log(`Venue         : ${venue.name} (${venue.code})`);
  console.log('='.repeat(72));
  closeDatabase();
}

main();
