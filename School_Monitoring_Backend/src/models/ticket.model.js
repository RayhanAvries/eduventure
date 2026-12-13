const crypto = require('crypto');
const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const subscriptionModel = require('./subscription.model');
const childModel = require('./child.model');
const journey = require('../services/journey.service');

/**
 * TicketModel - tiket wisata untuk akun User (dibeli dari peta halaman utama).
 *
 * Alur:
 *   1. User memilih wisata di peta, lalu dalam satu halaman: tanggal -> sesi
 *      jam -> jumlah per jenis tiket (dikelola wisata) -> data tiap pemegang
 *      tiket (nama lengkap, jenis kelamin, umur; manual atau template Excel)
 *      -> pembayaran sesuai harga jenis tiket.
 *   2. Tujuan pembayaran:
 *        - wisata "Dikelola Kidversa" -> rekening Kidversa, diverifikasi Admin;
 *        - selain itu -> rekening pengelola wisata, diverifikasi pengelola.
 *   3. Pengelola wisata menerima daftar peserta, menandai pengunjung datang
 *      (lewat scan e-tiket) dan menandai misi yang selesai (cap per misi).
 *   4. Bila wisata punya photobooth, User dapat berfoto 16:9 lewat website;
 *      foto tersimpan di tiketnya. Eduventure Journey Digital hanya dipegang Orang Tua.
 *
 * Semua harga dihitung ulang di server; klien hanya mengirim pilihan.
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PARTICIPANTS = 100;
const MAX_PHOTOS = 10;

const STATUS_LABELS = {
  pending_payment: 'Menunggu pembayaran',
  waiting_verification: 'Pembayaran sedang diverifikasi',
  paid: 'Pembayaran berhasil, tiket aktif',
  rejected: 'Bukti pembayaran perlu diperbaiki',
  cancelled: 'Pesanan dibatalkan',
  visited: 'Kunjungan selesai',
};

const GROUP_CATEGORY_LABELS = {
  school: 'Sekolah / Lembaga Pendidikan',
  community: 'Komunitas / Organisasi',
  other: 'Rombongan lainnya',
};

function normGroupCategory(val, fallback = 'school') {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'school' || s === 'sekolah') return 'school';
  if (s === 'community' || s === 'komunitas') return 'community';
  if (s === 'other' || s === 'lainnya') return 'other';
  return fallback;
}

function approvalOf(row) {
  return row.approval_status || 'approved';
}

function buildTicketTimeline(row, checkedCount = 0) {
  const st = row.status;
  const ap = approvalOf(row);
  const cancelled = st === 'cancelled';
  const approved = ap === 'approved';
  const proofSent = ['waiting_verification', 'paid', 'visited'].includes(st) || (st === 'rejected' && Boolean(row.sender_name));
  const verified = ['paid', 'visited'].includes(st);
  const visitedAny = st === 'visited' || checkedCount > 0;
  const allVisited = st === 'visited' && (Number(row.participant_count) <= 0 || checkedCount >= Number(row.participant_count));
  return [
    { key: 'created', step: 1, label: 'Data & surat diisi', done: !cancelled && ap !== 'draft', current: ap === 'draft' && !cancelled },
    { key: 'approval', step: 2, label: 'Disetujui pengelola wisata', done: !cancelled && approved, current: ap === 'pending' },
    { key: 'proof', step: 3, label: 'Pembayaran dikirim', done: !cancelled && approved && ['waiting_verification', 'paid', 'visited'].includes(st), current: approved && (st === 'pending_payment' || st === 'rejected') },
    { key: 'verified', step: 4, label: 'Disetujui Admin Kidversa', done: !cancelled && verified, current: st === 'waiting_verification' && proofSent },
    { key: 'eticket', step: 5, label: 'Tiket diterima', done: !cancelled && verified, current: st === 'paid' && !visitedAny },
    { key: 'completed', step: 6, label: 'Kunjungan selesai', done: !cancelled && st === 'visited', current: visitedAny && !allVisited ? true : st === 'visited' },
  ];
}

function buildStatusGuide(row) {
  const st = row.status;
  const ap = approvalOf(row);
  if (st === 'pending_payment' && ap === 'draft') {
    return {
      title: 'Lengkapi surat permohonan',
      description: 'Pastikan surat permohonan sudah bertanda tangan kepala sekolah / ketua, lalu kirim ke pengelola wisata. Pembayaran dibuka setelah pengelola menyetujui.',
      nextAction: 'Kirim surat ke pengelola wisata',
    };
  }
  if (st === 'pending_payment' && ap === 'pending') {
    return {
      title: 'Menunggu persetujuan pengelola wisata',
      description: 'Surat permohonan sudah terkirim. Anda akan menerima WhatsApp berisi jumlah dan tautan pembayaran setelah pengelola menyetujui.',
      nextAction: 'Tunggu kabar WhatsApp dari Kidversa',
    };
  }
  if (st === 'pending_payment') {
    return {
      title: 'Menunggu pembayaran',
      description: 'Pengelola wisata sudah menyetujui. Transfer ke rekening resmi Kidversa lalu unggah bukti transfer. Tiket yang sudah dibayar tidak dapat direfund.',
      nextAction: 'Lakukan transfer & kirim bukti pembayaran',
    };
  }
  if (st === 'waiting_verification') {
    return {
      title: 'Pembayaran sedang diverifikasi',
      description: 'Bukti transfer Anda sedang diperiksa oleh Admin Kidversa. E-Tiket PIC akan otomatis aktif setelah disetujui.',
      nextAction: 'Tunggu konfirmasi Admin Kidversa (halaman diperbarui otomatis)',
    };
  }
  if (st === 'rejected') {
    return {
      title: 'Bukti pembayaran perlu diperbaiki',
      description: row.rejection_reason
        ? `Admin meminta perbaikan bukti transfer: ${row.rejection_reason}`
        : 'Bukti pembayaran sebelumnya ditolak. Periksa kembali nominal atau data pengirim lalu kirim ulang.',
      nextAction: 'Perbaiki & unggah ulang bukti transfer',
    };
  }
  if (st === 'paid') {
    return {
      title: 'Pembayaran berhasil, tiket aktif',
      description: 'E-Tiket PIC dan QR seluruh peserta sudah aktif. Tunjukkan QR Rombongan PIC saat rombongan tiba di loket wisata.',
      nextAction: 'Buka E-Tiket PIC & siapkan keberangkatan rombongan',
    };
  }
  if (st === 'visited') {
    return {
      title: 'Kunjungan selesai',
      description: 'Kehadiran rombongan sudah tercatat di lokasi wisata. Anda dapat mengunduh foto atau melihat badge misi peserta.',
      nextAction: 'Lihat rekap kunjungan & foto kenangan',
    };
  }
  if (ap === 'declined') {
    return {
      title: 'Belum disetujui pengelola wisata',
      description: row.approval_note ? `Alasan: ${row.approval_note}` : 'Pengelola wisata belum bisa menerima kunjungan pada jadwal ini. Belum ada biaya yang ditagihkan.',
      nextAction: 'Pilih tanggal atau sesi lain',
    };
  }
  return {
    title: 'Pesanan dibatalkan',
    description: row.rejection_reason ? `Alasan pembatalan: ${row.rejection_reason}` : 'Pesanan ini telah dibatalkan dan kuota rombongan telah dikembalikan.',
    nextAction: 'Buat pemesanan baru bila ingin menjadwalkan ulang',
  };
}

const ADDON_STATUS_LABELS = {
  pending: 'Menunggu pembayaran',
  waiting_verification: 'Menunggu verifikasi Admin',
  paid: 'Lunas, diserahkan saat kunjungan',
  shipped: 'Lunas, diserahkan saat kunjungan',
  completed: 'Sudah diserahkan',
  rejected: 'Bukti pembayaran ditolak',
  cancelled: 'Dibatalkan',
};

const SEAT_STATUSES = ['pending_payment', 'waiting_verification', 'paid', 'visited', 'rejected'];

const STAMP_COLORS = ['#5B2A86', '#0F766E', '#B4531A', '#1D4ED8', '#9D174D', '#15803D', '#7C3AED', '#B45309'];

function nowIso() {
  return new Date().toISOString();
}

/** Menit sejak 00:00 dari 'HH:MM'. */
function toMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Waktu ISO -> 'YYYY-MM-DD HH:MM WIB'. */
function wibStamp(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return String(iso || '').slice(0, 16).replace('T', ' ');
  return `${new Date(t + 7 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ')} WIB`;
}

/** Pintu masuk dibuka 60 menit sebelum sesi dan ditutup saat sesi berakhir. */
const ENTRY_EARLY_MINUTES = 60;

function fail(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function cleanText(value, max = 200) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hash(text) {
  return String(text || '').split('').reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 100000, 7);
}

/** Kode e-tiket per pengunjung (10 karakter, mudah diketik petugas). */
function makeEticketToken() {
  const bytes = crypto.randomBytes(10);
  let out = '';
  for (let i = 0; i < 10; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

function makeCode() {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  const date = venueModel.todayJakarta().replace(/-/g, '').slice(2);
  return `TK-${date}-${out}`;
}

/** Normalisasi jenis kelamin: L / P. */
function normGender(value) {
  const v = String(value || '').trim().toLowerCase();
  if (['l', 'lk', 'laki', 'laki-laki', 'laki laki', 'pria', 'cowok', 'male', 'm'].includes(v)) return 'L';
  if (['p', 'pr', 'perempuan', 'wanita', 'cewek', 'female', 'f', 'w'].includes(v)) return 'P';
  return null;
}

/**
 * Validasi daftar peserta. Mengembalikan daftar bersih atau melempar galat
 * yang menyebut baris bermasalah.
 */
function cleanParticipants(list, { allowOptionalDemographics = true } = {}) {
  if (!Array.isArray(list) || list.length === 0) throw fail('Isi data minimal satu peserta.');
  if (list.length > MAX_PARTICIPANTS) throw fail(`Maksimal ${MAX_PARTICIPANTS} peserta dalam satu tiket.`);
  return list.map((raw, index) => {
    const row = raw || {};
    const no = index + 1;
    const fullName = cleanText(row.fullName ?? row.full_name ?? row.name, 100);
    if (fullName.length < 2) throw fail(`Peserta ${no}: nama lengkap minimal 2 huruf.`);

    const rawGender = row.gender ?? row.jenisKelamin;
    let gender = normGender(rawGender);
    if (!gender) {
      if (allowOptionalDemographics && (rawGender === undefined || rawGender === null || String(rawGender).trim() === '')) {
        gender = 'L';
      } else {
        throw fail(`Peserta ${no} (${fullName}): pilih jenis kelamin Laki-laki atau Perempuan.`);
      }
    }

    const ageRaw = row.age ?? row.umur;
    const ageText = String(ageRaw ?? '').trim();
    let ageNum = ageText === '' ? NaN : Number(ageText.replace(',', '.'));
    if (ageText === '' && allowOptionalDemographics) {
      ageNum = 0;
    } else if (!Number.isFinite(ageNum) || ageNum < 0 || ageNum > 120 || Math.floor(ageNum) !== ageNum) {
      throw fail(`Peserta ${no} (${fullName}): umur harus angka bulat 0 sampai 120.`);
    }

    const ticketTypeId = parseInt(row.ticketTypeId ?? row.ticket_type_id, 10);
    const childId = parseInt(row.childId ?? row.child_id, 10);
    return {
      fullName,
      gender,
      age: ageNum,
      ticketTypeId: Number.isFinite(ticketTypeId) ? ticketTypeId : null,
      childId: Number.isFinite(childId) ? childId : null,
    };
  });
}

function computeAgeFromBirth(birthDate) {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(birthDate).slice(0, 10))) return null;
  const now = new Date();
  const [y, m, d] = String(birthDate).slice(0, 10).split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

function parseChildIds(raw) {
  if (!raw) return [];
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(arr) ? arr.map((x) => parseInt(x, 10)).filter(Number.isFinite) : [];
  } catch (err) {
    return [];
  }
}

function normalizeActor(actorOrId) {
  if (actorOrId && actorOrId.kind === 'parent' && actorOrId.parent) {
    return {
      kind: 'parent',
      parent: actorOrId.parent,
      parentId: Number(actorOrId.parent.id),
      buyerKey: `parent:${actorOrId.parent.id}`,
      name: actorOrId.parent.name,
      phone: actorOrId.parent.phone,
      email: actorOrId.parent.email,
    };
  }
  if (actorOrId && actorOrId.kind === 'teacher' && actorOrId.teacher) {
    return {
      kind: 'teacher',
      teacher: actorOrId.teacher,
      teacherId: Number(actorOrId.teacher.id),
      buyerKey: `teacher:${actorOrId.teacher.id}`,
      name: actorOrId.teacher.name,
      phone: actorOrId.teacher.phone,
      email: actorOrId.teacher.email,
    };
  }
  if (actorOrId && typeof actorOrId === 'object' && actorOrId.id) {
    return {
      kind: 'teacher',
      teacher: actorOrId,
      teacherId: Number(actorOrId.id),
      buyerKey: `teacher:${actorOrId.id}`,
      name: actorOrId.name,
      phone: actorOrId.phone,
      email: actorOrId.email,
    };
  }
  return { kind: 'teacher', teacher: null, teacherId: Number(actorOrId), buyerKey: `teacher:${actorOrId}` };
}

function shapeType(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    price: Number(row.price) || 0,
    status: row.status,
    sortOrder: row.sort_order,
  };
}

function kidversaAccount() {
  const accounts = subscriptionModel.listBankAccounts({ includeInactive: false });
  if (!accounts.length) return null;
  const acc = accounts[0];
  return {
    bankName: acc.bankName || acc.label,
    accountNumber: acc.accountNumber,
    accountHolder: acc.accountHolder,
    label: `${acc.bankName || acc.label} ${acc.accountNumber} a.n. ${acc.accountHolder}`,
  };
}

function venueAccount(row) {
  if (!row || !row.bank_name || !row.bank_account_number) return null;
  const holder = row.bank_account_holder || row.name;
  return {
    bankName: row.bank_name,
    accountNumber: row.bank_account_number,
    accountHolder: holder,
    label: `${row.bank_name} ${row.bank_account_number} a.n. ${holder}`,
  };
}

/** Semua pembayaran tiket wisata masuk langsung ke rekening resmi Kidversa. */
function payeeFor() {
  const account = kidversaAccount();
  return {
    payee: 'kidversa',
    payeeLabel: 'Rekening Kidversa',
    verifierLabel: 'Admin Kidversa',
    note: 'Semua pembayaran tiket masuk ke rekening resmi Kidversa dan diverifikasi terpusat oleh Admin Kidversa.',
    account,
  };
}

/** Model toko Kidversa dimuat saat dibutuhkan (menghindari require melingkar). */
function storeModel() {
  // eslint-disable-next-line global-require
  return require('./teacher-member.model');
}

/** Pilihan add-on dari klien: [{ itemId, qty }] -> daftar bersih. */
function cleanAddons(list) {
  if (!Array.isArray(list)) return [];
  const merged = new Map();
  list.forEach((raw) => {
    const itemId = parseInt(raw && (raw.itemId ?? raw.id), 10);
    const qty = parseInt(raw && raw.qty, 10);
    if (!Number.isFinite(itemId) || !Number.isFinite(qty) || qty <= 0) return;
    merged.set(itemId, Math.min(500, (merged.get(itemId) || 0) + qty));
  });
  return [...merged.entries()].map(([itemId, qty]) => ({ itemId, qty }));
}

class TicketModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  /** Pesanan add-on Toko Kidversa yang terhubung ke tiket (bila ada). */
  addonOrderRow(row) {
    if (!row || !row.addon_order_id) return null;
    return this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(row.addon_order_id) || null;
  }

  addonView(row) {
    const order = this.addonOrderRow(row);
    if (!order) return null;
    const shaped = storeModel().shapeMerchOrder(order);
    return {
      id: shaped.id,
      orderNumber: shaped.orderNumber,
      items: (shaped.items || []).map((it) => ({ name: it.name, qty: it.qty, unitPrice: it.unitPrice, lineSubtotal: it.lineSubtotal })),
      subtotalAmount: shaped.subtotalAmount,
      discountAmount: shaped.discountAmount,
      adminFee: shaped.adminFee,
      totalAmount: shaped.totalAmount,
      status: order.status,
      statusLabel: ADDON_STATUS_LABELS[order.status] || order.status,
      paymentTarget: order.payment_target || '',
      rejectionReason: order.rejection_reason || '',
      needsPayment: ['pending', 'rejected'].includes(order.status) && Number(order.total_amount) > 0,
    };
  }

  // ======================================================================
  // UTIL
  // ======================================================================
  uniqueCode() {
    for (let i = 0; i < 30; i += 1) {
      const code = makeCode();
      if (!this.db.prepare('SELECT 1 FROM portal_tickets WHERE ticket_code = ?').get(code)) return code;
    }
    return `${makeCode()}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  }

  findById(id) {
    return this.db.prepare('SELECT * FROM portal_tickets WHERE id = ?').get(id) || null;
  }

  findForTeacher(code, teacherId) {
    return this.db.prepare('SELECT * FROM portal_tickets WHERE ticket_code = ? AND teacher_id = ?')
      .get(String(code || '').trim().toUpperCase(), teacherId) || null;
  }

  findForActor(code, actorOrId) {
    const actor = normalizeActor(actorOrId);
    const clean = String(code || '').trim().toUpperCase();
    if (actor.kind === 'parent') {
      return this.db.prepare('SELECT * FROM portal_tickets WHERE ticket_code = ? AND parent_id = ?')
        .get(clean, actor.parentId) || null;
    }
    return this.findForTeacher(clean, actor.teacherId);
  }

  participants(ticketId) {
    return this.db.prepare(`
      SELECT * FROM portal_ticket_participants WHERE ticket_id = ? ORDER BY sort_order ASC, id ASC
    `).all(ticketId).map((p) => ({
      id: p.id,
      childId: p.child_id || null,
      ticketTypeId: p.ticket_type_id,
      ticketTypeName: p.ticket_type_name || 'Tiket',
      price: Number(p.price) || 0,
      inPackage: Boolean(p.in_package),
      fullName: p.full_name,
      gender: p.gender,
      genderLabel: p.gender === 'L' ? 'Laki-laki' : 'Perempuan',
      age: p.age,
      qrToken: p.qr_token || '',
      checkedInAt: p.checked_in_at || null,
      checkedInBy: p.checked_in_by || '',
    }));
  }

  uniqueEticketToken() {
    for (let i = 0; i < 30; i += 1) {
      const token = makeEticketToken();
      if (!this.db.prepare('SELECT 1 FROM portal_ticket_participants WHERE qr_token = ?').get(token)) return token;
    }
    return `${makeEticketToken()}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  }

  replaceParticipants(ticketId, list) {
    const del = this.db.prepare('DELETE FROM portal_ticket_participants WHERE ticket_id = ?');
    const ins = this.db.prepare(`
      INSERT INTO portal_ticket_participants
        (ticket_id, child_id, full_name, gender, age, sort_order, ticket_type_id, ticket_type_name, price, in_package,
         qr_token, checked_in_at, checked_in_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    del.run(ticketId);
    // Kode e-tiket & catatan masuk dipertahankan saat data pengunjung diperbaiki.
    list.forEach((p, i) => ins.run(
      ticketId, p.childId || null, p.fullName, p.gender, p.age, i, p.ticketTypeId || null, p.ticketTypeName || null, p.price || 0,
      p.inPackage ? 1 : 0, p.qrToken || this.uniqueEticketToken(), p.checkedInAt || null, p.checkedInBy || null
    ));
  }

  // ======================================================================
  // JENIS TIKET (dikelola pengelola wisata)
  // ======================================================================
  listTypes(venueId, { activeOnly = false } = {}) {
    return this.db.prepare(`
      SELECT * FROM portal_venue_ticket_types
      WHERE venue_id = ? ${activeOnly ? "AND status = 'active'" : ''}
      ORDER BY sort_order ASC, id ASC
    `).all(venueId).map(shapeType);
  }

  validateType(data = {}) {
    const name = cleanText(data.name, 80);
    const price = parseInt(String(data.price ?? '').replace(/[^0-9]/g, ''), 10);
    if (name.length < 2) throw fail('Nama jenis tiket minimal 2 huruf.');
    if (!Number.isFinite(price) || price < 0) throw fail('Harga tiket harus angka 0 atau lebih.');
    if (price > 100000000) throw fail('Harga tiket terlalu besar.');
    return {
      name,
      price,
      description: cleanText(data.description, 300) || null,
      status: data.status === 'inactive' ? 'inactive' : 'active',
      sortOrder: parseInt(data.sortOrder ?? data.sort_order, 10) || 0,
    };
  }

  createType(venueId, data) {
    const v = this.validateType(data);
    const ts = nowIso();
    const r = this.db.prepare(`
      INSERT INTO portal_venue_ticket_types (venue_id, name, description, price, status, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(venueId, v.name, v.description, v.price, v.status, v.sortOrder, ts, ts);
    return shapeType(this.db.prepare('SELECT * FROM portal_venue_ticket_types WHERE id = ?').get(r.lastInsertRowid));
  }

  updateType(id, venueId, data) {
    const row = this.db.prepare('SELECT * FROM portal_venue_ticket_types WHERE id = ? AND venue_id = ?').get(id, venueId);
    if (!row) throw fail('Jenis tiket tidak ditemukan.', 404);
    const v = this.validateType({ ...shapeType(row), ...data });
    this.db.prepare(`
      UPDATE portal_venue_ticket_types SET name = ?, description = ?, price = ?, status = ?, sort_order = ?, updated_at = ?
      WHERE id = ?
    `).run(v.name, v.description, v.price, v.status, v.sortOrder, nowIso(), id);
    return shapeType(this.db.prepare('SELECT * FROM portal_venue_ticket_types WHERE id = ?').get(id));
  }

  deleteType(id, venueId) {
    // Tiket lama tetap aman: setiap pemegang tiket menyimpan salinan nama & harga.
    const changed = this.db.prepare('DELETE FROM portal_venue_ticket_types WHERE id = ? AND venue_id = ?').run(id, venueId).changes;
    if (!changed) throw fail('Jenis tiket tidak ditemukan.', 404);
    return true;
  }

  minPrice(venueId) {
    const row = this.db.prepare(`
      SELECT MIN(price) AS p FROM portal_venue_ticket_types WHERE venue_id = ? AND status = 'active'
    `).get(venueId);
    return row && row.p !== null ? Number(row.p) : null;
  }

  missionsForVenue(venueId) {
    return this.db.prepare(`
      SELECT id, code, name, description, stage, badge_name, badge_color, sort_order
      FROM portal_raport_indicators
      WHERE venue_id = ? AND status = 'active'
      ORDER BY sort_order ASC, id ASC
    `).all(venueId);
  }

  stampsForTicket(ticketId) {
    return this.db.prepare('SELECT * FROM portal_ticket_mission_stamps WHERE ticket_id = ?').all(ticketId);
  }

  photoRows(ticketId) {
    return this.db.prepare('SELECT id, created_at FROM portal_ticket_photos WHERE ticket_id = ? ORDER BY created_at ASC')
      .all(ticketId);
  }

  missionView(row) {
    const stamped = new Map(this.stampsForTicket(row.id).map((s) => [Number(s.indicator_id), s]));
    return this.missionsForVenue(row.venue_id).map((m, i) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      description: m.description || '',
      badgeName: m.badge_name || m.name,
      color: /^#[0-9a-f]{6}$/i.test(m.badge_color || '') ? m.badge_color : STAMP_COLORS[i % STAMP_COLORS.length],
      done: stamped.has(Number(m.id)),
      stampedAt: stamped.has(Number(m.id)) ? stamped.get(Number(m.id)).stamped_at : null,
    }));
  }

  shape(row, { withParticipants = true, withMissions = true, withPhotos = true, audience = 'owner' } = {}) {
    if (!row) return null;
    const venue = venueModel.findVenueById(row.venue_id);
    const today = venueModel.todayJakarta();
    const photos = withPhotos ? this.photoRows(row.id) : [];
    const canPhoto = Boolean(venue && venue.has_photobooth) && ['paid', 'visited'].includes(row.status);
    const addons = this.addonView(row);
    const approval = approvalOf(row);
    const ticketNeedsPay = ['pending_payment', 'rejected'].includes(row.status) && row.total > 0 && approval === 'approved';
    // QR per anak dihapus: kode QR peserta tidak dikirim ke tampilan mana pun.
    const participantsList = withParticipants ? this.participants(row.id).map(({ qrToken, ...rest }) => rest) : undefined;
    const checkedInCount = participantsList
      ? participantsList.filter((p) => Boolean(p.checkedInAt)).length
      : (this.db.prepare('SELECT COUNT(*) AS n FROM portal_ticket_participants WHERE ticket_id = ? AND checked_in_at IS NOT NULL').get(row.id)?.n || 0);
    const groupCategory = normGroupCategory(row.group_category, 'school');
    return {
      id: row.id,
      ticketCode: row.ticket_code,
      buyerType: row.buyer_type || (row.parent_id ? 'family' : 'user'),
      groupCategory,
      groupCategoryLabel: GROUP_CATEGORY_LABELS[groupCategory] || 'Rombongan',
      institutionName: row.institution_name || '',
      backupPicName: row.backup_pic_name || '',
      backupPicPhone: row.backup_pic_phone || '',
      groupNotes: row.group_notes || '',
      parentId: row.parent_id || null,
      childIds: parseChildIds(row.child_ids_json),
      title: row.title,
      venue: venue ? {
        code: venue.code,
        name: venue.name,
        kind: venue.kind,
        city: venue.city || '',
        address: venue.address || '',
        whatsapp: venue.whatsapp || '',
        hasPhotobooth: Boolean(venue.has_photobooth),
        photoboothFrameUrl: venueModel.frameUrl(venue),
        coverUrl: venueModel.coverUrl(venue),
      } : null,
      visitDate: row.visit_date,
      sessionTitle: (row.session_id && (venueModel.findSession(row.session_id, row.venue_id) || {}).title) || '',
      programName: (row.package_id && (venueModel.findPackage(row.package_id, row.venue_id) || {}).name) || row.package_name || '',
      venueWa: ['admin', 'venue'].includes(audience)
        ? { status: row.venue_wa_status || null, at: row.venue_wa_at || null, error: row.venue_wa_error || null }
        : undefined,
      startTime: row.start_time,
      endTime: row.end_time,
      participantCount: row.participant_count,
      checkedInCount,
      packageId: row.package_id || null,
      packageName: row.package_name || '',
      packageQty: row.package_qty || 0,
      unitPrice: row.unit_price,
      adultPrice: row.adult_price,
      total: row.total,
      payee: row.payee,
      payeeLabel: row.payee === 'kidversa' ? 'Rekening Kidversa' : 'Rekening pengelola wisata',
      verifierLabel: row.payee === 'kidversa' ? 'Admin Kidversa' : 'Pengelola wisata',
      paymentTarget: row.payment_target || '',
      paymentAccount: audience === 'owner' && row.payee === 'kidversa' ? kidversaAccount() : undefined,
      crew: ['owner', 'admin', 'venue'].includes(audience) ? this.crewStatus(row) : undefined,
      buyerName: row.buyer_name,
      buyerPhone: row.buyer_phone || '',
      buyerEmail: row.buyer_email || '',
      senderName: row.sender_name || '',
      proofReference: row.proof_reference || '',
      transferDate: row.transfer_date || '',
      proofNote: row.proof_note || '',
      proofImage: ['owner', 'admin'].includes(audience) ? (row.proof_image || null) : undefined,
      status: row.status,
      statusLabel: row.status === 'pending_payment' && approval === 'draft' ? 'Kirim surat dulu'
        : row.status === 'pending_payment' && approval === 'pending' ? 'Menunggu ACC pengelola'
          : approval === 'declined' ? 'Tidak disetujui pengelola'
            : (STATUS_LABELS[row.status] || row.status),
      statusGuide: buildStatusGuide(row),
      timeline: buildTicketTimeline(row, checkedInCount),
      rejectionReason: row.rejection_reason || '',
      verifiedBy: row.verified_by || '',
      verifiedAt: row.verified_at,
      visitedAt: row.visited_at,
      approvalStatus: approval,
      approvalLabel: { draft: 'Surat belum dikirim', pending: 'Menunggu persetujuan pengelola', approved: 'Disetujui pengelola', declined: 'Tidak disetujui pengelola' }[approval] || approval,
      approvalNote: row.approval_note || '',
      approvalRequestedAt: row.approval_requested_at || null,
      approvedAt: row.approved_at || null,
      canRequestApproval: row.status === 'pending_payment' && approval === 'draft',
      noRefund: true,
      canPay: ticketNeedsPay || Boolean(approval === 'approved' && addons && addons.needsPayment && row.status !== 'cancelled'),
      ticketNeedsPay,
      canCancel: ['pending_payment', 'rejected'].includes(row.status),
      // Eduventure: add-on Toko Kidversa yang dibayar dalam langkah yang sama.
      addons,
      grandTotal: Number(row.total) + (addons && addons.status !== 'cancelled' ? addons.totalAmount : 0),
      // Wisata Dikelola Kidversa: tiket dan add-on masuk ke rekening Kidversa yang sama.
      sameAccount: Boolean(addons) && row.payee === 'kidversa',
      canEditParticipants: ['pending_payment', 'waiting_verification', 'paid', 'rejected'].includes(row.status)
        && String(row.visit_date) >= today,
      canChangeCount: ['pending_payment', 'rejected'].includes(row.status)
        && String(row.visit_date) >= today
        && !addons,
      canPhoto: canPhoto && photos.length < MAX_PHOTOS,
      photoLimit: MAX_PHOTOS,
      participants: participantsList,
      missions: withMissions ? this.missionView(row) : undefined,
      // Lembar Eduventure: SIP + cap program + badge misi per peserta.
      journeys: withMissions ? journey.entriesForTicket(row, { audience }) : undefined,
      photos: photos.map((p) => ({ id: p.id, url: `/api/v1/tickets/photos/${p.id}`, createdAt: p.created_at })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Ringkasan kerja tiap peran untuk satu tiket: fasilitator, badge, dan kartu SIP. */
  crewStatus(row) {
    const one = (sql, ...args) => {
      try { return this.db.prepare(sql).get(...args) || null; } catch (err) { return null; }
    };
    const lead = row.facilitator_teacher_id
      ? one(`
        SELECT t.name, c.status FROM portal_teachers t
        LEFT JOIN portal_facilitator_calls c
          ON c.teacher_id = t.id AND c.source_type = 'ticket_visit' AND c.source_id = ?
        WHERE t.id = ?
      `, row.id, row.facilitator_teacher_id)
      : null;
    const badges = one(`
      SELECT COUNT(*) AS n FROM portal_ticket_participant_stamps s
      JOIN portal_ticket_participants p ON p.id = s.participant_id WHERE p.ticket_id = ?
    `, row.id);
    const sip = one('SELECT COUNT(*) AS n FROM portal_ticket_participants WHERE ticket_id = ? AND checked_in_at IS NOT NULL AND child_id IS NOT NULL', row.id);
    return {
      facilitatorName: lead ? lead.name : '',
      facilitatorReady: Boolean(lead && lead.status === 'hadir'),
      badgeCount: badges ? badges.n : 0,
      sipCount: sip ? sip.n : 0,
    };
  }

  // ======================================================================
  // KATALOG UNTUK PEMBELI
  // ======================================================================
  /** Detail wisata untuk pembelian tiket: program keluarga vs user/guru/sekolah, tanggal & sesi, rekening tujuan. */
  catalog(code, { buyer = 'keluarga' } = {}) {
    const row = venueModel.findVenueByCode(code);
    if (!row || row.status !== 'active') throw fail('Wisata tidak ditemukan.', 404);
    const buyerKind = ['keluarga', 'user_guru', 'sekolah', 'umum'].includes(buyer) ? buyer : 'keluarga';
    // Sesi disaring sesuai peruntukan pembeli (Keluarga vs User/Guru/Sekolah) serta paket yang tertaut.
    const allPackages = venueModel.listPackages(row.id, { activeOnly: false });
    const ticketLeadDays = Number(row.ticket_lead_days) || 0;
    const sessions = venueModel.publicSessions(row.id)
      .filter((s) => venueModel.audienceAllows(s.audience, buyerKind))
      .filter((s) => {
        if (!s.packageId) return true;
        const pkg = allPackages.find((p) => Number(p.id) === Number(s.packageId));
        return !pkg || venueModel.audienceAllows(pkg.audience, buyerKind);
      })
      .map((s) => {
        const baseOpen = !s.isClosed && s.remainingSeats > 0;
        const leadOk = (s.daysUntil ?? 0) >= ticketLeadDays;
        return {
          id: s.id,
          title: s.title,
          packageId: s.packageId || null,
          visitDate: s.visitDate,
          startTime: s.startTime,
          endTime: s.endTime,
          quota: s.quota,
          remainingSeats: s.remainingSeats,
          daysUntil: s.daysUntil,
          baseOpen,
          baseReason: baseOpen ? '' : (s.closedReason || (s.remainingSeats <= 0 ? 'Penuh' : 'Ditutup')),
          // Untuk tiket satuan (kompatibel dengan klien lama).
          isOpen: baseOpen && leadOk,
          closedReason: !baseOpen ? (s.closedReason || 'Penuh') : (!leadOk ? `Tutup H-${ticketLeadDays}` : ''),
        };
      });
    const payee = payeeFor(row);
    const programInfo = journey.programCatalog(row.id);
    const programById = new Map(programInfo.programs.map((p) => [Number(p.id), p]));
    return {
      venue: {
        code: row.code,
        name: row.name,
        kind: row.kind,
        city: row.city || '',
        province: row.province || '',
        address: row.address || '',
        description: row.description || '',
        whatsapp: row.whatsapp || '',
        hasPhotobooth: Boolean(row.has_photobooth),
        coverUrl: venueModel.coverUrl(row),
        ...venueModel.managementFields(row),
      },
      ticketTypes: this.listTypes(row.id, { activeOnly: true }),
      // Setiap paket/program disaring sesuai tipe pembeli (Keluarga vs User/Guru/Sekolah).
      packages: this.publicPackages(row.id, { buyer: buyerKind }).map((p) => ({ ...p, program: programById.get(Number(p.id)) || null })),
      programs: programInfo.programs.filter((p) => venueModel.audienceAllows(p.audience, buyerKind)),
      freeProgram: programInfo.freeProgram,
      hasCompleteProgram: programInfo.hasCompleteProgram,
      buyerType: buyerKind,
      missionBadges: programInfo.missions,
      sessions,
      calendar: venueModel.calendarInfo(row.id),
      missions: this.missionsForVenue(row.id).map((m) => ({ code: m.code, name: m.name })),
      payment: {
        payee: payee.payee,
        payeeLabel: payee.payeeLabel,
        verifierLabel: payee.verifierLabel,
        note: payee.note,
        available: Boolean(payee.account),
        account: payee.account,
      },
      ticketLeadDays,
      maxParticipants: MAX_PARTICIPANTS,
      today: venueModel.todayJakarta(),
    };
  }

  /**
   * Paket yang diizinkan untuk `buyer` ('keluarga' vs 'user_guru' / 'sekolah').
   */
  publicPackages(venueId, { buyer = 'keluarga' } = {}) {
    const typeList = this.listTypes(venueId, { activeOnly: true });
    const types = new Map(typeList.map((t) => [Number(t.id), t]));
    const fallbackType = typeList.find((t) => /(anak|siswa|pelajar|child|kid)/i.test(t.name)) || typeList[0] || null;
    return venueModel.listPackages(venueId, { activeOnly: true })
      .filter((pkg) => venueModel.audienceAllows(pkg.audience, buyer))
      .map((pkg) => {
        let items = pkg.ticketItems
          .filter((it) => types.has(Number(it.ticketTypeId)))
          .map((it) => {
            const type = types.get(Number(it.ticketTypeId));
            return { ticketTypeId: type.id, name: type.name, qty: it.qty, price: it.price, normalPrice: type.price };
          });
        if (!items.length && pkg.ticketItems.length) return null;
        if (!items.length) {
          // Paket sekolah/user yang hanya mengisi harga per siswa tetap bisa dipesan sebagai program oleh User / Guru.
          if (buyer === 'keluarga' || !fallbackType) return null;
          const unitPrice = Number(pkg.price) || fallbackType.price || 0;
          items = [{ ticketTypeId: fallbackType.id, name: fallbackType.name, qty: 1, price: unitPrice, normalPrice: fallbackType.price }];
        } else if (items.length !== pkg.ticketItems.length) {
          return null;
        }
        const total = items.reduce((sum, it) => sum + it.qty * it.price, 0);
        const normalTotal = items.reduce((sum, it) => sum + it.qty * it.normalPrice, 0);
        return {
          id: pkg.id,
          code: pkg.code,
          name: pkg.name,
          audience: pkg.audience,
          audienceLabel: pkg.audienceLabel,
          description: pkg.description || '',
          durationMinutes: pkg.durationMinutes,
          minLeadDays: pkg.minLeadDays,
          availableDays: pkg.availableDays || [],
          availableDaysLabel: pkg.availableDaysLabel || 'Setiap hari buka',
          posts: pkg.posts,
          benefits: pkg.benefits,
          items,
          ticketCount: items.reduce((sum, it) => sum + it.qty, 0),
          total,
          normalTotal,
          saving: Math.max(0, normalTotal - total),
        };
      })
      .filter(Boolean);
  }

  // ======================================================================
  // PEMBELIAN
  // ======================================================================
  validateLinkedChildrenForParent(parentId, participants) {
    const clean = [];
    for (const p of participants) {
      if (!p.childId) {
        clean.push({ ...p, childId: null });
        continue;
      }
      const linked = this.db.prepare(`
        SELECT c.id, c.name, c.gender, c.birth_date
        FROM portal_parent_children pc
        JOIN portal_children c ON c.id = pc.child_id
        WHERE pc.parent_id = ? AND pc.child_id = ?
      `).get(parentId, p.childId);
      if (!linked) throw fail('Sebagian anak yang dipilih tidak tertaut ke akun keluarga ini.', 403);
      const computedAge = computeAgeFromBirth(linked.birth_date);
      clean.push({
        ...p,
        childId: linked.id,
        fullName: p.fullName || linked.name,
        gender: p.gender || linked.gender || 'L',
        age: Number.isInteger(p.age) ? p.age : (computedAge ?? p.age),
      });
    }
    return clean;
  }

  validateLinkedChildrenForTeacher(teacherId, participants) {
    const teacher = teacherId
      ? this.db.prepare('SELECT id, school_id FROM portal_teachers WHERE id = ?').get(teacherId)
      : null;
    const clean = [];
    for (const p of participants) {
      if (!p.childId) {
        clean.push({ ...p, childId: null });
        continue;
      }
      const linked = teacher && teacher.school_id
        ? this.db.prepare(`
            SELECT c.id, c.name, c.gender, c.birth_date
            FROM portal_children c
            LEFT JOIN portal_teachers pt ON pt.id = c.teacher_id
            WHERE c.id = ? AND (pt.school_id = ? OR c.teacher_id = ?)
          `).get(p.childId, teacher.school_id, teacher.id)
        : (teacher
          ? this.db.prepare('SELECT id, name, gender, birth_date FROM portal_children WHERE id = ? AND teacher_id = ?').get(p.childId, teacher.id)
          : null);
      if (!linked) {
        clean.push({ ...p, childId: null });
        continue;
      }
      const computedAge = computeAgeFromBirth(linked.birth_date);
      clean.push({
        ...p,
        childId: linked.id,
        fullName: p.fullName || linked.name,
        gender: p.gender || linked.gender || 'L',
        age: Number.isInteger(p.age) ? p.age : (computedAge ?? p.age),
      });
    }
    return clean;
  }

  create(actorOrTeacher, data = {}) {
    const actor = normalizeActor(actorOrTeacher);
    if (actor.kind === 'parent') {
      throw fail('Pemesanan tiket Eduventure hanya dapat dilakukan melalui akun Sekolah / Rombongan.', 403);
    }
    const rowTeacher = actor.teacher || (actorOrTeacher && actorOrTeacher.school_id ? actorOrTeacher : null);
    const dbTeacher = (!rowTeacher || !rowTeacher.school_id) && actor.teacherId
      ? this.db.prepare('SELECT id, school_id, school_name FROM portal_teachers WHERE id = ?').get(actor.teacherId)
      : rowTeacher;

    const groupCategory = normGroupCategory(data.groupCategory ?? data.group_category, dbTeacher && dbTeacher.school_id ? 'school' : 'community');
    if (groupCategory === 'school' && (!dbTeacher || !dbTeacher.school_id)) {
      throw fail('Akun Anda belum terhubung ke sekolah. Hubungkan ke sekolah terlebih dahulu atau pilih kategori Komunitas / Rombongan lainnya.', 403);
    }

    const idempotencyKey = cleanText(data.idempotencyKey ?? data.idempotency_key, 80) || null;
    if (idempotencyKey && actor.teacherId) {
      const dup = this.db.prepare('SELECT * FROM portal_tickets WHERE teacher_id = ? AND idempotency_key = ?')
        .get(actor.teacherId, idempotencyKey);
      if (dup) return this.shape(dup);
    }

    const buyerType = groupCategory === 'school' ? 'user_guru' : 'umum';
    const row = venueModel.findVenueByCode(data.venueCode || data.venue_code);
    if (!row || row.status !== 'active') throw fail('Wisata tidak ditemukan.', 404);

    const catalog = this.catalog(row.code, { buyer: buyerType });
    const sessionId = parseInt(data.sessionId ?? data.session_id, 10);
    const sessionView = catalog.sessions.find((s) => Number(s.id) === sessionId);
    const session = venueModel.findSession(sessionId, row.id);
    if (!session || !sessionView) throw fail('Pilih sesi jam kunjungan.');
    if (!sessionView.baseOpen) throw fail(`Sesi ini tidak bisa dipesan (${sessionView.baseReason || 'ditutup'}). Pilih sesi lain.`, 409);

    const types = new Map(catalog.ticketTypes.map((t) => [Number(t.id), t]));
    if (!types.size) throw fail('Wisata ini belum mengatur jenis tiket. Hubungi pengelola wisata.');

    const packageId = parseInt(data.packageId ?? data.package_id, 10);
    let pkg = null;
    let packageQty = 0;
    if (Number.isFinite(packageId)) {
      pkg = catalog.packages.find((p) => Number(p.id) === packageId);
      if (!pkg) throw fail('Paket ini tidak tersedia. Muat ulang halaman lalu pilih lagi.');
      packageQty = parseInt(data.packageQty ?? data.package_qty, 10) || 1;
      if (packageQty < 1 || packageQty > 20) throw fail('Jumlah paket 1 sampai 20.');
      if (pkg.minLeadDays && (sessionView.daysUntil ?? 0) < pkg.minLeadDays) {
        throw fail(`${pkg.name} paling lambat dipesan H-${pkg.minLeadDays}. Pilih tanggal yang lebih jauh.`, 409);
      }
      if (!venueModel.packageAllowsDate(pkg, session.visit_date)) {
        throw fail(`${pkg.name} tidak tersedia pada hari tersebut (${pkg.availableDaysLabel || 'jadwal tertentu'}). Pilih tanggal atau program lain.`, 409);
      }
    }
    if (session.package_id && (!pkg || Number(pkg.id) !== Number(session.package_id))) {
      throw fail('Sesi ini hanya dibuka untuk program tertentu. Pilih program yang sesuai atau pilih sesi lain.', 409);
    }
    const slots = new Map(pkg ? pkg.items.map((it) => [Number(it.ticketTypeId), { qty: it.qty * packageQty, price: it.price, name: it.name }]) : []);
    const used = new Map();

    let extraCount = 0;
    const rawParticipants = this.validateLinkedChildrenForTeacher(actor.teacherId, cleanParticipants(data.participants));

    const participants = rawParticipants.map((p, i) => {
      const type = types.get(Number(p.ticketTypeId));
      if (!type) throw fail(`Pemegang tiket ${i + 1}: jenis tiket tidak valid. Muat ulang halaman lalu coba lagi.`);
      const slot = slots.get(Number(type.id));
      const n = used.get(Number(type.id)) || 0;
      used.set(Number(type.id), n + 1);
      if (slot && n < slot.qty) return { ...p, ticketTypeName: type.name, price: slot.price, inPackage: true };
      extraCount += 1;
      return { ...p, ticketTypeName: type.name, price: type.price, inPackage: false };
    });
    if (pkg) {
      slots.forEach((slot, typeId) => {
        const got = used.get(typeId) || 0;
        if (got < slot.qty) throw fail(`${pkg.name}${packageQty > 1 ? ` x${packageQty}` : ''} berisi ${slot.qty} tiket ${slot.name}, data yang dikirim baru ${got}.`);
      });
    }
    const ticketLeadDays = catalog.ticketLeadDays || 0;
    if (extraCount > 0 && (sessionView.daysUntil ?? 0) < ticketLeadDays) {
      throw fail(`Tiket satuan paling lambat dibeli H-${ticketLeadDays}. Pilih tanggal yang lebih jauh.`, 409);
    }

    const total = participants.reduce((sum, p) => sum + p.price, 0);
    const payee = payeeFor(row);
    if (total > 0 && !payee.account) {
      throw fail(payee.payee === 'kidversa'
        ? 'Rekening Kidversa belum diaktifkan Admin. Coba lagi nanti.'
        : 'Wisata ini belum menyiapkan rekening pembayaran. Hubungi pengelola wisata.');
    }

    const buyerName = cleanText(data.buyerName ?? data.picName ?? actor.name, 120);
    if (buyerName.length < 2) throw fail('Nama penanggung jawab (PIC) rombongan wajib diisi.');
    const buyerPhone = cleanText(data.buyerPhone ?? data.picPhone ?? actor.phone, 30);
    if (buyerPhone.replace(/[^0-9]/g, '').length < 8) throw fail('Nomor WhatsApp PIC minimal 8 digit.');
    const institutionName = cleanText(
      data.institutionName ?? data.institution_name ?? (groupCategory === 'school' ? (dbTeacher && dbTeacher.school_name) : ''),
      140
    );
    if (groupCategory !== 'school' && institutionName.length < 2) {
      throw fail('Nama komunitas / rombongan wajib diisi.');
    }
    const backupPicName = cleanText(data.backupPicName ?? data.backup_pic_name, 120) || null;
    const backupPicPhone = cleanText(data.backupPicPhone ?? data.backup_pic_phone, 30) || null;
    const groupNotes = cleanText(data.groupNotes ?? data.group_notes, 400) || null;
    const buyerEmail = cleanText(data.buyerEmail ?? data.picEmail ?? actor.email, 120) || null;

    const counts = new Map();
    participants.forEach((p) => counts.set(p.ticketTypeName, (counts.get(p.ticketTypeName) || 0) + 1));
    const pkgLabel = pkg
      ? `${/^paket\s/i.test(pkg.name) ? '' : 'Paket '}${pkg.name}${packageQty > 1 ? ` x${packageQty}` : ''}`
      : '';
    const summary = pkg
      ? `${pkgLabel}${extraCount ? ` + ${extraCount} tiket tambahan` : ''}`
      : [...counts.entries()].map(([name, n]) => `${n} ${name}`).join(', ');

    const linkedChildIds = [...new Set(participants.map((p) => p.childId).filter(Boolean))];
    const ownerTeacherId = actor.teacherId;
    const timestamp = nowIso();

    const tx = this.db.transaction(() => {
      // Idempotency guard di dalam write-lock transaction.
      if (idempotencyKey && ownerTeacherId) {
        const existing = this.db.prepare('SELECT id FROM portal_tickets WHERE teacher_id = ? AND idempotency_key = ?')
          .get(ownerTeacherId, idempotencyKey);
        if (existing) return existing.id;
      }

      // Atomic quota locking untuk mencegah overbooking saat transaksi bersamaan.
      const freshSession = venueModel.findSession(session.id, row.id);
      if (!freshSession || freshSession.status === 'closed') throw fail('Sesi kunjungan sudah ditutup.', 409);
      const remaining = Math.max(0, Number(freshSession.quota) - venueModel.bookedForSession(freshSession.id));
      if (participants.length > remaining) {
        throw fail(remaining > 0
          ? `Sisa kuota sesi ini ${remaining} orang. Kurangi jumlah peserta atau pilih sesi lain.`
          : 'Kuota sesi ini sudah penuh. Pilih sesi lain.', 409);
      }

      const inserted = this.db.prepare(`
        INSERT INTO portal_tickets (
          ticket_code, teacher_id, parent_id, buyer_type, group_category, institution_name,
          backup_pic_name, backup_pic_phone, group_notes, idempotency_key,
          child_ids_json, venue_id, package_id, session_id, title,
          visit_date, start_time, end_time, participant_count, unit_price, adult_price, total, payee, payment_target,
          buyer_name, buyer_phone, buyer_email, status, created_at, updated_at, package_qty, package_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        this.uniqueCode(), ownerTeacherId, null, buyerType === 'umum' ? 'community' : 'user',
        groupCategory, institutionName || null, backupPicName, backupPicPhone, groupNotes, idempotencyKey,
        linkedChildIds.length ? JSON.stringify(linkedChildIds) : null,
        row.id, pkg ? pkg.id : (session.package_id || null), session.id, `${summary} - ${row.name}`,
        session.visit_date, session.start_time, session.end_time,
        participants.length, 0, 0, total, payee.payee,
        payee.account ? payee.account.label : null,
        buyerName, buyerPhone, buyerEmail,
        total === 0 ? 'paid' : 'pending_payment', timestamp, timestamp,
        packageQty, pkg ? pkg.name : null
      );
      this.replaceParticipants(inserted.lastInsertRowid, participants);
      // Pesanan berbayar menunggu surat & persetujuan pengelola sebelum bisa dibayar.
      if (total > 0) {
        this.db.prepare("UPDATE portal_tickets SET approval_status = 'draft' WHERE id = ?").run(inserted.lastInsertRowid);
      }

      const addonLines = cleanAddons(data.addons);
      if (addonLines.length) {
        const bank = subscriptionModel.listBankAccounts({ includeInactive: false })[0];
        if (!bank) throw fail('Rekening Kidversa belum aktif, add-on belum bisa dipesan. Hapus add-on lalu coba lagi.');
        const ticketCode = this.findById(inserted.lastInsertRowid).ticket_code;
        const order = storeModel().createMerchandiseOrder({
          teacher: actor.teacher,
          buyer: null,
          items: addonLines,
          paymentMethod: bank.code,
          recipientName: buyerName,
          recipientPhone: backupPicPhone || buyerPhone,
          fulfillment: 'pickup_visit',
          context: { type: 'wisata', label: `Eduventure ${row.name} - ${ticketCode}`, ref: ticketCode, date: session.visit_date },
          notes: `Add-on Eduventure untuk tiket ${ticketCode}`,
        });
        this.db.prepare('UPDATE portal_tickets SET addon_order_id = ? WHERE id = ?').run(order.id, inserted.lastInsertRowid);
      }
      return inserted.lastInsertRowid;
    });
    return this.shape(this.findById(tx.immediate()));
  }

  listForActor(actorOrId) {
    const actor = normalizeActor(actorOrId);
    if (actor.kind === 'parent') {
      return this.db.prepare('SELECT * FROM portal_tickets WHERE parent_id = ? ORDER BY created_at DESC')
        .all(actor.parentId)
        .map((row) => this.shape(row, { withParticipants: false, withMissions: false }));
    }
    return this.db.prepare('SELECT * FROM portal_tickets WHERE teacher_id = ? AND parent_id IS NULL ORDER BY created_at DESC')
      .all(actor.teacherId)
      .map((row) => this.shape(row, { withParticipants: false, withMissions: false }));
  }

  listForTeacher(teacherId) {
    return this.listForActor(teacherId);
  }

  detailForTeacher(teacherIdOrActor, code) {
    const row = this.findForActor(code, teacherIdOrActor);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    return this.shape(row);
  }

  /** Ubah data peserta (dan tambah/kurangi peserta bila pesanan masih menunggu pembayaran). */
  updateParticipants(actorOrId, code, list) {
    const actor = normalizeActor(actorOrId);
    const row = this.findForActor(code, actor);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    const view = this.shape(row, { withParticipants: false, withMissions: false, withPhotos: false });
    if (!view.canEditParticipants) throw fail('Data pemegang tiket ini sudah tidak bisa diubah.', 409);
    const current = this.participants(row.id);
    const cleaned = actor.kind === 'parent'
      ? this.validateLinkedChildrenForParent(actor.parentId, cleanParticipants(list))
      : this.validateLinkedChildrenForTeacher(actor.teacherId, cleanParticipants(list));

    const sameCount = cleaned.length === current.length;
    if (!sameCount && !view.canChangeCount) {
      throw fail(`Tiket ini berisi ${current.length} pemegang tiket. Jumlah dan jenis tiket tidak bisa diubah setelah bukti transfer dikirim atau pesanan memiliki add-on.`, 409);
    }

    const venue = venueModel.findVenueById(row.venue_id);
    const typeMap = new Map(this.listTypes(row.venue_id, { activeOnly: true }).map((t) => [Number(t.id), t]));
    const allTypes = new Map(this.listTypes(row.venue_id, { activeOnly: false }).map((t) => [Number(t.id), t]));

    let merged;
    let nextTotal = row.total;
    let nextTitle = row.title;

    if (sameCount) {
      merged = cleaned.map((p, i) => ({
        ...p,
        ticketTypeId: current[i].ticketTypeId,
        ticketTypeName: current[i].ticketTypeName,
        price: current[i].price,
        inPackage: current[i].inPackage,
        qrToken: current[i].qrToken,
        checkedInAt: current[i].checkedInAt,
        checkedInBy: current[i].checkedInBy,
      }));
    } else {
      const pkg = row.package_id ? this.publicPackages(row.venue_id, { buyer: 'user_guru' }).find((p) => Number(p.id) === Number(row.package_id)) : null;
      const packageQty = Number(row.package_qty || 1);
      const slots = new Map(pkg ? pkg.items.map((it) => [Number(it.ticketTypeId), { qty: it.qty * packageQty, price: it.price, name: it.name }]) : []);
      const used = new Map();
      let extraCount = 0;

      merged = cleaned.map((p, i) => {
        const old = current[i];
        const chosenTypeId = Number(p.ticketTypeId || (old && old.ticketTypeId));
        const type = typeMap.get(chosenTypeId) || allTypes.get(chosenTypeId);
        if (!type) throw fail(`Peserta ${i + 1}: pilih jenis tiket yang valid.`);
        const slot = slots.get(Number(type.id));
        const n = used.get(Number(type.id)) || 0;
        used.set(Number(type.id), n + 1);
        const inPackage = Boolean(slot && n < slot.qty);
        if (!inPackage) extraCount += 1;
        return {
          ...p,
          ticketTypeId: type.id,
          ticketTypeName: type.name,
          price: inPackage ? slot.price : type.price,
          inPackage,
          qrToken: (old && old.qrToken) || null,
          checkedInAt: null,
          checkedInBy: null,
        };
      });
      if (pkg) {
        slots.forEach((slot, typeId) => {
          const got = used.get(typeId) || 0;
          if (got < slot.qty) throw fail(`${pkg.name} memerlukan minimal ${slot.qty} tiket ${slot.name}.`);
        });
      }
      nextTotal = merged.reduce((sum, p) => sum + Number(p.price || 0), 0);
      const counts = new Map();
      merged.forEach((p) => counts.set(p.ticketTypeName, (counts.get(p.ticketTypeName) || 0) + 1));
      const pkgLabel = pkg ? `${/^paket\s/i.test(pkg.name) ? '' : 'Paket '}${pkg.name}${packageQty > 1 ? ` x${packageQty}` : ''}` : '';
      const summary = pkg
        ? `${pkgLabel}${extraCount ? ` + ${extraCount} tiket tambahan` : ''}`
        : [...counts.entries()].map(([name, n]) => `${n} ${name}`).join(', ');
      nextTitle = `${summary} - ${venue ? venue.name : ''}`;
    }

    const linkedChildIds = [...new Set(merged.map((p) => p.childId).filter(Boolean))];
    const tx = this.db.transaction(() => {
      if (!sameCount && row.session_id) {
        const session = venueModel.findSession(row.session_id, row.venue_id);
        if (!session) throw fail('Sesi tidak ditemukan.', 404);
        const othersBooked = Math.max(0, venueModel.bookedForSession(session.id) - current.length);
        const avail = Math.max(0, Number(session.quota) - othersBooked);
        if (merged.length > avail) {
          throw fail(`Sisa kuota sesi ini hanya cukup untuk ${avail} orang.`, 409);
        }
      }
      this.replaceParticipants(row.id, merged);
      this.db.prepare(`
        UPDATE portal_tickets
        SET child_ids_json = ?, participant_count = ?, total = ?, title = ?,
            status = CASE WHEN status = 'paid' AND ? = 0 THEN 'paid' ELSE status END,
            updated_at = ?
        WHERE id = ?
      `).run(
        linkedChildIds.length ? JSON.stringify(linkedChildIds) : null,
        merged.length,
        nextTotal,
        nextTitle,
        nextTotal,
        nowIso(),
        row.id
      );
    });
    tx.immediate();
    return this.shape(this.findById(row.id));
  }

  submitProof(actorOrId, code, data = {}) {
    const actor = normalizeActor(actorOrId);
    const row = this.findForActor(code, actor);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    if (approvalOf(row) !== 'approved') {
      throw fail('Pembayaran dibuka setelah pengelola wisata menyetujui surat permohonan Anda.', 409);
    }
    const ticketNeedsPay = ['pending_payment', 'rejected'].includes(row.status) && row.total > 0;
    const addon = this.addonOrderRow(row);
    const addonNeedsPay = Boolean(addon) && ['pending', 'rejected'].includes(addon.status) && row.status !== 'cancelled';
    if (!ticketNeedsPay && !addonNeedsPay) throw fail('Pesanan ini tidak sedang menunggu pembayaran atau sudah diverifikasi.', 409);
    // Bukti transfer cukup berupa foto. Nama pengirim & tanggal diisi otomatis bila kosong.
    const senderName = cleanText(data.senderName, 120) || cleanText(row.buyer_name, 120) || 'Pemesan';
    const reference = cleanText(data.proofReference, 120);
    const rawDate = cleanText(data.transferDate, 10);
    const transferDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const proofImage = data.proofImage ? String(data.proofImage) : null;
    if (!proofImage) throw fail('Unggah foto bukti transfer.');
    if (proofImage) {
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(proofImage)) throw fail('Format foto bukti transfer harus JPG, PNG, atau WEBP.');
      if (proofImage.length > 2600000) throw fail('Ukuran gambar bukti transfer terlalu besar (maks. 2 MB).');
    }
    const addonOwner = actor.kind === 'parent' ? { buyerKey: actor.buyerKey } : actor.teacherId;
    const tx = this.db.transaction(() => {
      const fresh = this.findById(row.id);
      if (ticketNeedsPay && ['pending_payment', 'rejected'].includes(fresh.status)) {
        this.db.prepare(`
          UPDATE portal_tickets
          SET sender_name = ?, proof_reference = ?, transfer_date = ?, proof_note = ?,
              proof_image = COALESCE(?, proof_image),
              status = 'waiting_verification', rejection_reason = NULL, updated_at = ?
          WHERE id = ?
        `).run(senderName, reference || null, transferDate, cleanText(data.proofNote, 300) || null, proofImage, nowIso(), row.id);
      }
      if (addonNeedsPay) {
        storeModel().confirmMerchandiseOrder(addon.id, addonOwner, {
          proofReference: reference || `EDUVENTURE ${row.ticket_code}`,
          senderAccountName: senderName,
          transferDate,
          proofNote: `Dibayar bersama tiket Eduventure ${row.ticket_code}`,
          proofImage: proofImage || undefined,
        });
      }
    });
    tx.immediate();
    return this.shape(this.findById(row.id));
  }

  cancel(actorOrId, code) {
    const actor = normalizeActor(actorOrId);
    const row = this.findForActor(code, actor);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    if (!['pending_payment', 'rejected'].includes(row.status)) {
      throw fail('Tiket yang sudah dikirim buktinya atau lunas tidak bisa dibatalkan sendiri. Hubungi pengelola wisata.', 409);
    }
    const addonOwner = actor.kind === 'parent' ? { buyerKey: actor.buyerKey } : actor.teacherId;
    this.db.transaction(() => {
      this.db.prepare("UPDATE portal_tickets SET status = 'cancelled', updated_at = ? WHERE id = ?").run(nowIso(), row.id);
      // Add-on yang belum dibayar ikut dibatalkan (stok dikembalikan).
      const addon = this.addonOrderRow(row);
      if (addon && ['pending', 'rejected'].includes(addon.status)) storeModel().cancelMerchandiseOrder(addon.id, addonOwner);
    })();
    return this.shape(this.findById(row.id));
  }

  // ======================================================================
  // PHOTOBOOTH
  // ======================================================================
  addPhoto(actorOrId, code, image) {
    const row = this.findForActor(code, actorOrId);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    const venue = venueModel.findVenueById(row.venue_id);
    if (!venue || !venue.has_photobooth) throw fail('Wisata ini tidak menyediakan photobooth.', 409);
    if (!['paid', 'visited'].includes(row.status)) throw fail('Photobooth bisa dipakai setelah tiket lunas.', 409);
    const value = String(image || '');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) throw fail('Foto tidak valid.');
    if (value.length > 2500000) throw fail('Ukuran foto terlalu besar.');
    if (this.photoRows(row.id).length >= MAX_PHOTOS) throw fail(`Maksimal ${MAX_PHOTOS} foto per tiket. Hapus foto lama dulu.`, 409);
    this.db.prepare('INSERT INTO portal_ticket_photos (ticket_id, image, created_at) VALUES (?, ?, ?)')
      .run(row.id, value, nowIso());
    return this.shape(this.findById(row.id));
  }

  deletePhoto(actorOrId, code, photoId) {
    const row = this.findForActor(code, actorOrId);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    const changed = this.db.prepare('DELETE FROM portal_ticket_photos WHERE id = ? AND ticket_id = ?').run(photoId, row.id).changes;
    if (!changed) throw fail('Foto tidak ditemukan.', 404);
    return this.shape(this.findById(row.id));
  }

  /** Foto milik pemesan (User atau Keluarga) untuk ditampilkan. */
  photoForTeacher(actorOrId, photoId) {
    const actor = normalizeActor(actorOrId);
    if (actor.kind === 'parent') {
      return this.db.prepare(`
        SELECT p.image FROM portal_ticket_photos p
        JOIN portal_tickets t ON t.id = p.ticket_id
        WHERE p.id = ? AND t.parent_id = ?
      `).get(photoId, actor.parentId) || null;
    }
    return this.db.prepare(`
      SELECT p.image FROM portal_ticket_photos p
      JOIN portal_tickets t ON t.id = p.ticket_id
      WHERE p.id = ? AND t.teacher_id = ?
    `).get(photoId, actor.teacherId) || null;
  }

  photoForVenue(venueId, photoId) {
    return this.db.prepare(`
      SELECT p.image FROM portal_ticket_photos p
      JOIN portal_tickets t ON t.id = p.ticket_id
      WHERE p.id = ? AND t.venue_id = ?
    `).get(photoId, venueId) || null;
  }

  // ======================================================================
  // E-TIKET PER PENGUNJUNG (QR)
  // ======================================================================
  findParticipantByToken(token) {
    const clean = String(token || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (clean.length < 8) return null;
    return this.db.prepare('SELECT * FROM portal_ticket_participants WHERE qr_token = ?').get(clean) || null;
  }

  findByTicketCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!/^TK-[0-9A-Z-]+$/.test(clean)) return null;
    return this.db.prepare('SELECT * FROM portal_tickets WHERE ticket_code = ?').get(clean) || null;
  }

  /** Tampilan satu e-tiket (tanpa data sensitif pemesan). */
  eticketView(p, ticket) {
    const venue = venueModel.findVenueById(ticket.venue_id) || {};
    const valid = ['paid', 'visited'].includes(ticket.status);
    const today = venueModel.todayJakarta();
    const all = this.db.prepare('SELECT id, sort_order FROM portal_ticket_participants WHERE ticket_id = ? ORDER BY sort_order, id').all(ticket.id);
    return {
      token: p.qr_token,
      ticketCode: ticket.ticket_code,
      holderNo: all.findIndex((x) => x.id === p.id) + 1,
      holderCount: all.length,
      fullName: p.full_name,
      gender: p.gender,
      genderLabel: p.gender === 'L' ? 'Laki-laki' : 'Perempuan',
      age: p.age,
      ticketTypeName: p.ticket_type_name || 'Tiket',
      inPackage: Boolean(p.in_package),
      packageName: ticket.package_name || '',
      venue: {
        code: venue.code,
        name: venue.name || '',
        city: venue.city || '',
        address: venue.address || '',
        coverUrl: venueModel.coverUrl(venue),
      },
      visitDate: ticket.visit_date,
      startTime: ticket.start_time,
      endTime: ticket.end_time,
      status: ticket.status,
      valid,
      validLabel: valid
        ? (p.checked_in_at ? 'Sudah masuk' : (String(ticket.visit_date) < today ? 'Kedaluwarsa' : 'Berlaku'))
        : (ticket.status === 'cancelled' ? 'Dibatalkan' : 'Belum lunas'),
      expired: valid && !p.checked_in_at && String(ticket.visit_date) < today,
      checkedInAt: p.checked_in_at || null,
    };
  }

  /** E-tiket publik dari kode QR (dibuka pengunjung atau petugas). */
  publicEticket(token) {
    // QR per anak sudah dihapus.
    throw fail('QR per anak sudah tidak berlaku. Gunakan E-Tiket PIC milik pemesan rombongan.', 410);
    // eslint-disable-next-line no-unreachable
    const p = this.findParticipantByToken(token);
    if (!p) throw fail('E-tiket tidak ditemukan. Periksa kembali kode atau QR-nya.', 404);
    const ticket = this.findById(p.ticket_id);
    if (!ticket) throw fail('E-tiket tidak ditemukan.', 404);
    if (!['paid', 'visited'].includes(ticket.status)) {
      throw fail('E-tiket belum aktif. Pembayaran harus di-ACC oleh Admin Kidversa terlebih dahulu.', 403);
    }
    return this.eticketView(p, ticket);
  }

  /** Semua e-tiket milik satu pesanan (khusus Guru PIC, terbuka setelah pembayaran di-ACC Admin Kidversa). */
  eticketsForTeacher(actorOrId, code) {
    if (actorOrId && actorOrId.kind === 'parent') {
      throw fail('E-tiket hanya tersedia untuk Guru PIC sekolah.', 403);
    }
    const ticket = this.findForActor(code, actorOrId);
    if (!ticket) throw fail('Tiket tidak ditemukan.', 404);
    const unlocked = ['paid', 'visited'].includes(ticket.status);
    if (!unlocked) {
      return {
        locked: true,
        message: 'Menunggu ACC pembayaran oleh Admin Kidversa sebelum E-Tiket PIC terbit.',
        ticket: this.shape(ticket, { withMissions: false, withPhotos: false }),
        etickets: [],
      };
    }
    const rows = this.db.prepare('SELECT * FROM portal_ticket_participants WHERE ticket_id = ? ORDER BY sort_order, id').all(ticket.id);
    return {
      locked: false,
      ticket: this.shape(ticket, { withMissions: false, withPhotos: false }),
      etickets: rows.map((p) => this.eticketView(p, ticket)),
    };
  }

  /**
   * Petugas loket atau fasilitator wisata memindai QR:
   *   1) QR Tiket PIC (`TK-...`): menampilkan daftar seluruh pengunjung di bawah
   *      PIC tersebut untuk check-in & pencetakan QR pas anak (8x10 cm thermal).
   *   2) QR Pas Anak (`qr_token` 10 karakter): menandai anak masuk (Cap Program)
   *      atau mengidentifikasi anak agar fasilitator langsung menstempel badge misi.
   * QR yang sudah dipakai, beda tanggal, atau di luar jam sesinya selalu ditolak.
   */
  recordScanLog({ venueId, ticketId, participantId = null, action, token = '', actorName = 'Petugas wisata', actorRole = 'owner', reason = '' }) {
    this.db.prepare(`
      INSERT INTO portal_ticket_scan_logs (venue_id, ticket_id, participant_id, action, token, actor_name, actor_role, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      venueId,
      ticketId,
      participantId || null,
      action,
      cleanText(token, 80) || null,
      cleanText(actorName, 120) || 'Petugas wisata',
      cleanText(actorRole, 40) || 'owner',
      cleanText(reason, 300) || null,
      nowIso()
    );
  }

  /**
   * Aturan pintu masuk (tidak bisa di-override):
   *  - QR hanya berlaku satu kali (tiket yang sudah tercatat masuk ditolak),
   *  - hanya pada tanggal kunjungan di tiket,
   *  - hanya pada jam sesinya (dibuka 60 menit sebelum mulai, ditutup saat sesi selesai).
   */
  assertEntryAllowed(ticket, { label = 'Tiket ini', attach = null, checkUsed = true } = {}) {
    const raise = (message, code) => {
      const err = fail(message, 409);
      err.code = code;
      if (attach) attach(err);
      throw err;
    };
    if (checkUsed && ticket.status === 'visited') {
      const at = ticket.visited_at ? ` pada ${wibStamp(ticket.visited_at)}` : '';
      raise(`${label} sudah dipakai masuk${at}. Satu QR hanya berlaku satu kali.`, 'ALREADY_USED');
    }
    const today = venueModel.todayJakarta();
    if (String(ticket.visit_date) !== today) {
      raise(String(ticket.visit_date) < today
        ? `${label} untuk tanggal ${ticket.visit_date} (sudah lewat). Tidak bisa dipakai hari ini.`
        : `${label} untuk tanggal ${ticket.visit_date}, bukan hari ini.`, 'WRONG_DATE');
    }
    const start = toMinutes(ticket.start_time);
    const end = toMinutes(ticket.end_time);
    const now = toMinutes(venueModel.nowTimeJakarta());
    const slot = `${String(ticket.start_time || '').slice(0, 5)}${ticket.end_time ? ` - ${String(ticket.end_time).slice(0, 5)}` : ''}`;
    if (start !== null && now < start - ENTRY_EARLY_MINUTES) {
      raise(`${label} untuk sesi ${slot} WIB. Pintu masuk sesi ini baru dibuka pukul ${String(Math.floor((start - ENTRY_EARLY_MINUTES) / 60)).padStart(2, '0')}:${String((start - ENTRY_EARLY_MINUTES) % 60).padStart(2, '0')}.`, 'WRONG_SESSION');
    }
    if (end !== null && now > end) {
      raise(`${label} untuk sesi ${slot} WIB yang sudah berakhir. Tidak bisa dipakai di sesi lain.`, 'WRONG_SESSION');
    }
  }

  scanEticket(venueId, token, { by = 'Petugas wisata', actorRole = 'owner', force = false, forceReason = '', checkinAll = false, participantIds = null } = {}) {
    const picTicket = this.findByTicketCode(token);
    if (picTicket) {
      if (Number(picTicket.venue_id) !== Number(venueId)) {
        const other = venueModel.findVenueById(picTicket.venue_id);
        const err = fail(`Tiket PIC ini untuk wisata lain${other ? ` (${other.name})` : ''}.`, 409);
        err.code = 'WRONG_VENUE';
        throw err;
      }
      if (picTicket.status === 'cancelled') {
        const err = fail('Tiket PIC ini sudah dibatalkan.', 409);
        err.code = 'TICKET_CANCELLED';
        err.ticket = this.shape(picTicket, { audience: 'venue', withMissions: false, withPhotos: false });
        throw err;
      }
      if (!['paid', 'visited'].includes(picTicket.status)) {
        const err = fail('Tiket PIC ini belum lunas. Pembayaran harus diverifikasi Admin Kidversa terlebih dahulu.', 409);
        err.code = 'NOT_PAID';
        err.ticket = this.shape(picTicket, { audience: 'venue', withMissions: false, withPhotos: false });
        throw err;
      }
      this.assertEntryAllowed(picTicket, {
        label: `Tiket PIC ${picTicket.ticket_code}`,
        attach: (err) => { err.ticket = this.shape(picTicket, { audience: 'venue', withMissions: false, withPhotos: false }); },
      });
      if (checkinAll) {
        const ts = nowIso();
        this.db.transaction(() => {
          if (checkinAll) {
            // Petugas boleh memilih siapa saja yang benar-benar hadir; kosong = semua.
            const chosen = Array.isArray(participantIds) && participantIds.length
              ? new Set(participantIds.map(Number))
              : null;
            const rows = this.db.prepare('SELECT id FROM portal_ticket_participants WHERE ticket_id = ?').all(picTicket.id);
            const mark = this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = COALESCE(checked_in_at, ?), checked_in_by = COALESCE(checked_in_by, ?) WHERE id = ?');
            const picked = rows.filter((r) => !chosen || chosen.has(Number(r.id)));
            if (!picked.length) throw fail('Pilih minimal satu peserta yang hadir.');
            picked.forEach((r) => mark.run(ts, by, r.id));
            this.db.prepare("UPDATE portal_tickets SET status = 'visited', visited_at = COALESCE(visited_at, ?), updated_at = ? WHERE id = ?")
              .run(ts, ts, picTicket.id);
          }
          if (force) {
            this.recordScanLog({
              venueId,
              ticketId: picTicket.id,
              action: checkinAll ? 'force_pic_checkin_all' : 'force_pic_scan',
              token: picTicket.ticket_code,
              actorName: by,
              actorRole,
              reason: forceReason,
            });
          } else if (checkinAll) {
            this.recordScanLog({
              venueId,
              ticketId: picTicket.id,
              action: 'pic_checkin_all',
              token: picTicket.ticket_code,
              actorName: by,
              actorRole,
              reason: 'Konfirmasi check-in rombongan oleh petugas loket',
            });
          }
        })();
      }
      const shaped = this.shape(this.findById(picTicket.id), { audience: 'venue' });
      const totalCount = (shaped.participants || []).length;
      const checkedCount = (shaped.participants || []).filter((x) => x.checkedInAt).length;
      return {
        mode: 'pic',
        result: picTicket.status === 'visited' ? 'already' : 'ok',
        message: `Tiket PIC ${shaped.ticketCode} (${shaped.institutionName || shaped.buyerName}) terverifikasi — ${totalCount} peserta (${checkedCount} sudah check-in).`,
        ticket: shaped,
      };
    }

    // QR per anak sudah dihapus: hanya QR E-Tiket PIC yang berlaku.
    if (this.findParticipantByToken(token)) {
      const err = fail('QR per anak sudah tidak berlaku. Pindai QR E-Tiket PIC milik pemesan rombongan.', 410);
      err.code = 'CHILD_QR_RETIRED';
      throw err;
    }
    const err = fail('QR tidak ditemukan. Pindai QR E-Tiket PIC atau ketik kode pemesanannya.', 404);
    err.code = 'QR_NOT_FOUND';
    throw err;
  }

  // ======================================================================
  // EDUVENTURE JOURNEY DIGITAL USER
  // ======================================================================
  passportForTeacher(teacher) {
    const rows = this.db.prepare(`
      SELECT * FROM portal_tickets WHERE teacher_id = ? AND status IN ('visited', 'paid', 'waiting_verification', 'pending_payment')
      ORDER BY visit_date ASC, id ASC
    `).all(teacher.id);
    const visited = rows.filter((r) => r.status === 'visited');
    const upcoming = rows.filter((r) => r.status !== 'visited' && String(r.visit_date) >= venueModel.todayJakarta());

    const perVenue = new Map();
    const journeys = visited.map((row, index) => {
      const venue = venueModel.findVenueById(row.venue_id) || {};
      const count = (perVenue.get(row.venue_id) || 0) + 1;
      perVenue.set(row.venue_id, count);
      const missions = this.missionView(row);
      return {
        key: row.ticket_code,
        no: index + 1,
        source: 'ticket',
        sourceLabel: 'Tiket wisata',
        venueName: venue.name || row.title,
        city: venue.city || '',
        visitDate: row.visit_date,
        stampColor: STAMP_COLORS[hash(venue.code || row.venue_id) % STAMP_COLORS.length],
        visitNo: count,
        venueVisits: 0,
        missions,
        missionsDone: missions.filter((m) => m.done).length,
        photos: this.photoRows(row.id).map((p) => `/api/v1/tickets/photos/${p.id}`),
      };
    });
    journeys.forEach((j) => {
      j.venueVisits = journeys.filter((x) => x.venueName === j.venueName).length;
    });

    const destinations = [];
    journeys.forEach((j) => {
      let d = destinations.find((x) => x.venueName === j.venueName);
      if (!d) {
        d = { firstKey: j.key, venueName: j.venueName, city: j.city, color: j.stampColor, dates: [], visits: 0 };
        destinations.push(d);
      }
      d.dates.push(j.visitDate);
      d.visits += 1;
    });

    const stars = journeys.reduce((sum, j) => sum + j.missionsDone, 0);
    const trips = journeys.length;
    const rank = trips >= 10 ? 'Penjelajah Utama' : trips >= 5 ? 'Penjelajah' : trips >= 1 ? 'Petualang' : 'Calon Petualang';
    const name = teacher.name || 'Pengguna Kidversa';
    return {
      holder: {
        name,
        firstName: String(name).split(/\s+/)[0],
        photo: null,
        schoolName: teacher.city ? `Pengikut Kidversa · ${teacher.city}` : 'Pengikut Kidversa',
        className: '',
        jenjang: 'Umum',
        rank,
        passportNumber: `KVU${String(teacher.id).padStart(6, '0')}`,
        adventureId: `USR-${String(teacher.id).padStart(5, '0')}`,
        issuedAt: teacher.created_at,
        coverTone: 'plum',
      },
      stats: {
        trips,
        destinations: destinations.length,
        cities: new Set(journeys.map((j) => j.city).filter(Boolean)).size,
        stars,
      },
      destinations,
      journeys,
      schoolVisits: [],
      upcoming: upcoming.map((row) => {
        const venue = venueModel.findVenueById(row.venue_id) || {};
        return { venueName: venue.name || row.title, city: venue.city || '', visitDate: row.visit_date, confirmed: row.status === 'paid' };
      }),
    };
  }

  // ======================================================================
  // PENGELOLA WISATA
  // ======================================================================
  // ======================================================================
  // PERSETUJUAN PENGELOLA (surat permohonan -> ACC -> pembayaran)
  // ======================================================================
  requestApproval(actorOrId, code, { hasSignature = false } = {}) {
    const row = this.findForActor(code, normalizeActor(actorOrId));
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    if (row.status !== 'pending_payment' || approvalOf(row) !== 'draft') {
      throw fail('Surat untuk pesanan ini sudah dikirim.', 409);
    }
    if (!hasSignature) {
      throw fail('Surat permohonan belum bertanda tangan. Isi nama dan tanda tangan kepala sekolah / ketua dulu.', 400);
    }
    const ts = nowIso();
    this.db.prepare(`
      UPDATE portal_tickets SET approval_status = 'pending', approval_requested_at = ?, approval_note = NULL, updated_at = ? WHERE id = ?
    `).run(ts, ts, row.id);
    return this.findById(row.id);
  }

  venueDecide(ticketId, venueId, approve, reason = '') {
    const row = this.findById(ticketId);
    if (!row || Number(row.venue_id) !== Number(venueId)) throw fail('Tiket tidak ditemukan.', 404);
    if (approvalOf(row) !== 'pending' || row.status !== 'pending_payment') {
      throw fail('Permintaan ini sudah diproses.', 409);
    }
    const ts = nowIso();
    if (approve) {
      this.db.prepare(`
        UPDATE portal_tickets SET approval_status = 'approved', approved_at = ?, approval_note = NULL, updated_at = ? WHERE id = ?
      `).run(ts, ts, row.id);
    } else {
      const why = cleanText(reason, 300);
      if (why.length < 3) throw fail('Tuliskan alasan singkat agar sekolah bisa memilih jadwal lain.');
      this.db.transaction(() => {
        this.db.prepare(`
          UPDATE portal_tickets SET approval_status = 'declined', approval_note = ?, status = 'cancelled', updated_at = ? WHERE id = ?
        `).run(why, ts, row.id);
        const addon = this.addonOrderRow(row);
        if (addon && ['pending', 'rejected'].includes(addon.status)) storeModel().cancelMerchandiseOrder(addon.id, row.teacher_id);
      })();
    }
    return this.findById(row.id);
  }

  /** Permintaan kunjungan yang menunggu keputusan pengelola. */
  listRequestsForVenue(venueId) {
    return this.db.prepare(`
      SELECT * FROM portal_tickets WHERE venue_id = ? AND approval_status = 'pending' AND status = 'pending_payment'
      ORDER BY visit_date ASC, start_time ASC, id ASC
    `).all(venueId).map((row) => this.shape(row, { audience: 'venue', withMissions: false, withPhotos: false }));
  }

  listForVenue(venueId, { from = null } = {}) {
    const params = [venueId];
    let where = 'venue_id = ?';
    if (from) { where += ' AND visit_date >= ?'; params.push(from); }
    return this.db.prepare(`SELECT * FROM portal_tickets WHERE ${where} ORDER BY visit_date ASC, start_time ASC, id ASC`)
      .all(...params)
      .map((row) => this.shape(row, { audience: 'venue' }));
  }

  venueCounts(venueId) {
    const row = this.db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'waiting_verification' AND payee = 'venue' THEN 1 ELSE 0 END) AS verify,
        SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS ready,
        SUM(CASE WHEN status IN ('paid', 'visited') THEN participant_count ELSE 0 END) AS people
      FROM portal_tickets WHERE venue_id = ?
    `).get(venueId) || {};
    return { needVerification: Number(row.verify) || 0, readyToVisit: Number(row.ready) || 0, people: Number(row.people) || 0 };
  }

  venueAction(ticketId, venueId, action, { reason = '', by = 'Pengelola wisata', indicatorId = null, done = true, participantId = null, entries = null, participantIds = null } = {}) {
    const row = this.findById(ticketId);
    if (!row || Number(row.venue_id) !== Number(venueId)) throw fail('Tiket tidak ditemukan.', 404);
    const ts = nowIso();
    const shaped = () => this.shape(this.findById(row.id), { audience: 'venue' });
    // ---- Penilaian hanya terbuka setelah rombongan tercatat masuk (scan E-Tiket PIC) ----
    const NEEDS_ARRIVAL = ['recap', 'post_award', 'mission'];
    if (NEEDS_ARRIVAL.includes(action) && row.status !== 'visited') {
      const err = fail('Rombongan belum datang. Penilaian baru bisa diisi setelah E-Tiket PIC dipindai di pintu masuk.', 409);
      err.code = 'NOT_ARRIVED';
      throw err;
    }
    // Tanda hadir manual tetap mengikuti tanggal & jam sesi, sama seperti scan.
    if (['checkin', 'participant_checkin'].includes(action) && row.status !== 'visited') {
      this.assertEntryAllowed(row, { label: 'Tiket ini', checkUsed: false });
    }
    // ---- Rekap penilaian akhir acara: kehadiran + wahana tuntas seluruh rombongan sekaligus ----
    if (action === 'recap') {
      if (!['paid', 'visited'].includes(row.status)) throw fail('Tiket belum lunas. Rekap belum bisa disimpan.', 409);
      if (!Array.isArray(entries) || !entries.length) throw fail('Belum ada data rekap peserta.');
      const missionIds = new Set(this.missionsForVenue(venueId).map((m) => Number(m.id)));
      const people = this.db.prepare('SELECT * FROM portal_ticket_participants WHERE ticket_id = ?').all(row.id);
      const byId = new Map(people.map((p) => [Number(p.id), p]));
      this.db.transaction(() => {
        const ins = this.db.prepare(`
          INSERT OR IGNORE INTO portal_ticket_participant_stamps (participant_id, indicator_id, stamped_by, stamped_at)
          VALUES (?, ?, ?, ?)
        `);
        entries.forEach((e) => {
          const p = byId.get(Number(e && e.participantId));
          if (!p) return;
          if (e.present) {
            this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = COALESCE(checked_in_at, ?), checked_in_by = COALESCE(checked_in_by, ?) WHERE id = ?')
              .run(ts, by, p.id);
            const wanted = new Set((Array.isArray(e.missionIds) ? e.missionIds : []).map(Number).filter((id) => missionIds.has(id)));
            const have = this.db.prepare('SELECT indicator_id FROM portal_ticket_participant_stamps WHERE participant_id = ?').all(p.id)
              .map((x) => Number(x.indicator_id));
            have.filter((id) => !wanted.has(id)).forEach((id) => {
              this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ? AND indicator_id = ?').run(p.id, id);
            });
            wanted.forEach((id) => ins.run(p.id, id, by, ts));
          } else {
            this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = NULL, checked_in_by = NULL WHERE id = ?').run(p.id);
            this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ?').run(p.id);
          }
        });
        const present = this.db.prepare('SELECT COUNT(*) AS n FROM portal_ticket_participants WHERE ticket_id = ? AND checked_in_at IS NOT NULL').get(row.id).n;
        if (present) {
          this.db.prepare("UPDATE portal_tickets SET status = 'visited', visited_at = COALESCE(visited_at, ?), updated_at = ? WHERE id = ?").run(ts, ts, row.id);
        } else {
          this.db.prepare("UPDATE portal_tickets SET status = 'paid', visited_at = NULL, updated_at = ? WHERE id = ?").run(ts, row.id);
        }
      })();
      return shaped();
    }
    // ---- Badge dari fasilitator di satu pos (wahana) ----------------------
    // Hanya mengubah badge wahana itu; badge pos lain milik fasilitator lain tetap.
    if (action === 'post_award') {
      if (!['paid', 'visited'].includes(row.status)) throw fail('Tiket belum lunas. Badge belum bisa diberikan.', 409);
      const mission = this.missionsForVenue(venueId).find((m) => Number(m.id) === Number(indicatorId));
      if (!mission) throw fail('Wahana / misi tidak ditemukan.', 404);
      const people = this.db.prepare('SELECT * FROM portal_ticket_participants WHERE ticket_id = ?').all(row.id);
      const wanted = new Set((Array.isArray(participantIds) ? participantIds : []).map(Number));
      this.db.transaction(() => {
        const ins = this.db.prepare(`
          INSERT OR IGNORE INTO portal_ticket_participant_stamps (participant_id, indicator_id, stamped_by, stamped_at)
          VALUES (?, ?, ?, ?)
        `);
        const del = this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ? AND indicator_id = ?');
        people.forEach((p) => {
          if (wanted.has(Number(p.id))) {
            if (!p.checked_in_at) throw fail(`${p.full_name} belum tercatat masuk, jadi belum bisa menerima badge.`, 409);
            ins.run(p.id, mission.id, by, ts);
          } else {
            del.run(p.id, mission.id);
          }
        });
        this.db.prepare('UPDATE portal_tickets SET updated_at = ? WHERE id = ?').run(ts, row.id);
      })();
      return shaped();
    }
    // ---- Lembar Eduventure: cap program & badge misi per peserta -------
    const pid = parseInt(participantId, 10);
    const participant = Number.isFinite(pid)
      ? this.db.prepare('SELECT * FROM portal_ticket_participants WHERE id = ? AND ticket_id = ?').get(pid, row.id)
      : null;
    if (Number.isFinite(pid) && !participant) throw fail('Peserta tidak ditemukan pada tiket ini.', 404);
    if (action === 'participant_checkin') {
      if (!participant) throw fail('Pilih peserta.');
      if (!['paid', 'visited'].includes(row.status)) throw fail('Tiket belum lunas. Cap program belum bisa distempel.', 409);
      this.db.transaction(() => {
        this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = COALESCE(checked_in_at, ?), checked_in_by = COALESCE(checked_in_by, ?) WHERE id = ?')
          .run(ts, by, participant.id);
        this.db.prepare("UPDATE portal_tickets SET status = 'visited', visited_at = COALESCE(visited_at, ?), updated_at = ? WHERE id = ?")
          .run(ts, ts, row.id);
      })();
      return shaped();
    }
    if (action === 'participant_undo_checkin') {
      if (!participant) throw fail('Pilih peserta.');
      this.db.transaction(() => {
        this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = NULL, checked_in_by = NULL WHERE id = ?').run(participant.id);
        this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ?').run(participant.id);
        const left = this.db.prepare('SELECT COUNT(*) AS n FROM portal_ticket_participants WHERE ticket_id = ? AND checked_in_at IS NOT NULL').get(row.id).n;
        if (!left && row.status === 'visited') {
          this.db.prepare("UPDATE portal_tickets SET status = 'paid', visited_at = NULL, updated_at = ? WHERE id = ?").run(ts, row.id);
        }
      })();
      return shaped();
    }
    if (action === 'mission' && participant) {
      if (!participant.checked_in_at) throw fail(`Stempel cap program ${participant.full_name} dulu (tandai datang), baru badge misinya.`, 409);
      const mission = this.missionsForVenue(venueId).find((m) => Number(m.id) === Number(indicatorId));
      if (!mission) throw fail('Misi tidak ditemukan.', 404);
      if (done) {
        this.db.prepare(`
          INSERT OR IGNORE INTO portal_ticket_participant_stamps (participant_id, indicator_id, stamped_by, stamped_at)
          VALUES (?, ?, ?, ?)
        `).run(participant.id, mission.id, by, ts);
      } else {
        this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ? AND indicator_id = ?').run(participant.id, mission.id);
        // Cap lama per pesanan ikut dilepas agar badge benar-benar hilang.
        this.db.prepare('DELETE FROM portal_ticket_mission_stamps WHERE ticket_id = ? AND indicator_id = ?').run(row.id, mission.id);
      }
      this.db.prepare('UPDATE portal_tickets SET updated_at = ? WHERE id = ?').run(ts, row.id);
      return shaped();
    }
    if (action === 'verify' || action === 'reject') {
      throw fail('Tempat wisata tidak mengelola pembayaran. Verifikasi transfer dilakukan oleh Admin Kidversa.', 403);
    }
    if (action === 'checkin') {
      if (!['paid', 'visited'].includes(row.status)) throw fail('Tiket belum lunas. Pengunjung belum bisa ditandai datang.', 409);
      this.db.prepare("UPDATE portal_tickets SET status = 'visited', visited_at = COALESCE(visited_at, ?), updated_at = ? WHERE id = ?")
        .run(ts, ts, row.id);
      this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = COALESCE(checked_in_at, ?), checked_in_by = COALESCE(checked_in_by, ?) WHERE ticket_id = ?')
        .run(ts, by, row.id);
      return shaped();
    }
    if (action === 'undo_checkin') {
      if (row.status !== 'visited') throw fail('Tiket ini belum ditandai datang.', 409);
      this.db.prepare("UPDATE portal_tickets SET status = 'paid', visited_at = NULL, updated_at = ? WHERE id = ?").run(ts, row.id);
      this.db.prepare('UPDATE portal_ticket_participants SET checked_in_at = NULL, checked_in_by = NULL WHERE ticket_id = ?').run(row.id);
      this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id IN (SELECT id FROM portal_ticket_participants WHERE ticket_id = ?)').run(row.id);
      return shaped();
    }
    if (action === 'mission') {
      if (row.status !== 'visited') throw fail('Tandai pengunjung sudah datang terlebih dahulu, baru beri cap misi.', 409);
      const mission = this.missionsForVenue(venueId).find((m) => Number(m.id) === Number(indicatorId));
      if (!mission) throw fail('Misi tidak ditemukan.', 404);
      // Stempel serentak: badge misi untuk semua peserta yang sudah datang.
      const present = this.db.prepare('SELECT id FROM portal_ticket_participants WHERE ticket_id = ? AND checked_in_at IS NOT NULL').all(row.id);
      this.db.transaction(() => {
        if (done) {
          const ins = this.db.prepare(`
            INSERT OR IGNORE INTO portal_ticket_participant_stamps (participant_id, indicator_id, stamped_by, stamped_at)
            VALUES (?, ?, ?, ?)
          `);
          present.forEach((x) => ins.run(x.id, mission.id, by, ts));
        } else {
          const del = this.db.prepare('DELETE FROM portal_ticket_participant_stamps WHERE participant_id = ? AND indicator_id = ?');
          present.forEach((x) => del.run(x.id, mission.id));
          this.db.prepare('DELETE FROM portal_ticket_mission_stamps WHERE ticket_id = ? AND indicator_id = ?').run(row.id, mission.id);
        }
        this.db.prepare('UPDATE portal_tickets SET updated_at = ? WHERE id = ?').run(ts, row.id);
      })();
      return shaped();
    }
    if (action === 'cancel') {
      if (['visited', 'cancelled'].includes(row.status)) throw fail('Tiket ini tidak bisa dibatalkan.', 409);
      this.db.prepare("UPDATE portal_tickets SET status = 'cancelled', rejection_reason = ?, updated_at = ? WHERE id = ?")
        .run(cleanText(reason, 300) || null, ts, row.id);
      return this.shape(this.findById(row.id));
    }
    throw fail('Tindakan tidak dikenal.');
  }

  verifyOrReject(row, action, reason, by) {
    const tx = this.db.transaction(() => {
      const fresh = this.findById(row.id);
      if (!fresh || fresh.status !== 'waiting_verification') throw fail('Tiket ini tidak sedang menunggu verifikasi atau sudah diproses.', 409);
      const ts = nowIso();
      const addon = this.addonOrderRow(fresh);
      if (addon && addon.status === 'waiting_verification') {
        if (action === 'verify') storeModel().verifyMerchandiseOrder(addon.id, { verifiedBy: by, status: 'paid' });
        else if (cleanText(reason, 300).length >= 3) storeModel().rejectMerchandiseOrder(addon.id, { reason: cleanText(reason, 300), verifiedBy: by });
      }
      if (action === 'verify') {
        this.db.prepare(`
          UPDATE portal_tickets SET status = 'paid', verified_by = ?, verified_at = ?, rejection_reason = NULL, updated_at = ? WHERE id = ?
        `).run(by, ts, ts, fresh.id);
      } else {
        const why = cleanText(reason, 300);
        if (why.length < 3) throw fail('Tuliskan alasan penolakan (minimal 3 karakter).');
        this.db.prepare(`
          UPDATE portal_tickets SET status = 'rejected', rejection_reason = ?, verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?
        `).run(why, by, ts, ts, fresh.id);
      }
      return fresh.id;
    });
    return this.shape(this.findById(tx.immediate()), { audience: 'admin' });
  }

  // ======================================================================
  // ADMIN KIDVERSA (seluruh tiket wisata terpusat ke Kidversa)
  // ======================================================================
  listForAdmin({ status = null } = {}) {
    const params = [];
    const where = status ? 'WHERE status = ?' : '';
    if (status) params.push(status);
    return this.db.prepare(`SELECT * FROM portal_tickets ${where} ORDER BY created_at DESC LIMIT 300`)
      .all(...params)
      .map((row) => this.shape(row, { withMissions: false, withPhotos: false, audience: 'admin' }));
  }

  adminAction(ticketId, action, { reason = '' } = {}) {
    const row = this.findById(ticketId);
    if (!row) throw fail('Tiket tidak ditemukan.', 404);
    if (action === 'verify' || action === 'reject') return this.verifyOrReject(row, action, reason, 'Admin Kidversa');
    throw fail('Tindakan tidak dikenal.');
  }
}

const instance = new TicketModel();

module.exports = instance;
module.exports.TicketModel = TicketModel;
module.exports.cleanParticipants = cleanParticipants;
module.exports.normGender = normGender;
module.exports.STATUS_LABELS = STATUS_LABELS;
module.exports.SEAT_STATUSES = SEAT_STATUSES;
