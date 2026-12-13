const childModel = require('../models/child.model');
const classModel = require('../models/class.model');
const excel = require('../services/excel.service');
const venue = require('../services/venue_client');
const { todayJakarta } = require('../models/venue.model');
const { enrichClassFields } = require('../models/child.model');
const { getLevelConfig, formatClassName, matchClassName } = require('../models/class.model');
const teacherModel = require('../models/teacher.model');
const passportService = require('../services/passport.service');

/**
 * ChildrenController - Akun anak (dibuat guru) + impor/ekspor Excel.
 *
 * Guru dapat:
 *   - menambah anak satu per satu,
 *   - mengimpor daftar kelas dari .xlsx,
 *   - mengekspor daftar + KODE AKSES orang tua untuk dibagikan,
 *   - mengunduh template resmi,
 *   - mencetak ulang kode akses bila bocor.
 */

function fileSafeName(text) {
  return String(text || 'sekolah').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Kelas hanya dibuat kepala sekolah; guru memilih dari daftar. */
function ensureClassForTeacher(teacher, className) {
  if (!teacher.school_id) return true; // data lama tanpa sekolah: izinkan
  const normalized = String(className || '').trim();
  if (!normalized) return false;
  return Boolean(classModel.findByName(teacher.school_id, normalized));
}

const CLASS_MESSAGE = 'Kelas hanya dapat ditambahkan oleh kepala sekolah. Pilih kelas yang sudah dibuat.';

function resolveClassInput(teacher, body = {}) {
  if (body.class_name || body.className) return String(body.class_name || body.className).trim();
  const gradeLevel = body.grade_level ?? body.gradeLevel;
  const classCode = body.class_code ?? body.classCode ?? '';
  if (gradeLevel !== undefined && gradeLevel !== null && String(gradeLevel).trim() !== '') {
    const level = teacher.school_id ? classModel.getSchoolLevel(teacher.school_id) : (teacher.education_level || 'SD');
    return formatClassName(gradeLevel, classCode, level);
  }
  return '';
}

/** Nama kelas yang boleh dipakai guru (kelas yang ditugaskan, atau semua kelas sekolah). */
function teacherClassNames(teacher) {
  if (!teacher.school_id) return [];
  const rows = classModel.listBySchool(teacher.school_id);
  const assigned = teacher.assigned_class || null;
  const scoped = assigned ? rows.filter((r) => r.name.toLowerCase() === assigned.toLowerCase()) : rows;
  return scoped.map((r) => r.name);
}

/** GET /api/v1/children/classes */
function classes(req, res, next) {
  try {
    const schoolId = req.teacher.school_id;
    const educationLevel = schoolId ? classModel.getSchoolLevel(schoolId) : (req.teacher.education_level || 'SD');
    const levelConfig = getLevelConfig(educationLevel);
    const rows = schoolId ? classModel.listBySchool(schoolId) : [];
    const assigned = req.teacher.assigned_class || null;
    const scopedRows = assigned
      ? rows.filter((r) => r.name.toLowerCase() === assigned.toLowerCase())
      : rows;
    res.json({
      success: true,
      data: {
        classes: scopedRows.map((row) => ({
          ...row,
          studentCount: classModel.countChildren(schoolId, row.name),
          suggestion: classModel.nextGradeSuggestion(row, educationLevel),
        })),
        allSchoolClasses: rows.map((row) => ({
          ...row,
          studentCount: classModel.countChildren(schoolId, row.name),
          suggestion: classModel.nextGradeSuggestion(row, educationLevel),
        })),
        assignedClass: assigned,
        educationLevel,
        levelConfig,
        managedBy: 'kepala sekolah',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/children/classes */
function createClass(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Akun belum terhubung ke sekolah.' });
    }
    const created = classModel.create(req.teacher.school_id, req.body || {});
    const educationLevel = classModel.getSchoolLevel(req.teacher.school_id);
    res.status(201).json({
      success: true,
      data: {
        class: {
          ...created,
          studentCount: 0,
          suggestion: classModel.nextGradeSuggestion(created, educationLevel),
        },
        message: `Kelas ${created.name} berhasil ditambahkan.`,
      },
    });
  } catch (err) {
    if (/wajib|sudah ada|maksimal|tidak valid|terhubung/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_CLASS', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/children/classes/seed */
function seedClasses(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Akun belum terhubung ke sekolah.' });
    }
    const created = classModel.seedDefaults(req.teacher.school_id, (req.body || {}).academic_year);
    const educationLevel = classModel.getSchoolLevel(req.teacher.school_id);
    res.status(201).json({
      success: true,
      data: {
        createdCount: created.length,
        educationLevel,
        message: created.length > 0
          ? `${created.length} kelas standar jenjang ${getLevelConfig(educationLevel).label} berhasil dibuat otomatis.`
          : 'Seluruh kelas standar jenjang ini sudah tersedia.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** DELETE /api/v1/children/classes/:classId */
function removeClass(req, res, next) {
  try {
    if (!req.teacher.school_id) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Akun belum terhubung ke sekolah.' });
    }
    classModel.remove(parseInt(req.params.classId, 10), req.teacher.school_id);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'CLASS_ERROR', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/children/promote-preview */
function promotePreview(req, res, next) {
  try {
    const body = req.body || {};
    const fromClassName = String(body.from_class_name || body.fromClassName || '').trim();
    let toClassName = String(body.to_class_name || body.toClassName || '').trim();
    const graduate = Boolean(body.graduate);
    if (!graduate && !toClassName && (body.to_grade_level || body.toGradeLevel)) {
      const level = req.teacher.school_id ? classModel.getSchoolLevel(req.teacher.school_id) : (req.teacher.education_level || 'SD');
      toClassName = formatClassName(body.to_grade_level || body.toGradeLevel, body.to_class_code || body.toClassCode || '', level);
    }
    const result = childModel.previewPromotion({
      teacherId: req.teacher.id,
      schoolId: req.teacher.school_id,
      fromClassName,
      toClassName,
      childIds: body.child_ids || body.childIds || null,
      decisions: body.decisions || null,
      graduate,
      academicYear: body.academic_year || body.academicYear || null,
    });
    return res.json({ success: true, data: result });
  } catch (err) {
    if (/wajib|berbeda|Tidak ada|minimal|belum/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'PROMOTE_INVALID', message: err.message });
    }
    return next(err);
  }
}

/** POST /api/v1/children/promote */
function promote(req, res, next) {
  try {
    const body = req.body || {};
    const fromClassName = String(body.from_class_name || body.fromClassName || '').trim();
    let toClassName = String(body.to_class_name || body.toClassName || '').trim();
    const graduate = Boolean(body.graduate);
    const autoCreate = body.auto_create_target !== false;

    if (!graduate && !toClassName && (body.to_grade_level || body.toGradeLevel)) {
      const level = req.teacher.school_id ? classModel.getSchoolLevel(req.teacher.school_id) : (req.teacher.education_level || 'SD');
      toClassName = formatClassName(body.to_grade_level || body.toGradeLevel, body.to_class_code || body.toClassCode || '', level);
    }

    if (!graduate && req.teacher.school_id && toClassName && !classModel.findByName(req.teacher.school_id, toClassName)) {
      if (autoCreate) {
        classModel.create(req.teacher.school_id, {
          name: toClassName,
          gradeLevel: body.to_grade_level ?? body.toGradeLevel,
          classCode: body.to_class_code ?? body.toClassCode,
          academicYear: body.academic_year || body.academicYear,
        });
      } else {
        return res.status(400).json({ success: false, code: 'CLASS_NOT_FOUND', message: `Kelas tujuan ${toClassName} belum ada.` });
      }
    }

    const result = childModel.promoteBatch({
      teacherId: req.teacher.id,
      schoolId: req.teacher.school_id,
      fromClassName,
      toClassName,
      childIds: body.child_ids || body.childIds || null,
      decisions: body.decisions || null,
      graduate,
      autoCreateTarget: autoCreate,
      academicYear: body.academic_year || body.academicYear || null,
      actorRole: 'guru',
      actorName: req.teacher.name || 'Wali Kelas',
    });

    const parts = [];
    if (result.promotedCount) parts.push(`${result.promotedCount} naik kelas`);
    if (result.retainedCount) parts.push(`${result.retainedCount} tinggal kelas`);
    if (result.graduatedCount) parts.push(`${result.graduatedCount} lulus`);

    return res.json({
      success: true,
      data: {
        ...result,
        message: `Kenaikan kelas ${result.fromClassName} diproses (${parts.join(', ') || `${result.count} siswa`}). Kode akses orang tua tetap berlaku.`,
      },
    });
  } catch (err) {
    if (/wajib|berbeda|Tidak ada|minimal|belum/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'PROMOTE_INVALID', message: err.message });
    }
    return next(err);
  }
}

/** POST /api/v1/children/transfer-class */
function transferClass(req, res, next) {
  try {
    const body = req.body || {};
    const result = childModel.transferClass({
      schoolId: req.teacher.school_id,
      teacherId: req.teacher.id,
      childIds: body.child_ids || body.childIds || (body.childId ? [body.childId] : []),
      toClassName: body.to_class_name || body.toClassName,
      toTeacherId: body.to_teacher_id || body.toTeacherId || null,
      reason: body.reason || 'pindah_kelas',
      notes: body.notes || null,
      academicYear: body.academic_year || body.academicYear || null,
      autoCreateTarget: body.auto_create_target !== false,
      actorRole: 'guru',
      actorName: req.teacher.name || 'Wali Kelas',
    });
    return res.json({
      success: true,
      data: {
        ...result,
        message: `${result.count} siswa dipindahkan ke kelas ${result.toClassName}${result.toTeacherName ? ` (Wali Kelas: ${result.toTeacherName})` : ''}.`,
      },
    });
  } catch (err) {
    if (err.statusCode || /wajib|minimal|sudah berada|tidak ditemukan|Alumni/i.test(err.message)) {
      return res.status(err.statusCode || 400).json({ success: false, code: 'TRANSFER_INVALID', message: err.message });
    }
    return next(err);
  }
}

/** GET /api/v1/children/:childId/history */
function history(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        child: {
          id: req.child.id,
          name: req.child.name,
          className: req.child.class_name,
          previousClass: req.child.previous_class || '',
          academicYear: req.child.academic_year || '',
        },
        history: childModel.enrollmentHistory(req.child.id),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/children */
function list(req, res, next) {
  try {
    const today = todayJakarta();
    const educationLevel = req.teacher.school_id
      ? classModel.getSchoolLevel(req.teacher.school_id)
      : (req.teacher.education_level || 'SD');
    const children = childModel.listByTeacher(req.teacher.id, {
      search: req.query.search,
      className: req.query.class_name,
      entryStatus: req.query.entry_status,
      educationLevel,
      today,
    });

    res.json({
      success: true,
      data: {
        children,
        classes: childModel.classSummary(req.teacher.id, educationLevel),
        educationLevel,
        levelConfig: getLevelConfig(educationLevel),
        today,
        totals: {
          total: children.length,
          activeCount: children.filter((c) => c.entryStatus !== 'lulus').length,
          newCount: children.filter((c) => c.entryStatus === 'baru' || c.entryStatus === 'pindahan').length,
          withCode: children.filter((child) => child.accessCode).length,
          loggedToday: children.filter((child) => child.hasLogToday).length,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/children */
function create(req, res, next) {
  try {
    const body = req.body || {};
    let className = resolveClassInput(req.teacher, body);
    if (req.teacher.assigned_class) {
      if (className && className.toLowerCase() !== req.teacher.assigned_class.toLowerCase()) {
        return res.status(403).json({
          success: false,
          code: 'CLASS_FORBIDDEN',
          message: `Anda ditugaskan Kepala Sekolah sebagai wali kelas ${req.teacher.assigned_class}. Tambah anak hanya untuk kelas tersebut.`,
        });
      }
      className = req.teacher.assigned_class;
    }
    if (!ensureClassForTeacher(req.teacher, className)) {
      return res.status(400).json({ success: false, code: 'CLASS_NOT_FOUND', message: CLASS_MESSAGE });
    }
    const educationLevel = req.teacher.school_id ? classModel.getSchoolLevel(req.teacher.school_id) : (req.teacher.education_level || 'SD');
    // Cegah Eduventure Journey Digital ganda: anak dengan nama + tanggal lahir sama sudah ada.
    const birth = body.birth_date || body.birthDate;
    if (birth && !body.force) {
      const similar = childModel.findSimilar(body.name, birth);
      if (similar.length) {
        return res.status(409).json({
          success: false,
          code: 'CHILD_ALREADY_EXISTS',
          message: `${similar[0].name} dengan tanggal lahir yang sama sudah memiliki Eduventure Journey Digital. Gunakan "Cari anak terdaftar" untuk menariknya ke kelas Anda.`,
          data: { matches: similar.map((c) => lookupShape(c, 'nama dan tanggal lahir', req.teacher)) },
        });
      }
    }
    const child = childModel.create(req.teacher.id, { ...body, class_name: className });
    res.status(201).json({ success: true, data: { child: shapeChild(child, educationLevel) } });
  } catch (err) {
    if (/wajib|sudah dipakai/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_CHILD', message: err.message });
    }
    next(err);
  }
}

/** PUT /api/v1/children/:childId */
function update(req, res, next) {
  try {
    const body = req.body || {};
    const resolvedClass = resolveClassInput(req.teacher, body);
    if (req.teacher.assigned_class && resolvedClass && resolvedClass.toLowerCase() !== req.teacher.assigned_class.toLowerCase()) {
      return res.status(403).json({
        success: false,
        code: 'CLASS_FORBIDDEN',
        message: `Kelas ampuan Anda (${req.teacher.assigned_class}) ditetapkan oleh Kepala Sekolah.`,
      });
    }
    if (resolvedClass && !ensureClassForTeacher(req.teacher, resolvedClass)) {
      return res.status(400).json({ success: false, code: 'CLASS_NOT_FOUND', message: CLASS_MESSAGE });
    }
    const educationLevel = req.teacher.school_id ? classModel.getSchoolLevel(req.teacher.school_id) : (req.teacher.education_level || 'SD');
    const child = childModel.update(req.child.id, req.teacher.id, resolvedClass ? { ...body, class_name: resolvedClass } : body);
    res.json({ success: true, data: { child: shapeChild(child, educationLevel) } });
  } catch (err) {
    if (/tidak ditemukan|sudah dipakai/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_CHILD', message: err.message });
    }
    next(err);
  }
}

/** DELETE /api/v1/children/:childId */
function remove(req, res, next) {
  try {
    childModel.delete(req.child.id, req.teacher.id);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/children/:childId/regenerate-code */
function regenerateCode(req, res, next) {
  try {
    const child = childModel.regenerateAccessCode(req.child.id, req.teacher.id);
    res.json({
      success: true,
      data: {
        child: shapeChild(child),
        message: 'Kode akses baru dibuat. Kode lama tidak berlaku lagi.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/children/export.xlsx */
async function exportXlsx(req, res, next) {
  try {
    const educationLevel = req.teacher.school_id
      ? classModel.getSchoolLevel(req.teacher.school_id)
      : (req.teacher.education_level || 'SD');
    const children = childModel.listByTeacher(req.teacher.id, { today: todayJakarta(), educationLevel });
    const buffer = await excel.buildChildrenWorkbook(children, {
      teacherName: req.teacher.name,
      schoolName: req.teacher.school_name,
      educationLevel,
      venueName: venue.describe().name,
    });

    const filename = `Data-Anak-${fileSafeName(req.teacher.school_name)}-${todayJakarta()}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/children/template.xlsx */
async function templateXlsx(req, res, next) {
  try {
    const educationLevel = req.teacher.school_id
      ? classModel.getSchoolLevel(req.teacher.school_id)
      : (req.teacher.education_level || 'SD');
    const buffer = await excel.buildTemplateWorkbook({
      educationLevel,
      schoolName: req.teacher.school_name,
      classNames: teacherClassNames(req.teacher),
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="Template-Impor-Anak.xlsx"');
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/children/import (multipart field: file) */
async function importXlsx(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        code: 'FILE_REQUIRED',
        message: 'Pilih berkas .xlsx terlebih dahulu.',
      });
    }

    const educationLevel = req.teacher.school_id
      ? classModel.getSchoolLevel(req.teacher.school_id)
      : (req.teacher.education_level || 'SD');
    const rows = await excel.parseChildrenWorkbook(req.file.buffer, { educationLevel });

    if (req.teacher.school_id) {
      // Kelas ditulis bebas ("5a", "Kelas 5 A", "5-A") lalu dicocokkan ke kelas resmi.
      const allowed = teacherClassNames(req.teacher);
      const allSchool = classModel.listBySchool(req.teacher.school_id).map((r) => r.name);
      const emptyRows = [];
      const unknown = new Map();
      rows.forEach((row) => {
        const typed = String(row.class_name || '').trim();
        if (!typed) {
          if (allowed.length === 1) row.class_name = allowed[0];
          else emptyRows.push(row.rowNumber);
          return;
        }
        const match = matchClassName(typed, allowed.length ? allowed : allSchool);
        if (match) row.class_name = match;
        else unknown.set(typed, [...(unknown.get(typed) || []), row.rowNumber]);
      });
      const available = (allowed.length ? allowed : allSchool).join(', ') || 'belum ada';
      if (emptyRows.length > 0 || unknown.size > 0) {
        const parts = [];
        if (emptyRows.length > 0) parts.push(`Kolom Kelas masih kosong di baris ${emptyRows.slice(0, 10).join(', ')}${emptyRows.length > 10 ? ', ...' : ''}.`);
        unknown.forEach((lines, typed) => parts.push(`Kelas "${typed}" tidak dikenal (baris ${lines.slice(0, 5).join(', ')}${lines.length > 5 ? ', ...' : ''}).`));
        return res.status(400).json({
          success: false,
          code: 'CLASS_NOT_FOUND',
          message: `${parts.join(' ')} Kelas yang tersedia: ${available}.`,
        });
      }
    } else {
      rows.forEach((row) => { if (!row.class_name) row.class_name = 'Kelas A'; });
    }

    const inserted = childModel.batchCreate(req.teacher.id, rows);

    res.status(201).json({
      success: true,
      data: {
        imported: inserted.length,
        skipped: rows.length - inserted.length,
        children: inserted.map((c) => shapeChild(c, educationLevel)),
        message: `${inserted.length} akun anak berhasil dibuat beserta kode akses orang tua.`,
      },
    });
  } catch (err) {
    if (/tidak dapat dibaca|tidak ada baris|format/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_FILE', message: err.message });
    }
    next(err);
  }
}

function shapeChild(child, educationLevel = 'SD') {
  const cls = enrichClassFields(child.class_name, educationLevel);
  return {
    id: child.id,
    name: child.name,
    gender: child.gender,
    className: child.class_name,
    gradeLevel: cls.gradeLevel,
    gradeLabel: cls.gradeLabel,
    classCode: cls.classCode,
    entryStatus: child.entry_status || 'aktif',
    academicYear: child.academic_year || null,
    previousClass: child.previous_class || null,
    nisn: child.nisn,
    birthDate: child.birth_date,
    parentName: child.parent_name,
    parentPhone: child.parent_phone,
    accessCode: child.access_code,
    accessCodeActive: Boolean(child.access_code_active),
    venueStudentId: child.venue_student_id,
    venueReservationId: child.venue_reservation_id,
    notes: child.notes,
    createdAt: child.created_at,
    updatedAt: child.updated_at,
  };
}

/** Ringkasan aman untuk hasil pencarian guru (tanpa kode akses). */
function lookupShape(child, matchedBy, teacher) {
  const owner = teacherModel.findById(child.teacher_id);
  const familyOwned = childModel.isFamilyOwned(child);
  const stats = (() => {
    try {
      const book = passportService.passportBook(child, { audience: 'public' });
      return { trips: book.stats.trips, schoolVisits: book.stats.schoolVisits, stars: book.stats.stars };
    } catch (err) {
      return { trips: 0, schoolVisits: 0, stars: 0 };
    }
  })();
  return {
    id: child.id,
    name: child.name,
    gender: child.gender,
    birthDate: child.birth_date || '',
    schoolName: childModel.schoolNameFor(child, owner) || (familyOwned ? 'Didaftarkan orang tua' : ''),
    className: child.class_name && child.class_name !== '-' ? child.class_name : '',
    entryStatus: child.entry_status || 'aktif',
    inMyClass: child.teacher_id === teacher.id,
    familyOwned,
    matchedBy,
    passport: stats,
    history: childModel.enrollmentHistory(child.id).slice(0, 4),
  };
}

/**
 * POST /api/v1/children/lookup { code?, nisn?, name?, birthDate? }
 * Cari anak yang sudah punya Eduventure Journey Digital (pindahan sekolah, naik kelas ke wali
 * kelas lain, atau didaftarkan orang tua) agar tidak dibuat ganda.
 */
function lookup(req, res, next) {
  try {
    const body = req.body || {};
    const proof = {
      code: String(body.code || '').trim(),
      nisn: String(body.nisn || '').trim(),
      name: String(body.name || '').trim(),
      birthDate: String(body.birthDate || body.birth_date || '').trim(),
    };
    if (!proof.code && proof.nisn.replace(/\D/g, '').length < 8 && !(proof.name && proof.birthDate)) {
      return res.status(400).json({
        success: false,
        code: 'LOOKUP_INVALID',
        message: 'Isi kode akses orang tua, NISN, atau nama lengkap beserta tanggal lahir.',
      });
    }
    const matches = childModel.lookupExisting(proof).map((m) => lookupShape(m.child, m.matchedBy, req.teacher));
    return res.json({ success: true, data: { matches } });
  } catch (err) {
    return next(err);
  }
}

/** POST /api/v1/children/:childId/claim { className, proof } - tarik ke kelas saya. */
function claim(req, res, next) {
  try {
    const body = req.body || {};
    let className = resolveClassInput(req.teacher, body);
    if (req.teacher.assigned_class) className = req.teacher.assigned_class;
    if (!className || !ensureClassForTeacher(req.teacher, className)) {
      return res.status(400).json({ success: false, code: 'CLASS_NOT_FOUND', message: CLASS_MESSAGE });
    }
    const child = childModel.transferToTeacher(parseInt(req.params.childId, 10), req.teacher, {
      className,
      academicYear: body.academicYear || body.academic_year || null,
      proof: body.proof || {},
    });
    const educationLevel = req.teacher.school_id ? classModel.getSchoolLevel(req.teacher.school_id) : (req.teacher.education_level || 'SD');
    return res.json({
      success: true,
      data: {
        child: shapeChild(child, educationLevel),
        message: `${child.name} masuk ke kelas ${child.class_name}. Lembar Eduventure, cap, dan kode akses orang tua tetap sama.`,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'CLAIM_INVALID', message: err.message });
    return next(err);
  }
}

module.exports = {
  lookup,
  claim,
  classes,
  createClass,
  seedClasses,
  removeClass,
  promotePreview,
  promote,
  transferClass,
  history,
  list,
  create,
  update,
  remove,
  regenerateCode,
  exportXlsx,
  templateXlsx,
  importXlsx,
  shapeChild,
};
