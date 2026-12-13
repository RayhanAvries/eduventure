const { getDatabase } = require('../models/database');
const authService = require('../services/auth.service');
const headmasterModel = require('../models/headmaster.model');
const teacherModel = require('../models/teacher.model');
const schoolModel = require('../models/school.model');
const classModel = require('../models/class.model');
const { getLevelConfig, formatClassName } = require('../models/class.model');
const schoolVisitModel = require('../models/school-visit.model');

/**
 * HeadmasterController - Dashboard KEPALA SEKOLAH.
 *
 * Kepala sekolah mendaftarkan sekolah (kode akses HM-XXXXX), lalu masuk ke
 * /kepala-sekolah untuk mengisi nama, NIP, dan tanda tangan. Data berlaku untuk
 * seluruh sekolah.
 */

function publicHeadmaster(headmaster) {
  return {
    id: headmaster.id,
    schoolId: headmaster.school_id,
    code: headmaster.access_code,
    name: headmaster.name,
    email: headmaster.email || null,
    nip: headmaster.nip,
    hasSignature: Boolean(headmaster.signature),
    // Hanya dikirim ke kepala sekolah itu sendiri (sesi /kepala-sekolah).
    signature: headmaster.signature || null,
    updatedAt: headmaster.updated_at,
  };
}

function publicSchoolOf(headmaster) {
  if (!headmaster) return {};

  if (headmaster.school_id) {
    const school = schoolModel.findById(headmaster.school_id);
    if (school) {
      const license = schoolModel.toPublicSchool(school);
      return {
        schoolId: school.id,
        schoolName: school.name,
        city: school.city,
        schoolAddress: school.address,
        educationLevel: school.education_level,
        accessCode: school.access_code,
        license,
      };
    }
  }

  if (headmaster.teacher_id) {
    const teacher = teacherModel.findById(headmaster.teacher_id);
    if (teacher) {
      return {
        schoolId: teacher.school_id,
        schoolName: teacher.school_name,
        city: teacher.city,
        schoolAddress: teacher.school_address,
        educationLevel: teacher.education_level,
      };
    }
  }

  return {};
}

/** POST /api/v1/headmaster/login */
function login(req, res, next) {
  try {
    const code = String((req.body && req.body.code) || '').trim();
    if (!code) {
      return res.status(400).json({
        success: false,
        code: 'CODE_REQUIRED',
        message: 'Kode akses kepala sekolah wajib diisi.',
      });
    }

    const headmaster = headmasterModel.findByCode(code);
    if (!headmaster) {
      return res.status(404).json({
        success: false,
        code: 'CODE_NOT_FOUND',
        message: 'Kode akses tidak ditemukan. Mintalah kode baru kepada guru.',
      });
    }

    require('./sign-in.controller').clearAllSessions(res);
    authService.issueHeadmasterCookie(res, headmaster);

    res.json({
      success: true,
      data: {
        headmaster: publicHeadmaster(headmaster),
        school: publicSchoolOf(headmaster),
        message: `Selamat datang, ${headmaster.name || 'Kepala Sekolah'}.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/headmaster/logout */
function logout(req, res) {
  authService.clearHeadmasterCookie(res);
  res.clearCookie('nn.store.sid', { path: '/' });
  // Masuk terpadu: tutup juga sesi peran lain.
  require('./sign-in.controller').clearAllSessions(res);
  res.json({ success: true, data: { loggedOut: true } });
}

/**
 * GET /api/v1/headmaster/invite (dinonaktifkan untuk akun guru)
 * Guru tidak boleh mengakses kode Kepala Sekolah. Kode HM-XXXXX hanya terbit saat Kepsek mendaftar.
 */
function invite(req, res) {
  return res.status(403).json({
    success: false,
    code: 'HEADMASTER_ONLY',
    message: 'Akses Kepala Sekolah hanya tersedia bagi akun Kepala Sekolah, bukan akun guru.',
  });
}

/** GET /api/v1/headmaster/me */
function me(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        headmaster: publicHeadmaster(req.headmaster),
        school: publicSchoolOf(req.headmaster),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/headmaster/me */
function update(req, res, next) {
  try {
    const body = req.body || {};
    const payload = {};

    if (body.name !== undefined) {
      const name = String(body.name || '').trim();
      if (name.length < 3) {
        return res.status(400).json({
          success: false,
          code: 'NAME_INVALID',
          message: 'Nama lengkap kepala sekolah minimal 3 karakter.',
        });
      }
      payload.name = name;
    }

    if (body.nip !== undefined) {
      payload.nip = String(body.nip || '').trim() || null;
    }

    if (body.signature !== undefined) {
      const signature = String(body.signature || '').trim();
      if (signature && !/^data:image\/(png|jpe?g|webp);base64,/i.test(signature)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SIGNATURE',
          message: 'Tanda tangan harus berupa gambar PNG/JPG.',
        });
      }
      if (signature.length > 900000) {
        return res.status(400).json({
          success: false,
          code: 'SIGNATURE_TOO_LARGE',
          message: 'Ukuran tanda tangan terlalu besar (maks. ±650 KB).',
        });
      }
      payload.signature = signature || null;
    }

    const updated = headmasterModel.update(req.headmaster.id, payload);
    // Sinkronkan ke seluruh guru sekolah agar langsung dipakai surat.
    headmasterModel.syncToTeachers(updated);

    res.json({
      success: true,
      data: {
        headmaster: publicHeadmaster(updated),
        school: publicSchoolOf(updated),
        message: 'Data kepala sekolah tersimpan dan dipakai pada surat.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/headmaster/classes */
function classes(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_REQUIRED',
        message: 'Kepala sekolah belum terhubung ke sekolah.',
      });
    }

    const educationLevel = classModel.getSchoolLevel(schoolId);
    const levelConfig = getLevelConfig(educationLevel);
    const rows = classModel.listBySchool(schoolId).map((row) => ({
      ...row,
      studentCount: classModel.countChildren(schoolId, row.name),
      suggestion: classModel.nextGradeSuggestion(row, educationLevel),
    }));

    res.json({ success: true, data: { classes: rows, educationLevel, levelConfig } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/headmaster/classes */
function createClass(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_REQUIRED',
        message: 'Kepala sekolah belum terhubung ke sekolah.',
      });
    }

    const created = classModel.create(schoolId, req.body || {});
    const educationLevel = classModel.getSchoolLevel(schoolId);
    res.status(201).json({
      success: true,
      data: {
        class: {
          ...created,
          studentCount: 0,
          suggestion: classModel.nextGradeSuggestion(created, educationLevel),
        },
        message: `Kelas ${created.name} ditambahkan.`,
      },
    });
  } catch (err) {
    if (/wajib|sudah ada|maksimal|tidak valid/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'INVALID_CLASS', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/headmaster/classes/seed */
function seedClasses(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Kepala sekolah belum terhubung ke sekolah.' });
    }
    const created = classModel.seedDefaults(schoolId, (req.body || {}).academic_year);
    const educationLevel = classModel.getSchoolLevel(schoolId);
    res.status(201).json({
      success: true,
      data: {
        createdCount: created.length,
        message: created.length > 0
          ? `${created.length} kelas standar jenjang ${getLevelConfig(educationLevel).label} ditambahkan.`
          : 'Seluruh kelas standar jenjang ini sudah tersedia.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/headmaster/teachers - daftar akun guru sekolah beserta penugasan kelasnya */
function teachers(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Kepala sekolah belum terhubung ke sekolah.' });
    }
    const school = schoolModel.findById(schoolId);
    const educationLevel = classModel.getSchoolLevel(schoolId);
    const rows = teacherModel.listAllBySchool(schoolId, { includeInactive: true });
    const classesList = classModel.listBySchool(schoolId);

    res.json({
      success: true,
      data: {
        schoolCode: school ? school.access_code : null,
        educationLevel,
        levelConfig: getLevelConfig(educationLevel),
        classes: classesList,
        teachers: rows.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          nip: row.nip || null,
          nuptk: row.nuptk || null,
          specialty: row.specialty || null,
          teacherCode: row.teacher_code || null,
          assignedClass: row.assigned_class || null,
          status: row.status,
          studentCount: teacherModel.countChildrenByTeacher(row.id),
          createdAt: row.created_at,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/headmaster/teachers - kepsek membuat akun guru sesuai kelasnya */
function createTeacher(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Kepala sekolah belum terhubung ke sekolah.' });
    }
    const school = schoolModel.findById(schoolId);
    if (!school) {
      return res.status(404).json({ success: false, code: 'SCHOOL_NOT_FOUND', message: 'Sekolah tidak ditemukan.' });
    }

    const body = req.body || {};
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    let assignedClass = String(body.assigned_class || body.assignedClass || '').trim();

    if (!assignedClass && (body.grade_level || body.gradeLevel)) {
      const level = classModel.getSchoolLevel(schoolId);
      assignedClass = formatClassName(body.grade_level || body.gradeLevel, body.class_code || body.classCode || '', level);
    }

    if (name.length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_NAME', message: 'Nama guru minimal 3 karakter.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, code: 'INVALID_EMAIL', message: 'Format email guru tidak valid.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: 'Kata sandi awal guru minimal 6 karakter.' });
    }
    if (!assignedClass) {
      return res.status(400).json({ success: false, code: 'CLASS_REQUIRED', message: 'Pilih atau tentukan kelas yang diampu guru.' });
    }

    if (!classModel.findByName(schoolId, assignedClass)) {
      classModel.create(schoolId, {
        name: assignedClass,
        gradeLevel: body.grade_level ?? body.gradeLevel,
        classCode: body.class_code ?? body.classCode,
      });
    }

    const created = teacherModel.create({
      name,
      email,
      password,
      phone: phone || null,
      venue_code: 'BPBD-JABAR',
      school_id: school.id,
      school_name: school.name,
      city: school.city,
      school_address: school.address,
      education_level: school.education_level || 'SD',
      assigned_class: assignedClass,
    });

    res.status(201).json({
      success: true,
      data: {
        teacher: {
          id: created.id,
          name: created.name,
          email: created.email,
          phone: created.phone,
          teacherCode: created.teacher_code,
          assignedClass: created.assigned_class,
          schoolCode: school.access_code,
          status: created.status,
          studentCount: 0,
          createdAt: created.created_at,
        },
        message: `Akun guru ${created.name} untuk kelas ${created.assigned_class} dibuat (Kode Guru: ${created.teacher_code}).`,
      },
    });
  } catch (err) {
    if (/sudah terdaftar/i.test(err.message)) {
      return res.status(409).json({ success: false, code: 'EMAIL_TAKEN', message: err.message });
    }
    if (/wajib|tidak valid|maksimal/i.test(err.message)) {
      return res.status(400).json({ success: false, code: 'TEACHER_INVALID', message: err.message });
    }
    next(err);
  }
}

/** PUT /api/v1/headmaster/teachers/:id - ubah kelas ampuan atau status guru */
function updateTeacher(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Kepala sekolah belum terhubung ke sekolah.' });
    }
    const body = req.body || {};
    const assignedClass = body.assigned_class ?? body.assignedClass;
    if (assignedClass && !classModel.findByName(schoolId, assignedClass)) {
      return res.status(400).json({ success: false, code: 'CLASS_NOT_FOUND', message: `Kelas ${assignedClass} belum dibuat.` });
    }
    const updated = teacherModel.updateAccountForSchool(parseInt(req.params.id, 10), schoolId, body);
    if (!updated) {
      return res.status(404).json({ success: false, code: 'TEACHER_NOT_FOUND', message: 'Akun guru tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        teacher: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          phone: updated.phone,
          teacherCode: updated.teacher_code,
          assignedClass: updated.assigned_class,
          status: updated.status,
          studentCount: teacherModel.countChildrenByTeacher(updated.id),
          createdAt: updated.created_at,
        },
        message: `Akun guru ${updated.name} diperbarui.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** DELETE /api/v1/headmaster/classes/:classId */
function deleteClass(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({
        success: false,
        code: 'SCHOOL_REQUIRED',
        message: 'Kepala sekolah belum terhubung ke sekolah.',
      });
    }

    classModel.remove(parseInt(req.params.classId, 10), schoolId);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'CLASS_ERROR', message: err.message });
    }
    next(err);
  }
}


/** GET /api/v1/headmaster/monitoring - ringkasan sekolah: kelas, guru, siswa, School Visit. */
function monitoring(req, res, next) {
  try {
    const schoolId = req.headmaster.school_id;
    if (!schoolId) {
      return res.status(400).json({ success: false, code: 'SCHOOL_REQUIRED', message: 'Kepala sekolah belum terhubung ke sekolah.' });
    }
    const db = getDatabase();
    const school = schoolModel.findById(schoolId);
    const educationLevel = classModel.getSchoolLevel(schoolId);
    const classesList = classModel.listBySchool(schoolId);
    const teachersList = teacherModel.listAllBySchool(schoolId, { includeInactive: true });
    const activeChildren = db.prepare(`
      SELECT COUNT(*) AS total
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE COALESCE(c.school_id, t.school_id) = ? AND COALESCE(c.entry_status, 'aktif') != 'lulus'
    `).get(schoolId).total;
    const schoolVisits = schoolVisitModel.listBySchool(schoolId, school ? school.name : null);

    res.json({
      success: true,
      data: {
        school: school ? schoolModel.toPublicSchool(school) : null,
        educationLevel,
        levelConfig: getLevelConfig(educationLevel),
        summary: {
          totalClasses: classesList.length,
          totalTeachers: teachersList.length,
          activeTeachers: teachersList.filter((t) => t.status === 'active').length,
          totalChildren: activeChildren,
          totalSchoolVisits: schoolVisits.length,
        },
        schoolVisits,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  login,
  logout,
  invite,
  me,
  update,
  classes,
  createClass,
  seedClasses,
  deleteClass,
  teachers,
  createTeacher,
  updateTeacher,
  monitoring,
  publicHeadmaster,
};
