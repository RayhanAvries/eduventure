const crypto = require('crypto');
const { getDatabase } = require('./database');
const subscriptionModel = require('./subscription.model');
const { ENGAGEMENT_KINDS, ENGAGEMENT_STATUSES } = require('../data/avries');

/**
 * ManagementModel - Kidversa School Eduventure Management.
 *
 *   1. Paket jasa manajemen untuk pengelola wisata (venue_management_plans).
 *   2. Order/invoice jasa manajemen + bukti bayar + verifikasi Admin
 *      (venue_management_orders), mengikuti pola ledger transaksi sekolah.
 *   3. Mode pengelolaan wisata (kolom management_* di portal_venues).
 *   4. Catatan 6 tahap layanan per kunjungan.
 *   5. School Relationship Management.
 */

const DEFAULT_PLANS = [
  {
    code: 'AVR-START',
    name: 'Paket 3 Bulan',
    description: 'Administrasi kunjungan sekolah selama 3 bulan.',
    legacyPattern: '%Starter',
    price: 750000,
    durationMonths: 3,
    features: [
      'Verifikasi pengajuan dan konfirmasi jadwal ke sekolah',
      'Paket Pre-Visit Preparation untuk guru',
      'Registrasi peserta dan dokumentasi hari kegiatan',
      'Eduventure Journey Digital dan rekap aktivitas',
    ],
    sortOrder: 1,
  },
  {
    code: 'AVR-GROW',
    name: 'Paket 6 Bulan',
    description: 'Administrasi kunjungan dan tindak lanjut sekolah selama 6 bulan.',
    legacyPattern: '%Growth',
    price: 1350000,
    durationMonths: 6,
    features: [
      'Semua layanan Paket 3 Bulan',
      'School Relationship Management dan rekomendasi kunjungan berikutnya',
      'Koordinasi program tematik bersama sekolah',
    ],
    sortOrder: 2,
  },
  {
    code: 'AVR-YEAR',
    name: 'Paket Annual 12 Bulan',
    description: 'Administrasi kunjungan sekolah selama 12 bulan.',
    legacyPattern: '%Annual Partner',
    price: 2400000,
    durationMonths: 12,
    features: [
      'Semua layanan Paket 6 Bulan',
      'Aktivitas komunitas sekolah dan kalender program tahunan',
      'Rekap tahunan kunjungan sekolah untuk destinasi',
    ],
    sortOrder: 3,
  },
];

const ORDER_OPEN = ['pending', 'waiting_verification'];
const INVOICE_EXPIRY_HOURS = 48;
const MAX_MONTHS = 12;

function nowIso() {
  return new Date().toISOString();
}

function fail(message, statusCode = 400, code = 'REQUEST_INVALID') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function parseJson(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (err) {
    return fallback;
  }
}

function cleanText(value, max = 2000) {
  return String(value === null || value === undefined ? '' : value).trim().slice(0, max);
}

function cleanList(value, { max = 30, itemMax = 300 } = {}) {
  let list = value;
  if (typeof list === 'string') list = list.split(/\r?\n/);
  if (!Array.isArray(list)) return [];
  return list.map((item) => cleanText(item, itemMax)).filter(Boolean).slice(0, max);
}

function addMonths(iso, months) {
  const date = new Date(iso);
  date.setMonth(date.getMonth() + Number(months || 0));
  return date.toISOString();
}

function makeInvoiceNumber() {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `INV-JM-${stamp}-${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
}

function shapePlan(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description || '',
    price: Number(row.price) || 0,
    durationMonths: Number(row.duration_months) || 0,
    features: parseJson(row.features_json, []),
    status: row.status,
    sortOrder: Number(row.sort_order) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeOrder(row, { includeProofImage = true } = {}) {
  if (!row) return null;
  const total = Number(row.total_amount) || 0;
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    venueId: row.venue_id,
    venueName: row.venue_name || null,
    venueCode: row.venue_code || null,
    venueCity: row.venue_city || null,
    planId: row.plan_id,
    planCode: row.plan_code,
    planName: row.plan_name,
    durationMonths: Number(row.duration_months) || 0,
    baseAmount: Number(row.base_amount) || 0,
    discountAmount: Number(row.discount_amount) || 0,
    voucherCode: row.voucher_code || null,
    isFree: Boolean(row.voucher_code),
    adminFee: Number(row.admin_fee) || 0,
    totalAmount: total,
    paidAmount: row.status === 'paid' ? total : 0,
    paymentMethod: row.payment_method,
    paymentChannelLabel: row.payment_channel_label,
    paymentTarget: row.payment_target,
    payerName: row.payer_name,
    payerPhone: row.payer_phone,
    senderBank: row.sender_bank,
    senderAccountName: row.sender_account_name,
    proofReference: row.proof_reference,
    proofNote: row.proof_note,
    proofImage: includeProofImage ? (row.proof_image || null) : null,
    hasProofImage: Boolean(row.proof_image),
    proofHash: row.proof_hash,
    proofClearedAt: row.proof_cleared_at,
    paidAmountReported: row.paid_amount_reported,
    transferDate: row.transfer_date,
    status: row.status,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeVoucher(row) {
  if (!row) return null;
  const today = new Date().toISOString().slice(0, 10);
  const expired = Boolean(row.valid_until && row.valid_until < today);
  const usedUp = Number(row.used_count) >= Number(row.max_uses);
  return {
    id: row.id,
    code: row.code,
    planId: row.plan_id || null,
    planName: row.plan_name || null,
    durationMonths: Number(row.duration_months) || 0,
    maxUses: Number(row.max_uses) || 0,
    usedCount: Number(row.used_count) || 0,
    remainingUses: Math.max(0, Number(row.max_uses) - Number(row.used_count)),
    venueId: row.venue_id || null,
    venueName: row.venue_name || null,
    validUntil: row.valid_until || null,
    status: row.status,
    usable: row.status === 'active' && !expired && !usedUp,
    stateLabel: row.status !== 'active' ? 'Nonaktif' : expired ? 'Kedaluwarsa' : usedUp ? 'Habis dipakai' : 'Aktif',
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeEngagement(row) {
  if (!row) return null;
  return {
    id: row.id,
    schoolId: row.school_id,
    schoolName: row.school_name,
    bookingId: row.booking_id,
    kind: row.kind,
    kindLabel: ENGAGEMENT_KINDS[row.kind] || row.kind,
    title: row.title,
    notes: row.notes || '',
    scheduledDate: row.scheduled_date,
    status: row.status,
    statusLabel: ENGAGEMENT_STATUSES[row.status] || row.status,
    shareWithSchool: Boolean(row.share_with_school),
    schoolResponse: row.school_response || null,
    respondedBy: row.responded_by || null,
    respondedAt: row.responded_at || null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ORDER_SELECT = `
  SELECT o.*, v.name AS venue_name, v.code AS venue_code, v.city AS venue_city
  FROM venue_management_orders o
  LEFT JOIN portal_venues v ON v.id = o.venue_id
`;

class ManagementModel {
  constructor(db = getDatabase()) {
    this.db = db;
    this.seeded = false;
  }

  // ======================================================================
  // PAKET JASA MANAJEMEN
  // ======================================================================
  ensureSeeded() {
    if (this.seeded) return;
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM venue_management_plans').get().n;
    if (count === 0) {
      const ts = nowIso();
      const insert = this.db.prepare(`
        INSERT INTO venue_management_plans
          (code, name, description, price, duration_months, features_json, status, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
      `);
      DEFAULT_PLANS.forEach((plan) => insert.run(
        plan.code, plan.name, plan.description, plan.price, plan.durationMonths,
        JSON.stringify(plan.features), plan.sortOrder, ts, ts
      ));
    } else {
      // Paket bawaan yang belum diubah Admin ikut berganti ke nama baru.
      const rename = this.db.prepare(`
        UPDATE venue_management_plans SET name = ?, description = ?, features_json = ?, updated_at = ?
        WHERE code = ? AND name LIKE ?
      `);
      DEFAULT_PLANS.forEach((plan) => rename.run(
        plan.name, plan.description, JSON.stringify(plan.features), nowIso(), plan.code, plan.legacyPattern
      ));
    }
    this.seeded = true;
  }

  listPlans({ includeInactive = false } = {}) {
    this.ensureSeeded();
    const rows = includeInactive
      ? this.db.prepare('SELECT * FROM venue_management_plans ORDER BY sort_order, id').all()
      : this.db.prepare("SELECT * FROM venue_management_plans WHERE status = 'active' ORDER BY sort_order, id").all();
    return rows.map(shapePlan);
  }

  findPlan(ref) {
    this.ensureSeeded();
    const id = parseInt(ref, 10);
    const row = Number.isFinite(id) && String(id) === String(ref).trim()
      ? this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(id)
      : this.db.prepare('SELECT * FROM venue_management_plans WHERE UPPER(code) = UPPER(?)').get(cleanText(ref, 40));
    return row || null;
  }

  validatePlan(data, current = null) {
    const name = cleanText(data.name !== undefined ? data.name : current && current.name, 120);
    if (name.length < 3) throw fail('Nama paket jasa minimal 3 karakter.');
    const rawCode = data.code !== undefined ? data.code : (current ? current.code : '');
    const code = cleanText(rawCode, 30).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (code.length < 3) throw fail('Kode paket minimal 3 karakter (huruf, angka, tanda hubung).');
    const price = parseInt(data.price !== undefined ? data.price : current && current.price, 10);
    if (!Number.isFinite(price) || price < 0) throw fail('Harga paket tidak valid.');
    const months = parseInt(
      data.durationMonths !== undefined ? data.durationMonths
        : (data.duration_months !== undefined ? data.duration_months : current && current.duration_months),
      10
    );
    if (!Number.isFinite(months) || months < 1 || months > MAX_MONTHS) throw fail(`Durasi paket 1 sampai ${MAX_MONTHS} bulan.`);
    const status = cleanText(data.status !== undefined ? data.status : (current ? current.status : 'active'), 10);
    if (!['active', 'inactive'].includes(status)) throw fail('Status paket tidak dikenal.');
    const features = data.features !== undefined
      ? cleanList(data.features, { max: 12, itemMax: 200 })
      : parseJson(current && current.features_json, []);
    return {
      code,
      name,
      description: cleanText(data.description !== undefined ? data.description : current && current.description, 500),
      price,
      months,
      status,
      features,
      sortOrder: parseInt(data.sortOrder !== undefined ? data.sortOrder : (current ? current.sort_order : 0), 10) || 0,
    };
  }

  createPlan(data = {}) {
    this.ensureSeeded();
    const plan = this.validatePlan(data);
    if (this.findPlan(plan.code)) throw fail('Kode paket sudah dipakai.', 409, 'PLAN_CODE_TAKEN');
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO venue_management_plans
        (code, name, description, price, duration_months, features_json, status, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(plan.code, plan.name, plan.description, plan.price, plan.months, JSON.stringify(plan.features),
      plan.status, plan.sortOrder, ts, ts);
    return shapePlan(this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(inserted.lastInsertRowid));
  }

  updatePlan(id, data = {}) {
    const current = this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(id);
    if (!current) throw fail('Paket jasa tidak ditemukan.', 404, 'PLAN_NOT_FOUND');
    const plan = this.validatePlan(data, current);
    const clash = this.findPlan(plan.code);
    if (clash && clash.id !== current.id) throw fail('Kode paket sudah dipakai.', 409, 'PLAN_CODE_TAKEN');
    this.db.prepare(`
      UPDATE venue_management_plans
      SET code = ?, name = ?, description = ?, price = ?, duration_months = ?, features_json = ?,
          status = ?, sort_order = ?, updated_at = ?
      WHERE id = ?
    `).run(plan.code, plan.name, plan.description, plan.price, plan.months, JSON.stringify(plan.features),
      plan.status, plan.sortOrder, nowIso(), id);
    return shapePlan(this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(id));
  }

  /** Paket yang sudah pernah dipesan hanya dinonaktifkan agar riwayat invoice utuh. */
  deletePlan(id) {
    const current = this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(id);
    if (!current) throw fail('Paket jasa tidak ditemukan.', 404, 'PLAN_NOT_FOUND');
    const used = this.db.prepare('SELECT COUNT(*) AS n FROM venue_management_orders WHERE plan_id = ?').get(id).n;
    if (used > 0) {
      this.db.prepare("UPDATE venue_management_plans SET status = 'inactive', updated_at = ? WHERE id = ?").run(nowIso(), id);
      return { deleted: false, deactivated: true };
    }
    this.db.prepare('DELETE FROM venue_management_plans WHERE id = ?').run(id);
    return { deleted: true, deactivated: false };
  }

  // ======================================================================
  // ORDER JASA MANAJEMEN (invoice -> bukti -> verifikasi Admin)
  // ======================================================================
  expireStaleOrders() {
    this.db.prepare(`
      UPDATE venue_management_orders
      SET status = 'expired', updated_at = ?
      WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?
    `).run(nowIso(), nowIso());
  }

  findOrder(id) {
    return this.db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(id) || null;
  }

  findOrderByInvoice(invoice) {
    return this.db.prepare('SELECT id FROM venue_management_orders WHERE invoice_number = ?').get(invoice) || null;
  }

  listOrders({ venueId = null, status = null, limit = 300 } = {}) {
    this.expireStaleOrders();
    const clauses = [];
    const params = [];
    if (venueId) { clauses.push('o.venue_id = ?'); params.push(Number(venueId)); }
    if (status) { clauses.push('o.status = ?'); params.push(String(status)); }
    params.push(Math.max(1, Math.min(500, Number(limit) || 300)));
    return this.db.prepare(`
      ${ORDER_SELECT}
      ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
      ORDER BY o.created_at DESC
      LIMIT ?
    `).all(...params);
  }

  openOrderForVenue(venueId) {
    this.expireStaleOrders();
    return this.db.prepare(`
      ${ORDER_SELECT}
      WHERE o.venue_id = ? AND o.status IN ('pending', 'waiting_verification', 'rejected')
      ORDER BY o.created_at DESC LIMIT 1
    `).get(venueId) || null;
  }

  paymentMethods() {
    return subscriptionModel.listPaymentMethods({ includeInactive: false });
  }

  paymentTargetFor(method, venueId) {
    if (method.isBankTransfer) return subscriptionModel.formatBankTarget(method);
    const padded = String(venueId).padStart(4, '0');
    if (method.code === 'QRIS') return `ID.KIDVERSA.QRIS.V${padded}`;
    return `${method.prefix || method.accountNumber || 'VA'}${padded}${Math.floor(100000 + Math.random() * 899999)}`;
  }

  createOrder({ venueId, managerId = null, plan: planRef, paymentMethod, payerName, payerPhone, notes } = {}) {
    this.ensureSeeded();
    this.expireStaleOrders();
    const open = this.db.prepare(`
      SELECT id, invoice_number FROM venue_management_orders
      WHERE venue_id = ? AND status IN ('pending', 'waiting_verification')
    `).get(venueId);
    if (open) {
      throw fail(`Masih ada invoice ${open.invoice_number} yang belum selesai. Selesaikan atau batalkan dulu.`, 409, 'ORDER_OPEN');
    }
    const planRow = this.findPlan(planRef);
    if (!planRow || planRow.status !== 'active') throw fail('Paket jasa manajemen tidak ditemukan atau tidak aktif.', 400, 'PLAN_INVALID');
    const method = this.paymentMethods().find((m) => m.code === cleanText(paymentMethod, 40).toUpperCase());
    if (!method) throw fail('Metode pembayaran tidak valid atau sedang tidak aktif.', 400, 'PAYMENT_METHOD_INVALID');
    const payer = cleanText(payerName, 120);
    if (payer.length < 3) throw fail('Nama penanggung jawab pembayaran minimal 3 karakter.');

    const base = Number(planRow.price) || 0;
    const fee = Number(method.adminFee) || 0;
    let invoice = makeInvoiceNumber();
    while (this.findOrderByInvoice(invoice)) invoice = makeInvoiceNumber();
    const ts = nowIso();
    const expiresAt = new Date(Date.now() + INVOICE_EXPIRY_HOURS * 3600 * 1000).toISOString();
    const inserted = this.db.prepare(`
      INSERT INTO venue_management_orders (
        invoice_number, venue_id, manager_id, plan_id, plan_code, plan_name, duration_months,
        base_amount, admin_fee, total_amount, payment_method, payment_channel_label, payment_target,
        payer_name, payer_phone, notes, status, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      invoice, venueId, managerId, planRow.id, planRow.code, planRow.name, planRow.duration_months,
      base, fee, base + fee, method.code, method.label, this.paymentTargetFor(method, venueId),
      payer, cleanText(payerPhone, 40) || null, cleanText(notes, 500) || null, expiresAt, ts, ts
    );
    return this.findOrder(inserted.lastInsertRowid);
  }

  confirmOrder(id, venueId, data = {}) {
    const current = this.findOrder(id);
    if (!current || Number(current.venue_id) !== Number(venueId)) throw fail('Invoice tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    if (!['pending', 'waiting_verification', 'rejected'].includes(current.status)) {
      throw fail('Invoice ini tidak dapat dikonfirmasi lagi.', 409, 'ORDER_CLOSED');
    }
    const ref = cleanText(data.proofReference ?? data.proof_reference, 120);
    const note = cleanText(data.proofNote ?? data.proof_note, 500);
    const img = data.proofImage || data.proof_image ? String(data.proofImage || data.proof_image).trim() : null;
    if (!img) throw fail('Unggah foto bukti transfer.');
    let hash = null;
    if (img) {
      if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(img)) throw fail('Bukti transfer harus berupa gambar PNG, JPG, atau WEBP.');
      if (img.length > 2000000) throw fail('Ukuran gambar bukti transfer maksimal 1,5 MB.');
      hash = crypto.createHash('sha256').update(Buffer.from(img.split(',')[1] || '', 'base64')).digest('hex').slice(0, 24).toUpperCase();
    }
    const reported = parseInt(data.paidAmountReported ?? data.paid_amount_reported, 10);
    const transferDate = cleanText(data.transferDate ?? data.transfer_date, 10) || nowIso().slice(0, 10);
    this.db.prepare(`
      UPDATE venue_management_orders
      SET status = 'waiting_verification',
          sender_bank = COALESCE(?, sender_bank),
          sender_account_name = COALESCE(?, sender_account_name),
          proof_reference = COALESCE(?, proof_reference),
          proof_note = COALESCE(?, proof_note),
          proof_image = COALESCE(?, proof_image),
          proof_hash = COALESCE(?, proof_hash),
          paid_amount_reported = ?,
          transfer_date = ?,
          rejection_reason = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(
      cleanText(data.senderBank ?? data.sender_bank, 80) || null,
      cleanText(data.senderAccountName ?? data.sender_account_name, 120) || null,
      ref || null, note || null, img, hash,
      Number.isFinite(reported) && reported > 0 ? reported : current.total_amount,
      transferDate, nowIso(), id
    );
    return this.findOrder(id);
  }

  cancelOrder(id, venueId) {
    const current = this.findOrder(id);
    if (!current || Number(current.venue_id) !== Number(venueId)) throw fail('Invoice tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    if (!['pending', 'rejected'].includes(current.status)) {
      throw fail('Hanya invoice yang belum dikirim buktinya yang dapat dibatalkan.', 409, 'ORDER_CLOSED');
    }
    this.db.prepare("UPDATE venue_management_orders SET status = 'cancelled', updated_at = ? WHERE id = ?").run(nowIso(), id);
    return this.findOrder(id);
  }

  /**
   * Verifikasi lunas oleh Admin: jasa aktif (diperpanjang dari masa aktif
   * yang tersisa) dan mode wisata langsung menjadi kidversa_managed.
   */
  verifyOrder(id, { verifiedBy = 'Admin Kidversa', notes = null } = {}) {
    const current = this.findOrder(id);
    if (!current) throw fail('Invoice tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    if (current.status === 'paid') return current;
    if (['cancelled', 'expired'].includes(current.status)) {
      throw fail('Invoice yang dibatalkan atau kedaluwarsa tidak dapat diverifikasi.', 409, 'ORDER_CLOSED');
    }
    const venue = this.db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(current.venue_id);
    if (!venue) throw fail('Wisata pada invoice ini sudah tidak ada.', 404, 'VENUE_NOT_FOUND');
    const ts = nowIso();
    const start = venue.management_expires_at && String(venue.management_expires_at) > ts ? venue.management_expires_at : ts;
    const end = addMonths(start, current.duration_months);
    const run = this.db.transaction(() => {
      this.db.prepare(`
        UPDATE venue_management_orders
        SET status = 'paid', paid_at = COALESCE(paid_at, ?), verified_by = ?, verified_at = ?,
            period_start = ?, period_end = ?, rejection_reason = NULL,
            proof_image = NULL,
            proof_cleared_at = CASE WHEN proof_image IS NOT NULL THEN ? ELSE proof_cleared_at END,
            notes = COALESCE(?, notes), updated_at = ?
        WHERE id = ?
      `).run(ts, cleanText(verifiedBy, 80) || 'Admin Kidversa', ts, start, end, ts, notes ? cleanText(notes, 500) : null, ts, id);
      this.db.prepare(`
        UPDATE portal_venues
        SET management_mode = 'kidversa_managed', management_plan_id = ?, management_expires_at = ?,
            management_changed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(current.plan_id, end, ts, ts, current.venue_id);
    });
    run();
    return this.findOrder(id);
  }

  rejectOrder(id, { verifiedBy = 'Admin Kidversa', reason = '' } = {}) {
    const current = this.findOrder(id);
    if (!current) throw fail('Invoice tidak ditemukan.', 404, 'ORDER_NOT_FOUND');
    if (current.status === 'paid') throw fail('Invoice yang sudah lunas tidak dapat ditolak.', 409, 'ORDER_CLOSED');
    if (['cancelled', 'expired'].includes(current.status)) throw fail('Invoice sudah ditutup.', 409, 'ORDER_CLOSED');
    const ts = nowIso();
    this.db.prepare(`
      UPDATE venue_management_orders
      SET status = 'rejected', verified_by = ?, verified_at = ?, rejection_reason = ?, updated_at = ?
      WHERE id = ?
    `).run(cleanText(verifiedBy, 80) || 'Admin Kidversa', ts, cleanText(reason, 500) || 'Bukti pembayaran belum sesuai.', ts, id);
    return this.findOrder(id);
  }

  // ======================================================================
  // KODE GRATIS JASA MANAJEMEN (diatur Admin, ditukar pengelola wisata)
  // ======================================================================
  voucherSelect() {
    return `
      SELECT c.*, p.name AS plan_name, v.name AS venue_name
      FROM venue_management_vouchers c
      LEFT JOIN venue_management_plans p ON p.id = c.plan_id
      LEFT JOIN portal_venues v ON v.id = c.venue_id
    `;
  }

  findVoucher(id) {
    return this.db.prepare(`${this.voucherSelect()} WHERE c.id = ?`).get(id) || null;
  }

  findVoucherByCode(code) {
    return this.db.prepare(`${this.voucherSelect()} WHERE c.code = ? COLLATE NOCASE`).get(cleanText(code, 40)) || null;
  }

  listVouchers() {
    return this.db.prepare(`${this.voucherSelect()} ORDER BY c.created_at DESC`).all().map(shapeVoucher);
  }

  validateVoucher(data, current = null) {
    const pick = (camel, snake) => (data[camel] !== undefined ? data[camel] : data[snake]);
    const code = cleanText(pick('code', 'code') ?? (current ? current.code : ''), 30).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (code.length < 4) throw fail('Kode minimal 4 karakter (huruf, angka, tanda hubung).');
    const months = parseInt(pick('durationMonths', 'duration_months') ?? (current ? current.duration_months : 12), 10);
    if (!Number.isFinite(months) || months < 1 || months > MAX_MONTHS) throw fail(`Durasi gratis 1 sampai ${MAX_MONTHS} bulan.`);
    const maxUses = parseInt(pick('maxUses', 'max_uses') ?? (current ? current.max_uses : 1), 10);
    if (!Number.isFinite(maxUses) || maxUses < 1 || maxUses > 1000) throw fail('Batas pemakaian 1 sampai 1000.');
    if (current && maxUses < Number(current.used_count)) throw fail('Batas pemakaian tidak boleh di bawah jumlah yang sudah dipakai.');
    const planRaw = pick('planId', 'plan_id') ?? (current ? current.plan_id : null);
    const planId = planRaw ? parseInt(planRaw, 10) || null : null;
    if (planId && !this.db.prepare('SELECT id FROM venue_management_plans WHERE id = ?').get(planId)) throw fail('Paket tidak ditemukan.');
    const venueRaw = pick('venueId', 'venue_id') ?? (current ? current.venue_id : null);
    const venueId = venueRaw ? parseInt(venueRaw, 10) || null : null;
    if (venueId && !this.db.prepare('SELECT id FROM portal_venues WHERE id = ?').get(venueId)) throw fail('Wisata tidak ditemukan.');
    const until = cleanText(pick('validUntil', 'valid_until') ?? (current ? current.valid_until : ''), 10);
    if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw fail('Tanggal berlaku harus berformat YYYY-MM-DD.');
    const status = cleanText(pick('status', 'status') ?? (current ? current.status : 'active'), 10);
    if (!['active', 'inactive'].includes(status)) throw fail('Status kode tidak dikenal.');
    return {
      code, months, maxUses, planId, venueId, until: until || null, status,
      notes: cleanText(pick('notes', 'notes') ?? (current ? current.notes : ''), 300),
    };
  }

  createVoucher(data = {}) {
    const item = this.validateVoucher(data);
    if (this.findVoucherByCode(item.code)) throw fail('Kode sudah dipakai.', 409, 'VOUCHER_CODE_TAKEN');
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO venue_management_vouchers
        (code, plan_id, duration_months, max_uses, used_count, venue_id, valid_until, status, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(item.code, item.planId, item.months, item.maxUses, item.venueId, item.until, item.status, item.notes || null, ts, ts);
    return shapeVoucher(this.findVoucher(inserted.lastInsertRowid));
  }

  updateVoucher(id, data = {}) {
    const current = this.findVoucher(id);
    if (!current) throw fail('Kode tidak ditemukan.', 404, 'VOUCHER_NOT_FOUND');
    const item = this.validateVoucher(data, current);
    const clash = this.findVoucherByCode(item.code);
    if (clash && clash.id !== current.id) throw fail('Kode sudah dipakai.', 409, 'VOUCHER_CODE_TAKEN');
    this.db.prepare(`
      UPDATE venue_management_vouchers
      SET code = ?, plan_id = ?, duration_months = ?, max_uses = ?, venue_id = ?, valid_until = ?, status = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(item.code, item.planId, item.months, item.maxUses, item.venueId, item.until, item.status, item.notes || null, nowIso(), id);
    return shapeVoucher(this.findVoucher(id));
  }

  /** Kode yang sudah pernah dipakai hanya dinonaktifkan agar riwayat tetap utuh. */
  deleteVoucher(id) {
    const current = this.findVoucher(id);
    if (!current) throw fail('Kode tidak ditemukan.', 404, 'VOUCHER_NOT_FOUND');
    if (Number(current.used_count) > 0) {
      this.db.prepare("UPDATE venue_management_vouchers SET status = 'inactive', updated_at = ? WHERE id = ?").run(nowIso(), id);
      return { deleted: false, deactivated: true };
    }
    this.db.prepare('DELETE FROM venue_management_vouchers WHERE id = ?').run(id);
    return { deleted: true, deactivated: false };
  }

  /**
   * Pengelola wisata menukar kode: jasa manajemen aktif gratis sesuai durasi
   * kode, dicatat sebagai invoice Rp0 lunas, mode menjadi kidversa_managed.
   */
  redeemVoucher({ venueId, managerId = null, code, payerName = '' } = {}) {
    this.ensureSeeded();
    this.expireStaleOrders();
    const voucher = this.findVoucherByCode(code);
    if (!voucher) throw fail('Kode tidak ditemukan.', 404, 'VOUCHER_NOT_FOUND');
    const info = shapeVoucher(voucher);
    if (!info.usable) throw fail(`Kode tidak bisa dipakai: ${info.stateLabel.toLowerCase()}.`, 409, 'VOUCHER_UNUSABLE');
    if (voucher.venue_id && Number(voucher.venue_id) !== Number(venueId)) {
      throw fail('Kode ini khusus untuk wisata lain.', 409, 'VOUCHER_OTHER_VENUE');
    }
    const used = this.db.prepare(
      'SELECT id FROM venue_management_orders WHERE venue_id = ? AND voucher_code = ? COLLATE NOCASE'
    ).get(venueId, voucher.code);
    if (used) throw fail('Kode ini sudah pernah Anda pakai.', 409, 'VOUCHER_ALREADY_USED');
    const waiting = this.db.prepare(
      "SELECT invoice_number FROM venue_management_orders WHERE venue_id = ? AND status = 'waiting_verification'"
    ).get(venueId);
    if (waiting) throw fail(`Invoice ${waiting.invoice_number} sedang diverifikasi Admin. Tunggu hasilnya dulu.`, 409, 'ORDER_OPEN');
    const venue = this.db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(venueId);
    if (!venue) throw fail('Wisata tidak ditemukan.', 404, 'VENUE_NOT_FOUND');

    const plan = voucher.plan_id
      ? this.db.prepare('SELECT * FROM venue_management_plans WHERE id = ?').get(voucher.plan_id)
      : null;
    const months = Number(voucher.duration_months);
    const base = plan ? Number(plan.price) || 0 : 0;
    const ts = nowIso();
    const start = venue.management_expires_at && String(venue.management_expires_at) > ts ? venue.management_expires_at : ts;
    const end = addMonths(start, months);
    let invoice = makeInvoiceNumber();
    while (this.findOrderByInvoice(invoice)) invoice = makeInvoiceNumber();

    let orderId = null;
    this.db.transaction(() => {
      // Invoice berbayar yang belum dikirim buktinya diganti oleh kode gratis.
      this.db.prepare(`
        UPDATE venue_management_orders SET status = 'cancelled', notes = COALESCE(notes, 'Diganti kode gratis'), updated_at = ?
        WHERE venue_id = ? AND status IN ('pending', 'rejected')
      `).run(ts, venueId);
      const inserted = this.db.prepare(`
        INSERT INTO venue_management_orders (
          invoice_number, venue_id, manager_id, plan_id, plan_code, plan_name, duration_months,
          base_amount, admin_fee, discount_amount, total_amount, payment_method, payment_channel_label, payment_target,
          payer_name, voucher_code, status, period_start, period_end, paid_at, verified_by, verified_at, notes,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 'VOUCHER', 'Kode gratis', ?, ?, ?, 'paid', ?, ?, ?, 'Kode gratis', ?, ?, ?, ?)
      `).run(
        invoice, venueId, managerId, plan ? plan.id : null, plan ? plan.code : 'KODE-GRATIS',
        plan ? plan.name : `Jasa Manajemen ${months} Bulan`, months,
        base, base, voucher.code, cleanText(payerName, 120) || null, voucher.code,
        start, end, ts, ts, `Kode gratis ${voucher.code}`, ts, ts
      );
      orderId = inserted.lastInsertRowid;
      this.db.prepare('UPDATE venue_management_vouchers SET used_count = used_count + 1, updated_at = ? WHERE id = ?').run(ts, voucher.id);
      this.db.prepare(`
        UPDATE portal_venues
        SET management_mode = 'kidversa_managed', management_plan_id = COALESCE(?, management_plan_id),
            management_expires_at = ?, management_changed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(plan ? plan.id : null, end, ts, ts, venueId);
    })();
    return this.findOrder(orderId);
  }

  // ======================================================================
  // MODE PENGELOLAAN WISATA
  // ======================================================================
  setVenueMode(venueId, mode) {
    const venue = this.db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(venueId);
    if (!venue) throw fail('Wisata tidak ditemukan.', 404, 'VENUE_NOT_FOUND');
    if (!['self_managed', 'kidversa_managed'].includes(mode)) throw fail('Mode pengelolaan tidak dikenal.', 400, 'MODE_INVALID');
    if (mode === 'kidversa_managed'
      && !(venue.management_expires_at && String(venue.management_expires_at) > nowIso())) {
      throw fail(
        'Aktifkan paket jasa manajemen dulu: bayar paket atau tukar kode gratis.',
        409,
        'MANAGEMENT_SERVICE_INACTIVE'
      );
    }
    const ts = nowIso();
    this.db.prepare('UPDATE portal_venues SET management_mode = ?, management_changed_at = ?, updated_at = ? WHERE id = ?')
      .run(mode, ts, ts, venueId);
    return this.db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(venueId);
  }

  listManagedVenueRows() {
    return this.db.prepare(`
      SELECT * FROM portal_venues
      WHERE management_expires_at IS NOT NULL OR management_mode = 'kidversa_managed'
      ORDER BY name COLLATE NOCASE
    `).all();
  }

  // ======================================================================
  // CATATAN 6 TAHAP PER KUNJUNGAN
  // ======================================================================
  findRecordRow(bookingId) {
    return this.db.prepare('SELECT * FROM avries_visit_records WHERE booking_id = ?').get(bookingId) || null;
  }

  getRecord(bookingId) {
    const row = this.findRecordRow(bookingId);
    return {
      exists: Boolean(row),
      registration: parseJson(row && row.registration_json, {}),
      coordination: parseJson(row && row.coordination_json, []),
      preVisit: parseJson(row && row.pre_visit_json, {}),
      eduventure: parseJson(row && row.eduventure_json, {}),
      postVisit: parseJson(row && row.post_visit_json, {}),
      updatedAt: row ? row.updated_at : null,
    };
  }

  saveRecord(bookingId, patch = {}) {
    const current = this.getRecord(bookingId);
    const next = {
      registration: patch.registration !== undefined ? patch.registration : current.registration,
      coordination: patch.coordination !== undefined ? patch.coordination : current.coordination,
      preVisit: patch.preVisit !== undefined ? patch.preVisit : current.preVisit,
      eduventure: patch.eduventure !== undefined ? patch.eduventure : current.eduventure,
      postVisit: patch.postVisit !== undefined ? patch.postVisit : current.postVisit,
    };
    const ts = nowIso();
    this.db.prepare(`
      INSERT INTO avries_visit_records
        (booking_id, registration_json, coordination_json, pre_visit_json, eduventure_json, post_visit_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(booking_id) DO UPDATE SET
        registration_json = excluded.registration_json,
        coordination_json = excluded.coordination_json,
        pre_visit_json = excluded.pre_visit_json,
        eduventure_json = excluded.eduventure_json,
        post_visit_json = excluded.post_visit_json,
        updated_at = excluded.updated_at
    `).run(
      bookingId,
      JSON.stringify(next.registration || {}),
      JSON.stringify(next.coordination || []),
      JSON.stringify(next.preVisit || {}),
      JSON.stringify(next.eduventure || {}),
      JSON.stringify(next.postVisit || {}),
      ts,
      ts
    );
    return this.getRecord(bookingId);
  }

  addCoordination(bookingId, { from, author, message }) {
    const text = cleanText(message, 1000);
    if (text.length < 3) throw fail('Catatan koordinasi minimal 3 karakter.');
    const record = this.getRecord(bookingId);
    const log = Array.isArray(record.coordination) ? record.coordination.slice(-99) : [];
    log.push({
      from: from === 'venue' ? 'venue' : 'kidversa',
      author: cleanText(author, 120) || (from === 'venue' ? 'Pengelola Wisata' : 'Tim Kidversa'),
      message: text,
      at: nowIso(),
    });
    return this.saveRecord(bookingId, { coordination: log });
  }

  // ======================================================================
  // SCHOOL RELATIONSHIP MANAGEMENT
  // ======================================================================
  findEngagement(id) {
    return this.db.prepare('SELECT * FROM avries_school_engagements WHERE id = ?').get(id) || null;
  }

  listEngagements({ schoolId = null, sharedOnly = false } = {}) {
    const clauses = [];
    const params = [];
    if (schoolId) { clauses.push('school_id = ?'); params.push(Number(schoolId)); }
    if (sharedOnly) clauses.push('share_with_school = 1');
    return this.db.prepare(`
      SELECT * FROM avries_school_engagements
      ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
      ORDER BY COALESCE(scheduled_date, created_at) DESC, id DESC
    `).all(...params).map(shapeEngagement);
  }

  validateEngagement(data, current = null) {
    const pick = (camel, snake) => (data[camel] !== undefined ? data[camel] : data[snake]);
    const kind = cleanText(pick('kind', 'kind') ?? (current ? current.kind : 'follow_up'), 30);
    if (!ENGAGEMENT_KINDS[kind]) throw fail('Jenis tindak lanjut tidak dikenal.');
    const status = cleanText(pick('status', 'status') ?? (current ? current.status : 'planned'), 20);
    if (!ENGAGEMENT_STATUSES[status]) throw fail('Status engagement tidak dikenal.');
    const title = cleanText(pick('title', 'title') ?? (current ? current.title : ''), 200);
    if (title.length < 3) throw fail('Judul tindak lanjut minimal 3 karakter.');
    const date = cleanText(pick('scheduledDate', 'scheduled_date') ?? (current ? current.scheduled_date : ''), 10);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail('Tanggal tindak lanjut harus berformat YYYY-MM-DD.');
    const share = pick('shareWithSchool', 'share_with_school');
    return {
      kind,
      status,
      title,
      notes: cleanText(pick('notes', 'notes') ?? (current ? current.notes : ''), 1500),
      scheduledDate: date || null,
      share: share === undefined ? (current ? current.share_with_school : 1) : (share ? 1 : 0),
    };
  }

  createEngagement(data = {}, { createdBy = 'Tim Kidversa' } = {}) {
    const schoolId = parseInt(data.schoolId ?? data.school_id, 10) || null;
    let schoolName = cleanText(data.schoolName ?? data.school_name, 200);
    if (schoolId && !schoolName) {
      const school = this.db.prepare('SELECT name FROM portal_schools WHERE id = ?').get(schoolId);
      schoolName = school ? school.name : '';
    }
    if (!schoolName) throw fail('Sekolah tujuan tindak lanjut wajib dipilih.');
    const item = this.validateEngagement(data);
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO avries_school_engagements
        (school_id, school_name, booking_id, kind, title, notes, scheduled_date, status, share_with_school,
         created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      schoolId, schoolName, parseInt(data.bookingId ?? data.booking_id, 10) || null,
      item.kind, item.title, item.notes || null, item.scheduledDate, item.status, item.share,
      cleanText(createdBy, 80), ts, ts
    );
    return shapeEngagement(this.findEngagement(inserted.lastInsertRowid));
  }

  updateEngagement(id, data = {}) {
    const current = this.findEngagement(id);
    if (!current) throw fail('Catatan engagement tidak ditemukan.', 404, 'ENGAGEMENT_NOT_FOUND');
    const item = this.validateEngagement(data, current);
    this.db.prepare(`
      UPDATE avries_school_engagements
      SET kind = ?, title = ?, notes = ?, scheduled_date = ?, status = ?, share_with_school = ?, updated_at = ?
      WHERE id = ?
    `).run(item.kind, item.title, item.notes || null, item.scheduledDate, item.status, item.share, nowIso(), id);
    return shapeEngagement(this.findEngagement(id));
  }

  deleteEngagement(id) {
    const removed = this.db.prepare('DELETE FROM avries_school_engagements WHERE id = ?').run(id);
    if (!removed.changes) throw fail('Catatan engagement tidak ditemukan.', 404, 'ENGAGEMENT_NOT_FOUND');
    return { deleted: true };
  }

  /** Sekolah (guru/kepala sekolah) menanggapi undangan atau program yang dibagikan. */
  respondEngagement(id, schoolId, { response, note, by }) {
    const current = this.findEngagement(id);
    if (!current || !current.share_with_school || Number(current.school_id) !== Number(schoolId)) {
      throw fail('Undangan tidak ditemukan untuk sekolah ini.', 404, 'ENGAGEMENT_NOT_FOUND');
    }
    if (!['interested', 'declined'].includes(response)) throw fail('Tanggapan harus "interested" atau "declined".');
    const ts = nowIso();
    const text = cleanText(note, 500);
    this.db.prepare(`
      UPDATE avries_school_engagements
      SET status = ?, school_response = ?, responded_by = ?, responded_at = ?, updated_at = ?
      WHERE id = ?
    `).run(response, text || (response === 'interested' ? 'Sekolah berminat.' : 'Sekolah belum berminat.'),
      cleanText(by, 120) || 'Sekolah', ts, ts, id);
    return shapeEngagement(this.findEngagement(id));
  }
}

const instance = new ManagementModel();
module.exports = instance;
module.exports.ManagementModel = ManagementModel;
module.exports.shapePlan = shapePlan;
module.exports.shapeOrder = shapeOrder;
module.exports.shapeEngagement = shapeEngagement;
module.exports.shapeVoucher = shapeVoucher;
module.exports.MAX_MONTHS = MAX_MONTHS;
module.exports.parseJson = parseJson;
module.exports.cleanText = cleanText;
module.exports.cleanList = cleanList;
module.exports.fail = fail;
module.exports.ORDER_OPEN = ORDER_OPEN;
module.exports.DEFAULT_PLANS = DEFAULT_PLANS;
