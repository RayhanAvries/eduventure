const crypto = require('crypto');
const { getDatabase } = require('./database');
const subscriptionModel = require('./subscription.model');

/**
 * TeacherMemberModel - Membership Eksklusif Guru (Silver, Gold, Platinum),
 * akses E-Book Google Books (dikelola admin), webinar, diskon otomatis
 * Pelatihan Guru Pemandu, dan Katalog & Transaksi Merchandise Kidversa.
 *
 * Catatan penting:
 *   Program ini KHUSUS untuk akun Guru (`portal_teachers`), BUKAN Kepala Sekolah.
 */

const TIER_RANK = {
  none: 0,
  silver: 1,
  gold: 2,
  platinum: 3,
};

const DEFAULT_MEMBER_CONFIG = {
  trainingBaseFee: 100000,
  exclusiveNote: 'Program Member & Promo ini eksklusif untuk akun Guru (GR-XXXXX), tidak berlaku untuk Kepala Sekolah.',
};

const DEFAULT_PLANS = [
  {
    code: 'silver',
    name: 'Member Silver',
    tagline: 'Guru Penggerak',
    price: 100000,
    durationMonths: 3,
    trainingDiscountPct: 15,
    merchandiseDiscountPct: 10,
    referralDiscountAmount: 15000,
    referralBonusDays: 15,
    badge: 'Mulai Rp 100rb',
    recommended: false,
    orderNum: 1,
    perks: [
      'Diskon 15% Pelatihan Guru Pemandu, lalu dapat ditempatkan di School Visit & wisata (dapat honor)',
      'Gratis E-Book Google Books: Merancang Pengalaman Belajar Bermakna bagi Anak di Era Digital',
      'Gratis Webinar Eksklusif Guru bersama praktisi Kidversa',
      'Diskon 10% untuk semua item Merchandise Kidversa',
      'Kode referral guru: ajak rekan & dapat bonus +15 hari masa aktif',
    ],
  },
  {
    code: 'gold',
    name: 'Member Gold',
    tagline: 'Guru Inovator',
    price: 200000,
    durationMonths: 6,
    trainingDiscountPct: 30,
    merchandiseDiscountPct: 20,
    referralDiscountAmount: 25000,
    referralBonusDays: 20,
    badge: 'Paling Populer',
    recommended: true,
    orderNum: 2,
    perks: [
      'Diskon 30% Pelatihan Guru Pemandu + prioritas penempatan School Visit & wisata (dapat honor)',
      'Gratis E-Book Google Books: Merancang Pengalaman Belajar Bermakna bagi Anak di Era Digital',
      'Gratis Webinar Eksklusif Guru bersama praktisi Kidversa',
      'Diskon 20% untuk semua item Merchandise Kidversa tanpa batas transaksi',
      'Kode referral guru: ajak rekan & dapat bonus +20 hari masa aktif',
    ],
  },
  {
    code: 'platinum',
    name: 'Member Platinum',
    tagline: 'Guru Duta Kidversa',
    price: 350000,
    durationMonths: 12,
    trainingDiscountPct: 50,
    merchandiseDiscountPct: 30,
    referralDiscountAmount: 40000,
    referralBonusDays: 30,
    badge: 'Hemat Maksimal',
    recommended: false,
    orderNum: 3,
    perks: [
      'Diskon 50% Pelatihan Guru Pemandu + prioritas utama penempatan School Visit & wisata (dapat honor)',
      'Gratis E-Book Google Books: Merancang Pengalaman Belajar Bermakna bagi Anak di Era Digital',
      'Gratis Webinar Eksklusif Guru bersama praktisi Kidversa',
      'Diskon 30% untuk semua item Merchandise Kidversa tanpa batas transaksi',
      'Program Duta Guru: ajak rekan & dapat +30 hari perpanjangan otomatis',
    ],
  },
];

const DEFAULT_EBOOKS = [
  {
    code: 'EBK-DIGITAL-01',
    title: 'Merancang Pengalaman Belajar Bermakna bagi Anak di Era Digital',
    author: 'Tim Edukasi Kidversa',
    description: 'Panduan praktis bagi guru untuk merancang pembelajaran interaktif, kontekstual, dan aman bagi anak di era digital.',
    googleBooksUrl: 'https://books.google.co.id/',
    minTier: 'silver',
    orderNum: 1,
    active: true,
  },
];

const DEFAULT_WEBINARS = [
  {
    code: 'WBN-GURU-01',
    title: 'Webinar Guru Siaga: Merancang Pembelajaran Bermakna & Kesiapsiagaan Anak di Era Digital',
    speaker: 'Tim Edukasi Kidversa',
    description: 'Sesi interaktif bulanan khusus Member Guru untuk membahas strategi mengajar kreatif, simulasi kesiapsiagaan kelas, dan peluang memandu School Visit Kidversa.',
    scheduleAt: 'Sabtu Pekan ke-2 • 09.00 WIB',
    platform: 'Zoom Meeting',
    meetingUrl: 'https://zoom.us/',
    minTier: 'silver',
    orderNum: 1,
    active: true,
  },
];

const DEFAULT_MERCHANDISE = [
  {
    code: 'MRC-ROMPI',
    name: 'Rompi Edukasi Guru Siaga',
    category: 'Atribut Mengajar',
    description: 'Rompi lapangan nyaman dengan saku multifungsi dan logo resmi Kidversa Siaga untuk kegiatan kelas & kunjungan.',
    price: 150000,
    stock: 40,
    badge: 'Favorit Guru',
    imageUrl: '',
    orderNum: 1,
  },
  {
    code: 'MRC-TAS-KIT',
    name: 'Tas Siaga Bencana Mini Kelas',
    category: 'Media Pembelajaran',
    description: 'Tas peraga edukatif berisi perlengkapan simulasi kesiapsiagaan bencana untuk praktik langsung bersama siswa.',
    price: 185000,
    stock: 30,
    badge: 'Best Seller',
    imageUrl: '',
    orderNum: 2,
  },
  {
    code: 'MRC-LANYARD',
    name: 'Paket Lanyard & Pin Guru Duta Siaga',
    category: 'Aksesoris',
    description: 'Set lanyard identitas guru dan pin enamel karakter Nino & Nina Siaga edisi eksklusif.',
    price: 65000,
    stock: 100,
    badge: 'Hemat',
    imageUrl: '',
    orderNum: 3,
  },
  {
    code: 'MRC-KARTU',
    name: 'Set Kartu & Poster Simulasi Kelas (40 Lembar)',
    category: 'Media Pembelajaran',
    description: 'Kartu skenario mitigasi bencana & poster rambu keselamatan kelas siap pakai untuk PAUD, SD, dan SMP.',
    price: 95000,
    stock: 50,
    badge: 'Alat Ajar',
    imageUrl: '',
    orderNum: 4,
  },
];

function nowIso() {
  return new Date().toISOString();
}

function parseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    return fallback;
  }
}

function makeCode(prefix) {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const random = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  return `${prefix}-${stamp}-${random}`;
}

function sanitizeHttpUrl(value) {
  const clean = String(value || '').trim();
  if (!clean) return '';
  if (!/^https?:\/\/\S+$/i.test(clean)) {
    const err = new Error('URL Google Books harus diawali http:// atau https://.');
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

function validateProofImage(proofImage) {
  if (!proofImage) return null;
  const img = String(proofImage).trim();
  if (img.length > 2 * 1024 * 1024) {
    const err = new Error('Ukuran bukti gambar maksimal 2 MB.');
    err.statusCode = 400;
    throw err;
  }
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(img)) {
    const err = new Error('Format bukti pembayaran harus berupa gambar PNG, JPG, atau WEBP.');
    err.statusCode = 400;
    throw err;
  }
  return img;
}

function shapePlan(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    tagline: row.tagline || '',
    price: Math.max(0, Number(row.price) || 0),
    durationMonths: Math.max(1, Number(row.duration_months) || 3),
    // Kolom lama `facilitator_discount_pct` kini dipakai untuk diskon Pelatihan Guru Pemandu.
    trainingDiscountPct: Math.max(0, Math.min(100, Number(row.facilitator_discount_pct) || 0)),
    merchandiseDiscountPct: Math.max(0, Math.min(100, Number(row.merchandise_discount_pct) || 0)),
    referralDiscountAmount: Math.max(0, Number(row.referral_discount_amount) || 0),
    referralBonusDays: Math.max(0, Number(row.referral_bonus_days) || 0),
    badge: row.badge || '',
    recommended: Boolean(row.recommended),
    perks: parseJson(row.perks_json, []),
    orderNum: Number(row.order_num) || 0,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeEbook(row, { includeUrl = true, unlocked = true } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    author: row.author || '',
    description: row.description || '',
    googleBooksUrl: includeUrl ? row.google_books_url : null,
    minTier: row.min_tier || 'silver',
    orderNum: Number(row.order_num) || 0,
    active: Boolean(row.active),
    unlocked: Boolean(unlocked),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeWebinar(row, { includeUrl = true, unlocked = true } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    speaker: row.speaker || '',
    description: row.description || '',
    scheduleAt: row.schedule_at || '',
    platform: row.platform || 'Zoom Meeting',
    meetingUrl: includeUrl ? row.meeting_url : null,
    minTier: row.min_tier || 'silver',
    orderNum: Number(row.order_num) || 0,
    active: Boolean(row.active),
    unlocked: Boolean(unlocked),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ADDON_CONTEXTS = ['wisata', 'school_visit'];
const ADDON_CONTEXT_LABELS = { wisata: 'Kunjungan wisata', school_visit: 'School Visit' };

function normalizeAddonContexts(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw || '[]'); } catch (err) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((v) => String(v || '').trim()).filter((v) => ADDON_CONTEXTS.includes(v)))];
}

/**
 * Konteks add-on yang berlaku untuk satu produk. Semua produk Kidversa
 * otomatis menjadi add-on di semua wisata; School Visit tetap dipilih Admin.
 */
function effectiveAddonContexts(raw) {
  return [...new Set(['wisata', ...normalizeAddonContexts(raw)])];
}

function normalizeStoreImageData(raw) {
  if (!raw) return null;
  const img = String(raw).trim();
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(img)) {
    const err = new Error('Format foto produk harus PNG, JPG, WEBP, atau GIF.');
    err.statusCode = 400;
    throw err;
  }
  if (img.length > 4 * 1024 * 1024) {
    const err = new Error('Ukuran file gambar produk maksimal 3 MB.');
    err.statusCode = 400;
    throw err;
  }
  return img;
}

function computeHppFields(row, price) {
  const costMaterial = Math.max(0, Number(row.cost_material) || 0);
  const costPackaging = Math.max(0, Number(row.cost_packaging) || 0);
  const costOperational = Math.max(0, Number(row.cost_operational) || 0);
  const sumParts = costMaterial + costPackaging + costOperational;
  const hpp = sumParts > 0 ? sumParts : Math.max(0, Number(row.hpp) || 0);
  const unitMargin = price - hpp;
  const marginPct = price > 0 ? Math.round((unitMargin / price) * 1000) / 10 : 0;
  return { costMaterial, costPackaging, costOperational, hpp, unitMargin, marginPct };
}

function shapeMerchItem(row, discountPct = 0) {
  if (!row) return null;
  const price = Math.max(0, Number(row.price) || 0);
  const stock = Math.max(0, Number(row.stock) || 0);
  const minStock = Math.max(0, Number(row.min_stock ?? 5) || 0);
  const pct = Math.max(0, Math.min(100, Number(discountPct) || 0));
  const discountAmount = Math.round((price * pct) / 100);
  const memberPrice = Math.max(0, price - discountAmount);
  const hppInfo = computeHppFields(row, price);
  const stamp = String(row.updated_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  const imageUrl = row.image_data
    ? `/api/v1/public/store/items/${row.id}/image?v=${stamp}`
    : (row.image_url || '');
  const stockStatus = stock <= 0 ? 'out' : (stock <= minStock ? 'low' : 'ok');
  return {
    id: row.id,
    code: row.code,
    sku: row.sku || row.code,
    name: row.name,
    category: row.category || 'Merchandise',
    description: row.description || '',
    price,
    discountPct: pct,
    discountAmount,
    memberPrice,
    stock,
    minStock,
    stockStatus,
    costMaterial: hppInfo.costMaterial,
    costPackaging: hppInfo.costPackaging,
    costOperational: hppInfo.costOperational,
    hpp: hppInfo.hpp,
    unitMargin: hppInfo.unitMargin,
    marginPct: hppInfo.marginPct,
    inventoryValue: stock * hppInfo.hpp,
    revenuePotential: stock * price,
    profitPotential: stock * hppInfo.unitMargin,
    badge: row.badge || '',
    imageUrl,
    hasUploadedImage: Boolean(row.image_data),
    sellerName: 'Admin Kidversa Indonesia',
    addonContexts: effectiveAddonContexts(row.addon_contexts),
    addonContextLabels: effectiveAddonContexts(row.addon_contexts).map((c) => ADDON_CONTEXT_LABELS[c]),
    addonNote: row.addon_note || '',
    // Add-on kunjungan bersifat pre-order: paling lambat dipesan H-preorderDays.
    preorderDays: Math.max(0, Number(row.preorder_days == null ? 3 : row.preorder_days) || 0),
    orderNum: Number(row.order_num) || 0,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class TeacherMemberModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  ensureSeeded() {
    const planFlag = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'teacher_member_seeded'").get();
    if (!planFlag) {
      const existingPlans = this.db.prepare('SELECT COUNT(*) AS total FROM teacher_member_plans').get().total;
      const ts = nowIso();
      if (existingPlans === 0) {
        const insertPlan = this.db.prepare(`
          INSERT INTO teacher_member_plans (
            code, name, tagline, price, duration_months, facilitator_discount_pct,
            merchandise_discount_pct, referral_discount_amount, referral_bonus_days,
            badge, recommended, perks_json, order_num, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `);
        const run = this.db.transaction(() => {
          for (const plan of DEFAULT_PLANS) {
            insertPlan.run(
              plan.code,
              plan.name,
              plan.tagline,
              plan.price,
              plan.durationMonths,
              plan.trainingDiscountPct,
              plan.merchandiseDiscountPct,
              plan.referralDiscountAmount,
              plan.referralBonusDays,
              plan.badge,
              plan.recommended ? 1 : 0,
              JSON.stringify(plan.perks),
              plan.orderNum,
              ts,
              ts
            );
          }
        });
        run();
      }

      const existingEbooks = this.db.prepare('SELECT COUNT(*) AS total FROM teacher_member_ebooks').get().total;
      if (existingEbooks === 0) {
        const insertEbook = this.db.prepare(`
          INSERT INTO teacher_member_ebooks (
            code, title, author, description, google_books_url, min_tier,
            order_num, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const eb of DEFAULT_EBOOKS) {
          insertEbook.run(
            eb.code,
            eb.title,
            eb.author,
            eb.description,
            eb.googleBooksUrl,
            eb.minTier,
            eb.orderNum,
            eb.active ? 1 : 0,
            ts,
            ts
          );
        }
      }

      const existingMerch = this.db.prepare('SELECT COUNT(*) AS total FROM merchandise_items').get().total;
      if (existingMerch === 0) {
        const insertMerch = this.db.prepare(`
          INSERT INTO merchandise_items (
            code, name, category, description, price, stock, badge, image_url,
            order_num, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `);
        for (const item of DEFAULT_MERCHANDISE) {
          insertMerch.run(
            item.code,
            item.name,
            item.category,
            item.description,
            item.price,
            item.stock,
            item.badge,
            item.imageUrl,
            item.orderNum,
            ts,
            ts
          );
        }
      }

      this.db.prepare(`
        INSERT INTO subscription_meta (key, value) VALUES ('teacher_member_seeded', '1')
        ON CONFLICT(key) DO UPDATE SET value = '1'
      `).run();
    }

    const cfgRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'teacher_member_config'").get();
    if (!cfgRow) {
      this.db.prepare(`
        INSERT INTO subscription_meta (key, value) VALUES ('teacher_member_config', ?)
        ON CONFLICT(key) DO NOTHING
      `).run(JSON.stringify(DEFAULT_MEMBER_CONFIG));
    }

    const existingWebinars = this.db.prepare('SELECT COUNT(*) AS total FROM teacher_member_webinars').get().total;
    if (existingWebinars === 0) {
      const ts = nowIso();
      const insertWebinar = this.db.prepare(`
        INSERT INTO teacher_member_webinars (
          code, title, speaker, description, schedule_at, platform, meeting_url,
          min_tier, order_num, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const wb of DEFAULT_WEBINARS) {
        insertWebinar.run(
          wb.code,
          wb.title,
          wb.speaker,
          wb.description,
          wb.scheduleAt,
          wb.platform,
          wb.meetingUrl,
          wb.minTier,
          wb.orderNum,
          wb.active ? 1 : 0,
          ts,
          ts
        );
      }
    }
  }

  getConfig() {
    this.ensureSeeded();
    const row = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'teacher_member_config'").get();
    const saved = parseJson(row && row.value, DEFAULT_MEMBER_CONFIG);
    const fee = parseInt(saved.trainingBaseFee ?? saved.facilitatorTrainingBaseFee, 10);
    return {
      trainingBaseFee: Number.isFinite(fee) && fee >= 0 ? fee : DEFAULT_MEMBER_CONFIG.trainingBaseFee,
      exclusiveNote: String(saved.exclusiveNote || DEFAULT_MEMBER_CONFIG.exclusiveNote).trim(),
    };
  }

  updateConfig(input = {}) {
    const current = this.getConfig();
    const rawFee = input.trainingBaseFee !== undefined
      ? parseInt(input.trainingBaseFee, 10)
      : current.trainingBaseFee;
    if (!Number.isFinite(rawFee) || rawFee < 0) {
      const err = new Error('Biaya normal Pelatihan Guru Pemandu harus berupa angka >= 0.');
      err.statusCode = 400;
      throw err;
    }

    const next = {
      trainingBaseFee: rawFee,
      exclusiveNote: String(input.exclusiveNote !== undefined ? input.exclusiveNote : current.exclusiveNote).trim() || DEFAULT_MEMBER_CONFIG.exclusiveNote,
    };
    this.db.prepare(`
      INSERT INTO subscription_meta (key, value) VALUES ('teacher_member_config', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(next));
    return next;
  }

  listPlans({ includeInactive = false } = {}) {
    this.ensureSeeded();
    const where = includeInactive ? '' : 'WHERE active = 1';
    const rows = this.db.prepare(`SELECT * FROM teacher_member_plans ${where} ORDER BY order_num, id`).all();
    return rows.map(shapePlan);
  }

  findPlanByCode(code, { onlyActive = false } = {}) {
    this.ensureSeeded();
    const clean = String(code || '').trim().toLowerCase();
    if (!clean) return null;
    const row = this.db.prepare(
      `SELECT * FROM teacher_member_plans WHERE code = ? ${onlyActive ? 'AND active = 1' : ''}`
    ).get(clean);
    return shapePlan(row);
  }

  updatePlan(id, data = {}) {
    this.ensureSeeded();
    const row = this.db.prepare('SELECT * FROM teacher_member_plans WHERE id = ?').get(id);
    if (!row) return null;
    const current = shapePlan(row);

    const price = data.price !== undefined ? Math.max(1000, parseInt(data.price, 10) || 0) : current.price;
    const durationMonths = data.durationMonths !== undefined
      ? Math.max(1, Math.min(60, parseInt(data.durationMonths, 10) || current.durationMonths))
      : current.durationMonths;
    const trainingDiscountPct = data.trainingDiscountPct !== undefined
      ? Math.max(0, Math.min(100, parseInt(data.trainingDiscountPct, 10) || 0))
      : current.trainingDiscountPct;
    const merchandiseDiscountPct = data.merchandiseDiscountPct !== undefined
      ? Math.max(0, Math.min(100, parseInt(data.merchandiseDiscountPct, 10) || 0))
      : current.merchandiseDiscountPct;
    const referralDiscountAmount = data.referralDiscountAmount !== undefined
      ? Math.max(0, parseInt(data.referralDiscountAmount, 10) || 0)
      : current.referralDiscountAmount;
    const referralBonusDays = data.referralBonusDays !== undefined
      ? Math.max(0, parseInt(data.referralBonusDays, 10) || 0)
      : current.referralBonusDays;
    const perks = Array.isArray(data.perks)
      ? data.perks.map((p) => String(p || '').trim()).filter(Boolean)
      : (typeof data.perks === 'string'
        ? data.perks.split(/\r?\n/).map((p) => p.trim()).filter(Boolean)
        : current.perks);

    this.db.prepare(`
      UPDATE teacher_member_plans
      SET name = ?, tagline = ?, price = ?, duration_months = ?,
          facilitator_discount_pct = ?, merchandise_discount_pct = ?,
          referral_discount_amount = ?, referral_bonus_days = ?,
          badge = ?, recommended = ?, perks_json = ?, active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      String(data.name || current.name).trim(),
      String(data.tagline !== undefined ? data.tagline : current.tagline).trim(),
      price,
      durationMonths,
      trainingDiscountPct,
      merchandiseDiscountPct,
      referralDiscountAmount,
      referralBonusDays,
      String(data.badge !== undefined ? data.badge : current.badge).trim(),
      data.recommended !== undefined ? (data.recommended ? 1 : 0) : (current.recommended ? 1 : 0),
      JSON.stringify(perks),
      data.active !== undefined ? (data.active ? 1 : 0) : (current.active ? 1 : 0),
      nowIso(),
      id
    );
    return shapePlan(this.db.prepare('SELECT * FROM teacher_member_plans WHERE id = ?').get(id));
  }

  resolveMembership(teacherRow) {
    this.ensureSeeded();
    if (!teacherRow) {
      return {
        isMemberActive: false,
        tier: null,
        tierLabel: 'Belum Member',
        status: 'none',
        expiresAt: null,
        activatedAt: null,
        trainingDiscountPct: 0,
        merchandiseDiscountPct: 0,
        ebookAccess: false,
        webinarAccess: false,
        referralCode: null,
        referralBonusDays: 0,
        exclusiveTeacherOnly: true,
      };
    }

    const rawTier = String(teacherRow.member_tier || '').trim().toLowerCase();
    const hasValidTier = ['silver', 'gold', 'platinum'].includes(rawTier);
    const expiresAt = teacherRow.member_expires_at || null;
    const expired = Boolean(expiresAt && new Date(expiresAt).getTime() < Date.now());
    const active = Boolean(hasValidTier && teacherRow.member_status === 'active' && !expired);
    const effectiveTier = active ? rawTier : null;
    const plan = effectiveTier ? this.findPlanByCode(effectiveTier) : null;

    return {
      isMemberActive: active,
      tier: effectiveTier,
      tierLabel: plan ? plan.name : (expired && hasValidTier ? 'Masa Member Berakhir' : 'Belum Member'),
      status: active ? 'active' : (expired && hasValidTier ? 'expired' : 'none'),
      expiresAt,
      activatedAt: teacherRow.member_activated_at || null,
      trainingDiscountPct: active && plan ? plan.trainingDiscountPct : 0,
      merchandiseDiscountPct: active && plan ? plan.merchandiseDiscountPct : 0,
      ebookAccess: active,
      webinarAccess: active,
      referralCode: teacherRow.teacher_code || null,
      referralBonusDays: Number(teacherRow.member_referral_bonus_days) || 0,
      exclusiveTeacherOnly: true,
    };
  }

  /** Token kartu member (dibuat sekali, dipakai QR -> /m/<token>). */
  ensureCardToken(teacherId) {
    const row = this.db.prepare('SELECT member_card_token FROM portal_teachers WHERE id = ?').get(teacherId);
    if (!row) return null;
    if (row.member_card_token) return row.member_card_token;
    let token = crypto.randomBytes(12).toString('base64url');
    while (this.db.prepare('SELECT 1 FROM portal_teachers WHERE member_card_token = ?').get(token)) {
      token = crypto.randomBytes(12).toString('base64url');
    }
    this.db.prepare('UPDATE portal_teachers SET member_card_token = ? WHERE id = ?').run(token, teacherId);
    return token;
  }

  /**
   * Profil publik kartu member (dibuka dari QR). Hanya data yang memang
   * tercetak di kartu: tanpa email, nomor telepon, NIP, atau alamat rumah.
   * Status dihitung saat diminta, jadi selalu terbaru.
   */
  publicCardProfile(token) {
    const clean = String(token || '').trim();
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(clean)) return null;
    const row = this.db.prepare(`
      SELECT id, name, teacher_code, school_name, city, specialty, status,
             member_tier, member_status, member_expires_at, member_activated_at, member_referral_bonus_days
      FROM portal_teachers WHERE member_card_token = ?
    `).get(clean);
    if (!row) return null;
    const membership = this.resolveMembership(row);
    const plan = membership.tier ? this.findPlanByCode(membership.tier) : null;
    return {
      name: row.name,
      teacherCode: row.teacher_code,
      schoolName: row.school_name || null,
      city: row.city || null,
      specialty: row.specialty || null,
      accountActive: row.status === 'active',
      isMemberActive: membership.isMemberActive,
      status: membership.status,
      tier: membership.tier,
      tierLabel: membership.tierLabel,
      tagline: plan ? plan.tagline : null,
      expiresAt: membership.expiresAt,
      activatedAt: membership.activatedAt,
      checkedAt: new Date().toISOString(),
    };
  }

  // ===========================================================================
  // E-BOOK GOOGLE BOOKS (DIKELOLA ADMIN)
  // ===========================================================================

  listEbooks({ includeInactive = false } = {}) {
    this.ensureSeeded();
    const where = includeInactive ? '' : 'WHERE active = 1';
    const rows = this.db.prepare(`SELECT * FROM teacher_member_ebooks ${where} ORDER BY order_num, id`).all();
    return rows.map((row) => shapeEbook(row, { includeUrl: true, unlocked: true }));
  }

  listEbooksForTeacher(teacherRow) {
    this.ensureSeeded();
    const membership = this.resolveMembership(teacherRow);
    const myRank = TIER_RANK[membership.tier || 'none'] || 0;
    const rows = this.db.prepare('SELECT * FROM teacher_member_ebooks WHERE active = 1 ORDER BY order_num, id').all();
    return rows.map((row) => {
      const reqRank = TIER_RANK[row.min_tier || 'silver'] || 1;
      const unlocked = membership.isMemberActive && myRank >= reqRank;
      return shapeEbook(row, { includeUrl: unlocked, unlocked });
    });
  }

  createEbook(data = {}) {
    this.ensureSeeded();
    const title = String(data.title || '').trim();
    if (title.length < 3) {
      const err = new Error('Judul E-Book minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const url = sanitizeHttpUrl(data.googleBooksUrl || data.google_books_url);
    if (!url) {
      const err = new Error('URL Google Books wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const minTier = ['silver', 'gold', 'platinum'].includes(String(data.minTier || '').toLowerCase())
      ? String(data.minTier).toLowerCase()
      : 'silver';
    const code = String(data.code || '').trim().toUpperCase() || `EBK-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO teacher_member_ebooks (
        code, title, author, description, google_books_url, min_tier, order_num, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      title,
      String(data.author || 'Tim Edukasi Kidversa').trim(),
      String(data.description || '').trim(),
      url,
      minTier,
      parseInt(data.orderNum, 10) || 10,
      data.active === false ? 0 : 1,
      ts,
      ts
    );
    return shapeEbook(this.db.prepare('SELECT * FROM teacher_member_ebooks WHERE id = ?').get(inserted.lastInsertRowid));
  }

  updateEbook(id, data = {}) {
    this.ensureSeeded();
    const row = this.db.prepare('SELECT * FROM teacher_member_ebooks WHERE id = ?').get(id);
    if (!row) return null;
    const title = String(data.title !== undefined ? data.title : row.title).trim();
    if (title.length < 3) {
      const err = new Error('Judul E-Book minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const url = data.googleBooksUrl !== undefined || data.google_books_url !== undefined
      ? sanitizeHttpUrl(data.googleBooksUrl ?? data.google_books_url)
      : row.google_books_url;
    if (!url) {
      const err = new Error('URL Google Books wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const minTier = ['silver', 'gold', 'platinum'].includes(String(data.minTier || '').toLowerCase())
      ? String(data.minTier).toLowerCase()
      : row.min_tier;

    this.db.prepare(`
      UPDATE teacher_member_ebooks
      SET title = ?, author = ?, description = ?, google_books_url = ?,
          min_tier = ?, order_num = ?, active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      title,
      String(data.author !== undefined ? data.author : (row.author || '')).trim(),
      String(data.description !== undefined ? data.description : (row.description || '')).trim(),
      url,
      minTier,
      data.orderNum !== undefined ? (parseInt(data.orderNum, 10) || 0) : row.order_num,
      data.active !== undefined ? (data.active ? 1 : 0) : row.active,
      nowIso(),
      id
    );
    return shapeEbook(this.db.prepare('SELECT * FROM teacher_member_ebooks WHERE id = ?').get(id));
  }

  deleteEbook(id) {
    return this.db.prepare('DELETE FROM teacher_member_ebooks WHERE id = ?').run(id).changes > 0;
  }

  // ===========================================================================
  // WEBINAR GRATIS EKSKLUSIF MEMBER GURU (DIKELOLA ADMIN)
  // ===========================================================================

  listWebinars({ includeInactive = false } = {}) {
    this.ensureSeeded();
    const where = includeInactive ? '' : 'WHERE active = 1';
    const rows = this.db.prepare(`SELECT * FROM teacher_member_webinars ${where} ORDER BY order_num, id`).all();
    return rows.map((row) => shapeWebinar(row, { includeUrl: true, unlocked: true }));
  }

  listWebinarsForTeacher(teacherRow) {
    this.ensureSeeded();
    const membership = this.resolveMembership(teacherRow);
    const myRank = TIER_RANK[membership.tier || 'none'] || 0;
    const rows = this.db.prepare('SELECT * FROM teacher_member_webinars WHERE active = 1 ORDER BY order_num, id').all();
    return rows.map((row) => {
      const reqRank = TIER_RANK[row.min_tier || 'silver'] || 1;
      const unlocked = membership.isMemberActive && myRank >= reqRank;
      return shapeWebinar(row, { includeUrl: unlocked, unlocked });
    });
  }

  createWebinar(data = {}) {
    this.ensureSeeded();
    const title = String(data.title || '').trim();
    if (title.length < 3) {
      const err = new Error('Judul webinar minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const url = sanitizeHttpUrl(data.meetingUrl || data.meeting_url);
    if (!url) {
      const err = new Error('Link webinar (Zoom / Meet / YouTube) wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const minTier = ['silver', 'gold', 'platinum'].includes(String(data.minTier || '').toLowerCase())
      ? String(data.minTier).toLowerCase()
      : 'silver';
    const code = String(data.code || '').trim().toUpperCase() || `WBN-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO teacher_member_webinars (
        code, title, speaker, description, schedule_at, platform, meeting_url,
        min_tier, order_num, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      title,
      String(data.speaker || 'Tim Edukasi Kidversa').trim(),
      String(data.description || '').trim(),
      String(data.scheduleAt || data.schedule_at || '').trim(),
      String(data.platform || 'Zoom Meeting').trim(),
      url,
      minTier,
      parseInt(data.orderNum, 10) || 10,
      data.active === false ? 0 : 1,
      ts,
      ts
    );
    return shapeWebinar(this.db.prepare('SELECT * FROM teacher_member_webinars WHERE id = ?').get(inserted.lastInsertRowid));
  }

  updateWebinar(id, data = {}) {
    this.ensureSeeded();
    const row = this.db.prepare('SELECT * FROM teacher_member_webinars WHERE id = ?').get(id);
    if (!row) return null;
    const title = String(data.title !== undefined ? data.title : row.title).trim();
    if (title.length < 3) {
      const err = new Error('Judul webinar minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const url = (data.meetingUrl !== undefined || data.meeting_url !== undefined)
      ? sanitizeHttpUrl(data.meetingUrl ?? data.meeting_url)
      : row.meeting_url;
    if (!url) {
      const err = new Error('Link webinar (Zoom / Meet / YouTube) wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const minTier = ['silver', 'gold', 'platinum'].includes(String(data.minTier || '').toLowerCase())
      ? String(data.minTier).toLowerCase()
      : row.min_tier;

    this.db.prepare(`
      UPDATE teacher_member_webinars
      SET title = ?, speaker = ?, description = ?, schedule_at = ?, platform = ?,
          meeting_url = ?, min_tier = ?, order_num = ?, active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      title,
      String(data.speaker !== undefined ? data.speaker : (row.speaker || '')).trim(),
      String(data.description !== undefined ? data.description : (row.description || '')).trim(),
      String(data.scheduleAt !== undefined ? data.scheduleAt : (row.schedule_at || '')).trim(),
      String(data.platform !== undefined ? data.platform : (row.platform || 'Zoom Meeting')).trim(),
      url,
      minTier,
      data.orderNum !== undefined ? (parseInt(data.orderNum, 10) || 0) : row.order_num,
      data.active !== undefined ? (data.active ? 1 : 0) : row.active,
      nowIso(),
      id
    );
    return shapeWebinar(this.db.prepare('SELECT * FROM teacher_member_webinars WHERE id = ?').get(id));
  }

  deleteWebinar(id) {
    return this.db.prepare('DELETE FROM teacher_member_webinars WHERE id = ?').run(id).changes > 0;
  }

  // ===========================================================================
  // PELATIHAN GURU PEMANDU - DISKON OTOMATIS MEMBER GURU
  // ===========================================================================

  /** Biaya Pelatihan Guru Pemandu untuk satu guru, sudah dipotong diskon member aktif. */
  computeTrainingFee(teacherRow) {
    const baseFee = this.getConfig().trainingBaseFee;
    const membership = this.resolveMembership(teacherRow);
    const discountPct = membership.isMemberActive ? membership.trainingDiscountPct : 0;
    const discountAmount = Math.round((baseFee * discountPct) / 100);
    return {
      baseFee,
      discountPct,
      discountAmount,
      finalFee: Math.max(0, baseFee - discountAmount),
      memberTier: membership.tier,
      memberTierLabel: membership.tierLabel,
      isMemberActive: membership.isMemberActive,
    };
  }

  // ===========================================================================
  // TRANSAKSI MEMBERSHIP GURU (SILVER / GOLD / PLATINUM)
  // ===========================================================================

  shapeMemberTx(row) {
    if (!row) return null;
    const expired = row.status === 'pending' && row.expires_at && new Date(row.expires_at).getTime() < Date.now();
    const effectiveStatus = expired ? 'expired' : row.status;
    const teacher = this.db.prepare('SELECT id, name, email, teacher_code, school_name FROM portal_teachers WHERE id = ?').get(row.teacher_id);
    const methods = subscriptionModel.listPaymentMethods({ includeInactive: true });
    const method = methods.find((m) => m.code === row.payment_method) || null;
    return {
      id: row.id,
      invoiceNumber: row.invoice_number,
      teacherId: row.teacher_id,
      teacherName: teacher ? teacher.name : row.payer_name,
      teacherCode: teacher ? teacher.teacher_code : null,
      schoolName: teacher ? teacher.school_name : null,
      planCode: row.plan_code,
      planName: row.plan_name,
      durationMonths: Number(row.duration_months) || 3,
      baseAmount: Number(row.base_amount) || 0,
      referralCode: row.referral_code || null,
      referrerTeacherId: row.referrer_teacher_id || null,
      referralDiscountAmount: Number(row.referral_discount_amount) || 0,
      referralBonusApplied: Boolean(row.referral_bonus_applied),
      adminFee: Number(row.admin_fee) || 0,
      totalAmount: Number(row.total_amount) || 0,
      paymentMethod: row.payment_method,
      paymentChannelLabel: row.payment_channel_label || (method ? method.label : row.payment_method),
      paymentTarget: row.payment_target,
      bankDetails: method ? {
        code: method.code,
        bankName: method.bankName || method.label,
        accountNumber: method.accountNumber || method.prefix || '',
        accountHolder: method.accountHolder || 'PT Kidversa Edukasi Nusantara',
        branch: method.branch || '',
      } : null,
      instructions: method ? method.instructions : [],
      payerName: row.payer_name,
      payerEmail: row.payer_email,
      payerPhone: row.payer_phone,
      senderBank: row.sender_bank || null,
      senderAccountName: row.sender_account_name || null,
      proofReference: row.proof_reference,
      proofNote: row.proof_note,
      proofImage: row.proof_image || null,
      hasProofImage: Boolean(row.proof_image),
      proofHash: row.proof_hash || null,
      proofClearedAt: row.proof_cleared_at || null,
      paidAmountReported: row.paid_amount_reported,
      transferDate: row.transfer_date,
      status: effectiveStatus,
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

  listTransactionsByTeacher(teacherId, limit = 30) {
    const rows = this.db.prepare(
      'SELECT * FROM teacher_member_transactions WHERE teacher_id = ? ORDER BY created_at DESC LIMIT ?'
    ).all(teacherId, limit);
    return rows.map((row) => this.shapeMemberTx(row));
  }

  listAllTransactions({ status = null, limit = 100 } = {}) {
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);
    const rows = this.db.prepare(
      `SELECT * FROM teacher_member_transactions ${where} ORDER BY created_at DESC LIMIT ?`
    ).all(...params);
    return rows.map((row) => this.shapeMemberTx(row));
  }

  createMembershipCheckout({
    teacher,
    planCode,
    paymentMethod,
    referralCode = '',
    payerName,
    payerEmail,
    payerPhone,
    notes,
    senderBank = '',
    senderAccountName = '',
    proofReference = '',
    proofNote = '',
    proofImage = null,
    paidAmountReported = null,
    transferDate = '',
  }) {
    this.ensureSeeded();
    if (!teacher) throw new Error('Akun guru tidak ditemukan.');
    const plan = this.findPlanByCode(planCode, { onlyActive: true });
    if (!plan) {
      const err = new Error('Paket member guru tidak valid atau tidak aktif.');
      err.statusCode = 400;
      throw err;
    }

    const method = subscriptionModel.requireActiveBankAccount(paymentMethod);

    let referrer = null;
    let cleanRef = String(referralCode || '').trim().toUpperCase();
    let referralDiscount = 0;
    if (cleanRef) {
      referrer = this.db.prepare(
        'SELECT id, name, teacher_code FROM portal_teachers WHERE UPPER(teacher_code) = ?'
      ).get(cleanRef);
      if (!referrer) {
        const err = new Error('Kode referral guru tidak ditemukan. Gunakan kode Guru rekan Anda (GR-XXXXX).');
        err.statusCode = 400;
        throw err;
      }
      if (Number(referrer.id) === Number(teacher.id)) {
        const err = new Error('Anda tidak dapat menggunakan kode referral milik sendiri.');
        err.statusCode = 400;
        throw err;
      }
      referralDiscount = Math.min(plan.price, plan.referralDiscountAmount || 0);
    } else {
      cleanRef = null;
    }

    const baseAmount = plan.price;
    const adminFee = method.adminFee || 0;
    const totalAmount = Math.max(0, baseAmount - referralDiscount + adminFee);
    const invoiceNumber = makeCode('MBR');
    const paymentTarget = subscriptionModel.formatBankTarget(method);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();
    const ts = now.toISOString();

    const cleanProofImage = proofImage ? validateProofImage(proofImage) : null;
    const cleanProofRef = String(proofReference || '').trim();
    const hasImmediateProof = Boolean(cleanProofImage || cleanProofRef);
    const initialStatus = hasImmediateProof ? 'waiting_verification' : 'pending';
    const proofHash = hasImmediateProof
      ? subscriptionModel.computeProofHash(cleanProofImage, `${cleanProofRef}|${invoiceNumber}`)
      : null;
    const reportedNum = parseInt(paidAmountReported, 10);

    const inserted = this.db.prepare(`
      INSERT INTO teacher_member_transactions (
        invoice_number, teacher_id, plan_code, plan_name, duration_months,
        base_amount, referral_code, referrer_teacher_id, referral_discount_amount,
        admin_fee, total_amount, payment_method, payment_channel_label, payment_target,
        payer_name, payer_email, payer_phone,
        sender_bank, sender_account_name, proof_reference, proof_note,
        proof_image, proof_hash, paid_amount_reported, transfer_date,
        status, expires_at, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      invoiceNumber,
      teacher.id,
      plan.code,
      plan.name,
      plan.durationMonths,
      baseAmount,
      cleanRef,
      referrer ? referrer.id : null,
      referralDiscount,
      adminFee,
      totalAmount,
      method.code,
      method.label,
      paymentTarget,
      String(payerName || teacher.name || '').trim(),
      String(payerEmail || teacher.email || '').trim(),
      String(payerPhone || teacher.phone || '').trim() || null,
      hasImmediateProof ? (String(senderBank || '').trim() || null) : null,
      hasImmediateProof ? (String(senderAccountName || payerName || teacher.name || '').trim() || null) : null,
      hasImmediateProof ? (cleanProofRef || 'UPLOAD-BUKTI') : null,
      hasImmediateProof ? (String(proofNote || '').trim() || null) : null,
      cleanProofImage,
      proofHash,
      hasImmediateProof ? (Number.isFinite(reportedNum) && reportedNum > 0 ? reportedNum : totalAmount) : null,
      hasImmediateProof ? (String(transferDate || ts.slice(0, 10)).trim()) : null,
      initialStatus,
      expiresAt,
      String(notes || '').trim() || null,
      ts,
      ts
    );

    return this.shapeMemberTx(
      this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(inserted.lastInsertRowid)
    );
  }

  confirmMembershipPayment(id, teacherId, data = {}) {
    const row = this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ? AND teacher_id = ?').get(id, teacherId);
    if (!row) {
      const err = new Error('Tagihan member guru tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (['paid', 'cancelled'].includes(row.status)) {
      const err = new Error('Tagihan ini tidak dapat dikonfirmasi lagi.');
      err.statusCode = 400;
      throw err;
    }
    const proofReference = String(data.proofReference || '').trim();
    const senderBank = String(data.senderBank || '').trim();
    const senderAccountName = String(data.senderAccountName || row.payer_name || '').trim();
    if (!data.proofImage) {
      const err = new Error('Unggah foto bukti transfer.');
      err.statusCode = 400;
      throw err;
    }
    const proofImage = data.proofImage ? validateProofImage(data.proofImage) : row.proof_image;
    const proofHash = subscriptionModel.computeProofHash(proofImage, `${proofReference}|${row.invoice_number}`) || row.proof_hash;
    const reported = parseInt(data.paidAmountReported, 10);
    const ts = nowIso();
    this.db.prepare(`
      UPDATE teacher_member_transactions
      SET sender_bank = COALESCE(NULLIF(?, ''), sender_bank),
          sender_account_name = COALESCE(NULLIF(?, ''), sender_account_name),
          proof_reference = ?, proof_note = ?, proof_image = ?, proof_hash = ?,
          paid_amount_reported = ?, transfer_date = ?, status = 'waiting_verification', updated_at = ?
      WHERE id = ?
    `).run(
      senderBank,
      senderAccountName,
      proofReference || row.proof_reference || 'UPLOAD-BUKTI',
      String(data.proofNote || '').trim() || null,
      proofImage || null,
      proofHash || null,
      Number.isFinite(reported) && reported > 0 ? reported : row.total_amount,
      String(data.transferDate || ts.slice(0, 10)).trim(),
      ts,
      id
    );
    return this.shapeMemberTx(this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id));
  }

  cancelMembershipTx(id, teacherId) {
    const row = this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ? AND teacher_id = ?').get(id, teacherId);
    if (!row) {
      const err = new Error('Tagihan member guru tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (!['pending', 'rejected'].includes(row.status)) {
      const err = new Error('Hanya tagihan berstatus menunggu pembayaran atau ditolak yang dapat dibatalkan.');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare("UPDATE teacher_member_transactions SET status = 'cancelled', updated_at = ? WHERE id = ?")
      .run(nowIso(), id);
    return this.shapeMemberTx(this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id));
  }

  activateTeacherTier(teacherId, { tierCode, months = 3, bonusDays = 0 } = {}) {
    const teacher = this.db.prepare('SELECT * FROM portal_teachers WHERE id = ?').get(teacherId);
    if (!teacher) return null;
    const now = new Date();
    const curRank = TIER_RANK[String(teacher.member_tier || '').toLowerCase()] || 0;
    const nextRank = TIER_RANK[String(tierCode || '').toLowerCase()] || 1;
    const isCurrentlyActive = teacher.member_status === 'active'
      && teacher.member_expires_at
      && new Date(teacher.member_expires_at).getTime() > now.getTime();

    let start = now;
    if (isCurrentlyActive && nextRank >= curRank) {
      // Perpanjangan / upgrade saat member masih aktif: tambahkan masa aktif di atas sisa tanggal berlaku
      start = new Date(teacher.member_expires_at);
    }
    const end = new Date(start.getTime());
    end.setMonth(end.getMonth() + Math.max(1, parseInt(months, 10) || 3));
    if (bonusDays > 0) {
      end.setDate(end.getDate() + bonusDays);
    }
    if (isCurrentlyActive && end.getTime() < new Date(teacher.member_expires_at).getTime()) {
      end.setTime(new Date(teacher.member_expires_at).getTime());
    }
    const ts = nowIso();
    const effectiveTier = nextRank >= curRank || !isCurrentlyActive ? tierCode : teacher.member_tier;

    this.db.prepare(`
      UPDATE portal_teachers
      SET member_tier = ?, member_status = 'active',
          member_activated_at = COALESCE(member_activated_at, ?),
          member_expires_at = ?, updated_at = ?
      WHERE id = ?
    `).run(effectiveTier, ts, end.toISOString(), ts, teacherId);

    return { periodStart: now.toISOString(), periodEnd: end.toISOString(), tier: effectiveTier };
  }

  verifyMembershipTx(id, { verifiedBy = 'Superadmin Kidversa' } = {}) {
    const row = this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id);
    if (!row) {
      const err = new Error('Transaksi member guru tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (row.status === 'paid') return this.shapeMemberTx(row);
    if (row.status === 'cancelled') {
      const err = new Error('Transaksi sudah dibatalkan oleh guru.');
      err.statusCode = 400;
      throw err;
    }

    const plan = this.findPlanByCode(row.plan_code);
    const ts = nowIso();
    let periodStart = ts;
    let periodEnd = ts;
    let bonusApplied = Number(row.referral_bonus_applied) || 0;

    const run = this.db.transaction(() => {
      const activated = this.activateTeacherTier(row.teacher_id, {
        tierCode: row.plan_code,
        months: row.duration_months || (plan ? plan.durationMonths : 3),
      });
      if (activated) {
        periodStart = activated.periodStart;
        periodEnd = activated.periodEnd;
      }

      // Saling menguntungkan: guru pengajak mendapat tambahan masa aktif otomatis
      if (row.referrer_teacher_id && !row.referral_bonus_applied) {
        const refTeacher = this.db.prepare('SELECT * FROM portal_teachers WHERE id = ?').get(row.referrer_teacher_id);
        const bonusDays = plan ? plan.referralBonusDays : 15;
        if (refTeacher && bonusDays > 0) {
          const refMembership = this.resolveMembership(refTeacher);
          const baseDate = refMembership.isMemberActive && refTeacher.member_expires_at
            ? new Date(refTeacher.member_expires_at)
            : new Date();
          baseDate.setDate(baseDate.getDate() + bonusDays);
          const nextTier = refMembership.isMemberActive ? refMembership.tier : 'silver';
          this.db.prepare(`
            UPDATE portal_teachers
            SET member_tier = ?, member_status = 'active',
                member_activated_at = COALESCE(member_activated_at, ?),
                member_expires_at = ?,
                member_referral_bonus_days = COALESCE(member_referral_bonus_days, 0) + ?,
                updated_at = ?
            WHERE id = ?
          `).run(nextTier, ts, baseDate.toISOString(), bonusDays, ts, refTeacher.id);
          bonusApplied = 1;
        }
      }

      const sop = subscriptionModel.getSopConfig();
      const shouldClearProof = Boolean(sop.autoDeleteProofOnVerify && row.proof_image);
      const ensuredHash = row.proof_hash || subscriptionModel.computeProofHash(row.proof_image, `${row.proof_reference || ''}|${row.invoice_number}`);

      this.db.prepare(`
        UPDATE teacher_member_transactions
        SET status = 'paid', period_start = ?, period_end = ?, paid_at = ?,
            verified_by = ?, verified_at = ?, rejection_reason = NULL,
            proof_hash = COALESCE(?, proof_hash),
            proof_image = CASE WHEN ? = 1 THEN NULL ELSE proof_image END,
            proof_cleared_at = CASE WHEN ? = 1 THEN ? ELSE proof_cleared_at END,
            referral_bonus_applied = ?, updated_at = ?
        WHERE id = ?
      `).run(
        periodStart,
        periodEnd,
        ts,
        verifiedBy,
        ts,
        ensuredHash || null,
        shouldClearProof ? 1 : 0,
        shouldClearProof ? 1 : 0,
        ts,
        bonusApplied,
        ts,
        id
      );
    });

    run();
    return this.shapeMemberTx(this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id));
  }

  rejectMembershipTx(id, { reason = '', verifiedBy = 'Superadmin Kidversa' } = {}) {
    const row = this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id);
    if (!row) {
      const err = new Error('Transaksi member guru tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (row.status === 'paid') {
      const err = new Error('Transaksi yang sudah lunas tidak dapat ditolak.');
      err.statusCode = 400;
      throw err;
    }
    const ts = nowIso();
    this.db.prepare(`
      UPDATE teacher_member_transactions
      SET status = 'rejected', rejection_reason = ?, verified_by = ?, verified_at = ?, updated_at = ?
      WHERE id = ?
    `).run(String(reason || 'Bukti pembayaran belum sesuai.').trim(), verifiedBy, ts, ts, id);
    return this.shapeMemberTx(this.db.prepare('SELECT * FROM teacher_member_transactions WHERE id = ?').get(id));
  }

  referralStatsForTeacher(teacherId) {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS referredCount
      FROM teacher_member_transactions
      WHERE referrer_teacher_id = ? AND status = 'paid'
    `).get(teacherId);
    const teacher = this.db.prepare('SELECT member_referral_bonus_days FROM portal_teachers WHERE id = ?').get(teacherId);
    return {
      referredCount: row ? Number(row.referredCount) : 0,
      bonusDaysEarned: teacher ? Number(teacher.member_referral_bonus_days) || 0 : 0,
    };
  }

  // ===========================================================================
  // KATALOG & CHECKOUT MERCHANDISE (DISKON 10% / 20% / 30%)
  // ===========================================================================

  listMerchandise({ includeInactive = false, discountPct = 0, addonContext = null } = {}) {
    this.ensureSeeded();
    const where = includeInactive ? '' : 'WHERE active = 1';
    const rows = this.db.prepare(`SELECT * FROM merchandise_items ${where} ORDER BY order_num, id`).all();
    return rows
      .filter((row) => !addonContext || effectiveAddonContexts(row.addon_contexts).includes(addonContext))
      .map((row) => shapeMerchItem(row, discountPct));
  }

  /** Simpan pengaturan add-on (konteks & catatan) untuk satu produk. */
  setMerchAddon(id, data = {}) {
    if (data.preorderDays !== undefined) {
      const days = Math.min(60, Math.max(0, parseInt(data.preorderDays, 10) || 0));
      this.db.prepare('UPDATE merchandise_items SET preorder_days = ?, updated_at = ? WHERE id = ?').run(days, nowIso(), id);
    }
    if (data.addonContexts === undefined && data.addonNote === undefined) return;
    const row = this.db.prepare('SELECT * FROM merchandise_items WHERE id = ?').get(id);
    if (!row) return;
    this.db.prepare('UPDATE merchandise_items SET addon_contexts = ?, addon_note = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(data.addonContexts !== undefined ? normalizeAddonContexts(data.addonContexts) : normalizeAddonContexts(row.addon_contexts)),
      data.addonNote !== undefined ? (String(data.addonNote || '').trim() || null) : row.addon_note,
      nowIso(),
      id
    );
  }

  storeItemImage(id) {
    const row = this.db.prepare('SELECT image_data FROM merchandise_items WHERE id = ?').get(id);
    if (!row || !row.image_data) return null;
    const m = String(row.image_data).match(/^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i);
    if (!m) return null;
    return { mime: m[1], buffer: Buffer.from(m[2], 'base64') };
  }

  createMerchandise(data = {}) {
    this.ensureSeeded();
    const name = String(data.name || '').trim();
    if (name.length < 3) {
      const err = new Error('Nama produk minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const price = Math.max(0, parseInt(data.price, 10) || 0);
    const stock = Math.max(0, parseInt(data.stock, 10) || 0);
    const minStock = Math.max(0, parseInt(data.minStock ?? data.min_stock, 10) || 5);
    const costMaterial = Math.max(0, parseInt(data.costMaterial ?? data.cost_material, 10) || 0);
    const costPackaging = Math.max(0, parseInt(data.costPackaging ?? data.cost_packaging, 10) || 0);
    const costOperational = Math.max(0, parseInt(data.costOperational ?? data.cost_operational, 10) || 0);
    const partsHpp = costMaterial + costPackaging + costOperational;
    const hpp = partsHpp > 0 ? partsHpp : Math.max(0, parseInt(data.hpp, 10) || 0);
    const imageData = data.imageData ? normalizeStoreImageData(data.imageData) : null;
    const code = String(data.code || '').trim().toUpperCase() || `MRC-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const sku = String(data.sku || '').trim().toUpperCase() || code;
    const ts = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO merchandise_items (
        code, sku, name, category, description, price, stock, min_stock,
        cost_material, cost_packaging, cost_operational, hpp,
        badge, image_url, image_data, order_num, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      sku,
      name,
      String(data.category || 'Merchandise').trim(),
      String(data.description || '').trim(),
      price,
      stock,
      minStock,
      costMaterial,
      costPackaging,
      costOperational,
      hpp,
      String(data.badge || '').trim(),
      '',
      imageData,
      parseInt(data.orderNum, 10) || 10,
      data.active === false ? 0 : 1,
      ts,
      ts
    );
    this.setMerchAddon(inserted.lastInsertRowid, data);
    return shapeMerchItem(this.db.prepare('SELECT * FROM merchandise_items WHERE id = ?').get(inserted.lastInsertRowid));
  }

  updateMerchandise(id, data = {}) {
    this.ensureSeeded();
    const row = this.db.prepare('SELECT * FROM merchandise_items WHERE id = ?').get(id);
    if (!row) return null;
    const name = String(data.name !== undefined ? data.name : row.name).trim();
    if (name.length < 3) {
      const err = new Error('Nama produk minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const price = data.price !== undefined ? Math.max(0, parseInt(data.price, 10) || 0) : row.price;
    const stockDelta = parseInt(data.stockDelta ?? data.stock_delta, 10);
    const stock = Number.isFinite(stockDelta)
      ? Math.max(0, (Number(row.stock) || 0) + stockDelta)
      : (data.stock !== undefined ? Math.max(0, parseInt(data.stock, 10) || 0) : row.stock);
    const minStock = (data.minStock ?? data.min_stock) !== undefined
      ? Math.max(0, parseInt(data.minStock ?? data.min_stock, 10) || 0)
      : (Number(row.min_stock ?? 5) || 0);
    const costMaterial = (data.costMaterial ?? data.cost_material) !== undefined
      ? Math.max(0, parseInt(data.costMaterial ?? data.cost_material, 10) || 0)
      : (Number(row.cost_material) || 0);
    const costPackaging = (data.costPackaging ?? data.cost_packaging) !== undefined
      ? Math.max(0, parseInt(data.costPackaging ?? data.cost_packaging, 10) || 0)
      : (Number(row.cost_packaging) || 0);
    const costOperational = (data.costOperational ?? data.cost_operational) !== undefined
      ? Math.max(0, parseInt(data.costOperational ?? data.cost_operational, 10) || 0)
      : (Number(row.cost_operational) || 0);
    const partsHpp = costMaterial + costPackaging + costOperational;
    const hpp = partsHpp > 0
      ? partsHpp
      : (data.hpp !== undefined ? Math.max(0, parseInt(data.hpp, 10) || 0) : (Number(row.hpp) || 0));
    const sku = data.sku !== undefined ? String(data.sku || '').trim().toUpperCase() : (row.sku || row.code);
    let imageData = row.image_data || null;
    let imageUrl = row.image_url || '';
    if (data.clearImage) {
      imageData = null;
      imageUrl = '';
    } else if (data.imageData) {
      imageData = normalizeStoreImageData(data.imageData);
      imageUrl = '';
    }
    this.db.prepare(`
      UPDATE merchandise_items
      SET sku = ?, name = ?, category = ?, description = ?, price = ?, stock = ?, min_stock = ?,
          cost_material = ?, cost_packaging = ?, cost_operational = ?, hpp = ?,
          badge = ?, image_url = ?, image_data = ?, order_num = ?, active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      sku,
      name,
      String(data.category !== undefined ? data.category : row.category).trim(),
      String(data.description !== undefined ? data.description : (row.description || '')).trim(),
      price,
      stock,
      minStock,
      costMaterial,
      costPackaging,
      costOperational,
      hpp,
      String(data.badge !== undefined ? data.badge : (row.badge || '')).trim(),
      imageUrl,
      imageData,
      data.orderNum !== undefined ? (parseInt(data.orderNum, 10) || 0) : row.order_num,
      data.active !== undefined ? (data.active ? 1 : 0) : row.active,
      nowIso(),
      id
    );
    this.setMerchAddon(id, data);
    return shapeMerchItem(this.db.prepare('SELECT * FROM merchandise_items WHERE id = ?').get(id));
  }

  deleteMerchandise(id) {
    return this.db.prepare('DELETE FROM merchandise_items WHERE id = ?').run(id).changes > 0;
  }

  shapeMerchOrder(row) {
    if (!row) return null;
    const teacher = row.teacher_id
      ? this.db.prepare('SELECT id, name, email, teacher_code, school_name FROM portal_teachers WHERE id = ?').get(row.teacher_id)
      : null;
    const roleMap = {
      guru: 'Guru',
      fasilitator: 'Guru',
      kepala_sekolah: 'Kepala Sekolah',
      pengelola_wisata: 'Pengelola Wisata',
      orang_tua: 'Orang Tua',
      umum: 'Umum / Sekolah',
    };
    const buyerRole = row.buyer_role || (teacher ? 'guru' : 'umum');
    const methods = subscriptionModel.listPaymentMethods({ includeInactive: true });
    const method = methods.find((m) => m.code === row.payment_method) || null;
    return {
      id: row.id,
      orderNumber: row.order_number,
      sellerName: 'Admin Kidversa Indonesia',
      teacherId: row.teacher_id || null,
      teacherName: teacher ? teacher.name : (row.buyer_name || row.recipient_name),
      teacherCode: teacher ? teacher.teacher_code : null,
      schoolName: teacher ? teacher.school_name : null,
      buyerRole,
      buyerRoleLabel: roleMap[buyerRole] || 'Pembeli',
      buyerKey: row.buyer_key || null,
      buyerName: row.buyer_name || (teacher ? teacher.name : row.recipient_name),
      buyerEmail: row.buyer_email || (teacher ? teacher.email : null),
      memberTier: row.member_tier || null,
      discountPct: Number(row.discount_pct) || 0,
      items: parseJson(row.items_json, []),
      subtotalAmount: Number(row.subtotal_amount) || 0,
      discountAmount: Number(row.discount_amount) || 0,
      adminFee: Number(row.admin_fee) || 0,
      totalAmount: Number(row.total_amount) || 0,
      paymentMethod: row.payment_method,
      paymentChannelLabel: row.payment_channel_label || (method ? method.label : row.payment_method),
      paymentTarget: row.payment_target,
      bankDetails: method ? {
        code: method.code,
        bankName: method.bankName || method.label,
        accountNumber: method.accountNumber || method.prefix || '',
        accountHolder: method.accountHolder || 'PT Kidversa Edukasi Nusantara',
        branch: method.branch || '',
      } : null,
      instructions: method ? method.instructions : [],
      recipientName: row.recipient_name,
      recipientPhone: row.recipient_phone,
      shippingAddress: row.shipping_address,
      senderBank: row.sender_bank || null,
      senderAccountName: row.sender_account_name || null,
      proofReference: row.proof_reference,
      proofNote: row.proof_note,
      proofImage: row.proof_image || null,
      hasProofImage: Boolean(row.proof_image),
      proofHash: row.proof_hash || null,
      proofClearedAt: row.proof_cleared_at || null,
      paidAmountReported: row.paid_amount_reported,
      transferDate: row.transfer_date,
      status: row.status,
      trackingNumber: row.tracking_number || null,
      verifiedBy: row.verified_by,
      verifiedAt: row.verified_at,
      rejectionReason: row.rejection_reason,
      notes: row.notes,
      fulfillment: row.fulfillment === 'pickup_visit' ? 'pickup_visit' : 'shipping',
      fulfillmentLabel: row.fulfillment === 'pickup_visit' ? 'Diserahkan saat kunjungan' : 'Dikirim ke alamat',
      context: row.context_type ? {
        type: row.context_type,
        typeLabel: ADDON_CONTEXT_LABELS[row.context_type] || row.context_type,
        ref: row.context_ref || '',
        label: row.context_label || '',
        date: row.context_date || null,
      } : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listMerchOrdersByTeacher(teacherId, limit = 30) {
    const rows = this.db.prepare(
      'SELECT * FROM merchandise_orders WHERE teacher_id = ? ORDER BY created_at DESC LIMIT ?'
    ).all(teacherId, limit);
    return rows.map((row) => this.shapeMerchOrder(row));
  }

  listMerchOrdersByBuyer({ teacherId = null, buyerKey = null } = {}, limit = 40) {
    if (teacherId && buyerKey) {
      const rows = this.db.prepare(
        'SELECT * FROM merchandise_orders WHERE teacher_id = ? OR buyer_key = ? ORDER BY created_at DESC LIMIT ?'
      ).all(teacherId, buyerKey, limit);
      return rows.map((row) => this.shapeMerchOrder(row));
    }
    if (teacherId) return this.listMerchOrdersByTeacher(teacherId, limit);
    if (buyerKey) {
      const rows = this.db.prepare(
        'SELECT * FROM merchandise_orders WHERE buyer_key = ? ORDER BY created_at DESC LIMIT ?'
      ).all(buyerKey, limit);
      return rows.map((row) => this.shapeMerchOrder(row));
    }
    return [];
  }

  findMerchOrderByNumber(orderNumber) {
    const clean = String(orderNumber || '').trim().toUpperCase();
    if (!clean) return null;
    const row = this.db.prepare('SELECT * FROM merchandise_orders WHERE UPPER(order_number) = ?').get(clean);
    return row ? this.shapeMerchOrder(row) : null;
  }

  listAllMerchOrders({ status = null, limit = 100 } = {}) {
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);
    const rows = this.db.prepare(
      `SELECT * FROM merchandise_orders ${where} ORDER BY created_at DESC LIMIT ?`
    ).all(...params);
    return rows.map((row) => this.shapeMerchOrder(row));
  }

  createMerchandiseOrder({
    teacher = null,
    buyer = null,
    items,
    paymentMethod,
    recipientName,
    recipientPhone,
    shippingAddress,
    notes,
    senderBank = '',
    senderAccountName = '',
    proofReference = '',
    proofNote = '',
    proofImage = null,
    paidAmountReported = null,
    transferDate = '',
    fulfillment = 'shipping',
    context = null,
  }) {
    this.ensureSeeded();
    const isPickup = fulfillment === 'pickup_visit';
    const ctxType = context && ADDON_CONTEXTS.includes(context.type) ? context.type : null;
    if (isPickup && !ctxType) {
      const err = new Error('Pesanan "diserahkan saat kunjungan" harus terhubung ke kunjungan wisata atau School Visit.');
      err.statusCode = 400;
      throw err;
    }
    const ctxLabel = ctxType ? String(context.label || '').trim().slice(0, 160) : '';
    const ctxDate = ctxType && /^\d{4}-\d{2}-\d{2}$/.test(String(context.date || '')) ? String(context.date) : null;
    if (!Array.isArray(items) || items.length === 0) {
      const err = new Error('Pilih minimal 1 item barang untuk dipesan.');
      err.statusCode = 400;
      throw err;
    }
    const cleanRecipient = String(recipientName || (buyer && buyer.name) || (teacher && teacher.name) || '').trim();
    if (cleanRecipient.length < 2) {
      const err = new Error('Nama penerima wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const cleanAddress = isPickup
      ? `Diserahkan saat kunjungan: ${ctxLabel || ADDON_CONTEXT_LABELS[ctxType]}${ctxDate ? ` (${ctxDate})` : ''}`
      : String(shippingAddress || '').trim();
    if (cleanAddress.length < 5) {
      const err = new Error('Alamat pengiriman minimal 5 karakter.');
      err.statusCode = 400;
      throw err;
    }

    const method = subscriptionModel.requireActiveBankAccount(paymentMethod);

    const membership = teacher ? this.resolveMembership(teacher) : { isMemberActive: false, tier: null, merchandiseDiscountPct: 0 };
    const discountPct = membership.isMemberActive ? membership.merchandiseDiscountPct : 0;

    const orderNumber = makeCode('MRC');
    const paymentTarget = subscriptionModel.formatBankTarget(method);
    const cleanProofImage = proofImage ? validateProofImage(proofImage) : null;
    const cleanProofRef = String(proofReference || '').trim();
    const hasImmediateProof = Boolean(cleanProofImage || cleanProofRef);
    const initialStatus = hasImmediateProof ? 'waiting_verification' : 'pending';
    const proofHash = hasImmediateProof
      ? subscriptionModel.computeProofHash(cleanProofImage, `${cleanProofRef}|${orderNumber}`)
      : null;
    const reportedNum = parseInt(paidAmountReported, 10);

    const buyerRole = String((buyer && buyer.role) || (teacher ? 'guru' : 'umum')).trim().toLowerCase() || 'umum';
    const buyerKey = (buyer && buyer.key) || (teacher ? `teacher:${teacher.id}` : null);
    const buyerName = String((buyer && buyer.name) || cleanRecipient).trim();
    const buyerEmail = String((buyer && buyer.email) || (teacher && teacher.email) || '').trim() || null;

    let insertedId = null;
    const ts = nowIso();

    const run = this.db.transaction(() => {
      const normalizedItems = [];
      let subtotalAmount = 0;

      for (const reqItem of items) {
        const itemId = parseInt(reqItem.itemId ?? reqItem.id, 10);
        const qty = Math.max(1, parseInt(reqItem.qty, 10) || 1);
        const itemRow = this.db.prepare('SELECT * FROM merchandise_items WHERE id = ? AND active = 1').get(itemId);
        if (!itemRow) {
          const err = new Error('Item barang tidak ditemukan atau sudah tidak aktif.');
          err.statusCode = 400;
          throw err;
        }
        if (isPickup && ctxDate) {
          // Pre-order: barang disiapkan lebih dulu, jadi ada batas H-sekian sebelum kunjungan.
          const lead = Math.max(0, Number(itemRow.preorder_days == null ? 3 : itemRow.preorder_days) || 0);
          const todayJkt = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
          const daysLeft = Math.round((Date.parse(`${ctxDate}T00:00:00Z`) - Date.parse(`${todayJkt}T00:00:00Z`)) / 86400000);
          if (daysLeft < lead) {
            const err = new Error(`"${itemRow.name}" adalah pre-order, paling lambat dipesan H-${lead} sebelum kunjungan. Hapus add-on ini atau pilih tanggal yang lebih jauh.`);
            err.statusCode = 409;
            throw err;
          }
        }
        if (isPickup && !effectiveAddonContexts(itemRow.addon_contexts).includes(ctxType)) {
          const err = new Error(`"${itemRow.name}" tidak tersedia sebagai add-on ${ADDON_CONTEXT_LABELS[ctxType]}.`);
          err.statusCode = 400;
          throw err;
        }
        if (itemRow.stock < qty) {
          const err = new Error(`Stok "${itemRow.name}" hanya tersisa ${itemRow.stock}.`);
          err.statusCode = 400;
          throw err;
        }
        const lineSubtotal = itemRow.price * qty;
        subtotalAmount += lineSubtotal;
        normalizedItems.push({
          itemId: itemRow.id,
          code: itemRow.code,
          name: itemRow.name,
          unitPrice: itemRow.price,
          qty,
          lineSubtotal,
        });
        this.db.prepare('UPDATE merchandise_items SET stock = stock - ?, updated_at = ? WHERE id = ?')
          .run(qty, ts, itemRow.id);
      }

      const discountAmount = Math.round((subtotalAmount * discountPct) / 100);
      const adminFee = method.adminFee || 0;
      const totalAmount = Math.max(0, subtotalAmount - discountAmount + adminFee);

      const res = this.db.prepare(`
        INSERT INTO merchandise_orders (
          order_number, teacher_id, buyer_role, buyer_key, buyer_name, buyer_email,
          member_tier, discount_pct, items_json,
          subtotal_amount, discount_amount, admin_fee, total_amount,
          payment_method, payment_channel_label, payment_target,
          recipient_name, recipient_phone, shipping_address,
          sender_bank, sender_account_name, proof_reference, proof_note,
          proof_image, proof_hash, paid_amount_reported, transfer_date,
          status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderNumber,
        teacher ? teacher.id : null,
        buyerRole,
        buyerKey,
        buyerName,
        buyerEmail,
        membership.tier,
        discountPct,
        JSON.stringify(normalizedItems),
        subtotalAmount,
        discountAmount,
        adminFee,
        totalAmount,
        method.code,
        method.label,
        paymentTarget,
        cleanRecipient,
        String(recipientPhone || (teacher && teacher.phone) || '').trim() || null,
        cleanAddress,
        hasImmediateProof ? (String(senderBank || '').trim() || null) : null,
        hasImmediateProof ? (String(senderAccountName || cleanRecipient).trim() || null) : null,
        hasImmediateProof ? (cleanProofRef || 'UPLOAD-BUKTI') : null,
        hasImmediateProof ? (String(proofNote || '').trim() || null) : null,
        cleanProofImage,
        proofHash,
        hasImmediateProof ? (Number.isFinite(reportedNum) && reportedNum > 0 ? reportedNum : totalAmount) : null,
        hasImmediateProof ? String(transferDate || ts.slice(0, 10)).trim() : null,
        initialStatus,
        String(notes || '').trim() || null,
        ts,
        ts
      );
      insertedId = res.lastInsertRowid;
    });

    run();
    this.db.prepare(`
      UPDATE merchandise_orders
      SET fulfillment = ?, context_type = ?, context_ref = ?, context_label = ?, context_date = ?
      WHERE id = ?
    `).run(
      isPickup ? 'pickup_visit' : 'shipping',
      ctxType,
      ctxType ? (String(context.ref || '').trim().slice(0, 60) || null) : null,
      ctxLabel || null,
      ctxDate,
      insertedId
    );
    return this.shapeMerchOrder(this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(insertedId));
  }

  assertOrderOwnerRow(id, owner) {
    const row = this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id);
    if (!row) return null;
    if (typeof owner === 'number' || typeof owner === 'string') {
      return Number(row.teacher_id) === Number(owner) ? row : null;
    }
    const teacherId = owner && owner.teacherId ? Number(owner.teacherId) : null;
    const buyerKey = owner && owner.buyerKey ? String(owner.buyerKey) : null;
    if (teacherId && Number(row.teacher_id) === teacherId) return row;
    if (buyerKey && row.buyer_key === buyerKey) return row;
    return null;
  }

  confirmMerchandiseOrder(id, owner, data = {}) {
    const row = this.assertOrderOwnerRow(id, owner);
    if (!row) {
      const err = new Error('Pesanan tidak ditemukan atau bukan milik akun ini.');
      err.statusCode = 404;
      throw err;
    }
    if (['paid', 'shipped', 'completed', 'cancelled'].includes(row.status)) {
      const err = new Error('Pesanan ini tidak dapat dikonfirmasi lagi.');
      err.statusCode = 400;
      throw err;
    }
    const proofReference = String(data.proofReference || '').trim();
    const senderBank = String(data.senderBank || '').trim();
    const senderAccountName = String(data.senderAccountName || row.recipient_name || '').trim();
    if (!data.proofImage) {
      const err = new Error('Unggah foto bukti transfer.');
      err.statusCode = 400;
      throw err;
    }
    const proofImage = data.proofImage ? validateProofImage(data.proofImage) : row.proof_image;
    const proofHash = subscriptionModel.computeProofHash(proofImage, `${proofReference}|${row.order_number}`) || row.proof_hash;
    const reported = parseInt(data.paidAmountReported, 10);
    const ts = nowIso();
    this.db.prepare(`
      UPDATE merchandise_orders
      SET sender_bank = COALESCE(NULLIF(?, ''), sender_bank),
          sender_account_name = COALESCE(NULLIF(?, ''), sender_account_name),
          proof_reference = ?, proof_note = ?, proof_image = ?, proof_hash = ?,
          paid_amount_reported = ?, transfer_date = ?, status = 'waiting_verification', updated_at = ?
      WHERE id = ?
    `).run(
      senderBank,
      senderAccountName,
      proofReference || row.proof_reference || 'UPLOAD-BUKTI',
      String(data.proofNote || '').trim() || null,
      proofImage || null,
      proofHash || null,
      Number.isFinite(reported) && reported > 0 ? reported : row.total_amount,
      String(data.transferDate || ts.slice(0, 10)).trim(),
      ts,
      id
    );
    return this.shapeMerchOrder(this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id));
  }

  restoreMerchStock(row, ts) {
    const items = parseJson(row.items_json, []);
    for (const item of items) {
      this.db.prepare('UPDATE merchandise_items SET stock = stock + ?, updated_at = ? WHERE id = ?')
        .run(Number(item.qty) || 0, ts, item.itemId);
    }
  }

  cancelMerchandiseOrder(id, owner) {
    const row = this.assertOrderOwnerRow(id, owner);
    if (!row) {
      const err = new Error('Pesanan tidak ditemukan atau bukan milik akun ini.');
      err.statusCode = 404;
      throw err;
    }
    if (!['pending', 'rejected'].includes(row.status)) {
      const err = new Error('Hanya pesanan belum lunas yang dapat dibatalkan.');
      err.statusCode = 400;
      throw err;
    }
    const ts = nowIso();
    const run = this.db.transaction(() => {
      if (row.status === 'pending') {
        this.restoreMerchStock(row, ts);
      }
      this.db.prepare("UPDATE merchandise_orders SET status = 'cancelled', updated_at = ? WHERE id = ?")
        .run(ts, id);
    });
    run();
    return this.shapeMerchOrder(this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id));
  }

  verifyMerchandiseOrder(id, { verifiedBy = 'Superadmin Kidversa', status = 'paid', trackingNumber = '' } = {}) {
    const row = this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id);
    if (!row) {
      const err = new Error('Pesanan merchandise tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    const allowed = ['paid', 'shipped', 'completed'];
    const nextStatus = allowed.includes(status) ? status : 'paid';
    const ts = nowIso();
    const sop = subscriptionModel.getSopConfig();
    const shouldClearProof = Boolean(sop.autoDeleteProofOnVerify && row.proof_image);
    const ensuredHash = row.proof_hash || subscriptionModel.computeProofHash(row.proof_image, `${row.proof_reference || ''}|${row.order_number}`);
    this.db.prepare(`
      UPDATE merchandise_orders
      SET status = ?, tracking_number = COALESCE(NULLIF(?, ''), tracking_number),
          proof_hash = COALESCE(?, proof_hash),
          proof_image = CASE WHEN ? = 1 THEN NULL ELSE proof_image END,
          proof_cleared_at = CASE WHEN ? = 1 THEN ? ELSE proof_cleared_at END,
          verified_by = ?, verified_at = COALESCE(verified_at, ?), rejection_reason = NULL, updated_at = ?
      WHERE id = ?
    `).run(
      nextStatus,
      String(trackingNumber || '').trim(),
      ensuredHash || null,
      shouldClearProof ? 1 : 0,
      shouldClearProof ? 1 : 0,
      ts,
      verifiedBy,
      ts,
      ts,
      id
    );
    return this.shapeMerchOrder(this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id));
  }

  rejectMerchandiseOrder(id, { reason = '', verifiedBy = 'Superadmin Kidversa' } = {}) {
    const row = this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id);
    if (!row) {
      const err = new Error('Pesanan merchandise tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (['shipped', 'completed'].includes(row.status)) {
      const err = new Error('Pesanan yang sudah dikirim tidak dapat ditolak.');
      err.statusCode = 400;
      throw err;
    }
    const ts = nowIso();
    const run = this.db.transaction(() => {
      if (row.status !== 'rejected' && row.status !== 'cancelled') {
        this.restoreMerchStock(row, ts);
      }
      this.db.prepare(`
        UPDATE merchandise_orders
        SET status = 'rejected', rejection_reason = ?, verified_by = ?, verified_at = ?, updated_at = ?
        WHERE id = ?
      `).run(String(reason || 'Bukti pembayaran belum sesuai.').trim(), verifiedBy, ts, ts, id);
    });
    run();
    return this.shapeMerchOrder(this.db.prepare('SELECT * FROM merchandise_orders WHERE id = ?').get(id));
  }
}

module.exports = new TeacherMemberModel();
module.exports.TeacherMemberModel = TeacherMemberModel;
module.exports.TIER_RANK = TIER_RANK;
