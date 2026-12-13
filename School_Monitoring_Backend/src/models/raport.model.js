const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const bookingModel = require('./booking.model');
const childModel = require('./child.model');
const teacherModel = require('./teacher.model');
const { SCALE_LABELS } = require('../data/raport-indicators');

/**
 * RaportModel - Kartu Raport Digital kunjungan wisata (TANPA AI).
 *
 * Setiap venue memiliki indikator sendiri, penilaian per anak per kunjungan,
 * dan hasil kartu digital yang disimpan. Untuk AI Rapot Perilaku Anak gunakan
 * InsightService / AI_Rapot_Perilaku (khusus perilaku kelas, bukan wisata).
 */

function nowIso() {
  return new Date().toISOString();
}

function safeJson(value, fallback) {
  try {
    return JSON.parse(value || '');
  } catch (err) {
    return fallback;
  }
}

function parseIds(raw) {
  if (Array.isArray(raw)) return raw.map(Number).filter(Boolean);
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(Number).filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

const STAGE_ORDER = ['Experience', 'Engage', 'Conceptualize', 'Apply'];

/** Daftar stage valid, unik, dan urut tahap. Kosong bila tidak ada yang valid. */
function normalizeStages(value) {
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (err) { list = list.split(','); }
  }
  if (!Array.isArray(list)) list = [list];
  const set = new Set(list.map((s) => String(s || '').trim()));
  return STAGE_ORDER.filter((s) => set.has(s));
}

/** Stage dari body: `stages` (banyak) atau `stage` (satu). null bila tidak dikirim. */
function stagesFromInput(data) {
  if (data.stages !== undefined) return normalizeStages(data.stages);
  if (data.stage !== undefined) return normalizeStages([data.stage]);
  return null;
}

function rowStages(row) {
  const list = row.stages ? normalizeStages(row.stages) : [];
  return list.length ? list : normalizeStages([row.stage]);
}

function shapeIndicator(row) {
  if (!row) return null;
  const stages = rowStages(row);
  return {
    id: row.id,
    venueId: row.venue_id,
    code: row.code,
    name: row.name,
    description: row.description,
    stage: stages[0] || row.stage,
    stages,
    category: row.category,
    sortOrder: row.sort_order,
    badgeName: row.badge_name || null,
    badgeIcon: row.badge_icon || null,
    badgeColor: row.badge_color || null,
    badgeImage: row.badge_image || null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeResult(row) {
  if (!row) return null;
  return {
    id: row.id,
    bookingId: row.booking_id,
    childId: row.child_id,
    statusKesiapsiagaan: row.status_kesiapsiagaan,
    ringkasanCapaian: row.ringkasan_capaian,
    stageExperience: row.stage_experience,
    stageEngage: row.stage_engage,
    stageConceptualize: row.stage_conceptualize,
    stageApply: row.stage_apply,
    narasiPerkembangan: row.narasi_perkembangan,
    rekomendasi: safeJson(row.rekomendasi_json, []),
    catatanGuru: safeJson(row.catatan_guru_json, []),
    evaluasiIndikator: safeJson(row.evaluasi_indikator_json, []),
    evaluasiWahana: safeJson(row.evaluasi_wahana_json, []),
    modelUsed: row.model_used,
    engine: row.engine,
    fallbackUsed: Boolean(row.fallback_used),
    generatedAt: row.generated_at,
    updatedAt: row.updated_at,
  };
}

class RaportModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  listIndicators(venueId, { activeOnly = false } = {}) {
    const rows = activeOnly
      ? this.db.prepare(`
        SELECT * FROM portal_raport_indicators
        WHERE venue_id = ? AND status = 'active'
        ORDER BY sort_order ASC, id ASC
      `).all(venueId)
      : this.db.prepare(`
        SELECT * FROM portal_raport_indicators
        WHERE venue_id = ?
        ORDER BY sort_order ASC, id ASC
      `).all(venueId);
    return rows.map(shapeIndicator);
  }

  findIndicator(id, venueId) {
    return this.db.prepare(
      'SELECT * FROM portal_raport_indicators WHERE id = ? AND venue_id = ?'
    ).get(id, venueId) || null;
  }

  createIndicator(venueId, data) {
    // Stage adalah tahap pembelajaran: satu stage boleh berisi banyak misi,
    // dan satu misi boleh berada di lebih dari satu stage.
    const picked = stagesFromInput(data);
    const stages = picked && picked.length ? picked : ['Apply'];
    const code = String(data.code || '').trim().toUpperCase()
      || `IND-${Date.now().toString(36).toUpperCase().slice(-4)}`;
    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_raport_indicators
        (venue_id, code, name, description, stage, stages, category, sort_order,
         badge_name, badge_icon, badge_color, badge_image, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      venueId,
      code,
      String(data.name || '').trim(),
      String(data.description || '').trim(),
      stages[0],
      JSON.stringify(stages),
      String(data.category || 'Kesiapsiagaan').trim(),
      Number.isFinite(Number(data.sortOrder)) ? Number(data.sortOrder) : 99,
      String(data.badgeName || data.badge_name || '').trim() || null,
      String(data.badgeIcon || data.badge_icon || '').trim().slice(0, 4) || null,
      String(data.badgeColor || data.badge_color || '').trim() || null,
      String(data.badgeImage || data.badge_image || '').trim() || null,
      data.status === 'inactive' ? 'inactive' : 'active',
      timestamp,
      timestamp
    );
    return this.findIndicator(inserted.lastInsertRowid, venueId);
  }

  updateIndicator(id, venueId, data) {
    const current = this.findIndicator(id, venueId);
    if (!current) return null;
    const picked = stagesFromInput(data);
    const stages = picked && picked.length ? picked : rowStages(current);
    this.db.prepare(`
      UPDATE portal_raport_indicators
      SET code = ?, name = ?, description = ?, stage = ?, stages = ?, category = ?,
          sort_order = ?, badge_name = ?, badge_icon = ?, badge_color = ?, badge_image = ?,
          status = ?, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(
      data.code !== undefined ? String(data.code).trim().toUpperCase() : current.code,
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.description !== undefined ? String(data.description).trim() : current.description,
      stages[0],
      JSON.stringify(stages),
      data.category !== undefined ? String(data.category).trim() : current.category,
      data.sortOrder !== undefined ? Number(data.sortOrder) || 0 : current.sort_order,
      data.badgeName !== undefined || data.badge_name !== undefined
        ? String(data.badgeName ?? data.badge_name ?? '').trim() || null
        : current.badge_name,
      data.badgeIcon !== undefined || data.badge_icon !== undefined
        ? String(data.badgeIcon ?? data.badge_icon ?? '').trim().slice(0, 4) || null
        : current.badge_icon,
      data.badgeColor !== undefined || data.badge_color !== undefined
        ? String(data.badgeColor ?? data.badge_color ?? '').trim() || null
        : current.badge_color,
      data.badgeImage !== undefined || data.badge_image !== undefined
        ? String(data.badgeImage ?? data.badge_image ?? '').trim() || null
        : current.badge_image,
      data.status !== undefined
        ? (data.status === 'inactive' ? 'inactive' : 'active')
        : current.status,
      nowIso(),
      id,
      venueId
    );
    return this.findIndicator(id, venueId);
  }

  deleteIndicator(id, venueId) {
    const used = this.db.prepare(
      'SELECT COUNT(*) AS total FROM portal_raport_assessments WHERE indicator_id = ? AND venue_id = ?'
    ).get(id, venueId).total;
    if (used > 0) {
      const error = new Error('Misi sudah memiliki penilaian. Nonaktifkan saja agar riwayat tetap utuh.');
      error.statusCode = 409;
      throw error;
    }
    return this.db.prepare(
      'DELETE FROM portal_raport_indicators WHERE id = ? AND venue_id = ?'
    ).run(id, venueId).changes > 0;
  }

  setBadgeImage(id, venueId, fileName) {
    const indicator = this.findIndicator(id, venueId);
    if (!indicator) return null;
    this.db.prepare(`
      UPDATE portal_raport_indicators SET badge_image = ?, updated_at = ? WHERE id = ? AND venue_id = ?
    `).run(fileName, nowIso(), id, venueId);
    return this.findIndicator(id, venueId);
  }

  clearBadgeImage(id, venueId) {
    const indicator = this.findIndicator(id, venueId);
    if (!indicator) return null;
    this.db.prepare(`
      UPDATE portal_raport_indicators
      SET badge_image = NULL, badge_name = NULL, badge_icon = NULL, badge_color = NULL, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(nowIso(), id, venueId);
    return this.findIndicator(id, venueId);
  }

  /** Penilaian satu anak pada satu kunjungan, joined dengan indikator. */
  getAssessments(bookingId, childId) {
    return this.db.prepare(`
      SELECT a.*, i.code, i.name AS indicator_name, i.stage, i.stages, i.description,
             i.badge_name, i.badge_icon, i.badge_color, i.badge_image
      FROM portal_raport_assessments a
      JOIN portal_raport_indicators i ON i.id = a.indicator_id
      WHERE a.booking_id = ? AND a.child_id = ?
      ORDER BY i.sort_order ASC, i.id ASC
    `).all(bookingId, childId);
  }

  assessmentCount(bookingId, childId) {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS total FROM portal_raport_assessments
      WHERE booking_id = ? AND child_id = ?
    `).get(bookingId, childId);
    return row ? Number(row.total) : 0;
  }

  /** Hapus seluruh penilaian satu anak (CRUD: delete). */
  deleteAssessments(bookingId, childId) {
    this.db.prepare(
      'DELETE FROM portal_raport_assessments WHERE booking_id = ? AND child_id = ?'
    ).run(bookingId, childId);
    this.deleteResult(bookingId, childId);
  }

  /**
   * Simpan semua nilai satu anak dalam satu transaksi.
   * Entries: [{ indicatorId, score, note }]
   */
  saveAssessments({ venueId, bookingId, childId, entries, manager }) {
    const timestamp = nowIso();
    const insert = this.db.prepare(`
      INSERT INTO portal_raport_assessments
        (venue_id, booking_id, child_id, indicator_id, score, scale, note,
         completed, is_absent, assessed_by, assessed_by_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      ON CONFLICT(booking_id, child_id, indicator_id) DO UPDATE SET
        score = excluded.score,
        scale = excluded.scale,
        note = excluded.note,
        completed = excluded.completed,
        assessed_by = excluded.assessed_by,
        assessed_by_name = excluded.assessed_by_name,
        updated_at = excluded.updated_at
    `);

    const run = this.db.transaction(() => {
      for (const entry of entries) {
        const indicator = this.findIndicator(entry.indicatorId, venueId);
        if (!indicator) {
          const error = new Error('Misi tidak ditemukan pada wisata ini.');
          error.statusCode = 400;
          throw error;
        }
        const score = Math.max(0, Math.min(3, parseInt(entry.score, 10) || 0));
        insert.run(
          venueId,
          bookingId,
          childId,
          indicator.id,
          score,
          SCALE_LABELS[score],
          String(entry.note || '').trim() || null,
          entry.completed ? 1 : 0,
          manager ? manager.id : null,
          manager ? manager.name : null,
          timestamp,
          timestamp
        );
      }
    });
    run();
    return this.getAssessments(bookingId, childId);
  }

  getResult(bookingId, childId) {
    const row = this.db.prepare(
      'SELECT * FROM portal_raports WHERE booking_id = ? AND child_id = ?'
    ).get(bookingId, childId);
    return shapeResult(row);
  }

  /** Penilaian berubah: hasil lama tidak boleh dipakai lagi. */
  deleteResult(bookingId, childId) {
    this.db.prepare(
      'DELETE FROM portal_raports WHERE booking_id = ? AND child_id = ?'
    ).run(bookingId, childId);
  }

  saveResult({ venueId, bookingId, childId, output, modelUsed, engine, fallbackUsed, evaluasiIndikator, evaluasiWahana }) {
    const timestamp = nowIso();
    this.db.prepare(`
      INSERT INTO portal_raports
        (venue_id, booking_id, child_id, status_kesiapsiagaan, ringkasan_capaian,
         stage_experience, stage_engage, stage_conceptualize, stage_apply,
         narasi_perkembangan, rekomendasi_json, catatan_guru_json,
         evaluasi_indikator_json, evaluasi_wahana_json, model_used, engine,
         fallback_used, generated_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(booking_id, child_id) DO UPDATE SET
        status_kesiapsiagaan = excluded.status_kesiapsiagaan,
        ringkasan_capaian = excluded.ringkasan_capaian,
        stage_experience = excluded.stage_experience,
        stage_engage = excluded.stage_engage,
        stage_conceptualize = excluded.stage_conceptualize,
        stage_apply = excluded.stage_apply,
        narasi_perkembangan = excluded.narasi_perkembangan,
        rekomendasi_json = excluded.rekomendasi_json,
        catatan_guru_json = excluded.catatan_guru_json,
        evaluasi_indikator_json = excluded.evaluasi_indikator_json,
        evaluasi_wahana_json = excluded.evaluasi_wahana_json,
        model_used = excluded.model_used,
        engine = excluded.engine,
        fallback_used = excluded.fallback_used,
        generated_at = excluded.generated_at,
        updated_at = excluded.updated_at
    `).run(
      venueId,
      bookingId,
      childId,
      output.status_kesiapsiagaan,
      output.ringkasan_capaian,
      output.stage_experience || null,
      output.stage_engage || null,
      output.stage_conceptualize || null,
      output.stage_apply || null,
      output.narasi_perkembangan,
      JSON.stringify(output.rekomendasi_orang_tua || []),
      JSON.stringify(output.catatan_guru || []),
      JSON.stringify(evaluasiIndikator || []),
      JSON.stringify(evaluasiWahana || []),
      modelUsed || 'rule-based',
      engine || 'rule-based',
      fallbackUsed ? 1 : 0,
      timestamp,
      timestamp
    );
    return this.getResult(bookingId, childId);
  }

  /** Daftar kunjungan + peserta + progres penilaian, untuk tab Raport. */
  listBookingParticipants(venueId) {
    const indicators = this.listIndicators(venueId, { activeOnly: true });
    const total = indicators.length;
    const bookings = bookingModel.listByVenue(venueId, { limit: 300 })
      .filter((row) => row.status === 'APPROVED');

    return bookings.map((booking) => {
      const teacher = teacherModel.findById(booking.teacher_id);
      const children = parseIds(booking.child_ids)
        .map((id) => childModel.findById(id))
        .filter(Boolean);
      const participants = children.map((child) => {
        const assessed = this.assessmentCount(booking.id, child.id);
        const result = this.getResult(booking.id, child.id);
        return {
          childId: child.id,
          name: child.name,
          className: child.class_name,
          gender: child.gender,
          assessed,
          total,
          complete: total > 0 && assessed >= total,
          hasRaport: Boolean(result),
          statusKesiapsiagaan: result ? result.statusKesiapsiagaan : null,
          generatedAt: result ? result.generatedAt : null,
        };
      });
      return {
        bookingId: booking.id,
        bookingCode: booking.booking_code,
        visitDate: booking.visit_date,
        startTime: booking.start_time,
        endTime: booking.end_time,
        packageName: booking.package_name,
        status: booking.status,
        visitStatus: booking.visit_status,
        arrived: ['CHECKED_IN', 'COMPLETED'].includes(String(booking.visit_status || '').toUpperCase()),
        schoolName: teacher ? teacher.school_name : '',
        teacherName: teacher ? teacher.name : '',
        participants,
      };
    });
  }

  /**
   * Detail satu peserta: identitas, indikator, nilai, dan hasil raport.
   */
  findParticipant(venueId, bookingId, childId) {
    const booking = bookingModel.findByIdForVenue(bookingId, venueId);
    if (!booking) return null;
    if (!parseIds(booking.child_ids).includes(Number(childId))) return null;

    const child = childModel.findById(childId);
    if (!child) return null;
    const teacher = teacherModel.findById(booking.teacher_id);
    const indicators = this.listIndicators(venueId, { activeOnly: true });
    const assessments = this.getAssessments(bookingId, childId);
    const byIndicator = new Map(assessments.map((item) => [item.indicator_id, item]));

    return {
      booking,
      teacher,
      child,
      indicators: indicators.map((indicator) => {
        const assessed = byIndicator.get(indicator.id);
        return {
          ...indicator,
          score: assessed ? assessed.score : null,
          scale: assessed ? assessed.scale : null,
          note: assessed ? assessed.note : null,
          completed: assessed ? Boolean(assessed.completed) : false,
        };
      }),
      assessments,
      result: this.getResult(bookingId, childId),
      total: indicators.length,
      assessed: assessments.length,
    };
  }
}

const instance = new RaportModel();

module.exports = instance;
module.exports.RaportModel = RaportModel;
module.exports.shapeIndicator = shapeIndicator;
module.exports.normalizeStages = normalizeStages;
module.exports.shapeResult = shapeResult;
