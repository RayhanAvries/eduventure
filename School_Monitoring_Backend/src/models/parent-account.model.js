const bcrypt = require('bcryptjs');
const { getDatabase } = require('./database');
const childModel = require('./child.model');
const teacherModel = require('./teacher.model');

/**
 * ParentAccountModel - akun ORANG TUA.
 *
 * Orang tua mendaftar dengan nama, email, nomor WhatsApp, dan kata sandi,
 * lalu menautkan anak memakai kode akses dari wali kelas (NN-XXXXX). Satu
 * akun dapat menautkan beberapa anak (kakak-adik), dan satu anak dapat
 * ditautkan oleh lebih dari satu orang tua (ayah & ibu).
 */

function nowIso() {
  return new Date().toISOString();
}

function fail(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS portal_parents (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone         TEXT,
      password_hash TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS portal_parent_children (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id  INTEGER NOT NULL REFERENCES portal_parents(id) ON DELETE CASCADE,
      child_id   INTEGER NOT NULL REFERENCES portal_children(id) ON DELETE CASCADE,
      relation   TEXT,
      linked_at  TEXT NOT NULL,
      UNIQUE(parent_id, child_id)
    );
    CREATE INDEX IF NOT EXISTS idx_parent_children_child ON portal_parent_children(child_id);
  `);
}

function shapeParent(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    createdAt: row.created_at,
  };
}

function computeAgeYears(birthDate) {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate).slice(0, 10))) return null;
  const now = new Date();
  const [y, m, d] = String(birthDate).slice(0, 10).split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

/** Ringkasan anak yang aman ditampilkan ke orang tua (tanpa kode akses penuh). */
function childSummary(child, extra = {}) {
  const teacher = teacherModel.findById(child.teacher_id);
  const familyOwned = childModel.isFamilyOwned(child);
  const firstName = String(child.name || '').split(' ')[0] || 'Anak';
  return {
    id: child.id,
    name: child.name,
    firstName,
    className: child.class_name && child.class_name !== '-' ? child.class_name : '',
    previousClass: child.previous_class || '',
    academicYear: child.academic_year || '',
    entryStatus: child.entry_status || 'aktif',
    gender: child.gender || '',
    birthDate: child.birth_date || '',
    birthYear: child.birth_date ? String(child.birth_date).slice(0, 4) : '',
    age: computeAgeYears(child.birth_date),
    schoolName: childModel.schoolNameFor(child, teacher),
    teacherName: !familyOwned && teacher ? teacher.name || '' : '',
    familyOwned,
    ...extra,
  };
}

class ParentAccountModel {
  constructor(db = getDatabase()) {
    this.db = db;
    ensureSchema(this.db);
  }

  findById(id) {
    return this.db.prepare('SELECT * FROM portal_parents WHERE id = ?').get(id) || null;
  }

  findByEmail(email) {
    return this.db.prepare('SELECT * FROM portal_parents WHERE email = ?')
      .get(String(email || '').trim().toLowerCase()) || null;
  }

  register({ name, email, phone, password }) {
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();
    if (cleanName.length < 2) throw fail('Nama lengkap minimal 2 huruf.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw fail('Format email belum benar.');
    if (cleanPhone.replace(/[^0-9]/g, '').length < 8) throw fail('Nomor WhatsApp minimal 8 digit.');
    if (String(password || '').length < 6) throw fail('Kata sandi minimal 6 karakter.');
    if (this.findByEmail(cleanEmail)) throw fail('Email ini sudah terdaftar. Silakan masuk.', 409);
    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_parents (name, email, phone, password_hash, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'active', ?, ?)
    `).run(cleanName, cleanEmail, cleanPhone, bcrypt.hashSync(String(password), 10), timestamp, timestamp);
    return this.findById(inserted.lastInsertRowid);
  }

  authenticate(email, password) {
    const row = this.findByEmail(email);
    if (!row || row.status !== 'active') return null;
    try {
      return bcrypt.compareSync(String(password || ''), row.password_hash) ? row : null;
    } catch (err) {
      return null;
    }
  }

  updateProfile(id, { name, phone }) {
    const current = this.findById(id);
    if (!current) return null;
    const nextName = name !== undefined ? String(name).trim() : current.name;
    const nextPhone = phone !== undefined ? String(phone).trim() : current.phone;
    if (nextName.length < 2) throw fail('Nama lengkap minimal 2 huruf.');
    if (String(nextPhone || '').replace(/[^0-9]/g, '').length < 8) throw fail('Nomor WhatsApp minimal 8 digit.');
    this.db.prepare('UPDATE portal_parents SET name = ?, phone = ?, updated_at = ? WHERE id = ?')
      .run(nextName, nextPhone, nowIso(), id);
    return this.findById(id);
  }

  changePassword(id, oldPassword, newPassword) {
    const current = this.findById(id);
    if (!current) throw fail('Akun tidak ditemukan.', 404);
    if (!bcrypt.compareSync(String(oldPassword || ''), current.password_hash)) throw fail('Kata sandi lama tidak sesuai.');
    if (String(newPassword || '').length < 6) throw fail('Kata sandi baru minimal 6 karakter.');
    this.db.prepare('UPDATE portal_parents SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(bcrypt.hashSync(String(newPassword), 10), nowIso(), id);
    return true;
  }

  // ---------------------------------------------------------------- anak
  /** "Tarik nama anak": cari anak dari kode akses tanpa menautkan dulu. */
  previewChild(code) {
    const child = childModel.findByAccessCode(code);
    if (!child) throw fail('Kode tidak ditemukan atau sudah tidak aktif. Periksa kembali kode dari wali kelas (format NN-XXXXX).', 404);
    return { child, summary: childSummary(child) };
  }

  linkChild(parentId, code, relation = null) {
    const { child } = this.previewChild(code);
    const existing = this.db.prepare('SELECT 1 FROM portal_parent_children WHERE parent_id = ? AND child_id = ?')
      .get(parentId, child.id);
    if (existing) throw fail(`${child.name} sudah tertaut di akun Anda.`, 409);
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM portal_parent_children WHERE parent_id = ?').get(parentId).n;
    if (count >= 10) throw fail('Satu akun maksimal menautkan 10 anak.');
    this.db.prepare(`
      INSERT INTO portal_parent_children (parent_id, child_id, relation, linked_at) VALUES (?, ?, ?, ?)
    `).run(parentId, child.id, String(relation || '').trim().slice(0, 30) || null, nowIso());

    // Lengkapi kontak orang tua di data anak bila guru belum mengisinya.
    const parent = this.findById(parentId);
    if (parent && (!child.parent_name || !child.parent_phone)) {
      this.db.prepare(`
        UPDATE portal_children
        SET parent_name = COALESCE(NULLIF(parent_name, ''), ?),
            parent_phone = COALESCE(NULLIF(parent_phone, ''), ?)
        WHERE id = ?
      `).run(parent.name, parent.phone || null, child.id);
    }
    return childSummary(childModel.findById(child.id));
  }

  /**
   * Orang tua mengisi data anak sendiri -> Eduventure Journey Digital baru + kode akses
   * otomatis, langsung tertaut ke akun. Bila anak dengan nama dan tanggal
   * lahir sama sudah ada, tolak (409) agar tidak terjadi duplikasi,
   * kecuali orang tua menegaskan `force`.
   */
  registerChild(parentId, data = {}, relation = null) {
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM portal_parent_children WHERE parent_id = ?').get(parentId).n;
    if (count >= 10) throw fail('Satu akun maksimal menautkan 10 anak.');
    const similar = childModel.findSimilar(data.name, data.birthDate || data.birth_date);
    const mine = similar.find((c) => this.db.prepare('SELECT 1 FROM portal_parent_children WHERE parent_id = ? AND child_id = ?').get(parentId, c.id));
    if (mine) throw fail(`${mine.name} sudah ada di akun Anda. Pakai Eduventure Journey Digital yang sama untuk wisata berikutnya.`, 409);
    if (similar.length && !data.force) {
      const err = fail('Anak dengan nama dan tanggal lahir ini sudah memiliki Eduventure Journey Digital. Masukkan kode akses dari wali kelas atau orang tua lainnya supaya tidak ganda.', 409);
      err.code = 'CHILD_ALREADY_EXISTS';
      throw err;
    }
    const parent = this.findById(parentId);
    const child = childModel.createByParent(parentId, {
      ...data,
      parentName: parent ? parent.name : null,
      parentPhone: parent ? parent.phone : null,
    });
    this.db.prepare('INSERT INTO portal_parent_children (parent_id, child_id, relation, linked_at) VALUES (?, ?, ?, ?)')
      .run(parentId, child.id, String(relation || '').trim().slice(0, 30) || null, nowIso());
    return childSummary(child, { accessCode: child.access_code, relation: relation || '' });
  }

  /** Perbarui sekolah/kelas anak yang didaftarkan orang tua (naik kelas / pindah kelas / pindah sekolah). */
  updateChildSchool(parentId, childId, data = {}) {
    const linked = this.db.prepare('SELECT 1 FROM portal_parent_children WHERE parent_id = ? AND child_id = ?').get(parentId, childId);
    if (!linked) throw fail('Anak tidak tertaut di akun ini.', 404);
    const parent = this.findById(parentId);
    const child = childModel.updateByParent(childId, {
      ...data,
      actorName: parent ? parent.name : 'Keluarga',
    });
    return childSummary(child, { history: childModel.enrollmentHistory(child.id) });
  }

  unlinkChild(parentId, childId) {
    return this.db.prepare('DELETE FROM portal_parent_children WHERE parent_id = ? AND child_id = ?')
      .run(parentId, childId).changes > 0;
  }

  listChildren(parentId) {
    return this.db.prepare(`
      SELECT pc.child_id, pc.relation, pc.linked_at FROM portal_parent_children pc
      WHERE pc.parent_id = ? ORDER BY pc.linked_at ASC
    `).all(parentId)
      .map((link) => {
        const child = childModel.findById(link.child_id);
        if (!child) return null;
        const coParents = this.db.prepare(`
          SELECT p.name, pc.relation FROM portal_parent_children pc JOIN portal_parents p ON p.id = pc.parent_id
          WHERE pc.child_id = ? AND pc.parent_id <> ? ORDER BY pc.linked_at ASC
        `).all(child.id, parentId).map((r) => ({ name: r.name, relation: r.relation || '' }));
        return childSummary(child, {
          relation: link.relation || '',
          linkedAt: link.linked_at,
          accessActive: Boolean(child.access_code_active),
          // Kode akses dibagikan ke orang tua lain (ayah/ibu) atau ke sekolah baru.
          accessCode: child.access_code_active ? child.access_code : '',
          coParents,
          history: childModel.enrollmentHistory(child.id),
        });
      })
      .filter(Boolean);
  }

  /** Anak tertaut yang masih aktif (kode akses aktif) - dipakai middleware. */
  findLinkedChild(parentId, childId) {
    const link = this.db.prepare('SELECT 1 FROM portal_parent_children WHERE parent_id = ? AND child_id = ?')
      .get(parentId, childId);
    if (!link) return null;
    const child = childModel.findById(childId);
    if (!child || !child.access_code_active) return null;
    return child;
  }
}

const instance = new ParentAccountModel();

module.exports = instance;
module.exports.ParentAccountModel = ParentAccountModel;
module.exports.shapeParent = shapeParent;
module.exports.childSummary = childSummary;
