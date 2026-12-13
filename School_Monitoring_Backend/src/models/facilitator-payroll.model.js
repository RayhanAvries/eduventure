const { getDatabase } = require('./database');
const validity = require('../utils/cert-validity');

/**
 * Fasilitator untuk Admin Kidversa:
 *   1. Daftar fasilitator bersertifikat (otomatis dari sertifikat pelatihan) beserta
 *      tempat sertifikasinya (wisata / program / School Visit) dan masa berlakunya.
 *   2. Honor bulanan dalam bentuk BAP (Berita Acara Pembayaran) Honorarium Fasilitator.
 *
 * Tugas yang dihitung honornya: panggilan berstatus "hadir" (fasilitator siap)
 * yang kunjungannya SUDAH SELESAI pada bulan itu (tiket 'visited' / School Visit 'completed').
 * Tarif per tugas diatur Admin (utama vs tim pos, wisata vs School Visit).
 * BAP yang disetujui dibekukan (rincian disimpan), lalu ditandai dibayar.
 */

const RATE_KEY = 'facilitator_honor_rates';
const DEFAULT_RATES = { ticketLead: 150000, ticketTeam: 100000, svLead: 200000, svTeam: 125000 };
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const STATUS_LABEL = { draft: 'Belum disetujui', approved: 'Disetujui, belum dibayar', paid: 'Sudah dibayar' };

function nowIso() { return new Date().toISOString(); }
function todayJkt() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
function normPeriod(value) {
  const v = String(value || '').slice(0, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : todayJkt().slice(0, 7);
}
function periodLabel(period) {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
function lastDay(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

class FacilitatorPayrollModel {
  constructor() {
    this.ready = false;
  }

  get db() { return getDatabase(); }

  ensure() {
    if (this.ready) return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS portal_app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
      CREATE TABLE IF NOT EXISTS portal_facilitator_payrolls (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        period          TEXT NOT NULL,
        teacher_id      INTEGER NOT NULL,
        bap_number      TEXT NOT NULL,
        items_json      TEXT NOT NULL,
        gross           INTEGER NOT NULL DEFAULT 0,
        adjustment      INTEGER NOT NULL DEFAULT 0,
        adjustment_note TEXT,
        net             INTEGER NOT NULL DEFAULT 0,
        status          TEXT NOT NULL DEFAULT 'approved',
        approved_at     TEXT,
        paid_at         TEXT,
        transfer_ref    TEXT,
        bank_snapshot   TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        UNIQUE(period, teacher_id)
      );
    `);
    this.ready = true;
  }

  // ---------------------------------------------------------------- tarif
  rates() {
    this.ensure();
    const row = this.db.prepare('SELECT value FROM portal_app_settings WHERE key = ?').get(RATE_KEY);
    let saved = {};
    try { saved = row ? JSON.parse(row.value) || {} : {}; } catch (err) { saved = {}; }
    const out = { ...DEFAULT_RATES };
    Object.keys(DEFAULT_RATES).forEach((k) => {
      if (saved[k] !== undefined && Number.isFinite(Number(saved[k]))) out[k] = Math.max(0, Math.round(Number(saved[k])));
    });
    return out;
  }

  saveRates(data = {}) {
    this.ensure();
    const next = this.rates();
    Object.keys(DEFAULT_RATES).forEach((k) => {
      if (data[k] !== undefined && data[k] !== '') {
        const v = Math.round(Number(data[k]));
        if (!Number.isFinite(v) || v < 0 || v > 100000000) throw httpError('Tarif honor harus angka 0 atau lebih.');
        next[k] = v;
      }
    });
    this.db.prepare(`
      INSERT INTO portal_app_settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(RATE_KEY, JSON.stringify(next), nowIso());
    return next;
  }

  // ---------------------------------------------------------------- daftar fasilitator
  directory() {
    this.ensure();
    const db = this.db;
    const rows = db.prepare(`
      SELECT tr.*, t.name AS t_name, t.phone AS t_phone, t.email AS t_email, t.city AS t_city, t.teacher_code AS t_code,
             t.status AS t_status, t.school_name AS t_school,
             vn.name AS venue_name, vn.city AS venue_city, pv.name AS placement_name, p.name AS package_name
      FROM portal_teacher_trainings tr
      JOIN portal_teachers t ON t.id = tr.teacher_id
      LEFT JOIN portal_venues vn ON vn.id = tr.venue_id
      LEFT JOIN portal_venues pv ON pv.id = tr.placement_venue_id
      LEFT JOIN portal_venue_packages p ON p.id = tr.package_id
      WHERE tr.status = 'certified'
      ORDER BY t.name COLLATE NOCASE, tr.certified_at DESC
    `).all();
    const today = todayJkt();
    const month = today.slice(0, 7);
    const people = new Map();
    for (const r of rows) {
      if (!people.has(r.teacher_id)) {
        people.set(r.teacher_id, {
          id: r.teacher_id,
          name: r.t_name,
          code: r.t_code || '',
          phone: r.t_phone || '',
          email: r.t_email || '',
          city: r.t_city || '',
          school: r.t_school || '',
          accountActive: r.t_status === 'active',
          certs: [],
        });
      }
      const expires = validity.expiryOf(db, r);
      const isSv = r.course_type === 'school_visit';
      people.get(r.teacher_id).certs.push({
        id: r.id,
        kind: isSv ? 'school_visit' : 'wisata',
        place: isSv ? 'Kidversa School Visit' : (r.venue_name || 'Wisata'),
        city: isSv ? '' : (r.venue_city || ''),
        program: isSv ? 'Semua topik School Visit' : (r.package_name || 'Semua program di wisata ini'),
        placement: r.placement_name || '',
        number: r.certificate_number || r.certificate_code || '',
        certifiedAt: r.certified_at ? String(r.certified_at).slice(0, 10) : '',
        expiresAt: expires === '9999-12-31' ? '' : expires,
        active: validity.isCertActive(db, r),
      });
    }
    const tasks = db.prepare(`
      SELECT c.teacher_id, c.status, c.visit_date,
        CASE WHEN c.source_type = 'ticket_visit' THEN (SELECT status FROM portal_tickets WHERE id = c.source_id)
             ELSE (SELECT status FROM portal_school_visits WHERE id = c.source_id) END AS src_status
      FROM portal_facilitator_calls c
      WHERE c.source_type IN ('ticket_visit', 'school_visit')
    `).all();
    const list = [...people.values()].map((p) => {
      const mine = tasks.filter((t) => t.teacher_id === p.id);
      const done = mine.filter((t) => t.status === 'hadir' && ['visited', 'completed'].includes(t.src_status));
      return {
        ...p,
        active: p.accountActive && p.certs.some((c) => c.active),
        upcoming: mine.filter((t) => ['pending', 'hadir'].includes(t.status) && String(t.visit_date || '') >= today && !['visited', 'completed'].includes(t.src_status)).length,
        doneThisMonth: done.filter((t) => String(t.visit_date || '').startsWith(month)).length,
        doneTotal: done.length,
      };
    });
    return {
      facilitators: list,
      summary: {
        total: list.length,
        active: list.filter((f) => f.active).length,
        wisata: list.filter((f) => f.certs.some((c) => c.active && c.kind === 'wisata')).length,
        schoolVisit: list.filter((f) => f.certs.some((c) => c.active && c.kind === 'school_visit')).length,
      },
    };
  }

  // ---------------------------------------------------------------- honor bulanan
  /** Rincian tugas selesai satu fasilitator pada satu bulan (belum dibekukan). */
  liveItems(teacherId, period, rates = this.rates()) {
    const from = `${period}-01`;
    const to = lastDay(period);
    const calls = this.db.prepare(`
      SELECT c.* FROM portal_facilitator_calls c
      WHERE c.teacher_id = ? AND c.status = 'hadir' AND c.source_type IN ('ticket_visit', 'school_visit')
        AND c.visit_date BETWEEN ? AND ?
      ORDER BY c.visit_date ASC, c.id ASC
    `).all(teacherId, from, to);
    const items = [];
    for (const c of calls) {
      const isSv = c.source_type === 'school_visit';
      const src = isSv
        ? this.db.prepare(`SELECT v.status, v.school_name, v.participants, v.request_code, p.title AS program
            FROM portal_school_visits v LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id WHERE v.id = ?`).get(c.source_id)
        : this.db.prepare(`SELECT t.status, t.ticket_code, t.title, t.institution_name, t.buyer_name, t.participant_count, vn.name AS venue_name
            FROM portal_tickets t JOIN portal_venues vn ON vn.id = t.venue_id WHERE t.id = ?`).get(c.source_id);
      if (!src) continue;
      const done = isSv ? src.status === 'completed' : src.status === 'visited';
      if (!done) continue;
      const team = /^Tim/i.test(c.note || '');
      const rate = isSv ? (team ? rates.svTeam : rates.svLead) : (team ? rates.ticketTeam : rates.ticketLead);
      items.push({
        key: `${c.source_type}-${c.source_id}`,
        date: String(c.visit_date || '').slice(0, 10),
        kind: isSv ? 'School Visit' : 'Kunjungan Wisata',
        activity: isSv ? `${src.program || 'School Visit'} (${src.request_code || ''})` : `${src.title || 'Kunjungan'} (${src.ticket_code})`,
        place: isSv ? (src.school_name || '-') : (src.venue_name || '-'),
        group: isSv ? (src.school_name || '') : (src.institution_name || src.buyer_name || ''),
        role: team ? 'Tim pos' : 'Fasilitator utama',
        participants: Number(isSv ? src.participants : src.participant_count) || 0,
        amount: rate,
      });
    }
    return items;
  }

  bankOf(teacherId) {
    const t = this.db.prepare('SELECT payout_bank_name, payout_account_number, payout_account_holder FROM portal_teachers WHERE id = ?').get(teacherId) || {};
    return { bank: t.payout_bank_name || '', number: t.payout_account_number || '', holder: t.payout_account_holder || '' };
  }

  bapNumber(period, teacher) {
    const [y, m] = period.split('-');
    return `BAP-HON/${String(teacher.id).padStart(3, '0')}/${m}/${y}`;
  }

  shapeRecord(teacher, period, rec, rates) {
    const live = rec ? null : this.liveItems(teacher.id, period, rates);
    const items = rec ? JSON.parse(rec.items_json || '[]') : live;
    const gross = rec ? rec.gross : items.reduce((n, i) => n + i.amount, 0);
    const adjustment = rec ? rec.adjustment : 0;
    const status = rec ? rec.status : 'draft';
    return {
      teacherId: teacher.id,
      name: teacher.name,
      code: teacher.teacher_code || '',
      phone: teacher.phone || '',
      period,
      periodLabel: periodLabel(period),
      bapNumber: rec ? rec.bap_number : this.bapNumber(period, teacher),
      status,
      statusLabel: STATUS_LABEL[status],
      items,
      tasks: items.length,
      gross,
      adjustment,
      adjustmentNote: rec ? rec.adjustment_note || '' : '',
      net: gross + adjustment,
      approvedAt: rec ? rec.approved_at : null,
      paidAt: rec ? rec.paid_at : null,
      transferRef: rec ? rec.transfer_ref || '' : '',
      bank: rec && rec.bank_snapshot ? JSON.parse(rec.bank_snapshot) : this.bankOf(teacher.id),
    };
  }

  /** Rekap honor semua fasilitator untuk satu bulan. */
  month(periodRaw) {
    this.ensure();
    const period = normPeriod(periodRaw);
    const rates = this.rates();
    const from = `${period}-01`;
    const to = lastDay(period);
    const ids = new Set([
      ...this.db.prepare(`SELECT DISTINCT teacher_id FROM portal_facilitator_calls WHERE status = 'hadir' AND visit_date BETWEEN ? AND ?`).all(from, to).map((r) => r.teacher_id),
      ...this.db.prepare('SELECT teacher_id FROM portal_facilitator_payrolls WHERE period = ?').all(period).map((r) => r.teacher_id),
    ]);
    const rows = [...ids].map((id) => {
      const teacher = this.db.prepare('SELECT id, name, phone, teacher_code FROM portal_teachers WHERE id = ?').get(id);
      if (!teacher) return null;
      const rec = this.db.prepare('SELECT * FROM portal_facilitator_payrolls WHERE period = ? AND teacher_id = ?').get(period, id);
      return this.shapeRecord(teacher, period, rec, rates);
    }).filter((r) => r && (r.tasks || r.status !== 'draft'))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      period,
      periodLabel: periodLabel(period),
      rates,
      rows,
      totals: {
        facilitators: rows.length,
        tasks: rows.reduce((n, r) => n + r.tasks, 0),
        net: rows.reduce((n, r) => n + r.net, 0),
        paid: rows.filter((r) => r.status === 'paid').reduce((n, r) => n + r.net, 0),
        unpaid: rows.filter((r) => r.status !== 'paid').reduce((n, r) => n + r.net, 0),
        waiting: rows.filter((r) => r.status === 'draft').length,
      },
    };
  }

  one(periodRaw, teacherId) {
    this.ensure();
    const period = normPeriod(periodRaw);
    const teacher = this.db.prepare('SELECT id, name, phone, teacher_code, email, city FROM portal_teachers WHERE id = ?').get(teacherId);
    if (!teacher) throw httpError('Fasilitator tidak ditemukan.', 404);
    const rec = this.db.prepare('SELECT * FROM portal_facilitator_payrolls WHERE period = ? AND teacher_id = ?').get(period, teacher.id);
    return { ...this.shapeRecord(teacher, period, rec, this.rates()), email: teacher.email || '', city: teacher.city || '' };
  }

  approve(periodRaw, teacherId, { adjustment = 0, adjustmentNote = '' } = {}) {
    this.ensure();
    const period = normPeriod(periodRaw);
    if (period > todayJkt().slice(0, 7)) throw httpError('BAP hanya untuk bulan yang sudah berjalan.');
    const cur = this.one(period, teacherId);
    if (cur.status !== 'draft') throw httpError('BAP bulan ini sudah disetujui.', 409);
    if (!cur.items.length) throw httpError('Belum ada tugas selesai pada bulan ini.', 409);
    const adj = Math.round(Number(adjustment) || 0);
    if (adj && String(adjustmentNote || '').trim().length < 3) throw httpError('Tulis keterangan penyesuaian (bonus / potongan).');
    if (cur.gross + adj < 0) throw httpError('Total honor tidak boleh minus.');
    const ts = nowIso();
    this.db.prepare(`
      INSERT INTO portal_facilitator_payrolls
        (period, teacher_id, bap_number, items_json, gross, adjustment, adjustment_note, net, status, approved_at, bank_snapshot, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?)
    `).run(period, cur.teacherId, cur.bapNumber, JSON.stringify(cur.items), cur.gross, adj, String(adjustmentNote || '').trim() || null,
      cur.gross + adj, ts, JSON.stringify(cur.bank), ts, ts);
    return this.one(period, teacherId);
  }

  markPaid(periodRaw, teacherId, { transferRef = '' } = {}) {
    this.ensure();
    const period = normPeriod(periodRaw);
    const rec = this.db.prepare('SELECT * FROM portal_facilitator_payrolls WHERE period = ? AND teacher_id = ?').get(period, teacherId);
    if (!rec) throw httpError('Setujui BAP dulu sebelum menandai dibayar.', 409);
    if (rec.status === 'paid') throw httpError('BAP ini sudah ditandai dibayar.', 409);
    const ts = nowIso();
    this.db.prepare("UPDATE portal_facilitator_payrolls SET status = 'paid', paid_at = ?, transfer_ref = ?, bank_snapshot = ?, updated_at = ? WHERE id = ?")
      .run(ts, String(transferRef || '').trim().slice(0, 80) || null, JSON.stringify(this.bankOf(teacherId)), ts, rec.id);
    return this.one(period, teacherId);
  }

  /** Batalkan persetujuan (hanya bila belum dibayar), agar bisa dihitung ulang. */
  reopen(periodRaw, teacherId) {
    this.ensure();
    const period = normPeriod(periodRaw);
    const rec = this.db.prepare('SELECT * FROM portal_facilitator_payrolls WHERE period = ? AND teacher_id = ?').get(period, teacherId);
    if (!rec) return this.one(period, teacherId);
    if (rec.status === 'paid') throw httpError('BAP yang sudah dibayar tidak bisa dibuka ulang.', 409);
    this.db.prepare('DELETE FROM portal_facilitator_payrolls WHERE id = ?').run(rec.id);
    return this.one(period, teacherId);
  }

  /** BAP milik fasilitator sendiri (hanya yang sudah disetujui / dibayar). */
  listForTeacher(teacherId) {
    this.ensure();
    return this.db.prepare('SELECT period FROM portal_facilitator_payrolls WHERE teacher_id = ? ORDER BY period DESC')
      .all(teacherId).map((r) => this.one(r.period, teacherId));
  }
}

const instance = new FacilitatorPayrollModel();
module.exports = instance;
module.exports.periodLabel = periodLabel;
module.exports.STATUS_LABEL = STATUS_LABEL;
