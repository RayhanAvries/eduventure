/**
 * Konfigurasi Portal Nino & Nina Adventure.
 *
 * PRINSIP: PORTAL TIDAK TERIKAT PADA SATU VENUE.
 * Seluruh identitas dan alamat venue (sekarang BPBD Jawa Barat) dibaca dari
 * environment. Untuk mengganti ke eduwisata lain, cukup arahkan `VENUE_*` ke
 * folder/aplikasi venue yang baru — kode portal tidak perlu diubah.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv').config();

const ROOT = path.resolve(__dirname, '..', '..');

const DB_PATH = path.isAbsolute(process.env.PORTAL_DB_PATH || '')
  ? process.env.PORTAL_DB_PATH
  : path.join(ROOT, process.env.PORTAL_DB_PATH || 'storage/portal/portal.sqlite');

// Karakter anti-ambigu (tanpa 0/O dan 1/I/L) agar mudah dibaca jelas namun sulit ditebak/dicatat.
const ADMIN_KEY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function generateRandomAdminKey() {
  const bytes = crypto.randomBytes(16);
  let chars = '';
  for (let i = 0; i < 16; i += 1) {
    chars += ADMIN_KEY_ALPHABET[bytes[i] % ADMIN_KEY_ALPHABET.length];
  }
  return `KV-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

function adminKeyFilePath() {
  return path.join(path.dirname(DB_PATH), '.admin-access-key');
}

function resolveInitialAdminKey() {
  if (process.env.PORTAL_ADMIN_KEY && process.env.PORTAL_ADMIN_KEY.trim()) {
    return { key: process.env.PORTAL_ADMIN_KEY.trim(), source: 'env' };
  }
  const keyFile = adminKeyFilePath();
  try {
    if (fs.existsSync(keyFile)) {
      const stored = fs.readFileSync(keyFile, 'utf8').trim();
      if (stored.length >= 12) return { key: stored, source: 'file' };
    }
  } catch (err) { /* buat kode baru di bawah */ }
  const generated = generateRandomAdminKey();
  try {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch (err) { /* tetap pakai di memori bila read-only */ }
  return { key: generated, source: 'generated' };
}

const initialAdmin = resolveInitialAdminKey();

let pkgVersion = '0.0.0';
try {
  pkgVersion = require(path.join(ROOT, 'package.json')).version || pkgVersion;
} catch (err) {
  // package.json tidak terbaca: abaikan.
}

function toInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toList(value, fallback) {
  if (!value) return fallback;
  return String(value).split(',').map((item) => item.trim()).filter(Boolean);
}

function trimSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

/**
 * Daftar wisata (venue) yang dapat dipilih guru.
 *
 * Sumber utama: `PORTAL_VENUES` (JSON array). Bila tidak diisi, portal memakai
 * satu venue dari variabel `VENUE_*` — perilaku lama tetap berjalan.
 *
 * Contoh PORTAL_VENUES:
 * [{"code":"BPBD-JABAR","name":"BPBD Jawa Barat","kind":"Kesiapsiagaan Bencana",
 *   "baseUrl":"http://localhost:3000","integrationKey":"kunci_integrasi_bpbd_2026",
 *   "whatsapp":"081200000000"}]
 */
function buildVenues() {
  const raw = process.env.PORTAL_VENUES;
  if (raw !== undefined && raw.trim() === '[]') return [];
  if (raw && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const list = parsed
          .map((item, index) => ({
            code: String(item.code || `VENUE-${index + 1}`),
            name: String(item.name || `Wisata ${index + 1}`),
            kind: String(item.kind || 'Eduwisata'),
            baseUrl: trimSlash(item.baseUrl || ''),
            integrationKey: String(
              item.integrationKey || process.env.VENUE_INTEGRATION_KEY || 'kunci_integrasi_bpbd_2026'
            ),
            timeoutMs: toInt(item.timeoutMs, toInt(process.env.VENUE_TIMEOUT_MS, 20000)),
            whatsapp: String(item.whatsapp || ''),
            siteLabel: String(item.siteLabel || 'Basecamp'),
            description: item.description || null,
            city: item.city || null,
          }))
          .filter((item) => item.baseUrl);
        if (list.length > 0) return list;
      }
    } catch (err) {
      console.warn(`[Portal] PORTAL_VENUES tidak valid (${err.message}). Memakai VENUE_*.`);
    }
  }

  return [{
    code: process.env.VENUE_CODE || 'BPBD-JABAR',
    name: process.env.VENUE_NAME || 'BPBD Provinsi Jawa Barat',
    kind: process.env.VENUE_KIND || 'Eduwisata Kesiapsiagaan Bencana',
    baseUrl: trimSlash(process.env.VENUE_BASE_URL || 'http://localhost:3000'),
    integrationKey: process.env.VENUE_INTEGRATION_KEY || process.env.INTEGRATION_KEY || 'kunci_integrasi_bpbd_2026',
    timeoutMs: toInt(process.env.VENUE_TIMEOUT_MS, 20000),
    whatsapp: process.env.VENUE_WHATSAPP || '',
    siteLabel: process.env.VENUE_SITE_LABEL || 'Basecamp',
    description: null,
    city: null,
  }];
}

const venues = buildVenues();
const primaryVenue = venues[0] || {
  code: 'LOCAL',
  name: 'Venue Lokal',
  kind: 'Eduwisata',
  baseUrl: '',
  integrationKey: '',
  timeoutMs: 2000,
  whatsapp: '',
  siteLabel: 'Basecamp',
  description: null,
  city: null,
};

module.exports = {
  port: toInt(process.env.PORT, 3100),
  env: process.env.NODE_ENV || 'development',
  serviceName: 'School Monitoring (Portal Nino & Nina Adventure)',

  // Penanda versi & kontrak. Berguna memastikan proses yang berjalan memang
  // kode terbaru: lihat GET /api/v1/health -> .contract
  version: pkgVersion,
  contract: 'portal-2.1-register-text',

  // ---------------------------------------------------------------------
  // Identitas produk (tampil di UI; dapat diubah tanpa menyentuh kode).
  // ---------------------------------------------------------------------
  brand: {
    name: process.env.PORTAL_NAME || 'Nino & Nina Adventure',
    tagline: process.env.PORTAL_TAGLINE || 'Petualangan Siaga, Karakter Kuat',
    productName: process.env.PORTAL_PRODUCT || 'School Monitoring',
    locale: process.env.PORTAL_LOCALE || 'id-ID',
  },

  // ---------------------------------------------------------------------
  // Venue (tujuan kunjungan). `venues` mendukung banyak wisata sekaligus;
  // `venue` = wisata pertama (kompatibilitas kode lama).
  // ---------------------------------------------------------------------
  venues,
  venue: primaryVenue,
  hasExternalVenue: venues.length > 0,

  // ---------------------------------------------------------------------
  // Portal (layanan ini sendiri).
  // ---------------------------------------------------------------------
  portal: {
    baseUrl: trimSlash(process.env.PORTAL_BASE_URL || 'http://localhost:5173'),
    sessionSecret: process.env.PORTAL_SESSION_SECRET || 'nino-nina-portal-secret-change-me',
    cookieName: process.env.PORTAL_COOKIE_NAME || 'nn.portal.sid',
    sessionTtlMs: toInt(process.env.PORTAL_SESSION_TTL_HOURS, 12) * 60 * 60 * 1000,
    corsOrigins: toList(process.env.CORS_ORIGINS, [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]),
    maxUploadMb: toInt(process.env.PORTAL_MAX_UPLOAD_MB, 8),
  },

  // Penyimpanan lokal portal (data anak, catatan perilaku, dokumen).
  dbPath: DB_PATH,

  uploadsDir: path.isAbsolute(process.env.PORTAL_UPLOADS_DIR || '')
    ? process.env.PORTAL_UPLOADS_DIR
    : path.join(ROOT, process.env.PORTAL_UPLOADS_DIR || 'storage/portal/documents'),

  // Ollama untuk fitur bantuan PR orang tua (homework-ai.service).
  ai: {
    ollama: {
      baseUrl: trimSlash(process.env.OLLAMA_BASE_URL || 'http://localhost:11434'),
      model: process.env.OLLAMA_MODEL || 'qwen2.5:7b-instruct',
      timeoutMs: toInt(process.env.OLLAMA_TIMEOUT_MS, 120000),
      options: {
        temperature: 0.2,
        top_p: 0.85,
        repeat_penalty: 1.15,
        num_ctx: 4096,
        num_predict: 1200,
        stop: ['<|im_end|>'],
      },
    },
  },

  // ---------------------------------------------------------------------
  // WhatsApp: pengiriman otomatis (opsional). Bila gateway tidak diisi,
  // portal tetap menyediakan tautan wa.me manual.
  // ---------------------------------------------------------------------
  wa: {
    provider: (process.env.WA_PROVIDER || '').toLowerCase(), // 'fonnte' | 'gateway'
    token: process.env.FONNTE_TOKEN || process.env.WA_GATEWAY_TOKEN || '',
    gatewayUrl: trimSlash(process.env.WA_GATEWAY_URL || ''),
    sender: process.env.WA_SENDER || '',
  },

  // ---------------------------------------------------------------------
  // Superadmin Kidversa (/admin): kode akses acak berentropi tinggi.
  // ---------------------------------------------------------------------
  admin: {
    key: initialAdmin.key,
    keySource: initialAdmin.source,
    name: process.env.PORTAL_ADMIN_NAME || 'Superadmin Kidversa',
    rotateKey() {
      const nextKey = generateRandomAdminKey();
      this.key = nextKey;
      this.keySource = 'rotated';
      try {
        const keyFile = adminKeyFilePath();
        fs.mkdirSync(path.dirname(keyFile), { recursive: true });
        fs.writeFileSync(keyFile, `${nextKey}\n`, { encoding: 'utf8', mode: 0o600 });
      } catch (err) { /* abaikan bila tidak dapat menulis */ }
      return nextKey;
    },
  },

  // Kode akses orang tua.
  accessCode: {
    prefix: process.env.ACCESS_CODE_PREFIX || 'NN',
    length: toInt(process.env.ACCESS_CODE_LENGTH, 5),
  },
};
