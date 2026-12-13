const { getDatabase } = require('./database');

/**
 * ClassModel - Struktur kelas sekolah berbasis TINGKAT NUMERIK + KODE ROMBEL
 * yang menyesuaikan jenjang sekolah (PAUD/TK, SD/MI, SMP/MTs, SMA/SMK/MA).
 */

const LEVEL_CONFIGS = {
  PAUD: {
    code: 'PAUD',
    label: 'PAUD / TK / KB',
    gradeColumnLabel: 'Kelompok (1–3)',
    codePlaceholder: 'A, B, 1, Bintang (opsional)',
    grades: [
      { value: 1, short: 'KB', label: '1 — Kelompok Bermain (KB)' },
      { value: 2, short: 'TK A', label: '2 — TK A (Kelompok A)' },
      { value: 3, short: 'TK B', label: '3 — TK B (Kelompok B)' },
    ],
    defaultCodes: ['A', 'B'],
    sampleCode: 'A',
  },
  SD: {
    code: 'SD',
    label: 'SD / MI',
    gradeColumnLabel: 'Tingkat (1–6)',
    codePlaceholder: 'A, B, C, 1, Unggulan',
    grades: [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, short: String(n), label: `Kelas ${n}` })),
    defaultCodes: ['A'],
    sampleCode: 'A',
  },
  SMP: {
    code: 'SMP',
    label: 'SMP / MTs',
    gradeColumnLabel: 'Tingkat (7–9)',
    codePlaceholder: 'A, B, C, 1, 2',
    grades: [7, 8, 9].map((n) => ({ value: n, short: String(n), label: `Kelas ${n}` })),
    defaultCodes: ['A'],
    sampleCode: 'A',
  },
  SMA: {
    code: 'SMA',
    label: 'SMA / SMK / MA',
    gradeColumnLabel: 'Tingkat (10–12)',
    codePlaceholder: 'A, B, IPA-1, TKJ-1',
    grades: [10, 11, 12].map((n) => ({ value: n, short: String(n), label: `Kelas ${n}` })),
    defaultCodes: ['A'],
    sampleCode: 'IPA-1',
  },
};

function normalizeEducationLevel(level) {
  const upper = String(level || 'SD').trim().toUpperCase();
  if (upper.includes('PAUD') || upper.includes('TK') || upper.includes('KB') || upper.includes('RA')) return 'PAUD';
  if (upper.includes('SMP') || upper.includes('MTS')) return 'SMP';
  if (upper.includes('SMA') || upper.includes('SMK') || upper.includes('MA')) return 'SMA';
  return 'SD';
}

function getLevelConfig(educationLevel) {
  return LEVEL_CONFIGS[normalizeEducationLevel(educationLevel)] || LEVEL_CONFIGS.SD;
}

function gradeShortLabel(gradeLevel, educationLevel) {
  const level = normalizeEducationLevel(educationLevel);
  const num = parseInt(gradeLevel, 10);
  if (!Number.isFinite(num)) return '';
  if (level === 'PAUD') {
    const found = LEVEL_CONFIGS.PAUD.grades.find((g) => g.value === num);
    return found ? found.short : `Kelompok ${num}`;
  }
  return String(num);
}

function formatClassName(gradeLevel, classCode, educationLevel) {
  const level = normalizeEducationLevel(educationLevel);
  const num = parseInt(gradeLevel, 10);
  const code = String(classCode || '').trim().toUpperCase();
  if (!Number.isFinite(num)) return code;

  if (level === 'PAUD') {
    const prefix = gradeShortLabel(num, 'PAUD');
    if (!code) return prefix;
    return /^[A-Z0-9]{1,2}$/.test(code) ? `${prefix}-${code}` : `${prefix} ${code}`;
  }

  if (!code) return String(num);
  return /^[A-Z0-9]{1,3}$/.test(code) ? `${num}${code}` : `${num} ${code}`;
}

function parseClassParts(rawName, educationLevel = 'SD') {
  const name = String(rawName || '').trim();
  const level = normalizeEducationLevel(educationLevel);
  if (!name) return { name: '', gradeLevel: null, classCode: null };

  // Tangani nama PAUD/TK ("KB", "KB-A", "TK A", "TK-A1", "TK B2", "Kelompok A", "Kelompok B")
  const paudMatch = name.match(/^(?:KELOMPOK\s*BERMAIN|PLAYGROUP|PG|KB)\s*[- ]*\s*(.*)$/i);
  if (paudMatch) {
    return {
      name,
      gradeLevel: 1,
      classCode: String(paudMatch[1] || '').trim().toUpperCase() || null,
    };
  }
  const tkMatch = name.match(/^(?:TK\s*[- ]*|TKA|TKB|KELOMPOK\s*[- ]*)([AB]|1|2|3)\s*[- ]*\s*(.*)$/i);
  if (tkMatch || (level === 'PAUD' && /^(?:KELAS\s*)?([AB])\s*[- ]*(.*)$/i.test(name))) {
    const m = tkMatch || name.match(/^(?:KELAS\s*)?([AB])\s*[- ]*(.*)$/i);
    const key = String(m[1] || '').toUpperCase();
    const rest = String(m[2] || '').trim().toUpperCase();
    const gradeLevel = key === 'A' || key === '2' ? 2 : key === 'B' || key === '3' ? 3 : 1;
    return { name, gradeLevel, classCode: rest || null };
  }

  // Tangani tingkat numerik di awal ("4A", "10 IPA-1", "7-B", "Kelas 5B", "12")
  const numMatch = name.match(/^(?:KELAS\s*)?(\d{1,2})\s*[- ]*\s*(.*)$/i);
  if (numMatch) {
    const gradeLevel = parseInt(numMatch[1], 10);
    const classCode = String(numMatch[2] || '').trim().toUpperCase() || null;
    return { name, gradeLevel, classCode };
  }

  return { name, gradeLevel: null, classCode: name.toUpperCase() };
}

/**
 * Kunci pembanding nama kelas: "Kelas 5 A", "5-a", "5A" -> "5A".
 * Dipakai agar guru tidak perlu menulis nama kelas persis sama.
 */
function classKey(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/^\s*KELAS\s*/, '')
    .replace(/[\s\-_.\/]+/g, '');
}

/** Cari nama kelas resmi dari daftar kelas berdasarkan tulisan guru. */
function matchClassName(input, classNames = []) {
  const key = classKey(input);
  if (!key) return null;
  return classNames.find((name) => classKey(name) === key) || null;
}

class ClassModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  getSchoolLevel(schoolId) {
    if (!schoolId) return 'SD';
    const row = this.db.prepare('SELECT education_level FROM portal_schools WHERE id = ?').get(schoolId);
    return normalizeEducationLevel(row ? row.education_level : 'SD');
  }

  shapeRow(row, educationLevel) {
    if (!row) return null;
    const parsed = parseClassParts(row.name, educationLevel);
    const gradeLevel = row.grade_level !== null && row.grade_level !== undefined
      ? Number(row.grade_level)
      : parsed.gradeLevel;
    const classCode = row.class_code !== null && row.class_code !== undefined
      ? (row.class_code || null)
      : parsed.classCode;
    return {
      id: row.id,
      school_id: row.school_id,
      schoolId: row.school_id,
      name: row.name,
      gradeLevel: Number.isFinite(gradeLevel) ? gradeLevel : null,
      gradeLabel: Number.isFinite(gradeLevel) ? gradeShortLabel(gradeLevel, educationLevel) : '-',
      classCode: classCode || '',
      academicYear: row.academic_year || null,
      capacity: row.capacity !== null && row.capacity !== undefined ? Number(row.capacity) : null,
      homeroomTeacherId: row.homeroom_teacher_id || null,
      created_at: row.created_at,
    };
  }

  homeroomTeachers(schoolId, className) {
    if (!schoolId || !className) return [];
    return this.db.prepare(`
      SELECT id, name, email, assigned_class
      FROM portal_teachers
      WHERE school_id = ? AND status = 'active' AND LOWER(assigned_class) = LOWER(?)
      ORDER BY id ASC
    `).all(schoolId, String(className).trim());
  }

  listBySchool(schoolId) {
    if (!schoolId) return [];
    const educationLevel = this.getSchoolLevel(schoolId);
    const rows = this.db.prepare(`
      SELECT id, school_id, name, grade_level, class_code, academic_year, capacity, homeroom_teacher_id, created_at
      FROM portal_classes
      WHERE school_id = ?
    `).all(schoolId);

    const teachers = this.db.prepare(`
      SELECT id, name, assigned_class FROM portal_teachers WHERE school_id = ? AND status = 'active'
    `).all(schoolId);

    return rows
      .map((row) => {
        const shaped = this.shapeRow(row, educationLevel);
        const homeroomList = teachers.filter(
          (t) => (shaped.homeroomTeacherId && Number(t.id) === Number(shaped.homeroomTeacherId))
            || (t.assigned_class && String(t.assigned_class).toLowerCase() === String(row.name).toLowerCase())
        );
        return {
          ...shaped,
          homeroomTeachers: homeroomList.map((t) => ({ id: t.id, name: t.name })),
          homeroomTeacherName: homeroomList.map((t) => t.name).join(', '),
        };
      })
      .sort((a, b) => {
        const ga = a.gradeLevel ?? 999;
        const gb = b.gradeLevel ?? 999;
        if (ga !== gb) return ga - gb;
        const ca = String(a.classCode || a.name || '');
        const cb = String(b.classCode || b.name || '');
        return ca.localeCompare(cb, 'id', { numeric: true });
      });
  }

  findByName(schoolId, name) {
    const normalized = String(name || '').trim();
    if (!schoolId || !normalized) return null;
    return this.db.prepare(
      'SELECT * FROM portal_classes WHERE school_id = ? AND LOWER(name) = LOWER(?)'
    ).get(schoolId, normalized) || null;
  }

  findById(id) {
    return this.db.prepare('SELECT * FROM portal_classes WHERE id = ?').get(id) || null;
  }

  create(schoolId, input, createdBy = null) {
    if (!schoolId) throw new Error('Sekolah belum terhubung.');
    const educationLevel = this.getSchoolLevel(schoolId);

    let normalized = '';
    let gradeLevel = null;
    let classCode = null;
    let academicYear = null;
    let capacity = null;

    if (input && typeof input === 'object') {
      const rawGrade = input.gradeLevel ?? input.grade_level;
      const rawCode = input.classCode ?? input.class_code ?? '';
      academicYear = String(input.academicYear || input.academic_year || '').trim() || null;
      const capNum = parseInt(input.capacity, 10);
      if (Number.isFinite(capNum) && capNum > 0 && capNum <= 200) capacity = capNum;

      if (rawGrade !== undefined && rawGrade !== null && String(rawGrade).trim() !== '') {
        gradeLevel = parseInt(rawGrade, 10);
        if (!Number.isFinite(gradeLevel) || gradeLevel < 1 || gradeLevel > 12) {
          throw new Error('Tingkat kelas numerik tidak valid.');
        }
        classCode = String(rawCode || '').trim().toUpperCase() || null;
        normalized = String(input.name || '').trim() || formatClassName(gradeLevel, classCode, educationLevel);
      } else {
        normalized = String(input.name || '').trim();
        const parsed = parseClassParts(normalized, educationLevel);
        gradeLevel = parsed.gradeLevel;
        classCode = classCode || parsed.classCode;
      }
    } else {
      normalized = String(input || '').trim();
      const parsed = parseClassParts(normalized, educationLevel);
      gradeLevel = parsed.gradeLevel;
      classCode = parsed.classCode;
    }

    if (normalized.length < 1) throw new Error('Nama atau tingkat kelas wajib diisi.');
    if (normalized.length > 24) throw new Error('Nama kelas maksimal 24 karakter.');
    if (this.findByName(schoolId, normalized)) throw new Error('Kelas tersebut sudah ada.');

    const now = new Date().toISOString();
    const inserted = this.db.prepare(`
      INSERT INTO portal_classes (school_id, name, grade_level, class_code, academic_year, capacity, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(schoolId, normalized, gradeLevel, classCode, academicYear, capacity, now);

    const row = this.findById(inserted.lastInsertRowid);
    return { ...this.shapeRow(row, educationLevel), createdBy };
  }

  /** Membuat paket kelas awal sesuai jenjang sekolah (PAUD/TK, SD, SMP, SMA). */
  seedDefaults(schoolId, academicYear = null) {
    if (!schoolId) throw new Error('Sekolah belum terhubung.');
    const educationLevel = this.getSchoolLevel(schoolId);
    const cfg = getLevelConfig(educationLevel);
    const created = [];
    for (const grade of cfg.grades) {
      for (const code of cfg.defaultCodes) {
        const className = formatClassName(grade.value, code, educationLevel);
        if (!this.findByName(schoolId, className)) {
          created.push(this.create(schoolId, {
            gradeLevel: grade.value,
            classCode: code,
            name: className,
            academicYear,
          }));
        }
      }
    }
    return created;
  }

  nextGradeSuggestion(classRow, educationLevel) {
    const cfg = getLevelConfig(educationLevel);
    const parsed = parseClassParts(classRow.name, educationLevel);
    const currentGrade = classRow.gradeLevel ?? parsed.gradeLevel;
    const currentCode = (classRow.classCode ?? parsed.classCode ?? '').toUpperCase();
    if (!Number.isFinite(currentGrade)) {
      return { action: 'manual', nextGrade: null, suggestedName: '' };
    }
    const maxGrade = cfg.grades[cfg.grades.length - 1].value;
    if (currentGrade >= maxGrade) {
      return { action: 'graduate', nextGrade: null, suggestedName: 'Lulus / Alumni' };
    }
    const nextGrade = currentGrade + 1;
    return {
      action: 'promote',
      nextGrade,
      suggestedName: formatClassName(nextGrade, currentCode, educationLevel),
    };
  }

  /** Berapa anak aktif yang memakai kelas ini (di seluruh sekolah). */
  countChildren(schoolId, name) {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS total
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE COALESCE(c.school_id, t.school_id) = ?
        AND LOWER(c.class_name) = LOWER(?)
        AND COALESCE(c.entry_status, 'aktif') <> 'lulus'
    `).get(schoolId, String(name || '').trim());
    return row ? row.total : 0;
  }

  remove(id, schoolId) {
    const row = this.findById(id);
    if (!row || Number(row.school_id) !== Number(schoolId)) {
      const error = new Error('Kelas tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }

    const used = this.countChildren(schoolId, row.name);
    if (used > 0) {
      const error = new Error(`Kelas ${row.name} masih dipakai ${used} anak aktif. Pindahkan atau naikkan kelas anak terlebih dahulu.`);
      error.statusCode = 409;
      throw error;
    }

    this.db.prepare('DELETE FROM portal_classes WHERE id = ?').run(id);
    return true;
  }

  // =========================================================================
  // KURIKULUM, MATA PELAJARAN, ATURAN PREDIKAT & RAPORT MATA PELAJARAN
  // =========================================================================

  _httpError(message, statusCode = 400) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
  }

}

const instance = new ClassModel();

module.exports = instance;
module.exports.ClassModel = ClassModel;
module.exports.LEVEL_CONFIGS = LEVEL_CONFIGS;
module.exports.normalizeEducationLevel = normalizeEducationLevel;
module.exports.getLevelConfig = getLevelConfig;
module.exports.formatClassName = formatClassName;
module.exports.parseClassParts = parseClassParts;
module.exports.classKey = classKey;
module.exports.matchClassName = matchClassName;
