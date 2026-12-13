const crypto = require('crypto');
const { getDatabase } = require('./database');
const config = require('../config');
const { parseClassParts, getLevelConfig, normalizeEducationLevel } = require('./class.model');

/**
 * ChildModel - Akun anak yang dibuat guru, beserta KODE AKSES orang tua.
 *
 * Kode akses adalah kunci orang tua masuk ke portal. Format baru: 6 huruf
 * kecil yang mudah dibaca, mis. `bakiro` (konsonan-vokal bergantian, tanpa
 * huruf l/q/x yang mudah tertukar). Ada 729.000 kombinasi; bila mulai penuh
 * otomatis memakai 8 huruf (65 juta kombinasi). Kode lama `NN-XXXXX` tetap
 * berlaku. Pencarian kode tidak membedakan huruf besar/kecil.
 * Kode unik global, dapat dicetak/diekspor melalui Excel, dan dapat
 * dinonaktifkan (`access_code_active = 0`) tanpa menghapus data.
 */

const CODE_CONSONANTS = 'bcdfghjkmnprstvwyz';
const CODE_VOWELS = 'aiueo';

/** Kode huruf kecil yang mudah diucapkan: konsonan-vokal bergantian (bakiro). */
function randomSegment(length) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const set = i % 2 === 0 ? CODE_CONSONANTS : CODE_VOWELS;
    out += set[bytes[i] % set.length];
  }
  return out;
}

const SELECT = `
  id, teacher_id, name, gender, class_name, nisn, birth_date,
  parent_name, parent_phone, access_code, access_code_active,
  venue_student_id, venue_reservation_id, notes,
  entry_status, academic_year, previous_class, registered_by_parent_id,
  manual_school_name, created_at, updated_at
`;

// Akun guru sistem (nonaktif, tanpa login) sebagai pemilik sementara anak
// yang didaftarkan sendiri oleh orang tua, sampai sekolah menariknya.
const FAMILY_OWNER_EMAIL = 'pendaftaran.keluarga@kidversa.local';

function nameKey(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeEntryStatus(val) {
  const s = String(val || 'aktif').trim().toLowerCase();
  if (s === 'baru' || s === 'anak baru') return 'baru';
  if (s === 'pindahan') return 'pindahan';
  if (s === 'lulus' || s === 'alumni') return 'lulus';
  return 'aktif';
}

function enrichClassFields(className, educationLevel = 'SD') {
  const level = normalizeEducationLevel(educationLevel);
  const parsed = parseClassParts(className, level);
  const cfg = getLevelConfig(level);
  const gObj = parsed.gradeLevel ? cfg.grades.find((g) => g.value === parsed.gradeLevel) : null;
  return {
    gradeLevel: parsed.gradeLevel,
    gradeLabel: gObj ? gObj.short : (parsed.gradeLevel ? String(parsed.gradeLevel) : '-'),
    classCode: parsed.classCode || '',
  };
}

class ChildModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  generateAccessCode() {
    const exists = this.db.prepare('SELECT 1 FROM portal_children WHERE LOWER(access_code) = ?');
    // 6 huruf dulu; bila sering bentrok (data sudah sangat banyak) naik ke 8 huruf.
    for (const length of [6, 6, 6, 6, 6, 8, 8, 8, 8, 8, 10]) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = randomSegment(length);
        if (!exists.get(candidate)) return candidate;
      }
    }
    return `${randomSegment(6)}${Date.now().toString(36).slice(-4)}`;
  }

  normalizeCode(code) {
    return String(code || '').trim().toLowerCase().replace(/\s+/g, '');
  }

  /** Daftar anak milik guru + statistik catatan perilaku. */
  listByTeacher(teacherId, filters = {}) {
    const educationLevel = filters.educationLevel || 'SD';
    let sql = `
      SELECT c.*,
        (SELECT COUNT(*) FROM behavior_logs b WHERE b.child_id = c.id) AS log_count,
        (SELECT MAX(b.log_date) FROM behavior_logs b WHERE b.child_id = c.id) AS last_log_date,
        (SELECT COUNT(*) FROM behavior_logs b WHERE b.child_id = c.id AND b.log_date = ?) AS has_today
      FROM portal_children c
      WHERE c.teacher_id = ?
        AND (c.school_id IS NULL OR c.school_id = (SELECT t.school_id FROM portal_teachers t WHERE t.id = c.teacher_id))
    `;
    const params = [filters.today || '', teacherId];

    if (filters.className) {
      sql += ' AND c.class_name = ?';
      params.push(filters.className);
    }
    if (filters.entryStatus) {
      sql += " AND COALESCE(c.entry_status, 'aktif') = ?";
      params.push(filters.entryStatus);
    }
    if (filters.search) {
      sql += ' AND (c.name LIKE ? OR c.nisn LIKE ? OR c.access_code LIKE ?)';
      const q = `%${filters.search}%`;
      params.push(q, q, q);
    }

    const mapped = this.db.prepare(sql).all(...params).map((row) => {
      const cls = enrichClassFields(row.class_name, educationLevel);
      return {
        id: row.id,
        teacherId: row.teacher_id,
        name: row.name,
        gender: row.gender,
        className: row.class_name,
        gradeLevel: cls.gradeLevel,
        gradeLabel: cls.gradeLabel,
        classCode: cls.classCode,
        entryStatus: row.entry_status || 'aktif',
        academicYear: row.academic_year || null,
        previousClass: row.previous_class || null,
        nisn: row.nisn,
        birthDate: row.birth_date,
        parentName: row.parent_name,
        parentPhone: row.parent_phone,
        accessCode: row.access_code,
        accessCodeActive: Boolean(row.access_code_active),
        venueStudentId: row.venue_student_id,
        venueReservationId: row.venue_reservation_id,
        notes: row.notes,
        logCount: Number(row.log_count || 0),
        lastLogDate: row.last_log_date || null,
        hasLogToday: Number(row.has_today || 0) > 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });

    return mapped.sort((a, b) => {
      const ga = a.gradeLevel ?? 999;
      const gb = b.gradeLevel ?? 999;
      if (ga !== gb) return ga - gb;
      const cmpCls = String(a.className || '').localeCompare(String(b.className || ''), 'id', { numeric: true });
      if (cmpCls !== 0) return cmpCls;
      return String(a.name || '').localeCompare(String(b.name || ''), 'id');
    });
  }

  /** Ringkasan kelas (untuk header dashboard guru), diurutkan numerik. */
  classSummary(teacherId, educationLevel = 'SD') {
    const rows = this.db.prepare(`
      SELECT class_name AS className, COUNT(*) AS total
      FROM portal_children
      WHERE teacher_id = ? AND COALESCE(entry_status, 'aktif') <> 'lulus'
      GROUP BY class_name
    `).all(teacherId);
    return rows.map((r) => ({
      ...r,
      ...enrichClassFields(r.className, educationLevel),
    })).sort((a, b) => {
      const ga = a.gradeLevel ?? 999;
      const gb = b.gradeLevel ?? 999;
      if (ga !== gb) return ga - gb;
      return String(a.className || '').localeCompare(String(b.className || ''), 'id', { numeric: true });
    });
  }

  findById(id) {
    return this.db.prepare(`SELECT ${SELECT} FROM portal_children WHERE id = ?`).get(id) || null;
  }

  findByIdForTeacher(id, teacherId) {
    return this.db.prepare(
      `SELECT ${SELECT} FROM portal_children WHERE id = ? AND teacher_id = ?`
    ).get(id, teacherId) || null;
  }

  findByAccessCode(code) {
    const normalized = this.normalizeCode(code);
    if (!normalized) return null;
    return this.db.prepare(`
      SELECT ${SELECT} FROM portal_children
      WHERE LOWER(access_code) = ? AND access_code_active = 1
    `).get(normalized) || null;
  }

  create(teacherId, data) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Nama anak wajib diisi.');

    const code = data.access_code
      ? this.normalizeCode(data.access_code)
      : this.generateAccessCode();

    if (this.db.prepare('SELECT 1 FROM portal_children WHERE LOWER(access_code) = ?').get(code)) {
      throw new Error(`Kode akses ${code} sudah dipakai anak lain.`);
    }

    const timestamp = new Date().toISOString();
    const entryStatus = normalizeEntryStatus(data.entry_status || data.entryStatus);
    const academicYear = String(data.academic_year || data.academicYear || '').trim() || null;
    const inserted = this.db.prepare(`
      INSERT INTO portal_children (
        teacher_id, name, gender, class_name, nisn, birth_date,
        parent_name, parent_phone, access_code, access_code_active, notes,
        entry_status, academic_year, created_at, updated_at, school_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, (SELECT school_id FROM portal_teachers WHERE id = ?))
    `).run(
      teacherId,
      name,
      String(data.gender || 'L').toUpperCase().startsWith('P') ? 'P' : 'L',
      String(data.class_name || data.className || 'Kelas A').trim() || 'Kelas A',
      data.nisn || null,
      data.birth_date || data.birthDate || null,
      data.parent_name || data.parentName || null,
      data.parent_phone || data.parentPhone || null,
      code,
      data.notes || null,
      entryStatus,
      academicYear,
      timestamp,
      timestamp,
      teacherId
    );

    if (!data.skip_enrollment) this.openEnrollment(inserted.lastInsertRowid, 'baru');
    return this.findById(inserted.lastInsertRowid);
  }

  /** Impor massal (dari Excel). Mengembalikan daftar anak yang masuk. */
  batchCreate(teacherId, rows) {
    const inserted = [];
    const run = this.db.transaction(() => {
      for (const row of rows || []) {
        const name = String(row.name || row.nama || '').trim();
        if (!name) continue;

        let code = row.access_code || row.accessCode
          ? this.normalizeCode(row.access_code || row.accessCode)
          : null;

        if (!code || this.db.prepare('SELECT 1 FROM portal_children WHERE LOWER(access_code) = ?').get(code)) {
          code = this.generateAccessCode();
        }

        const timestamp = new Date().toISOString();
        const entryStatus = normalizeEntryStatus(row.entry_status || row.entryStatus || 'baru');
        const res = this.db.prepare(`
          INSERT INTO portal_children (
            teacher_id, name, gender, class_name, nisn, birth_date,
            parent_name, parent_phone, access_code, access_code_active, notes,
            entry_status, created_at, updated_at, school_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, (SELECT school_id FROM portal_teachers WHERE id = ?))
        `).run(
          teacherId,
          name,
          String(row.gender || row.jenis_kelamin || 'L').toUpperCase().startsWith('P') ? 'P' : 'L',
          String(row.class_name || row.kelas || row.className || 'Kelas A').trim(),
          row.nisn || null,
          row.birth_date || null,
          row.parent_name || row.nama_orang_tua || null,
          row.parent_phone || row.no_wa_orang_tua || null,
          code,
          null,
          entryStatus,
          timestamp,
          timestamp,
          teacherId
        );
        this.openEnrollment(res.lastInsertRowid, 'baru');
        inserted.push(this.findById(res.lastInsertRowid));
      }
    });
    run();
    return inserted;
  }

  update(id, teacherId, data) {
    const current = this.findByIdForTeacher(id, teacherId);
    if (!current) throw new Error('Data anak tidak ditemukan.');

    let code = current.access_code;
    if (data.access_code !== undefined && data.access_code !== null && String(data.access_code).trim()) {
      const candidate = this.normalizeCode(data.access_code);
      const duplicate = this.db.prepare(
        'SELECT 1 FROM portal_children WHERE LOWER(access_code) = ? AND id != ?'
      ).get(candidate, id);
      if (duplicate) throw new Error(`Kode akses ${candidate} sudah dipakai anak lain.`);
      code = candidate;
    }

    const nextClass = data.class_name !== undefined
      ? String(data.class_name).trim()
      : (data.className !== undefined ? String(data.className).trim() : current.class_name);
    const previousClass = nextClass !== current.class_name ? current.class_name : current.previous_class;
    const entryStatus = (data.entry_status !== undefined || data.entryStatus !== undefined)
      ? normalizeEntryStatus(data.entry_status ?? data.entryStatus)
      : (current.entry_status || 'aktif');
    const academicYear = (data.academic_year !== undefined || data.academicYear !== undefined)
      ? (String(data.academic_year ?? data.academicYear ?? '').trim() || null)
      : current.academic_year;

    const timestamp = new Date().toISOString();
    this.db.prepare(`
      UPDATE portal_children
      SET name = ?, gender = ?, class_name = ?, nisn = ?, birth_date = ?,
          parent_name = ?, parent_phone = ?, access_code = ?,
          access_code_active = ?, notes = ?, entry_status = ?, academic_year = ?,
          previous_class = ?, updated_at = ?
      WHERE id = ? AND teacher_id = ?
    `).run(
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.gender !== undefined
        ? (String(data.gender).toUpperCase().startsWith('P') ? 'P' : 'L')
        : current.gender,
      nextClass,
      data.nisn !== undefined ? data.nisn : current.nisn,
      data.birth_date !== undefined ? data.birth_date : current.birth_date,
      data.parent_name !== undefined ? data.parent_name : current.parent_name,
      data.parent_phone !== undefined ? data.parent_phone : current.parent_phone,
      code,
      data.access_code_active === undefined
        ? current.access_code_active
        : (data.access_code_active ? 1 : 0),
      data.notes !== undefined ? data.notes : current.notes,
      entryStatus,
      academicYear,
      previousClass,
      timestamp,
      id,
      teacherId
    );

    if (nextClass !== current.class_name) {
      this.openEnrollment(id, 'pindah_kelas', {
        fromClassName: current.class_name,
        fromTeacherId: teacherId,
        actorRole: 'guru',
      });
    }
    return this.findById(id);
  }

  /** Daftar siswa aktif di seluruh sekolah (untuk Kepala Sekolah & mutasi antar kelas). */
  listSchoolStudents(schoolId, filters = {}) {
    if (!schoolId) return [];
    const educationLevel = this.db.prepare('SELECT education_level FROM portal_schools WHERE id = ?').get(schoolId)?.education_level || 'SD';
    let sql = `
      SELECT c.*, t.name AS teacher_name, t.assigned_class AS teacher_assigned_class,
        (SELECT COUNT(*) FROM portal_parent_children pc WHERE pc.child_id = c.id) AS parent_count
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE COALESCE(c.school_id, t.school_id) = ?
    `;
    const params = [schoolId];
    if (filters.className) {
      sql += ' AND LOWER(c.class_name) = LOWER(?)';
      params.push(String(filters.className).trim());
    }
    if (filters.excludeGraduated !== false && filters.entryStatus !== 'lulus') {
      sql += " AND COALESCE(c.entry_status, 'aktif') <> 'lulus'";
    }
    if (filters.entryStatus) {
      sql += " AND COALESCE(c.entry_status, 'aktif') = ?";
      params.push(filters.entryStatus);
    }
    if (filters.search) {
      sql += ' AND (c.name LIKE ? OR c.nisn LIKE ? OR c.access_code LIKE ? OR c.class_name LIKE ?)';
      const q = `%${filters.search}%`;
      params.push(q, q, q, q);
    }
    return this.db.prepare(sql).all(...params).map((row) => {
      const cls = enrichClassFields(row.class_name, educationLevel);
      return {
        id: row.id,
        teacherId: row.teacher_id,
        teacherName: row.teacher_name || '',
        name: row.name,
        gender: row.gender,
        className: row.class_name,
        gradeLevel: cls.gradeLevel,
        gradeLabel: cls.gradeLabel,
        classCode: cls.classCode,
        entryStatus: row.entry_status || 'aktif',
        academicYear: row.academic_year || null,
        previousClass: row.previous_class || null,
        nisn: row.nisn,
        birthDate: row.birth_date,
        accessCode: row.access_code,
        accessCodeActive: Boolean(row.access_code_active),
        parentCount: Number(row.parent_count || 0),
        updatedAt: row.updated_at,
      };
    }).sort((a, b) => {
      const ga = a.gradeLevel ?? 999;
      const gb = b.gradeLevel ?? 999;
      if (ga !== gb) return ga - gb;
      const cmp = String(a.className || '').localeCompare(String(b.className || ''), 'id', { numeric: true });
      if (cmp !== 0) return cmp;
      return String(a.name || '').localeCompare(String(b.name || ''), 'id');
    });
  }

  /** Cari wali kelas pengampu kelas tujuan di sekolah; fallback ke guru sebelumnya. */
  resolveTargetTeacher(schoolId, className, preferredTeacherId = null, fallbackTeacherId = null) {
    if (preferredTeacherId) {
      const pref = this.db.prepare("SELECT id, name, school_id FROM portal_teachers WHERE id = ? AND status = 'active'").get(preferredTeacherId);
      if (pref && (!schoolId || Number(pref.school_id) === Number(schoolId))) {
        return { id: pref.id, name: pref.name };
      }
    }
    if (schoolId && className) {
      const cls = this.db.prepare('SELECT homeroom_teacher_id FROM portal_classes WHERE school_id = ? AND LOWER(name) = LOWER(?)').get(schoolId, String(className).trim());
      if (cls && cls.homeroom_teacher_id) {
        const t = this.db.prepare("SELECT id, name FROM portal_teachers WHERE id = ? AND school_id = ? AND status = 'active'").get(cls.homeroom_teacher_id, schoolId);
        if (t) return { id: t.id, name: t.name };
      }
      const homeroom = this.db.prepare(`
        SELECT id, name FROM portal_teachers
        WHERE school_id = ? AND status = 'active' AND LOWER(assigned_class) = LOWER(?)
        ORDER BY id ASC LIMIT 1
      `).get(schoolId, String(className).trim());
      if (homeroom) return { id: homeroom.id, name: homeroom.name };
    }
    if (fallbackTeacherId) {
      const fb = this.db.prepare('SELECT id, name FROM portal_teachers WHERE id = ?').get(fallbackTeacherId);
      if (fb) return { id: fb.id, name: fb.name };
    }
    return null;
  }

  /** Simulasi kenaikan kelas & mutasi per siswa sebelum dieksekusi. */
  previewPromotion({ teacherId = null, schoolId = null, fromClassName, toClassName = null, childIds = null, decisions = null, graduate = false, academicYear = null }) {
    const fromName = String(fromClassName || '').trim();
    if (!fromName) throw new Error('Kelas asal wajib dipilih.');

    const conditions = ["LOWER(c.class_name) = LOWER(?)", "COALESCE(c.entry_status, 'aktif') <> 'lulus'"];
    const params = [fromName];
    let resolvedSchoolId = schoolId;
    if (teacherId && !schoolId) {
      resolvedSchoolId = this.db.prepare('SELECT school_id FROM portal_teachers WHERE id = ?').get(teacherId)?.school_id || null;
    }
    if (teacherId && !resolvedSchoolId) {
      conditions.push('c.teacher_id = ?');
      params.push(teacherId);
    } else if (resolvedSchoolId) {
      conditions.push('COALESCE(c.school_id, t.school_id) = ?');
      params.push(resolvedSchoolId);
    } else if (teacherId) {
      conditions.push('c.teacher_id = ?');
      params.push(teacherId);
    }

    const allInClass = this.db.prepare(`
      SELECT c.id, c.name, c.class_name, c.teacher_id, c.access_code, c.academic_year,
             t.name AS teacher_name, COALESCE(c.school_id, t.school_id) AS school_id,
             (SELECT COUNT(*) FROM portal_parent_children pc WHERE pc.child_id = c.id) AS parent_count
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.name COLLATE NOCASE ASC
    `).all(...params);

    if (!allInClass.length) {
      throw new Error(`Tidak ada siswa aktif di kelas ${fromName}.`);
    }

    const decisionMap = new Map();
    if (Array.isArray(decisions) && decisions.length > 0) {
      decisions.forEach((d) => {
        const cid = parseInt(d && (d.childId ?? d.child_id), 10);
        if (Number.isFinite(cid)) {
          decisionMap.set(cid, {
            decision: ['promote', 'retain', 'graduate'].includes(d.decision) ? d.decision : (graduate ? 'graduate' : 'promote'),
            toClassName: String(d.toClassName ?? d.to_class_name ?? toClassName ?? '').trim(),
            toTeacherId: parseInt(d.toTeacherId ?? d.to_teacher_id, 10) || null,
            notes: String(d.notes || '').trim().slice(0, 200) || '',
          });
        }
      });
    } else if (Array.isArray(childIds) && childIds.length > 0) {
      const selected = new Set(childIds.map((x) => parseInt(x, 10)).filter(Number.isFinite));
      allInClass.forEach((s) => {
        decisionMap.set(s.id, {
          decision: selected.has(s.id) ? (graduate ? 'graduate' : 'promote') : 'retain',
          toClassName: selected.has(s.id) ? String(toClassName || '').trim() : s.class_name,
          toTeacherId: null,
          notes: selected.has(s.id) ? '' : 'Tidak ikut rombongan naik kelas (mengulang)',
        });
      });
    }

    const defaultDecision = graduate ? 'graduate' : 'promote';
    const defaultTarget = String(toClassName || '').trim();
    const classCounts = new Map();
    const classObjects = new Map();
    if (resolvedSchoolId) {
      this.db.prepare('SELECT * FROM portal_classes WHERE school_id = ?').all(resolvedSchoolId).forEach((c) => {
        classObjects.set(c.name.toLowerCase(), c);
      });
    }

    const plan = allInClass.map((s) => {
      const custom = decisionMap.get(s.id);
      const decision = custom ? custom.decision : defaultDecision;
      const targetClass = decision === 'retain'
        ? s.class_name
        : (decision === 'graduate' ? s.class_name : (custom && custom.toClassName ? custom.toClassName : defaultTarget));
      if (decision === 'promote' && !targetClass) {
        throw new Error(`Kelas tujuan wajib diisi untuk ${s.name}.`);
      }
      if (decision === 'promote' && targetClass.toLowerCase() === s.class_name.toLowerCase()) {
        throw new Error(`Kelas tujuan untuk ${s.name} harus berbeda dari kelas asal (${s.class_name}).`);
      }
      const targetTeacher = decision === 'promote'
        ? this.resolveTargetTeacher(resolvedSchoolId, targetClass, custom ? custom.toTeacherId : null, s.teacher_id)
        : { id: s.teacher_id, name: s.teacher_name };
      if (decision === 'promote') {
        classCounts.set(targetClass.toLowerCase(), (classCounts.get(targetClass.toLowerCase()) || 0) + 1);
      }
      const clsMeta = classObjects.get(targetClass.toLowerCase()) || null;
      return {
        childId: s.id,
        name: s.name,
        accessCode: s.access_code,
        parentLinkedCount: Number(s.parent_count || 0),
        fromClassName: s.class_name,
        fromTeacherId: s.teacher_id,
        fromTeacherName: s.teacher_name || '',
        decision,
        toClassName: decision === 'graduate' ? 'Lulus / Alumni' : targetClass,
        rawTargetClass: targetClass,
        toTeacherId: targetTeacher ? targetTeacher.id : s.teacher_id,
        toTeacherName: targetTeacher ? targetTeacher.name : (s.teacher_name || ''),
        teacherWillChange: Boolean(targetTeacher && Number(targetTeacher.id) !== Number(s.teacher_id)),
        targetClassExists: decision !== 'promote' || Boolean(clsMeta),
        notes: (custom && custom.notes) || '',
      };
    });

    const summary = {
      total: plan.length,
      promoted: plan.filter((p) => p.decision === 'promote').length,
      retained: plan.filter((p) => p.decision === 'retain').length,
      graduated: plan.filter((p) => p.decision === 'graduate').length,
      academicYear: String(academicYear || '').trim() || null,
      warnings: [],
    };

    classCounts.forEach((incoming, key) => {
      const clsMeta = classObjects.get(key);
      if (!clsMeta) {
        summary.warnings.push(`Kelas tujuan "${plan.find((p) => p.rawTargetClass.toLowerCase() === key)?.rawTargetClass}" belum ada dan akan dibuat otomatis.`);
      } else if (clsMeta.capacity) {
        const existingCount = this.db.prepare(`
          SELECT COUNT(*) AS n FROM portal_children c
          JOIN portal_teachers t ON t.id = c.teacher_id
          WHERE COALESCE(c.school_id, t.school_id) = ? AND LOWER(c.class_name) = ? AND COALESCE(c.entry_status, 'aktif') <> 'lulus'
        `).get(resolvedSchoolId, key).n;
        if (existingCount + incoming > Number(clsMeta.capacity)) {
          summary.warnings.push(`Kelas ${clsMeta.name} akan berisi ${existingCount + incoming} siswa (melebihi kapasitas ${clsMeta.capacity}).`);
        }
      }
      const targetSample = plan.find((p) => p.rawTargetClass.toLowerCase() === key && p.decision === 'promote');
      if (targetSample && !targetSample.teacherWillChange && resolvedSchoolId) {
        const hasAssigned = this.db.prepare("SELECT 1 FROM portal_teachers WHERE school_id = ? AND status = 'active' AND LOWER(assigned_class) = ?").get(resolvedSchoolId, key);
        if (!hasAssigned) {
          summary.warnings.push(`Kelas ${targetSample.rawTargetClass} belum memiliki wali kelas tetap; siswa sementara tetap diampu guru sebelumnya (${targetSample.toTeacherName || '-'}).`);
        }
      }
    });

    return { plan, summary };
  }

  /**
   * Naik kelas kompleks (per siswa bisa Naik Kelas, Tinggal Kelas, Pindah Rombel,
   * atau Lulus) sambil memindahkan wali kelas otomatis & menjaga kode akses keluarga.
   */
  promoteBatch({
    teacherId = null,
    schoolId = null,
    fromClassName,
    toClassName = null,
    childIds = null,
    decisions = null,
    graduate = false,
    academicYear = null,
    autoCreateTarget = true,
    actorRole = 'kepala_sekolah',
    actorName = '',
  }) {
    const classModel = require('./class.model'); // eslint-disable-line global-require
    const preview = this.previewPromotion({
      teacherId, schoolId, fromClassName, toClassName, childIds, decisions, graduate, academicYear,
    });
    const resolvedSchoolId = schoolId || (teacherId
      ? (this.db.prepare('SELECT school_id FROM portal_teachers WHERE id = ?').get(teacherId)?.school_id || null)
      : null);

    const now = new Date().toISOString();
    const cleanYear = String(academicYear || '').trim() || null;
    const batchId = `PRM-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const run = this.db.transaction(() => {
      if (resolvedSchoolId && autoCreateTarget) {
        const createdSet = new Set();
        for (const item of preview.plan) {
          if (item.decision !== 'promote') continue;
          const key = item.rawTargetClass.toLowerCase();
          if (createdSet.has(key)) continue;
          createdSet.add(key);
          if (!classModel.findByName(resolvedSchoolId, item.rawTargetClass)) {
            classModel.create(resolvedSchoolId, { name: item.rawTargetClass, academicYear: cleanYear });
          }
        }
      }

      const stmtUpdate = this.db.prepare(`
        UPDATE portal_children
        SET class_name = ?,
            previous_class = CASE WHEN ? = 1 THEN class_name ELSE previous_class END,
            teacher_id = ?,
            entry_status = ?,
            academic_year = COALESCE(?, academic_year),
            updated_at = ?
        WHERE id = ?
      `);

      for (const item of preview.plan) {
        const isPromote = item.decision === 'promote';
        const isGrad = item.decision === 'graduate';
        const nextStatus = isGrad ? 'lulus' : 'aktif';
        const nextClass = isPromote ? item.rawTargetClass : item.fromClassName;
        const nextTeacherId = isPromote ? item.toTeacherId : item.fromTeacherId;

        stmtUpdate.run(nextClass, isPromote ? 1 : 0, nextTeacherId, nextStatus, cleanYear, now, item.childId);

        if (isGrad) {
          this.openEnrollment(item.childId, 'lulus', {
            schoolId: resolvedSchoolId,
            fromClassName: item.fromClassName,
            fromTeacherId: item.fromTeacherId,
            actorRole,
            actorName,
            promotionBatchId: batchId,
            notes: item.notes || 'Lulus / Alumni',
          });
          this.closeEnrollment(item.childId, now);
        } else if (item.decision === 'retain') {
          this.openEnrollment(item.childId, 'tinggal_kelas', {
            schoolId: resolvedSchoolId,
            fromClassName: item.fromClassName,
            fromTeacherId: item.fromTeacherId,
            actorRole,
            actorName,
            promotionBatchId: batchId,
            notes: item.notes || 'Mengulang di tingkat yang sama',
          });
        } else {
          this.openEnrollment(item.childId, 'naik_kelas', {
            schoolId: resolvedSchoolId,
            fromClassName: item.fromClassName,
            fromTeacherId: item.fromTeacherId,
            actorRole,
            actorName,
            promotionBatchId: batchId,
            notes: item.notes || null,
          });
        }
      }
    });
    run();

    return {
      batchId,
      count: preview.plan.length,
      promotedCount: preview.summary.promoted,
      retainedCount: preview.summary.retained,
      graduatedCount: preview.summary.graduated,
      fromClassName: String(fromClassName || '').trim(),
      toClassName: preview.summary.promoted > 0
        ? ([...new Set(preview.plan.filter((p) => p.decision === 'promote').map((p) => p.rawTargetClass))].join(', '))
        : (graduate ? 'Lulus / Alumni' : String(toClassName || '').trim()),
      graduate: preview.summary.graduated > 0 && preview.summary.promoted === 0,
      plan: preview.plan,
    };
  }

  /**
   * Pindah kelas (mutasi rombel / penyesuaian penempatan / akselerasi) untuk 1 atau beberapa siswa.
   * Memperbarui kelas + wali kelas tujuan otomatis sambil menjaga kode akses & Eduventure Journey Digital.
   */
  transferClass({
    schoolId = null,
    teacherId = null,
    childIds,
    toClassName,
    toTeacherId = null,
    reason = 'pindah_kelas',
    notes = null,
    academicYear = null,
    autoCreateTarget = true,
    actorRole = 'guru',
    actorName = '',
  }) {
    const classModel = require('./class.model'); // eslint-disable-line global-require
    const cleanIds = (Array.isArray(childIds) ? childIds : [childIds]).map((x) => parseInt(x, 10)).filter(Number.isFinite);
    if (!cleanIds.length) throw new Error('Pilih minimal satu siswa yang akan dipindahkan.');
    const targetClass = String(toClassName || '').trim();
    if (!targetClass) throw new Error('Kelas tujuan wajib dipilih.');
    const allowedReasons = ['pindah_kelas', 'mutasi_semester', 'penyesuaian_rombel', 'akselerasi', 'naik_kelas'];
    const cleanReason = allowedReasons.includes(reason) ? reason : 'pindah_kelas';

    let resolvedSchoolId = schoolId;
    if (!resolvedSchoolId && teacherId) {
      resolvedSchoolId = this.db.prepare('SELECT school_id FROM portal_teachers WHERE id = ?').get(teacherId)?.school_id || null;
    }

    const students = this.db.prepare(`
      SELECT c.*, COALESCE(c.school_id, t.school_id) AS school_id, t.name AS teacher_name
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE c.id IN (${cleanIds.map(() => '?').join(',')})
    `).all(...cleanIds);

    if (!students.length) throw new Error('Data siswa tidak ditemukan.');
    if (resolvedSchoolId && students.some((s) => Number(s.school_id) !== Number(resolvedSchoolId))) {
      throw Object.assign(new Error('Sebagian siswa bukan berasal dari sekolah ini.'), { statusCode: 403 });
    }
    if (!resolvedSchoolId && teacherId && students.some((s) => Number(s.teacher_id) !== Number(teacherId))) {
      throw Object.assign(new Error('Anda tidak memiliki akses ke sebagian siswa yang dipilih.'), { statusCode: 403 });
    }
    if (students.some((s) => (s.entry_status || 'aktif') === 'lulus')) {
      throw new Error('Siswa berstatus Lulus / Alumni tidak dapat dipindahkan kelasnya.');
    }

    const effSchool = resolvedSchoolId || students[0].school_id || null;
    const targetTeacher = this.resolveTargetTeacher(effSchool, targetClass, toTeacherId, students[0].teacher_id);
    const nextTeacherId = targetTeacher ? targetTeacher.id : students[0].teacher_id;

    const unchanged = students.every(
      (s) => String(s.class_name || '').toLowerCase() === targetClass.toLowerCase() && Number(s.teacher_id) === Number(nextTeacherId)
    );
    if (unchanged) {
      throw new Error(`Siswa yang dipilih sudah berada di kelas ${targetClass}.`);
    }

    const now = new Date().toISOString();
    const cleanYear = String(academicYear || '').trim() || null;
    const cleanNotes = String(notes || '').trim().slice(0, 240) || null;
    const batchId = `TRF-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const run = this.db.transaction(() => {
      if (effSchool && autoCreateTarget && !classModel.findByName(effSchool, targetClass)) {
        classModel.create(effSchool, { name: targetClass, academicYear: cleanYear });
      }
      const stmt = this.db.prepare(`
        UPDATE portal_children
        SET class_name = ?,
            previous_class = CASE WHEN LOWER(class_name) <> LOWER(?) THEN class_name ELSE previous_class END,
            teacher_id = ?,
            academic_year = COALESCE(?, academic_year),
            updated_at = ?
        WHERE id = ?
      `);
      for (const s of students) {
        stmt.run(targetClass, targetClass, nextTeacherId, cleanYear, now, s.id);
        this.openEnrollment(s.id, cleanReason, {
          schoolId: effSchool,
          fromClassName: s.class_name,
          fromTeacherId: s.teacher_id,
          actorRole,
          actorName,
          promotionBatchId: batchId,
          notes: cleanNotes,
        });
      }
    });
    run();

    return {
      batchId,
      count: students.length,
      toClassName: targetClass,
      toTeacherId: nextTeacherId,
      toTeacherName: targetTeacher ? targetTeacher.name : '',
      reason: cleanReason,
      students: students.map((s) => ({
        id: s.id,
        name: s.name,
        fromClassName: s.class_name,
        toClassName: targetClass,
      })),
    };
  }

  /** Log mutasi, kenaikan kelas, dan perpindahan kelas di tingkat sekolah. */
  listSchoolMutations(schoolId, limit = 60) {
    if (!schoolId) return [];
    const REASON = {
      baru: 'Siswa baru',
      naik_kelas: 'Naik kelas',
      tinggal_kelas: 'Mengulang / Tinggal kelas',
      pindah_kelas: 'Pindah kelas',
      mutasi_semester: 'Mutasi semester',
      penyesuaian_rombel: 'Penyesuaian rombel',
      akselerasi: 'Akselerasi tingkat',
      pindah_sekolah: 'Pindah sekolah',
      lulus: 'Lulus / Alumni',
      daftar_orang_tua: 'Didaftarkan keluarga',
    };
    return this.db.prepare(`
      SELECT e.*, c.name AS child_name, c.access_code,
             t_to.name AS to_teacher_name, t_from.name AS from_teacher_name
      FROM portal_child_enrollments e
      JOIN portal_children c ON c.id = e.child_id
      LEFT JOIN portal_teachers t_to ON t_to.id = e.teacher_id
      LEFT JOIN portal_teachers t_from ON t_from.id = e.from_teacher_id
      WHERE e.school_id = ? OR t_to.school_id = ? OR t_from.school_id = ?
      ORDER BY e.started_at DESC, e.id DESC
      LIMIT ?
    `).all(schoolId, schoolId, schoolId, limit).map((r) => ({
      id: r.id,
      childId: r.child_id,
      childName: r.child_name,
      accessCode: r.access_code,
      fromClassName: r.from_class_name || '',
      toClassName: r.class_name || '',
      fromTeacherName: r.from_teacher_name || '',
      toTeacherName: r.to_teacher_name || '',
      academicYear: r.academic_year || '',
      reason: r.reason,
      reasonLabel: REASON[r.reason] || r.reason,
      actorRole: r.actor_role || '',
      actorName: r.actor_name || '',
      batchId: r.promotion_batch_id || '',
      notes: r.notes || '',
      startedAt: r.started_at,
      endedAt: r.ended_at || null,
    }));
  }

  // ------------------------------------------------------------------
  // Riwayat sekolah & kelas (satu anak = satu Eduventure Journey Digital seumur hidup).
  // ------------------------------------------------------------------
  closeEnrollment(childId, at = new Date().toISOString()) {
    this.db.prepare('UPDATE portal_child_enrollments SET ended_at = ? WHERE child_id = ? AND ended_at IS NULL')
      .run(at, childId);
  }

  /** Tutup riwayat aktif lalu buka baris baru dari data anak saat ini. */
  openEnrollment(childId, reason = 'baru', audit = {}) {
    const row = this.db.prepare(`
      SELECT c.teacher_id, c.class_name, c.academic_year, c.manual_school_name, t.school_name, COALESCE(c.school_id, t.school_id) AS school_id, t.email
      FROM portal_children c LEFT JOIN portal_teachers t ON t.id = c.teacher_id WHERE c.id = ?
    `).get(childId);
    if (!row) return;
    const now = new Date().toISOString();
    this.closeEnrollment(childId, now);
    const family = row.email === FAMILY_OWNER_EMAIL;
    this.db.prepare(`
      INSERT INTO portal_child_enrollments (
        child_id, teacher_id, school_id, school_name, class_name, academic_year,
        reason, from_class_name, from_teacher_id, actor_role, actor_name, promotion_batch_id, notes, started_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      childId,
      family ? null : row.teacher_id,
      family ? null : (audit.schoolId || row.school_id || null),
      family ? (row.manual_school_name || null) : (row.school_name || null),
      row.class_name || null,
      row.academic_year || null,
      reason,
      audit.fromClassName || null,
      audit.fromTeacherId || null,
      audit.actorRole || null,
      audit.actorName || null,
      audit.promotionBatchId || null,
      audit.notes || null,
      now
    );
  }

  enrollmentHistory(childId) {
    const REASON = {
      baru: 'Terdaftar',
      naik_kelas: 'Naik kelas',
      tinggal_kelas: 'Mengulang / Tinggal kelas',
      pindah_kelas: 'Pindah kelas',
      mutasi_semester: 'Mutasi semester',
      penyesuaian_rombel: 'Penyesuaian rombel',
      akselerasi: 'Akselerasi tingkat',
      pindah_sekolah: 'Pindah sekolah',
      lulus: 'Lulus / Alumni',
      daftar_orang_tua: 'Didaftarkan keluarga',
    };
    return this.db.prepare(`
      SELECT e.school_name, e.class_name, e.academic_year, e.reason,
             e.from_class_name, e.actor_role, e.actor_name, e.promotion_batch_id, e.notes,
             e.started_at, e.ended_at, t_to.name AS teacher_name, t_from.name AS from_teacher_name
      FROM portal_child_enrollments e
      LEFT JOIN portal_teachers t_to ON t_to.id = e.teacher_id
      LEFT JOIN portal_teachers t_from ON t_from.id = e.from_teacher_id
      WHERE e.child_id = ? ORDER BY e.started_at DESC, e.id DESC
    `).all(childId).map((r) => ({
      schoolName: r.school_name || '',
      className: r.class_name || '',
      fromClassName: r.from_class_name || '',
      teacherName: r.teacher_name || '',
      fromTeacherName: r.from_teacher_name || '',
      academicYear: r.academic_year || '',
      reason: r.reason,
      reasonLabel: REASON[r.reason] || r.reason,
      actorRole: r.actor_role || '',
      actorName: r.actor_name || '',
      batchId: r.promotion_batch_id || '',
      notes: r.notes || '',
      startedAt: r.started_at,
      endedAt: r.ended_at || null,
      current: !r.ended_at,
    }));
  }

  // ------------------------------------------------------------------
  // Anak didaftarkan orang tua (tanpa kode dari sekolah).
  // ------------------------------------------------------------------
  familyOwnerId({ create = true } = {}) {
    const found = this.db.prepare('SELECT id FROM portal_teachers WHERE email = ?').get(FAMILY_OWNER_EMAIL);
    if (found) return found.id;
    if (!create) return null;
    const now = new Date().toISOString();
    const hash = `!disabled:${crypto.randomBytes(16).toString('hex')}`;
    const res = this.db.prepare(`
      INSERT INTO portal_teachers (name, email, password_hash, school_name, status, created_at, updated_at)
      VALUES ('Pendaftaran Orang Tua', ?, ?, '', 'inactive', ?, ?)
    `).run(FAMILY_OWNER_EMAIL, hash, now, now);
    return res.lastInsertRowid;
  }

  isFamilyOwned(child) {
    const owner = this.familyOwnerId({ create: false });
    return Boolean(child) && owner !== null && child.teacher_id === owner;
  }

  /** Nama sekolah yang ditampilkan: sekolah guru, atau isian orang tua. */
  schoolNameFor(child, teacher) {
    if (!child) return '';
    if (teacher && teacher.email !== FAMILY_OWNER_EMAIL && teacher.school_name) return teacher.school_name;
    return child.manual_school_name || '';
  }

  /**
   * Orang tua mengisi data anak sendiri. Kode akses dibuat otomatis
   * sehingga orang tua lain (ayah/ibu) dan sekolah bisa memakainya.
   */
  createByParent(parentId, data) {
    const name = String(data.name || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2) throw Object.assign(new Error('Nama anak minimal 2 huruf.'), { statusCode: 400 });
    const birth = String(data.birthDate || data.birth_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
      throw Object.assign(new Error('Tanggal lahir wajib diisi.'), { statusCode: 400 });
    }
    const child = this.create(this.familyOwnerId(), {
      name,
      gender: data.gender,
      class_name: String(data.className || data.class_name || '').trim() || '-',
      birth_date: birth,
      nisn: String(data.nisn || '').trim() || null,
      parent_name: data.parentName || null,
      parent_phone: data.parentPhone || null,
      entry_status: 'aktif',
      skip_enrollment: true,
    });
    this.db.prepare('UPDATE portal_children SET registered_by_parent_id = ?, manual_school_name = ? WHERE id = ?')
      .run(parentId, String(data.schoolName || data.school_name || '').trim().slice(0, 120) || null, child.id);
    this.openEnrollment(child.id, 'daftar_orang_tua');
    return this.findById(child.id);
  }

  /** Orang tua memperbarui sekolah/kelas anak yang didaftarkannya sendiri (naik kelas / pindah kelas / pindah sekolah). */
  updateByParent(childId, data) {
    const child = this.findById(childId);
    if (!child || !this.isFamilyOwned(child)) {
      throw Object.assign(new Error('Data sekolah anak ini dikelola wali kelas.'), { statusCode: 403 });
    }
    const school = data.schoolName !== undefined ? String(data.schoolName).trim().slice(0, 120) || null : child.manual_school_name;
    const cls = data.className !== undefined ? String(data.className).trim() || '-' : child.class_name;
    const academicYear = data.academicYear !== undefined ? (String(data.academicYear).trim() || null) : child.academic_year;
    const changed = school !== child.manual_school_name || cls !== child.class_name;
    const schoolChanged = school !== child.manual_school_name;
    const action = ['naik_kelas', 'pindah_kelas', 'pindah_sekolah', 'tinggal_kelas'].includes(data.action)
      ? data.action
      : (schoolChanged ? 'pindah_sekolah' : (cls !== child.class_name ? 'naik_kelas' : 'pindah_kelas'));

    this.db.prepare(`
      UPDATE portal_children
      SET manual_school_name = ?, class_name = ?,
          previous_class = CASE WHEN class_name <> ? THEN class_name ELSE previous_class END,
          academic_year = COALESCE(?, academic_year),
          updated_at = ?
      WHERE id = ?
    `).run(school, cls, cls, academicYear, new Date().toISOString(), childId);

    if (changed || data.action) {
      this.openEnrollment(childId, action, {
        fromClassName: child.class_name,
        actorRole: 'orang_tua',
        actorName: data.actorName || child.parent_name || 'Keluarga',
        notes: data.notes ? String(data.notes).trim().slice(0, 200) : null,
      });
    }
    return this.findById(childId);
  }

  /**
   * Anak dengan nama + tanggal lahir yang sama (cegah Eduventure Journey Digital ganda).
   * Hanya mengembalikan kecocokan persis, bukan pencarian bebas.
   */
  findSimilar(name, birthDate) {
    const key = nameKey(name);
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate || ''))) return [];
    return this.db.prepare(`SELECT ${SELECT} FROM portal_children WHERE birth_date = ?`)
      .all(birthDate)
      .filter((c) => nameKey(c.name) === key);
  }

  /**
   * Guru mencari anak yang sudah punya Eduventure Journey Digital (pindahan / naik kelas
   * ke wali kelas lain). Wajib salah satu: kode akses orang tua, NISN,
   * atau nama lengkap + tanggal lahir. Tidak ada pencarian nama saja.
   */
  lookupExisting({ code, nisn, name, birthDate }) {
    const found = new Map();
    if (code) {
      const c = this.findByAccessCode(code);
      if (c) found.set(c.id, { child: c, matchedBy: 'kode akses' });
    }
    const cleanNisn = String(nisn || '').replace(/\D/g, '');
    if (cleanNisn.length >= 8) {
      this.db.prepare(`SELECT ${SELECT} FROM portal_children WHERE nisn = ?`).all(cleanNisn)
        .forEach((c) => { if (!found.has(c.id)) found.set(c.id, { child: c, matchedBy: 'NISN' }); });
    }
    if (name && birthDate) {
      this.findSimilar(name, birthDate)
        .forEach((c) => { if (!found.has(c.id)) found.set(c.id, { child: c, matchedBy: 'nama dan tanggal lahir' }); });
    }
    return [...found.values()];
  }

  /**
   * Tarik anak ke kelas guru ini. Eduventure Journey Digital, cap, kode akses, dan tautan
   * orang tua tetap; riwayat sekolah lama ditutup dan baris baru dibuka.
   */
  transferToTeacher(childId, teacher, { className, academicYear = null, proof = {} }) {
    const child = this.findById(childId);
    if (!child) throw Object.assign(new Error('Data anak tidak ditemukan.'), { statusCode: 404 });
    const ok = this.lookupExisting(proof).some((m) => m.child.id === child.id);
    if (!ok) throw Object.assign(new Error('Data pencocokan tidak sesuai. Cari ulang anaknya.'), { statusCode: 403 });
    const cls = String(className || '').trim();
    if (!cls) throw Object.assign(new Error('Pilih kelas tujuan.'), { statusCode: 400 });
    const sameSchool = !this.isFamilyOwned(child)
      && this.db.prepare('SELECT school_id FROM portal_teachers WHERE id = ?').get(child.teacher_id)?.school_id === teacher.school_id
      && teacher.school_id;
    if (child.teacher_id === teacher.id && child.class_name === cls) {
      throw Object.assign(new Error(`${child.name} sudah ada di kelas ${cls}.`), { statusCode: 409 });
    }
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE portal_children
      SET teacher_id = ?, class_name = ?, previous_class = class_name, entry_status = ?,
          academic_year = COALESCE(?, academic_year), access_code_active = 1, updated_at = ?,
          school_id = ?
      WHERE id = ?
    `).run(teacher.id, cls, sameSchool ? 'aktif' : 'pindahan', academicYear, now, teacher.school_id || null, child.id);
    this.openEnrollment(child.id, sameSchool ? 'naik_kelas' : 'pindah_sekolah');
    return this.findById(child.id);
  }

  /** Cetak ulang kode akses (kode lama otomatis tidak berlaku). */
  regenerateAccessCode(id, teacherId) {
    const current = this.findByIdForTeacher(id, teacherId);
    if (!current) throw new Error('Data anak tidak ditemukan.');
    const code = this.generateAccessCode();
    this.db.prepare(
      'UPDATE portal_children SET access_code = ?, access_code_active = 1, updated_at = ? WHERE id = ?'
    ).run(code, new Date().toISOString(), id);
    return this.findById(id);
  }

  delete(id, teacherId) {
    return this.db.prepare(
      'DELETE FROM portal_children WHERE id = ? AND teacher_id = ?'
    ).run(id, teacherId);
  }

  /**
   * Menautkan anak portal ke baris `reservation_students` pada venue setelah
   * pengajuan kunjungan berhasil. Pencocokan dilakukan berdasarkan NISN bila
   * tersedia, lalu berdasarkan urutan nama.
   */
  linkVenueStudents(teacherId, reservationId, mappings) {
    const run = this.db.transaction(() => {
      const stmt = this.db.prepare(`
        UPDATE portal_children
        SET venue_student_id = ?, venue_reservation_id = ?, updated_at = ?
        WHERE id = ? AND teacher_id = ?
      `);
      for (const mapping of mappings || []) {
        stmt.run(
          mapping.venueStudentId,
          reservationId,
          new Date().toISOString(),
          mapping.childId,
          teacherId
        );
      }
    });
    run();
    return true;
  }
}

module.exports = new ChildModel();
module.exports.ChildModel = ChildModel;
module.exports.CODE_CONSONANTS = CODE_CONSONANTS;
module.exports.enrichClassFields = enrichClassFields;
module.exports.normalizeEntryStatus = normalizeEntryStatus;
module.exports.FAMILY_OWNER_EMAIL = FAMILY_OWNER_EMAIL;
