const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDatabase } = require('./database');

/**
 * HeadmasterModel - Kepala sekolah dengan dashboard sendiri.
 *
 * Kepala sekolah mendaftarkan SEKOLAH lebih dulu, lalu mendapat kode akses
 * (HM-XXXXX) untuk masuk ke /kepala-sekolah dan mengisi nama lengkap, NIP, serta
 * tanda tangan. Data dipakai surat seluruh sekolah.
 */

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateCode() {
  const bytes = crypto.randomBytes(5);
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `HM-${code}`;
}

const SELECT = `id, teacher_id, school_id, access_code, name, nip, signature, email, password_hash, created_at, updated_at`;

class HeadmasterModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  findByCode(code) {
    let normalized = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!normalized) return null;
    if (/^HM[A-Z0-9]{4,}$/.test(normalized) && !normalized.startsWith('HM-')) {
      normalized = `HM-${normalized.slice(2)}`;
    }
    return this.db.prepare(`SELECT ${SELECT} FROM portal_headmasters WHERE UPPER(access_code) = ?`).get(normalized) || null;
  }

  findByEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    return this.db.prepare(`SELECT ${SELECT} FROM portal_headmasters WHERE LOWER(email) = ?`).get(clean) || null;
  }

  verifyPassword(password, hash) {
    if (!hash || !password) return false;
    return bcrypt.compareSync(String(password), String(hash));
  }

  findById(id) {
    return this.db.prepare(`SELECT ${SELECT} FROM portal_headmasters WHERE id = ?`).get(id) || null;
  }

  findByTeacher(teacherId) {
    return this.db.prepare(`SELECT ${SELECT} FROM portal_headmasters WHERE teacher_id = ?`).get(teacherId) || null;
  }

  findBySchool(schoolId) {
    if (!schoolId) return null;
    return this.db.prepare(`SELECT ${SELECT} FROM portal_headmasters WHERE school_id = ? ORDER BY id LIMIT 1`).get(schoolId) || null;
  }

  /** Membuat baris kepala sekolah untuk sebuah sekolah. */
  ensureForSchool(schoolId, seed = {}) {
    const existing = this.findBySchool(schoolId);
    if (existing) return existing;

    const now = new Date().toISOString();
    let code = generateCode();
    let guard = 0;
    while (this.findByCode(code) && guard < 20) {
      code = generateCode();
      guard += 1;
    }

    const email = seed.email ? String(seed.email).trim().toLowerCase() : null;
    const passwordHash = seed.password ? bcrypt.hashSync(String(seed.password), 10) : null;

    this.db.prepare(`
      INSERT INTO portal_headmasters
        (teacher_id, school_id, access_code, name, nip, signature, email, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      seed.teacherId || null,
      schoolId || null,
      code,
      seed.name || null,
      seed.nip || null,
      seed.signature || null,
      email,
      passwordHash,
      now,
      now
    );

    return this.findBySchool(schoolId);
  }

  /** Kompatibilitas: kepala sekolah milik guru (dipakai halaman Profil guru). */
  ensureForTeacher(teacherId, seed = {}) {
    const existing = this.findByTeacher(teacherId);
    if (existing) return existing;

    const teacher = this.db.prepare('SELECT school_id, school_name FROM portal_teachers WHERE id = ?').get(teacherId);
    if (teacher && teacher.school_id) {
      const forSchool = this.findBySchool(teacher.school_id);
      if (forSchool) {
        // Tautkan guru ini sebagai pemilik baris (agar Profil bisa menampilkan).
        if (!forSchool.teacher_id) {
          this.db.prepare('UPDATE portal_headmasters SET teacher_id = ? WHERE id = ?').run(teacherId, forSchool.id);
        }
        return this.findById(forSchool.id);
      }
      return this.ensureForSchool(teacher.school_id, { ...seed, teacherId });
    }

    // Guru lama tanpa sekolah: buat baris mandiri.
    const now = new Date().toISOString();
    let code = generateCode();
    let guard = 0;
    while (this.findByCode(code) && guard < 20) {
      code = generateCode();
      guard += 1;
    }
    this.db.prepare(`
      INSERT INTO portal_headmasters
        (teacher_id, school_id, access_code, name, nip, signature, created_at, updated_at)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?)
    `).run(teacherId, code, seed.name || null, seed.nip || null, seed.signature || null, now, now);
    return this.findByTeacher(teacherId);
  }

  update(id, data = {}) {
    const current = this.findById(id);
    if (!current) return null;

    this.db.prepare(`
      UPDATE portal_headmasters
      SET name = ?, nip = ?, signature = ?, email = ?, updated_at = ?
      WHERE id = ?
    `).run(
      data.name !== undefined ? data.name : current.name,
      data.nip !== undefined ? data.nip : current.nip,
      data.signature !== undefined ? data.signature : current.signature,
      data.email !== undefined ? (data.email ? String(data.email).trim().toLowerCase() : null) : (current.email || null),
      new Date().toISOString(),
      id
    );

    return this.findById(id);
  }

  /** Menyalin data kepala sekolah ke seluruh guru pada sekolahnya. */
  syncToTeachers(headmaster) {
    if (!headmaster) return null;
    const now = new Date().toISOString();
    if (headmaster.school_id) {
      this.db.prepare(`
        UPDATE portal_teachers
        SET headmaster_name = ?, headmaster_nip = ?, headmaster_signature = ?, updated_at = ?
        WHERE school_id = ?
      `).run(
        headmaster.name || null,
        headmaster.nip || null,
        headmaster.signature || null,
        now,
        headmaster.school_id
      );
    }
    if (headmaster.teacher_id) {
      this.db.prepare(`
        UPDATE portal_teachers
        SET headmaster_name = ?, headmaster_nip = ?, headmaster_signature = ?, updated_at = ?
        WHERE id = ?
      `).run(
        headmaster.name || null,
        headmaster.nip || null,
        headmaster.signature || null,
        now,
        headmaster.teacher_id
      );
    }
    return true;
  }
}

const instance = new HeadmasterModel();

module.exports = instance;
module.exports.HeadmasterModel = HeadmasterModel;
module.exports.generateCode = generateCode;
