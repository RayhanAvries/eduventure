const crypto = require('crypto');
const validity = require('../utils/cert-validity');
const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const teacherModel = require('./teacher.model');
const teacherMemberModel = require('./teacher-member.model');
const subscriptionModel = require('./subscription.model');
const { DEFAULT_TRAINING_MODULES } = require('../data/training-modules');
const topicsData = require('../data/education-topics');
const regionsData = require('../data/indonesia-regions');
const { SCHOOL_VISIT_CATEGORIES: SV_CATEGORIES = [] } = require('../data/school-visit-programs');

/**
 * TeacherTrainingModel - LMS Pelatihan & Sertifikasi Fasilitator per Wisata & Program.
 *
 * Setiap Tempat Wisata -> Program memiliki modul LMS (Video YouTube, Materi PDF/File,
 * Artikel, & Kuis Evaluasi), biaya pelatihan, dan sertifikasi terpisah.
 * Guru yang sudah tersertifikasi di Wisata/Program 1 tetap WAJIB membayar lagi
 * bila ingin mengikuti pelatihan & sertifikasi di Wisata/Program lainnya.
 */

const LESSON_TYPES = ['video', 'article', 'document', 'quiz'];
const CLASS_MODES = ['online', 'offline', 'both'];
const SV = validity.SCHOOL_VISIT;
const isSv = (data) => (data.courseType ?? data.course_type) === SV;

/**
 * Soal untuk fasilitator. Soal kuis evaluasi dikirim tanpa kunci jawaban;
 * soal latihan dikirim lengkap dengan kunci dan pembahasan agar bisa dicek
 * langsung di layar. Latihan tidak dihitung ke skor.
 */
function hideAnswers(module) {
  return {
    ...module,
    quizQuestions: (module.quizQuestions || []).map((q) => (q.practice
      ? { question: q.question, options: q.options, practice: true, correctIndex: q.correctIndex, explanation: q.explanation || '' }
      : { question: q.question, options: q.options })),
  };
}

const gradedOf = (quiz) => quiz.map((q, i) => ({ q, i })).filter((x) => !x.q.practice);

/**
 * Tanda tangan tautan lampiran materi. Tautan hanya dikirim ke fasilitator
 * dan Admin yang sudah masuk, jadi nomor modul saja tidak cukup untuk mengunduh.
 */
function attachmentToken(id, stamp) {
  const secret = require('../config').portal.sessionSecret; // eslint-disable-line global-require
  return crypto.createHmac('sha256', secret).update(`training-attachment:${id}:${stamp}`).digest('hex').slice(0, 32);
}

function attachmentTokenOk(id, stamp, token) {
  const want = Buffer.from(attachmentToken(id, String(stamp || '')));
  const got = Buffer.from(String(token || ''));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/** Soal dari Admin diperiksa dulu, supaya tidak ada soal yang hilang diam-diam. */
function strictQuiz(input) {
  let list = input;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (err) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  if (list.length > 30) throw httpError('Maksimal 30 soal per materi.');
  return list.map((q, i) => {
    const question = String((q && q.question) || '').trim();
    const raw = (Array.isArray(q && q.options) ? q.options : []).map((o) => String(o || '').trim());
    const filled = raw.map((text, index) => ({ text, index })).filter((o) => o.text);
    if (question.length < 3) throw httpError(`Soal ${i + 1}: tulis pertanyaannya.`);
    if (filled.length < 2) throw httpError(`Soal ${i + 1}: isi minimal 2 pilihan jawaban.`);
    const correctIndex = filled.findIndex((o) => o.index === Number(q.correctIndex));
    if (correctIndex < 0) throw httpError(`Soal ${i + 1}: tandai jawaban benar pada pilihan yang terisi.`);
    const explanation = String((q && q.explanation) || '').trim().slice(0, 400);
    return { question, options: filled.map((o) => o.text), correctIndex, explanation, practice: Boolean(q && q.practice) };
  });
}

function extractYoutubeId(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /^[A-Za-z0-9_-]{11}$/,
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return m[1] || m[0];
  }
  return null;
}

function sanitizeQuizQuestions(input) {
  let list = input;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (err) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, 30).map((q) => {
    const question = String((q && q.question) || '').trim().slice(0, 300);
    const rawOpts = Array.isArray(q && q.options) ? q.options : [];
    const options = rawOpts.map((o) => String(o || '').trim().slice(0, 200)).filter(Boolean).slice(0, 6);
    if (question.length < 3 || options.length < 2) return null;
    const idx = parseInt(q && q.correctIndex, 10);
    const correctIndex = Number.isInteger(idx) && idx >= 0 && idx < options.length ? idx : 0;
    const explanation = String((q && q.explanation) || '').trim().slice(0, 400);
    return { question, options, correctIndex, explanation, practice: Boolean(q && q.practice) };
  }).filter(Boolean);
}

function normalizeModuleAttachment(rawData, rawName, rawMime) {
  if (!rawData) return null;
  const text = String(rawData).trim();
  const match = text.match(/^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw httpError('Format lampiran LMS tidak valid. Unggah PDF, gambar, atau dokumen yang didukung.', 400);
  }
  if (text.length > 7 * 1024 * 1024) {
    throw httpError('Ukuran file materi LMS maksimal 5 MB.', 400);
  }
  const allowedMimes = [
    'application/pdf',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
  ];
  const mime = String(rawMime || match[1]).toLowerCase();
  if (!allowedMimes.includes(mime)) {
    throw httpError('Tipe lampiran harus PDF, PNG/JPG/WEBP, DOCX, PPTX, atau TXT.', 400);
  }
  return {
    name: String(rawName || 'materi-pelatihan').trim().slice(0, 140) || 'materi-pelatihan',
    mime,
    data: text,
  };
}

const DEFAULT_CERT_TEMPLATE = {
  orientation: 'landscape',
  safeTopPct: 12,
  safeRightPct: 10,
  safeBottomPct: 12,
  safeLeftPct: 10,
  textColor: '#1e1b4b',
  accentColor: '#4e1d69',
  orgTitle: 'KIDVERSA EDUVENTURE INDONESIA',
  headline: 'SERTIFIKAT FASILITATOR RESMI',
  subtitle: 'Diberikan dengan bangga kepada:',
  signerName: 'Manajemen Kidversa Indonesia',
  signerRole: 'Direktur Program Eduventure',
  qrPosition: 'bottom-right',
  showQr: true,
};

const STATUS_LABEL = {
  none: 'Belum mendaftar',
  training: 'Sedang pelatihan',
  ready: 'Menunggu verifikasi Admin',
  certified: 'Guru Pemandu Tersertifikasi',
  rejected: 'Ditolak',
  inactive: 'Nonaktif',
};

const PAYMENT_LABEL = {
  unpaid: 'Belum dibayar',
  waiting_verification: 'Menunggu verifikasi',
  paid: 'Lunas',
  waived: 'Dibebaskan Admin',
  rejected: 'Bukti ditolak',
};

const LEGACY_STATUS = {
  pending_training: 'training',
  ready: 'ready',
  active: 'certified',
  rejected: 'rejected',
  inactive: 'inactive',
};

function nowIso() {
  return new Date().toISOString();
}

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function validateProofImage(proofImage) {
  if (!proofImage) return null;
  const img = String(proofImage).trim();
  if (img.length > 2 * 1024 * 1024) throw httpError('Ukuran bukti gambar maksimal 2 MB.');
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(img)) {
    throw httpError('Format bukti pembayaran harus berupa gambar PNG, JPG, atau WEBP.');
  }
  return img;
}

/** Validasi & normalisasi wilayah kerja, wisata pilihan, dan topik keahlian. */
function normalizePreferences(data = {}) {
  const out = {};
  if (data.province !== undefined) {
    const prov = String(data.province || '').trim();
    if (prov && !regionsData.findProvince(prov)) throw httpError('Provinsi tidak dikenali. Pilih dari daftar.');
    out.province = prov ? regionsData.findProvince(prov).name : null;
  }
  if (data.city !== undefined) {
    const city = String(data.city || '').trim();
    if (city) {
      const region = regionsData.findRegion(city, out.province || data.province || '');
      if (!region) throw httpError('Kota/kabupaten tidak dikenali. Pilih dari daftar.');
      out.city = region.label;
      if (!out.province) out.province = region.province;
    } else {
      out.city = null;
    }
  }
  const venueRaw = data.preferredVenueId ?? data.preferred_venue_id;
  if (venueRaw !== undefined) {
    const venueId = parseInt(venueRaw, 10);
    if (Number.isFinite(venueId) && venueId > 0) {
      if (!venueModel.findVenueById(venueId)) throw httpError('Wisata pilihan tidak ditemukan.');
      out.preferredVenueId = venueId;
    } else {
      out.preferredVenueId = null;
    }
  }
  const topicsRaw = data.selectedTopics ?? data.selected_topics;
  if (topicsRaw !== undefined) out.selectedTopics = topicsData.sanitizeTopicCodes(topicsRaw);
  return out;
}

function shapeModule(row) {
  if (!row) return null;
  const venue = row.venue_id ? venueModel.findVenueById(row.venue_id) : null;
  const pkg = row.venue_id && row.package_id ? venueModel.findPackage(row.package_id, row.venue_id) : null;
  const ytId = extractYoutubeId(row.youtube_url);
  const quizQuestions = sanitizeQuizQuestions(row.quiz_questions_json);
  const stamp = String(row.updated_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  return {
    id: row.id,
    code: row.code,
    venueId: row.venue_id || null,
    venueName: venue ? venue.name : null,
    packageId: row.package_id || null,
    packageName: pkg ? pkg.name : null,
    courseType: row.course_type === SV ? SV : null,
    scopeLabel: row.course_type === SV ? 'School Visit' : (venue ? `${venue.name}${pkg ? ` · ${pkg.name}` : ' (Semua Program)'}` : 'Umum (Semua Pelatihan)'),
    lessonType: LESSON_TYPES.includes(row.lesson_type) ? row.lesson_type : 'article',
    youtubeUrl: row.youtube_url || '',
    youtubeId: ytId,
    youtubeEmbedUrl: ytId ? `https://www.youtube-nocookie.com/embed/${ytId}` : null,
    attachmentName: row.attachment_name || null,
    attachmentMime: row.attachment_mime || null,
    hasAttachment: Boolean(row.attachment_data),
    attachmentUrl: row.attachment_data ? `/api/v1/public/training-modules/${row.id}/attachment?v=${stamp}&t=${attachmentToken(row.id, stamp)}` : null,
    quizQuestions,
    passingScore: Math.max(0, Math.min(100, Number(row.passing_score ?? 70) || 70)),
    title: row.title,
    description: row.description,
    content: row.content,
    durationMinutes: row.duration_minutes,
    orderNum: row.order_num,
    required: Boolean(row.required),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function venueBrief(venue) {
  return venue ? { id: venue.id, code: venue.code, name: venue.name, city: venue.city || null } : null;
}

class TeacherTrainingModel {
  constructor(db = getDatabase()) {
    this.db = db;
    this.migrated = false;
  }

  isCertActive(row) {
    return validity.isCertActive(this.db, row);
  }

  // ---------------------------------------------------------------- modul
  ensureModules() {
    const count = this.db.prepare('SELECT COUNT(*) AS total FROM portal_training_modules').get().total;
    if (count > 0) return;
    const timestamp = nowIso();
    const insert = this.db.prepare(`
      INSERT INTO portal_training_modules
        (code, title, description, content, duration_minutes, order_num, required, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `);
    this.db.transaction(() => {
      for (const item of DEFAULT_TRAINING_MODULES) {
        insert.run(item.code, item.title, item.description, item.content, item.durationMinutes,
          item.orderNum, item.required ? 1 : 0, timestamp, timestamp);
      }
    })();
  }

  listModules({ activeOnly = false, venueId = null, packageId = null, includeGeneral = true, courseType = null } = {}) {
    this.ensureModules();
    const where = [];
    const params = [];
    if (activeOnly) where.push("status = 'active'");
    if (venueId !== null && venueId !== undefined) {
      const vid = parseInt(venueId, 10);
      const pid = packageId ? parseInt(packageId, 10) : null;
      if (Number.isFinite(vid) && vid > 0) {
        if (pid && Number.isFinite(pid)) {
          where.push(includeGeneral
            ? '(venue_id IS NULL OR (venue_id = ? AND (package_id IS NULL OR package_id = ?)))'
            : '(venue_id = ? AND (package_id IS NULL OR package_id = ?))');
          params.push(vid, pid);
        } else {
          where.push(includeGeneral ? '(venue_id IS NULL OR venue_id = ?)' : 'venue_id = ?');
          params.push(vid);
        }
      }
    }
    // 'school_visit' = materi umum + khusus School Visit; 'venue' = tanpa materi School Visit.
    if (courseType === SV) where.push('venue_id IS NULL');
    else if (courseType === 'venue') where.push("COALESCE(course_type, '') <> 'school_visit'");
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db.prepare(`
      SELECT * FROM portal_training_modules
      ${sqlWhere}
      ORDER BY CASE WHEN venue_id IS NULL THEN 0 WHEN package_id IS NULL THEN 1 ELSE 2 END, order_num, id
    `).all(...params);
    return rows.map(shapeModule);
  }

  findModule(id) {
    return this.db.prepare('SELECT * FROM portal_training_modules WHERE id = ?').get(id) || null;
  }

  moduleAttachmentFile(id) {
    const row = this.db.prepare('SELECT attachment_name, attachment_mime, attachment_data FROM portal_training_modules WHERE id = ?').get(id);
    if (!row || !row.attachment_data) return null;
    const match = String(row.attachment_data).match(/^data:([^;]+);base64,(.+)$/i);
    if (!match) return null;
    return {
      name: row.attachment_name || 'materi',
      mime: row.attachment_mime || match[1],
      buffer: Buffer.from(match[2], 'base64'),
    };
  }

  createModule(data) {
    const code = String(data.code || '').trim().toUpperCase()
      || `TRN-${Date.now().toString(36).toUpperCase().slice(-4)}`;
    const venueId = parseInt(data.venueId ?? data.venue_id, 10);
    const packageId = parseInt(data.packageId ?? data.package_id, 10);
    const lessonType = LESSON_TYPES.includes(data.lessonType ?? data.lesson_type)
      ? (data.lessonType ?? data.lesson_type)
      : (extractYoutubeId(data.youtubeUrl ?? data.youtube_url) ? 'video' : 'article');
    const ytRaw = String(data.youtubeUrl ?? data.youtube_url ?? '').trim();
    if (ytRaw && !extractYoutubeId(ytRaw)) {
      throw httpError('Link YouTube tidak valid. Contoh: https://www.youtube.com/watch?v=xxxxxxxxxxx');
    }
    const att = (data.attachmentData ?? data.attachment_data)
      ? normalizeModuleAttachment(data.attachmentData ?? data.attachment_data, data.attachmentName ?? data.attachment_name, data.attachmentMime ?? data.attachment_mime)
      : null;
    const quiz = sanitizeQuizQuestions(strictQuiz(data.quizQuestions ?? data.quiz_questions));
    const passingScore = Math.max(0, Math.min(100, parseInt(data.passingScore ?? data.passing_score, 10) || 70));
    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_training_modules
        (code, venue_id, package_id, lesson_type, youtube_url, attachment_name, attachment_data, attachment_mime,
         quiz_questions_json, passing_score, title, description, content, duration_minutes, order_num, required, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      Number.isFinite(venueId) && venueId > 0 ? venueId : null,
      Number.isFinite(venueId) && venueId > 0 && Number.isFinite(packageId) && packageId > 0 ? packageId : null,
      lessonType,
      ytRaw || null,
      att ? att.name : null,
      att ? att.data : null,
      att ? att.mime : null,
      JSON.stringify(quiz),
      passingScore,
      String(data.title || '').trim(),
      String(data.description || '').trim(),
      String(data.content || '').trim(),
      Math.max(1, parseInt(data.durationMinutes ?? data.duration_minutes, 10) || 15),
      parseInt(data.orderNum ?? data.order_num, 10) || 0,
      data.required === false ? 0 : 1,
      data.status === 'inactive' ? 'inactive' : 'active',
      timestamp,
      timestamp
    );
    if (isSv(data)) {
      this.db.prepare('UPDATE portal_training_modules SET course_type = ?, venue_id = NULL, package_id = NULL WHERE id = ?')
        .run(SV, inserted.lastInsertRowid);
    }
    return shapeModule(this.findModule(inserted.lastInsertRowid));
  }

  updateModule(id, data) {
    const current = this.findModule(id);
    if (!current) return null;
    const duration = data.durationMinutes ?? data.duration_minutes;
    const order = data.orderNum ?? data.order_num;
    const rawVenue = data.venueId ?? data.venue_id;
    const rawPkg = data.packageId ?? data.package_id;
    const venueId = rawVenue !== undefined
      ? (parseInt(rawVenue, 10) > 0 ? parseInt(rawVenue, 10) : null)
      : current.venue_id;
    const packageId = venueId && rawPkg !== undefined
      ? (parseInt(rawPkg, 10) > 0 ? parseInt(rawPkg, 10) : null)
      : (venueId ? current.package_id : null);
    const rawLesson = data.lessonType ?? data.lesson_type;
    const lessonType = rawLesson !== undefined
      ? (LESSON_TYPES.includes(rawLesson) ? rawLesson : current.lesson_type)
      : current.lesson_type;
    const rawYt = data.youtubeUrl ?? data.youtube_url;
    if (rawYt !== undefined && String(rawYt).trim() && !extractYoutubeId(rawYt)) {
      throw httpError('Link YouTube tidak valid.');
    }
    const youtubeUrl = rawYt !== undefined ? (String(rawYt).trim() || null) : current.youtube_url;
    let attName = current.attachment_name;
    let attData = current.attachment_data;
    let attMime = current.attachment_mime;
    if (data.clearAttachment) {
      attName = null;
      attData = null;
      attMime = null;
    } else if (data.attachmentData ?? data.attachment_data) {
      const att = normalizeModuleAttachment(data.attachmentData ?? data.attachment_data, data.attachmentName ?? data.attachment_name, data.attachmentMime ?? data.attachment_mime);
      attName = att.name;
      attData = att.data;
      attMime = att.mime;
    }
    const quizJson = (data.quizQuestions ?? data.quiz_questions) !== undefined
      ? JSON.stringify(sanitizeQuizQuestions(strictQuiz(data.quizQuestions ?? data.quiz_questions)))
      : current.quiz_questions_json;
    const passingScore = (data.passingScore ?? data.passing_score) !== undefined
      ? Math.max(0, Math.min(100, parseInt(data.passingScore ?? data.passing_score, 10) || 70))
      : (current.passing_score ?? 70);
    this.db.prepare(`
      UPDATE portal_training_modules
      SET code = ?, venue_id = ?, package_id = ?, lesson_type = ?, youtube_url = ?,
          attachment_name = ?, attachment_data = ?, attachment_mime = ?,
          quiz_questions_json = ?, passing_score = ?,
          title = ?, description = ?, content = ?, duration_minutes = ?,
          order_num = ?, required = ?, status = ?, updated_at = ?
      WHERE id = ?
    `).run(
      data.code !== undefined && String(data.code).trim() ? String(data.code).trim().toUpperCase() : current.code,
      venueId,
      packageId,
      lessonType,
      youtubeUrl,
      attName,
      attData,
      attMime,
      quizJson,
      passingScore,
      data.title !== undefined ? String(data.title).trim() : current.title,
      data.description !== undefined ? String(data.description).trim() : current.description,
      data.content !== undefined ? String(data.content).trim() : current.content,
      duration !== undefined ? Math.max(1, parseInt(duration, 10) || 15) : current.duration_minutes,
      order !== undefined ? parseInt(order, 10) || 0 : current.order_num,
      data.required !== undefined ? (data.required ? 1 : 0) : current.required,
      data.status !== undefined ? (data.status === 'inactive' ? 'inactive' : 'active') : current.status,
      nowIso(),
      id
    );
    if ((data.courseType ?? data.course_type) !== undefined) {
      this.db.prepare('UPDATE portal_training_modules SET course_type = ? WHERE id = ?').run(isSv(data) ? SV : null, id);
      if (isSv(data)) this.db.prepare('UPDATE portal_training_modules SET venue_id = NULL, package_id = NULL WHERE id = ?').run(id);
    }
    return shapeModule(this.findModule(id));
  }

  deleteModule(id) {
    const current = this.findModule(id);
    if (!current) return false;
    if (current.required && current.status === 'active') {
      const requiredActive = this.db.prepare(
        "SELECT COUNT(*) AS total FROM portal_training_modules WHERE required = 1 AND status = 'active'"
      ).get().total;
      if (requiredActive <= 1) throw httpError('Minimal satu modul wajib harus tetap aktif.', 409);
    }
    const used = this.db.prepare('SELECT COUNT(*) AS total FROM portal_teacher_training_progress WHERE module_id = ?').get(id).total
      + this.db.prepare('SELECT COUNT(*) AS total FROM portal_training_progress WHERE module_id = ?').get(id).total
      + this.db.prepare('SELECT COUNT(*) AS total FROM portal_training_quiz_attempts WHERE module_id = ?').get(id).total;
    if (used > 0) throw httpError('Modul sudah dikerjakan guru. Nonaktifkan saja agar riwayat tetap utuh.', 409);
    return this.db.prepare('DELETE FROM portal_training_modules WHERE id = ?').run(id).changes > 0;
  }

  // ------------------------------------------------- pemindahan data lama
  /**
   * Memindahkan pendaftar "fasilitator" lama menjadi data pelatihan guru.
   * Tidak menghapus apa pun: tabel lama tetap ada. Pendaftar yang belum
   * punya akun guru dibuatkan akun guru dengan email & kata sandi yang sama.
   */
  migrateLegacy() {
    if (this.migrated) return;
    this.migrated = true;
    this.cleanupWording();
    const hasLegacy = this.db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'portal_facilitators'"
    ).get();
    if (!hasLegacy) return;
    const rows = this.db.prepare(`
      SELECT f.* FROM portal_facilitators f
      WHERE NOT EXISTS (SELECT 1 FROM portal_teacher_trainings t WHERE t.legacy_facilitator_id = f.id)
    `).all();
    if (rows.length === 0) return;

    const run = this.db.transaction(() => {
      for (const f of rows) {
        let teacher = f.teacher_id ? teacherModel.findById(f.teacher_id) : null;
        if (!teacher) teacher = teacherModel.findByEmail(f.email);
        if (!teacher) {
          const ts = f.created_at || nowIso();
          const inserted = this.db.prepare(`
            INSERT INTO portal_teachers
              (name, email, password_hash, phone, teacher_code, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
          `).run(f.name, String(f.email).trim().toLowerCase(), f.password_hash, f.phone || null,
            teacherModel.generateTeacherCode(), ts, nowIso());
          teacher = teacherModel.findById(inserted.lastInsertRowid);
        }
        const existing = this.db.prepare('SELECT id FROM portal_teacher_trainings WHERE teacher_id = ?').get(teacher.id);
        if (existing) {
          this.db.prepare('UPDATE portal_teacher_trainings SET legacy_facilitator_id = ? WHERE id = ? AND legacy_facilitator_id IS NULL')
            .run(f.id, existing.id);
        } else {
          this.db.prepare(`
            INSERT INTO portal_teacher_trainings (
              teacher_id, status, training_base_fee, training_discount_pct, training_discount_amount,
              training_final_fee, member_tier, payment_status, payment_method, payment_channel_label,
              payment_target, sender_bank, sender_account_name, proof_reference, proof_note, proof_image,
              proof_hash, proof_cleared_at, paid_amount_reported, transfer_date, paid_at, verified_by,
              verified_at, payment_rejection_reason, province, city, preferred_venue_id,
              selected_topics_json, placement_venue_id, placed_at, training_completed_at, certified_at,
              certified_by, admin_notes, legacy_facilitator_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            teacher.id,
            LEGACY_STATUS[f.status] || 'training',
            Number(f.training_base_fee) || 0,
            Number(f.training_discount_pct) || 0,
            Number(f.training_discount_amount) || 0,
            Number(f.training_final_fee) || 0,
            f.member_tier || null,
            PAYMENT_LABEL[f.training_payment_status] ? f.training_payment_status : 'unpaid',
            f.training_payment_method || null,
            f.training_payment_channel_label || null,
            f.training_payment_target || null,
            f.sender_bank || null,
            f.sender_account_name || null,
            f.proof_reference || null,
            f.proof_note || null,
            f.proof_image || null,
            f.proof_hash || null,
            f.proof_cleared_at || null,
            f.paid_amount_reported || null,
            f.transfer_date || null,
            f.training_paid_at || null,
            f.training_verified_by || null,
            f.training_verified_at || null,
            f.training_rejection_reason || null,
            f.province || null,
            f.city || null,
            f.preferred_venue_id || null,
            f.selected_topics_json || '[]',
            f.venue_id || null,
            f.venue_id ? (f.approved_at || null) : null,
            f.training_completed_at || null,
            f.status === 'active' ? (f.approved_at || nowIso()) : null,
            f.approved_by || null,
            f.admin_notes || null,
            f.id,
            f.created_at || nowIso(),
            nowIso()
          );
        }
        // Progres modul & rekening honor ikut dipindahkan.
        this.db.prepare(`
          INSERT OR IGNORE INTO portal_teacher_training_progress (teacher_id, module_id, completed_at)
          SELECT ?, module_id, completed_at FROM portal_training_progress WHERE facilitator_id = ?
        `).run(teacher.id, f.id);
        if (f.payout_account_number) {
          this.db.prepare(`
            UPDATE portal_teachers
            SET payout_bank_name = COALESCE(NULLIF(payout_bank_name, ''), ?),
                payout_account_number = COALESCE(NULLIF(payout_account_number, ''), ?),
                payout_account_holder = COALESCE(NULLIF(payout_account_holder, ''), ?)
            WHERE id = ?
          `).run(f.payout_bank_name, f.payout_account_number, f.payout_account_holder, teacher.id);
        }
        // Tugas School Visit lama ikut dialihkan ke akun guru.
        this.db.prepare(`
          UPDATE portal_school_visits SET assigned_teacher_id = ?
          WHERE facilitator_id = ? AND assigned_teacher_id IS NULL
        `).run(teacher.id, f.id);
      }
    });
    run();
  }

  /**
   * Teks bawaan yang tersimpan di database (paket member, program, misi,
   * webinar, modul) masih memakai istilah lama. Diganti ke istilah guru.
   * Aman diulang: hanya baris yang masih memuat kata lama yang diubah.
   */
  cleanupWording() {
    const targets = [
      ['teacher_member_plans', 'perks_json'],
      ['teacher_member_webinars', 'speaker'],
      ['teacher_member_webinars', 'description'],
      ['portal_school_visit_programs', 'includes_json'],
      ['portal_school_visit_programs', 'benefits_json'],
      ['portal_school_visit_programs', 'description'],
      ['portal_school_visit_indicators', 'description'],
      ['portal_training_modules', 'title'],
      ['portal_training_modules', 'description'],
      ['portal_training_modules', 'content'],
    ];
    const swap = (col) => `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(${col},
      'Pelatihan Fasilitator', 'Pelatihan Guru Pemandu'),
      'fasilitator bersertifikat', 'guru pemandu'),
      'Fasilitator bersertifikat', 'Guru pemandu'),
      'Fasilitator', 'Guru Pemandu'),
      'fasilitator', 'guru pemandu')`;
    for (const [table, col] of targets) {
      const exists = this.db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col);
      if (!exists) continue;
      this.db.prepare(`UPDATE ${table} SET ${col} = ${swap(col)} WHERE ${col} LIKE '%asilitator%'`).run();
    }
  }

  // ---------------------------------------------- data kursus & sertifikat
  programCourses(teacher = null) {
    this.ensureModules();
    const venues = venueModel.listVenues({ status: 'active' });
    const allModules = this.listModules({ activeOnly: true });
    const enrollments = teacher ? this.listRowsByTeacher(teacher.id) : [];
    const byPair = new Map(enrollments.map((e) => [`${e.venue_id || 0}:${e.package_id || 0}`, e]));
    return venues.map((v) => {
      const pkgs = venueModel.listPackages(v.id, { activeOnly: true });
      const programs = pkgs.map((p) => {
        const rawPkg = this.db.prepare('SELECT training_fee FROM portal_venue_packages WHERE id = ?').get(p.id);
        const baseOverride = rawPkg && rawPkg.training_fee !== null && rawPkg.training_fee !== undefined
          ? Number(rawPkg.training_fee)
          : null;
        const fee = this.computeCourseFee(teacher, v.id, p.id, baseOverride);
        const mods = allModules.filter((m) => !m.courseType).filter((m) => !m.venueId || (Number(m.venueId) === Number(v.id) && (!m.packageId || Number(m.packageId) === Number(p.id))));
        const enrolledRow = byPair.get(`${v.id}:${p.id}`) || null;
        return {
          packageId: p.id,
          code: p.code,
          name: p.name,
          description: p.description || '',
          trainingFee: fee.baseFee,
          feePreview: fee,
          feeSet: baseOverride !== null,
          moduleCount: mods.length,
          specificModuleCount: mods.filter((m) => Number(m.venueId) === Number(v.id)).length,
          enrollmentId: enrolledRow ? enrolledRow.id : null,
          enrollmentStatus: enrolledRow ? enrolledRow.status : 'none',
          paymentStatus: enrolledRow ? enrolledRow.payment_status : null,
          isCertified: validity.isCertActive(this.db, enrolledRow),
          certificateNumber: enrolledRow ? (enrolledRow.certificate_number || null) : null,
        };
      });
      const region = v.city ? regionsData.findRegion(v.city, v.province || '') : null;
      return {
        venueId: v.id,
        venueCode: v.code,
        venueName: v.name,
        venueKind: v.kind || 'Eduventure',
        city: v.city || null,
        province: v.province || (region ? region.province : null),
        latitude: Number.isFinite(Number(v.latitude)) && v.latitude !== null ? Number(v.latitude) : null,
        longitude: Number.isFinite(Number(v.longitude)) && v.longitude !== null ? Number(v.longitude) : null,
        programs,
        // Pendaftaran lama tingkat wisata (tanpa program) tetap dibaca di sini.
        ...this.venueCourse(teacher, v.id, byPair, allModules),
        // Biaya per program: dianggap siap bila setiap program sudah punya biaya pelatihan.
        venueFeeSet: programs.length > 0 && programs.every((p) => p.feeSet),
      };
    });
  }

  /** Ringkasan pendaftaran tingkat wisata (tanpa program tertentu). */
  venueCourse(teacher, venueId, byPair, allModules) {
    const fee = this.computeCourseFee(teacher, venueId, null);
    const row = byPair.get(`${venueId}:0`) || null;
    const mods = allModules.filter((m) => !m.courseType && (!m.venueId || Number(m.venueId) === Number(venueId)));
    const venueRaw = this.db.prepare('SELECT training_fee FROM portal_venues WHERE id = ?').get(venueId);
    return {
      ...this.venueTraining(venueId),
      quizCount: mods.reduce((n, m) => n + (m.quizQuestions || []).length, 0),
      certExpired: Boolean(row && row.status === 'certified' && !validity.isCertActive(this.db, row)),
      trainingFee: fee.baseFee,
      venueFeeSet: Boolean(venueRaw && venueRaw.training_fee !== null && venueRaw.training_fee !== undefined),
      feePreview: fee,
      moduleCount: mods.length,
      specificModuleCount: mods.filter((m) => Number(m.venueId) === Number(venueId)).length,
      // Judul materi saja (tanpa isi) agar fasilitator tahu isi kelas sebelum mendaftar.
      moduleOutline: mods.map((m) => ({
        id: m.id,
        title: m.title,
        lessonType: m.lessonType,
        durationMinutes: m.durationMinutes,
        quizCount: (m.quizQuestions || []).length,
        isSpecific: Number(m.venueId) === Number(venueId),
      })),
      enrollmentId: row ? row.id : null,
      enrollmentStatus: row ? row.status : 'none',
      paymentStatus: row ? row.payment_status : null,
      isCertified: validity.isCertActive(this.db, row),
      certificateNumber: row ? (row.certificate_number || null) : null,
    };
  }

  /** Cara pelatihan satu wisata: online, offline, atau keduanya + masa berlaku sertifikat. */
  venueTraining(venueId) {
    const v = venueId ? this.db.prepare(
      'SELECT training_mode, training_location, training_schedule FROM portal_venues WHERE id = ?'
    ).get(venueId) : null;
    return {
      trainingMode: v && CLASS_MODES.includes(v.training_mode) ? v.training_mode : 'online',
      trainingLocation: (v && v.training_location) || '',
      trainingSchedule: (v && v.training_schedule) || '',
      certValidMonths: validity.venueValidMonths(this.db, venueId),
    };
  }

  updateVenueTraining(venueId, data = {}) {
    const venue = venueModel.findVenueById(parseInt(venueId, 10));
    if (!venue) throw httpError('Tempat wisata tidak ditemukan.', 404);
    const current = this.venueTraining(venue.id);
    const mode = CLASS_MODES.includes(data.trainingMode) ? data.trainingMode : current.trainingMode;
    const location = data.trainingLocation !== undefined ? String(data.trainingLocation || '').trim().slice(0, 200) : current.trainingLocation;
    const schedule = data.trainingSchedule !== undefined ? String(data.trainingSchedule || '').trim().slice(0, 200) : current.trainingSchedule;
    let months = current.certValidMonths;
    if (data.certValidMonths !== undefined && data.certValidMonths !== '') {
      months = parseInt(data.certValidMonths, 10);
      if (!Number.isFinite(months) || months < 0 || months > 120) throw httpError('Masa berlaku diisi 0 sampai 120 bulan.');
    }
    if (mode !== 'online' && location.length < 3) throw httpError('Isi tempat pelatihan offline.');
    this.db.prepare(
      'UPDATE portal_venues SET training_mode = ?, training_location = ?, training_schedule = ?, cert_valid_months = ? WHERE id = ?'
    ).run(mode, location || null, schedule || null, months, venue.id);
    if (data.trainingFee !== undefined) this.updateCourseFee(venue.id, null, data.trainingFee);
    return { venueId: venue.id, ...this.venueTraining(venue.id) };
  }

  svTraining() {
    const s = validity.svSettings(this.db);
    const months = Number(s.certValidMonths);
    return {
      trainingMode: CLASS_MODES.includes(s.trainingMode) ? s.trainingMode : 'online',
      trainingLocation: s.trainingLocation || '',
      trainingSchedule: s.trainingSchedule || '',
      certValidMonths: Number.isFinite(months) ? months : validity.DEFAULT_VALID_MONTHS,
    };
  }

  updateSvTraining(data = {}) {
    const current = this.svTraining();
    const mode = CLASS_MODES.includes(data.trainingMode) ? data.trainingMode : current.trainingMode;
    const location = String(data.trainingLocation ?? current.trainingLocation).trim().slice(0, 200);
    const schedule = String(data.trainingSchedule ?? current.trainingSchedule).trim().slice(0, 200);
    let months = current.certValidMonths;
    if (data.certValidMonths !== undefined && data.certValidMonths !== '') {
      months = parseInt(data.certValidMonths, 10);
      if (!Number.isFinite(months) || months < 0 || months > 120) throw httpError('Masa berlaku diisi 0 sampai 120 bulan.');
    }
    if (mode !== 'online' && location.length < 3) throw httpError('Isi tempat pelatihan offline.');
    const stored = validity.svSettings(this.db);
    let fee = stored.trainingFee ?? null;
    if (data.trainingFee !== undefined) fee = data.trainingFee === '' || data.trainingFee === null ? null : Math.max(0, parseInt(data.trainingFee, 10) || 0);
    this.db.prepare('INSERT INTO subscription_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(validity.SV_META, JSON.stringify({
        trainingMode: mode, trainingLocation: location, trainingSchedule: schedule, certValidMonths: months, trainingFee: fee,
      }));
    return this.svTraining();
  }

  trainingConfig(row) {
    return row.course_type === SV ? this.svTraining() : this.venueTraining(row.venue_id);
  }

  feeForRow(teacher, row) {
    if (row.course_type !== SV) return this.computeCourseFee(teacher, row.venue_id, row.package_id);
    return this.computeCourseFee(teacher, null, null, this.svBaseFee(row.package_id));
  }

  /** Program School Visit (aktif) untuk pelatihan per program. */
  svProgram(id) {
    return this.db.prepare("SELECT * FROM portal_school_visit_programs WHERE id = ? AND status = 'active'").get(id) || null;
  }

  /** Biaya dasar pelatihan School Visit: biaya program > biaya umum School Visit > tarif umum. */
  svBaseFee(programId = null) {
    if (programId) {
      const p = this.db.prepare('SELECT training_fee FROM portal_school_visit_programs WHERE id = ?').get(programId);
      if (p && p.training_fee !== null && p.training_fee !== undefined) return Number(p.training_fee);
    }
    return validity.svSettings(this.db).trainingFee ?? null;
  }

  /** Program School Visit beserta biaya & status pendaftaran fasilitator ini. */
  svPrograms(teacher = null) {
    const rows = teacher ? this.listRowsByTeacher(teacher.id).filter((r) => r.course_type === SV) : [];
    return this.db.prepare("SELECT * FROM portal_school_visit_programs WHERE status = 'active' ORDER BY order_num, id").all().map((p) => {
      const fee = this.computeCourseFee(teacher, null, null, this.svBaseFee(p.id));
      const row = rows.find((r) => Number(r.package_id) === Number(p.id)) || null;
      return {
        packageId: p.id,
        code: p.code,
        name: p.title,
        description: p.description || '',
        trainingFee: fee.baseFee,
        feeSet: p.training_fee !== null && p.training_fee !== undefined,
        feePreview: fee,
        enrollmentId: row ? row.id : null,
        enrollmentStatus: row ? row.status : 'none',
        paymentStatus: row ? row.payment_status : null,
        isCertified: validity.isCertActive(this.db, row),
        certificateNumber: row ? (row.certificate_number || null) : null,
      };
    });
  }

  /** Ringkasan kelas School Visit untuk katalog fasilitator & Admin. */
  svCourse(teacher = null) {
    const svRows = teacher ? this.listRowsByTeacher(teacher.id).filter((r) => r.course_type === SV) : [];
    const row = svRows.find((r) => validity.isCertActive(this.db, r)) || svRows[0] || null;
    const mods = this.listModules({ activeOnly: true, courseType: SV });
    const fee = this.feeForRow(teacher, { course_type: SV });
    const programs = this.svPrograms(teacher);
    return {
      ...this.svTraining(),
      feePreview: fee,
      trainingFee: fee.baseFee,
      programs,
      venueFeeSet: programs.length > 0 && programs.every((p) => p.feeSet),
      moduleCount: mods.length,
      specificModuleCount: mods.filter((m) => m.courseType === SV).length,
      quizCount: mods.reduce((n, m) => n + (m.quizQuestions || []).length, 0),
      enrollmentId: row ? row.id : null,
      isCertified: validity.isCertActive(this.db, row),
      certExpired: Boolean(row && row.status === 'certified' && !validity.isCertActive(this.db, row)),
      certExpiresAt: row && row.status === 'certified' && validity.expiryOf(this.db, row) !== validity.NO_EXPIRY ? validity.expiryOf(this.db, row) : null,
    };
  }

  isSvCertified(teacherId) {
    return this.listRowsByTeacher(teacherId).some((r) => r.course_type === SV && validity.isCertActive(this.db, r));
  }

  /**
   * Terkunci = fasilitator pernah bersertifikat untuk kegiatan ini, tetapi semuanya sudah
   * habis masa berlaku. Berlaku juga untuk tugas yang sudah diterima.
   */
  lockedFor(teacherId, sourceType, venueId = null) {
    const rows = this.listRowsByTeacher(teacherId).filter((r) => r.status === 'certified' && (sourceType === 'school_visit'
      ? r.course_type === SV
      : Number(r.venue_id) === Number(venueId) || Number(r.placement_venue_id) === Number(venueId)));
    return rows.length > 0 && !rows.some((r) => validity.isCertActive(this.db, r));
  }

  /** Kelas yang diikuti satu pendaftaran: 'online' atau 'offline'. */
  classModeOf(row) {
    if (row.via_code) return 'online';
    const mode = this.trainingConfig(row).trainingMode;
    if (mode !== 'both') return mode;
    return row.class_mode === 'offline' ? 'offline' : 'online';
  }

  /** Biaya dasar satu wisata: biaya wisata > biaya program tertinggi > tarif umum. */
  venueBaseFee(venueId) {
    const v = this.db.prepare('SELECT training_fee FROM portal_venues WHERE id = ?').get(venueId);
    if (v && v.training_fee !== null && v.training_fee !== undefined) return Number(v.training_fee);
    const p = this.db.prepare(
      "SELECT MAX(training_fee) AS fee FROM portal_venue_packages WHERE venue_id = ? AND training_fee IS NOT NULL AND status = 'active'"
    ).get(venueId);
    return p && p.fee !== null && p.fee !== undefined ? Number(p.fee) : null;
  }

  updateCourseFee(venueId, packageId, trainingFee) {
    if (String(venueId) === 'sv') {
      const program = this.db.prepare('SELECT id FROM portal_school_visit_programs WHERE id = ?').get(parseInt(packageId, 10));
      if (!program) throw httpError('Program School Visit tidak ditemukan.', 404);
      const val = trainingFee === null || trainingFee === '' || trainingFee === undefined ? null : Math.max(0, parseInt(trainingFee, 10) || 0);
      this.db.prepare('UPDATE portal_school_visit_programs SET training_fee = ?, updated_at = ? WHERE id = ?').run(val, nowIso(), program.id);
      return { venueId: 'sv', packageId: program.id, trainingFee: val };
    }
    if (!packageId || Number(packageId) === 0) {
      const venue = venueModel.findVenueById(parseInt(venueId, 10));
      if (!venue) throw httpError('Tempat wisata tidak ditemukan.', 404);
      const fee = trainingFee === null || trainingFee === '' || trainingFee === undefined ? null : Math.max(0, parseInt(trainingFee, 10) || 0);
      this.db.prepare('UPDATE portal_venues SET training_fee = ? WHERE id = ?').run(fee, venue.id);
      return { venueId: venue.id, packageId: null, trainingFee: fee };
    }
    const pkg = venueModel.findPackage(parseInt(packageId, 10), parseInt(venueId, 10));
    if (!pkg) throw httpError('Program wisata tidak ditemukan.', 404);
    const val = trainingFee === null || trainingFee === '' ? null : Math.max(0, parseInt(trainingFee, 10) || 0);
    this.db.prepare('UPDATE portal_venue_packages SET training_fee = ?, updated_at = ? WHERE id = ? AND venue_id = ?')
      .run(val, nowIso(), pkg.id, pkg.venue_id);
    return { venueId: pkg.venue_id, packageId: pkg.id, trainingFee: val };
  }

  computeCourseFee(teacher, venueId = null, packageId = null, explicitBase = undefined) {
    let baseFee = explicitBase;
    if (baseFee === undefined && venueId && !packageId) {
      baseFee = this.venueBaseFee(venueId);
    }
    if (baseFee === undefined && venueId && packageId) {
      const pkgRow = this.db.prepare('SELECT training_fee FROM portal_venue_packages WHERE id = ? AND venue_id = ?').get(packageId, venueId);
      baseFee = (pkgRow && pkgRow.training_fee !== null && pkgRow.training_fee !== undefined)
        ? Number(pkgRow.training_fee)
        : null;
    }
    const base = baseFee !== null && baseFee !== undefined ? Math.max(0, Number(baseFee) || 0) : teacherMemberModel.getConfig().trainingBaseFee;
    if (!teacher) {
      return { baseFee: base, discountPct: 0, discountAmount: 0, finalFee: base, memberTier: null, memberTierLabel: null, isMemberActive: false };
    }
    const membership = teacherMemberModel.resolveMembership(teacher);
    const discountPct = membership.isMemberActive ? membership.trainingDiscountPct : 0;
    const discountAmount = Math.round((base * discountPct) / 100);
    return {
      baseFee: base,
      discountPct,
      discountAmount,
      finalFee: Math.max(0, base - discountAmount),
      memberTier: membership.tier,
      memberTierLabel: membership.tierLabel,
      isMemberActive: membership.isMemberActive,
    };
  }

  getCertificateTemplate() {
    const cfgRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'facilitator_cert_template_json'").get();
    const imgRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'facilitator_cert_image_data'").get();
    const stampRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'facilitator_cert_image_at'").get();
    let raw = {};
    try { raw = cfgRow ? JSON.parse(cfgRow.value || '{}') : {}; } catch (e) { raw = {}; }
    const clampPct = (v, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(4, Math.min(28, Math.round(n))) : fb;
    };
    const stamp = stampRow ? String(stampRow.value || '').replace(/[^0-9]/g, '') : '';
    const hasImage = Boolean(imgRow && imgRow.value);
    return {
      ...DEFAULT_CERT_TEMPLATE,
      ...raw,
      orientation: raw.orientation === 'portrait' ? 'portrait' : 'landscape',
      safeTopPct: clampPct(raw.safeTopPct, DEFAULT_CERT_TEMPLATE.safeTopPct),
      safeRightPct: clampPct(raw.safeRightPct, DEFAULT_CERT_TEMPLATE.safeRightPct),
      safeBottomPct: clampPct(raw.safeBottomPct, DEFAULT_CERT_TEMPLATE.safeBottomPct),
      safeLeftPct: clampPct(raw.safeLeftPct, DEFAULT_CERT_TEMPLATE.safeLeftPct),
      qrPosition: ['bottom-right', 'bottom-left', 'bottom-center'].includes(raw.qrPosition) ? raw.qrPosition : 'bottom-right',
      showQr: raw.showQr === undefined ? true : Boolean(raw.showQr),
      hasImage,
      imageUrl: hasImage ? `/api/v1/public/training-certificate/template?v=${stamp}` : null,
    };
  }

  saveCertificateTemplate(data = {}) {
    const current = this.getCertificateTemplate();
    const ts = nowIso();
    if (data.clearImage) {
      this.db.prepare("DELETE FROM subscription_meta WHERE key IN ('facilitator_cert_image_data', 'facilitator_cert_image_at')").run();
    } else if (data.imageData) {
      const img = String(data.imageData).trim();
      if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(img)) {
        throw httpError('Gambar template sertifikat harus berupa PNG, JPG, atau WEBP.');
      }
      if (img.length > 6 * 1024 * 1024) {
        throw httpError('Ukuran file template sertifikat maksimal 4,5 MB.');
      }
      this.db.prepare('INSERT INTO subscription_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('facilitator_cert_image_data', img);
      this.db.prepare('INSERT INTO subscription_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('facilitator_cert_image_at', ts);
    }
    const clampPct = (v, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(4, Math.min(28, Math.round(n))) : fb;
    };
    const nextCfg = {
      orientation: (data.orientation ?? current.orientation) === 'portrait' ? 'portrait' : 'landscape',
      safeTopPct: clampPct(data.safeTopPct, current.safeTopPct),
      safeRightPct: clampPct(data.safeRightPct, current.safeRightPct),
      safeBottomPct: clampPct(data.safeBottomPct, current.safeBottomPct),
      safeLeftPct: clampPct(data.safeLeftPct, current.safeLeftPct),
      textColor: /^#[0-9a-f]{6}$/i.test(String(data.textColor || '')) ? String(data.textColor) : current.textColor,
      accentColor: /^#[0-9a-f]{6}$/i.test(String(data.accentColor || '')) ? String(data.accentColor) : current.accentColor,
      orgTitle: String(data.orgTitle ?? current.orgTitle).trim().slice(0, 80) || DEFAULT_CERT_TEMPLATE.orgTitle,
      headline: String(data.headline ?? current.headline).trim().slice(0, 80) || DEFAULT_CERT_TEMPLATE.headline,
      subtitle: String(data.subtitle ?? current.subtitle).trim().slice(0, 120) || DEFAULT_CERT_TEMPLATE.subtitle,
      signerName: String(data.signerName ?? current.signerName).trim().slice(0, 80) || DEFAULT_CERT_TEMPLATE.signerName,
      signerRole: String(data.signerRole ?? current.signerRole).trim().slice(0, 80) || DEFAULT_CERT_TEMPLATE.signerRole,
      qrPosition: ['bottom-right', 'bottom-left', 'bottom-center'].includes(data.qrPosition) ? data.qrPosition : current.qrPosition,
      showQr: data.showQr !== undefined ? Boolean(data.showQr) : current.showQr,
    };
    this.db.prepare('INSERT INTO subscription_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('facilitator_cert_template_json', JSON.stringify(nextCfg));
    return this.getCertificateTemplate();
  }

  certTemplateImage() {
    const row = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'facilitator_cert_image_data'").get();
    if (!row || !row.value) return null;
    const match = String(row.value).match(/^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/i);
    if (!match) return null;
    return { mime: match[1], buffer: Buffer.from(match[2], 'base64') };
  }

  verifyCertificate(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { valid: false };
    const row = this.db.prepare("SELECT * FROM portal_teacher_trainings WHERE certificate_code = ? AND status = 'certified'").get(clean);
    if (!row) return { valid: false };
    const shaped = this.shape(row, { withProgress: false });
    return {
      valid: shaped.isCertified,
      expired: shaped.certExpired,
      expiresAt: shaped.certExpiresAt,
      certificateNumber: row.certificate_number,
      certificateCode: row.certificate_code,
      teacherName: shaped.teacher ? shaped.teacher.name : '',
      venueName: shaped.course ? shaped.course.venueName : '',
      programName: shaped.course ? shaped.course.packageName : '',
      certifiedAt: row.certified_at,
      certifiedBy: row.certified_by || 'Admin Kidversa',
    };
  }

  // ------------------------------------------------------------- data guru
  listRowsByTeacher(teacherId) {
    this.migrateLegacy();
    return this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE teacher_id = ? ORDER BY updated_at DESC, id DESC').all(teacherId);
  }

  findRowByTeacher(teacherId, trainingId = null) {
    this.migrateLegacy();
    if (trainingId) {
      return this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE id = ? AND teacher_id = ?').get(trainingId, teacherId) || null;
    }
    return this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE teacher_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1').get(teacherId) || null;
  }

  findRowByCourse(teacherId, venueId = null, packageId = null, courseType = null) {
    this.migrateLegacy();
    const vid = venueId ? parseInt(venueId, 10) : 0;
    const pid = packageId ? parseInt(packageId, 10) : 0;
    return this.db.prepare(
      "SELECT * FROM portal_teacher_trainings WHERE teacher_id = ? AND COALESCE(venue_id, 0) = ? AND COALESCE(package_id, 0) = ? AND COALESCE(course_type, '') = ? LIMIT 1"
    ).get(teacherId, vid, pid, courseType || '') || null;
  }

  requireRow(teacherId, trainingId = null) {
    const row = this.findRowByTeacher(teacherId, trainingId);
    if (!row) throw httpError('Guru belum mendaftar Program Pelatihan Fasilitator tersebut.', 404);
    return row;
  }

  progressFor(trainingOrTeacherId, maybeTeacherId = null) {
    this.ensureModules();
    const row = (trainingOrTeacherId && typeof trainingOrTeacherId === 'object')
      ? trainingOrTeacherId
      : this.findRowByTeacher(maybeTeacherId ?? trainingOrTeacherId);
    const trainingId = row ? row.id : 0;
    const teacherId = row ? row.teacher_id : trainingOrTeacherId;
    const modules = this.listModules({
      activeOnly: true,
      venueId: row ? row.venue_id : null,
      packageId: row ? row.package_id : null,
      includeGeneral: true,
      courseType: row && row.course_type === SV ? SV : 'venue',
    });
    const done = trainingId
      ? this.db.prepare(
        'SELECT module_id, score, passed, completed_at FROM portal_teacher_training_progress WHERE training_id = ? OR (training_id IS NULL AND teacher_id = ?)'
      ).all(trainingId, teacherId)
      : this.db.prepare(
        'SELECT module_id, score, passed, completed_at FROM portal_teacher_training_progress WHERE teacher_id = ?'
      ).all(teacherId);
    const byId = new Map(done.filter((x) => Number(x.passed ?? 1) === 1).map((item) => [item.module_id, item]));
    const rows = modules.map((module) => ({
      ...hideAnswers(module),
      completed: byId.has(module.id),
      score: byId.has(module.id) ? byId.get(module.id).score : null,
      completedAt: byId.has(module.id) ? byId.get(module.id).completed_at : null,
    }));
    const required = rows.filter((r) => r.required);
    const requiredCompleted = required.filter((r) => r.completed).length;
    return {
      modules: rows,
      requiredTotal: required.length,
      requiredCompleted,
      total: rows.length,
      completed: rows.filter((r) => r.completed).length,
      allRequiredCompleted: required.length > 0 && requiredCompleted >= required.length,
    };
  }

  /** Bentuk data pelatihan untuk API (guru & admin). */
  shape(row, { withProgress = true, teacher = null } = {}) {
    if (!row) return null;
    const allMethods = subscriptionModel.listPaymentMethods({ includeInactive: true });
    const method = row.payment_method ? allMethods.find((m) => m.code === row.payment_method) || null : null;
    const courseVenue = row.venue_id ? venueModel.findVenueById(row.venue_id) : null;
    const coursePkg = row.venue_id && row.package_id ? venueModel.findPackage(row.package_id, row.venue_id) : null;
    const placement = row.placement_venue_id ? venueModel.findVenueById(row.placement_venue_id) : null;
    const preferred = row.preferred_venue_id ? venueModel.findVenueById(row.preferred_venue_id) : null;
    const t = teacher || teacherModel.findById(row.teacher_id);
    const progress = withProgress ? this.progressFor(row) : null;
    const certActive = validity.isCertActive(this.db, row);
    const certExpired = row.status === 'certified' && !certActive;
    const expiry = row.status === 'certified' ? validity.expiryOf(this.db, row) : null;
    const expiresAt = expiry && expiry !== validity.NO_EXPIRY ? expiry : null;
    const daysLeft = expiresAt
      ? Math.round((Date.parse(expiresAt) - Date.parse(validity.todayLocal())) / 86400000)
      : null;
    return {
      id: row.id,
      teacherId: row.teacher_id,
      venueId: row.venue_id || null,
      packageId: row.package_id || null,
      courseType: row.course_type === SV ? SV : 'venue',
      course: row.course_type === SV ? (() => {
        const prog = row.package_id ? this.db.prepare('SELECT code, title FROM portal_school_visit_programs WHERE id = ?').get(row.package_id) : null;
        return {
          venueId: null, venueCode: null, venueName: 'School Visit Kidversa',
          packageId: row.package_id || null,
          packageCode: prog ? prog.code : null,
          packageName: prog ? prog.title : 'Semua program School Visit',
        };
      })() : {
        venueId: row.venue_id || null,
        venueCode: courseVenue ? courseVenue.code : null,
        venueName: courseVenue ? courseVenue.name : 'Semua Wisata (Umum)',
        packageId: row.package_id || null,
        packageCode: coursePkg ? coursePkg.code : null,
        packageName: coursePkg ? coursePkg.name : (courseVenue ? 'Semua program wisata ini' : 'Semua Program'),
      },
      teacher: t ? {
        id: t.id,
        name: t.name,
        email: t.email,
        phone: t.phone || null,
        teacherCode: t.teacher_code || null,
        schoolName: t.school_name || null,
        payoutBankName: t.payout_bank_name || null,
        payoutAccountNumber: t.payout_account_number || null,
        payoutAccountHolder: t.payout_account_holder || null,
      } : null,
      status: row.status,
      statusLabel: certExpired ? 'Sertifikat kedaluwarsa' : (STATUS_LABEL[row.status] || row.status),
      isCertified: certActive,
      certExpired,
      certExpiresAt: expiresAt,
      certDaysLeft: daysLeft,
      certExpiringSoon: certActive && daysLeft !== null && daysLeft <= validity.RENEW_NOTICE_DAYS,
      classMode: this.classModeOf(row),
      viaCode: row.via_code || null,
      venueTraining: this.trainingConfig(row),
      scores: withProgress ? this.scoreRecap(row, progress.modules) : null,
      certificateNumber: row.certificate_number || null,
      certificateCode: row.certificate_code || null,
      fee: {
        baseFee: Number(row.training_base_fee) || 0,
        discountPct: Number(row.training_discount_pct) || 0,
        discountAmount: Number(row.training_discount_amount) || 0,
        finalFee: Number(row.training_final_fee) || 0,
        memberTier: row.member_tier || null,
      },
      payment: {
        status: row.payment_status,
        statusLabel: PAYMENT_LABEL[row.payment_status] || row.payment_status,
        isSettled: ['paid', 'waived'].includes(row.payment_status),
        method: row.payment_method || null,
        channelLabel: row.payment_channel_label || (method ? method.label : null),
        target: row.payment_target || null,
        bankDetails: method ? {
          code: method.code,
          bankName: method.bankName || method.label,
          accountNumber: method.accountNumber || method.prefix || '',
          accountHolder: method.accountHolder || 'PT Kidversa Edukasi Nusantara',
        } : null,
        senderBank: row.sender_bank || null,
        senderAccountName: row.sender_account_name || null,
        proofReference: row.proof_reference || null,
        proofNote: row.proof_note || null,
        proofImage: row.proof_image || null,
        proofHash: row.proof_hash || null,
        proofClearedAt: row.proof_cleared_at || null,
        paidAmountReported: row.paid_amount_reported || null,
        transferDate: row.transfer_date || null,
        paidAt: row.paid_at || null,
        verifiedBy: row.verified_by || null,
        verifiedAt: row.verified_at || null,
        rejectionReason: row.payment_rejection_reason || null,
      },
      preferences: {
        province: row.province || null,
        city: row.city || null,
        preferredVenueId: row.preferred_venue_id || null,
        preferredVenue: venueBrief(preferred),
        selectedTopics: topicsData.sanitizeTopicCodes(safeJsonArray(row.selected_topics_json))
          .map((code) => ({ code, name: topicsData.topicName(code) })),
      },
      placement: placement ? { venue: venueBrief(placement), placedAt: row.placed_at || null } : null,
      progress,
      trainingCompletedAt: row.training_completed_at || null,
      certifiedAt: row.certified_at || null,
      certifiedBy: row.certified_by || null,
      adminNotes: row.admin_notes || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Panduan lokasi untuk Portal Fasilitator:
   *   - origin    : titik asal (wilayah tugas terakhir, atau kota sekolah guru).
   *   - schoolVisit.programs : program School Visit aktif (tim datang ke sekolah).
   *   - schoolVisit.stops    : kota-kota sekolah yang sedang meminta School Visit
   *                            (tim datang ke sekolah, berkeliling antarsekolah).
   * Koordinat kota memakai titik wisata di kota yang sama bila ada; bila tidak,
   * memakai ibu kota provinsi (perkiraan, ditandai approx: true).
   */
  locationGuide(teacher, rows = []) {
    const venues = venueModel.listVenues({ status: 'active' });
    const sameCity = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const coordFor = (city, province) => {
      if (city) {
        const v = venues.find((x) => sameCity(x.city, city) && Number.isFinite(Number(x.latitude)) && x.latitude !== null);
        if (v) {
          const r = regionsData.findRegion(city, province || "");
          return { lat: Number(v.latitude), lng: Number(v.longitude), approx: false, province: v.province || (r ? r.province : null) };
        }
        const region = regionsData.findRegion(city, province || '');
        if (region) return { lat: region.lat, lng: region.lng, approx: true, province: region.province };
      }
      if (province) {
        const p = regionsData.findProvince(province);
        if (p) return { lat: p.lat, lng: p.lng, approx: true, province: p.name };
      }
      return null;
    };

    // ---- titik asal
    const withRegion = rows.find((r) => r.city || r.province) || null;
    let origin = null;
    if (withRegion) {
      const c = coordFor(withRegion.city, withRegion.province);
      if (c) origin = { source: 'region', label: [withRegion.city, withRegion.province].filter(Boolean).join(', '), city: withRegion.city || null, province: withRegion.province || c.province || null, ...c };
    }
    if (!origin && teacher && teacher.city) {
      const c = coordFor(teacher.city, '');
      if (c) origin = { source: 'school', label: teacher.city, city: teacher.city, province: c.province || null, ...c };
    }

    // ---- School Visit: program & kota tujuan (tentatif)
    let programs = [];
    let stops = [];
    try {
      programs = this.db.prepare(`
        SELECT id, code, title, description, duration_minutes, max_participants, price, category
        FROM portal_school_visit_programs WHERE status = 'active' ORDER BY order_num, id
      `).all().map((p) => {
        const cat = SV_CATEGORIES.find((c) => c.code === p.category) || null;
        return {
          id: p.id,
          code: p.code,
          title: p.title,
          description: p.description || '',
          durationMinutes: p.duration_minutes,
          maxParticipants: p.max_participants,
          categoryLabel: cat ? cat.label : null,
        };
      });
      const today = nowIso().slice(0, 10);
      const visits = this.db.prepare(`
        SELECT v.id, v.city, v.status, v.preferred_date, v.scheduled_date, v.participants, p.title AS program_title
        FROM portal_school_visits v
        LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
        WHERE v.status IN ('submitted', 'approved')
      `).all().filter((v) => {
        const d = v.scheduled_date || v.preferred_date;
        return !d || String(d).slice(0, 10) >= today;
      });
      const byCity = new Map();
      for (const v of visits) {
        const key = String(v.city || 'Belum ditentukan').trim();
        if (!byCity.has(key)) byCity.set(key, []);
        byCity.get(key).push(v);
      }
      stops = [...byCity.entries()].map(([city, list]) => {
        const c = city !== 'Belum ditentukan' ? coordFor(city, '') : null;
        const dates = list.map((v) => v.scheduled_date || v.preferred_date).filter(Boolean).sort();
        return {
          city,
          province: c ? c.province || null : null,
          lat: c ? c.lat : null,
          lng: c ? c.lng : null,
          approx: c ? c.approx : true,
          requestCount: list.length,
          participants: list.reduce((s, v) => s + (Number(v.participants) || 0), 0),
          programTitles: [...new Set(list.map((v) => v.program_title).filter(Boolean))],
          earliestDate: dates[0] || null,
          latestDate: dates[dates.length - 1] || null,
          hasScheduled: list.some((v) => v.status === 'approved' && v.scheduled_date),
        };
      }).sort((a, b) => String(a.earliestDate || '9999').localeCompare(String(b.earliestDate || '9999')));
    } catch (err) {
      programs = [];
      stops = [];
    }

    return { origin, schoolVisit: { programs, stops } };
  }

  /** Ringkasan untuk halaman guru: semua kursus Wisata->Program, enrollment guru, LMS, & sertifikat. */
  overviewForTeacher(teacher, { trainingId = null } = {}) {
    const allRows = this.listRowsByTeacher(teacher.id);
    const activeRow = trainingId
      ? (allRows.find((r) => Number(r.id) === Number(trainingId)) || allRows[0] || null)
      : (allRows[0] || null);
    const feePreview = this.computeCourseFee(teacher, activeRow ? activeRow.venue_id : null, activeRow ? activeRow.package_id : null);
    return {
      enrolled: allRows.length > 0,
      training: activeRow ? this.shape(activeRow, { teacher }) : null,
      enrollments: allRows.map((r) => this.shape(r, { withProgress: false, teacher })),
      courses: this.programCourses(teacher),
      svCourse: this.svCourse(teacher),
      locations: this.locationGuide(teacher, allRows),
      certificateTemplate: this.getCertificateTemplate(),
      feePreview,
      modules: activeRow ? null : this.listModules({ activeOnly: true }).map(hideAnswers),
      venues: venueModel.listVenues({ status: 'active' }).map(venueBrief),
      topics: topicsData.TOPICS,
      bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: false }),
    };
  }

  /**
   * Guru mendaftar pelatihan spesifik per (Wisata, Program).
   * Bila guru sudah tersertifikasi di Wisata/Program lain, pendaftaran baru tetap dikenai
   * biaya pelatihan terpisah untuk Wisata/Program baru tersebut.
   */
  enroll(teacher, data = {}) {
    const venueIdRaw = data.venueId ?? data.venue_id ?? data.preferredVenueId ?? data.preferred_venue_id;
    const packageIdRaw = data.packageId ?? data.package_id;
    const courseType = isSv(data) ? SV : null;
    const venueId = !courseType && venueIdRaw ? parseInt(venueIdRaw, 10) : null;
    // Satu program satu pendaftaran: tiap program punya biaya, pembayaran, dan sertifikat sendiri.
    const packageId = packageIdRaw ? parseInt(packageIdRaw, 10) || null : null;
    if (venueId && !venueModel.findVenueById(venueId)) throw httpError('Tempat wisata tidak ditemukan.', 404);
    if (courseType) {
      if (!packageId || !this.svProgram(packageId)) throw httpError('Pilih program School Visit dulu.');
    } else if (packageId) {
      if (!venueId) throw httpError('Pilih tempat wisata sebelum memilih program.');
      const pkg = venueModel.findPackage(packageId, venueId);
      if (!pkg) throw httpError('Program wisata tidak ditemukan.', 404);
    } else if (venueId) {
      throw httpError('Pilih program pelatihan dulu.');
    }

    const existing = this.findRowByCourse(teacher.id, venueId, packageId, courseType);
    if (existing) {
      if (['rejected', 'inactive'].includes(existing.status)) {
        this.db.prepare("UPDATE portal_teacher_trainings SET status = 'training', updated_at = ? WHERE id = ?")
          .run(nowIso(), existing.id);
      }
      if (Object.keys(data).length) this.updatePreferences(teacher.id, { ...data, training_id: existing.id });
      const wanted = data.classMode ?? data.class_mode;
      if (['online', 'offline'].includes(wanted) && existing.status !== 'certified') {
        this.db.prepare('UPDATE portal_teacher_trainings SET class_mode = ?, updated_at = ? WHERE id = ?')
          .run(wanted, nowIso(), existing.id);
      }
      return this.findById(existing.id);
    }

    const prefs = normalizePreferences({ ...data, preferredVenueId: venueId || data.preferredVenueId });
    const fee = this.feeForRow(teacher, { course_type: courseType, venue_id: venueId, package_id: packageId });
    const ts = nowIso();
    const res = this.db.prepare(`
      INSERT INTO portal_teacher_trainings (
        teacher_id, venue_id, package_id, status, training_base_fee, training_discount_pct, training_discount_amount,
        training_final_fee, member_tier, payment_status, province, city, preferred_venue_id,
        selected_topics_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'training', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      teacher.id,
      venueId || null,
      packageId || null,
      fee.baseFee,
      fee.discountPct,
      fee.discountAmount,
      fee.finalFee,
      fee.memberTier || null,
      fee.finalFee === 0 ? 'waived' : 'unpaid',
      prefs.province || null,
      prefs.city || null,
      prefs.preferredVenueId || venueId || null,
      JSON.stringify(prefs.selectedTopics || []),
      ts,
      ts
    );
    if (courseType) this.db.prepare('UPDATE portal_teacher_trainings SET course_type = ? WHERE id = ?').run(courseType, res.lastInsertRowid);
    const wantedMode = data.classMode ?? data.class_mode;
    if (['online', 'offline'].includes(wantedMode)) {
      this.db.prepare('UPDATE portal_teacher_trainings SET class_mode = ? WHERE id = ?').run(wantedMode, res.lastInsertRowid);
    }
    return this.findById(res.lastInsertRowid);
  }

  /** Perbarui biaya seluruh pendaftaran yang belum dibayar mengikuti tarif program & diskon member. */
  refreshFee(teacher, trainingId = null) {
    const rows = trainingId
      ? [this.findRowByTeacher(teacher.id, trainingId)].filter(Boolean)
      : this.listRowsByTeacher(teacher.id);
    for (const row of rows) {
      if (['paid', 'waived', 'waiting_verification'].includes(row.payment_status)) continue;
      const fee = this.feeForRow(teacher, row);
      this.db.prepare(`
        UPDATE portal_teacher_trainings
        SET training_base_fee = ?, training_discount_pct = ?, training_discount_amount = ?,
            training_final_fee = ?, member_tier = ?, updated_at = ?
        WHERE id = ?
      `).run(fee.baseFee, fee.discountPct, fee.discountAmount, fee.finalFee, fee.memberTier || null, nowIso(), row.id);
    }
    return trainingId ? this.findRowByTeacher(teacher.id, trainingId) : rows[0] || null;
  }

  updatePreferences(teacherId, data = {}) {
    const trainingId = data.trainingId ?? data.training_id ?? null;
    const current = this.requireRow(teacherId, trainingId);
    const prefs = normalizePreferences(data);
    this.db.prepare(`
      UPDATE portal_teacher_trainings
      SET province = ?, city = ?, preferred_venue_id = ?, selected_topics_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      prefs.province !== undefined ? prefs.province : current.province,
      prefs.city !== undefined ? prefs.city : current.city,
      prefs.preferredVenueId !== undefined ? prefs.preferredVenueId : current.preferred_venue_id,
      JSON.stringify(prefs.selectedTopics !== undefined ? prefs.selectedTopics : safeJsonArray(current.selected_topics_json)),
      nowIso(),
      current.id
    );
    return this.findById(current.id);
  }

  completeModule(teacherId, moduleId, { trainingId = null, answers = null } = {}) {
    const row = this.requireRow(teacherId, trainingId);
    if (['rejected', 'inactive'].includes(row.status)) throw httpError('Pelatihan ini sedang tidak aktif.', 403);
    if (!['paid', 'waived'].includes(row.payment_status)) {
      throw httpError('Pembayaran pelatihan untuk Wisata & Program ini belum lunas. Selesaikan pembayaran dulu.', 402);
    }
    const module = this.findModule(moduleId);
    if (!module || module.status !== 'active') throw httpError('Modul pelatihan tidak ditemukan atau tidak aktif.', 404);
    if (module.course_type === SV && row.course_type !== SV) throw httpError('Modul ini khusus School Visit.', 403);
    if (module.venue_id && Number(module.venue_id) !== Number(row.venue_id)) {
      throw httpError('Modul ini khusus wisata lain.', 403);
    }
    if (module.package_id && Number(module.package_id) !== Number(row.package_id)) {
      throw httpError('Modul ini khusus program lain.', 403);
    }
    const quiz = sanitizeQuizQuestions(module.quiz_questions_json);
    const passing = Math.max(0, Math.min(100, Number(module.passing_score ?? 70) || 70));
    let score = null;
    let passed = 1;
    let ansJson = null;
    let quizMeta = {};
    // Soal latihan tidak dinilai; skor hanya dari soal kuis evaluasi.
    const graded = gradedOf(quiz);
    if (graded.length > 0) {
      const list = Array.isArray(answers) ? answers : [];
      if (graded.some(({ i }) => !Number.isInteger(Number(list[i])) || Number(list[i]) < 0)) {
        throw httpError(`Jawab seluruh ${graded.length} soal kuis evaluasi terlebih dahulu.`);
      }
      let correct = 0;
      graded.forEach(({ q, i }) => {
        if (Number(list[i]) === Number(q.correctIndex)) correct += 1;
      });
      score = Math.round((correct / graded.length) * 100);
      passed = score >= passing ? 1 : 0;
      ansJson = JSON.stringify(list);
      this.db.prepare(`
        INSERT INTO portal_training_quiz_attempts
          (training_id, teacher_id, module_id, score, passed, correct_count, total_questions, passing_score, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(row.id, teacherId, module.id, score, passed, correct, graded.length, passing, nowIso());
      if (!passed) {
        // Tidak dilempar sebagai error: halaman menampilkan skor & ajakan mencoba lagi.
        return {
          progress: this.progressFor(row), score, passed: false,
          correctCount: correct, totalQuestions: graded.length, passingScore: passing,
        };
      }
      quizMeta = { correctCount: correct, totalQuestions: graded.length, passingScore: passing };
    }

    const ts = nowIso();
    this.db.prepare(`
      INSERT INTO portal_teacher_training_progress (training_id, teacher_id, module_id, score, passed, answers_json, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(training_id, module_id) DO UPDATE SET score = excluded.score, passed = excluded.passed, answers_json = excluded.answers_json, completed_at = excluded.completed_at
    `).run(row.id, teacherId, moduleId, score, passed, ansJson, ts);
    const progress = this.progressFor(row);
    if (progress.allRequiredCompleted && row.status === 'training') {
      this.db.prepare(`
        UPDATE portal_teacher_trainings SET status = 'ready', training_completed_at = ?, updated_at = ? WHERE id = ?
      `).run(ts, ts, row.id);
    }
    const autoCertified = this.autoIssue(row.id);
    return { progress, score, passed: Boolean(passed), autoCertified, ...quizMeta };
  }

  /**
   * Sertifikat terbit sendiri dan fasilitator langsung ditempatkan, tanpa persetujuan Admin:
   *  - kelas online (bayar/dibebaskan): setelah seluruh materi & soal wajib selesai;
   *  - peserta berkode dari Admin: sama, atau langsung bila wisata tidak punya materi wajib.
   * Tetap lewat Admin: kelas offline tanpa kode (perlu hadir), kelas online yang belum
   * punya materi, dan pendaftaran yang pernah ditolak Admin.
   */
  autoIssue(id) {
    const row = this.findById(id);
    if (!row || !['training', 'ready'].includes(row.status)) return false;
    // certified_by tanpa status certified = pernah ditolak Admin.
    if (!row.via_code && (row.certified_by || this.classModeOf(row) !== 'online')) return false;
    if (!['paid', 'waived'].includes(row.payment_status)) return false;
    const progress = this.progressFor(row);
    const nothingRequired = progress.requiredTotal === 0;
    if (nothingRequired ? !row.via_code : !progress.allRequiredCompleted) return false;
    this.certify(row.id, { certifiedBy: row.via_code ? `Otomatis · Kode ${row.via_code}` : 'Otomatis · Kelas online' });
    if (row.venue_id) {
      try {
        this.place(row.id, { venueId: row.venue_id });
      } catch (err) {
        if (!err.statusCode) throw err; // mis. email dipakai akun pemilik wisata: sertifikat tetap terbit
      }
    }
    return true;
  }

  /** Mulai ulang pelatihan setelah sertifikat kedaluwarsa. Riwayat nilai tetap tersimpan. */
  renew(teacher, trainingId) {
    const row = this.requireRow(teacher.id, trainingId);
    if (row.status !== 'certified' || validity.isCertActive(this.db, row)) {
      throw httpError('Sertifikat ini masih berlaku, belum perlu diperpanjang.', 409);
    }
    const fee = this.feeForRow(teacher, row);
    const ts = nowIso();
    this.db.transaction(() => {
      this.db.prepare(`
        UPDATE portal_teacher_trainings
        SET status = 'training', certified_at = NULL, certified_by = NULL, cert_expires_at = NULL,
            training_completed_at = NULL, via_code = NULL,
            training_base_fee = ?, training_discount_pct = ?, training_discount_amount = ?, training_final_fee = ?,
            member_tier = ?, payment_status = ?, payment_method = NULL, payment_channel_label = NULL,
            payment_target = NULL, proof_reference = NULL, proof_note = NULL, proof_image = NULL, proof_hash = NULL,
            paid_amount_reported = NULL, transfer_date = NULL, paid_at = NULL, verified_by = NULL, verified_at = NULL,
            payment_rejection_reason = NULL, updated_at = ?
        WHERE id = ?
      `).run(fee.baseFee, fee.discountPct, fee.discountAmount, fee.finalFee, fee.memberTier || null,
        fee.finalFee === 0 ? 'waived' : 'unpaid', ts, row.id);
      this.db.prepare('UPDATE portal_teacher_training_progress SET passed = 0 WHERE training_id = ?').run(row.id);
    })();
    return this.findById(row.id);
  }

  /** Rekap nilai kuis satu pendaftaran. */
  scoreRecap(row, modules = null) {
    const list = modules || this.progressFor(row).modules;
    const attempts = this.db.prepare(
      'SELECT module_id, score, passed, created_at FROM portal_training_quiz_attempts WHERE training_id = ? ORDER BY id'
    ).all(row.id);
    const items = list.filter((m) => (m.quizQuestions || []).some((q) => !q.practice)).map((m) => {
      const mine = attempts.filter((a) => a.module_id === m.id);
      const scores = mine.map((a) => a.score);
      if (m.score !== null && m.score !== undefined) scores.push(m.score);
      return {
        moduleId: m.id,
        title: m.title,
        questionCount: m.quizQuestions.filter((q) => !q.practice).length,
        passingScore: m.passingScore,
        attempts: mine.length || (m.completed && m.score !== null ? 1 : 0),
        bestScore: scores.length ? Math.max(...scores) : null,
        lastScore: mine.length ? mine[mine.length - 1].score : m.score,
        passed: Boolean(m.completed),
        lastAt: mine.length ? mine[mine.length - 1].created_at : m.completedAt,
      };
    });
    const done = items.filter((i) => i.bestScore !== null);
    return {
      items,
      answered: done.length,
      total: items.length,
      average: done.length ? Math.round(done.reduce((n, i) => n + i.bestScore, 0) / done.length) : null,
    };
  }

  adminScoreRecap({ venueId = null } = {}) {
    this.migrateLegacy();
    const rows = venueId === SV
      ? this.db.prepare("SELECT * FROM portal_teacher_trainings WHERE course_type = 'school_visit' ORDER BY updated_at DESC").all()
      : venueId
      ? this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE venue_id = ? ORDER BY updated_at DESC').all(venueId)
      : this.db.prepare('SELECT * FROM portal_teacher_trainings ORDER BY updated_at DESC').all();
    return rows.map((row) => {
      const t = this.shape(row);
      return {
        trainingId: t.id,
        teacherName: t.teacher ? t.teacher.name : '-',
        teacherCode: t.teacher ? t.teacher.teacherCode : null,
        venueId: t.venueId,
        venueName: t.course.venueName,
        classMode: t.classMode,
        viaCode: t.viaCode,
        status: t.status,
        statusLabel: t.statusLabel,
        certificateNumber: t.certificateNumber,
        certExpiresAt: t.certExpiresAt,
        requiredCompleted: t.progress.requiredCompleted,
        requiredTotal: t.progress.requiredTotal,
        scores: t.scores,
      };
    });
  }

  submitPayment(teacher, data = {}) {
    const trainingId = data.trainingId ?? data.training_id ?? null;
    let row = this.requireRow(teacher.id, trainingId);
    if (['paid', 'waived'].includes(row.payment_status)) throw httpError('Biaya pelatihan program ini sudah lunas.');
    row = this.refreshFee(teacher, row.id);
    const bank = subscriptionModel.requireActiveBankAccount(
      data.bankAccountCode || data.bank_account_code || data.paymentMethod || data.payment_method
    );
    const senderBank = String(data.senderBank || data.sender_bank || '').trim();
    const senderAccountName = String(data.senderAccountName || data.sender_account_name || '').trim();
    const proofReference = String(data.proofReference || data.proof_reference || '').trim();
    const proofNote = String(data.proofNote || data.proof_note || '').trim();
    const rawImage = data.proofImage || data.proof_image || null;
    if (!rawImage) {
      throw httpError('Unggah foto bukti transfer.');
    }
    const proofImage = rawImage ? validateProofImage(rawImage) : row.proof_image;
    const expected = Math.max(0, (Number(row.training_final_fee) || 0) + (bank.adminFee || 0));
    const reported = parseInt(data.paidAmountReported || data.paid_amount_reported, 10);
    const ts = nowIso();
    const proofHash = subscriptionModel.computeProofHash(proofImage, `TRG-${row.id}|${proofReference}|${senderAccountName}`);
    this.db.prepare(`
      UPDATE portal_teacher_trainings
      SET payment_status = 'waiting_verification', payment_method = ?, payment_channel_label = ?,
          payment_target = ?, sender_bank = COALESCE(NULLIF(?, ''), sender_bank),
          sender_account_name = COALESCE(NULLIF(?, ''), sender_account_name),
          proof_reference = ?, proof_note = ?, proof_image = ?, proof_hash = ?,
          paid_amount_reported = ?, transfer_date = ?, payment_rejection_reason = NULL, updated_at = ?
      WHERE id = ?
    `).run(
      bank.code,
      bank.label,
      subscriptionModel.formatBankTarget(bank),
      senderBank,
      senderAccountName,
      proofReference || row.proof_reference || 'UPLOAD-BUKTI',
      proofNote || null,
      proofImage || null,
      proofHash || null,
      Number.isFinite(reported) && reported > 0 ? reported : expected,
      String(data.transferDate || data.transfer_date || ts.slice(0, 10)).trim(),
      ts,
      row.id
    );
    return this.findById(row.id);
  }

  // ---------------------------------------------------------------- admin
  listForAdmin({ status = null } = {}) {
    this.migrateLegacy();
    const rows = status
      ? this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE status = ? ORDER BY updated_at DESC').all(status)
      : this.db.prepare('SELECT * FROM portal_teacher_trainings ORDER BY updated_at DESC').all();
    return rows.map((row) => this.shape(row));
  }

  findById(id) {
    this.migrateLegacy();
    return this.db.prepare('SELECT * FROM portal_teacher_trainings WHERE id = ?').get(id) || null;
  }

  verifyPayment(id, { status = 'paid', verifiedBy = 'Admin Kidversa', notes = '' } = {}) {
    const row = this.findById(id);
    if (!row) throw httpError('Data pelatihan guru tidak ditemukan.', 404);
    const nextStatus = status === 'waived' ? 'waived' : 'paid';
    const ts = nowIso();
    const sop = subscriptionModel.getSopConfig();
    const clearProof = Boolean(sop.autoDeleteProofOnVerify && row.proof_image);
    const hash = row.proof_hash || subscriptionModel.computeProofHash(row.proof_image, `TRG-${row.id}|${row.proof_reference || ''}`);
    this.db.prepare(`
      UPDATE portal_teacher_trainings
      SET payment_status = ?, paid_at = COALESCE(paid_at, ?), verified_by = ?, verified_at = ?,
          payment_rejection_reason = NULL, proof_hash = COALESCE(?, proof_hash),
          proof_image = CASE WHEN ? = 1 THEN NULL ELSE proof_image END,
          proof_cleared_at = CASE WHEN ? = 1 THEN ? ELSE proof_cleared_at END,
          admin_notes = COALESCE(NULLIF(?, ''), admin_notes), updated_at = ?
      WHERE id = ?
    `).run(nextStatus, ts, verifiedBy, ts, hash || null, clearProof ? 1 : 0, clearProof ? 1 : 0, ts,
      String(notes || '').trim(), ts, id);
    return this.findById(id);
  }

  rejectPayment(id, { reason = '', verifiedBy = 'Admin Kidversa' } = {}) {
    const row = this.findById(id);
    if (!row) throw httpError('Data pelatihan guru tidak ditemukan.', 404);
    const ts = nowIso();
    this.db.prepare(`
      UPDATE portal_teacher_trainings
      SET payment_status = 'rejected', payment_rejection_reason = ?, verified_by = ?, verified_at = ?, updated_at = ?
      WHERE id = ?
    `).run(String(reason || 'Bukti transfer belum terbaca atau nominal tidak sesuai.').trim(), verifiedBy, ts, ts, id);
    return this.findById(id);
  }

  /** Sertifikasi guru untuk (Wisata, Program) tertentu setelah modul wajib selesai & biaya lunas. */
  certify(id, { certifiedBy = 'Admin Kidversa', notes = '' } = {}) {
    const row = this.findById(id);
    if (!row) throw httpError('Data pelatihan guru tidak ditemukan.', 404);
    // Kelas offline dilatih langsung di tempat; peserta berkode tanpa materi wajib dianggap tuntas.
    const progress = this.progressFor(row);
    const noOnlineWork = this.classModeOf(row) === 'offline' || (row.via_code && progress.requiredTotal === 0);
    if (!noOnlineWork && !progress.allRequiredCompleted) {
      throw httpError('Guru belum menyelesaikan seluruh modul wajib pada pelatihan ini.', 409);
    }
    if (!['paid', 'waived'].includes(row.payment_status)) {
      throw httpError('Biaya pelatihan program ini belum lunas. Verifikasi pembayaran terlebih dahulu.', 409);
    }
    if (validity.isCertActive(this.db, row)) return row;
    const ts = nowIso();
    const months = validity.validMonthsFor(this.db, row);
    const expiresAt = months > 0 ? validity.addMonths(validity.todayLocal(), months) : validity.NO_EXPIRY;
    const certNumber = row.certificate_number
      || `CERT-KV-${row.course_type === SV ? 'SV' : String(row.venue_id || 0).padStart(2, '0')}-${String(row.package_id || 0).padStart(3, '0')}-${String(row.id).padStart(4, '0')}`;
    const certCode = row.certificate_code
      || `KVF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.db.prepare(`
      UPDATE portal_teacher_trainings
      SET status = 'certified', certified_at = ?, cert_expires_at = ?, certified_by = ?,
          training_completed_at = COALESCE(training_completed_at, ?),
          certificate_number = COALESCE(certificate_number, ?),
          certificate_code = COALESCE(certificate_code, ?),
          admin_notes = COALESCE(NULLIF(?, ''), admin_notes), updated_at = ?
      WHERE id = ?
    `).run(ts, expiresAt, certifiedBy, ts, certNumber, certCode, String(notes || '').trim(), ts, id);
    return this.findById(id);
  }

  reject(id, { notes = '', rejectedBy = 'Admin Kidversa' } = {}) {
    const row = this.findById(id);
    if (!row) throw httpError('Data pelatihan guru tidak ditemukan.', 404);
    const teacher = teacherModel.findById(row.teacher_id);
    const ts = nowIso();
    this.db.transaction(() => {
      this.db.prepare(`
        UPDATE portal_teacher_trainings
        SET status = 'rejected', admin_notes = ?, certified_by = ?, updated_at = ?
        WHERE id = ?
      `).run(String(notes || '').trim() || null, rejectedBy, ts, id);
      if (teacher) {
        const stillCertifiedElsewhere = this.db.prepare(
          "SELECT COUNT(*) AS n FROM portal_teacher_trainings WHERE teacher_id = ? AND status = 'certified' AND id <> ?"
        ).get(row.teacher_id, id).n;
        if (!stillCertifiedElsewhere) {
          this.db.prepare(`
            UPDATE portal_venue_managers SET status = 'inactive', updated_at = ?
            WHERE email = ? AND role = 'fasilitator'
          `).run(ts, teacher.email);
        }
      }
    })();
    return this.findById(id);
  }

  /**
   * Tempatkan guru tersertifikasi di satu wisata (mengikuti wisata pelatihan atau pilihan admin).
   */
  place(id, { venueId = null } = {}) {
    const row = this.findById(id);
    if (!row) throw httpError('Data pelatihan guru tidak ditemukan.', 404);
    if (!validity.isCertActive(this.db, row)) throw httpError('Hanya sertifikat yang masih berlaku yang dapat ditempatkan.', 409);
    const teacher = this.db.prepare('SELECT * FROM portal_teachers WHERE id = ?').get(row.teacher_id);
    if (!teacher) throw httpError('Akun guru tidak ditemukan.', 404);
    const ts = nowIso();
    const targetVenueId = venueId !== undefined ? venueId : row.venue_id;
    if (row.course_type === SV && targetVenueId) throw httpError('Sertifikat School Visit tidak ditempatkan di satu wisata.', 409);
    const existing = venueModel.findManagerByEmail(teacher.email);

    if (!targetVenueId) {
      this.db.transaction(() => {
        this.db.prepare('UPDATE portal_teacher_trainings SET placement_venue_id = NULL, placed_at = NULL, updated_at = ? WHERE id = ?')
          .run(ts, id);
        if (existing && existing.role === 'fasilitator') {
          this.db.prepare("UPDATE portal_venue_managers SET status = 'inactive', updated_at = ? WHERE id = ?").run(ts, existing.id);
        }
      })();
      return this.findById(id);
    }

    const venue = venueModel.findVenueById(parseInt(targetVenueId, 10));
    if (!venue || venue.status !== 'active') throw httpError('Wisata tidak ditemukan atau tidak aktif.', 404);
    if (existing && existing.role === 'owner') {
      throw httpError('Email guru ini sudah dipakai akun pemilik wisata, jadi tidak bisa ditempatkan sebagai Guru Pendamping.', 409);
    }
    this.db.transaction(() => {
      if (existing) {
        this.db.prepare(`
          UPDATE portal_venue_managers
          SET venue_id = ?, name = ?, password_hash = ?, phone = ?, role = 'fasilitator', status = 'active', updated_at = ?
          WHERE id = ?
        `).run(venue.id, teacher.name, teacher.password_hash, teacher.phone || null, ts, existing.id);
      } else {
        this.db.prepare(`
          INSERT INTO portal_venue_managers
            (venue_id, name, email, password_hash, phone, role, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'fasilitator', 'active', ?, ?)
        `).run(venue.id, teacher.name, teacher.email, teacher.password_hash, teacher.phone || null, ts, ts);
      }
      this.db.prepare('UPDATE portal_teacher_trainings SET placement_venue_id = ?, placed_at = ?, updated_at = ? WHERE id = ?')
        .run(venue.id, ts, ts, id);
    })();
    return this.findById(id);
  }

  /** Guru tersertifikasi (dedup per guru) yang bisa ditugaskan memandu School Visit. */
  listCertifiedTeachers() {
    this.migrateLegacy();
    return this.db.prepare(`
      SELECT t.id, t.name, t.email, t.phone, t.school_name, t.city,
             MAX(tr.city) AS work_city, MAX(tr.province) AS work_province
      FROM portal_teacher_trainings tr
      JOIN portal_teachers t ON t.id = tr.teacher_id
      WHERE tr.course_type = 'school_visit' AND ${validity.certActiveSql('tr')} AND t.status = 'active'
      GROUP BY t.id
      ORDER BY t.name COLLATE NOCASE
    `).all().map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone || null,
      schoolName: row.school_name || null,
      city: row.work_city || row.city || null,
      province: row.work_province || null,
    }));
  }

  isCertified(teacherId, { venueId = null, packageId = null } = {}) {
    if (venueId) {
      const venueRow = this.findRowByCourse(teacherId, venueId, null);
      if (validity.isCertActive(this.db, venueRow)) return true;
      const row = packageId ? this.findRowByCourse(teacherId, venueId, packageId) : null;
      return validity.isCertActive(this.db, row);
    }
    const rows = this.listRowsByTeacher(teacherId);
    return rows.some((r) => validity.isCertActive(this.db, r));
  }

  // -------------------------------------- panggilan kunjungan & catatan BAP
  _upsertBap({ teacherId, sourceType, sourceId, venueId = null, activityTitle, locationName = '', activityDate = '', participantCount = 0, workSummary }) {
    const ts = nowIso();
    const bapNumber = `BAP-${sourceType === 'school_visit' ? 'SV' : sourceType === 'ticket_visit' ? 'VW' : 'PG'}-${String(teacherId).padStart(3, '0')}-${String(sourceId).padStart(4, '0')}`;
    this.db.prepare(`
      INSERT INTO portal_facilitator_baps
        (bap_number, teacher_id, source_type, source_id, venue_id, activity_title, location_name, activity_date, participant_count, work_summary, status, recorded_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'tercatat', ?, ?)
      ON CONFLICT(teacher_id, source_type, source_id) DO UPDATE SET
        activity_title = excluded.activity_title,
        location_name = excluded.location_name,
        activity_date = excluded.activity_date,
        participant_count = excluded.participant_count,
        work_summary = excluded.work_summary,
        updated_at = excluded.updated_at
    `).run(
      bapNumber,
      teacherId,
      sourceType,
      sourceId,
      venueId || null,
      String(activityTitle || 'Tugas Fasilitator').trim(),
      String(locationName || '').trim(),
      String(activityDate || '').trim(),
      Math.max(0, Number(participantCount) || 0),
      String(workSummary || '').trim(),
      ts,
      ts
    );
  }

  hasTicketFacilitatorColumn() {
    if (this._ticketFacCol) return true;
    const cols = this.db.prepare('PRAGMA table_info(portal_tickets)').all().map((c) => c.name);
    this._ticketFacCol = cols.includes('facilitator_teacher_id');
    return this._ticketFacCol;
  }

  syncAndListFacilitatorCalls(teacher) {
    if (!teacher) return [];
    const ts = nowIso();
    const upsertCall = this.db.prepare(`
      INSERT INTO portal_facilitator_calls
        (teacher_id, source_type, source_id, venue_id, title, visit_date, visit_time, location_name, participant_count, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      ON CONFLICT(teacher_id, source_type, source_id) DO UPDATE SET
        title = excluded.title,
        visit_date = excluded.visit_date,
        visit_time = excluded.visit_time,
        location_name = excluded.location_name,
        participant_count = excluded.participant_count,
        updated_at = excluded.updated_at
    `);

    const visits = this.db.prepare(`
      SELECT v.id, v.school_name, v.city, v.scheduled_date, v.preferred_date, v.scheduled_time, v.preferred_time, v.participants, p.title AS program_title
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      WHERE v.assigned_teacher_id = ? AND v.status IN ('approved', 'completed')
        AND v.payment_status IN ('paid', 'waived')
    `).all(teacher.id);

    let ticketIds = [];

    this.db.transaction(() => {
      for (const v of visits) {
        upsertCall.run(
          teacher.id,
          'school_visit',
          v.id,
          null,
          v.program_title ? `School Visit: ${v.program_title}` : 'Panggilan School Visit',
          v.scheduled_date || v.preferred_date || '',
          v.scheduled_time || v.preferred_time || '',
          [v.school_name, v.city].filter(Boolean).join(' · '),
          v.participants || 0,
          ts,
          ts
        );
      }
      if (this.hasTicketFacilitatorColumn()) {
        // Hanya tiket yang ditugaskan ke fasilitator ini (diambil sendiri / otomatis / admin).
        const tickets = this.db.prepare(`
          SELECT t.id, t.venue_id, t.title, t.visit_date, t.start_time, t.end_time, t.participant_count, t.buyer_name, vn.name AS venue_name, vn.city AS venue_city
          FROM portal_tickets t
          JOIN portal_venues vn ON vn.id = t.venue_id
          WHERE t.facilitator_teacher_id = ? AND t.status IN ('paid', 'visited')
        `).all(teacher.id);
        ticketIds = tickets.map((t) => t.id);
        for (const t of tickets) {
          upsertCall.run(
            teacher.id,
            'ticket_visit',
            t.id,
            t.venue_id,
            `Kunjungan Wisata: ${t.title || t.venue_name}`,
            t.visit_date || '',
            t.start_time ? `${String(t.start_time).slice(0, 5)}${t.end_time ? ` - ${String(t.end_time).slice(0, 5)}` : ''}` : '',
            `${t.venue_name}${t.venue_city ? ` · ${t.venue_city}` : ''} (${t.buyer_name || 'Sekolah'})`,
            t.participant_count || 0,
            ts,
            ts
          );
        }
      }
      // Panggilan menunggu yang tugasnya sudah dialihkan ke fasilitator lain tidak lagi ditampilkan.
      const keepSv = new Set(visits.map((v) => v.id));
      const keepTk = new Set(ticketIds);
      const stale = this.db.prepare(`
        SELECT id, source_type, source_id, note FROM portal_facilitator_calls
        WHERE teacher_id = ? AND status = 'pending' AND source_type IN ('school_visit', 'ticket_visit')
      `).all(teacher.id)
        .filter((c) => !/^Tim/.test(c.note || ''))
        .filter((c) => (c.source_type === 'school_visit' ? !keepSv.has(c.source_id) : !keepTk.has(c.source_id)));
      const del = this.db.prepare('DELETE FROM portal_facilitator_calls WHERE id = ?');
      for (const c of stale) del.run(c.id);
    })();

    // Panggilan hanya untuk kunjungan nyata yang transaksinya sudah selesai:
    // sekolah datang ke wisata (tiket lunas) atau School Visit ke sekolah (lunas).
    const settled = (r) => {
      if (r.source_type === 'ticket_visit') {
        const t = this.db.prepare('SELECT status FROM portal_tickets WHERE id = ?').get(r.source_id);
        return Boolean(t && ['paid', 'visited'].includes(t.status));
      }
      if (r.source_type === 'school_visit') {
        const v = this.db.prepare('SELECT payment_status, status FROM portal_school_visits WHERE id = ?').get(r.source_id);
        return Boolean(v && ['paid', 'waived'].includes(v.payment_status) && ['approved', 'completed'].includes(v.status));
      }
      return false;
    };
    return this.db.prepare(`
      SELECT * FROM portal_facilitator_calls
      WHERE teacher_id = ?
      ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END ASC, visit_date ASC, id DESC
    `).all(teacher.id).filter(settled).map((r) => ({
      id: r.id,
      sourceType: r.source_type,
      sourceId: r.source_id,
      venueId: r.venue_id || null,
      title: r.title,
      visitDate: r.visit_date || '',
      visitTime: r.visit_time || '',
      locationName: r.location_name || '',
      participantCount: r.participant_count || 0,
      status: r.status,
      note: r.note || '',
      respondedAt: r.responded_at || null,
    }));
  }

  respondFacilitatorCall(teacher, callId, { status, note = '' } = {}) {
    if (!['hadir', 'tidak_hadir'].includes(status)) {
      throw httpError('Pilih konfirmasi Bisa Hadir atau Tidak Bisa Hadir.', 400);
    }
    const call = this.db.prepare('SELECT * FROM portal_facilitator_calls WHERE id = ? AND teacher_id = ?').get(callId, teacher.id);
    if (!call) throw httpError('Panggilan kunjungan tidak ditemukan.', 404);
    const callVenueId = call.venue_id || (call.source_type === 'ticket_visit'
      ? (this.db.prepare('SELECT venue_id FROM portal_tickets WHERE id = ?').get(call.source_id) || {}).venue_id
      : null);
    if (status === 'hadir' && this.lockedFor(teacher.id, call.source_type, callVenueId)) {
      throw httpError('Sertifikat Anda sudah habis masa berlaku. Perpanjang di menu Program dulu.', 403);
    }
    const ts = nowIso();
    const cleanNote = String(note || '').trim().slice(0, 300);
    this.db.transaction(() => {
      this.db.prepare(`
        UPDATE portal_facilitator_calls
        SET status = ?, note = ?, responded_at = ?, updated_at = ?
        WHERE id = ? AND teacher_id = ?
      `).run(status, cleanNote || null, ts, ts, call.id, teacher.id);

      if (status === 'tidak_hadir') {
        // Berhalangan: tugas dilepas kembali ke bursa agar fasilitator lain bisa mengambil.
        if (call.source_type === 'ticket_visit' && this.hasTicketFacilitatorColumn()) {
          this.db.prepare('UPDATE portal_tickets SET facilitator_teacher_id = NULL, facilitator_assigned_at = NULL, facilitator_assign_mode = NULL WHERE id = ? AND facilitator_teacher_id = ?')
            .run(call.source_id, teacher.id);
        } else if (call.source_type === 'school_visit') {
          this.db.prepare("UPDATE portal_school_visits SET assigned_teacher_id = NULL, updated_at = ? WHERE id = ? AND assigned_teacher_id = ? AND status = 'approved'")
            .run(ts, call.source_id, teacher.id);
        }
        if (!call.visit_date || String(call.visit_date) >= ts.slice(0, 10)) {
          this.db.prepare('DELETE FROM portal_facilitator_baps WHERE teacher_id = ? AND source_type = ? AND source_id = ?')
            .run(teacher.id, call.source_type, call.source_id);
        }
      }
      if (status === 'hadir') {
        this._upsertBap({
          teacherId: teacher.id,
          sourceType: call.source_type,
          sourceId: call.source_id,
          venueId: call.venue_id,
          activityTitle: call.title,
          locationName: call.location_name || '',
          activityDate: call.visit_date || ts.slice(0, 10),
          participantCount: call.participant_count || 0,
          workSummary: `Konfirmasi kesiapan hadir sebagai Fasilitator${cleanNote ? ` (${cleanNote})` : ''}.`,
        });
      }
    })();
    return this.syncAndListFacilitatorCalls(teacher);
  }

  createManualCallForTraining(trainingId, data = {}) {
    const tr = this.findById(trainingId);
    if (!tr) throw httpError('Data fasilitator tidak ditemukan.', 404);
    if (!validity.isCertActive(this.db, tr)) throw httpError('Hanya fasilitator dengan sertifikat berlaku yang dapat dipanggil.', 409);
    const ts = nowIso();
    const sid = Math.floor(Date.now() % 1000000000);
    const venue = tr.placement_venue_id || tr.venue_id ? venueModel.findVenueById(tr.placement_venue_id || tr.venue_id) : null;
    this.db.prepare(`
      INSERT INTO portal_facilitator_calls
        (teacher_id, source_type, source_id, venue_id, title, visit_date, visit_time, location_name, participant_count, status, created_at, updated_at)
      VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      tr.teacher_id,
      sid,
      venue ? venue.id : null,
      String(data.title || 'Panggilan Tugas Fasilitator Wisata').trim(),
      String(data.visitDate || data.visit_date || ts.slice(0, 10)).trim(),
      String(data.visitTime || data.visit_time || '08:00 - 11:00').trim(),
      String(data.locationName || data.location_name || (venue ? venue.name : 'Lokasi Eduventure')).trim(),
      Math.max(0, parseInt(data.participantCount ?? data.participant_count, 10) || 0),
      ts,
      ts
    );
    const teacher = teacherModel.findById(tr.teacher_id);
    return this.syncAndListFacilitatorCalls(teacher);
  }

  syncAndListFacilitatorBaps(teacher) {
    if (!teacher) return [];
    // 1. Catat otomatis dari pekerjaan School Visit (penilaian misi / bintang anak / foto photobooth)
    require('./school-visit.model').ensureRubricSchema(); // eslint-disable-line global-require
    const svJobs = this.db.prepare(`
      SELECT v.id, v.school_name, v.city, v.scheduled_date, v.preferred_date, v.participants, v.status, p.title AS program_title,
        (SELECT COUNT(*) FROM portal_school_visit_assessments a WHERE a.visit_id = v.id AND a.score > 0) AS assessed_cnt,
        ((SELECT COUNT(*) FROM portal_school_visit_child_stars cs WHERE cs.visit_id = v.id)
          + (SELECT COUNT(*) FROM portal_school_visit_child_levels cl WHERE cl.visit_id = v.id)) AS star_cnt,
        (SELECT COUNT(*) FROM portal_school_visit_photos ph WHERE ph.visit_id = v.id) AS photo_cnt
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      WHERE v.assigned_teacher_id = ?
    `).all(teacher.id);

    // 2. Catat otomatis dari pekerjaan memandu & stempel wahana pada tiket wisata
    const ticketJobs = this.db.prepare(`
      SELECT t.id, t.venue_id, t.ticket_code, t.title, t.visit_date, t.participant_count, vn.name AS venue_name, vn.city AS venue_city,
        COUNT(DISTINCT CASE WHEN pt.checked_in_by = ? THEN pt.id END) AS checkin_cnt,
        COUNT(st.id) AS stamp_cnt
      FROM portal_tickets t
      JOIN portal_venues vn ON vn.id = t.venue_id
      JOIN portal_ticket_participants pt ON pt.ticket_id = t.id
      LEFT JOIN portal_ticket_participant_stamps st ON st.participant_id = pt.id AND st.stamped_by = ?
      WHERE pt.checked_in_by = ? OR st.stamped_by = ?
      GROUP BY t.id
    `).all(teacher.name, teacher.name, teacher.name, teacher.name);

    this.db.transaction(() => {
      for (const sv of svJobs) {
        if (sv.status === 'completed' || sv.assessed_cnt > 0 || sv.star_cnt > 0 || sv.photo_cnt > 0) {
          this._upsertBap({
            teacherId: teacher.id,
            sourceType: 'school_visit',
            sourceId: sv.id,
            venueId: null,
            activityTitle: sv.program_title ? `Memandu School Visit: ${sv.program_title}` : 'Memandu School Visit',
            locationName: [sv.school_name, sv.city].filter(Boolean).join(' · '),
            activityDate: sv.scheduled_date || sv.preferred_date || '',
            participantCount: sv.participants || 0,
            workSummary: `Menilai ${sv.assessed_cnt} misi kelompok, ${sv.star_cnt} penilaian bintang siswa, dan ${sv.photo_cnt} dokumentasi photobooth.${sv.status === 'completed' ? ' (Kunjungan Selesai)' : ''}`,
          });
        }
      }
      for (const tk of ticketJobs) {
        this._upsertBap({
          teacherId: teacher.id,
          sourceType: 'ticket_visit',
          sourceId: tk.id,
          venueId: tk.venue_id,
          activityTitle: `Pemandu Wisata (${tk.ticket_code}): ${tk.title}`,
          locationName: [tk.venue_name, tk.venue_city].filter(Boolean).join(' · '),
          activityDate: tk.visit_date || '',
          participantCount: tk.participant_count || 0,
          workSummary: `Check-in ${tk.checkin_cnt} peserta & memberi ${tk.stamp_cnt} stempel badge wahana.`,
        });
      }
    })();

    return this.db.prepare(`
      SELECT * FROM portal_facilitator_baps
      WHERE teacher_id = ?
      ORDER BY activity_date DESC, recorded_at DESC, id DESC
    `).all(teacher.id).map((r) => ({
      id: r.id,
      bapNumber: r.bap_number,
      sourceType: r.source_type,
      sourceId: r.source_id,
      venueId: r.venue_id || null,
      activityTitle: r.activity_title,
      locationName: r.location_name || '',
      activityDate: r.activity_date || '',
      participantCount: r.participant_count || 0,
      workSummary: r.work_summary,
      status: r.status,
      recordedAt: r.recorded_at,
      updatedAt: r.updated_at,
    }));
  }
}

const instance = new TeacherTrainingModel();
module.exports = instance;
module.exports.TeacherTrainingModel = TeacherTrainingModel;
module.exports.STATUS_LABEL = STATUS_LABEL;
module.exports.PAYMENT_LABEL = PAYMENT_LABEL;
module.exports.LESSON_TYPES = LESSON_TYPES;
module.exports.extractYoutubeId = extractYoutubeId;
module.exports.attachmentTokenOk = attachmentTokenOk;
