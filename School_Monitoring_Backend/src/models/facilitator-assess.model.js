const { getDatabase } = require('./database');
const schoolVisitModel = require('./school-visit.model');

/**
 * FacilitatorAssessModel - Penilaian anak per wahana oleh fasilitator.
 *
 * Alur: panggilan hanya ada untuk kunjungan yang transaksinya selesai
 * (tiket wisata lunas atau School Visit lunas). Setelah fasilitator
 * menerima panggilan ("hadir"), barulah form penilaian terbuka.
 *
 * Satu pos = satu fasilitator = satu badge. Tiap fasilitator memilih pos yang
 * masih kosong dan hanya bisa memberi badge pos itu. Fasilitator boleh pindah
 * pos kapan saja; badge yang sudah diberikan tetap tersimpan. Data dibaca ulang
 * setiap beberapa detik, jadi semua perangkat melihat keadaan terbaru.
 *
 *   Wisata (ticket_visit)      : anak = peserta tiket, wahana = misi wisata,
 *                                bintang disimpan di portal_ticket_participant_stamps.
 *                                Bisa dinilai kapan saja, tanpa menunggu tanggal atau scan hadir.
 *   School Visit (school_visit): anak = peserta School Visit, wahana = misi program,
 *                                bintang disimpan di portal_school_visit_child_stars.
 *                                Bisa dinilai kapan saja.
 */

const TYPES = ['ticket_visit', 'school_visit'];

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

function safeJson(raw, fallback) {
  try { const v = JSON.parse(raw); return v === null || v === undefined ? fallback : v; } catch (err) { return fallback; }
}

const COLORS = ['#4e1d69', '#c2410c', '#0f766e', '#1d4ed8', '#a21caf', '#b45309', '#15803d', '#be123c'];

class FacilitatorAssessModel {
  constructor(db = getDatabase()) {
    this.db = db;
    this.ready = false;
  }

  ensureTables() {
    if (this.ready) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS portal_facilitator_posts (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type  TEXT NOT NULL,
        source_id    INTEGER NOT NULL,
        teacher_id   INTEGER NOT NULL,
        indicator_id INTEGER,
        updated_at   TEXT NOT NULL,
        UNIQUE(source_type, source_id, teacher_id)
      );
    `);
    const cols = this.db.prepare('PRAGMA table_info(portal_school_visit_child_stars)').all().map((c) => c.name);
    if (cols.length && !cols.includes('rated_by')) {
      this.db.exec('ALTER TABLE portal_school_visit_child_stars ADD COLUMN rated_by TEXT');
    }
    const st = this.db.prepare('PRAGMA table_info(portal_ticket_participant_stamps)').all().map((c) => c.name);
    if (st.length && !st.includes('stars')) {
      this.db.exec('ALTER TABLE portal_ticket_participant_stamps ADD COLUMN stars INTEGER');
    }
    this.ready = true;
  }

  // ------------------------------------------------------------ akses
  /** Panggilan "hadir" milik fasilitator untuk kunjungan ini (syarat membuka penilaian). */
  callFor(teacherId, sourceType, sourceId) {
    return this.db.prepare(`
      SELECT * FROM portal_facilitator_calls
      WHERE teacher_id = ? AND source_type = ? AND source_id = ? AND status = 'hadir'
    `).get(teacherId, sourceType, sourceId) || null;
  }

  ticketRow(id) {
    return this.db.prepare(`
      SELECT t.*, vn.name AS venue_name, vn.city AS venue_city
      FROM portal_tickets t JOIN portal_venues vn ON vn.id = t.venue_id
      WHERE t.id = ?
    `).get(id) || null;
  }

  visitRow(id) {
    return this.db.prepare('SELECT * FROM portal_school_visits WHERE id = ?').get(id) || null;
  }

  settled(sourceType, row) {
    if (!row) return false;
    if (sourceType === 'ticket_visit') return ['paid', 'visited'].includes(row.status);
    return ['paid', 'waived'].includes(row.payment_status) && ['approved', 'completed'].includes(row.status);
  }

  requireAccess(teacher, sourceType, sourceId) {
    this.ensureTables();
    if (!TYPES.includes(sourceType)) throw httpError('Jenis kunjungan tidak dikenal.');
    const id = parseInt(sourceId, 10);
    const row = sourceType === 'ticket_visit' ? this.ticketRow(id) : this.visitRow(id);
    if (!row) throw httpError('Kunjungan tidak ditemukan.', 404);
    if (!this.settled(sourceType, row)) {
      throw httpError('Transaksi kunjungan ini belum selesai. Penilaian terbuka setelah pembayaran lunas.', 403);
    }
    if (!this.callFor(teacher.id, sourceType, id)) {
      throw httpError('Terima panggilan kunjungan ini dulu (Bisa Hadir) untuk membuka form penilaian.', 403);
    }
    if (require('./teacher-training.model').lockedFor(teacher.id, sourceType, row.venue_id)) {
      throw httpError('Sertifikat Anda sudah habis masa berlaku. Perpanjang di menu Program untuk membuka penilaian.', 403);
    }
    return { id, row };
  }

  // ------------------------------------------------------------ daftar
  /** Kunjungan yang bisa dinilai fasilitator ini (panggilan diterima + lunas). */
  listFor(teacher) {
    this.ensureTables();
    const calls = this.db.prepare(`
      SELECT * FROM portal_facilitator_calls
      WHERE teacher_id = ? AND status = 'hadir' AND source_type IN ('ticket_visit', 'school_visit')
      ORDER BY visit_date DESC, id DESC
    `).all(teacher.id);
    const today = todayIso();
    return calls.map((c) => {
      const row = c.source_type === 'ticket_visit' ? this.ticketRow(c.source_id) : this.visitRow(c.source_id);
      if (!this.settled(c.source_type, row)) return null;
      const s = this.summary(c.source_type, row);
      return {
        sourceType: c.source_type,
        sourceId: c.source_id,
        kind: c.source_type === 'school_visit' ? 'School Visit' : 'Wisata',
        title: s.title,
        place: s.place,
        visitDate: s.date,
        visitTime: s.time,
        isToday: s.date === today,
        childCount: s.childCount,
        wahanaCount: s.wahanaCount,
        ratedCount: s.ratedCount,
      };
    }).filter(Boolean).sort((a, b) => {
      if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
      return String(b.visitDate).localeCompare(String(a.visitDate));
    });
  }

  summary(sourceType, row) {
    const data = sourceType === 'ticket_visit' ? this.ticketData(row) : this.visitData(row);
    const ratedCount = Object.values(data.ratings).reduce((n, byInd) => n + Object.values(byInd).filter((r) => r.stars || r.rated).length, 0);
    return {
      title: data.title,
      place: data.place,
      date: data.date,
      time: data.time,
      childCount: data.children.length,
      wahanaCount: data.wahana.length,
      ratedCount,
    };
  }

  // ------------------------------------------------------------ data
  venueWahana(venueId, packageId) {
    let rows = [];
    try {
      rows = this.db.prepare(`
        SELECT * FROM portal_raport_indicators WHERE venue_id = ? AND status = 'active' ORDER BY sort_order ASC, id ASC
      `).all(venueId);
    } catch (err) { rows = []; }
    if (packageId) {
      const pkg = this.db.prepare('SELECT mission_ids_json FROM portal_venue_packages WHERE id = ?').get(packageId);
      const ids = new Set(safeJson(pkg && pkg.mission_ids_json, []).map(Number));
      if (ids.size) rows = rows.filter((r) => ids.has(Number(r.id)));
    }
    return rows.map((m, i) => ({
      id: m.id,
      code: m.code || '',
      name: m.name,
      badgeName: m.badge_name || m.name,
      description: m.description || '',
      color: /^#[0-9a-f]{6}$/i.test(m.badge_color || '') ? m.badge_color : COLORS[i % COLORS.length],
    }));
  }

  ticketData(t) {
    const wahana = this.venueWahana(t.venue_id, t.package_id);
    const parts = this.db.prepare(`
      SELECT id, full_name, age, gender, ticket_type_name, checked_in_at
      FROM portal_ticket_participants WHERE ticket_id = ? ORDER BY sort_order ASC, id ASC
    `).all(t.id);
    const ratings = {};
    if (parts.length) {
      const ph = parts.map(() => '?').join(',');
      this.db.prepare(`
        SELECT participant_id, indicator_id, stars, stamped_by, stamped_at
        FROM portal_ticket_participant_stamps WHERE participant_id IN (${ph})
      `).all(...parts.map((p) => p.id)).forEach((s) => {
        const key = `p${s.participant_id}`;
        if (!ratings[key]) ratings[key] = {};
        ratings[key][s.indicator_id] = { stars: s.stars ? Number(s.stars) : null, by: s.stamped_by || '', at: s.stamped_at };
      });
    }
    return {
      title: t.title || t.venue_name,
      place: [t.venue_name, t.venue_city].filter(Boolean).join(' · '),
      group: t.buyer_name || '',
      date: t.visit_date || '',
      time: t.start_time ? `${String(t.start_time).slice(0, 5)}${t.end_time ? ` - ${String(t.end_time).slice(0, 5)}` : ''}` : '',
      wahana,
      children: parts.map((p, i) => ({
        key: `p${p.id}`,
        no: i + 1,
        name: p.full_name,
        info: [p.ticket_type_name, p.age ? `${p.age} th` : ''].filter(Boolean).join(' · '),
        arrivedAt: p.checked_in_at || null,
      })),
      ratings,
    };
  }

  visitData(v) {
    const visit = schoolVisitModel.findRequestById(v.id) || {};
    const programId = visit.program ? visit.program.id : v.program_id;
    const wahana = schoolVisitModel.listIndicators({ activeOnly: true, programId }).map((ind, i) => ({
      id: ind.id,
      code: ind.code || '',
      name: ind.name,
      badgeName: ind.badgeName || ind.name,
      description: ind.description || '',
      color: ind.badgeColor || COLORS[i % COLORS.length],
      badgeMinStars: ind.badgeMinStars || 3,
      criteria: ind.starCriteria || [],
      rubric: ind.rubric || [],
      rubricMax: ind.rubricMax,
    }));
    const date = v.scheduled_date || v.preferred_date || '';
    const children = (visit.children || []).map((c, i) => ({
      key: `c${c.id}`,
      no: i + 1,
      name: c.name,
      info: c.className ? `Kelas ${c.className}` : '',
      arrivedAt: null,
    }));
    const ratings = {};
    this.db.prepare('SELECT child_id, indicator_id, stars, updated_at, rated_by FROM portal_school_visit_child_stars WHERE visit_id = ?')
      .all(v.id).forEach((s) => {
        const key = `c${s.child_id}`;
        if (!ratings[key]) ratings[key] = {};
        ratings[key][s.indicator_id] = { stars: Number(s.stars), by: s.rated_by || '', at: s.updated_at };
      });
    // Penilaian rubrik (tingkat 0..N) menggantikan bintang lama.
    const levels = schoolVisitModel.childLevelMap(v.id);
    Object.entries(levels).forEach(([childId, byInd]) => {
      const key = `c${childId}`;
      if (!ratings[key]) ratings[key] = {};
      Object.entries(byInd).forEach(([indId, r]) => {
        ratings[key][indId] = { stars: r.stars, level: r.level, max: r.max, rated: true, by: r.by, at: r.at };
      });
    });
    return {
      title: visit.program ? visit.program.title : 'School Visit',
      place: [v.school_name, v.city].filter(Boolean).join(' · '),
      group: v.school_name || '',
      date,
      time: v.scheduled_time || v.preferred_time || '',
      wahana,
      children,
      ratings,
    };
  }

  team(sourceType, sourceId) {
    const rows = this.db.prepare(`
      SELECT c.teacher_id, t.name, p.indicator_id, p.updated_at AS posted_at
      FROM portal_facilitator_calls c
      JOIN portal_teachers t ON t.id = c.teacher_id
      LEFT JOIN portal_facilitator_posts p ON p.source_type = c.source_type AND p.source_id = c.source_id AND p.teacher_id = c.teacher_id
      WHERE c.source_type = ? AND c.source_id = ? AND c.status = 'hadir'
      ORDER BY t.name
    `).all(sourceType, sourceId);
    // Satu pos hanya untuk satu orang: bila bentrok, yang lebih dulu memilih yang berhak.
    const owner = new Map();
    rows.filter((r) => r.indicator_id)
      .sort((a, b) => String(a.posted_at).localeCompare(String(b.posted_at)) || a.teacher_id - b.teacher_id)
      .forEach((r) => { if (!owner.has(r.indicator_id)) owner.set(r.indicator_id, r.teacher_id); });
    return rows.map((r) => ({
      teacherId: r.teacher_id,
      name: r.name,
      wahanaId: r.indicator_id && owner.get(r.indicator_id) === r.teacher_id ? r.indicator_id : null,
    }));
  }

  /** Data lengkap satu sesi penilaian (dibaca ulang berkala oleh halaman). */
  session(teacher, sourceType, sourceId) {
    const { id, row } = this.requireAccess(teacher, sourceType, sourceId);
    const data = sourceType === 'ticket_visit' ? this.ticketData(row) : this.visitData(row);
    const team = this.team(sourceType, id);
    const me = team.find((m) => Number(m.teacherId) === Number(teacher.id));
    const labels = schoolVisitModel.starLabels ? schoolVisitModel.starLabels() : {};
    return {
      sourceType,
      sourceId: id,
      kind: sourceType === 'school_visit' ? 'School Visit' : 'Wisata',
      ...data,
      starLabels: labels,
      team,
      myWahanaId: me && data.wahana.some((w) => Number(w.id) === Number(me.wahanaId)) ? me.wahanaId : null,
      serverTime: nowIso(),
    };
  }

  /** Pilih atau pindah pos. indicatorId kosong = keluar dari pos. */
  setPost(teacher, sourceType, sourceId, indicatorId) {
    const { id, row } = this.requireAccess(teacher, sourceType, sourceId);
    const data = sourceType === 'ticket_visit' ? this.ticketData(row) : this.visitData(row);
    const ind = indicatorId ? parseInt(indicatorId, 10) : null;
    if (ind && !data.wahana.some((w) => Number(w.id) === ind)) throw httpError('Pos tidak ada di kunjungan ini.');
    const team = this.team(sourceType, id);
    const taken = ind && team.find((m) => Number(m.wahanaId) === ind && Number(m.teacherId) !== Number(teacher.id));
    if (taken) throw httpError(`Pos ini sudah diisi ${taken.name}.`, 409);
    this.db.prepare(`
      INSERT INTO portal_facilitator_posts (source_type, source_id, teacher_id, indicator_id, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(source_type, source_id, teacher_id) DO UPDATE SET indicator_id = excluded.indicator_id, updated_at = excluded.updated_at
    `).run(sourceType, id, teacher.id, ind, nowIso());
    return this.session(teacher, sourceType, id);
  }

  /** Simpan bintang satu anak di satu wahana. stars 0 = hapus penilaian. */
  rate(teacher, sourceType, sourceId, { childKey, indicatorId, stars, level }) {
    const { id, row } = this.requireAccess(teacher, sourceType, sourceId);
    const data = sourceType === 'ticket_visit' ? this.ticketData(row) : this.visitData(row);
    const ind = parseInt(indicatorId, 10);
    const n = parseInt(stars, 10);
    if (!data.wahana.some((w) => Number(w.id) === ind)) throw httpError('Pos tidak ada di kunjungan ini.');
    const mine = this.team(sourceType, id).find((m) => Number(m.teacherId) === Number(teacher.id));
    if (!mine || Number(mine.wahanaId) !== ind) throw httpError('Anda hanya bisa memberi badge pos Anda.', 403);
    const child = data.children.find((c) => c.key === String(childKey));
    if (!child) throw httpError('Anak ini bukan peserta kunjungan tersebut.', 404);
    if (sourceType !== 'ticket_visit' && level !== undefined) {
      // School Visit: tingkat rubrik 0..N (null = hapus penilaian).
      const indicator = schoolVisitModel.shapeIndicator(schoolVisitModel.findIndicator(ind));
      const by = String(teacher.name || 'Fasilitator').slice(0, 80);
      schoolVisitModel.setChildLevel(id, parseInt(String(childKey).slice(1), 10), indicator, level, by);
      return this.session(teacher, sourceType, id);
    }
    if (!Number.isInteger(n) || n < 0 || n > 5) throw httpError('Bintang harus 1 sampai 5.');
    const ts = nowIso();
    const by = String(teacher.name || 'Fasilitator').slice(0, 80);
    const numId = parseInt(String(childKey).slice(1), 10);
    if (sourceType === 'ticket_visit') {
      if (n === 0) {
        this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ? AND indicator_id = ?').run(numId, ind);
      } else {
        this.db.prepare(`
          INSERT INTO portal_ticket_participant_stamps (participant_id, indicator_id, stamped_by, stamped_at, stars)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(participant_id, indicator_id) DO UPDATE SET stars = excluded.stars, stamped_by = excluded.stamped_by, stamped_at = excluded.stamped_at
        `).run(numId, ind, by, ts, n);
      }
    } else if (n === 0) {
      this.db.prepare('DELETE FROM portal_school_visit_child_stars WHERE visit_id = ? AND child_id = ? AND indicator_id = ?').run(id, numId, ind);
    } else {
      this.db.prepare(`
        INSERT INTO portal_school_visit_child_stars (visit_id, child_id, indicator_id, stars, updated_at, rated_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(visit_id, child_id, indicator_id) DO UPDATE SET stars = excluded.stars, updated_at = excluded.updated_at, rated_by = excluded.rated_by
      `).run(id, numId, ind, n, ts, by);
    }
    return this.session(teacher, sourceType, id);
  }
}

const instance = new FacilitatorAssessModel();
module.exports = instance;
module.exports.FacilitatorAssessModel = FacilitatorAssessModel;
