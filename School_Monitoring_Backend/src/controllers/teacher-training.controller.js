const teacherTraining = require('../models/teacher-training.model');
const teacherModel = require('../models/teacher.model');
const facilitatorJobs = require('../models/facilitator-jobs.model');
const facilitatorAssess = require('../models/facilitator-assess.model');

/**
 * TeacherTrainingController - Pelatihan & Penempatan Guru Pemandu.
 *
 * Guru  : /api/v1/teacher-training/*   (cookie sesi guru)
 * Admin : /api/v1/admin/teacher-trainings/*, /api/v1/admin/training-modules/*
 */

function fail(res, err, next, code = 'TRAINING_ERROR') {
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({ success: false, code, message: err.message });
  }
  return next(err);
}

function overviewData(teacher, trainingId = null) {
  const fresh = teacherModel.findById(teacher.id) || teacher;
  teacherTraining.refreshFee(fresh, trainingId);
  // Pendaftaran yang materinya sudah tuntas tetapi belum terbit (mis. Admin menonaktifkan sisa materi).
  for (const row of teacherTraining.listRowsByTeacher(fresh.id)) {
    teacherTraining.autoIssue(row.id);
  }
  return teacherTraining.overviewForTeacher(fresh, { trainingId });
}

// ------------------------------------------------------------------ guru
function overview(req, res, next) {
  try {
    const tid = parseInt(req.query && req.query.trainingId, 10) || null;
    res.json({ success: true, data: overviewData(req.teacher, tid) });
  } catch (err) {
    fail(res, err, next);
  }
}

function enroll(req, res, next) {
  try {
    const created = teacherTraining.enroll(req.teacher, req.body || {});
    res.status(201).json({
      success: true,
      data: {
        ...overviewData(req.teacher, created ? created.id : null),
        message: (req.body || {}).class_mode
          ? 'Pilihan kelas tersimpan.'
          : 'Pendaftaran Pelatihan Fasilitator tersimpan. Selesaikan pembayaran lalu pelajari seluruh modul LMS.',
      },
    });
  } catch (err) {
    fail(res, err, next, 'ENROLL_FAILED');
  }
}

function updatePreferences(req, res, next) {
  try {
    const body = req.body || {};
    const updated = teacherTraining.updatePreferences(req.teacher.id, body);
    res.json({ success: true, data: { ...overviewData(req.teacher, updated ? updated.id : null), message: 'Wilayah, wisata pilihan, dan topik tersimpan.' } });
  } catch (err) {
    fail(res, err, next, 'PREFERENCES_FAILED');
  }
}

function completeModule(req, res, next) {
  try {
    const moduleId = parseInt(req.params.moduleId, 10);
    if (!Number.isFinite(moduleId)) return res.status(400).json({ success: false, code: 'MODULE_REQUIRED', message: 'Modul tidak valid.' });
    const body = req.body || {};
    const trainingId = parseInt(body.training_id ?? body.trainingId, 10) || null;
    const result = teacherTraining.completeModule(req.teacher.id, moduleId, { trainingId, answers: body.answers || null });
    const data = overviewData(req.teacher, trainingId);
    const ready = data.training && data.training.status === 'ready';
    const quizResult = result && result.score !== null && result.score !== undefined ? {
      score: result.score,
      passed: result.passed,
      correctCount: result.correctCount,
      totalQuestions: result.totalQuestions,
      passingScore: result.passingScore,
    } : null;
    let message = 'Materi selesai.';
    if (quizResult && !quizResult.passed) message = '';
    else if (result.autoCertified) message = 'Selamat, sertifikat terbit otomatis. Tugas wisata sudah bisa Anda ambil.';
    else if (ready) {
      message = data.training.classMode === 'offline'
        ? 'Materi selesai. Sertifikat diterbitkan Admin setelah Anda hadir di pelatihan offline.'
        : 'Semua materi wajib selesai. Admin akan meninjau sertifikat Anda.';
    }
    return res.json({ success: true, data: { ...data, quizResult, message } });
  } catch (err) {
    return fail(res, err, next, 'MODULE_FAILED');
  }
}

function renew(req, res, next) {
  try {
    const body = req.body || {};
    const row = teacherTraining.renew(req.teacher, parseInt(body.training_id ?? body.trainingId, 10) || null);
    res.json({ success: true, data: { ...overviewData(req.teacher, row.id), message: 'Perpanjangan dibuka. Ikuti pelatihan ulang untuk sertifikat baru.' } });
  } catch (err) {
    fail(res, err, next, 'RENEW_FAILED');
  }
}

function adminScoreRecap(req, res, next) {
  try {
    res.json({ success: true, data: { rows: teacherTraining.adminScoreRecap({ venueId: req.query.venueId === 'sv' ? 'school_visit' : (parseInt(req.query.venueId, 10) || null) }) } });
  } catch (err) {
    fail(res, err, next);
  }
}

function adminUpdateVenueTraining(req, res, next) {
  try {
    const venue = req.params.venueId === 'sv'
      ? teacherTraining.updateSvTraining(req.body || {})
      : teacherTraining.updateVenueTraining(parseInt(req.params.venueId, 10), req.body || {});
    res.json({ success: true, data: { venue, message: 'Pengaturan pelatihan tersimpan.' } });
  } catch (err) {
    fail(res, err, next, 'VENUE_TRAINING_FAILED');
  }
}

function submitPayment(req, res, next) {
  try {
    const row = teacherTraining.submitPayment(req.teacher, req.body || {});
    res.json({ success: true, data: { ...overviewData(req.teacher, row ? row.id : null), message: 'Konfirmasi pembayaran terkirim. Admin akan memverifikasi.' } });
  } catch (err) {
    fail(res, err, next, 'PAYMENT_FAILED');
  }
}

// ----------------------------------------------------------------- admin
function adminList(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        trainings: teacherTraining.listForAdmin({ status: req.query.status || null }),
        modules: teacherTraining.listModules(),
        courses: teacherTraining.programCourses(null),
        svCourse: teacherTraining.svCourse(null),
        certificateTemplate: teacherTraining.getCertificateTemplate(),
      },
    });
  } catch (err) {
    fail(res, err, next);
  }
}

function adminUpdateCourseFee(req, res, next) {
  try {
    const venueId = req.params.venueId === 'sv' ? 'sv' : parseInt(req.params.venueId, 10);
    const packageId = parseInt(req.params.packageId, 10);
    const body = req.body || {};
    const result = teacherTraining.updateCourseFee(venueId, packageId, body.trainingFee ?? body.training_fee);
    res.json({ success: true, data: { ...result, courses: teacherTraining.programCourses(null), svCourse: teacherTraining.svCourse(null), message: 'Biaya pelatihan program diperbarui.' } });
  } catch (err) {
    fail(res, err, next, 'COURSE_FEE_FAILED');
  }
}

function adminCertificateTemplate(req, res, next) {
  try {
    res.json({ success: true, data: { template: teacherTraining.getCertificateTemplate() } });
  } catch (err) {
    fail(res, err, next);
  }
}

function adminSaveCertificateTemplate(req, res, next) {
  try {
    const template = teacherTraining.saveCertificateTemplate(req.body || {});
    res.json({ success: true, data: { template, message: 'Template sertifikat & area safe zone tersimpan.' } });
  } catch (err) {
    fail(res, err, next, 'CERTIFICATE_TEMPLATE_FAILED');
  }
}

function adminAction(action) {
  return (req, res, next) => {
    try {
      const id = parseInt(req.params.id, 10);
      const body = req.body || {};
      let row;
      let message;
      if (action === 'verify') {
        row = teacherTraining.verifyPayment(id, { status: body.status, notes: body.notes });
        message = body.status === 'waived' ? 'Biaya pelatihan dibebaskan.' : 'Pembayaran pelatihan diverifikasi lunas.';
      } else if (action === 'rejectPayment') {
        row = teacherTraining.rejectPayment(id, { reason: body.reason });
        message = 'Bukti pembayaran ditolak.';
      } else if (action === 'certify') {
        row = teacherTraining.certify(id, { notes: body.notes });
        message = 'Guru disertifikasi sebagai Guru Pemandu dan siap ditempatkan.';
      } else if (action === 'reject') {
        row = teacherTraining.reject(id, { notes: body.notes });
        message = 'Pendaftaran pelatihan guru ditolak.';
      } else if (action === 'place') {
        row = teacherTraining.place(id, { venueId: body.venue_id || body.venueId || null });
        message = row.placement_venue_id
          ? 'Guru ditempatkan. Guru dapat masuk ke portal pengelola wisata dengan email & kata sandi akun gurunya.'
          : 'Penempatan wisata dilepas.';
      }
      res.json({ success: true, data: { training: teacherTraining.shape(row), message } });
    } catch (err) {
      fail(res, err, next, 'TRAINING_ACTION_FAILED');
    }
  };
}

function listModules(req, res, next) {
  try {
    res.json({ success: true, data: { modules: teacherTraining.listModules() } });
  } catch (err) {
    fail(res, err, next);
  }
}

function createModule(req, res, next) {
  try {
    const body = req.body || {};
    if (String(body.title || '').trim().length < 3) {
      return res.status(400).json({ success: false, code: 'INVALID_TITLE', message: 'Judul modul minimal 3 karakter.' });
    }
    const hasQuiz = Array.isArray(body.quizQuestions || body.quiz_questions) && (body.quizQuestions || body.quiz_questions).length > 0;
    if (String(body.content || '').trim().length < 5 && !body.youtubeUrl && !body.youtube_url
      && !body.attachmentData && !body.attachment_data && !hasQuiz) {
      return res.status(400).json({ success: false, code: 'INVALID_CONTENT', message: 'Isi materi, link YouTube, lampiran, atau soal.' });
    }
    const module = teacherTraining.createModule(body);
    return res.status(201).json({ success: true, data: { module, message: 'Modul pelatihan dibuat.' } });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode modul sudah dipakai.' });
    return fail(res, err, next);
  }
}

function updateModule(req, res, next) {
  try {
    const module = teacherTraining.updateModule(parseInt(req.params.id, 10), req.body || {});
    if (!module) return res.status(404).json({ success: false, code: 'MODULE_NOT_FOUND', message: 'Modul tidak ditemukan.' });
    return res.json({ success: true, data: { module, message: 'Modul pelatihan diperbarui.' } });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) return res.status(409).json({ success: false, code: 'CODE_TAKEN', message: 'Kode modul sudah dipakai.' });
    return fail(res, err, next);
  }
}

function deleteModule(req, res, next) {
  try {
    const removed = teacherTraining.deleteModule(parseInt(req.params.id, 10));
    if (!removed) return res.status(404).json({ success: false, code: 'MODULE_NOT_FOUND', message: 'Modul tidak ditemukan.' });
    return res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    return fail(res, err, next, 'MODULE_USED');
  }
}

function facilitatorCalls(req, res, next) {
  try {
    const calls = teacherTraining.syncAndListFacilitatorCalls(req.teacher);
    res.json({ success: true, data: { calls } });
  } catch (err) {
    fail(res, err, next);
  }
}

function respondFacilitatorCall(req, res, next) {
  try {
    const callId = parseInt(req.params.callId, 10);
    const body = req.body || {};
    const calls = teacherTraining.respondFacilitatorCall(req.teacher, callId, {
      status: body.status,
      note: body.note,
    });
    res.json({
      success: true,
      data: {
        calls,
        message: body.status === 'hadir'
          ? 'Siap. Sudah masuk jadwal Anda.'
          : 'Tercatat berhalangan. Tugas dibuka untuk fasilitator lain.',
      },
    });
  } catch (err) {
    fail(res, err, next, 'CALL_RESPONSE_FAILED');
  }
}

function facilitatorBaps(req, res, next) {
  try {
    const baps = teacherTraining.syncAndListFacilitatorBaps(req.teacher);
    res.json({ success: true, data: { baps } });
  } catch (err) {
    fail(res, err, next);
  }
}

function adminDispatchCall(req, res, next) {
  try {
    const calls = teacherTraining.createManualCallForTraining(parseInt(req.params.id, 10), req.body || {});
    res.status(201).json({ success: true, data: { calls, message: 'Panggilan kunjungan dikirim ke Fasilitator.' } });
  } catch (err) {
    fail(res, err, next, 'CALL_DISPATCH_FAILED');
  }
}

// ------------------------------------------------------- portal fasilitator
function facilitatorHome(req, res, next) {
  try {
    res.json({ success: true, data: facilitatorJobs.homeFor(req.teacher) });
  } catch (err) {
    fail(res, err, next);
  }
}

function facilitatorMap(req, res, next) {
  try {
    res.json({ success: true, data: require('../services/facilitator-map.service').mapFor(req.teacher) });
  } catch (err) {
    fail(res, err, next);
  }
}

function facilitatorPulse(req, res, next) {
  try {
    res.json({ success: true, data: facilitatorJobs.pulseFor(req.teacher) });
  } catch (err) {
    fail(res, err, next);
  }
}

function facilitatorClaim(req, res, next) {
  try {
    const body = req.body || {};
    const job = facilitatorJobs.claim(req.teacher, String(body.source_type || body.sourceType || ''), body.source_id ?? body.sourceId, { mode: 'self' });
    res.json({ success: true, data: { ...facilitatorJobs.homeFor(req.teacher), message: `Tugas diambil: ${job.title}.` } });
  } catch (err) {
    fail(res, err, next, 'CLAIM_FAILED');
  }
}

function facilitatorJoinTeam(req, res, next) {
  try {
    const body = req.body || {};
    const job = facilitatorJobs.joinTeam(req.teacher, String(body.source_type || body.sourceType || ''), body.source_id ?? body.sourceId);
    res.json({ success: true, data: { ...facilitatorJobs.homeFor(req.teacher), message: `Bergabung sebagai tim: ${job.title}. Pilih wahana Anda di halaman Penilaian.` } });
  } catch (err) {
    fail(res, err, next, 'TEAM_JOIN_FAILED');
  }
}

/** GET /facilitator/assess - kunjungan yang bisa dinilai (panggilan diterima & lunas). */
function assessList(req, res, next) {
  try {
    res.json({ success: true, data: { sessions: facilitatorAssess.listFor(req.teacher) } });
  } catch (err) {
    fail(res, err, next, 'ASSESS_FAILED');
  }
}

/** GET /facilitator/assess/:type/:id - data anak, wahana, bintang, tim (dibaca berkala). */
function assessSession(req, res, next) {
  try {
    res.json({ success: true, data: facilitatorAssess.session(req.teacher, req.params.type, req.params.id) });
  } catch (err) {
    fail(res, err, next, 'ASSESS_FAILED');
  }
}

/** POST /facilitator/assess/:type/:id/booth - kode photobooth untuk kunjungan ini. */
function assessBooth(req, res, next) {
  try {
    const { id } = facilitatorAssess.requireAccess(req.teacher, req.params.type, req.params.id);
    const booth = require('../models/booth.model').createSession(req.params.type, id, req.teacher.name, (req.body || {}).webUrl);
    return res.json({ success: true, data: booth });
  } catch (err) {
    return fail(res, err, next, 'ASSESS_FAILED');
  }
}

/** PUT /facilitator/assess/:type/:id/post - pilih wahana tempat bertugas. */
function assessPost(req, res, next) {
  try {
    const body = req.body || {};
    res.json({ success: true, data: facilitatorAssess.setPost(req.teacher, req.params.type, req.params.id, body.indicator_id ?? body.indicatorId) });
  } catch (err) {
    fail(res, err, next, 'ASSESS_FAILED');
  }
}

/** PUT /facilitator/assess/:type/:id/rate - School Visit: level rubrik 0..N (null = hapus); tiket: bintang 1-5 (0 = hapus). */
function assessRate(req, res, next) {
  try {
    const body = req.body || {};
    res.json({
      success: true,
      data: facilitatorAssess.rate(req.teacher, req.params.type, req.params.id, {
        childKey: body.child_key ?? body.childKey,
        indicatorId: body.indicator_id ?? body.indicatorId,
        stars: body.stars,
        level: body.level,
      }),
    });
  } catch (err) {
    fail(res, err, next, 'ASSESS_FAILED');
  }
}

function facilitatorPrefs(req, res, next) {
  try {
    const prefs = facilitatorJobs.setPrefs(req.teacher.id, req.body || {});
    res.json({
      success: true,
      data: {
        ...facilitatorJobs.homeFor(req.teacher),
        message: prefs.autoAssign ? 'Tugas otomatis aktif. Tugas baru akan dikirim ke Anda.' : 'Tugas otomatis dimatikan.',
      },
    });
  } catch (err) {
    fail(res, err, next);
  }
}

function redeemCode(req, res, next) {
  try {
    const row = facilitatorJobs.redeemCode(req.teacher, req.body || {});
    const data = overviewData(req.teacher, row.id);
    const message = data.training && data.training.isCertified
      ? 'Kode diterima. Sertifikat langsung terbit dan Anda ditempatkan di wisata ini.'
      : 'Kode diterima. Selesaikan materi dan soal, sertifikat akan terbit otomatis.';
    res.json({ success: true, data: { ...data, message } });
  } catch (err) {
    fail(res, err, next, 'CODE_REDEEM_FAILED');
  }
}

function adminListCodes(req, res, next) {
  try {
    res.json({ success: true, data: { codes: facilitatorJobs.listCodes(), courses: teacherTraining.programCourses(null), svCourse: teacherTraining.svCourse(null) } });
  } catch (err) {
    fail(res, err, next);
  }
}

function adminPlotBoard(req, res, next) {
  try {
    res.json({ success: true, data: facilitatorJobs.adminBoard({ from: req.query.from, to: req.query.to }) });
  } catch (err) {
    fail(res, err, next, 'PLOT_FAILED');
  }
}

async function adminPlotAssign(req, res, next) {
  try {
    const body = req.body || {};
    const board = facilitatorJobs.adminAssign(body);
    const who = (board.jobs.find((j) => j.sourceType === body.sourceType && j.sourceId === parseInt(body.sourceId, 10)) || {});
    const tid = parseInt(body.teacherId, 10);
    const person = who.lead && who.lead.id === tid ? who.lead : (who.team || []).find((m) => m.id === tid);
    let wa = null;
    if (person && who.key) {
      // Kirim WhatsApp berisi data kunjungan; tombol wa.me dipakai bila gateway belum aktif.
      const flowNotify = require('../services/booking-flow-notify.service');
      wa = await flowNotify.facilitatorAssigned(person, who, body.role === 'team' ? 'team' : 'lead').catch(() => null);
    }
    res.json({ success: true, data: { ...board, wa, message: who.lead ? `Penugasan tersimpan. ${person ? person.name : 'Fasilitator'} mendapat panggilan di berandanya${wa && wa.sent ? ' dan WhatsApp berisi data kunjungan' : ''}.` : 'Penugasan tersimpan.' } });
  } catch (err) {
    fail(res, err, next, 'PLOT_ASSIGN_FAILED');
  }
}

function adminPlotUnassign(req, res, next) {
  try {
    const board = facilitatorJobs.adminUnassign(req.body || {});
    res.json({ success: true, data: { ...board, message: 'Penugasan dicabut.' } });
  } catch (err) {
    fail(res, err, next, 'PLOT_UNASSIGN_FAILED');
  }
}

function adminCreateCode(req, res, next) {
  try {
    const code = facilitatorJobs.createCode(req.body || {});
    res.status(201).json({ success: true, data: { code, codes: facilitatorJobs.listCodes(), message: `Kode ${code.code} dibuat.` } });
  } catch (err) {
    fail(res, err, next, 'CODE_CREATE_FAILED');
  }
}

function adminUpdateCode(req, res, next) {
  try {
    const code = facilitatorJobs.updateCode(parseInt(req.params.id, 10), req.body || {});
    res.json({ success: true, data: { code, codes: facilitatorJobs.listCodes(), message: 'Kode diperbarui.' } });
  } catch (err) {
    fail(res, err, next, 'CODE_UPDATE_FAILED');
  }
}

function adminDeleteCode(req, res, next) {
  try {
    const result = facilitatorJobs.deleteCode(parseInt(req.params.id, 10));
    res.json({
      success: true,
      data: {
        ...result,
        codes: facilitatorJobs.listCodes(),
        message: result.deleted ? 'Kode dihapus.' : 'Kode sudah pernah dipakai, jadi dinonaktifkan.',
      },
    });
  } catch (err) {
    fail(res, err, next, 'CODE_DELETE_FAILED');
  }
}

function adminListLimits(req, res, next) {
  try {
    const limits = require('../models/facilitator-limits.model'); // eslint-disable-line global-require
    res.json({ success: true, data: { facilitators: limits.adminList() } });
  } catch (err) {
    next(err);
  }
}

function adminSaveLimit(req, res, next) {
  try {
    const limits = require('../models/facilitator-limits.model'); // eslint-disable-line global-require
    res.json({ success: true, data: { facilitators: limits.save(req.params.teacherId, req.body || {}) } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
  return undefined;
}

module.exports = {
  facilitatorJoinTeam,
  assessList,
  assessSession,
  assessBooth,
  assessPost,
  assessRate,
  facilitatorHome,
  facilitatorPulse,
  facilitatorMap,
  facilitatorClaim,
  facilitatorPrefs,
  redeemCode,
  adminListCodes,
  adminListLimits,
  adminSaveLimit,
  adminPlotBoard,
  adminPlotAssign,
  adminPlotUnassign,
  adminCreateCode,
  adminUpdateCode,
  adminDeleteCode,
  overview,
  enroll,
  updatePreferences,
  completeModule,
  submitPayment,
  renew,
  adminScoreRecap,
  adminUpdateVenueTraining,
  facilitatorCalls,
  respondFacilitatorCall,
  facilitatorBaps,
  adminDispatchCall,
  adminList,
  adminUpdateCourseFee,
  adminCertificateTemplate,
  adminSaveCertificateTemplate,
  adminVerifyPayment: adminAction('verify'),
  adminRejectPayment: adminAction('rejectPayment'),
  adminCertify: adminAction('certify'),
  adminReject: adminAction('reject'),
  adminPlace: adminAction('place'),
  listModules,
  createModule,
  updateModule,
  deleteModule,
};
