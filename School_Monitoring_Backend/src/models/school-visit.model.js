const validity = require('../utils/cert-validity');
const crypto = require('crypto');
const { getDatabase } = require('./database');
const schoolModel = require('./school.model');
const subscriptionModel = require('./subscription.model');
const { PAYMENT_METHODS } = subscriptionModel;
const { DEFAULT_SCHOOL_VISIT_PROGRAMS, SCHOOL_VISIT_CATEGORIES } = require('../data/school-visit-programs');
const { DEFAULT_SCHOOL_VISIT_INDICATORS } = require('../data/school-visit-indicators');

/** Kebutuhan fasilitas di sekolah agar tim Kidversa bisa menyiapkan kegiatan. */
const FACILITY_OPTIONS = [
  { code: 'aula', label: 'Aula / ruang serbaguna' },
  { code: 'lapangan', label: 'Lapangan / halaman' },
  { code: 'proyektor', label: 'Proyektor & layar' },
  { code: 'sound', label: 'Sound system & mikrofon' },
  { code: 'listrik', label: 'Stop kontak listrik' },
  { code: 'meja', label: 'Meja & kursi peserta' },
  { code: 'parkir', label: 'Area parkir kendaraan tim' },
];

const PAYMENT_SOP = {
  dpPercent: 50,
  settlementDeadlineDaysBefore: 3,
  autoPurgeProofOnApproval: true,
  rules: [
    {
      step: '01',
      title: 'Pilih Skema Pembayaran (DP 50% atau Lunas 100%)',
      detail: 'Sekolah dapat langsung melunasi 100% atau membayar Uang Muka (DP) 50% terlebih dahulu untuk mengamankan tanggal kunjungan dan guru pemandu.',
    },
    {
      step: '02',
      title: 'Transfer ke Rekening Resmi & Unggah Bukti',
      detail: 'Pembayaran ditujukan ke VA/Rekening resmi PT Kidversa Edukasi Nusantara. Unggah foto/tangkapan layar bukti transfer (PNG/JPG/WEBP maks. 1,5 MB) beserta nomor referensi.',
    },
    {
      step: '03',
      title: 'Verifikasi Admin & Foto Bukti Dihapus Otomatis',
      detail: 'Begitu Admin menyetujui pembayaran (DP maupun pelunasan), foto bukti transfer dihapus otomatis untuk menjaga kerahasiaan data rekening sekolah.',
    },
    {
      step: '04',
      title: 'Tercatat di Invoice & Jadwal Terkunci',
      detail: 'Invoice resmi tetap mencatat nomor referensi transfer, waktu persetujuan admin, serta status DP/Lunas.',
    },
  ],
};

const SCORE_LABEL = {
  0: 'Belum Mampu',
  1: 'Mulai Berkembang',
  2: 'Berkembang Sesuai Harapan',
  3: 'Berkembang Sangat Baik',
};

/** Skala bintang misi School Visit (1-5). Bintang 5 = meraih badge terbaik. */
const STAR_SCALE = [
  { stars: 1, label: 'Mulai Mengenal' },
  { stars: 2, label: 'Mulai Berkembang' },
  { stars: 3, label: 'Berkembang Sesuai Harapan' },
  { stars: 4, label: 'Berkembang Baik' },
  { stars: 5, label: 'Sangat Baik' },
];
const STAR_LABEL = STAR_SCALE.reduce((acc, item) => ({ ...acc, [item.stars]: item.label }), {});

/** Kriteria bintang per misi: selalu 5 teks (boleh kosong = pakai arti bintang umum). */
function normalizeCriteria(raw) {
  const arr = Array.isArray(raw) ? raw : safeJson(raw, []);
  const list = Array.isArray(arr) ? arr : [];
  return [0, 1, 2, 3, 4].map((i) => String(list[i] || '').trim().slice(0, 160));
}
// ---------------------------------------------------------------- rubrik
// Setiap misi punya rubrik bertingkat 0..N (N diatur Admin, 1-10), tiap tingkat
// punya deskripsi. Tingkat yang dipilih fasilitator diubah menjadi bintang 0-5
// dengan kelipatan setengah: bintang = bulat_ke_0,5( tingkat / N x 5 ).
const RUBRIC_MAX_LEVELS = 11; // tingkat 0..10
function normalizeRubric(raw) {
  const arr = Array.isArray(raw) ? raw : safeJson(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, RUBRIC_MAX_LEVELS)
    .map((x) => String(typeof x === 'string' ? x : (x && (x.description ?? x.text)) || '').trim().slice(0, 240));
}
function starsFromLevel(level, max) {
  const l = Number(level);
  const m = Number(max);
  if (!Number.isFinite(l) || !(m > 0)) return 0;
  return Math.max(0, Math.min(5, Math.round((l / m) * 10) / 2));
}
function fail400(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

// Penilaian lama (skala 0-3) dibaca sebagai bintang tanpa mengubah datanya.
const LEGACY_SCORE_TO_STARS = { 0: 1, 1: 2, 2: 4, 3: 5 };
const STARS_TO_SCORE = { 1: 0, 2: 1, 3: 2, 4: 2, 5: 3 };
const MAX_VISIT_PHOTOS = 12;

function starsOf(row) {
  if (!row) return null;
  const stars = parseInt(row.stars, 10);
  if (stars >= 1 && stars <= 5) return stars;
  const legacy = parseInt(row.score, 10);
  return Number.isFinite(legacy) ? (LEGACY_SCORE_TO_STARS[legacy] || 1) : null;
}

function categoryFor(code) {
  const found = SCHOOL_VISIT_CATEGORIES.find((c) => c.code === code);
  return found || null;
}

const DAY_CATALOG = [
  { day: 1, name: 'Senin', short: 'Sen' },
  { day: 2, name: 'Selasa', short: 'Sel' },
  { day: 3, name: 'Rabu', short: 'Rab' },
  { day: 4, name: 'Kamis', short: 'Kam' },
  { day: 5, name: 'Jumat', short: 'Jum' },
  { day: 6, name: 'Sabtu', short: 'Sab' },
  { day: 0, name: 'Minggu', short: 'Min' },
];

const DAY_NAME_BY_INDEX = Object.fromEntries(DAY_CATALOG.map((d) => [d.day, d]));

const DEFAULT_SCHEDULE_CONFIG = {
  openDays: [1, 2, 3, 4, 5, 6],
  timeSlots: ['08:00', '09:00', '10:00', '13:30'],
  maxVisitsPerDay: 5,
  closedDates: [],
  minLeadDays: 3,
  note: 'Layanan Kidversa School Visit tersedia setiap hari Senin sampai Sabtu sesuai slot waktu yang aktif.',
};

function normalizeScheduleConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const openRaw = Array.isArray(src.openDays) ? src.openDays : DEFAULT_SCHEDULE_CONFIG.openDays;
  const openSet = new Set(openRaw.map((d) => parseInt(d, 10)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  const openDays = DAY_CATALOG.map((d) => d.day).filter((d) => openSet.has(d));

  const slotRaw = Array.isArray(src.timeSlots) ? src.timeSlots : DEFAULT_SCHEDULE_CONFIG.timeSlots;
  const timeSlots = [...new Set(slotRaw.map((s) => String(s || '').trim()).filter((s) => /^\d{2}:\d{2}$/.test(s)))].sort();

  const closedRaw = Array.isArray(src.closedDates) ? src.closedDates : [];
  const closedDates = [...new Set(closedRaw.map((d) => String(d || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();

  const maxParsed = parseInt(src.maxVisitsPerDay, 10);
  const maxVisitsPerDay = Number.isFinite(maxParsed) && maxParsed >= 1 && maxParsed <= 50
    ? maxParsed
    : DEFAULT_SCHEDULE_CONFIG.maxVisitsPerDay;

  const leadParsed = parseInt(src.minLeadDays, 10);
  const minLeadDays = Number.isFinite(leadParsed) && leadParsed >= 0 && leadParsed <= 60
    ? leadParsed
    : DEFAULT_SCHEDULE_CONFIG.minLeadDays;

  const finalOpenDays = openDays.length > 0 ? openDays : DEFAULT_SCHEDULE_CONFIG.openDays;
  const finalTimeSlots = timeSlots.length > 0 ? timeSlots : DEFAULT_SCHEDULE_CONFIG.timeSlots;
  const days = DAY_CATALOG.map((d) => ({
    day: d.day,
    name: d.name,
    short: d.short,
    open: finalOpenDays.includes(d.day),
  }));

  return {
    openDays: finalOpenDays,
    openDayNames: days.filter((d) => d.open).map((d) => d.name),
    days,
    timeSlots: finalTimeSlots,
    maxVisitsPerDay,
    closedDates,
    minLeadDays,
    note: String(src.note !== undefined ? src.note : DEFAULT_SCHEDULE_CONFIG.note).trim(),
  };
}

/**
 * SchoolVisitModel - permintaan Kidversa School Visit.
 *
 * Biaya dihitung PER ANAK (unit_price x jumlah peserta + biaya admin metode bayar).
 * Isi kegiatan disusun terstruktur sebagai tabel (durasi, kegiatan, keterangan).
 */

function nowIso() {
  return new Date().toISOString();
}
/** Jenis penyelenggara untuk pemesanan tanpa sekolah. */
const ORGANIZER_TYPES = [
  { code: 'komunitas', label: 'Komunitas' },
  { code: 'sekolah', label: 'Sekolah / madrasah' },
  { code: 'tpa', label: 'TPA / PAUD / bimbel' },
  { code: 'lembaga', label: 'Lembaga / perusahaan' },
  { code: 'keluarga', label: 'Keluarga / arisan' },
  { code: 'lainnya', label: 'Lainnya' },
];

function makeRequestCode() {
  const now = new Date();
  const stamp = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const random = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return `SV-${stamp}-${random}`;
}
function safeJson(value, fallback) {
  try { return JSON.parse(value); } catch (err) { return fallback; }
}

function parseActivityMinutes(item, fallback = 15) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const num = parseInt(item.durationMinutes ?? item.duration_minutes ?? item.minutes, 10);
    if (Number.isFinite(num) && num > 0) return Math.max(5, Math.min(480, num));
    const text = String(item.duration || item.time || item.waktu || '');
    const m = text.match(/(\d+)/);
    if (m) return Math.max(5, Math.min(480, parseInt(m[1], 10)));
    return fallback;
  }
  return fallback;
}

function normalizeActivityItem(item, index) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const activity = String(item.activity || item.title || item.name || '').trim();
    if (!activity) return null;
    const durationMinutes = parseActivityMinutes(item, 15);
    return {
      no: index + 1,
      durationMinutes,
      duration: `${durationMinutes} menit`,
      activity,
      detail: String(item.detail || item.description || item.keterangan || '-').trim(),
    };
  }
  const text = String(item || '').trim();
  if (!text) return null;
  return {
    no: index + 1,
    durationMinutes: 15,
    duration: '15 menit',
    activity: text,
    detail: 'Pendampingan interaktif oleh guru Kidversa',
  };
}

function normalizeActivities(raw) {
  const arr = Array.isArray(raw) ? raw : safeJson(raw, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item, idx) => normalizeActivityItem(item, idx))
    .filter(Boolean)
    .map((item, idx) => ({ ...item, no: idx + 1 }));
}

function sumActivityMinutes(activities, fallback = 90) {
  if (!Array.isArray(activities) || activities.length === 0) return Math.max(15, parseInt(fallback, 10) || 90);
  const total = activities.reduce((sum, item) => sum + (parseInt(item.durationMinutes, 10) || 15), 0);
  return total > 0 ? total : Math.max(15, parseInt(fallback, 10) || 90);
}

function normalizeBenefits(raw, programCode = null) {
  const arr = Array.isArray(raw) ? raw : safeJson(raw, []);
  const cleaned = Array.isArray(arr)
    ? arr.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  if (cleaned.length > 0) return cleaned;
  if (programCode) {
    const def = DEFAULT_SCHOOL_VISIT_PROGRAMS.find((p) => p.code === programCode);
    if (def && Array.isArray(def.benefits)) return [...def.benefits];
  }
  return [
    'Pendampingan langsung guru Kidversa',
    'Perlengkapan & media simulasi selama kegiatan berlangsung',
    'Penilaian capaian siswa & e-Sertifikat partisipasi',
  ];
}

/**
 * Metode bayar School Visit: HANYA rekening bank resmi + QRIS yang dikelola
 * Admin Kidversa (tanpa virtual account).
 */
function schoolVisitPaymentMethods({ includeInactive = false } = {}) {
  const banks = subscriptionModel.listBankAccounts({ includeInactive }).map((b) => ({
    ...b,
    isQris: false,
    instructions: [
      `Transfer ke ${b.bankName || b.label} nomor rekening ${b.accountNumber || '-'} a.n. ${b.accountHolder}.`,
      'Pastikan nominal sama persis dengan tagihan.',
      'Simpan bukti transfer, lalu unggah di halaman ini.',
    ],
  }));
  let qris = [];
  try {
    // eslint-disable-next-line no-use-before-define
    qris = instance.listQris({ includeInactive });
  } catch (err) { qris = []; }
  return [...banks, ...qris];
}

function findPaymentMethod(code) {
  const list = schoolVisitPaymentMethods();
  const normalized = String(code || '').trim().toUpperCase();
  return list.find((m) => m.code === normalized)
    || list.find((m) => m.isBankTransfer)
    || list[0]
    || null;
}

function makePaymentTarget(method, schoolId) {
  if (!method) return 'Rekening resmi Kidversa';
  if (method.isQris) return `QRIS ${method.merchantName || method.label}`;
  if (subscriptionModel.isBankTransferMethod(method)) {
    return subscriptionModel.formatBankTarget(method);
  }
  if (method.code === 'QRIS') {
    return `ID.KIDVERSA.SV.${String(schoolId || 0).padStart(4, '0')}`;
  }
  const suffix = `${String(schoolId || 0).padStart(4, '0')}${Math.floor(100000 + Math.random() * 899999)}`;
  return `${method.prefix}${suffix}`;
}

/**
 * Validasi magic-bytes gambar base64 agar aman & menghitung SHA-256 audit hash.
 */
function validateProofImage(img) {
  const match = String(img || '').trim().match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Bukti pembayaran harus berupa gambar PNG, JPG, atau WEBP yang valid.');
  }
  const buf = Buffer.from(match[2], 'base64');
  if (!buf.length || buf.length > 1536 * 1024) {
    throw new Error('Ukuran gambar bukti transfer tidak boleh kosong dan maksimal 1,5 MB.');
  }
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  const isJpg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (!isPng && !isJpg && !isWebp) {
    throw new Error('Isi file tidak sesuai format gambar asli (PNG/JPG/WEBP).');
  }
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24).toUpperCase();
  return { hash, byteLength: buf.length };
}


/** Batas bintang untuk mendapat badge misi: 1-5, bawaan 3. */
function clampMinStars(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(1, n));
}

class SchoolVisitModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  /** Kolom rubrik & tabel tingkat per anak (hanya menambah, data lama tidak diubah). */
  ensureRubricSchema() {
    if (this.rubricReady) return;
    const cols = this.db.prepare('PRAGMA table_info(portal_school_visit_indicators)').all().map((c) => c.name);
    if (cols.length && !cols.includes('rubric_json')) {
      this.db.exec('ALTER TABLE portal_school_visit_indicators ADD COLUMN rubric_json TEXT');
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS portal_school_visit_child_levels (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        visit_id     INTEGER NOT NULL,
        child_id     INTEGER NOT NULL,
        indicator_id INTEGER NOT NULL,
        level        INTEGER NOT NULL,
        level_max    INTEGER NOT NULL,
        stars        REAL NOT NULL,
        rated_by     TEXT,
        updated_at   TEXT NOT NULL,
        UNIQUE(visit_id, child_id, indicator_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sv_child_levels ON portal_school_visit_child_levels(visit_id, child_id);
    `);
    this.rubricReady = true;
  }

  /** Rubrik efektif satu misi: simpanan Admin, atau turunan dari kriteria bintang lama. */
  rubricOf(row) {
    const saved = normalizeRubric(row && row.rubric_json);
    if (saved.length >= 2) return { levels: saved, custom: true };
    const criteria = normalizeCriteria(row && row.star_criteria_json);
    const labels = this.starLabels();
    return {
      levels: ['Belum muncul', ...[1, 2, 3, 4, 5].map((i) => criteria[i - 1] || labels[i] || `Tingkat ${i}`)],
      custom: false,
    };
  }

  saveRubric(id, raw) {
    if (raw === undefined) return;
    const levels = normalizeRubric(raw);
    if (levels.length < 2) throw fail400('Rubrik minimal punya 2 tingkat (0 dan 1).');
    const empty = levels.findIndex((d) => !d);
    if (empty >= 0) throw fail400(`Deskripsi tingkat ${empty} wajib diisi.`);
    this.db.prepare('UPDATE portal_school_visit_indicators SET rubric_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(levels), nowIso(), id);
  }

  /** Map childId -> { indicatorId: { level, max, stars, by, at } } dari penilaian rubrik. */
  childLevelMap(visitId) {
    this.ensureRubricSchema();
    const map = {};
    this.db.prepare('SELECT * FROM portal_school_visit_child_levels WHERE visit_id = ?').all(visitId).forEach((r) => {
      if (!map[r.child_id]) map[r.child_id] = {};
      map[r.child_id][r.indicator_id] = { level: r.level, max: r.level_max, stars: Number(r.stars), by: r.rated_by || '', at: r.updated_at };
    });
    return map;
  }

  /** Simpan tingkat rubrik satu anak. level null = hapus penilaian. */
  setChildLevel(visitId, childId, indicator, level, by) {
    this.ensureRubricSchema();
    const del = this.db.prepare('DELETE FROM portal_school_visit_child_levels WHERE visit_id = ? AND child_id = ? AND indicator_id = ?');
    // Bintang lama untuk anak & misi ini diganti penilaian rubrik.
    const delOld = this.db.prepare('DELETE FROM portal_school_visit_child_stars WHERE visit_id = ? AND child_id = ? AND indicator_id = ?');
    this.db.transaction(() => {
      delOld.run(visitId, childId, indicator.id);
      if (level === null || level === undefined || level === '') { del.run(visitId, childId, indicator.id); return; }
      const max = indicator.rubricMax;
      const n = parseInt(level, 10);
      if (!Number.isInteger(n) || n < 0 || n > max) throw fail400(`Tingkat harus 0 sampai ${max}.`);
      this.db.prepare(`
        INSERT INTO portal_school_visit_child_levels (visit_id, child_id, indicator_id, level, level_max, stars, rated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(visit_id, child_id, indicator_id) DO UPDATE SET level = excluded.level, level_max = excluded.level_max,
          stars = excluded.stars, rated_by = excluded.rated_by, updated_at = excluded.updated_at
      `).run(visitId, childId, indicator.id, n, max, starsFromLevel(n, max), by || null, nowIso());
    })();
  }

  ensurePrograms() {
    const count = this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visit_programs').get().total;
    if (count > 0) {
      this.ensureTopics();
      return;
    }
    const timestamp = nowIso();
    const insert = this.db.prepare(`
      INSERT INTO portal_school_visit_programs
        (code, title, description, audience, duration_minutes, max_participants,
         price, includes_json, benefits_json, status, order_num, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `);
    const run = this.db.transaction(() => {
      for (const item of DEFAULT_SCHOOL_VISIT_PROGRAMS) {
        const activities = normalizeActivities(item.includes || []);
        const totalMinutes = sumActivityMinutes(activities, item.durationMinutes);
        const benefits = normalizeBenefits(item.benefits || [], item.code);
        insert.run(
          item.code,
          item.title,
          item.description,
          item.audience,
          totalMinutes,
          item.maxParticipants,
          Number(item.price) || 0,
          JSON.stringify(activities),
          JSON.stringify(benefits),
          item.orderNum,
          timestamp,
          timestamp
        );
      }
    });
    run();
    this.ensureTopics();
  }

  /**
   * Menambahkan topik School Visit yang belum ada (berdasarkan kode) beserta
   * misi khas topiknya. Hanya menambah, tidak mengubah program yang sudah ada.
   * Berjalan sekali (penanda 'topics_v2_seeded').
   */
  ensureTopics() {
    const done = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'topics_v2_seeded'").get();
    if (done) return;
    this.ensureIndicators();
    const timestamp = nowIso();
    const findByCode = this.db.prepare('SELECT id, title, category FROM portal_school_visit_programs WHERE code = ?');
    const insertProgram = this.db.prepare(`
      INSERT INTO portal_school_visit_programs
        (code, title, description, audience, duration_minutes, max_participants,
         price, includes_json, benefits_json, status, order_num, category, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
    `);
    const setCategory = this.db.prepare('UPDATE portal_school_visit_programs SET category = ? WHERE id = ? AND category IS NULL');
    const findIndicator = this.db.prepare('SELECT id FROM portal_school_visit_indicators WHERE code = ?');
    const insertIndicator = this.db.prepare(`
      INSERT INTO portal_school_visit_indicators
        (code, name, description, program_id, badge_name, badge_color, badge_size, order_num, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, '5cm x 5cm', 0, 1, ?, ?)
    `);
    const titles = new Set(this.db.prepare('SELECT LOWER(title) AS t FROM portal_school_visit_programs').all().map((r) => r.t));
    const run = this.db.transaction(() => {
      for (const item of DEFAULT_SCHOOL_VISIT_PROGRAMS) {
        let program = findByCode.get(item.code);
        if (program) {
          // Program lama tanpa kelompok topik: isi kelompoknya saja.
          if (!program.category && item.category) setCategory.run(item.category, program.id);
        } else if (!titles.has(String(item.title).toLowerCase())) {
          const activities = normalizeActivities(item.includes || []);
          const info = insertProgram.run(
            item.code, item.title, item.description, item.audience,
            sumActivityMinutes(activities, item.durationMinutes), item.maxParticipants,
            Number(item.price) || 0, JSON.stringify(activities),
            JSON.stringify(normalizeBenefits(item.benefits || [], item.code)),
            item.orderNum, item.category || null, timestamp, timestamp
          );
          program = { id: info.lastInsertRowid };
        }
        if (program && item.mission && !findIndicator.get(item.mission.code)) {
          const m = item.mission;
          insertIndicator.run(m.code, m.name, m.description, program.id, m.badgeName || m.name, m.badgeColor || '#4E1D69', timestamp, timestamp);
        }
      }
      this.db.prepare(`
        INSERT INTO portal_school_visit_meta (key, value) VALUES ('topics_v2_seeded', '1')
        ON CONFLICT(key) DO UPDATE SET value = '1'
      `).run();
    });
    run();
  }

  missionsForProgram(programId) {
    this.ensureIndicators();
    const rows = this.db.prepare(`
      SELECT i.*, p.code AS program_code, p.title AS program_title
      FROM portal_school_visit_indicators i
      LEFT JOIN portal_school_visit_programs p ON p.id = i.program_id
      WHERE i.active = 1 AND (i.program_id IS NULL OR i.program_id = ?)
      ORDER BY CASE WHEN i.program_id = ? THEN 0 ELSE 1 END, i.order_num, i.id
    `).all(programId || -1, programId || -1);
    return rows.map((row) => this.shapeIndicator(row));
  }

  shapeProgram(row, { withMissions = true } = {}) {
    if (!row) return null;
    const activities = normalizeActivities(row.includes_json);
    const totalDuration = activities.length > 0
      ? sumActivityMinutes(activities, row.duration_minutes)
      : (Number(row.duration_minutes) || 90);
    const benefits = normalizeBenefits(row.benefits_json, row.code);
    const pricePerChild = Number(row.price) || 0;
    const missions = withMissions ? this.missionsForProgram(row.id) : [];
    const def = DEFAULT_SCHOOL_VISIT_PROGRAMS.find((p) => p.code === row.code);
    const category = categoryFor(row.category) || categoryFor(def && def.category) || categoryFor('siaga');
    return {
      id: row.id,
      code: row.code,
      category: category.code,
      categoryLabel: category.label,
      categoryColor: category.color,
      organizer: 'Kidversa',
      title: row.title,
      description: row.description,
      audience: row.audience,
      durationMinutes: totalDuration,
      maxParticipants: row.max_participants,
      price: pricePerChild,
      pricePerChild,
      activities,
      benefits,
      missions,
      includes: activities.map((a) => a.activity),
      status: row.status,
      orderNum: row.order_num,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listPrograms({ activeOnly = false } = {}) {
    this.ensurePrograms();
    const rows = activeOnly
      ? this.db.prepare("SELECT * FROM portal_school_visit_programs WHERE status = 'active' ORDER BY order_num, id").all()
      : this.db.prepare('SELECT * FROM portal_school_visit_programs ORDER BY order_num, id').all();
    return rows.map((row) => this.shapeProgram(row));
  }

  findProgram(id) {
    return this.db.prepare('SELECT * FROM portal_school_visit_programs WHERE id = ?').get(id) || null;
  }

  createProgram(data) {
    const timestamp = nowIso();
    const code = String(data.code || '').trim().toUpperCase()
      || `SV-${Math.random().toString(36).toUpperCase().slice(2, 6)}`;
    const activities = normalizeActivities(data.activities || data.includes || []);
    const totalMinutes = sumActivityMinutes(activities, data.durationMinutes ?? data.duration_minutes ?? 90);
    const benefits = normalizeBenefits(data.benefits || data.studentBenefits || []);
    const pricePerChild = Math.max(0, parseInt(data.pricePerChild ?? data.price_per_child ?? data.price, 10) || 0);
    const inserted = this.db.prepare(`
      INSERT INTO portal_school_visit_programs
        (code, title, description, audience, duration_minutes, max_participants,
         price, includes_json, benefits_json, status, order_num, category, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      String(data.title || '').trim(),
      String(data.description || '').trim(),
      String(data.audience || '').trim(),
      totalMinutes,
      Math.max(1, parseInt(data.maxParticipants ?? data.max_participants, 10) || 100),
      pricePerChild,
      JSON.stringify(activities),
      JSON.stringify(benefits),
      data.status === 'inactive' ? 'inactive' : 'active',
      parseInt(data.orderNum ?? data.order_num, 10) || 0,
      categoryFor(data.category) ? data.category : 'siaga',
      timestamp,
      timestamp
    );
    return this.findProgram(inserted.lastInsertRowid);
  }

  updateProgram(id, data) {
    const current = this.findProgram(id);
    if (!current) return null;
    const rawIncludes = data.activities !== undefined ? data.activities : data.includes;
    const normalizedActs = rawIncludes !== undefined
      ? normalizeActivities(rawIncludes)
      : normalizeActivities(current.includes_json);
    const includes = rawIncludes !== undefined
      ? JSON.stringify(normalizedActs)
      : current.includes_json;
    const totalMinutes = normalizedActs.length > 0
      ? sumActivityMinutes(normalizedActs, current.duration_minutes)
      : ((data.durationMinutes ?? data.duration_minutes) !== undefined
        ? Math.max(15, parseInt(data.durationMinutes ?? data.duration_minutes, 10) || 90)
        : current.duration_minutes);
    const rawBenefits = data.benefits !== undefined ? data.benefits : data.studentBenefits;
    const benefitsJson = rawBenefits !== undefined
      ? JSON.stringify(normalizeBenefits(rawBenefits))
      : (current.benefits_json || '[]');
    const rawPrice = data.pricePerChild ?? data.price_per_child ?? data.price;
    const nextCode = data.code !== undefined
      ? (String(data.code).trim().toUpperCase() || current.code)
      : current.code;
    this.db.prepare(`
      UPDATE portal_school_visit_programs
      SET code = ?, title = ?, description = ?, audience = ?, duration_minutes = ?,
          max_participants = ?, price = ?, includes_json = ?, benefits_json = ?, status = ?, order_num = ?, category = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextCode,
      data.title !== undefined ? String(data.title).trim() : current.title,
      data.description !== undefined ? String(data.description).trim() : current.description,
      data.audience !== undefined ? String(data.audience).trim() : current.audience,
      totalMinutes,
      (data.maxParticipants ?? data.max_participants) !== undefined
        ? Math.max(1, parseInt(data.maxParticipants ?? data.max_participants, 10) || 100)
        : current.max_participants,
      rawPrice !== undefined ? Math.max(0, parseInt(rawPrice, 10) || 0) : (current.price || 0),
      includes,
      benefitsJson,
      data.status !== undefined ? (data.status === 'inactive' ? 'inactive' : 'active') : current.status,
      (data.orderNum ?? data.order_num) !== undefined
        ? parseInt(data.orderNum ?? data.order_num, 10) || 0
        : current.order_num,
      data.category !== undefined && categoryFor(data.category) ? data.category : (current.category || null),
      nowIso(),
      id
    );
    return this.findProgram(id);
  }

  deleteProgram(id) {
    const used = this.db.prepare(
      'SELECT COUNT(*) AS total FROM portal_school_visits WHERE program_id = ?'
    ).get(id).total;
    if (used > 0) {
      const error = new Error('Program sudah dipakai permintaan. Nonaktifkan saja.');
      error.statusCode = 409;
      throw error;
    }
    return this.db.prepare('DELETE FROM portal_school_visit_programs WHERE id = ?').run(id).changes > 0;
  }

  schoolChildren(schoolId) {
    return this.db.prepare(`
      SELECT c.id, c.name, c.class_name, c.gender, c.nisn, c.teacher_id, t.name AS teacher_name
      FROM portal_children c
      JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE COALESCE(c.school_id, t.school_id) = ? AND c.access_code_active = 1
      ORDER BY c.class_name, c.name
    `).all(schoolId).map((row) => ({
      id: row.id,
      name: row.name,
      className: row.class_name,
      gender: row.gender,
      nisn: row.nisn,
      teacherId: row.teacher_id,
      teacherName: row.teacher_name,
    }));
  }

  /** Guru aktif di sekolah untuk dipilih sebagai guru pendamping. */
  teacherOptions(schoolId) {
    if (!schoolId) return [];
    return this.db.prepare(`
      SELECT id, name, assigned_class FROM portal_teachers
      WHERE school_id = ? AND status = 'active'
      ORDER BY name COLLATE NOCASE
    `).all(schoolId).map((t) => ({ id: t.id, name: t.name, assignedClass: t.assigned_class || null }));
  }

  companionTeachersForVisit(row) {
    const ids = safeJson(row.companion_teacher_ids, []);
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    return this.db.prepare(`SELECT id, name, assigned_class FROM portal_teachers WHERE id IN (${placeholders}) ORDER BY name`)
      .all(...ids)
      .map((t) => ({ id: t.id, name: t.name, assignedClass: t.assigned_class || null }));
  }

  /** Simpan guru pendamping & kebutuhan fasilitas (dipanggil setelah pengajuan dibuat). */
  saveVisitPreparation(visitId, schoolId, { companionTeacherIds, facilityNeeds } = {}) {
    const allowedTeachers = new Set(this.teacherOptions(schoolId).map((t) => Number(t.id)));
    const companions = [...new Set((Array.isArray(companionTeacherIds) ? companionTeacherIds : [])
      .map((id) => parseInt(id, 10))
      .filter((id) => allowedTeachers.has(id)))].slice(0, 20);
    const options = this.getFacilityOptions();
    const needs = [...new Set((Array.isArray(facilityNeeds) ? facilityNeeds : [])
      .map((code) => String((code && code.code) || code || '').trim().toLowerCase()))]
      .map((code) => options.find((f) => f.code === code && f.active))
      .filter(Boolean)
      .map((f) => ({ code: f.code, label: f.label }));
    this.db.prepare(`
      UPDATE portal_school_visits SET companion_teacher_ids = ?, facility_needs_json = ?, updated_at = ? WHERE id = ?
    `).run(JSON.stringify(companions), JSON.stringify(needs), nowIso(), visitId);
  }

  childrenForVisit(row) {
    const ids = safeJson(row.child_ids, []);
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    return this.db.prepare(`
      SELECT c.id, c.name, c.class_name, c.gender, c.nisn, c.teacher_id, t.name AS teacher_name
      FROM portal_children c LEFT JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE c.id IN (${placeholders})
      ORDER BY c.class_name, c.name
    `).all(...ids).map((child) => ({
      id: child.id,
      name: child.name,
      className: child.class_name,
      gender: child.gender,
      nisn: child.nisn,
      teacherId: child.teacher_id,
      teacherName: child.teacher_name,
    }));
  }

  shapeRequest(row, { publicSafe = false } = {}) {
    if (!row) return null;
    const activities = row.program_includes ? normalizeActivities(row.program_includes) : [];
    const programPrice = Number(row.program_price) || 0;
    const participants = Number(row.participants) || 0;
    const unitPrice = Number(row.unit_price) || programPrice;
    const subtotal = Number(row.subtotal) || (unitPrice * participants);
    const adminFee = Number(row.admin_fee) || 0;
    const totalPrice = Number(row.price) || (subtotal + adminFee);
    const method = findPaymentMethod(row.payment_method);
    const paymentScheme = row.payment_scheme === 'dp' ? 'dp' : 'full';
    const dpPercent = Number(row.dp_percent) || PAYMENT_SOP.dpPercent;
    const dpAmount = paymentScheme === 'dp'
      ? (Number(row.dp_amount) || Math.round((totalPrice * dpPercent) / 100))
      : 0;
    const paymentStatus = row.payment_status || 'unpaid';
    const paidAmount = paymentStatus === 'paid' || paymentStatus === 'waived'
      ? totalPrice
      : (Number(row.paid_amount) || (paymentStatus === 'dp_paid' ? dpAmount : 0));
    const remainingAmount = Math.max(0, totalPrice - paidAmount);
    const dueNowAmount = (paymentStatus === 'paid' || paymentStatus === 'waived')
      ? 0
      : (paymentScheme === 'dp' && !row.dp_paid_at && paymentStatus !== 'dp_paid'
        ? dpAmount
        : remainingAmount);
    const paymentStage = (paymentStatus === 'paid' || paymentStatus === 'waived')
      ? 'completed'
      : (paymentScheme === 'dp'
        ? (row.dp_paid_at || paymentStatus === 'dp_paid' ? 'settlement' : 'dp')
        : 'full');

    const program = row.program_title ? {
      id: row.program_id,
      code: row.program_code,
      title: row.program_title,
      durationMinutes: activities.length > 0
        ? sumActivityMinutes(activities, row.program_duration)
        : (Number(row.program_duration) || 90),
      price: programPrice,
      pricePerChild: programPrice,
      activities,
      benefits: normalizeBenefits(row.program_benefits, row.program_code),
      includes: activities.map((a) => a.activity),
    } : null;
    // Guru Kidversa yang ditugaskan admin untuk memandu & menilai kunjungan.
    const assignedTeacher = row.assigned_teacher_name ? {
      id: row.assigned_teacher_id,
      name: row.assigned_teacher_name,
      email: row.assigned_teacher_email,
    } : null;
    return {
      id: row.id,
      requestCode: row.request_code,
      schoolId: row.school_id || null,
      schoolName: row.school_name,
      schoolAddress: row.school_address,
      schoolLatitude: row.school_latitude != null ? Number(row.school_latitude) : null,
      schoolLongitude: row.school_longitude != null ? Number(row.school_longitude) : null,
      city: row.city,
      picName: row.pic_name,
      picEmail: row.pic_email,
      picPhone: row.pic_phone,
      program,
      preferredDate: row.preferred_date,
      preferredTime: row.preferred_time,
      participants,
      children: this.childrenForVisit(row),
      organizerType: row.organizer_type || 'sekolah',
      organizerLabel: (ORGANIZER_TYPES.find((o) => o.code === (row.organizer_type || 'sekolah')) || ORGANIZER_TYPES[1]).label,
      bookedByUser: Boolean(row.booked_by_teacher_id) && !row.school_id,
      participantList: publicSafe ? [] : safeJson(row.participants_json, []),
      invoiceToken: publicSafe ? null : this.ensureInvoiceToken(row),
      letterNumber: this.ensureLetterNumber(row),
      whatsapp: publicSafe ? null : {
        status: row.wa_status || null,
        sentAt: row.wa_sent_at || null,
        note: row.wa_note || null,
        withPdf: Boolean(row.wa_with_pdf),
        target: row.wa_target || null,
      },
      companionTeachers: publicSafe ? [] : this.companionTeachersForVisit(row),
      facilityNeeds: this.shapeFacilityNeeds(row.facility_needs_json),
      classLevel: row.class_level,
      notes: row.notes,
      unitPrice,
      pricePerChild: unitPrice,
      subtotal,
      adminFee,
      price: totalPrice,
      totalAmount: totalPrice,
      paymentScheme,
      dpPercent,
      dpAmount,
      paidAmount,
      remainingAmount,
      dueNowAmount,
      paymentStage,
      dpPaidAt: row.dp_paid_at || null,
      paymentMethod: row.payment_method || (method ? method.code : null),
      paymentChannelLabel: row.payment_channel_label || (method ? method.label : 'Transfer Bank'),
      paymentTarget: row.payment_target || null,
      instructions: method ? method.instructions : [],
      paymentIsQris: Boolean(method && method.isQris && method.code === row.payment_method),
      qrisImageUrl: method && method.isQris && method.code === row.payment_method ? method.imageUrl : null,
      paymentStatus,
      paymentCode: row.payment_code || null,
      invoiceNumber: row.payment_code || `INV-${row.request_code}`,
      proofReference: row.proof_reference || null,
      proofNote: row.proof_note || null,
      proofImage: publicSafe ? null : (row.proof_image || null),
      hasProofImage: Boolean(row.proof_image),
      proofHash: row.proof_hash || null,
      proofPurgedAt: row.proof_purged_at || null,
      proofPurged: Boolean(row.proof_purged_at),
      paidAmountReported: row.paid_amount_reported || null,
      transferDate: row.transfer_date || null,
      rejectionReason: row.rejection_reason || null,
      expiresAt: row.expires_at || null,
      paidAt: row.paid_at || null,
      status: row.status,
      assignedTeacher,
      scheduledDate: row.scheduled_date,
      scheduledTime: row.scheduled_time,
      adminNotes: row.admin_notes,
      payer: row.payer === 'orang_tua' ? 'orang_tua' : 'sekolah',
      payerLabel: row.payer === 'orang_tua' ? 'Iuran orang tua per anak' : 'Dibayar sekolah',
      parentCollection: row.payer === 'orang_tua' ? this.parentCollection(row) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Rekap iuran orang tua (dimuat saat dibutuhkan agar tidak ada require melingkar). */
  parentCollection(row) {
    try {
      // eslint-disable-next-line global-require
      const parentOrders = require('./parent-order.model');
      return parentOrders.schoolVisitCollection(row);
    } catch (err) {
      return null;
    }
  }

  baseSelect() {
    return `
      SELECT v.*, p.code AS program_code, p.title AS program_title,
             p.duration_minutes AS program_duration, p.price AS program_price,
             p.includes_json AS program_includes, p.benefits_json AS program_benefits,
             at.name AS assigned_teacher_name, at.email AS assigned_teacher_email
      FROM portal_school_visits v
      LEFT JOIN portal_school_visit_programs p ON p.id = v.program_id
      LEFT JOIN portal_teachers at ON at.id = v.assigned_teacher_id
    `;
  }

  /** Cek tanggal terhadap jadwal layanan (hari buka, libur, H-minus, kuota). */
  validatePreferredDate(preferredDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate || '')) throw new Error('Pilih tanggal kunjungan.');
    const cfg = this.getScheduleConfig();
    const dow = new Date(`${preferredDate}T00:00:00Z`).getUTCDay();
    const dayInfo = DAY_NAME_BY_INDEX[dow];
    if (!cfg.openDays.includes(dow)) {
      throw new Error(`Kidversa School Visit tutup pada hari ${dayInfo ? dayInfo.name : '-'}. Layanan tersedia setiap hari: ${cfg.openDayNames.join(', ')}.`);
    }
    if (cfg.closedDates.includes(preferredDate)) throw new Error(`Tanggal ${preferredDate} libur layanan Kidversa.`);
    const todayUtc = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const daysAhead = Math.round((Date.parse(`${preferredDate}T00:00:00Z`) - todayUtc) / 86400000);
    if (daysAhead < cfg.minLeadDays) throw new Error(`Pemesanan paling lambat H-${cfg.minLeadDays} sebelum tanggal kunjungan.`);
    if (this.countBookedOnDate(preferredDate) >= cfg.maxVisitsPerDay) {
      throw new Error(`Kuota tanggal ${preferredDate} sudah penuh. Pilih tanggal lain.`);
    }
  }

  /**
   * Pemesanan oleh user (tanpa harus terhubung ke sekolah): komunitas,
   * lembaga, keluarga, dll. Peserta diisi manual seperti tiket wisata.
   */
  createUserRequest(data, user) {
    if (!user) {
      const err = new Error('Masuk terlebih dahulu untuk memesan.');
      err.statusCode = 401;
      throw err;
    }
    const program = this.findProgram(parseInt(data.programId ?? data.program_id, 10));
    if (!program || program.status !== 'active') throw new Error('Topik School Visit tidak ditemukan atau tidak aktif.');
    const organizerType = ORGANIZER_TYPES.some((o) => o.code === data.organizerType) ? data.organizerType : 'komunitas';
    const orgName = String(data.organizerName || '').trim();
    if (orgName.length < 3) throw new Error('Isi nama komunitas / lembaga (minimal 3 huruf).');
    const address = String(data.address || '').trim();
    const city = String(data.city || '').trim();
    if (address.length < 5 || city.length < 2) throw new Error('Isi alamat lengkap dan kota lokasi kegiatan.');
    const picName = String(data.picName || user.name || '').trim();
    const picPhone = String(data.picPhone || '').replace(/[^0-9+]/g, '');
    if (picPhone.replace(/\D/g, '').length < 8) throw new Error('Isi nomor WhatsApp penanggung jawab (minimal 8 digit).');
    const picEmail = String(data.picEmail || user.email || '').trim() || null;

    const rawList = Array.isArray(data.participants) ? data.participants : [];
    const participants = rawList.map((p, i) => ({
      no: i + 1,
      fullName: String(p.fullName || p.name || '').trim().slice(0, 80),
      gender: ['L', 'P'].includes(p.gender) ? p.gender : '',
      age: Number.isInteger(Number(p.age)) ? Number(p.age) : null,
    }));
    if (participants.length === 0) throw new Error('Isi minimal satu peserta.');
    if (participants.length > program.max_participants) {
      throw new Error(`Jumlah peserta melebihi kapasitas topik (${program.max_participants}).`);
    }
    const bad = participants.findIndex((p) => p.fullName.length < 2 || !p.gender || p.age === null || p.age < 0 || p.age > 120);
    if (bad >= 0) throw new Error(`Peserta ${bad + 1}: lengkapi nama, jenis kelamin, dan umur.`);

    const preferredDate = String(data.preferredDate || '').slice(0, 10);
    this.validatePreferredDate(preferredDate);
    const preferredTime = String(data.preferredTime || '').trim();
    if (!this.getScheduleConfig().timeSlots.includes(preferredTime)) throw new Error('Pilih jam kunjungan yang tersedia.');

    let code = makeRequestCode();
    let guard = 0;
    while (this.findRequestByCode(code) && guard < 20) { code = makeRequestCode(); guard += 1; }
    const timestamp = nowIso();
    const unitPrice = Math.max(0, Number(program.price) || 0);
    const subtotal = unitPrice * participants.length;
    const method = findPaymentMethod(data.paymentMethod);
    if (!method) throw new Error('Rekening atau QRIS pembayaran belum tersedia. Hubungi Admin Kidversa.');
    const adminFee = method ? (Number(method.adminFee) || 0) : 0;
    const totalPrice = subtotal + adminFee;
    const paymentScheme = String(data.paymentScheme || 'full') === 'dp' ? 'dp' : 'full';
    const dpPercent = PAYMENT_SOP.dpPercent;
    const dpAmount = paymentScheme === 'dp' ? Math.round((totalPrice * dpPercent) / 100) : 0;
    const ages = participants.map((p) => p.age);
    const ageLabel = `Usia ${Math.min(...ages)}${Math.max(...ages) !== Math.min(...ages) ? `-${Math.max(...ages)}` : ''} tahun`;

    const inserted = this.db.prepare(`
      INSERT INTO portal_school_visits
        (request_code, school_id, school_name, school_address, city, pic_name, pic_email, pic_phone,
         program_id, preferred_date, preferred_time, participants, child_ids, class_level, notes,
         unit_price, subtotal, admin_fee, price, payment_scheme, dp_percent, dp_amount, paid_amount, payment_stage,
         payment_method, payment_channel_label, payment_target,
         payment_status, payment_code, expires_at, status, created_at, updated_at,
         organizer_type, booked_by_teacher_id, participants_json)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'unpaid', ?, ?, 'submitted', ?, ?, ?, ?, ?)
    `).run(
      code, orgName, address, city, picName, picEmail, picPhone,
      program.id, preferredDate, preferredTime, participants.length, ageLabel,
      String(data.notes || '').trim() || null,
      unitPrice, subtotal, adminFee, totalPrice, paymentScheme, dpPercent, dpAmount,
      paymentScheme === 'dp' ? 'dp' : 'full',
      method.code, method.label, makePaymentTarget(method, null),
      `INV-${code}`, new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      timestamp, timestamp,
      organizerType, user.id, JSON.stringify(participants)
    );
    const lat = Number(data.latitude);
    const lng = Number(data.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) {
      this.db.prepare('UPDATE portal_school_visits SET school_latitude = ?, school_longitude = ? WHERE id = ?')
        .run(Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6, inserted.lastInsertRowid);
    }
    return this.findRequestById(inserted.lastInsertRowid);
  }

  /** Token acak (192 bit) untuk tautan invoice; dibuat sekali bila belum ada. */
  ensureInvoiceToken(row) {
    if (!row || !row.id) return null;
    if (row.invoice_token) return row.invoice_token;
    const token = crypto.randomBytes(24).toString('base64url');
    this.db.prepare('UPDATE portal_school_visits SET invoice_token = ? WHERE id = ? AND invoice_token IS NULL').run(token, row.id);
    const saved = this.db.prepare('SELECT invoice_token FROM portal_school_visits WHERE id = ?').get(row.id);
    row.invoice_token = saved ? saved.invoice_token : token;
    return row.invoice_token;
  }

  // ======================================================================
  // RUANG & FASILITAS yang diminta Kidversa (dikelola Admin, dicentang guru)
  // ======================================================================
  getFacilityOptions({ activeOnly = false } = {}) {
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'facility_options'").get();
    const saved = row ? safeJson(row.value, null) : null;
    const list = (Array.isArray(saved) ? saved : FACILITY_OPTIONS.map((f) => ({ ...f, active: true })))
      .map((f) => ({
        code: String(f.code || '').trim().toLowerCase(),
        label: String(f.label || '').trim(),
        note: String(f.note || '').trim(),
        active: f.active !== false,
      }))
      .filter((f) => f.code && f.label);
    return activeOnly ? list.filter((f) => f.active) : list;
  }

  saveFacilityOptions(items) {
    if (!Array.isArray(items)) {
      const err = new Error('Daftar fasilitas tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    const used = new Set();
    const list = items.map((item) => {
      const label = String((item && item.label) || '').trim().slice(0, 60);
      if (!label) {
        const err = new Error('Nama ruang/fasilitas wajib diisi.');
        err.statusCode = 400;
        throw err;
      }
      let code = String((item && item.code) || '').trim().toLowerCase()
        || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'fasilitas';
      const base = code;
      let n = 2;
      while (used.has(code)) { code = `${base}_${n}`; n += 1; }
      used.add(code);
      return { code, label, note: String((item && item.note) || '').trim().slice(0, 120), active: item.active !== false };
    }).slice(0, 40);
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('facility_options', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(list));
    return this.getFacilityOptions();
  }

  /** Data lama menyimpan kode saja; data baru menyimpan {code,label}. */
  shapeFacilityNeeds(raw) {
    const options = this.getFacilityOptions();
    return safeJson(raw, [])
      .map((item) => {
        if (item && typeof item === 'object') return item.code && item.label ? { code: item.code, label: item.label } : null;
        const found = options.find((f) => f.code === item) || FACILITY_OPTIONS.find((f) => f.code === item);
        return found ? { code: found.code, label: found.label } : null;
      })
      .filter(Boolean);
  }

  // ======================================================================
  // QRIS (dikelola Admin; gambar QR diunggah)
  // ======================================================================
  listQris({ includeInactive = false } = {}) {
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'qris_accounts'").get();
    const list = (row ? safeJson(row.value, []) : []).map((q) => ({
      code: q.code,
      label: q.label || 'QRIS',
      merchantName: q.merchantName || '',
      image: q.image || null,
      active: q.active !== false && Boolean(q.image),
      enabled: q.active !== false,
      updatedAt: q.updatedAt || null,
      category: 'QRIS',
      isQris: true,
      isBankTransfer: false,
      adminFee: 0,
      imageUrl: q.image ? `/api/v1/school-visit/qris/${encodeURIComponent(q.code)}/image?v=${encodeURIComponent(q.updatedAt || '')}` : null,
      instructions: [
        'Buka aplikasi mobile banking atau e-wallet yang mendukung QRIS.',
        'Pindai kode QRIS di halaman ini, lalu masukkan nominal sesuai tagihan.',
        'Simpan bukti pembayaran, lalu unggah di halaman ini.',
      ],
    }));
    return includeInactive ? list : list.filter((q) => q.active);
  }

  findQris(code) {
    return this.listQris({ includeInactive: true }).find((q) => q.code === String(code || '').toUpperCase()) || null;
  }

  saveQris(list) {
    const clean = list.map((q) => ({
      code: q.code, label: q.label, merchantName: q.merchantName, image: q.image, active: q.enabled !== false && q.active !== false, updatedAt: q.updatedAt,
    }));
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('qris_accounts', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(clean));
  }

  upsertQris(code, patch) {
    const all = this.listQris({ includeInactive: true }).map((q) => ({ ...q, active: q.enabled }));
    const label = patch.label !== undefined ? String(patch.label || '').trim().slice(0, 60) : undefined;
    const merchantName = patch.merchantName !== undefined ? String(patch.merchantName || '').trim().slice(0, 80) : undefined;
    let item = code ? all.find((q) => q.code === code) : null;
    if (code && !item) {
      const err = new Error('QRIS tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (!item) {
      if (!patch.image) {
        const err = new Error('Unggah gambar QRIS terlebih dahulu.');
        err.statusCode = 400;
        throw err;
      }
      let n = all.length + 1;
      while (all.some((q) => q.code === `QRIS_${n}`)) n += 1;
      item = { code: `QRIS_${n}`, label: label || 'QRIS Kidversa', merchantName: merchantName || '', image: null, active: true };
      all.push(item);
    }
    if (label !== undefined) item.label = label || 'QRIS Kidversa';
    if (merchantName !== undefined) item.merchantName = merchantName;
    if (patch.active !== undefined) item.active = patch.active === true || patch.active === 'true' || patch.active === '1';
    const previousImage = item.image;
    if (patch.image) item.image = patch.image;
    item.updatedAt = nowIso();
    this.saveQris(all);
    return { item: this.findQris(item.code), previousImage: patch.image ? previousImage : null };
  }

  deleteQris(code) {
    const all = this.listQris({ includeInactive: true }).map((q) => ({ ...q, active: q.enabled }));
    const item = all.find((q) => q.code === code);
    if (!item) return null;
    this.saveQris(all.filter((q) => q.code !== code));
    return item;
  }

  /**
   * Nomor surat invoice otomatis: 001/KDV-SV/INV/XII/2026.
   * Urutan dihitung per tahun dan dibuat sekali saja untuk tiap pengajuan.
   */
  ensureLetterNumber(row) {
    if (!row || !row.id) return null;
    if (row.letter_number) return row.letter_number;
    const created = new Date(row.created_at || Date.now());
    const date = Number.isNaN(created.getTime()) ? new Date() : created;
    const year = date.getFullYear();
    const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][date.getMonth()];
    const key = `letter_seq_${year}`;
    const assign = this.db.transaction(() => {
      const fresh = this.db.prepare('SELECT letter_number FROM portal_school_visits WHERE id = ?').get(row.id);
      if (fresh && fresh.letter_number) return fresh.letter_number;
      const seqRow = this.db.prepare('SELECT value FROM portal_school_visit_meta WHERE key = ?').get(key);
      let seq = (seqRow ? parseInt(seqRow.value, 10) || 0 : 0) + 1;
      let number = '';
      const taken = this.db.prepare('SELECT 1 FROM portal_school_visits WHERE letter_number = ?');
      do {
        number = `${String(seq).padStart(3, '0')}/KDV-SV/INV/${roman}/${year}`;
        if (!taken.get(number)) break;
        seq += 1;
      } while (seq < 100000);
      this.db.prepare(`
        INSERT INTO portal_school_visit_meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(key, String(seq));
      this.db.prepare('UPDATE portal_school_visits SET letter_number = ? WHERE id = ?').run(number, row.id);
      return number;
    });
    row.letter_number = assign();
    return row.letter_number;
  }

  // ======================================================================
  // TANDA TANGAN INVOICE (diunggah Admin, tampil di PDF invoice)
  // ======================================================================
  getInvoiceSignature() {
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'invoice_signature'").get();
    const saved = row ? safeJson(row.value, {}) : {};
    return {
      image: saved.image || null,
      name: String(saved.name || '').trim(),
      title: String(saved.title || '').trim() || 'Admin Kidversa',
      city: String(saved.city || '').trim() || 'Bandung',
      updatedAt: saved.updatedAt || null,
    };
  }

  saveInvoiceSignature(patch) {
    const current = this.getInvoiceSignature();
    const next = {
      image: patch.image !== undefined ? patch.image : current.image,
      name: patch.name !== undefined ? String(patch.name || '').trim().slice(0, 80) : current.name,
      title: patch.title !== undefined ? String(patch.title || '').trim().slice(0, 80) : current.title,
      city: patch.city !== undefined ? String(patch.city || '').trim().slice(0, 60) : current.city,
      updatedAt: nowIso(),
    };
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('invoice_signature', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(next));
    return this.getInvoiceSignature();
  }

  /** Penanda tangan Surat Kunjungan (CEO Kidversa), terpisah dari invoice. */
  getLetterSigner() {
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'visit_letter_signer'").get();
    const saved = row ? safeJson(row.value, {}) : {};
    return {
      image: saved.image || null,
      name: String(saved.name || '').trim(),
      title: String(saved.title || '').trim() || 'CEO Kidversa',
      city: String(saved.city || '').trim() || 'Bandung',
      updatedAt: saved.updatedAt || null,
    };
  }

  saveLetterSigner(patch) {
    const current = this.getLetterSigner();
    const next = {
      image: patch.image !== undefined ? patch.image : current.image,
      name: patch.name !== undefined ? String(patch.name || '').trim().slice(0, 80) : current.name,
      title: patch.title !== undefined ? String(patch.title || '').trim().slice(0, 80) : current.title,
      city: patch.city !== undefined ? String(patch.city || '').trim().slice(0, 60) : current.city,
      updatedAt: nowIso(),
    };
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('visit_letter_signer', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(next));
    return this.getLetterSigner();
  }

  findRequestByInvoiceToken(token) {
    const clean = String(token || '').trim();
    if (!/^[A-Za-z0-9_-]{32}$/.test(clean)) return null;
    const row = this.db.prepare(`${this.baseSelect()} WHERE v.invoice_token = ?`).get(clean);
    return row ? this.shapeRequest(row) : null;
  }

  /** Catat hasil kiriman invoice WhatsApp. */
  recordWhatsApp(id, result) {
    this.db.prepare(`
      UPDATE portal_school_visits
      SET wa_status = ?, wa_sent_at = ?, wa_note = ?, wa_with_pdf = ?, wa_target = ?
      WHERE id = ?
    `).run(result.sent ? 'sent' : 'failed', nowIso(), result.error || null, result.withPdf ? 1 : 0, result.target || null, id);
    return this.findRequestById(id);
  }

  /** Pesanan yang dibuat user ini (tanpa sekolah). */
  listByUser(teacherId) {
    if (!teacherId) return [];
    return this.db.prepare(`${this.baseSelect()} WHERE v.booked_by_teacher_id = ? ORDER BY v.created_at DESC`)
      .all(teacherId)
      .map((row) => {
        const shaped = this.shapeRequest(row);
        shaped.assessmentProgress = this.assessmentSummary(shaped.id);
        return shaped;
      });
  }

  createRequest(data) {
    const actor = data.headmaster || data.teacher || null;
    const schoolId = parseInt(data.schoolId || data.school_id || (actor && actor.school_id), 10);
    const school = schoolId ? schoolModel.findById(schoolId) : null;
    if (!school) throw new Error('Sekolah tidak ditemukan.');
    if (!actor) throw new Error('Masuk ke akun sekolah atau kepala sekolah untuk mengajukan School Visit.');

    const program = this.findProgram(parseInt(data.programId || data.program_id, 10));
    if (!program || program.status !== 'active') throw new Error('Program School Visit tidak ditemukan atau tidak aktif.');

    const requestedIds = Array.isArray(data.childIds || data.child_ids)
      ? data.childIds || data.child_ids
      : safeJson(data.childIds || data.child_ids, []);
    const childIds = [...new Set(requestedIds.map((id) => parseInt(id, 10)).filter(Number.isFinite))];
    if (childIds.length === 0) throw new Error('Pilih minimal satu anak dari sekolah.');
    if (childIds.length > program.max_participants) {
      throw new Error(`Jumlah anak melebihi kapasitas program (${program.max_participants}).`);
    }
    const schoolChildren = new Map(this.schoolChildren(schoolId).map((child) => [Number(child.id), child]));
    const selected = childIds.map((id) => schoolChildren.get(Number(id))).filter(Boolean);
    if (selected.length !== childIds.length) {
      throw new Error('Ada anak yang bukan milik sekolah ini.');
    }

    const preferredDate = String(data.preferredDate || data.preferred_date || '').slice(0, 10);
    if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
      throw new Error('Tanggal pilihan tidak valid.');
    }
    if (preferredDate) {
      const cfg = this.getScheduleConfig();
      const dow = new Date(`${preferredDate}T00:00:00Z`).getUTCDay();
      const dayInfo = DAY_NAME_BY_INDEX[dow];
      if (!cfg.openDays.includes(dow)) {
        throw new Error(
          `Kidversa School Visit tutup pada hari ${dayInfo ? dayInfo.name : '-'}. Layanan tersedia setiap hari: ${cfg.openDayNames.join(', ')}.`
        );
      }
      if (cfg.closedDates.includes(preferredDate)) {
        throw new Error(`Tanggal ${preferredDate} ditandai tutup/libur oleh Admin Kidversa.`);
      }
      const todayUtc = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
      const daysAhead = Math.round((Date.parse(`${preferredDate}T00:00:00Z`) - todayUtc) / 86400000);
      if (daysAhead < cfg.minLeadDays) {
        throw new Error(`Pengajuan School Visit paling lambat H-${cfg.minLeadDays} sebelum tanggal kunjungan. Pilih tanggal yang lebih jauh.`);
      }
      const bookedCount = this.countBookedOnDate(preferredDate);
      if (bookedCount >= cfg.maxVisitsPerDay) {
        throw new Error(`Kuota School Visit pada tanggal ${preferredDate} sudah penuh (${cfg.maxVisitsPerDay}/${cfg.maxVisitsPerDay}). Silakan pilih tanggal lain.`);
      }
    }

    let code = makeRequestCode();
    let guard = 0;
    while (this.findRequestByCode(code) && guard < 20) {
      code = makeRequestCode();
      guard += 1;
    }

    const timestamp = nowIso();
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const classes = [...new Set(selected.map((child) => child.className).filter(Boolean))].join(', ');
    const payer = String(data.payer || '').trim().toLowerCase() === 'orang_tua' ? 'orang_tua' : 'sekolah';
    const unitPrice = Math.max(0, Number(program.price) || 0);
    const subtotal = unitPrice * selected.length;
    const method = findPaymentMethod(data.paymentMethod || data.payment_method);
    if (!method) throw new Error('Rekening atau QRIS pembayaran belum tersedia. Hubungi Admin Kidversa.');
    // Iuran orang tua: tiap orang tua membayar bagian anaknya, tanpa biaya admin sekolah.
    const adminFee = payer === 'orang_tua' ? 0 : (method ? (Number(method.adminFee) || 0) : 0);
    const totalPrice = subtotal + adminFee;
    const paymentScheme = payer === 'orang_tua'
      ? 'full'
      : (String(data.paymentScheme || data.payment_scheme || 'full').trim().toLowerCase() === 'dp' ? 'dp' : 'full');
    const dpPercent = PAYMENT_SOP.dpPercent;
    const dpAmount = paymentScheme === 'dp' ? Math.round((totalPrice * dpPercent) / 100) : 0;
    const paymentStage = paymentScheme === 'dp' ? 'dp' : 'full';
    const paymentTarget = makePaymentTarget(method, schoolId);
    const picName = String(data.picName || data.pic_name || actor.name || 'Kepala Sekolah').trim();
    const picPhone = String(data.picPhone || data.pic_phone || actor.phone || school.phone || '').trim() || null;
    const picEmail = String(data.picEmail || data.pic_email || actor.email || school.email || '').trim() || null;

    const inserted = this.db.prepare(`
      INSERT INTO portal_school_visits
        (request_code, school_id, school_name, school_address, city, pic_name, pic_email, pic_phone,
         program_id, preferred_date, preferred_time, participants, child_ids, class_level, notes,
         unit_price, subtotal, admin_fee, price, payment_scheme, dp_percent, dp_amount, paid_amount, payment_stage,
         payment_method, payment_channel_label, payment_target,
         payment_status, payment_code, expires_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'unpaid', ?, ?, 'submitted', ?, ?)
    `).run(
      code,
      school.id,
      school.name,
      school.address || null,
      school.city || null,
      picName,
      picEmail,
      picPhone,
      program.id,
      preferredDate || null,
      String(data.preferredTime || data.preferred_time || '').trim() || null,
      selected.length,
      JSON.stringify(childIds),
      classes || null,
      String(data.notes || '').trim() || null,
      unitPrice,
      subtotal,
      adminFee,
      totalPrice,
      paymentScheme,
      dpPercent,
      dpAmount,
      paymentStage,
      method.code,
      method.label,
      paymentTarget,
      `INV-${code}`,
      expiresAt,
      timestamp,
      timestamp
    );
    // Titik koordinat sekolah: disimpan di pengajuan & diingat untuk sekolah.
    const lat = Number(data.school_latitude ?? data.schoolLatitude);
    const lng = Number(data.school_longitude ?? data.schoolLongitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      && !(lat === 0 && lng === 0)) {
      const la = Math.round(lat * 1e6) / 1e6;
      const ln = Math.round(lng * 1e6) / 1e6;
      this.db.prepare('UPDATE portal_school_visits SET school_latitude = ?, school_longitude = ? WHERE id = ?')
        .run(la, ln, inserted.lastInsertRowid);
      this.db.prepare('UPDATE portal_schools SET latitude = ?, longitude = ? WHERE id = ?').run(la, ln, school.id);
    }
    if (payer === 'orang_tua') {
      this.db.prepare(`
        UPDATE portal_school_visits SET payer = 'orang_tua', payment_status = ?, expires_at = NULL WHERE id = ?
      `).run(totalPrice === 0 ? 'paid' : 'parent_collect', inserted.lastInsertRowid);
    }
    const companionTeacherIds = data.companionTeacherIds || data.companion_teacher_ids;
    const facilityNeeds = data.facilityNeeds || data.facility_needs;
    if (companionTeacherIds || facilityNeeds) {
      this.saveVisitPreparation(inserted.lastInsertRowid, school.id, { companionTeacherIds, facilityNeeds });
    }
    return this.findRequestById(inserted.lastInsertRowid);
  }

  confirmPayment(codeOrId, schoolId, {
    proofReference,
    proofNote,
    proofImage,
    paidAmountReported,
    transferDate,
    stage: formStage = null,
    payIntent = null,
  }) {
    const raw = /^\d+$/.test(String(codeOrId))
      ? this.db.prepare('SELECT * FROM portal_school_visits WHERE id = ?').get(parseInt(codeOrId, 10))
      : this.db.prepare('SELECT * FROM portal_school_visits WHERE request_code = ? OR payment_code = ?')
        .get(String(codeOrId || '').trim().toUpperCase(), String(codeOrId || '').trim().toUpperCase());

    // Pesanan pribadi (tanpa sekolah) hanya bisa dikonfirmasi pemesannya (schoolId kosong).
    const privateBooking = raw && !raw.school_id && raw.booked_by_teacher_id;
    if (!raw || (schoolId && raw.school_id && Number(raw.school_id) !== Number(schoolId)) || (privateBooking && schoolId)) {
      const err = new Error('Pengajuan School Visit tidak ditemukan untuk sekolah ini.');
      err.statusCode = 404;
      throw err;
    }
    if (['paid', 'waived'].includes(raw.payment_status)) {
      throw new Error('Tagihan ini sudah diverifikasi lunas.');
    }
    if (raw.status !== 'approved') {
      const err = new Error(raw.status === 'submitted'
        ? 'Pembayaran dibuka setelah Admin Kidversa menyetujui School Visit. Anda akan menerima WhatsApp berisi tagihan.'
        : 'School Visit ini tidak sedang menunggu pembayaran.');
      err.statusCode = 409;
      throw err;
    }
    if (raw.payer === 'orang_tua') {
      throw new Error('School Visit ini dibayar orang tua per anak melalui Portal Orang Tua, sekolah tidak perlu mengunggah bukti.');
    }

    const ref = String(proofReference || '').trim();
    const note = String(proofNote || '').trim();
    const img = proofImage ? String(proofImage).trim() : null;
    if (!img) {
      throw new Error('Unggah foto bukti transfer.');
    }

    let proofHash = null;
    if (img) {
      const checked = validateProofImage(img);
      proofHash = checked.hash;
    }

    // "Lunasi sekaligus" saat masih tahap DP: ubah skema menjadi lunas 100%.
    if (payIntent === 'full' && raw.payment_scheme === 'dp' && !raw.dp_paid_at && raw.payment_status !== 'dp_paid') {
      this.db.prepare("UPDATE portal_school_visits SET payment_scheme = 'full', dp_amount = 0, payment_stage = 'full', updated_at = ? WHERE id = ?")
        .run(nowIso(), raw.id);
      raw.payment_scheme = 'full';
      raw.dp_amount = 0;
    }
    const isDpScheme = raw.payment_scheme === 'dp';
    const isSettlement = isDpScheme && (raw.payment_status === 'dp_paid' || Boolean(raw.dp_paid_at));
    const stage = isDpScheme ? (isSettlement ? 'settlement' : 'dp') : 'full';
    // Form bukti dibedakan: bukti DP tidak bisa dikirim lewat form pelunasan dan sebaliknya.
    const STAGE_LABEL = { dp: 'DP 50%', settlement: 'pelunasan sisa', full: 'pembayaran lunas' };
    if (formStage && ['dp', 'settlement', 'full'].includes(formStage) && payIntent !== 'full' && formStage !== stage) {
      const err = new Error(`Saat ini tagihan menunggu bukti ${STAGE_LABEL[stage]}. Gunakan form bukti yang sesuai.`);
      err.statusCode = 400;
      throw err;
    }
    const dpAmount = Number(raw.dp_amount) || Math.round(((Number(raw.price) || 0) * (Number(raw.dp_percent) || 50)) / 100);
    const defaultStageAmount = stage === 'dp'
      ? dpAmount
      : stage === 'settlement'
        ? Math.max(0, (Number(raw.price) || 0) - (Number(raw.paid_amount) || dpAmount))
        : (Number(raw.price) || 0);

    const timestamp = nowIso();
    this.db.prepare(`
      UPDATE portal_school_visits
      SET payment_status = 'waiting_verification',
          payment_stage = ?,
          proof_reference = COALESCE(?, proof_reference),
          proof_note = COALESCE(?, proof_note),
          proof_image = COALESCE(?, proof_image),
          proof_hash = COALESCE(?, proof_hash),
          proof_purged_at = CASE WHEN ? IS NOT NULL THEN NULL ELSE proof_purged_at END,
          paid_amount_reported = COALESCE(?, paid_amount_reported),
          transfer_date = COALESCE(?, transfer_date),
          rejection_reason = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(
      stage,
      ref || null,
      note || null,
      img || null,
      proofHash || null,
      img || null,
      paidAmountReported ? parseInt(paidAmountReported, 10) : defaultStageAmount,
      transferDate ? String(transferDate).slice(0, 10) : timestamp.slice(0, 10),
      timestamp,
      raw.id
    );

    return this.findRequestById(raw.id);
  }

  listBySchool(schoolId, schoolName = null) {
    if (!schoolId && !schoolName) return [];
    const rows = schoolId
      ? this.db.prepare(`${this.baseSelect()} WHERE v.school_id = ? OR LOWER(v.school_name) = LOWER(?) ORDER BY v.created_at DESC`)
        .all(schoolId, String(schoolName || ''))
      : this.db.prepare(`${this.baseSelect()} WHERE LOWER(v.school_name) = LOWER(?) ORDER BY v.created_at DESC`)
        .all(String(schoolName || ''));
    return rows.map((row) => {
      const shaped = this.shapeRequest(row);
      shaped.assessmentProgress = this.assessmentSummary(shaped.id);
      return shaped;
    });
  }

  findRequestById(id) {
    const row = this.db.prepare(`${this.baseSelect()} WHERE v.id = ?`).get(id);
    return this.shapeRequest(row);
  }

  findRequestByCode(code, { publicSafe = false } = {}) {
    const normalized = String(code || '').trim().toUpperCase();
    const row = this.db.prepare(`${this.baseSelect()} WHERE v.request_code = ? OR v.payment_code = ?`)
      .get(normalized, normalized);
    return this.shapeRequest(row, { publicSafe });
  }

  shapeIndicator(row) {
    if (!row) return null;
    const def = DEFAULT_SCHOOL_VISIT_INDICATORS.find((d) => d.code === row.code);
    const badgeName = row.badge_name || (def && def.badgeName) || row.name;
    const badgeColor = row.badge_color || (def && def.badgeColor) || '#4E1D69';
    const badgeSize = row.badge_size || '5cm x 5cm';
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      programId: row.program_id || null,
      programCode: row.program_code || null,
      programTitle: row.program_title || null,
      badgeName,
      badgeColor,
      badgeSize,
      badgeImage: row.badge_image || null,
      hasBadgeImage: Boolean(row.badge_image),
      badgeUrl: row.badge_image ? `/api/v1/school-visit/indicators/${row.id}/badge?v=${encodeURIComponent(row.updated_at || '')}` : null,
      badgeMinStars: clampMinStars(row.badge_min_stars),
      bestLabel: 'Bintang 5',
      starCriteria: normalizeCriteria(row.star_criteria_json),
      ...(() => {
        const r = this.rubricOf(row);
        return { rubric: r.levels.map((description, level) => ({ level, description })), rubricMax: r.levels.length - 1, rubricCustom: r.custom };
      })(),
      orderNum: row.order_num,
      active: Boolean(row.active),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  ensureIndicators() {
    const seeded = this.db.prepare(
      "SELECT value FROM portal_school_visit_meta WHERE key = 'indicators_seeded'"
    ).get();
    if (seeded) return;
    const count = this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visit_indicators').get().total;
    if (count > 0) {
      this.db.prepare(`
        INSERT INTO portal_school_visit_meta (key, value) VALUES ('indicators_seeded', '1')
        ON CONFLICT(key) DO UPDATE SET value = '1'
      `).run();
      return;
    }
    const timestamp = nowIso();
    const insert = this.db.prepare(`
      INSERT INTO portal_school_visit_indicators
        (code, name, description, badge_name, badge_color, badge_size, order_num, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    const run = this.db.transaction(() => {
      for (const item of DEFAULT_SCHOOL_VISIT_INDICATORS) {
        insert.run(
          item.code,
          item.name,
          item.description,
          item.badgeName || item.name,
          item.badgeColor || '#4E1D69',
          item.badgeSize || '5cm x 5cm',
          item.orderNum,
          timestamp,
          timestamp
        );
      }
      this.db.prepare(`
        INSERT INTO portal_school_visit_meta (key, value) VALUES ('indicators_seeded', '1')
        ON CONFLICT(key) DO UPDATE SET value = '1'
      `).run();
    });
    run();
  }

  listIndicators({ activeOnly = false, programId = null } = {}) {
    this.ensureIndicators();
    this.ensureRubricSchema();
    const conditions = [];
    const params = [];
    if (activeOnly) conditions.push('i.active = 1');
    if (programId) {
      conditions.push('(i.program_id IS NULL OR i.program_id = ?)');
      params.push(parseInt(programId, 10));
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.prepare(`
      SELECT i.*, p.code AS program_code, p.title AS program_title
      FROM portal_school_visit_indicators i
      LEFT JOIN portal_school_visit_programs p ON p.id = i.program_id
      ${where}
      ORDER BY CASE WHEN i.program_id IS NOT NULL THEN 0 ELSE 1 END, i.order_num, i.id
    `).all(...params);
    return rows.map((row) => this.shapeIndicator(row));
  }

  findIndicator(id) {
    this.ensureRubricSchema();
    return this.db.prepare(`
      SELECT i.*, p.code AS program_code, p.title AS program_title
      FROM portal_school_visit_indicators i
      LEFT JOIN portal_school_visit_programs p ON p.id = i.program_id
      WHERE i.id = ?
    `).get(id) || null;
  }

  createIndicator(data) {
    const timestamp = nowIso();
    const code = String(data.code || '').trim().toUpperCase()
      || `SVI-${Math.random().toString(36).toUpperCase().slice(2, 6)}`;
    const rawProgramId = data.programId ?? data.program_id;
    const programId = rawProgramId ? parseInt(rawProgramId, 10) : null;
    const inserted = this.db.prepare(`
      INSERT INTO portal_school_visit_indicators
        (code, name, description, program_id, badge_name, badge_color, badge_size, order_num, active, star_criteria_json, badge_min_stars, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      String(data.name || '').trim(),
      String(data.description || '').trim() || null,
      Number.isFinite(programId) ? programId : null,
      String(data.badgeName || data.badge_name || '').trim() || String(data.name || '').trim(),
      String(data.badgeColor || data.badge_color || '#4E1D69').trim() || '#4E1D69',
      '5cm x 5cm',
      parseInt(data.orderNum ?? data.order_num, 10) || 0,
      data.active === false ? 0 : 1,
      JSON.stringify(normalizeCriteria(data.starCriteria ?? data.star_criteria)),
      clampMinStars(data.badgeMinStars ?? data.badge_min_stars),
      timestamp,
      timestamp
    );
    this.saveRubric(inserted.lastInsertRowid, data.rubric);
    return this.findIndicator(inserted.lastInsertRowid);
  }

  updateIndicator(id, data) {
    const current = this.findIndicator(id);
    if (!current) return null;
    const rawProg = data.programId !== undefined ? data.programId : data.program_id;
    const nextProgramId = rawProg !== undefined
      ? (rawProg ? parseInt(rawProg, 10) : null)
      : current.program_id;
    const nextBadgeName = (data.badgeName !== undefined || data.badge_name !== undefined)
      ? (String(data.badgeName ?? data.badge_name ?? '').trim() || null)
      : current.badge_name;
    const nextBadgeColor = (data.badgeColor !== undefined || data.badge_color !== undefined)
      ? (String(data.badgeColor ?? data.badge_color ?? '#4E1D69').trim() || '#4E1D69')
      : (current.badge_color || '#4E1D69');
    this.db.prepare(`
      UPDATE portal_school_visit_indicators
      SET code = ?, name = ?, description = ?, program_id = ?, badge_name = ?, badge_color = ?,
          badge_size = '5cm x 5cm', order_num = ?, active = ?, star_criteria_json = ?, badge_min_stars = ?, updated_at = ?
      WHERE id = ?
    `).run(
      data.code !== undefined ? String(data.code).trim().toUpperCase() : current.code,
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.description !== undefined ? String(data.description).trim() : current.description,
      Number.isFinite(nextProgramId) ? nextProgramId : null,
      nextBadgeName,
      nextBadgeColor,
      (data.orderNum ?? data.order_num) !== undefined
        ? parseInt(data.orderNum ?? data.order_num, 10) || 0
        : current.order_num,
      data.active !== undefined ? (data.active ? 1 : 0) : current.active,
      (data.starCriteria ?? data.star_criteria) !== undefined
        ? JSON.stringify(normalizeCriteria(data.starCriteria ?? data.star_criteria))
        : (current.star_criteria_json || '[]'),
      (data.badgeMinStars ?? data.badge_min_stars) !== undefined
        ? clampMinStars(data.badgeMinStars ?? data.badge_min_stars)
        : clampMinStars(current.badge_min_stars),
      nowIso(),
      id
    );
    this.saveRubric(id, data.rubric);
    return this.findIndicator(id);
  }

  // ======================================================================
  // SKALA BINTANG (arti bintang 1-5), dikelola Admin
  // ======================================================================
  getStarScale() {
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'star_scale'").get();
    const saved = row ? safeJson(row.value, []) : [];
    return STAR_SCALE.map((item, i) => {
      const s = Array.isArray(saved) ? saved[i] || {} : {};
      return {
        stars: item.stars,
        label: String(s.label || '').trim() || item.label,
        description: String(s.description || '').trim(),
      };
    });
  }

  starLabels() {
    return this.getStarScale().reduce((acc, item) => ({ ...acc, [item.stars]: item.label }), {});
  }

  updateStarScale(levels) {
    const list = Array.isArray(levels) ? levels : [];
    const next = STAR_SCALE.map((item, i) => {
      const src = list.find((l) => Number(l && l.stars) === item.stars) || list[i] || {};
      const label = String(src.label || '').trim().slice(0, 40);
      if (!label) {
        const err = new Error(`Arti bintang ${item.stars} wajib diisi.`);
        err.statusCode = 400;
        throw err;
      }
      return { stars: item.stars, label, description: String(src.description || '').trim().slice(0, 160) };
    });
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('star_scale', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(next));
    // Label pada penilaian yang sudah ada ikut diperbarui.
    const update = this.db.prepare('UPDATE portal_school_visit_assessments SET scale = ? WHERE stars = ?');
    next.forEach((item) => update.run(item.label, item.stars));
    return this.getStarScale();
  }

  setIndicatorBadge(id, fileName) {
    const current = this.findIndicator(id);
    if (!current) return null;
    this.db.prepare(
      "UPDATE portal_school_visit_indicators SET badge_image = ?, badge_size = '5cm x 5cm', updated_at = ? WHERE id = ?"
    ).run(fileName, nowIso(), id);
    return this.findIndicator(id);
  }

  clearIndicatorBadge(id) {
    const current = this.findIndicator(id);
    if (!current) return null;
    this.db.prepare(
      'UPDATE portal_school_visit_indicators SET badge_image = NULL, updated_at = ? WHERE id = ?'
    ).run(nowIso(), id);
    return this.findIndicator(id);
  }

  deleteIndicator(id) {
    const used = this.db.prepare(
      'SELECT COUNT(*) AS total FROM portal_school_visit_assessments WHERE indicator_id = ?'
    ).get(id).total;
    if (used > 0) {
      const error = new Error('Misi sudah memiliki penilaian. Nonaktifkan saja.');
      error.statusCode = 409;
      throw error;
    }
    return this.db.prepare('DELETE FROM portal_school_visit_indicators WHERE id = ?').run(id).changes > 0;
  }

  assessmentRows(visitId) {
    return this.db.prepare(`
      SELECT a.*, i.code AS indicator_code, i.name AS indicator_name, i.order_num
      FROM portal_school_visit_assessments a
      JOIN portal_school_visit_indicators i ON i.id = a.indicator_id
      WHERE a.visit_id = ?
      ORDER BY i.order_num, i.id
    `).all(visitId);
  }

  assessmentSummary(visitId) {
    const visitRow = this.db.prepare('SELECT program_id FROM portal_school_visits WHERE id = ?').get(visitId);
    const progId = visitRow ? visitRow.program_id : null;
    const total = progId
      ? this.db.prepare(
        'SELECT COUNT(*) AS total FROM portal_school_visit_indicators WHERE active = 1 AND (program_id IS NULL OR program_id = ?)'
      ).get(progId).total
      : this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visit_indicators WHERE active = 1').get().total;
    const assessed = this.db.prepare(`
      SELECT COUNT(*) AS total
      FROM portal_school_visit_assessments a
      JOIN portal_school_visit_indicators i ON i.id = a.indicator_id
      WHERE a.visit_id = ? AND i.active = 1 AND (i.program_id IS NULL OR i.program_id = ?)
    `).get(visitId, progId || -1).total;
    return { total, assessed, complete: total > 0 && assessed >= total };
  }

  listRequests({ status = null, assignedTeacherId = null } = {}) {
    const conditions = [];
    const params = [];
    if (status) { conditions.push('v.status = ?'); params.push(status); }
    if (assignedTeacherId) { conditions.push('v.assigned_teacher_id = ?'); params.push(assignedTeacherId); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db.prepare(`${this.baseSelect()} ${where} ORDER BY v.created_at DESC`).all(...params);
    return rows.map((row) => {
      const request = this.shapeRequest(row);
      request.assessmentProgress = this.assessmentSummary(request.id);
      return request;
    });
  }

  saveAssessment(visitId, entries, teacher) {
    const visit = this.findRequestById(visitId);
    if (!visit) {
      const error = new Error('School Visit tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    if (!visit.assignedTeacher || Number(visit.assignedTeacher.id) !== Number(teacher.id)) {
      const error = new Error('Anda bukan guru yang ditugaskan pada School Visit ini.');
      error.statusCode = 403;
      throw error;
    }
    if (!['approved', 'completed'].includes(visit.status)) {
      const error = new Error('School Visit belum disetujui admin.');
      error.statusCode = 400;
      throw error;
    }

    const timestamp = nowIso();
    const upsert = this.db.prepare(`
      INSERT INTO portal_school_visit_assessments
        (visit_id, indicator_id, score, scale, stars, note, completed, assessed_by, assessed_by_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(visit_id, indicator_id) DO UPDATE SET
        score = excluded.score,
        scale = excluded.scale,
        stars = excluded.stars,
        note = excluded.note,
        completed = excluded.completed,
        assessed_by = excluded.assessed_by,
        assessed_by_name = excluded.assessed_by_name,
        updated_at = excluded.updated_at
    `);
    const labels = this.starLabels();
    const run = this.db.transaction(() => {
      for (const entry of entries || []) {
        const indicator = this.findIndicator(parseInt(entry.indicatorId ?? entry.indicator_id, 10));
        if (!indicator || !indicator.active) {
          const error = new Error('Misi School Visit tidak ditemukan atau tidak aktif.');
          error.statusCode = 400;
          throw error;
        }
        const rawStars = parseInt(entry.stars, 10);
        const stars = rawStars >= 1 && rawStars <= 5
          ? rawStars
          : (entry.score !== undefined ? LEGACY_SCORE_TO_STARS[Math.max(0, Math.min(3, parseInt(entry.score, 10) || 0))] : 0);
        if (!stars) continue;
        upsert.run(
          visitId,
          indicator.id,
          STARS_TO_SCORE[stars],
          labels[stars],
          stars,
          String(entry.note || '').trim() || null,
          1,
          teacher.id,
          teacher.name,
          timestamp,
          timestamp
        );
      }
    });
    run();
    return this.detailForTeacher(teacher.id, visitId);
  }

  // ======================================================================
  // BINTANG PER ANAK & E-RAPOR SCHOOL VISIT
  // ======================================================================
  childStarRows(visitId) {
    return this.db.prepare('SELECT child_id, indicator_id, stars FROM portal_school_visit_child_stars WHERE visit_id = ?').all(visitId);
  }

  /** Map childId -> { indicatorId: stars } untuk bintang khusus anak. */
  childStarMap(visitId) {
    const map = {};
    this.childStarRows(visitId).forEach((r) => {
      if (!map[r.child_id]) map[r.child_id] = {};
      map[r.child_id][r.indicator_id] = r.stars;
    });
    return map;
  }

  /** Simpan bintang khusus satu anak. stars null/0 = kembali ke bintang kelompok. */
  saveChildStars(visitId, childId, entries, teacher) {
    const visit = this.findRequestById(visitId);
    if (!visit) {
      const error = new Error('School Visit tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    if (!visit.assignedTeacher || Number(visit.assignedTeacher.id) !== Number(teacher.id)) {
      const error = new Error('Anda bukan guru yang ditugaskan pada School Visit ini.');
      error.statusCode = 403;
      throw error;
    }
    const ids = safeJson(this.db.prepare('SELECT child_ids FROM portal_school_visits WHERE id = ?').get(visitId).child_ids, []).map(Number);
    if (!ids.includes(Number(childId))) {
      const error = new Error('Anak ini bukan peserta School Visit tersebut.');
      error.statusCode = 400;
      throw error;
    }
    const upsert = this.db.prepare(`
      INSERT INTO portal_school_visit_child_stars (visit_id, child_id, indicator_id, stars, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(visit_id, child_id, indicator_id) DO UPDATE SET stars = excluded.stars, updated_at = excluded.updated_at
    `);
    const remove = this.db.prepare('DELETE FROM portal_school_visit_child_stars WHERE visit_id = ? AND child_id = ? AND indicator_id = ?');
    const ts = nowIso();
    this.db.transaction(() => {
      (entries || []).forEach((e) => {
        const indicatorId = parseInt(e.indicatorId ?? e.indicator_id, 10);
        if (!indicatorId) return;
        const stars = parseInt(e.stars, 10);
        if (stars >= 1 && stars <= 5) upsert.run(visitId, childId, indicatorId, stars, ts);
        else remove.run(visitId, childId, indicatorId);
      });
    })();
    return this.detailForTeacher(teacher.id, visitId);
  }

  /** Data E-Rapor satu anak pada satu School Visit. */
  childReport(visitId, childId) {
    const visit = this.findRequestById(visitId);
    if (!visit) return null;
    const ids = safeJson(this.db.prepare('SELECT child_ids FROM portal_school_visits WHERE id = ?').get(visitId).child_ids, []).map(Number);
    if (!ids.includes(Number(childId))) return null;
    const child = this.db.prepare(`
      SELECT c.id, c.name, c.class_name, c.nisn, t.name AS teacher_name
      FROM portal_children c LEFT JOIN portal_teachers t ON t.id = c.teacher_id WHERE c.id = ?
    `).get(childId);
    if (!child) return null;
    const labels = this.starLabels();
    const group = new Map(this.assessmentRows(visitId).map((a) => [a.indicator_id, a]));
    const own = this.childStarMap(visitId)[childId] || {};
    const lv = this.childLevelMap(visitId)[childId] || {};
    const indicators = this.listIndicators({ activeOnly: false, programId: visit.program ? visit.program.id : null })
      .filter((ind) => ind.active || group.has(ind.id) || own[ind.id] || lv[ind.id]);
    const missions = indicators.map((ind) => {
      const g = group.get(ind.id);
      const r = lv[ind.id];
      const stars = r ? r.stars : (own[ind.id] || (g ? starsOf(g) : 0) || 0);
      const assessed = Boolean(r) || stars > 0;
      // Deskripsi rubrik pada tingkat terpilih (data lama: tingkat = bintang).
      const levelDesc = r
        ? (((ind.rubric || [])[r.level] || {}).description || '')
        : (stars ? ((ind.starCriteria || [])[stars - 1] || '') : '');
      return {
        id: ind.id,
        code: ind.code,
        name: ind.name,
        stars,
        assessed,
        level: r ? r.level : null,
        levelMax: r ? r.max : null,
        label: assessed ? (levelDesc || labels[Math.round(stars)] || '') : 'Belum dinilai',
        criteria: levelDesc,
        personal: Boolean(own[ind.id] || r),
        note: g && g.note ? g.note : '',
        badgeName: ind.badgeName,
        badgeColor: ind.badgeColor,
        badgeUrl: ind.badgeUrl,
        badgeFile: ind.badgeImage,
        badgeMinStars: ind.badgeMinStars,
        badgeEarned: stars >= ind.badgeMinStars,
      };
    });
    const rated = missions.filter((m) => m.assessed);
    return {
      visitId: visit.id,
      code: visit.requestCode,
      organizer: 'Kidversa',
      programTitle: visit.program ? visit.program.title : 'Kidversa School Visit',
      programCode: visit.program ? visit.program.code : '',
      date: visit.scheduledDate || visit.preferredDate,
      time: visit.scheduledTime || visit.preferredTime || '',
      schoolName: visit.schoolName,
      city: visit.city || '',
      guideName: visit.assignedTeacher ? visit.assignedTeacher.name : '',
      status: visit.status,
      child: { id: child.id, name: child.name, className: child.class_name || '', nisn: child.nisn || '', teacherName: child.teacher_name || '' },
      missions,
      totalStars: Math.round(rated.reduce((s, m) => s + m.stars, 0) * 2) / 2,
      maxStars: missions.length * 5,
      badgesEarned: missions.filter((x) => x.badgeEarned).length,
      average: rated.length ? Math.round((rated.reduce((s, m) => s + m.stars, 0) / rated.length) * 10) / 10 : 0,
      starScale: this.getStarScale(),
    };
  }

  /**
   * Daftar E-Rapor untuk sekolah. teacherId diisi = hanya anak yang dipegang
   * guru tersebut. Hanya School Visit berstatus selesai.
   */
  eraporList(schoolId, { teacherId = null, schoolName = null } = {}) {
    const visits = this.listBySchool(schoolId, schoolName).filter((v) => v.status === 'completed');
    return visits.map((v) => {
      const children = (v.children || []).filter((c) => !teacherId || Number(c.teacherId) === Number(teacherId));
      return {
        id: v.id,
        code: v.requestCode,
        programTitle: v.program ? v.program.title : 'Kidversa School Visit',
        date: v.scheduledDate || v.preferredDate,
        guideName: v.assignedTeacher ? v.assignedTeacher.name : '',
        children: children.map((c) => {
          const r = this.childReport(v.id, c.id);
          return {
            id: c.id,
            name: c.name,
            className: c.className || '',
            teacherName: c.teacherName || '',
            totalStars: r ? r.totalStars : 0,
            maxStars: r ? r.maxStars : 0,
            average: r ? r.average : 0,
          };
        }),
      };
    }).filter((v) => v.children.length > 0);
  }

  detailForTeacher(teacherId, visitId) {
    const visit = this.findRequestById(visitId);
    if (!visit) {
      const error = new Error('School Visit tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    if (!visit.assignedTeacher || Number(visit.assignedTeacher.id) !== Number(teacherId)) {
      const error = new Error('Anda tidak ditugaskan pada School Visit ini.');
      error.statusCode = 403;
      throw error;
    }
    const indicators = this.listIndicators({
      activeOnly: true,
      programId: visit.program ? visit.program.id : null,
    });
    const assessments = this.assessmentRows(visitId);
    const byId = new Map(assessments.map((item) => [item.indicator_id, item]));
    return {
      visit: { ...visit, assessmentProgress: this.assessmentSummary(visitId) },
      indicators: indicators.map((indicator) => {
        const assessed = byId.get(indicator.id);
        return {
          ...indicator,
          score: assessed ? assessed.score : null,
          scale: assessed ? assessed.scale : null,
          stars: assessed ? starsOf(assessed) : null,
          starLabel: assessed ? this.starLabels()[starsOf(assessed)] : null,
          note: assessed ? assessed.note : '',
          completed: assessed ? Boolean(assessed.completed) : false,
        };
      }),
      photos: this.listPhotos(visitId),
      maxPhotos: MAX_VISIT_PHOTOS,
      starScale: this.getStarScale(),
      children: visit.children || [],
      childStars: this.childStarMap(visitId),
    };
  }

  detailForAdmin(visitId) {
    const visit = this.findRequestById(visitId);
    if (!visit) return null;
    const indicators = this.listIndicators({
      activeOnly: true,
      programId: visit.program ? visit.program.id : null,
    });
    const assessments = this.assessmentRows(visitId);
    const byId = new Map(assessments.map((item) => [item.indicator_id, item]));
    return {
      visit: { ...visit, assessmentProgress: this.assessmentSummary(visitId) },
      indicators: indicators.map((indicator) => {
        const assessed = byId.get(indicator.id);
        return {
          ...indicator,
          score: assessed ? assessed.score : null,
          scale: assessed ? assessed.scale : null,
          stars: assessed ? starsOf(assessed) : null,
          starLabel: assessed ? this.starLabels()[starsOf(assessed)] : null,
          note: assessed ? assessed.note : '',
          completed: assessed ? Boolean(assessed.completed) : false,
        };
      }),
      photos: this.listPhotos(visitId),
      maxPhotos: MAX_VISIT_PHOTOS,
      starScale: this.getStarScale(),
    };
  }

  /**
   * Admin Kidversa membuat School Visit langsung untuk sebuah sekolah.
   * Aturan H-minus dan kuota harian boleh dilewati Admin; hari tutup tetap
   * diperingatkan kecuali Admin memilih tetap menjadwalkan.
   * paymentStatus: 'unpaid' (sekolah bayar lewat invoice), 'paid' (sudah
   * dibayar di luar sistem), 'waived' (gratis), 'parent_collect' (iuran orang tua).
   */
  adminCreate(data = {}) {
    const schoolId = parseInt(data.schoolId ?? data.school_id, 10);
    const school = schoolId ? schoolModel.findById(schoolId) : null;
    if (!school) {
      const err = new Error('Pilih sekolah tujuan School Visit.');
      err.statusCode = 400;
      throw err;
    }
    const date = String(data.date || data.scheduled_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const err = new Error('Tanggal kunjungan wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    const time = String(data.time || data.scheduled_time || '08:00').trim();
    if (!/^\d{2}:\d{2}$/.test(time)) {
      const err = new Error('Jam kunjungan tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    const cfg = this.getScheduleConfig();
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (!data.force && (!cfg.openDays.includes(dow) || cfg.closedDates.includes(date))) {
      const err = new Error('Tanggal ini termasuk hari tutup/libur pada pengaturan jadwal. Centang "Tetap jadwalkan" bila memang ingin dijadwalkan.');
      err.statusCode = 409;
      throw err;
    }
    const payStatus = ['unpaid', 'paid', 'waived', 'parent_collect'].includes(data.paymentStatus || data.payment_status)
      ? (data.paymentStatus || data.payment_status)
      : 'unpaid';
    const preTeacherId = parseInt(data.teacherId ?? data.teacher_id, 10);
    if (preTeacherId) {
      if (payStatus === 'unpaid') {
        const err = new Error('Guru pemandu bisa langsung ditugaskan bila pembayaran Lunas, Gratis, atau Iuran orang tua. Untuk "Sekolah bayar lewat invoice", kosongkan guru dulu.');
        err.statusCode = 400;
        throw err;
      }
      const certified = this.db.prepare(
        `SELECT 1 FROM portal_teachers t JOIN portal_teacher_trainings tt ON tt.teacher_id = t.id WHERE t.id = ? AND t.status = 'active' AND tt.course_type = 'school_visit' AND ${validity.certActiveSql('tt')}`
      ).get(preTeacherId);
      if (!certified) {
        const err = new Error('Guru pemandu harus punya sertifikat School Visit yang masih berlaku.');
        err.statusCode = 400;
        throw err;
      }
    }
    let created;
    try {
      created = this.createRequest({
        schoolId,
        headmaster: { name: 'Admin Kidversa', school_id: schoolId, phone: school.phone, email: school.email },
        programId: data.programId ?? data.program_id,
        childIds: data.childIds ?? data.child_ids,
        preferredDate: null,
        preferredTime: time,
        payer: payStatus === 'parent_collect' ? 'orang_tua' : 'sekolah',
        paymentMethod: data.paymentMethod || data.payment_method,
        picName: data.picName || data.pic_name || school.headmaster_name || 'PIC Sekolah',
        picPhone: data.picPhone || data.pic_phone,
        notes: data.notes,
      });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      throw err;
    }
    this.db.prepare(`
      UPDATE portal_school_visits
      SET preferred_date = ?, preferred_time = ?, admin_notes = ?, expires_at = NULL, updated_at = ?
      WHERE id = ?
    `).run(date, time, String(data.adminNotes || data.admin_notes || '').trim() || 'Dibuat oleh Admin Kidversa.', nowIso(), created.id);
    if (payStatus === 'paid' || payStatus === 'waived') {
      this.markPayment(created.id, { status: payStatus, adminNotes: null });
    }
    const teacherId = parseInt(data.teacherId ?? data.teacher_id, 10);
    if (teacherId) {
      return this.approve(created.id, { scheduledDate: date, scheduledTime: time, teacherId, adminNotes: data.adminNotes || data.admin_notes });
    }
    return this.findRequestById(created.id);
  }

  /** Ubah tanggal/jam/guru pemandu School Visit yang sudah disetujui. */
  reschedule(id, { date, time, teacherId }) {
    const request = this.findRequestById(id);
    if (!request) {
      const err = new Error('School Visit tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    const d = String(date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      const err = new Error('Tanggal tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    const t = String(time || request.scheduledTime || '08:00').trim();
    if (request.status === 'approved' && teacherId) {
      return this.approve(id, { scheduledDate: d, scheduledTime: t, teacherId, adminNotes: request.adminNotes });
    }
    this.db.prepare(`
      UPDATE portal_school_visits
      SET preferred_date = ?, preferred_time = ?,
          scheduled_date = CASE WHEN status = 'approved' THEN ? ELSE scheduled_date END,
          scheduled_time = CASE WHEN status = 'approved' THEN ? ELSE scheduled_time END,
          updated_at = ?
      WHERE id = ?
    `).run(d, t, d, t, nowIso(), id);
    return this.findRequestById(id);
  }

  approve(id, { scheduledDate, scheduledTime, teacherId, adminNotes }) {
    const request = this.findRequestById(id);
    if (!request) {
      const error = new Error('Permintaan School Visit tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    // Alur baru: Admin menyetujui dulu, baru sekolah membayar.
    if (request.status !== 'submitted') {
      const error = new Error('Permintaan ini sudah diproses.');
      error.statusCode = 409;
      throw error;
    }
    const teacher = this.db.prepare('SELECT * FROM portal_teachers WHERE id = ?')
      .get(parseInt(teacherId, 10));
    const certified = teacher && this.db.prepare(
      `SELECT 1 FROM portal_teacher_trainings WHERE teacher_id = ? AND course_type = 'school_visit' AND ${validity.certActiveSql()}`
    ).get(teacher.id);
    if (!teacher || teacher.status !== 'active' || !certified) {
      const error = new Error('Pilih Guru Pemandu dengan sertifikat School Visit yang masih berlaku.');
      error.statusCode = 400;
      throw error;
    }
    const date = String(scheduledDate || request.preferredDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const error = new Error('Tanggal pelaksanaan wajib diisi.');
      error.statusCode = 400;
      throw error;
    }
    const refused = require('./facilitator-limits.model') // eslint-disable-line global-require
      .refusal(teacher.id, { sourceType: 'school_visit', sourceId: parseInt(id, 10), date });
    if (refused) {
      const error = new Error(`${refused}. Ubah di menu Batas Fasilitator.`);
      error.statusCode = 409;
      throw error;
    }
    const time = String(scheduledTime || request.preferredTime || '08:00').trim();
    this.db.prepare(`
      UPDATE portal_school_visits
      SET status = 'approved', assigned_teacher_id = ?, scheduled_date = ?, scheduled_time = ?,
          admin_notes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      teacher.id,
      date,
      time,
      String(adminNotes || '').trim() || null,
      nowIso(),
      id
    );
    return this.findRequestById(id);
  }

  reject(id, { adminNotes }) {
    const request = this.findRequestById(id);
    if (!request) return null;
    this.db.prepare(`
      UPDATE portal_school_visits
      SET status = 'rejected', admin_notes = ?, updated_at = ?
      WHERE id = ?
    `).run(String(adminNotes || '').trim() || null, nowIso(), id);
    return this.findRequestById(id);
  }

  markPayment(id, { status, adminNotes, reason }) {
    const raw = this.db.prepare('SELECT * FROM portal_school_visits WHERE id = ?').get(id);
    if (!raw) return null;
    const timestamp = nowIso();

    if (status === 'rejected') {
      this.db.prepare(`
        UPDATE portal_school_visits
        SET payment_status = 'rejected', rejection_reason = ?, admin_notes = COALESCE(?, admin_notes), updated_at = ?
        WHERE id = ?
      `).run(String(reason || 'Bukti pembayaran belum sesuai.').trim(), String(adminNotes || '').trim() || null, timestamp, id);
      return this.findRequestById(id);
    }

    if (status === 'dp_paid') {
      const dpAmount = Number(raw.dp_amount) || Math.round(((Number(raw.price) || 0) * (Number(raw.dp_percent) || 50)) / 100);
      this.db.prepare(`
        UPDATE portal_school_visits
        SET payment_status = 'dp_paid',
            payment_scheme = 'dp',
            payment_stage = 'settlement',
            dp_amount = ?,
            paid_amount = ?,
            dp_paid_at = COALESCE(dp_paid_at, ?),
            proof_image = NULL,
            proof_purged_at = ?,
            rejection_reason = NULL,
            admin_notes = COALESCE(?, admin_notes),
            updated_at = ?
        WHERE id = ?
      `).run(dpAmount, dpAmount, timestamp, timestamp, String(adminNotes || '').trim() || null, timestamp, id);
      return this.findRequestById(id);
    }

    const paymentStatus = status === 'waived' ? 'waived' : 'paid';
    const finalPaidAmount = paymentStatus === 'waived' ? 0 : (Number(raw.price) || 0);
    this.db.prepare(`
      UPDATE portal_school_visits
      SET payment_status = ?,
          payment_stage = 'completed',
          paid_amount = ?,
          paid_at = ?,
          proof_image = NULL,
          proof_purged_at = ?,
          rejection_reason = NULL,
          admin_notes = COALESCE(?, admin_notes),
          updated_at = ?
      WHERE id = ?
    `).run(paymentStatus, finalPaidAmount, timestamp, timestamp, String(adminNotes || '').trim() || null, timestamp, id);
    return this.findRequestById(id);
  }

  complete(id) {
    const request = this.findRequestById(id);
    if (!request) return null;
    this.db.prepare(`
      UPDATE portal_school_visits SET status = 'completed', updated_at = ? WHERE id = ?
    `).run(nowIso(), id);
    return this.findRequestById(id);
  }

  // ======================================================================
  // PHOTOBOOTH SCHOOL VISIT (diambil guru pemandu, tampil di Eduventure Journey Digital anak)
  // ======================================================================
  listPhotos(visitId) {
    return this.db.prepare(`
      SELECT id, access_key, caption, taken_by_name, created_at
      FROM portal_school_visit_photos WHERE visit_id = ? ORDER BY created_at ASC, id ASC
    `).all(visitId).map((row) => ({
      id: row.id,
      url: `/api/v1/school-visit/photos/${row.id}/${row.access_key}`,
      caption: row.caption || '',
      takenBy: row.taken_by_name || '',
      createdAt: row.created_at,
    }));
  }

  addPhoto(visitId, image, teacher, caption = '') {
    const visit = this.findRequestById(visitId);
    if (!visit) {
      const error = new Error('School Visit tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    if (!visit.assignedTeacher || Number(visit.assignedTeacher.id) !== Number(teacher.id)) {
      const error = new Error('Anda bukan guru yang ditugaskan pada School Visit ini.');
      error.statusCode = 403;
      throw error;
    }
    if (!['approved', 'completed'].includes(visit.status)) {
      const error = new Error('Photobooth bisa dipakai setelah School Visit disetujui admin.');
      error.statusCode = 400;
      throw error;
    }
    const value = String(image || '');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) {
      const error = new Error('Foto tidak valid.');
      error.statusCode = 400;
      throw error;
    }
    if (value.length > 2500000) {
      const error = new Error('Ukuran foto terlalu besar.');
      error.statusCode = 400;
      throw error;
    }
    const total = this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visit_photos WHERE visit_id = ?').get(visitId).total;
    if (total >= MAX_VISIT_PHOTOS) {
      const error = new Error(`Maksimal ${MAX_VISIT_PHOTOS} foto per School Visit. Hapus foto lama dulu.`);
      error.statusCode = 409;
      throw error;
    }
    this.db.prepare(`
      INSERT INTO portal_school_visit_photos (visit_id, image, access_key, caption, taken_by, taken_by_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(visitId, value, crypto.randomBytes(12).toString('hex'), String(caption || '').trim().slice(0, 120) || null, teacher.id, teacher.name, nowIso());
    return this.detailForTeacher(teacher.id, visitId);
  }

  deletePhoto(visitId, photoId, teacher) {
    const detail = this.detailForTeacher(teacher.id, visitId);
    const changed = this.db.prepare('DELETE FROM portal_school_visit_photos WHERE id = ? AND visit_id = ?').run(photoId, visitId).changes;
    if (!changed) {
      const error = new Error('Foto tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }
    return { ...detail, photos: this.listPhotos(visitId) };
  }

  /** Gambar foto untuk tautan berkunci (id + kunci acak). */
  photoImage(photoId, accessKey) {
    const key = String(accessKey || '');
    if (!/^[a-f0-9]{24}$/.test(key)) return null;
    const row = this.db.prepare('SELECT image FROM portal_school_visit_photos WHERE id = ? AND access_key = ?').get(photoId, key);
    return row ? row.image : null;
  }

  teacherVisits(teacherId) {
    return this.listRequests({ assignedTeacherId: teacherId })
      .filter((item) => ['approved', 'completed'].includes(item.status))
      .map((item) => ({
        ...item,
        photoCount: this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visit_photos WHERE visit_id = ?').get(item.id).total,
      }));
  }

  countBookedOnDate(dateStr) {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS total
      FROM portal_school_visits
      WHERE COALESCE(scheduled_date, preferred_date) = ?
        AND status NOT IN ('rejected', 'cancelled')
    `).get(dateStr);
    return row ? row.total : 0;
  }

  getScheduleConfig() {
    this.ensurePrograms();
    const row = this.db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'schedule_config'").get();
    if (!row) {
      this.db.prepare(`
        INSERT INTO portal_school_visit_meta (key, value) VALUES ('schedule_config', ?)
        ON CONFLICT(key) DO NOTHING
      `).run(JSON.stringify(DEFAULT_SCHEDULE_CONFIG));
      return normalizeScheduleConfig(DEFAULT_SCHEDULE_CONFIG);
    }
    try {
      return normalizeScheduleConfig(JSON.parse(row.value));
    } catch (err) {
      return normalizeScheduleConfig(DEFAULT_SCHEDULE_CONFIG);
    }
  }

  updateScheduleConfig(data = {}) {
    this.ensurePrograms();
    const current = this.getScheduleConfig();
    if (Array.isArray(data.openDays) && data.openDays.length === 0) {
      const err = new Error('Minimal satu hari operasional School Visit harus diaktifkan.');
      err.statusCode = 400;
      throw err;
    }
    if (Array.isArray(data.timeSlots) && data.timeSlots.length === 0) {
      const err = new Error('Minimal satu slot jam kunjungan harus diaktifkan.');
      err.statusCode = 400;
      throw err;
    }
    const next = normalizeScheduleConfig({
      openDays: data.openDays !== undefined ? data.openDays : current.openDays,
      timeSlots: data.timeSlots !== undefined ? data.timeSlots : current.timeSlots,
      maxVisitsPerDay: data.maxVisitsPerDay !== undefined ? data.maxVisitsPerDay : current.maxVisitsPerDay,
      closedDates: data.closedDates !== undefined ? data.closedDates : current.closedDates,
      minLeadDays: data.minLeadDays !== undefined ? data.minLeadDays : current.minLeadDays,
      note: data.note !== undefined ? data.note : current.note,
    });
    this.db.prepare(`
      INSERT INTO portal_school_visit_meta (key, value) VALUES ('schedule_config', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify({
      openDays: next.openDays,
      timeSlots: next.timeSlots,
      maxVisitsPerDay: next.maxVisitsPerDay,
      closedDates: next.closedDates,
      minLeadDays: next.minLeadDays,
      note: next.note,
    }));
    return next;
  }

  getUpcomingAvailability(daysCount = 14) {
    const cfg = this.getScheduleConfig();
    const bookedRows = this.db.prepare(`
      SELECT COALESCE(scheduled_date, preferred_date) AS visit_date, COUNT(*) AS total
      FROM portal_school_visits
      WHERE COALESCE(scheduled_date, preferred_date) IS NOT NULL
        AND status NOT IN ('rejected', 'cancelled')
      GROUP BY COALESCE(scheduled_date, preferred_date)
    `).all();
    const bookedMap = new Map(bookedRows.map((r) => [r.visit_date, Number(r.total) || 0]));

    const now = new Date();
    const baseUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const result = [];
    for (let i = 0; i < daysCount; i += 1) {
      const d = new Date(baseUtc + i * 24 * 60 * 60 * 1000);
      const iso = d.toISOString().slice(0, 10);
      const dow = d.getUTCDay();
      const dayMeta = DAY_NAME_BY_INDEX[dow];
      const isOpenDay = cfg.openDays.includes(dow);
      const isClosedDate = cfg.closedDates.includes(iso);
      const bookedCount = bookedMap.get(iso) || 0;
      const remainingSlots = Math.max(0, cfg.maxVisitsPerDay - bookedCount);
      const tooSoon = i < cfg.minLeadDays;
      const available = isOpenDay && !isClosedDate && remainingSlots > 0 && !tooSoon;
      let reason = null;
      if (tooSoon) reason = `Lewat batas pengajuan H-${cfg.minLeadDays}`;
      else if (!isOpenDay) reason = `Hari ${dayMeta.name} tutup`;
      else if (isClosedDate) reason = 'Tanggal libur / tutup khusus';
      else if (remainingSlots <= 0) reason = 'Kuota penuh';

      result.push({
        date: iso,
        dayOfWeek: dow,
        dayName: dayMeta.name,
        dayShort: dayMeta.short,
        isOpenDay,
        isClosedDate,
        bookedCount,
        remainingSlots,
        maxVisitsPerDay: cfg.maxVisitsPerDay,
        tooSoon,
        available,
        reason,
      });
    }
    return result;
  }

  stats() {
    this.ensurePrograms();
    const programs = this.db.prepare("SELECT COUNT(*) AS total FROM portal_school_visit_programs WHERE status = 'active'").get().total;
    const requests = this.db.prepare('SELECT COUNT(*) AS total FROM portal_school_visits').get().total;
    const schools = this.db.prepare('SELECT COUNT(DISTINCT school_name) AS total FROM portal_school_visits').get().total;
    const teachers = this.db.prepare("SELECT COUNT(*) AS total FROM portal_teachers WHERE status = 'active'").get().total;
    const pendingPayment = this.db.prepare(
      "SELECT COUNT(*) AS total FROM portal_school_visits WHERE payment_status IN ('unpaid', 'waiting_verification', 'dp_paid')"
    ).get().total;
    const paidRevenue = this.db.prepare(`
      SELECT COALESCE(SUM(
        CASE
          WHEN paid_amount > 0 THEN paid_amount
          WHEN payment_status = 'paid' THEN price
          ELSE 0
        END
      ), 0) AS total
      FROM portal_school_visits
      WHERE payment_status IN ('paid', 'dp_paid')
    `).get().total;
    return { programs, requests, schools, teachers, pendingPayment, paidRevenue };
  }
}

const instance = new SchoolVisitModel();

module.exports = instance;
module.exports.SchoolVisitModel = SchoolVisitModel;
module.exports.normalizeActivities = normalizeActivities;
module.exports.PAYMENT_SOP = PAYMENT_SOP;
module.exports.FACILITY_OPTIONS = FACILITY_OPTIONS;
module.exports.schoolVisitPaymentMethods = schoolVisitPaymentMethods;
module.exports.STAR_SCALE = STAR_SCALE;
module.exports.starsFromLevel = starsFromLevel;
module.exports.normalizeRubric = normalizeRubric;
module.exports.STAR_LABEL = STAR_LABEL;
module.exports.LEGACY_SCORE_TO_STARS = LEGACY_SCORE_TO_STARS;
module.exports.SCHOOL_VISIT_CATEGORIES = SCHOOL_VISIT_CATEGORIES;
module.exports.ORGANIZER_TYPES = ORGANIZER_TYPES;
