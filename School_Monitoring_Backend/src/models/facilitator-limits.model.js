/**
 * Batas fasilitator yang diatur Admin Kidversa:
 *   - paused       : tidak menerima tugas baru
 *   - maxPerMonth  : jumlah tugas paling banyak per bulan (kosong = tanpa batas)
 *   - blocked      : program yang ditutup ('sv' = School Visit, 'v<id>' = wisata)
 * Tugas yang sudah dipegang tidak ikut dicabut; Admin mencabutnya lewat Plotting.
 */
const { getDatabase } = require('./database');

function httpError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

const currentMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).slice(0, 7);
const scopeOf = (sourceType, venueId) => (sourceType === 'school_visit' ? 'sv' : `v${venueId}`);

class FacilitatorLimitsModel {
  get db() {
    return getDatabase();
  }

  get(teacherId) {
    const row = this.db.prepare('SELECT * FROM portal_facilitator_limits WHERE teacher_id = ?').get(teacherId);
    let blocked = [];
    try { blocked = row ? JSON.parse(row.blocked_json || '[]') : []; } catch (err) { blocked = []; }
    return {
      paused: Boolean(row && row.paused),
      maxPerMonth: (row && row.max_per_month) || null,
      blocked: Array.isArray(blocked) ? blocked.map(String) : [],
    };
  }

  usedInMonth(teacherId, month, exceptKey = '') {
    return this.db.prepare(`
      SELECT source_type, source_id FROM portal_facilitator_calls
      WHERE teacher_id = ? AND status IN ('pending', 'hadir') AND source_type IN ('ticket_visit', 'school_visit')
        AND substr(visit_date, 1, 7) = ?
    `).all(teacherId, month).filter((r) => `${r.source_type}-${r.source_id}` !== exceptKey).length;
  }

  /** Alasan tugas ditolak untuk fasilitator ini, atau null bila boleh. */
  refusal(teacherId, { sourceType, sourceId, venueId, date }, limits = this.get(teacherId)) {
    if (limits.paused) return 'Dijeda Admin';
    if (limits.blocked.includes(scopeOf(sourceType, venueId))) return 'Program ditutup Admin';
    const month = String(date || '').slice(0, 7);
    if (limits.maxPerMonth && month && this.usedInMonth(teacherId, month, `${sourceType}-${sourceId}`) >= limits.maxPerMonth) {
      return `Batas ${limits.maxPerMonth} tugas sebulan penuh`;
    }
    return null;
  }

  summary(teacherId) {
    const limits = this.get(teacherId);
    return {
      paused: limits.paused,
      maxPerMonth: limits.maxPerMonth,
      usedThisMonth: this.usedInMonth(teacherId, currentMonth()),
      blockedCount: limits.blocked.length,
    };
  }

  /** Semua fasilitator (pernah ikut pelatihan) beserta program dan batasnya. */
  adminList() {
    const rows = this.db.prepare(`
      SELECT t.id, t.name, t.teacher_code, tr.course_type, tr.venue_id, tr.placement_venue_id
      FROM portal_teachers t
      JOIN portal_teacher_trainings tr ON tr.teacher_id = t.id
      WHERE t.status = 'active'
      ORDER BY t.name COLLATE NOCASE
    `).all();
    const venueName = this.db.prepare('SELECT name FROM portal_venues WHERE id = ?');
    const people = new Map();
    for (const r of rows) {
      if (!people.has(r.id)) people.set(r.id, { id: r.id, name: r.name, code: r.teacher_code || '', programs: new Map() });
      const programs = people.get(r.id).programs;
      if (r.course_type === 'school_visit') {
        programs.set('sv', 'School Visit');
        continue;
      }
      for (const venueId of [r.venue_id, r.placement_venue_id].filter(Boolean)) {
        const venue = venueName.get(venueId);
        if (venue) programs.set(`v${venueId}`, venue.name);
      }
    }
    return [...people.values()].map((p) => {
      const limits = this.get(p.id);
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        paused: limits.paused,
        maxPerMonth: limits.maxPerMonth,
        usedThisMonth: this.usedInMonth(p.id, currentMonth()),
        programs: [...p.programs].map(([key, name]) => ({ key, name, allowed: !limits.blocked.includes(key) })),
      };
    });
  }

  save(teacherId, data = {}) {
    const id = parseInt(teacherId, 10);
    if (!id || !this.db.prepare('SELECT 1 FROM portal_teachers WHERE id = ?').get(id)) throw httpError('Fasilitator tidak ditemukan.', 404);
    const current = this.get(id);
    const paused = data.paused === undefined ? current.paused : Boolean(data.paused);
    let { maxPerMonth, blocked } = current;
    if (data.maxPerMonth !== undefined) {
      maxPerMonth = data.maxPerMonth === null || data.maxPerMonth === '' ? null : parseInt(data.maxPerMonth, 10);
      if (maxPerMonth !== null && !(maxPerMonth >= 1 && maxPerMonth <= 60)) throw httpError('Batas tugas diisi 1 sampai 60.');
    }
    if (data.blocked !== undefined) {
      if (!Array.isArray(data.blocked)) throw httpError('Daftar program tidak valid.');
      blocked = [...new Set(data.blocked.map(String).filter((k) => /^(sv|v\d+)$/.test(k)))];
    }
    this.db.prepare(`
      INSERT INTO portal_facilitator_limits (teacher_id, paused, max_per_month, blocked_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(teacher_id) DO UPDATE SET paused = excluded.paused, max_per_month = excluded.max_per_month,
        blocked_json = excluded.blocked_json, updated_at = excluded.updated_at
    `).run(id, paused ? 1 : 0, maxPerMonth, JSON.stringify(blocked), new Date().toISOString());
    return this.adminList();
  }
}

module.exports = new FacilitatorLimitsModel();
