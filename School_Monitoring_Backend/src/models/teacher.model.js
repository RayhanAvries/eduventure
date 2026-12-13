const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDatabase } = require('./database');

/**
 * TeacherModel - Akun guru / operator sekolah di portal.
 *
 * Setiap guru terhubung ke sekolah (`school_id`), memiliki kode unik `teacher_code`
 * (`GR-XXXXX`) sesuai sekolahnya, dan dapat ditugaskan ke kelas (`assigned_class`).
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const SELECT = `
  id, name, email, phone, nip, nuptk, specialty, venue_code, venue_school_id, school_id, school_name,
  city, school_address, headmaster_name, headmaster_nip, headmaster_signature,
  education_level, teacher_code, assigned_class, status,
  member_tier, member_status, member_expires_at, member_activated_at, member_referral_bonus_days,
  payout_bank_name, payout_account_number, payout_account_holder,
  created_at, updated_at
`;

class TeacherModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  hashPassword(plain) {
    return bcrypt.hashSync(String(plain), 10);
  }

  verifyPassword(plain, hash) {
    try {
      return bcrypt.compareSync(String(plain), String(hash));
    } catch (err) {
      return false;
    }
  }

  generateTeacherCode() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const bytes = crypto.randomBytes(5);
      let seg = '';
      for (let i = 0; i < 5; i += 1) seg += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      const code = `GR-${seg}`;
      if (!this.db.prepare('SELECT 1 FROM portal_teachers WHERE teacher_code = ?').get(code)) {
        return code;
      }
    }
    return `GR-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  }

  findByEmail(email) {
    const row = this.db.prepare(
      'SELECT * FROM portal_teachers WHERE email = ?'
    ).get(this.normalizeEmail(email));
    return row || null;
  }

  findById(id) {
    const row = this.db.prepare(`SELECT ${SELECT} FROM portal_teachers WHERE id = ?`).get(id);
    return row || null;
  }

  findByTeacherCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return null;
    return this.db.prepare(`SELECT ${SELECT} FROM portal_teachers WHERE UPPER(teacher_code) = ?`).get(clean) || null;
  }

  /** Guru lain pada sekolah yang sama (untuk memilih pendamping). */
  listBySchool(schoolId, excludeId = null) {
    if (!schoolId) return [];
    const rows = this.db.prepare(`
      SELECT ${SELECT} FROM portal_teachers
      WHERE school_id = ? AND status = 'active'
      ORDER BY name ASC
    `).all(schoolId);
    return rows.filter((row) => Number(row.id) !== Number(excludeId));
  }

  /** Semua guru pada sekolah (termasuk status aktif/nonaktif untuk pengelola). */
  listAllBySchool(schoolId, { includeInactive = false } = {}) {
    if (!schoolId) return [];
    const sql = includeInactive
      ? `SELECT ${SELECT} FROM portal_teachers WHERE school_id = ? ORDER BY created_at DESC, name ASC`
      : `SELECT ${SELECT} FROM portal_teachers WHERE school_id = ? AND status = 'active' ORDER BY name ASC`;
    return this.db.prepare(sql).all(schoolId);
  }

  countChildrenByTeacher(teacherId) {
    const row = this.db.prepare(
      "SELECT COUNT(*) AS total FROM portal_children WHERE teacher_id = ? AND COALESCE(entry_status, 'aktif') <> 'lulus'"
    ).get(teacherId);
    return row ? row.total : 0;
  }

  create(data) {
    const timestamp = new Date().toISOString();
    const email = this.normalizeEmail(data.email);
    if (!email) throw new Error('Email wajib diisi.');
    if (String(data.password || '').length < 6) {
      throw new Error('Kata sandi minimal 6 karakter.');
    }
    if (this.findByEmail(email)) {
      throw new Error('Email sudah terdaftar. Silakan masuk.');
    }

    const teacherCode = this.generateTeacherCode();
    const assignedClass = String(data.assigned_class || data.assignedClass || '').trim() || null;

    const inserted = this.db.prepare(`
      INSERT INTO portal_teachers (
        name, email, password_hash, phone, nip, nuptk, specialty, venue_code, venue_school_id, school_id,
        school_name, city, school_address, education_level, teacher_code, assigned_class,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(
      String(data.name || '').trim(),
      email,
      this.hashPassword(data.password),
      data.phone || null,
      data.nip ? String(data.nip).trim() : null,
      data.nuptk ? String(data.nuptk).trim() : null,
      data.specialty ? String(data.specialty).trim() : null,
      data.venue_code || 'BPBD-JABAR',
      data.venue_school_id ? parseInt(data.venue_school_id, 10) : null,
      data.school_id ? parseInt(data.school_id, 10) : null,
      data.school_name || null,
      data.city || null,
      data.school_address || null,
      data.education_level || 'SD',
      teacherCode,
      assignedClass,
      timestamp,
      timestamp
    );

    return this.findById(inserted.lastInsertRowid);
  }

  updateAccountForSchool(id, schoolId, data = {}) {
    const current = this.findById(id);
    if (!current || Number(current.school_id) !== Number(schoolId)) return null;

    const timestamp = new Date().toISOString();
    const assignedClass = (data.assigned_class !== undefined || data.assignedClass !== undefined)
      ? (String(data.assigned_class ?? data.assignedClass ?? '').trim() || null)
      : current.assigned_class;
    const nextStatus = data.status !== undefined
      ? (data.status === 'inactive' ? 'inactive' : 'active')
      : current.status;
    const nextName = data.name !== undefined && String(data.name).trim().length >= 3
      ? String(data.name).trim()
      : current.name;
    const nextPhone = data.phone !== undefined ? (String(data.phone || '').trim() || null) : current.phone;

    this.db.prepare(`
      UPDATE portal_teachers
      SET name = ?, phone = ?, assigned_class = ?, status = ?, updated_at = ?
      WHERE id = ? AND school_id = ?
    `).run(nextName, nextPhone, assignedClass, nextStatus, timestamp, id, schoolId);

    if (data.password && String(data.password).length >= 6) {
      this.db.prepare(
        'UPDATE portal_teachers SET password_hash = ?, updated_at = ? WHERE id = ?'
      ).run(this.hashPassword(data.password), timestamp, id);
    }

    return this.findById(id);
  }

  updateProfile(id, data) {
    const current = this.findById(id);
    if (!current) throw new Error('Akun guru tidak ditemukan.');

    const timestamp = new Date().toISOString();
    const assignedClass = (data.assigned_class !== undefined || data.assignedClass !== undefined)
      ? (String(data.assigned_class ?? data.assignedClass ?? '').trim() || null)
      : current.assigned_class;

    const nextPayoutBank = (data.payout_bank_name !== undefined || data.payoutBankName !== undefined)
      ? (String(data.payout_bank_name ?? data.payoutBankName ?? '').trim() || null)
      : current.payout_bank_name;
    const nextPayoutNo = (data.payout_account_number !== undefined || data.payoutAccountNumber !== undefined)
      ? (String(data.payout_account_number ?? data.payoutAccountNumber ?? '').trim() || null)
      : current.payout_account_number;
    const nextPayoutHolder = (data.payout_account_holder !== undefined || data.payoutAccountHolder !== undefined)
      ? (String(data.payout_account_holder ?? data.payoutAccountHolder ?? '').trim() || null)
      : current.payout_account_holder;

    this.db.prepare(`
      UPDATE portal_teachers
      SET name = ?, phone = ?, nip = ?, nuptk = ?, specialty = ?, venue_school_id = ?, school_name = ?,
          city = ?, school_address = ?, headmaster_name = ?, headmaster_nip = ?,
          headmaster_signature = ?, education_level = ?, assigned_class = ?,
          payout_bank_name = ?, payout_account_number = ?, payout_account_holder = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.phone !== undefined ? data.phone : current.phone,
      data.nip !== undefined ? (String(data.nip || '').trim() || null) : current.nip,
      data.nuptk !== undefined ? (String(data.nuptk || '').trim() || null) : current.nuptk,
      data.specialty !== undefined ? (String(data.specialty || '').trim() || null) : current.specialty,
      data.venue_school_id !== undefined
        ? (data.venue_school_id ? parseInt(data.venue_school_id, 10) : null)
        : current.venue_school_id,
      data.school_name !== undefined ? data.school_name : current.school_name,
      data.city !== undefined ? data.city : current.city,
      data.school_address !== undefined ? data.school_address : current.school_address,
      data.headmaster_name !== undefined ? data.headmaster_name : current.headmaster_name,
      data.headmaster_nip !== undefined ? data.headmaster_nip : current.headmaster_nip,
      data.headmaster_signature !== undefined
        ? data.headmaster_signature
        : current.headmaster_signature,
      data.education_level || current.education_level,
      assignedClass,
      nextPayoutBank,
      nextPayoutNo,
      nextPayoutHolder,
      timestamp,
      id
    );

    return this.findById(id);
  }

  /**
   * Cari guru berdasarkan nama, NIP, NUPTK, kode guru, kota, bidang, atau email
   * agar Kepala Sekolah dapat menarik guru masuk ke sekolahnya.
   */
  searchCandidatesForSchool(query = '', excludeSchoolId = null, limit = 30) {
    const clean = String(query || '').trim().toLowerCase();
    const params = [];
    const clauses = ["status = 'active'"];
    if (excludeSchoolId) {
      clauses.push('(school_id IS NULL OR school_id != ?)');
      params.push(Number(excludeSchoolId));
    }
    if (clean) {
      const like = `%${clean}%`;
      clauses.push(`(
        LOWER(name) LIKE ?
        OR LOWER(COALESCE(nip, '')) LIKE ?
        OR LOWER(COALESCE(nuptk, '')) LIKE ?
        OR LOWER(COALESCE(teacher_code, '')) LIKE ?
        OR LOWER(COALESCE(email, '')) LIKE ?
        OR LOWER(COALESCE(city, '')) LIKE ?
        OR LOWER(COALESCE(specialty, '')) LIKE ?
      )`);
      params.push(like, like, like, like, like, like, like);
    }
    params.push(Math.max(1, Math.min(100, Number(limit) || 30)));
    return this.db.prepare(`
      SELECT ${SELECT} FROM portal_teachers
      WHERE ${clauses.join(' AND ')}
      ORDER BY CASE WHEN school_id IS NULL THEN 0 ELSE 1 END, created_at DESC, name ASC
      LIMIT ?
    `).all(...params);
  }

  /** Tarik / tautkan guru ke sekolah tertentu beserta kelas ampuannya. */
  /** Catat bahwa guru tergabung di sekolah ini (satu guru boleh di banyak sekolah). */
  rememberSchool(teacherId, schoolId, assignedClass = null) {
    if (!teacherId || !schoolId) return;
    this.db.prepare(`
      INSERT INTO portal_teacher_schools (teacher_id, school_id, assigned_class, joined_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(teacher_id, school_id) DO UPDATE SET assigned_class = COALESCE(excluded.assigned_class, assigned_class)
    `).run(teacherId, schoolId, assignedClass || null, new Date().toISOString());
  }

  /** Semua sekolah milik guru; sekolah aktif ditandai. */
  listSchools(teacherId) {
    const current = this.findById(teacherId);
    if (!current) return [];
    if (current.school_id) this.rememberSchool(teacherId, current.school_id, current.assigned_class);
    return this.db.prepare(`
      SELECT ts.school_id, ts.assigned_class, ts.joined_at, s.name, s.city, s.access_code
      FROM portal_teacher_schools ts
      JOIN portal_schools s ON s.id = ts.school_id
      WHERE ts.teacher_id = ?
      ORDER BY s.name COLLATE NOCASE
    `).all(teacherId).map((row) => ({
      schoolId: row.school_id,
      name: row.name,
      city: row.city || null,
      code: row.access_code,
      assignedClass: row.assigned_class || null,
      isActive: Number(row.school_id) === Number(current.school_id),
    }));
  }

  /** Pindah sekolah aktif ke sekolah yang sudah pernah diikuti guru. */
  switchSchool(teacherId, school) {
    const member = this.db.prepare('SELECT assigned_class FROM portal_teacher_schools WHERE teacher_id = ? AND school_id = ?')
      .get(teacherId, school.id);
    if (!member) return null;
    return this.assignToSchool(teacherId, school, member.assigned_class || '');
  }

  assignToSchool(teacherId, school, assignedClass = null) {
    const current = this.findById(teacherId);
    if (!current || !school) return null;
    // Simpan keanggotaan sekolah lama, dan kunci anak lama ke sekolah lamanya
    // agar tidak ikut pindah ke sekolah baru.
    if (current.school_id) {
      this.rememberSchool(teacherId, current.school_id, current.assigned_class);
      if (Number(current.school_id) !== Number(school.id)) {
        this.db.prepare('UPDATE portal_children SET school_id = ? WHERE teacher_id = ? AND school_id IS NULL')
          .run(current.school_id, teacherId);
      }
    }
    const timestamp = new Date().toISOString();
    const nextClass = assignedClass !== undefined && assignedClass !== null
      ? (String(assignedClass).trim() || null)
      : current.assigned_class;
    this.db.prepare(`
      UPDATE portal_teachers
      SET school_id = ?, school_name = ?, city = COALESCE(NULLIF(?, ''), city),
          school_address = COALESCE(NULLIF(?, ''), school_address),
          education_level = COALESCE(NULLIF(?, ''), education_level),
          assigned_class = ?, updated_at = ?
      WHERE id = ?
    `).run(
      school.id,
      school.name,
      school.city || '',
      school.address || '',
      school.education_level || 'SD',
      nextClass,
      timestamp,
      teacherId
    );
    this.rememberSchool(teacherId, school.id, nextClass);
    return this.findById(teacherId);
  }

  setVenueSchool(id, venueSchoolId) {
    this.db.prepare(
      'UPDATE portal_teachers SET venue_school_id = ?, updated_at = ? WHERE id = ?'
    ).run(venueSchoolId || null, new Date().toISOString(), id);
    return this.findById(id);
  }

  changePassword(id, oldPassword, newPassword) {
    const row = this.db.prepare('SELECT * FROM portal_teachers WHERE id = ?').get(id);
    if (!row) throw new Error('Akun guru tidak ditemukan.');
    if (!this.verifyPassword(oldPassword, row.password_hash)) {
      throw new Error('Kata sandi lama tidak sesuai.');
    }
    if (String(newPassword || '').length < 6) {
      throw new Error('Kata sandi baru minimal 6 karakter.');
    }
    const hash = this.hashPassword(newPassword);
    const ts = new Date().toISOString();
    this.db.prepare('UPDATE portal_teachers SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, ts, id);
    // Guru yang ditempatkan di wisata memakai kata sandi yang sama di portal pengelola wisata.
    this.db.prepare(`
      UPDATE portal_venue_managers SET password_hash = ?, updated_at = ?
      WHERE email = ? AND role = 'fasilitator'
    `).run(hash, ts, row.email);
    return true;
  }
}

module.exports = new TeacherModel();
module.exports.TeacherModel = TeacherModel;
