const validity = require('../utils/cert-validity');
const crypto = require('crypto');
const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const teacherModel = require('./teacher.model');
const limits = require('./facilitator-limits.model');
const teacherTraining = require('./teacher-training.model');

/**
 * FacilitatorJobsModel - Portal Fasilitator.
 *
 *   1. Kode Akses Gratis : admin membuat kode, fasilitator menempelkannya
 *      untuk membuka program pelatihan tanpa bayar.
 *   2. Bursa Tugas       : kunjungan wisata (tiket lunas) & School Visit yang
 *      belum punya fasilitator. Fasilitator bisa mengambil sendiri, atau
 *      ditugaskan otomatis bila mengaktifkan "Tugas otomatis".
 *   3. Beranda & Pulse   : satu ringkasan (panggilan, jadwal, tugas terbuka)
 *      dan tanda versi ringan untuk notifikasi polling.
 */

// Tugas & panggilan hanya muncul bila transaksi School Visit sudah selesai (lunas).
const SV_PAYMENT_OK = ['paid', 'waived'];
const AUTO_ASSIGN_THROTTLE_MS = 45 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function nowIso() {
  return new Date().toISOString();
}

function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
}

function randomCode() {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `KV-${out.slice(0, 4)}-${out.slice(4)}`;
}

function timeRange(start, end) {
  if (!start) return '';
  return `${String(start).slice(0, 5)}${end ? ` - ${String(end).slice(0, 5)}` : ''}`;
}

class FacilitatorJobsModel {
  constructor(db = getDatabase()) {
    this.db = db;
    this.ready = false;
    this.lastAutoAssign = 0;
  }

  ensureTables() {
    if (this.ready) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS portal_facilitator_codes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        code        TEXT NOT NULL UNIQUE,
        label       TEXT,
        venue_id    INTEGER,
        package_id  INTEGER,
        max_uses    INTEGER NOT NULL DEFAULT 1,
        used_count  INTEGER NOT NULL DEFAULT 0,
        expires_at  TEXT,
        status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS portal_facilitator_code_uses (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        code_id     INTEGER NOT NULL REFERENCES portal_facilitator_codes(id) ON DELETE CASCADE,
        teacher_id  INTEGER NOT NULL,
        training_id INTEGER NOT NULL,
        used_at     TEXT NOT NULL,
        UNIQUE(code_id, training_id)
      );
      CREATE TABLE IF NOT EXISTS portal_facilitator_prefs (
        teacher_id  INTEGER PRIMARY KEY,
        auto_assign INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL
      );
    `);
    const ticketCols = this.db.prepare('PRAGMA table_info(portal_tickets)').all().map((c) => c.name);
    if (ticketCols.length) {
      if (!ticketCols.includes('facilitator_teacher_id')) {
        this.db.exec('ALTER TABLE portal_tickets ADD COLUMN facilitator_teacher_id INTEGER');
      }
      if (!ticketCols.includes('facilitator_assigned_at')) {
        this.db.exec('ALTER TABLE portal_tickets ADD COLUMN facilitator_assigned_at TEXT');
      }
      if (!ticketCols.includes('facilitator_assign_mode')) {
        this.db.exec('ALTER TABLE portal_tickets ADD COLUMN facilitator_assign_mode TEXT');
      }
    }
    if (!this.db.prepare("PRAGMA table_info('portal_facilitator_codes')").all().some((c) => c.name === 'course_type')) {
      this.db.exec('ALTER TABLE portal_facilitator_codes ADD COLUMN course_type TEXT');
    }
    this.ready = true;
  }

  // ------------------------------------------------------------ kode gratis
  shapeCode(row) {
    if (!row) return null;
    const venue = row.venue_id ? venueModel.findVenueById(row.venue_id) : null;
    const pkg = row.venue_id && row.package_id ? venueModel.findPackage(row.package_id, row.venue_id) : null;
    const maxUses = Number(row.max_uses) || 0;
    const used = Number(row.used_count) || 0;
    const expired = Boolean(row.expires_at && String(row.expires_at).slice(0, 10) < todayIso());
    const exhausted = maxUses > 0 && used >= maxUses;
    let state = 'active';
    if (row.status !== 'active') state = 'inactive';
    else if (expired) state = 'expired';
    else if (exhausted) state = 'used_up';
    return {
      id: row.id,
      code: row.code,
      label: row.label || '',
      venueId: row.venue_id || null,
      packageId: row.package_id || null,
      venueName: venue ? venue.name : null,
      packageName: pkg ? pkg.name : null,
      courseType: row.course_type || null,
      scopeLabel: row.course_type === 'school_visit' ? 'School Visit' : (venue ? `${venue.name}${pkg ? ` · ${pkg.name}` : ''}` : 'Semua pelatihan'),
      maxUses,
      usedCount: used,
      remaining: maxUses > 0 ? Math.max(0, maxUses - used) : null,
      expiresAt: row.expires_at || null,
      status: row.status,
      state,
      createdAt: row.created_at,
    };
  }

  listCodes() {
    this.ensureTables();
    const rows = this.db.prepare('SELECT * FROM portal_facilitator_codes ORDER BY id DESC').all();
    const uses = this.db.prepare(`
      SELECT u.code_id, u.used_at, t.name AS teacher_name, tr.venue_id, tr.package_id
      FROM portal_facilitator_code_uses u
      LEFT JOIN portal_teachers t ON t.id = u.teacher_id
      LEFT JOIN portal_teacher_trainings tr ON tr.id = u.training_id
      ORDER BY u.used_at DESC
    `).all();
    return rows.map((row) => ({
      ...this.shapeCode(row),
      uses: uses.filter((u) => u.code_id === row.id).slice(0, 20).map((u) => ({
        teacherName: u.teacher_name || '-',
        usedAt: u.used_at,
      })),
    }));
  }

  createCode(data = {}) {
    this.ensureTables();
    const venueId = parseInt(data.venueId ?? data.venue_id, 10) || null;
    const packageId = parseInt(data.packageId ?? data.package_id, 10) || null;
    if (venueId && !venueModel.findVenueById(venueId)) throw httpError('Tempat wisata tidak ditemukan.', 404);
    if (packageId && (!venueId || !venueModel.findPackage(packageId, venueId))) throw httpError('Program wisata tidak ditemukan.', 404);
    const maxUses = Math.max(0, Math.min(10000, parseInt(data.maxUses ?? data.max_uses, 10) || 0));
    const expiresRaw = String(data.expiresAt ?? data.expires_at ?? '').slice(0, 10);
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) ? expiresRaw : null;
    let code = normalizeCode(data.code);
    if (code && code.length < 4) throw httpError('Kode minimal 4 karakter.');
    const label = String(data.label || '').trim().slice(0, 80) || null;
    const ts = nowIso();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const candidate = code || randomCode();
      try {
        const res = this.db.prepare(`
          INSERT INTO portal_facilitator_codes (code, label, venue_id, package_id, max_uses, used_count, expires_at, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 0, ?, 'active', ?, ?)
        `).run(candidate, label, venueId, packageId, maxUses, expiresAt, ts, ts);
        if ((data.courseType ?? data.course_type) === 'school_visit') {
          this.db.prepare("UPDATE portal_facilitator_codes SET course_type = 'school_visit', venue_id = NULL, package_id = NULL WHERE id = ?")
            .run(res.lastInsertRowid);
        }
        return this.shapeCode(this.db.prepare('SELECT * FROM portal_facilitator_codes WHERE id = ?').get(res.lastInsertRowid));
      } catch (err) {
        if (!/UNIQUE/i.test(err.message)) throw err;
        if (code) throw httpError('Kode ini sudah dipakai. Gunakan kode lain.', 409);
      }
    }
    throw httpError('Gagal membuat kode. Coba lagi.', 500);
  }

  updateCode(id, data = {}) {
    this.ensureTables();
    const row = this.db.prepare('SELECT * FROM portal_facilitator_codes WHERE id = ?').get(id);
    if (!row) throw httpError('Kode tidak ditemukan.', 404);
    const status = data.status === 'inactive' ? 'inactive' : data.status === 'active' ? 'active' : row.status;
    const maxUsesRaw = data.maxUses ?? data.max_uses;
    const maxUses = maxUsesRaw === undefined ? row.max_uses : Math.max(0, Math.min(10000, parseInt(maxUsesRaw, 10) || 0));
    const expiresRaw = data.expiresAt ?? data.expires_at;
    let expiresAt = row.expires_at;
    if (expiresRaw !== undefined) {
      const v = String(expiresRaw || '').slice(0, 10);
      expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    }
    const label = data.label !== undefined ? (String(data.label || '').trim().slice(0, 80) || null) : row.label;
    this.db.prepare(`
      UPDATE portal_facilitator_codes SET status = ?, max_uses = ?, expires_at = ?, label = ?, updated_at = ? WHERE id = ?
    `).run(status, maxUses, expiresAt, label, nowIso(), id);
    return this.shapeCode(this.db.prepare('SELECT * FROM portal_facilitator_codes WHERE id = ?').get(id));
  }

  deleteCode(id) {
    this.ensureTables();
    const row = this.db.prepare('SELECT * FROM portal_facilitator_codes WHERE id = ?').get(id);
    if (!row) throw httpError('Kode tidak ditemukan.', 404);
    if (Number(row.used_count) > 0) {
      this.db.prepare("UPDATE portal_facilitator_codes SET status = 'inactive', updated_at = ? WHERE id = ?").run(nowIso(), id);
      return { deleted: false, deactivated: true };
    }
    this.db.prepare('DELETE FROM portal_facilitator_codes WHERE id = ?').run(id);
    return { deleted: true, deactivated: false };
  }

  /** Fasilitator menempelkan kode: program terbuka gratis tanpa bukti bayar. */
  redeemCode(teacher, data = {}) {
    this.ensureTables();
    const code = normalizeCode(data.code);
    if (!code) throw httpError('Tempel kode akses dari Admin Kidversa.');
    const row = this.db.prepare('SELECT * FROM portal_facilitator_codes WHERE code = ?').get(code);
    const shaped = this.shapeCode(row);
    if (!shaped) throw httpError('Kode tidak dikenal. Periksa lagi huruf dan angkanya.', 404);
    if (shaped.state === 'inactive') throw httpError('Kode ini sudah dinonaktifkan Admin.', 410);
    if (shaped.state === 'expired') throw httpError('Kode ini sudah kedaluwarsa.', 410);
    if (shaped.state === 'used_up') throw httpError('Kuota kode ini sudah habis.', 410);

    const trainingIdRaw = parseInt(data.trainingId ?? data.training_id, 10) || null;
    let training = trainingIdRaw ? teacherTraining.findRowByTeacher(teacher.id, trainingIdRaw) : null;
    // Pelatihan per program: kode dipakai untuk satu program (dari kode itu sendiri atau pilihan fasilitator).
    const packageId = parseInt(data.packageId ?? data.package_id, 10) || row.package_id || null;
    if (!training && row.course_type === 'school_visit') {
      if (!packageId) throw httpError('Pilih program School Visit dulu, lalu masukkan kode di halaman programnya.');
      training = teacherTraining.enroll(teacher, { course_type: 'school_visit', package_id: packageId });
    }
    if (!training) {
      const venueId = parseInt(data.venueId ?? data.venue_id, 10) || row.venue_id || null;
      if (!venueId) throw httpError('Kode ini berlaku di semua wisata. Pilih wisatanya dulu, lalu masukkan kode di halaman kelas.');
      if (!packageId) throw httpError('Pilih program dulu, lalu masukkan kode di halaman programnya.');
      training = teacherTraining.enroll(teacher, { venue_id: venueId, package_id: packageId });
    }
    if (row.package_id && training.course_type !== 'school_visit' && Number(row.package_id) !== Number(training.package_id)) {
      throw httpError(`Kode ini khusus ${shaped.scopeLabel}.`, 409);
    }
    if (row.course_type === 'school_visit' && training.course_type !== 'school_visit') {
      throw httpError('Kode ini khusus School Visit.', 409);
    }
    if (row.venue_id && Number(row.venue_id) !== Number(training.venue_id)) {
      throw httpError(`Kode ini khusus ${shaped.scopeLabel}.`, 409);
    }
    if (validity.isCertActive(this.db, training)) {
      throw httpError('Sertifikat Anda di wisata ini masih berlaku. Kode tidak dipakai.', 409);
    }
    if (training.via_code) throw httpError('Kelas ini sudah memakai kode. Selesaikan materinya.', 409);
    if (training.status === 'certified') training = teacherTraining.renew(teacher, training.id);
    const ts = nowIso();
    this.db.transaction(() => {
      const bump = this.db.prepare(`
        UPDATE portal_facilitator_codes SET used_count = used_count + 1, updated_at = ?
        WHERE id = ? AND status = 'active' AND (max_uses = 0 OR used_count < max_uses)
      `).run(ts, row.id);
      if (!bump.changes) throw httpError('Kuota kode ini sudah habis.', 410);
      this.db.prepare(`
        INSERT INTO portal_facilitator_code_uses (code_id, teacher_id, training_id, used_at) VALUES (?, ?, ?, ?)
      `).run(row.id, teacher.id, training.id, ts);
      this.db.prepare(`
        UPDATE portal_teacher_trainings
        SET via_code = ?, class_mode = 'online',
            payment_status = CASE WHEN payment_status = 'paid' THEN 'paid' ELSE 'waived' END,
            payment_method = NULL, payment_channel_label = ?,
            paid_at = COALESCE(paid_at, ?), verified_by = ?, verified_at = ?,
            payment_rejection_reason = NULL,
            training_final_fee = CASE WHEN payment_status = 'paid' THEN training_final_fee ELSE 0 END,
            training_discount_amount = CASE WHEN payment_status = 'paid' THEN training_discount_amount ELSE training_base_fee END,
            status = CASE WHEN status IN ('rejected', 'inactive') THEN 'training' ELSE status END,
            updated_at = ?
        WHERE id = ?
      `).run(row.code, `Kode ${row.code}`, ts, `Kode ${row.code}`, ts, ts, training.id);
    })();
    teacherTraining.autoIssue(training.id);
    return teacherTraining.findById(training.id);
  }

  // ------------------------------------------------------------ preferensi
  getPrefs(teacherId) {
    this.ensureTables();
    const row = this.db.prepare('SELECT * FROM portal_facilitator_prefs WHERE teacher_id = ?').get(teacherId);
    return { autoAssign: Boolean(row && row.auto_assign) };
  }

  setPrefs(teacherId, data = {}) {
    this.ensureTables();
    const auto = data.autoAssign ?? data.auto_assign;
    this.db.prepare(`
      INSERT INTO portal_facilitator_prefs (teacher_id, auto_assign, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(teacher_id) DO UPDATE SET auto_assign = excluded.auto_assign, updated_at = excluded.updated_at
    `).run(teacherId, auto ? 1 : 0, nowIso());
    this.lastAutoAssign = 0;
    return this.getPrefs(teacherId);
  }

  // ------------------------------------------------------------ bursa tugas
  certifiedRows(teacherId) {
    return this.db.prepare(
      `SELECT venue_id, package_id, placement_venue_id, course_type FROM portal_teacher_trainings WHERE teacher_id = ? AND ${validity.certActiveSql()}`
    ).all(teacherId);
  }

  ticketMatches(certRows, ticket) {
    return certRows.some((r) => {
      const venueOk = Number(r.venue_id) === Number(ticket.venue_id) || Number(r.placement_venue_id) === Number(ticket.venue_id);
      if (!venueOk) return false;
      if (!r.package_id || !ticket.package_id) return true;
      return Number(r.package_id) === Number(ticket.package_id);
    });
  }

  /**
   * Sertifikat School Visit. Sertifikat per program hanya cocok untuk program itu;
   * sertifikat lama tanpa program berlaku untuk semua program School Visit.
   */
  hasSvCert(certRows, programId = null) {
    return certRows.some((r) => r.course_type === 'school_visit'
      && (!r.package_id || !programId || Number(r.package_id) === Number(programId)));
  }

  openTicketRows() {
    return this.db.prepare(`
      SELECT t.id, t.venue_id, t.package_id, t.title, t.visit_date, t.start_time, t.end_time, t.participant_count,
             t.buyer_name, vn.name AS venue_name, vn.city AS venue_city, p.name AS package_name
      FROM portal_tickets t
      JOIN portal_venues vn ON vn.id = t.venue_id
      LEFT JOIN portal_venue_packages p ON p.id = t.package_id
      WHERE t.status IN ('paid', 'visited') AND t.facilitator_teacher_id IS NULL AND t.visit_date >= ?
      ORDER BY t.visit_date ASC, t.start_time ASC
    `).all(todayIso());
  }

  /** Kehadiran rombongan dari scan QR PIC di pintu masuk. */
  arrivalOf(sourceType, sourceId) {
    if (sourceType !== 'ticket_visit') return {};
    const row = this.db.prepare(`
      SELECT COUNT(*) AS total, COUNT(checked_in_at) AS arrived, MIN(checked_in_at) AS at
      FROM portal_ticket_participants WHERE ticket_id = ?
    `).get(sourceId);
    return { childCount: row.total, arrivedCount: row.arrived, arrivedAt: row.at || null };
  }

  openVisitRows() {
    const ph = SV_PAYMENT_OK.map(() => '?').join(',');
    return this.db.prepare(`
      SELECT v.id, v.school_name, v.city, v.school_address, v.status, v.preferred_date, v.preferred_time,
             v.scheduled_date, v.scheduled_time, v.participants, v.program_id, p.title AS program_title
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      WHERE v.assigned_teacher_id IS NULL
        AND v.status IN ('submitted', 'approved')
        AND v.payment_status IN (${ph})
        AND COALESCE(v.scheduled_date, v.preferred_date) IS NOT NULL
        AND COALESCE(v.scheduled_date, v.preferred_date) >= ?
      ORDER BY COALESCE(v.scheduled_date, v.preferred_date) ASC
    `).all(...SV_PAYMENT_OK, todayIso());
  }

  shapeTicketJob(t) {
    return {
      key: `ticket_visit-${t.id}`,
      sourceType: 'ticket_visit',
      sourceId: t.id,
      kind: 'Wisata',
      title: t.package_name || t.title || t.venue_name,
      locationName: [t.venue_name, t.venue_city].filter(Boolean).join(' · '),
      groupName: t.buyer_name || '',
      date: t.visit_date || '',
      time: timeRange(t.start_time, t.end_time),
      participants: t.participant_count || 0,
      ...this.arrivalOf('ticket_visit', t.id),
    };
  }

  shapeVisitJob(v) {
    return {
      key: `school_visit-${v.id}`,
      sourceType: 'school_visit',
      sourceId: v.id,
      kind: 'School Visit',
      title: v.program_title || 'School Visit',
      locationName: [v.school_name, v.city].filter(Boolean).join(' · '),
      groupName: v.school_name || '',
      date: v.scheduled_date || v.preferred_date || '',
      time: v.scheduled_time || v.preferred_time || '',
      participants: v.participants || 0,
      programId: v.program_id || null,
    };
  }

  declinedKeys(teacherId) {
    return new Set(this.db.prepare(
      "SELECT source_type, source_id FROM portal_facilitator_calls WHERE teacher_id = ? AND status = 'tidak_hadir'"
    ).all(teacherId).map((r) => `${r.source_type}-${r.source_id}`));
  }

  openJobsFor(teacherId) {
    this.ensureTables();
    const certRows = this.certifiedRows(teacherId);
    if (!certRows.length) return [];
    const rules = limits.get(teacherId);
    const allowed = (job, venueId) => !limits.refusal(teacherId, { sourceType: job.sourceType, sourceId: job.sourceId, venueId, date: job.date }, rules);
    const tickets = this.openTicketRows().filter((t) => this.ticketMatches(certRows, t))
      .map((t) => ({ venueId: t.venue_id, job: this.shapeTicketJob(t) }))
      .filter((x) => allowed(x.job, x.venueId)).map((x) => x.job);
    const visits = this.openVisitRows().map((v) => this.shapeVisitJob(v))
      .filter((j) => this.hasSvCert(certRows, j.programId) && allowed(j));
    const declined = this.declinedKeys(teacherId);
    return [...tickets, ...visits]
      .map((job) => ({ ...job, declinedBefore: declined.has(job.key) }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  /**
   * Tugas tim: kunjungan lunas yang sudah punya fasilitator utama, tetapi
   * masih bisa dibantu fasilitator lain di wahana/pos berbeda (paralel).
   */
  teamJobsFor(teacherId) {
    this.ensureTables();
    const certRows = this.certifiedRows(teacherId);
    if (!certRows.length) return [];
    const mine = new Set(this.db.prepare(
      "SELECT source_type, source_id FROM portal_facilitator_calls WHERE teacher_id = ? AND status IN ('pending', 'hadir')"
    ).all(teacherId).map((r) => `${r.source_type}-${r.source_id}`));
    const today = todayIso();
    const tickets = this.db.prepare(`
      SELECT t.id, t.venue_id, t.package_id, t.title, t.visit_date, t.start_time, t.end_time, t.participant_count,
             t.buyer_name, vn.name AS venue_name, vn.city AS venue_city, p.name AS package_name, f.name AS lead_name
      FROM portal_tickets t
      JOIN portal_venues vn ON vn.id = t.venue_id
      LEFT JOIN portal_venue_packages p ON p.id = t.package_id
      LEFT JOIN portal_teachers f ON f.id = t.facilitator_teacher_id
      WHERE t.status IN ('paid', 'visited') AND t.facilitator_teacher_id IS NOT NULL AND t.facilitator_teacher_id != ?
        AND t.visit_date >= ?
      ORDER BY t.visit_date ASC
    `).all(teacherId, today).filter((t) => this.ticketMatches(certRows, t))
      .map((t) => ({ ...this.shapeTicketJob(t), venueId: t.venue_id, leadName: t.lead_name || '' }));
    const ph = SV_PAYMENT_OK.map(() => '?').join(',');
    const visits = this.db.prepare(`
      SELECT v.id, v.school_name, v.city, v.preferred_date, v.preferred_time, v.scheduled_date, v.scheduled_time,
             v.participants, v.program_id, p.title AS program_title, f.name AS lead_name
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      LEFT JOIN portal_teachers f ON f.id = v.assigned_teacher_id
      WHERE v.assigned_teacher_id IS NOT NULL AND v.assigned_teacher_id != ?
        AND v.status = 'approved' AND v.payment_status IN (${ph})
        AND COALESCE(v.scheduled_date, v.preferred_date) >= ?
    `).all(teacherId, ...SV_PAYMENT_OK, today).map((v) => ({ ...this.shapeVisitJob(v), leadName: v.lead_name || '' }));
    return [...tickets, ...visits.filter((j) => this.hasSvCert(certRows, j.programId))]
      .filter((j) => !mine.has(j.key))
      .filter((j) => !limits.refusal(teacherId, { sourceType: j.sourceType, sourceId: j.sourceId, venueId: j.venueId, date: j.date }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  /** Bergabung sebagai fasilitator tim (pos/wahana lain) pada kunjungan yang sudah berjalan. */
  joinTeam(teacher, sourceType, sourceId) {
    const id = parseInt(sourceId, 10);
    const job = this.teamJobsFor(teacher.id).find((j) => j.sourceType === sourceType && j.sourceId === id);
    if (!job) throw httpError('Kunjungan ini tidak bisa diikuti sebagai tim.', 409);
    const ts = nowIso();
    this.db.prepare(`
      INSERT INTO portal_facilitator_calls
        (teacher_id, source_type, source_id, venue_id, title, visit_date, visit_time, location_name, participant_count, status, note, responded_at, created_at, updated_at)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'pending', 'Tim pos', NULL, ?, ?)
      ON CONFLICT(teacher_id, source_type, source_id) DO UPDATE SET status = 'pending', note = 'Tim pos', updated_at = excluded.updated_at
    `).run(
      teacher.id, sourceType, id,
      sourceType === 'school_visit' ? `School Visit: ${job.title}` : `Kunjungan Wisata: ${job.title}`,
      job.date, job.time, job.locationName, job.participants, ts, ts
    );
    const call = this.db.prepare('SELECT id FROM portal_facilitator_calls WHERE teacher_id = ? AND source_type = ? AND source_id = ?')
      .get(teacher.id, sourceType, id);
    if (call) teacherTraining.respondFacilitatorCall(teacher, call.id, { status: 'hadir', note: 'Bergabung sebagai tim pos' });
    return job;
  }

  /** Ambil tugas: aman dari rebutan, hanya satu fasilitator yang berhasil. */
  claim(teacher, sourceType, sourceId, { mode = 'self' } = {}) {
    this.ensureTables();
    const id = parseInt(sourceId, 10);
    const job = this.openJobsFor(teacher.id).find((j) => j.sourceType === sourceType && j.sourceId === id);
    if (!job) throw httpError(limits.get(teacher.id).paused ? 'Admin sedang menjeda tugas Anda.' : 'Tugas ini sudah diambil, tidak sesuai sertifikat, atau di luar batas dari Admin.', 409);
    const ts = nowIso();
    this.db.transaction(() => {
      if (sourceType === 'ticket_visit') {
        const res = this.db.prepare(`
          UPDATE portal_tickets SET facilitator_teacher_id = ?, facilitator_assigned_at = ?, facilitator_assign_mode = ?
          WHERE id = ? AND facilitator_teacher_id IS NULL AND status IN ('paid', 'visited')
        `).run(teacher.id, ts, mode, id);
        if (!res.changes) throw httpError('Tugas ini baru saja diambil fasilitator lain.', 409);
      } else if (sourceType === 'school_visit') {
        const visit = this.db.prepare('SELECT * FROM portal_school_visits WHERE id = ?').get(id);
        const res = this.db.prepare(`
          UPDATE portal_school_visits
          SET assigned_teacher_id = ?, status = 'approved',
              scheduled_date = COALESCE(scheduled_date, preferred_date),
              scheduled_time = COALESCE(scheduled_time, preferred_time, '08:00'),
              updated_at = ?
          WHERE id = ? AND assigned_teacher_id IS NULL AND status IN ('submitted', 'approved')
        `).run(teacher.id, ts, id);
        if (!res.changes || !visit) throw httpError('Tugas ini baru saja diambil fasilitator lain.', 409);
      } else {
        throw httpError('Jenis tugas tidak dikenal.');
      }
      // Panggilan untuk tugas ini: diambil sendiri = langsung "hadir"; otomatis = menunggu konfirmasi.
      this.db.prepare(`
        INSERT INTO portal_facilitator_calls
          (teacher_id, source_type, source_id, venue_id, title, visit_date, visit_time, location_name, participant_count, status, note, responded_at, created_at, updated_at)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, ?)
        ON CONFLICT(teacher_id, source_type, source_id) DO UPDATE SET
          status = 'pending', note = excluded.note, responded_at = NULL, updated_at = excluded.updated_at
      `).run(
        teacher.id, sourceType, id,
        sourceType === 'school_visit' ? `School Visit: ${job.title}` : `Kunjungan Wisata: ${job.title}`,
        job.date, job.time, job.locationName, job.participants,
        mode === 'auto' ? 'Ditugaskan otomatis' : 'Diambil sendiri',
        ts, ts
      );
    })();
    const call = this.db.prepare(
      'SELECT id FROM portal_facilitator_calls WHERE teacher_id = ? AND source_type = ? AND source_id = ?'
    ).get(teacher.id, sourceType, id);
    if (mode === 'self' && call) {
      teacherTraining.respondFacilitatorCall(teacher, call.id, { status: 'hadir', note: 'Diambil sendiri' });
    }
    return job;
  }

  /**
   * Penugasan otomatis: tugas terbuka diberikan ke fasilitator yang menyalakan
   * "Tugas otomatis", sesuai sertifikat, tidak bentrok tanggal, dan beban paling
   * ringan. Fasilitator tetap mengonfirmasi lewat panggilan.
   */
  autoAssign({ force = false } = {}) {
    this.ensureTables();
    const now = Date.now();
    if (!force && now - this.lastAutoAssign < AUTO_ASSIGN_THROTTLE_MS) return 0;
    this.lastAutoAssign = now;
    const teachers = this.db.prepare(`
      SELECT DISTINCT t.id FROM portal_facilitator_prefs fp
      JOIN portal_teachers t ON t.id = fp.teacher_id
      JOIN portal_teacher_trainings tr ON tr.teacher_id = t.id AND ${validity.certActiveSql('tr')}
      WHERE fp.auto_assign = 1 AND t.status = 'active'
    `).all().map((r) => r.id);
    if (!teachers.length) return 0;
    const today = todayIso();
    const busyDates = (teacherId) => new Set(this.db.prepare(`
      SELECT visit_date FROM portal_facilitator_calls
      WHERE teacher_id = ? AND status IN ('pending', 'hadir') AND visit_date >= ?
    `).all(teacherId, today).map((r) => String(r.visit_date).slice(0, 10)));
    const load = new Map(teachers.map((id) => [id, busyDates(id).size]));
    const jobsByTeacher = new Map(teachers.map((id) => [id, this.openJobsFor(id).filter((j) => !j.declinedBefore)]));
    const allKeys = new Map();
    for (const [tid, jobs] of jobsByTeacher) {
      for (const job of jobs) {
        if (!allKeys.has(job.key)) allKeys.set(job.key, { job, candidates: [] });
        allKeys.get(job.key).candidates.push(tid);
      }
    }
    let assigned = 0;
    const entries = [...allKeys.values()].sort((a, b) => String(a.job.date).localeCompare(String(b.job.date)));
    for (const { job, candidates } of entries) {
      const free = candidates
        .filter((tid) => !busyDates(tid).has(String(job.date).slice(0, 10)))
        .sort((a, b) => (load.get(a) || 0) - (load.get(b) || 0));
      for (const tid of free) {
        const teacher = teacherModel.findById(tid);
        if (!teacher) continue;
        try {
          this.claim(teacher, job.sourceType, job.sourceId, { mode: 'auto' });
          load.set(tid, (load.get(tid) || 0) + 1);
          assigned += 1;
          break;
        } catch (err) {
          if (err.statusCode !== 409) throw err;
        }
      }
    }
    return assigned;
  }

  // ------------------------------------------------------------ plotting admin
  /**
   * Papan plotting untuk Admin: semua kunjungan lunas yang akan datang, siapa
   * fasilitator utama & tim pos-nya (beserta status konfirmasi), serta kandidat
   * yang cocok (sertifikat sesuai, tidak bentrok tanggal, beban ringan).
   */
  adminBoard({ from, to } = {}) {
    this.ensureTables();
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) ? from : todayIso();
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) ? to : '9999-12-31';
    const ph = SV_PAYMENT_OK.map(() => '?').join(',');

    const tickets = this.db.prepare(`
      SELECT t.id, t.venue_id, t.package_id, t.title, t.visit_date, t.start_time, t.end_time, t.participant_count,
             t.buyer_name, t.status, t.facilitator_teacher_id, t.facilitator_assign_mode,
             vn.name AS venue_name, vn.city AS venue_city, p.name AS package_name
      FROM portal_tickets t
      JOIN portal_venues vn ON vn.id = t.venue_id
      LEFT JOIN portal_venue_packages p ON p.id = t.package_id
      WHERE t.status IN ('paid', 'visited') AND t.visit_date >= ? AND t.visit_date <= ?
      ORDER BY t.visit_date ASC, t.start_time ASC
    `).all(start, end).map((t) => ({
      ...this.shapeTicketJob(t),
      venueId: t.venue_id,
      packageId: t.package_id,
      venueName: t.venue_name,
      leadId: t.facilitator_teacher_id || null,
      assignMode: t.facilitator_assign_mode || '',
    }));

    const visits = this.db.prepare(`
      SELECT v.id, v.school_name, v.city, v.school_address, v.status, v.preferred_date, v.preferred_time,
             v.scheduled_date, v.scheduled_time, v.participants, v.assigned_teacher_id, v.program_id, p.title AS program_title
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      WHERE v.status IN ('submitted', 'approved')
        AND v.payment_status IN (${ph})
        AND COALESCE(v.scheduled_date, v.preferred_date) IS NOT NULL
        AND COALESCE(v.scheduled_date, v.preferred_date) >= ?
        AND COALESCE(v.scheduled_date, v.preferred_date) <= ?
      ORDER BY COALESCE(v.scheduled_date, v.preferred_date) ASC
    `).all(...SV_PAYMENT_OK, start, end).map((v) => ({
      ...this.shapeVisitJob(v),
      venueId: null,
      packageId: null,
      venueName: '',
      leadId: v.assigned_teacher_id || null,
      assignMode: '',
    }));

    const facilitators = this.db.prepare(`
      SELECT DISTINCT t.id, t.name, t.phone, t.teacher_code, t.status
      FROM portal_teachers t
      JOIN portal_teacher_trainings tr ON tr.teacher_id = t.id AND ${validity.certActiveSql('tr')}
      WHERE t.status = 'active'
      ORDER BY t.name COLLATE NOCASE
    `).all();
    const calls = this.db.prepare(`
      SELECT teacher_id, source_type, source_id, status, note, visit_date
      FROM portal_facilitator_calls
      WHERE source_type IN ('ticket_visit', 'school_visit')
    `).all();
    const callsBySource = new Map();
    const busy = new Map(); // teacherId -> Map(date -> key)
    const load = new Map();
    for (const c of calls) {
      const key = `${c.source_type}-${c.source_id}`;
      if (!callsBySource.has(key)) callsBySource.set(key, []);
      callsBySource.get(key).push(c);
      if (['pending', 'hadir'].includes(c.status) && c.visit_date && String(c.visit_date) >= start) {
        if (!busy.has(c.teacher_id)) busy.set(c.teacher_id, new Map());
        busy.get(c.teacher_id).set(String(c.visit_date).slice(0, 10), key);
        load.set(c.teacher_id, (load.get(c.teacher_id) || 0) + 1);
      }
    }
    const certByTeacher = new Map(facilitators.map((f) => [f.id, this.certifiedRows(f.id)]));
    const byId = new Map(facilitators.map((f) => [f.id, f]));
    const personOf = (id) => {
      const f = byId.get(id);
      if (f) return { id: f.id, name: f.name, code: f.teacher_code || '', phone: f.phone || '' };
      const t = this.db.prepare('SELECT id, name, phone, teacher_code FROM portal_teachers WHERE id = ?').get(id);
      return t ? { id: t.id, name: t.name, code: t.teacher_code || '', phone: t.phone || '' } : { id, name: `Fasilitator #${id}`, code: '', phone: '' };
    };

    const jobs = [...tickets, ...visits].map((job) => {
      const key = job.key;
      const day = String(job.date || '').slice(0, 10);
      const jobCalls = callsBySource.get(key) || [];
      const leadCall = job.leadId ? jobCalls.find((c) => c.teacher_id === job.leadId) : null;
      const team = jobCalls
        .filter((c) => c.teacher_id !== job.leadId && /^Tim/.test(c.note || '') && c.status !== 'tidak_hadir')
        .map((c) => ({ ...personOf(c.teacher_id), status: c.status, note: c.note || '' }));
      const declinedBy = jobCalls.filter((c) => c.status === 'tidak_hadir').map((c) => c.teacher_id);
      const involved = new Set([job.leadId, ...team.map((m) => m.id)].filter(Boolean));
      const candidates = facilitators
        .filter((f) => !involved.has(f.id))
        .map((f) => {
          const certs = certByTeacher.get(f.id) || [];
          const fits = job.sourceType === 'school_visit'
            ? this.hasSvCert(certs, job.programId)
            : this.ticketMatches(certs, { venue_id: job.venueId, package_id: job.packageId });
          const busyKey = busy.get(f.id) && busy.get(f.id).get(day);
          const limit = limits.refusal(f.id, { sourceType: job.sourceType, sourceId: job.sourceId, venueId: job.venueId, date: day });
          return {
            id: f.id,
            name: f.name,
            code: f.teacher_code || '',
            fits: fits && !limit,
            limit,
            busy: Boolean(busyKey && busyKey !== key),
            load: load.get(f.id) || 0,
            declined: declinedBy.includes(f.id),
          };
        })
        .sort((a, b) => (Number(b.fits) - Number(a.fits)) || (Number(a.busy) - Number(b.busy)) || (a.load - b.load) || a.name.localeCompare(b.name));
      let state = 'kosong';
      if (job.leadId) state = leadCall && leadCall.status === 'hadir' ? 'siap' : 'menunggu';
      return {
        key,
        sourceType: job.sourceType,
        sourceId: job.sourceId,
        kind: job.kind,
        title: job.title,
        venueId: job.venueId || null,
        venueName: job.venueName || '',
        locationName: job.locationName,
        groupName: job.groupName,
        date: day,
        time: job.time,
        participants: job.participants,
        state,
        assignMode: job.assignMode,
        lead: job.leadId ? { ...personOf(job.leadId), status: leadCall ? leadCall.status : 'pending', note: leadCall ? leadCall.note || '' : '' } : null,
        team,
        candidates,
      };
    });

    const summary = {
      total: jobs.length,
      kosong: jobs.filter((j) => j.state === 'kosong').length,
      menunggu: jobs.filter((j) => j.state === 'menunggu').length,
      siap: jobs.filter((j) => j.state === 'siap').length,
    };
    const roster = facilitators.map((f) => ({
      id: f.id,
      name: f.name,
      code: f.teacher_code || '',
      phone: f.phone || '',
      load: load.get(f.id) || 0,
      dates: [...((busy.get(f.id) || new Map()).keys())].sort(),
    }));
    return { today: todayIso(), summary, jobs, roster };
  }

  /** Admin menugaskan fasilitator sebagai utama (lead) atau tim pos. */
  adminAssign({ sourceType, sourceId, teacherId, role = 'lead' }) {
    this.ensureTables();
    const id = parseInt(sourceId, 10);
    const tid = parseInt(teacherId, 10);
    if (!['ticket_visit', 'school_visit'].includes(sourceType) || !id || !tid) throw httpError('Data penugasan tidak lengkap.');
    const teacher = teacherModel.findById(tid);
    if (!teacher || teacher.status !== 'active') throw httpError('Fasilitator tidak ditemukan.', 404);
    const certified = this.db.prepare(`SELECT 1 FROM portal_teacher_trainings WHERE teacher_id = ? AND ${validity.certActiveSql()} LIMIT 1`).get(tid);
    if (!certified) throw httpError('Fasilitator ini belum bersertifikat.', 409);
    if (sourceType === 'school_visit' && !this.hasSvCert(this.certifiedRows(tid))) {
      throw httpError('Fasilitator ini belum punya sertifikat School Visit yang berlaku.', 409);
    }

    const board = this.adminBoard({});
    const job = board.jobs.find((j) => j.sourceType === sourceType && j.sourceId === id);
    if (!job) throw httpError('Kunjungan tidak ditemukan atau belum lunas.', 404);
    if (sourceType === 'school_visit' && !this.hasSvCert(this.certifiedRows(tid), job.programId)) {
      throw httpError('Fasilitator ini belum bersertifikat untuk program School Visit ini.', 409);
    }
    const refused = limits.refusal(tid, { sourceType, sourceId: id, venueId: job.venueId, date: job.date });
    if (refused) throw httpError(`${refused}. Ubah di menu Batas Fasilitator.`, 409);
    const ts = nowIso();
    const upsert = this.db.prepare(`
      INSERT INTO portal_facilitator_calls
        (teacher_id, source_type, source_id, venue_id, title, visit_date, visit_time, location_name, participant_count, status, note, responded_at, created_at, updated_at)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, ?)
      ON CONFLICT(teacher_id, source_type, source_id) DO UPDATE SET
        status = 'pending', note = excluded.note, responded_at = NULL, updated_at = excluded.updated_at
    `);
    const title = sourceType === 'school_visit' ? `School Visit: ${job.title}` : `Kunjungan Wisata: ${job.title}`;
    const release = (oldId) => {
      this.db.prepare('DELETE FROM portal_facilitator_calls WHERE teacher_id = ? AND source_type = ? AND source_id = ?').run(oldId, sourceType, id);
      this.db.prepare('DELETE FROM portal_facilitator_baps WHERE teacher_id = ? AND source_type = ? AND source_id = ?').run(oldId, sourceType, id);
    };

    this.db.transaction(() => {
      if (role === 'team') {
        if (!job.lead) throw httpError('Tentukan fasilitator utama dulu sebelum menambah tim pos.', 409);
        if (job.lead.id === tid) throw httpError('Fasilitator ini sudah menjadi fasilitator utama.', 409);
        upsert.run(tid, sourceType, id, title, job.date, job.time, job.locationName, job.participants, 'Tim pos (ditugaskan Admin)', ts, ts);
        return;
      }
      if (job.lead && job.lead.id !== tid) release(job.lead.id);
      if (sourceType === 'ticket_visit') {
        this.db.prepare('UPDATE portal_tickets SET facilitator_teacher_id = ?, facilitator_assigned_at = ?, facilitator_assign_mode = ? WHERE id = ?')
          .run(tid, ts, 'admin', id);
      } else {
        this.db.prepare(`
          UPDATE portal_school_visits
          SET assigned_teacher_id = ?, status = 'approved',
              scheduled_date = COALESCE(scheduled_date, preferred_date),
              scheduled_time = COALESCE(scheduled_time, preferred_time, '08:00'),
              updated_at = ?
          WHERE id = ?
        `).run(tid, ts, id);
      }
      // Bila orang ini sebelumnya tim pada kunjungan yang sama, dia kini menjadi utama.
      upsert.run(tid, sourceType, id, title, job.date, job.time, job.locationName, job.participants, 'Ditugaskan Admin', ts, ts);
    })();
    return this.adminBoard({});
  }

  /** Admin mencabut penugasan (utama atau tim). Tugas utama kembali ke bursa. */
  adminUnassign({ sourceType, sourceId, teacherId }) {
    this.ensureTables();
    const id = parseInt(sourceId, 10);
    const tid = parseInt(teacherId, 10);
    if (!['ticket_visit', 'school_visit'].includes(sourceType) || !id || !tid) throw httpError('Data penugasan tidak lengkap.');
    const ts = nowIso();
    this.db.transaction(() => {
      if (sourceType === 'ticket_visit') {
        this.db.prepare('UPDATE portal_tickets SET facilitator_teacher_id = NULL, facilitator_assigned_at = NULL, facilitator_assign_mode = NULL WHERE id = ? AND facilitator_teacher_id = ?')
          .run(id, tid);
      } else {
        this.db.prepare("UPDATE portal_school_visits SET assigned_teacher_id = NULL, updated_at = ? WHERE id = ? AND assigned_teacher_id = ? AND status = 'approved'")
          .run(ts, id, tid);
      }
      this.db.prepare('DELETE FROM portal_facilitator_calls WHERE teacher_id = ? AND source_type = ? AND source_id = ?').run(tid, sourceType, id);
      this.db.prepare('DELETE FROM portal_facilitator_baps WHERE teacher_id = ? AND source_type = ? AND source_id = ?').run(tid, sourceType, id);
    })();
    return this.adminBoard({});
  }

  // ------------------------------------------------------------ beranda
  homeFor(teacher) {
    this.ensureTables();
    try { this.autoAssign(); } catch (err) { /* penugasan otomatis tidak boleh menghentikan beranda */ }
    const calls = teacherTraining.syncAndListFacilitatorCalls(teacher)
      .map((c) => ({ ...c, ...this.arrivalOf(c.sourceType, c.sourceId) }));
    const today = todayIso();
    const enrollments = teacherTraining.listRowsByTeacher(teacher.id).map((r) => teacherTraining.shape(r, { withProgress: true, teacher }));
    const programs = enrollments.map((e) => ({
      id: e.id,
      venueName: e.course.venueName,
      packageName: e.course.packageName,
      status: e.status,
      statusLabel: e.statusLabel,
      isCertified: e.isCertified,
      certExpired: e.certExpired,
      certExpiresAt: e.certExpiresAt,
      certDaysLeft: e.certDaysLeft,
      certExpiringSoon: e.certExpiringSoon,
      courseType: e.courseType,
      isSettled: e.payment.isSettled,
      paymentStatus: e.payment.status,
      progress: e.progress ? { done: e.progress.requiredCompleted, total: e.progress.requiredTotal } : null,
      certificateNumber: e.certificateNumber,
      placementName: e.placement && e.placement.venue ? e.placement.venue.name : null,
    }));
    const pending = calls.filter((c) => c.status === 'pending' && (!c.visitDate || c.visitDate >= today));
    const schedule = calls
      .filter((c) => c.status === 'hadir' && (!c.visitDate || c.visitDate >= today))
      .sort((a, b) => String(a.visitDate).localeCompare(String(b.visitDate)));
    const past = calls
      .filter((c) => c.status === 'hadir' && c.visitDate && c.visitDate < today)
      .sort((a, b) => String(b.visitDate).localeCompare(String(a.visitDate)))
      .slice(0, 10);
    const openJobs = this.openJobsFor(teacher.id);
    const teamJobs = this.teamJobsFor(teacher.id);
    const bapCount = this.db.prepare('SELECT COUNT(*) AS n FROM portal_facilitator_baps WHERE teacher_id = ?').get(teacher.id).n;
    return {
      today,
      prefs: this.getPrefs(teacher.id),
      programs,
      isCertified: programs.some((p) => p.isCertified),
      schoolVisit: {
        certified: teacherTraining.isSvCertified(teacher.id),
        waiting: this.openVisitRows().length,
      },
      limit: limits.summary(teacher.id),
      pendingCalls: pending,
      schedule,
      past,
      openJobs,
      teamJobs,
      bapCount,
      version: this.versionFor(teacher.id, pending, openJobs, schedule),
    };
  }

  versionFor(teacherId, pending, openJobs, schedule) {
    const sig = [
      pending.map((c) => `${c.id}:${c.visitDate}`).join(','),
      openJobs.map((j) => j.key).join(','),
      schedule.map((c) => `${c.id}:${c.visitDate}:${c.visitTime}:${this.arrivalOf(c.sourceType, c.sourceId).arrivedCount || 0}`).join(','),
    ].join('|');
    return crypto.createHash('sha1').update(`${teacherId}|${sig}`).digest('hex').slice(0, 16);
  }

  /** Pulse ringan untuk polling notifikasi. */
  pulseFor(teacher) {
    this.ensureTables();
    try { this.autoAssign(); } catch (err) { /* abaikan */ }
    const calls = teacherTraining.syncAndListFacilitatorCalls(teacher);
    const today = todayIso();
    const pending = calls.filter((c) => c.status === 'pending' && (!c.visitDate || c.visitDate >= today));
    const schedule = calls.filter((c) => c.status === 'hadir' && (!c.visitDate || c.visitDate >= today));
    const openJobs = this.openJobsFor(teacher.id);
    return {
      version: this.versionFor(teacher.id, pending, openJobs, schedule),
      pendingCalls: pending.map((c) => ({ id: c.id, title: c.title, visitDate: c.visitDate })),
      scheduleCount: schedule.length,
      openJobs: openJobs.map((j) => ({ key: j.key, title: j.title, date: j.date, kind: j.kind })),
    };
  }
}

const instance = new FacilitatorJobsModel();
module.exports = instance;
module.exports.FacilitatorJobsModel = FacilitatorJobsModel;
