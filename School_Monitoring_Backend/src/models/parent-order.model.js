const crypto = require('crypto');
const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const teacherModel = require('./teacher.model');
const subscriptionModel = require('./subscription.model');

/**
 * ParentOrderModel - pembelian oleh ORANG TUA (tanpa akun, memakai kode akses anak).
 *
 * Tiga jenis pesanan:
 *   - wisata       : orang tua memesan paket wisata untuk keluarga (paket "Umum"
 *                    atau "Umum & sekolah"). Diverifikasi pengelola wisata.
 *   - trip_addon   : orang tua membeli add-on untuk anaknya pada kunjungan
 *                    sekolah yang diajukan guru. Diverifikasi pengelola wisata.
 *   - school_visit : iuran School Visit per anak bila sekolah memilih
 *                    "dibayar orang tua". Diverifikasi Admin Kidversa.
 *
 * Semua harga dihitung ulang di server; klien hanya mengirim pilihan.
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const STATUS_LABELS = {
  pending_payment: 'Menunggu pembayaran',
  waiting_verification: 'Menunggu verifikasi',
  reserved: 'Dipesan, bayar di lokasi',
  paid: 'Lunas',
  rejected: 'Pembayaran ditolak',
  cancelled: 'Dibatalkan',
  completed: 'Selesai',
};

const KIND_LABELS = {
  wisata: 'Wisata keluarga',
  trip_addon: 'Add-on kunjungan sekolah',
  school_visit: 'Iuran School Visit',
};

const ACTIVE_STATUSES = ['pending_payment', 'waiting_verification', 'reserved', 'paid', 'completed'];

function nowIso() {
  return new Date().toISOString();
}

function safeJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (err) { return fallback; }
}

function fail(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function makeOrderCode() {
  const bytes = crypto.randomBytes(5);
  let out = '';
  for (let i = 0; i < 5; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  const date = venueModel.todayJakarta().replace(/-/g, '').slice(2);
  return `PO-${date}-${out}`;
}

function parseIds(raw) {
  const list = safeJson(raw, []);
  return Array.isArray(list) ? list.map((v) => parseInt(v, 10)).filter(Number.isFinite) : [];
}

function cleanText(value, max = 200) {
  return String(value || '').trim().slice(0, max);
}

function kidversaPaymentAccount() {
  const accounts = subscriptionModel.listBankAccounts({ includeInactive: false });
  if (!accounts.length) return null;
  const acc = accounts[0];
  return {
    bankName: acc.bankName || acc.label,
    accountNumber: acc.accountNumber || '',
    accountHolder: acc.accountHolder || 'PT Kidversa Edukasi Nusantara',
    label: `${acc.bankName || acc.label} ${acc.accountNumber} a.n. ${acc.accountHolder}`,
  };
}

function venuePaymentOptions() {
  const acc = kidversaPaymentAccount();
  return {
    transfer: acc ? {
      available: true,
      bankName: acc.bankName,
      accountNumber: acc.accountNumber,
      accountHolder: acc.accountHolder,
      label: acc.label,
    } : { available: false },
    onsite: { available: false },
  };
}

function kidversaPaymentTarget() {
  const acc = kidversaPaymentAccount();
  return acc ? acc.label : null;
}

function shapeOrder(row, extra = {}) {
  if (!row) return null;
  return {
    id: row.id,
    orderCode: row.order_code,
    kind: row.kind,
    kindLabel: KIND_LABELS[row.kind] || row.kind,
    childId: row.child_id,
    parentName: row.parent_name,
    parentPhone: row.parent_phone || '',
    parentEmail: row.parent_email || '',
    venueId: row.venue_id,
    packageId: row.package_id,
    sessionId: row.session_id,
    bookingId: row.booking_id,
    schoolVisitId: row.school_visit_id,
    title: row.title,
    visitDate: row.visit_date,
    startTime: row.start_time,
    endTime: row.end_time,
    childCount: row.child_count,
    adultCount: row.adult_count,
    unitPrice: row.unit_price,
    adultPrice: row.adult_price,
    subtotal: row.subtotal,
    addons: safeJson(row.addons_json, []),
    addonsTotal: row.addons_total,
    total: row.total,
    paymentMethod: row.payment_method,
    paymentMethodLabel: row.payment_method === 'onsite' ? 'Bayar di lokasi' : 'Transfer bank',
    paymentTarget: row.payment_target || '',
    verifier: row.verifier,
    verifierLabel: row.verifier === 'admin' ? 'Admin Kidversa' : 'Pengelola wisata',
    senderName: row.sender_name || '',
    proofReference: row.proof_reference || '',
    proofImage: row.proof_image || null,
    transferDate: row.transfer_date || '',
    proofNote: row.proof_note || '',
    notes: row.notes || '',
    status: row.status,
    statusLabel: STATUS_LABELS[row.status] || row.status,
    rejectionReason: row.rejection_reason || '',
    verifiedAt: row.verified_at,
    canPay: ['pending_payment', 'rejected'].includes(row.status) && row.payment_method === 'transfer',
    canCancel: ['pending_payment', 'reserved', 'rejected'].includes(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...extra,
  };
}

class ParentOrderModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  // ======================================================================
  // UTIL
  // ======================================================================
  uniqueCode() {
    for (let i = 0; i < 30; i += 1) {
      const code = makeOrderCode();
      if (!this.db.prepare('SELECT 1 FROM portal_parent_orders WHERE order_code = ?').get(code)) return code;
    }
    return `${makeOrderCode()}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  }

  findById(id) {
    return this.db.prepare('SELECT * FROM portal_parent_orders WHERE id = ?').get(id) || null;
  }

  findByCodeForChild(code, childId) {
    return this.db.prepare('SELECT * FROM portal_parent_orders WHERE order_code = ? AND child_id = ?')
      .get(String(code || '').trim().toUpperCase(), childId) || null;
  }

  schoolIdForChild(child) {
    const teacher = child ? teacherModel.findById(child.teacher_id) : null;
    return teacher ? teacher.school_id || null : null;
  }

  contactFrom(child, data) {
    const parentName = cleanText(data.parentName || data.parent_name || child.parent_name, 120);
    const parentPhone = cleanText(data.parentPhone || data.parent_phone || child.parent_phone, 30);
    if (parentName.length < 2) throw fail('Nama orang tua wajib diisi.');
    if (parentPhone.replace(/[^0-9]/g, '').length < 8) throw fail('Nomor WhatsApp orang tua minimal 8 digit.');
    return {
      parentName,
      parentPhone,
      parentEmail: cleanText(data.parentEmail || data.parent_email, 120) || null,
    };
  }

  insert(fields) {
    const timestamp = nowIso();
    const cols = Object.keys(fields);
    const inserted = this.db.prepare(`
      INSERT INTO portal_parent_orders (${cols.join(', ')}, created_at, updated_at)
      VALUES (${cols.map(() => '?').join(', ')}, ?, ?)
    `).run(...cols.map((c) => fields[c]), timestamp, timestamp);
    return this.findById(inserted.lastInsertRowid);
  }

  // ======================================================================
  // KATALOG WISATA UNTUK ORANG TUA
  // ======================================================================
  // ======================================================================
  // PESANAN: WISATA KELUARGA
  // ======================================================================
  // KEGIATAN SEKOLAH ANAK (kunjungan wisata guru + School Visit)
  // ======================================================================
  /** Kunjungan wisata sekolah (venue lokal) yang mengikutsertakan anak. */
  tripsForChild(child) {
    const rows = this.db.prepare(`
      SELECT * FROM booking_requests
      WHERE venue_local_id IS NOT NULL
        AND status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED')
        AND (child_ids LIKE ? OR child_ids LIKE ? OR child_ids LIKE ? OR child_ids = ?)
      ORDER BY visit_date ASC
    `).all(`[${child.id},%`, `%,${child.id},%`, `%,${child.id}]`, `[${child.id}]`);
    return rows.filter((row) => parseIds(row.child_ids).includes(Number(child.id)));
  }

  schoolVisitsForChild(child) {
    const schoolId = this.schoolIdForChild(child);
    if (!schoolId) return [];
    return this.db.prepare(`
      SELECT v.*, p.title AS program_title, p.code AS program_code
      FROM portal_school_visits v
      JOIN portal_school_visit_programs p ON p.id = v.program_id
      WHERE v.school_id = ? AND v.status IN ('submitted', 'approved', 'completed')
      ORDER BY COALESCE(v.scheduled_date, v.preferred_date) ASC
    `).all(schoolId).filter((row) => parseIds(row.child_ids).includes(Number(child.id)));
  }

  ordersForChild(childId) {
    return this.db.prepare(`
      SELECT * FROM portal_parent_orders WHERE child_id = ? ORDER BY created_at DESC
    `).all(childId);
  }

  schoolActivities(child) {
    const orders = this.ordersForChild(child.id);
    const today = venueModel.todayJakarta();

    const trips = this.tripsForChild(child).map((row) => {
      const venueRow = venueModel.findVenueById(row.venue_local_id);
      const pkgRow = row.package_id ? venueModel.findPackage(row.package_id, row.venue_local_id) : null;
      const leadDays = pkgRow ? venueModel.shapePackage(pkgRow).minLeadDays : 3;
      const isOpen = String(row.visit_date || '') >= today && venueModel.meetsLeadTime(row.visit_date, leadDays);
      const mine = orders.filter((o) => o.kind === 'trip_addon' && Number(o.booking_id) === Number(row.id));
      const schoolAddons = safeJson(row.addons_json, []);
      return {
        type: 'trip',
        bookingId: row.id,
        bookingCode: row.booking_code,
        title: row.package_name || 'Kunjungan wisata',
        venueName: row.venue_name,
        visitDate: row.visit_date,
        startTime: row.start_time,
        endTime: row.end_time,
        status: row.status,
        statusLabel: row.management_mode === 'kidversa_managed'
          ? (row.status === 'APPROVED' ? 'Dikonfirmasi tim Kidversa' : 'Diverifikasi tim Kidversa')
          : (row.status === 'APPROVED' ? 'Disetujui wisata' : 'Menunggu persetujuan wisata'),
        managedByKidversa: row.management_mode === 'kidversa_managed',
        minLeadDays: leadDays,
        lastOrderDate: venueModel.lastOrderDate(row.visit_date, leadDays),
        canOrder: isOpen && Boolean(venueRow),
        schoolAddons,
        addons: venueRow ? venueModel.listAddons(venueRow.id, { activeOnly: true, buyer: 'sekolah' }) : [],
        payment: venuePaymentOptions(venueRow),
        orders: mine.map((o) => shapeOrder(o)),
      };
    });

    const visits = this.schoolVisitsForChild(child).map((row) => {
      const mine = orders.filter((o) => o.kind === 'school_visit' && Number(o.school_visit_id) === Number(row.id));
      const active = mine.find((o) => ACTIVE_STATUSES.includes(o.status));
      const isParentPay = row.payer === 'orang_tua';
      const date = row.scheduled_date || row.preferred_date;
      return {
        type: 'school_visit',
        schoolVisitId: row.id,
        requestCode: row.request_code,
        title: row.program_title,
        visitDate: date,
        startTime: row.scheduled_time || row.preferred_time,
        status: row.status,
        statusLabel: row.status === 'approved' ? 'Terjadwal' : (row.status === 'completed' ? 'Selesai' : 'Menunggu jadwal Admin'),
        payer: isParentPay ? 'orang_tua' : 'sekolah',
        payerLabel: isParentPay ? 'Iuran dibayar orang tua' : 'Dibayar sekolah',
        amount: Number(row.unit_price) || 0,
        canPay: isParentPay && !active && row.status !== 'completed',
        paidStatus: active ? active.status : null,
        orders: mine.map((o) => shapeOrder(o)),
        payment: { transfer: { available: Boolean(kidversaPaymentTarget()), label: kidversaPaymentTarget() } },
      };
    });

    return { trips, visits };
  }

  createTripAddonOrder(child, data = {}) {
    const bookingId = parseInt(data.bookingId ?? data.booking_id, 10);
    const trip = this.tripsForChild(child).find((row) => Number(row.id) === bookingId);
    if (!trip) throw fail('Kunjungan sekolah ini tidak ditemukan untuk anak Anda.', 404);
    const venueRow = venueModel.findVenueById(trip.venue_local_id);
    if (!venueRow) throw fail('Wisata tidak ditemukan.', 404);
    const pkgRow = trip.package_id ? venueModel.findPackage(trip.package_id, venueRow.id) : null;
    const leadDays = pkgRow ? venueModel.shapePackage(pkgRow).minLeadDays : 3;
    if (!venueModel.meetsLeadTime(trip.visit_date, leadDays)) {
      throw fail(`Pembelian add-on untuk kunjungan ini ditutup sejak H-${leadDays} (${venueModel.lastOrderDate(trip.visit_date, leadDays)}).`, 409);
    }

    const addons = venueModel.priceAddons(venueRow.id, data.addons, { buyer: 'sekolah', people: 1 });
    if (!addons.items.length) throw fail('Pilih minimal satu add-on.');

    const options = venuePaymentOptions();
    const method = 'transfer';
    if (!options.transfer.available) {
      throw fail('Rekening Kidversa belum diaktifkan Admin. Coba lagi nanti.');
    }
    const contact = this.contactFrom(child, data);

    return shapeOrder(this.insert({
      order_code: this.uniqueCode(),
      kind: 'trip_addon',
      child_id: child.id,
      parent_name: contact.parentName,
      parent_phone: contact.parentPhone,
      parent_email: contact.parentEmail,
      venue_id: venueRow.id,
      package_id: trip.package_id || null,
      session_id: trip.session_id || null,
      booking_id: trip.id,
      title: `Add-on ${trip.package_name || 'kunjungan'} - ${venueRow.name}`,
      visit_date: trip.visit_date,
      start_time: trip.start_time,
      end_time: trip.end_time,
      child_count: 1,
      adult_count: 0,
      subtotal: 0,
      addons_json: JSON.stringify(addons.items),
      addons_total: addons.total,
      total: addons.total,
      payment_method: method,
      payment_target: options.transfer.label,
      verifier: 'admin',
      notes: cleanText(data.notes, 500) || null,
      status: method === 'onsite' || addons.total === 0 ? 'reserved' : 'pending_payment',
    }));
  }

  createSchoolVisitOrder(child, data = {}) {
    const visitId = parseInt(data.schoolVisitId ?? data.school_visit_id, 10);
    const visit = this.schoolVisitsForChild(child).find((row) => Number(row.id) === visitId);
    if (!visit) throw fail('School Visit ini tidak ditemukan untuk anak Anda.', 404);
    if (visit.payer !== 'orang_tua') throw fail('School Visit ini dibayar oleh sekolah, orang tua tidak perlu membayar.');
    if (visit.status === 'completed') throw fail('School Visit ini sudah selesai.');
    const existing = this.ordersForChild(child.id)
      .find((o) => o.kind === 'school_visit' && Number(o.school_visit_id) === visitId && ACTIVE_STATUSES.includes(o.status));
    if (existing) throw fail(`Iuran anak ini sudah tercatat (${existing.order_code}).`, 409);
    const target = kidversaPaymentTarget();
    if (!target) throw fail('Admin Kidversa belum mengaktifkan rekening pembayaran. Coba lagi nanti.');
    const contact = this.contactFrom(child, data);
    const amount = Number(visit.unit_price) || 0;

    return shapeOrder(this.insert({
      order_code: this.uniqueCode(),
      kind: 'school_visit',
      child_id: child.id,
      parent_name: contact.parentName,
      parent_phone: contact.parentPhone,
      parent_email: contact.parentEmail,
      school_visit_id: visit.id,
      title: `Iuran School Visit: ${visit.program_title}`,
      visit_date: visit.scheduled_date || visit.preferred_date,
      start_time: visit.scheduled_time || visit.preferred_time,
      child_count: 1,
      unit_price: amount,
      subtotal: amount,
      addons_json: '[]',
      addons_total: 0,
      total: amount,
      payment_method: 'transfer',
      payment_target: target,
      verifier: 'admin',
      status: amount === 0 ? 'paid' : 'pending_payment',
    }));
  }

  // ======================================================================
  // ORANG TUA: bukti bayar & batal
  // ======================================================================
  // ======================================================================
  // Foto kunjungan lama (tautan berkunci acak).
  photoImage(photoId, key) {
    if (!/^[a-f0-9]{24}$/.test(String(key || ''))) return null;
    const r = this.db.prepare('SELECT image FROM portal_parent_order_photos WHERE id = ? AND access_key = ?').get(photoId, key);
    return r ? r.image : null;
  }

  listForChild(childId) {
    return this.ordersForChild(childId).map((row) => shapeOrder(row));
  }

  submitProof(code, childId, data = {}) {
    const row = this.findByCodeForChild(code, childId);
    if (!row) throw fail('Pesanan tidak ditemukan.', 404);
    if (row.payment_method !== 'transfer') throw fail('Pesanan ini dibayar di lokasi, tidak perlu bukti transfer.');
    if (!['pending_payment', 'rejected'].includes(row.status)) throw fail('Bukti pembayaran untuk pesanan ini sudah dikirim.');
    // Bukti transfer cukup berupa foto. Nama pengirim & referensi tidak wajib lagi.
    const img = String(data.proofImage || data.proof_image || '').trim();
    if (!img) throw fail('Unggah foto bukti transfer.');
    if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(img)) throw fail('Bukti transfer harus berupa gambar PNG, JPG, atau WEBP.');
    if (img.length > 2800000) throw fail('Ukuran gambar bukti transfer maksimal 2 MB.');
    const senderName = cleanText(data.senderName || data.sender_name, 120) || row.parent_name || '';
    const reference = cleanText(data.proofReference || data.proof_reference, 80);
    const transferDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.transferDate || data.transfer_date || ''))
      ? String(data.transferDate || data.transfer_date)
      : venueModel.todayJakarta();
    this.db.prepare(`
      UPDATE portal_parent_orders
      SET status = 'waiting_verification', sender_name = ?, proof_reference = ?, transfer_date = ?,
          proof_note = ?, proof_image = ?, rejection_reason = NULL, updated_at = ?
      WHERE id = ?
    `).run(senderName || null, reference || null, transferDate, cleanText(data.proofNote || data.proof_note, 300) || null, img, nowIso(), row.id);
    return shapeOrder(this.findById(row.id));
  }

  cancelByParent(code, childId) {
    const row = this.findByCodeForChild(code, childId);
    if (!row) throw fail('Pesanan tidak ditemukan.', 404);
    if (!['pending_payment', 'reserved', 'rejected'].includes(row.status)) {
      throw fail('Pesanan yang sudah dibayar atau sedang diverifikasi tidak bisa dibatalkan sendiri. Hubungi pengelola.');
    }
    this.db.prepare("UPDATE portal_parent_orders SET status = 'cancelled', updated_at = ? WHERE id = ?")
      .run(nowIso(), row.id);
    return shapeOrder(this.findById(row.id));
  }

  // ======================================================================
  applyAction(row, action, { reason, by }) {
    const timestamp = nowIso();
    const allowed = {
      verify: ['waiting_verification', 'pending_payment', 'reserved', 'rejected'],
      reject: ['waiting_verification'],
      complete: ['paid', 'reserved'],
      cancel: ['pending_payment', 'waiting_verification', 'reserved', 'rejected', 'paid'],
    };
    if (!allowed[action]) throw fail('Aksi tidak dikenal.');
    if (!allowed[action].includes(row.status)) {
      throw fail(`Pesanan berstatus "${STATUS_LABELS[row.status] || row.status}" tidak bisa diproses dengan aksi ini.`, 409);
    }
    if (action === 'verify') {
      this.db.prepare(`
        UPDATE portal_parent_orders SET status = 'paid', verified_by = ?, verified_at = ?,
          rejection_reason = NULL, updated_at = ? WHERE id = ?
      `).run(by, timestamp, timestamp, row.id);
    } else if (action === 'reject') {
      const text = cleanText(reason, 300);
      if (text.length < 3) throw fail('Tuliskan alasan penolakan agar orang tua tahu apa yang perlu diperbaiki.');
      this.db.prepare(`
        UPDATE portal_parent_orders SET status = 'rejected', rejection_reason = ?, updated_at = ? WHERE id = ?
      `).run(text, timestamp, row.id);
    } else if (action === 'complete') {
      this.db.prepare(`
        UPDATE portal_parent_orders SET status = 'completed',
          verified_by = COALESCE(verified_by, ?), verified_at = COALESCE(verified_at, ?), updated_at = ?
        WHERE id = ?
      `).run(by, timestamp, timestamp, row.id);
    } else if (action === 'cancel') {
      this.db.prepare(`
        UPDATE portal_parent_orders SET status = 'cancelled', rejection_reason = ?, updated_at = ? WHERE id = ?
      `).run(cleanText(reason, 300) || null, timestamp, row.id);
    }
    return this.findById(row.id);
  }

  // ======================================================================
  // ADMIN KIDVERSA (iuran School Visit)
  // ======================================================================
  listForAdmin({ status = null } = {}) {
    const rows = this.db.prepare(`
      SELECT o.*, c.name AS child_name, c.class_name AS child_class,
             v.request_code, v.school_name
      FROM portal_parent_orders o
      LEFT JOIN portal_children c ON c.id = o.child_id
      LEFT JOIN portal_school_visits v ON v.id = o.school_visit_id
      WHERE o.verifier = 'admin'
      ${status ? 'AND o.status = ?' : ''}
      ORDER BY CASE o.status WHEN 'waiting_verification' THEN 0 WHEN 'pending_payment' THEN 1 ELSE 2 END,
               o.created_at DESC
      LIMIT 500
    `).all(...(status ? [status] : []));
    return rows.map((row) => shapeOrder(row, {
      childName: row.child_name || '',
      childClass: row.child_class || '',
      requestCode: row.request_code || '',
      schoolName: row.school_name || '',
    }));
  }

  adminAction(id, action, { reason, by = 'Admin Kidversa' } = {}) {
    const row = this.db.prepare("SELECT * FROM portal_parent_orders WHERE id = ? AND verifier = 'admin'").get(id);
    if (!row) throw fail('Iuran tidak ditemukan.', 404);
    const updated = this.applyAction(row, action, { reason, by });
    if (updated.school_visit_id) this.syncSchoolVisitPayment(updated.school_visit_id);
    return shapeOrder(updated);
  }

  /** Rekap iuran per School Visit (dipakai sekolah & admin). */
  schoolVisitCollection(visitRow) {
    const childIds = parseIds(visitRow.child_ids);
    const orders = this.db.prepare(`
      SELECT * FROM portal_parent_orders WHERE school_visit_id = ? AND kind = 'school_visit'
    `).all(visitRow.id);
    const paidChildIds = new Set(orders.filter((o) => ['paid', 'completed'].includes(o.status)).map((o) => Number(o.child_id)));
    const waiting = orders.filter((o) => o.status === 'waiting_verification').length;
    const paidAmount = orders.filter((o) => ['paid', 'completed'].includes(o.status))
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    return {
      totalChildren: childIds.length,
      paidChildren: childIds.filter((id) => paidChildIds.has(id)).length,
      waitingVerification: waiting,
      paidAmount,
      expectedAmount: (Number(visitRow.unit_price) || 0) * childIds.length,
    };
  }

  /** Bila semua anak sudah lunas, tandai tagihan School Visit sekolah lunas. */
  syncSchoolVisitPayment(visitId) {
    const visit = this.db.prepare('SELECT * FROM portal_school_visits WHERE id = ?').get(visitId);
    if (!visit || visit.payer !== 'orang_tua') return null;
    const summary = this.schoolVisitCollection(visit);
    const timestamp = nowIso();
    const allPaid = summary.totalChildren > 0 && summary.paidChildren >= summary.totalChildren;
    this.db.prepare(`
      UPDATE portal_school_visits
      SET paid_amount = ?, payment_status = ?, paid_at = CASE WHEN ? THEN COALESCE(paid_at, ?) ELSE paid_at END,
          updated_at = ?
      WHERE id = ?
    `).run(
      summary.paidAmount,
      allPaid ? 'paid' : 'parent_collect',
      allPaid ? 1 : 0,
      timestamp,
      timestamp,
      visitId
    );
    return summary;
  }
}

const instance = new ParentOrderModel();

module.exports = instance;
module.exports.ParentOrderModel = ParentOrderModel;
module.exports.STATUS_LABELS = STATUS_LABELS;
module.exports.shapeOrder = shapeOrder;
