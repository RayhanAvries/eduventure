const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getDatabase } = require('./database');
const { DEFAULT_INDICATORS } = require('../data/raport-indicators');

/**
 * VenueModel - pengelola wisata (mitra) di dalam portal.
 *
 * Semua data venue yang dikelola sendiri tersimpan di database portal:
 * profil venue, akun pengelola/guru pendamping, paket, dan jadwal kunjungan.
 * Pengajuan kunjungan sekolah memakai `booking_requests` yang sudah ada.
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function nowIso() {
  return new Date().toISOString();
}

function todayJakarta() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Jam sekarang (HH:MM) zona Asia/Jakarta. */
function nowTimeJakarta() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(11, 16);
}

const SESSION_AUDIENCES = ['semua', 'keluarga', 'umum', 'sekolah'];
function normSessionAudience(value) {
  return SESSION_AUDIENCES.includes(value) ? value : 'semua';
}

// ---------------------------------------------------------------------------
// Jadwal mingguan: Senin-Minggu, tiap hari punya jam sesi sendiri.
// Hari libur / tanggal khusus: tutup, buka seperti biasa, atau jam khusus.
// ---------------------------------------------------------------------------
const WEEKDAY_KEYS = ['1', '2', '3', '4', '5', '6', '0'];
const HOLIDAY_MODES = ['tutup', 'buka', 'khusus'];
const TIME_RE = /^\d{2}:\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeSlots(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((s) => {
      const pid = s && (s.packageId ?? s.package_id);
      const parsedPkg = pid !== undefined && pid !== null && pid !== '' ? parseInt(pid, 10) : null;
      return {
        title: String((s && s.title) || '').trim().slice(0, 80) || 'Sesi Kunjungan',
        start: String((s && (s.start || s.startTime)) || '').trim().slice(0, 5),
        end: String((s && (s.end || s.endTime)) || '').trim().slice(0, 5),
        quota: Math.min(10000, Math.max(1, parseInt(s && s.quota, 10) || 50)),
        audience: normSessionAudience(s && s.audience),
        packageId: Number.isFinite(parsedPkg) && parsedPkg > 0 ? parsedPkg : null,
      };
    })
    .filter((s) => TIME_RE.test(s.start) && TIME_RE.test(s.end) && s.end > s.start)
    .filter((s) => (seen.has(s.start) ? false : (seen.add(s.start), true)))
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 24);
}

function sanitizeWeekly(raw) {
  const src = raw && typeof raw === 'object' ? (raw.days || raw) : {};
  const days = {};
  WEEKDAY_KEYS.forEach((key) => {
    const d = src[key] || {};
    const slots = sanitizeSlots(d.slots);
    days[key] = { open: Boolean(d.open) && slots.length > 0, slots };
  });
  return { days };
}

function sanitizeHolidays(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((h) => ({
      date: String((h && h.date) || '').trim().slice(0, 10),
      name: String((h && h.name) || '').trim().slice(0, 80) || 'Hari libur',
      mode: HOLIDAY_MODES.includes(h && h.mode) ? h.mode : 'tutup',
      slots: sanitizeSlots(h && h.slots),
    }))
    .filter((h) => DATE_RE.test(h.date))
    .filter((h) => (seen.has(h.date) ? false : (seen.add(h.date), true)))
    .map((h) => (h.mode === 'khusus' ? h : { ...h, slots: [] }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 366);
}

function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(iso) {
  return String(new Date(`${iso}T00:00:00Z`).getUTCDay());
}

/** Jam sesi yang berlaku pada satu tanggal menurut jadwal mingguan + hari libur. */
function slotsForDate(weekly, holidays, date) {
  const holiday = holidays.find((h) => h.date === date);
  if (holiday) {
    if (holiday.mode === 'tutup') return [];
    if (holiday.mode === 'khusus') return holiday.slots;
  }
  const day = weekly.days[weekdayOf(date)];
  return day && day.open ? day.slots : [];
}

function makeCode(prefix, length = 5) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `${prefix}-${out}`;
}

const AUDIENCES = ['semua', 'keluarga', 'sekolah', 'umum'];
const AUDIENCE_LABELS = {
  semua: 'Semua pemesan',
  keluarga: 'Khusus keluarga (tidak bisa dipesan)',
  sekolah: 'Khusus User / Guru / Sekolah',
  umum: 'Pengunjung umum',
};

function normAudience(value, fallback = 'semua') {
  const text = String(value || '').trim().toLowerCase();
  return AUDIENCES.includes(text) ? text : fallback;
}

/** Apakah paket/add-on dengan `audience` boleh dibeli oleh `buyer` ('keluarga' | 'user_guru' | 'sekolah' | 'umum'). */
function audienceAllows(audience, buyer) {
  const a = normAudience(audience);
  const b = String(buyer || 'umum').trim().toLowerCase();
  if (a === 'semua') return true;
  if (a === 'keluarga') return b === 'keluarga';
  if (a === 'sekolah') return b === 'sekolah' || b === 'user_guru';
  if (a === 'umum') return b === 'keluarga' || b === 'user_guru' || b === 'umum';
  return false;
}

function clampLeadDays(value, fallback = 3) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(90, n));
}

function isoDate(value) {
  const d = String(value || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function utcOf(d) {
  return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
}

/** Selisih hari kalender (Asia/Jakarta) dari hari ini ke `dateStr` (YYYY-MM-DD). */
function daysUntil(dateStr) {
  const d = isoDate(dateStr);
  if (!d) return null;
  return Math.round((utcOf(d) - utcOf(todayJakarta())) / 86400000);
}

/** Tanggal terakhir pemesanan untuk kunjungan `visitDate` dengan batas H-`leadDays`. */
function lastOrderDate(visitDate, leadDays) {
  const d = isoDate(visitDate);
  if (!d) return null;
  return new Date(utcOf(d) - (Number(leadDays) || 0) * 86400000).toISOString().slice(0, 10);
}

/** Hari operasional program (0=Min .. 6=Sab); array kosong artinya buka setiap hari. */
const DAY_SHORT_ID = { 1: 'Sen', 2: 'Sel', 3: 'Rab', 4: 'Kam', 5: 'Jum', 6: 'Sab', 0: 'Min' };

function sanitizeAvailableDays(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch (err) { raw = []; }
  }
  if (!Array.isArray(raw)) return [];
  const valid = [...new Set(
    raw.map((x) => parseInt(x, 10)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
  )].sort((a, b) => a - b);
  return valid.length >= 7 ? [] : valid;
}

function packageAllowsDate(pkgOrRow, visitDate) {
  if (!pkgOrRow || !visitDate) return true;
  const days = Array.isArray(pkgOrRow.availableDays)
    ? pkgOrRow.availableDays
    : sanitizeAvailableDays(safeJson(pkgOrRow.available_days_json, []));
  if (!days.length) return true;
  const wd = Number(weekdayOf(visitDate));
  return days.includes(wd);
}

function availableDaysLabel(days) {
  const clean = sanitizeAvailableDays(days);
  if (!clean.length) return 'Setiap hari buka';
  const order = [1, 2, 3, 4, 5, 6, 0];
  return `Khusus ${order.filter((d) => clean.includes(d)).map((d) => DAY_SHORT_ID[d]).join(', ')}`;
}

/** Lolos batas H-? (true bila tanggal kunjungan masih cukup jauh). */
function meetsLeadTime(visitDate, leadDays) {
  const diff = daysUntil(visitDate);
  if (diff === null) return false;
  return diff >= (Number(leadDays) || 0);
}

function shapeAddon(row) {
  if (!row) return null;
  return {
    id: row.id,
    venueId: row.venue_id,
    name: row.name,
    description: row.description || '',
    price: Number(row.price) || 0,
    unit: row.unit,
    unitLabel: row.unit === 'per_item' ? 'per item' : 'per orang',
    audience: row.audience,
    audienceLabel: AUDIENCE_LABELS[row.audience] || AUDIENCE_LABELS.semua,
    status: row.status,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJson(value, fallback) {
  try {
    return JSON.parse(value || '');
  } catch (err) {
    return fallback;
  }
}

const PIN_CATEGORIES = ['gerbang', 'parkir', 'basecamp', 'pos', 'evakuasi', 'ibadah', 'kantin', 'toilet', 'lainnya'];

function toCoord(value, min, max) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return NaN;
  return Math.round(n * 1e6) / 1e6;
}

/** Bersihkan daftar titik pos/area peta (maks. 60 titik). */
function sanitizeMapPins(input) {
  const list = Array.isArray(input) ? input : safeJson(input, []);
  if (!Array.isArray(list)) return [];
  return list.slice(0, 60).map((pin, index) => {
    if (!pin || typeof pin !== 'object') return null;
    const lat = toCoord(pin.lat, -90, 90);
    const lng = toCoord(pin.lng, -180, 180);
    if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) return null;
    const rawCategory = String(pin.category || '').toLowerCase();
    const category = PIN_CATEGORIES.includes(rawCategory) ? rawCategory : 'lainnya';
    const color = /^#[0-9a-f]{6}$/i.test(String(pin.color || '')) ? String(pin.color) : null;
    const fallbackId = 'pin-' + (index + 1);
    return {
      id: String(pin.id || fallbackId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || fallbackId,
      name: String(pin.name || '').trim().slice(0, 80) || ('Titik ' + (index + 1)),
      category,
      description: String(pin.description || '').trim().slice(0, 300),
      lat,
      lng,
      color,
    };
  }).filter(Boolean);
}

/** Bagian alamat terstruktur yang disimpan sebagai JSON. */
function sanitizeAddressParts(raw) {
  let src = raw;
  if (typeof raw === 'string') {
    try { src = JSON.parse(raw); } catch (err) { src = {}; }
  }
  src = src && typeof src === 'object' ? src : {};
  const pick = (key, max = 120) => String(src[key] || '').trim().slice(0, max);
  return {
    country: pick('country') || 'Indonesia',
    province: pick('province'),
    city: pick('city'),
    district: pick('district'),
    village: pick('village'),
    postalCode: pick('postalCode', 12),
    street: pick('street', 240),
  };
}

function mapFields(row) {
  const lat = row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null;
  const lng = row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null;
  return {
    province: row.province || null,
    latitude: Number.isFinite(lat) ? lat : null,
    longitude: Number.isFinite(lng) ? lng : null,
    mapZoom: Number(row.map_zoom) || 14,
    // Peta hanya menampilkan titik lokasi wisata; titik pos tidak dipakai lagi.
    mapPins: [],
    addressParts: sanitizeAddressParts(row.address_parts_json),
  };
}

/**
 * Mode pengelolaan yang berlaku saat ini. 'kidversa_managed' hanya berlaku
 * selama jasa manajemen Kidversa masih aktif; setelah kedaluwarsa otomatis
 * kembali ke 'self_managed' tanpa mengubah data tersimpan.
 */
function effectiveManagementMode(row) {
  if (!row || row.management_mode !== 'kidversa_managed') return 'self_managed';
  if (!row.management_expires_at) return 'self_managed';
  return String(row.management_expires_at) > new Date().toISOString() ? 'kidversa_managed' : 'self_managed';
}

function managementFields(row) {
  const effective = effectiveManagementMode(row);
  return {
    managementMode: effective,
    managementModeSaved: row.management_mode || 'self_managed',
    managementExpiresAt: row.management_expires_at || null,
    managedByKidversa: effective === 'kidversa_managed',
    managementLabel: effective === 'kidversa_managed' ? 'Dikelola Kidversa' : 'Dikelola Wisata',
  };
}

/** Alamat gambar sampul wisata (dilayani /public/venues/:code/cover). */
function coverUrl(row) {
  if (!row || !row.cover_image) return null;
  const stamp = String(row.updated_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  return `/api/v1/public/venues/${encodeURIComponent(row.code)}/cover?v=${stamp}`;
}

/** URL frame photobooth (bila pemilik wisata sudah mengunggah). */
function frameUrl(row) {
  if (!row || !row.photobooth_frame) return null;
  const stamp = String(row.photobooth_frame_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  return `/api/v1/public/venues/${encodeURIComponent(row.code)}/photobooth-frame?v=${stamp}`;
}

/** URL cap wisata PNG transparan (tampil di Eduventure Journey Digital). */
function stampUrl(row) {
  if (!row || !row.stamp_image) return null;
  const stamp = String(row.stamp_image_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  return `/api/v1/public/venues/${encodeURIComponent(row.code)}/stamp?v=${stamp}`;
}

/* ------------------------------------------------------------------
 * Kartu Surat Izin Petualang (SIP) per wisata. Desain dikelola Admin
 * Kidversa; isi kartu (nama anak, nomor SIP, tanggal kunjungan) diisi sistem.
 * ------------------------------------------------------------------ */
const SIP_TEMPLATES = ['klasik', 'pita', 'bingkai', 'eksplorasi', 'kapsul', 'gradasi_berlapis', 'lencana', 'gambar'];
const SIP_DEFAULT = {
  template: 'klasik',
  primary: '#4e1d69',
  accent: '#f2c46d',
  textTone: 'light',
  title: 'Surat Izin Petualang',
  subtitle: '',
  showLogo: true,
  pattern: 'none',
  bgOverlay: 35,
  footerNote: '',
  showBrand: true,
  showSeal: true,
};

function hexColor(value, fallback) {
  const v = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback;
}

/** Normalisasi desain kartu SIP (selalu mengembalikan objek lengkap & aman). */
function normalizeSipDesign(input) {
  let raw = input;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch (err) { raw = {}; }
  }
  raw = raw && typeof raw === 'object' ? raw : {};
  return {
    template: SIP_TEMPLATES.includes(raw.template) ? raw.template : SIP_DEFAULT.template,
    primary: hexColor(raw.primary, SIP_DEFAULT.primary),
    accent: hexColor(raw.accent, SIP_DEFAULT.accent),
    textTone: raw.textTone === 'dark' ? 'dark' : 'light',
    // Judul lama "Surat Izin Petualangan" (tersimpan sebelum diganti) tampil dengan nama baru.
    title: (String(raw.title || SIP_DEFAULT.title).trim().slice(0, 40) || SIP_DEFAULT.title)
      .replace(/^Surat Izin Petualangan$/i, SIP_DEFAULT.title),
    subtitle: String(raw.subtitle || '').trim().slice(0, 60),
    showLogo: raw.showLogo === undefined ? true : Boolean(raw.showLogo),
    pattern: ['none', 'dots', 'grid', 'diagonal', 'topo'].includes(raw.pattern) ? raw.pattern : 'none',
    bgOverlay: Number.isFinite(Number(raw.bgOverlay)) ? Math.max(0, Math.min(80, Math.round(Number(raw.bgOverlay)))) : 35,
    footerNote: String(raw.footerNote || '').trim().slice(0, 45),
    showBrand: raw.showBrand === undefined ? true : Boolean(raw.showBrand),
    showSeal: raw.showSeal === undefined ? true : Boolean(raw.showSeal),
  };
}

/** URL gambar latar kartu SIP (bila admin sudah mengunggah). */
function sipCardBgUrl(row) {
  if (!row || !row.sip_card_bg) return null;
  const stamp = String(row.sip_card_bg_at || '').replace(/[^0-9]/g, '').slice(0, 14);
  return `/api/v1/public/venues/${encodeURIComponent(row.code)}/sip-card-bg?v=${stamp}`;
}

/** Desain kartu SIP siap pakai di frontend. */
function sipCard(row) {
  if (!row) return null;
  return {
    ...normalizeSipDesign(row.sip_card_design),
    backgroundUrl: sipCardBgUrl(row),
    configured: Boolean(row.sip_card_design || row.sip_card_bg),
  };
}

function shapeVenue(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    city: row.city,
    ...mapFields(row),
    address: row.address,
    description: row.description,
    whatsapp: row.whatsapp,
    email: row.email,
    bankName: row.bank_name || '',
    bankAccountNumber: row.bank_account_number || '',
    bankAccountHolder: row.bank_account_holder || '',
    allowOnsitePayment: row.allow_onsite_payment === undefined || row.allow_onsite_payment === null
      ? true
      : Boolean(row.allow_onsite_payment),
    hasPhotobooth: Boolean(row.has_photobooth),
    photoboothFrameUrl: frameUrl(row),
    stampImageUrl: stampUrl(row),
    sipCard: sipCard(row),
    ticketLeadDays: Number(row.ticket_lead_days) || 0,
    coverImage: row.cover_image || '',
    coverUrl: coverUrl(row),
    status: row.status,
    ...managementFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Venue untuk halaman guru (bentuk sama dengan venue eksternal). */
function publicVenue(row) {
  if (!row) return null;
  return {
    code: row.code,
    name: row.name,
    kind: row.kind,
    siteLabel: 'Basecamp',
    whatsapp: row.whatsapp || '',
    city: row.city || null,
    description: row.description || null,
    address: row.address || null,
    ...mapFields(row),
    managementMode: managementFields(row).managementMode,
    managedByKidversa: managementFields(row).managedByKidversa,
    managementLabel: managementFields(row).managementLabel,
    hasPhotobooth: Boolean(row.has_photobooth),
    photoboothFrameUrl: frameUrl(row),
    coverUrl: coverUrl(row),
    baseUrl: null,
    local: true,
  };
}

function shapeManager(row) {
  if (!row) return null;
  return {
    id: row.id,
    venueId: row.venue_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Pos paket: daftar terstruktur { code, title, description }. */
function sanitizePosts(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map((p, i) => {
    const src = p && typeof p === 'object' ? p : { title: String(p || '') };
    const title = String(src.title || src.name || '').trim().slice(0, 120);
    const code = String(src.code || '').trim().toUpperCase().slice(0, 20) || `POS-${String(i + 1).padStart(2, '0')}`;
    return { code, title: title || code, description: String(src.description || '').trim().slice(0, 300) };
  }).filter((p) => p.title);
}

/** Yang didapatkan pembeli paket: daftar { title, description }. */
function sanitizeBenefits(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 40).map((b) => {
    const src = b && typeof b === 'object' ? b : { title: String(b || '') };
    return {
      title: String(src.title || '').trim().slice(0, 120),
      description: String(src.description || '').trim().slice(0, 300),
    };
  }).filter((b) => b.title);
}

/** Isi tiket paket: { ticketTypeId, qty, price } per jenis tiket (satu jenis sekali). */
function sanitizeTicketItems(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.slice(0, 20).forEach((it) => {
    const ticketTypeId = parseInt(it && (it.ticketTypeId ?? it.ticket_type_id), 10);
    const qty = Math.max(0, Math.min(100, parseInt(it && it.qty, 10) || 0));
    const price = Math.max(0, Math.min(100000000, parseInt(String((it && it.price) ?? 0).replace(/[^0-9]/g, ''), 10) || 0));
    if (!Number.isFinite(ticketTypeId) || !qty || seen.has(ticketTypeId)) return;
    seen.add(ticketTypeId);
    out.push({ ticketTypeId, qty, price });
  });
  return out;
}

/** Daftar id misi program (unik, angka). Kosong = semua misi wisata. */
function sanitizeMissionIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.slice(0, 40).forEach((v) => {
    const id = parseInt(v, 10);
    if (Number.isFinite(id) && id > 0 && !out.includes(id)) out.push(id);
  });
  return out;
}

/** Aturan petualangan yang tercetak di Surat Izin Petualang (SIP). */
function sanitizeRules(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 8).map((r) => String(r || '').replace(/\s+/g, ' ').trim().slice(0, 140)).filter(Boolean);
}

function cleanHex(value) {
  const v = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
}

function shapePackage(row) {
  if (!row) return null;
  const posts = sanitizePosts(safeJson(row.posts_json, []));
  const ticketItems = sanitizeTicketItems(safeJson(row.ticket_items_json, []));
  return {
    id: row.id,
    venueId: row.venue_id,
    code: row.code,
    name: row.name,
    description: row.description,
    durationMinutes: row.duration_minutes,
    duration_minutes: row.duration_minutes,
    price: row.price,
    minStudents: row.min_students,
    maxStudents: row.max_students,
    min_students: row.min_students,
    max_students: row.max_students,
    posts,
    benefits: sanitizeBenefits(safeJson(row.benefits_json, [])),
    ticketItems,
    ticketCount: ticketItems.reduce((s, it) => s + it.qty, 0),
    packagePrice: ticketItems.reduce((s, it) => s + it.qty * it.price, 0),
    audience: normAudience(row.audience),
    audienceLabel: AUDIENCE_LABELS[normAudience(row.audience)],
    minLeadDays: clampLeadDays(row.min_lead_days),
    min_lead_days: clampLeadDays(row.min_lead_days),
    adultPrice: Number(row.adult_price) || 0,
    // Lembar Eduventure: pilihan wahana/misi program, cap program, badge wisata, aturan SIP.
    missionIds: sanitizeMissionIds(safeJson(row.mission_ids_json, [])),
    stampColor: cleanHex(row.stamp_color),
    badgeName: row.badge_name || '',
    badgeColor: cleanHex(row.badge_color),
    sipRules: sanitizeRules(safeJson(row.sip_rules_json, [])),
    availableDays: sanitizeAvailableDays(safeJson(row.available_days_json, [])),
    availableDaysLabel: availableDaysLabel(safeJson(row.available_days_json, [])),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function shapeSession(row, booked = 0) {
  if (!row) return null;
  const quota = Number(row.quota) || 0;
  const used = Number(booked) || 0;
  const remaining = Math.max(0, quota - used);
  const today = todayJakarta();
  const started = String(row.visit_date || '') === today && String(row.start_time || '') !== ''
    && String(row.start_time) <= nowTimeJakarta();
  const isPast = String(row.visit_date || '') < today || started;
  const isClosed = row.status === 'closed' || isPast;
  let closedReason = '';
  if (isPast) closedReason = 'Sudah lewat';
  else if (row.status === 'closed') closedReason = 'Ditutup pengelola';
  else if (remaining <= 0) closedReason = 'Penuh';
  return {
    id: row.id,
    venueId: row.venue_id,
    packageId: row.package_id,
    package_id: row.package_id,
    title: row.title || 'Sesi Kunjungan',
    visitDate: row.visit_date,
    visit_date: row.visit_date,
    startTime: row.start_time,
    start_time: row.start_time,
    endTime: row.end_time,
    end_time: row.end_time,
    quota,
    booked: used,
    remainingSeats: remaining,
    remaining_seats: remaining,
    isBookable: !isClosed && remaining > 0,
    is_bookable: !isClosed && remaining > 0,
    isClosed,
    is_closed: isClosed,
    isPast,
    closedReason,
    audience: normSessionAudience(row.audience),
    source: row.source || 'manual',
    fromSchedule: String(row.source || '').startsWith('jadwal'),
    daysUntil: daysUntil(row.visit_date),
    status: row.status,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class VenueModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  // ======================================================================
  // VENUE
  // ======================================================================
  generateCode() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const code = makeCode('VW');
      if (!this.findVenueByCode(code)) return code;
    }
    return makeCode('VW', 7);
  }

  findVenueByCode(code) {
    return this.db.prepare('SELECT * FROM portal_venues WHERE UPPER(code) = UPPER(?)')
      .get(String(code || '').trim()) || null;
  }

  findVenueById(id) {
    return this.db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(id) || null;
  }

  listPublicVenues() {
    return this.db.prepare(`
      SELECT * FROM portal_venues WHERE status = 'active' ORDER BY name COLLATE NOCASE
    `).all().map(publicVenue);
  }

  listVenues({ status = null } = {}) {
    const rows = status
      ? this.db.prepare('SELECT * FROM portal_venues WHERE status = ? ORDER BY name').all(status)
      : this.db.prepare('SELECT * FROM portal_venues ORDER BY name').all();
    return rows.map(shapeVenue);
  }

  /** Simpan / hapus frame photobooth (PNG data URL, maks. ~2 MB). */
  setPhotoboothFrame(id, dataUrl) {
    const value = dataUrl ? String(dataUrl) : null;
    if (value && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) {
      const err = new Error('Frame harus berupa gambar PNG (boleh transparan).');
      err.statusCode = 400;
      throw err;
    }
    if (value && value.length > 2800000) {
      const err = new Error('Ukuran frame terlalu besar (maks. 2 MB).');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare('UPDATE portal_venues SET photobooth_frame = ?, photobooth_frame_at = ?, updated_at = ? WHERE id = ?')
      .run(value, value ? nowIso() : null, nowIso(), id);
    return this.findVenueById(id);
  }

  /** Simpan / hapus cap wisata (PNG transparan data URL, maks. ~1 MB). */
  setStampImage(id, dataUrl) {
    const value = dataUrl ? String(dataUrl) : null;
    if (value && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) {
      const err = new Error('Cap harus berupa gambar PNG dengan latar transparan.');
      err.statusCode = 400;
      throw err;
    }
    if (value && value.length > 1400000) {
      const err = new Error('Ukuran cap terlalu besar (maks. 1 MB).');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare('UPDATE portal_venues SET stamp_image = ?, stamp_image_at = ?, updated_at = ? WHERE id = ?')
      .run(value, value ? nowIso() : null, nowIso(), id);
    return this.findVenueById(id);
  }

  /**
   * Simpan desain kartu SIP wisata (Admin Kidversa).
   * background: undefined = tidak diubah, null = hapus, data URL PNG/JPEG = ganti.
   */
  setSipCard(id, design, background) {
    const value = JSON.stringify(normalizeSipDesign(design));
    if (background === undefined) {
      this.db.prepare('UPDATE portal_venues SET sip_card_design = ?, updated_at = ? WHERE id = ?')
        .run(value, nowIso(), id);
      return this.findVenueById(id);
    }
    const bg = background ? String(background) : null;
    if (bg && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(bg)) {
      const err = new Error('Gambar latar kartu harus berupa PNG atau JPG.');
      err.statusCode = 400;
      throw err;
    }
    if (bg && bg.length > 2800000) {
      const err = new Error('Ukuran gambar latar terlalu besar (maks. 2 MB).');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare('UPDATE portal_venues SET sip_card_design = ?, sip_card_bg = ?, sip_card_bg_at = ?, updated_at = ? WHERE id = ?')
      .run(value, bg, bg ? nowIso() : null, nowIso(), id);
    return this.findVenueById(id);
  }

  updateVenue(id, data) {
    const current = this.findVenueById(id);
    if (!current) return null;
    this.db.prepare(`
      UPDATE portal_venues
      SET name = ?, kind = ?, city = ?, province = ?, address = ?, address_parts_json = ?, description = ?,
          whatsapp = ?, email = ?, bank_name = ?, bank_account_number = ?, bank_account_holder = ?,
          allow_onsite_payment = ?, has_photobooth = ?, cover_image = ?, ticket_lead_days = ?, updated_at = ?
      WHERE id = ?
    `).run(
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.kind !== undefined ? String(data.kind).trim() : current.kind,
      data.city !== undefined ? data.city : current.city,
      data.province !== undefined ? (String(data.province || '').trim() || null) : current.province,
      data.address !== undefined ? data.address : current.address,
      data.addressParts !== undefined
        ? JSON.stringify(sanitizeAddressParts(data.addressParts))
        : (current.address_parts_json || '{}'),
      data.description !== undefined ? data.description : current.description,
      data.whatsapp !== undefined ? data.whatsapp : current.whatsapp,
      data.email !== undefined ? data.email : current.email,
      data.bankName !== undefined ? (String(data.bankName || '').trim() || null) : current.bank_name,
      data.bankAccountNumber !== undefined
        ? (String(data.bankAccountNumber || '').replace(/[^0-9]/g, '') || null)
        : current.bank_account_number,
      data.bankAccountHolder !== undefined
        ? (String(data.bankAccountHolder || '').trim() || null)
        : current.bank_account_holder,
      data.allowOnsitePayment !== undefined
        ? (data.allowOnsitePayment ? 1 : 0)
        : (current.allow_onsite_payment ?? 1),
      data.hasPhotobooth !== undefined
        ? (data.hasPhotobooth ? 1 : 0)
        : (current.has_photobooth ?? 0),
      data.coverImage !== undefined
        ? (data.coverImage || null)
        : (current.cover_image || null),
      data.ticketLeadDays !== undefined
        ? Math.max(0, Math.min(90, parseInt(data.ticketLeadDays, 10) || 0))
        : (Number(current.ticket_lead_days) || 0),
      nowIso(),
      id
    );
    return this.findVenueById(id);
  }

  /**
   * Simpan lokasi peta venue: titik utama (lat/lng), zoom, dan titik pos.
   * Nilai yang tidak dikirim dibiarkan seperti semula.
   */
  updateVenueMap(id, data = {}) {
    const current = this.findVenueById(id);
    if (!current) return null;
    const lat = data.latitude !== undefined ? toCoord(data.latitude, -90, 90) : current.latitude;
    const lng = data.longitude !== undefined ? toCoord(data.longitude, -180, 180) : current.longitude;
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      const err = new Error('Koordinat lokasi tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    const zoomRaw = data.mapZoom ?? data.map_zoom;
    const zoom = zoomRaw !== undefined
      ? Math.max(3, Math.min(19, parseInt(zoomRaw, 10) || 14))
      : (current.map_zoom || 14);
    const pick = (key, fallback) => (data[key] !== undefined ? (String(data[key] || '').trim() || null) : fallback);
    this.db.prepare(`
      UPDATE portal_venues
      SET latitude = ?, longitude = ?, map_zoom = ?, map_pins_json = ?,
          province = ?, city = ?, address = ?, updated_at = ?
      WHERE id = ?
    `).run(
      lat,
      lng,
      zoom,
      '[]',
      pick('province', current.province),
      pick('city', current.city),
      pick('address', current.address),
      nowIso(),
      id
    );
    return this.findVenueById(id);
  }

  /** Venue aktif untuk peta publik (landing page, guru), bisa difilter wilayah. */
  listMapVenues({ province = '', city = '', q = '' } = {}) {
    const prov = String(province || '').trim().toLowerCase();
    const town = String(city || '').trim().toLowerCase().replace(/^(kabupaten|kota)\s+/, '');
    const needle = String(q || '').trim().toLowerCase();
    const countStmt = this.db.prepare(
      "SELECT COUNT(*) AS n, MIN(price) AS minPrice FROM portal_venue_packages WHERE venue_id = ? AND status = 'active'"
    );
    return this.db.prepare("SELECT * FROM portal_venues WHERE status = 'active' ORDER BY name COLLATE NOCASE")
      .all()
      .filter((row) => (!prov || String(row.province || '').toLowerCase() === prov)
        && (!town || String(row.city || '').toLowerCase().includes(town))
        && (!needle || [row.name, row.city, row.kind].join(' ').toLowerCase().includes(needle)))
      .map((row) => {
        const packages = countStmt.get(row.id) || {};
        return {
          id: row.id,
          ...publicVenue(row),
          packageCount: Number(packages.n) || 0,
          minPrice: packages.minPrice !== null && packages.minPrice !== undefined ? Number(packages.minPrice) : null,
        };
      });
  }

  /**
   * Daftarkan venue + akun pemilik. Satu transaksi agar tidak ada venue
   * tanpa pengelola. Paket umum dibuat otomatis supaya guru bisa langsung
   * mengajukan kunjungan.
   */
  createVenueWithOwner(data) {
    const email = String(data.email || '').trim().toLowerCase();
    if (!email) throw new Error('Email wajib diisi.');
    if (this.findManagerByEmail(email)) throw new Error('Email sudah terdaftar.');

    const passwordHash = bcrypt.hashSync(String(data.password || ''), 10);
    const timestamp = nowIso();
    const code = this.generateCode();

    const run = this.db.transaction(() => {
      const inserted = this.db.prepare(`
        INSERT INTO portal_venues
          (code, name, kind, city, province, address, address_parts_json, description, whatsapp, email, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(
        code,
        String(data.venueName || '').trim(),
        String(data.kind || 'Eduwisata').trim(),
        String(data.city || '').trim(),
        String(data.province || '').trim() || null,
        String(data.address || '').trim(),
        JSON.stringify(sanitizeAddressParts(data.addressParts || {})),
        String(data.description || '').trim(),
        String(data.whatsapp || '').trim(),
        String(data.venueEmail || data.email || '').trim().toLowerCase(),
        timestamp,
        timestamp
      );

      const venueId = inserted.lastInsertRowid;
      this.db.prepare(`
        INSERT INTO portal_venue_managers
          (venue_id, name, email, password_hash, phone, role, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'owner', 'active', ?, ?)
      `).run(
        venueId,
        String(data.ownerName || '').trim(),
        email,
        passwordHash,
        String(data.phone || '').trim(),
        timestamp,
        timestamp
      );

      this.db.prepare(`
        INSERT INTO portal_venue_packages
          (venue_id, code, name, description, duration_minutes, price,
           min_students, max_students, posts_json, status, created_at, updated_at)
        VALUES (?, 'PKT-UMUM', 'Kunjungan Edukasi',
                'Paket kunjungan edukasi standar. Silakan ubah sesuai wisata Anda.',
                60, 0, 1, 200, ?, 'active', ?, ?)
      `).run(
        venueId,
        JSON.stringify([{ code: 'POS-01', title: 'Pos Edukasi' }]),
        timestamp,
        timestamp
      );

      const insertMission = this.db.prepare(`
        INSERT INTO portal_raport_indicators
          (venue_id, code, name, description, stage, category, sort_order,
           badge_name, badge_icon, badge_color, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `);
      for (const mission of DEFAULT_INDICATORS) {
        insertMission.run(
          venueId,
          mission.code,
          mission.name,
          mission.description,
          mission.stage,
          mission.category || 'Kesiapsiagaan',
          mission.sortOrder,
          mission.badgeName || null,
          mission.badgeIcon || null,
          mission.badgeColor || null,
          timestamp,
          timestamp
        );
      }

      return venueId;
    });

    const venueId = run();
    return this.findVenueById(venueId);
  }

  /**
   * Hapus wisata beserta datanya (oleh Admin Kidversa). Tabel dengan FK ikut
   * terhapus lewat ON DELETE CASCADE; tabel tanpa FK dibersihkan di sini.
   * Berita acara honor fasilitator (BAP) disimpan sebagai arsip keuangan.
   */
  deleteVenue(id) {
    const venue = this.findVenueById(id);
    if (!venue) return false;
    const has = (table, col) => Boolean(this.db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col));
    const run = this.db.transaction(() => {
      [
        'portal_training_modules',
        'portal_parent_orders',
        'venue_management_vouchers',
        'portal_facilitator_calls',
        'portal_ticket_scan_logs',
        'portal_facilitator_codes',
        'portal_teacher_trainings',
      ].forEach((table) => {
        if (has(table, 'venue_id')) this.db.prepare(`DELETE FROM ${table} WHERE venue_id = ?`).run(venue.id);
      });
      ['portal_teacher_trainings', 'portal_facilitators'].forEach((table) => {
        if (has(table, 'preferred_venue_id')) this.db.prepare(`UPDATE ${table} SET preferred_venue_id = NULL WHERE preferred_venue_id = ?`).run(venue.id);
      });
      this.db.prepare('DELETE FROM portal_venues WHERE id = ?').run(venue.id);
    });
    run();
    return true;
  }

  // ======================================================================
  // PENGELOLA / GURU PENDAMPING (role internal 'fasilitator')
  // ======================================================================
  findManagerByEmail(email) {
    return this.db.prepare('SELECT * FROM portal_venue_managers WHERE email = ?')
      .get(String(email || '').trim().toLowerCase()) || null;
  }

  findManagerById(id) {
    return this.db.prepare('SELECT * FROM portal_venue_managers WHERE id = ?')
      .get(id) || null;
  }

  verifyManagerPassword(plain, hash) {
    try { return bcrypt.compareSync(String(plain), String(hash)); } catch (err) { return false; }
  }

  changePassword(managerId, oldPassword, newPassword) {
    const manager = this.findManagerById(managerId);
    if (!manager) return false;
    if (!this.verifyManagerPassword(oldPassword, manager.password_hash)) {
      const error = new Error('Kata sandi lama tidak sesuai.');
      error.statusCode = 400;
      throw error;
    }
    if (String(newPassword || '').length < 6) {
      const error = new Error('Kata sandi baru minimal 6 karakter.');
      error.statusCode = 400;
      throw error;
    }
    this.db.prepare(
      'UPDATE portal_venue_managers SET password_hash = ?, updated_at = ? WHERE id = ?'
    ).run(bcrypt.hashSync(String(newPassword), 10), nowIso(), managerId);
    return true;
  }

  createManager(venueId, data) {
    const email = String(data.email || '').trim().toLowerCase();
    if (!email) throw new Error('Email wajib diisi.');
    if (String(data.password || '').length < 6) throw new Error('Kata sandi minimal 6 karakter.');
    if (this.findManagerByEmail(email)) throw new Error('Email sudah terdaftar.');

    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_venue_managers
        (venue_id, name, email, password_hash, phone, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      venueId,
      String(data.name || '').trim(),
      email,
      bcrypt.hashSync(String(data.password), 10),
      String(data.phone || '').trim(),
      data.role === 'owner' ? 'owner' : 'fasilitator',
      data.status === 'inactive' ? 'inactive' : 'active',
      timestamp,
      timestamp
    );
    return this.findManagerById(inserted.lastInsertRowid);
  }

  listManagers(venueId) {
    return this.db.prepare(`
      SELECT * FROM portal_venue_managers WHERE venue_id = ?
      ORDER BY role = 'owner' DESC, name COLLATE NOCASE
    `).all(venueId).map(shapeManager);
  }

  updateManager(id, venueId, data) {
    const current = this.db.prepare(
      'SELECT * FROM portal_venue_managers WHERE id = ? AND venue_id = ?'
    ).get(id, venueId);
    if (!current) return null;

    let passwordHash = current.password_hash;
    if (data.password !== undefined && String(data.password).length > 0) {
      if (String(data.password).length < 6) throw new Error('Kata sandi minimal 6 karakter.');
      passwordHash = bcrypt.hashSync(String(data.password), 10);
    }

    this.db.prepare(`
      UPDATE portal_venue_managers
      SET name = ?, phone = ?, status = ?, password_hash = ?, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.phone !== undefined ? String(data.phone).trim() : current.phone,
      data.status !== undefined
        ? (data.status === 'inactive' ? 'inactive' : 'active')
        : current.status,
      passwordHash,
      nowIso(),
      id,
      venueId
    );
    return this.findManagerById(id);
  }

  deleteManager(id, venueId) {
    return this.db.prepare(
      'DELETE FROM portal_venue_managers WHERE id = ? AND venue_id = ?'
    ).run(id, venueId).changes > 0;
  }

  // ======================================================================
  // PAKET
  // ======================================================================
  listPackages(venueId, { activeOnly = false } = {}) {
    const rows = activeOnly
      ? this.db.prepare(
        "SELECT * FROM portal_venue_packages WHERE venue_id = ? AND status = 'active' ORDER BY id"
      ).all(venueId)
      : this.db.prepare(
        'SELECT * FROM portal_venue_packages WHERE venue_id = ? ORDER BY id'
      ).all(venueId);
    return rows.map(shapePackage);
  }

  findPackage(id, venueId) {
    return this.db.prepare(
      'SELECT * FROM portal_venue_packages WHERE id = ? AND venue_id = ?'
    ).get(id, venueId) || null;
  }

  createPackage(venueId, data) {
    const code = String(data.code || '').trim().toUpperCase()
      || makeCode('PKT', 4);
    const timestamp = nowIso();
    const posts = sanitizePosts(data.posts);
    const items = this.validTicketItems(venueId, data.ticketItems ?? data.ticket_items);
    const benefits = sanitizeBenefits(data.benefits);
    const inserted = this.db.prepare(`
      INSERT INTO portal_venue_packages
        (venue_id, code, name, description, duration_minutes, price,
         min_students, max_students, posts_json, status, audience, min_lead_days, adult_price,
         ticket_items_json, benefits_json, mission_ids_json, stamp_color, badge_name, badge_color,
         sip_rules_json, available_days_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      venueId,
      code,
      String(data.name || '').trim(),
      String(data.description || '').trim(),
      Math.max(15, parseInt(data.durationMinutes, 10) || 60),
      Math.max(0, parseInt(data.price, 10) || 0),
      Math.max(1, parseInt(data.minStudents, 10) || 1),
      Math.max(1, parseInt(data.maxStudents, 10) || 200),
      JSON.stringify(posts),
      data.status === 'inactive' ? 'inactive' : 'active',
      normAudience(data.audience),
      clampLeadDays(data.minLeadDays),
      Math.max(0, parseInt(data.adultPrice, 10) || 0),
      JSON.stringify(items),
      JSON.stringify(benefits),
      JSON.stringify(this.validMissionIds(venueId, data.missionIds ?? data.mission_ids)),
      cleanHex(data.stampColor ?? data.stamp_color),
      String(data.badgeName ?? data.badge_name ?? '').trim().slice(0, 60) || null,
      cleanHex(data.badgeColor ?? data.badge_color),
      JSON.stringify(sanitizeRules(data.sipRules ?? data.sip_rules)),
      JSON.stringify(sanitizeAvailableDays(data.availableDays ?? data.available_days)),
      timestamp,
      timestamp
    );
    return this.findPackage(inserted.lastInsertRowid, venueId);
  }

  /** Misi program hanya boleh memakai misi milik wisata ini. */
  validMissionIds(venueId, list) {
    const ids = sanitizeMissionIds(list);
    if (!ids.length) return [];
    const own = new Set(this.db.prepare('SELECT id FROM portal_raport_indicators WHERE venue_id = ?')
      .all(venueId).map((r) => Number(r.id)));
    return ids.filter((id) => own.has(id));
  }

  /** Isi tiket paket hanya boleh memakai jenis tiket milik wisata ini. */
  validTicketItems(venueId, list) {
    const items = sanitizeTicketItems(list);
    if (!items.length) return [];
    const ids = new Set(this.db.prepare('SELECT id FROM portal_venue_ticket_types WHERE venue_id = ?')
      .all(venueId).map((r) => Number(r.id)));
    const bad = items.find((it) => !ids.has(it.ticketTypeId));
    if (bad) {
      const err = new Error('Isi tiket paket memakai jenis tiket yang tidak ada. Muat ulang halaman lalu coba lagi.');
      err.statusCode = 400;
      throw err;
    }
    return items;
  }

  updatePackage(id, venueId, raw = {}) {
    const current = this.findPackage(id, venueId);
    if (!current) return null;
    // Terima nama kolom snake_case (form lama) maupun camelCase.
    const data = {
      ...raw,
      durationMinutes: raw.durationMinutes ?? raw.duration_minutes,
      minStudents: raw.minStudents ?? raw.min_students,
      maxStudents: raw.maxStudents ?? raw.max_students,
      minLeadDays: raw.minLeadDays ?? raw.min_lead_days,
      adultPrice: raw.adultPrice ?? raw.adult_price,
    };
    const posts = Array.isArray(data.posts) ? sanitizePosts(data.posts) : sanitizePosts(safeJson(current.posts_json, []));
    const rawItems = data.ticketItems ?? data.ticket_items;
    const items = Array.isArray(rawItems)
      ? this.validTicketItems(venueId, rawItems)
      : sanitizeTicketItems(safeJson(current.ticket_items_json, []));
    const benefits = Array.isArray(data.benefits)
      ? sanitizeBenefits(data.benefits)
      : sanitizeBenefits(safeJson(current.benefits_json, []));
    this.db.prepare(`
      UPDATE portal_venue_packages
      SET code = ?, name = ?, description = ?, duration_minutes = ?, price = ?,
          min_students = ?, max_students = ?, posts_json = ?, status = ?,
          audience = ?, min_lead_days = ?, adult_price = ?,
          ticket_items_json = ?, benefits_json = ?, mission_ids_json = ?, stamp_color = ?,
          badge_name = ?, badge_color = ?, sip_rules_json = ?, available_days_json = ?, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(
      data.code !== undefined ? String(data.code).trim().toUpperCase() : current.code,
      data.name !== undefined ? String(data.name).trim() : current.name,
      data.description !== undefined ? String(data.description).trim() : current.description,
      data.durationMinutes !== undefined
        ? Math.max(15, parseInt(data.durationMinutes, 10) || 60)
        : current.duration_minutes,
      data.price !== undefined
        ? Math.max(0, parseInt(data.price, 10) || 0)
        : current.price,
      data.minStudents !== undefined
        ? Math.max(1, parseInt(data.minStudents, 10) || 1)
        : current.min_students,
      data.maxStudents !== undefined
        ? Math.max(1, parseInt(data.maxStudents, 10) || 200)
        : current.max_students,
      JSON.stringify(posts),
      data.status === 'inactive' ? 'inactive' : (data.status === 'active' ? 'active' : current.status),
      data.audience !== undefined ? normAudience(data.audience) : normAudience(current.audience),
      data.minLeadDays !== undefined ? clampLeadDays(data.minLeadDays) : clampLeadDays(current.min_lead_days),
      data.adultPrice !== undefined
        ? Math.max(0, parseInt(data.adultPrice, 10) || 0)
        : (Number(current.adult_price) || 0),
      JSON.stringify(items),
      JSON.stringify(benefits),
      JSON.stringify(Array.isArray(data.missionIds ?? data.mission_ids)
        ? this.validMissionIds(venueId, data.missionIds ?? data.mission_ids)
        : sanitizeMissionIds(safeJson(current.mission_ids_json, []))),
      (data.stampColor ?? data.stamp_color) !== undefined ? cleanHex(data.stampColor ?? data.stamp_color) : current.stamp_color,
      (data.badgeName ?? data.badge_name) !== undefined
        ? (String(data.badgeName ?? data.badge_name ?? '').trim().slice(0, 60) || null)
        : current.badge_name,
      (data.badgeColor ?? data.badge_color) !== undefined ? cleanHex(data.badgeColor ?? data.badge_color) : current.badge_color,
      JSON.stringify(Array.isArray(data.sipRules ?? data.sip_rules)
        ? sanitizeRules(data.sipRules ?? data.sip_rules)
        : sanitizeRules(safeJson(current.sip_rules_json, []))),
      JSON.stringify((data.availableDays ?? data.available_days) !== undefined
        ? sanitizeAvailableDays(data.availableDays ?? data.available_days)
        : sanitizeAvailableDays(safeJson(current.available_days_json, []))),
      nowIso(),
      id,
      venueId
    );
    return this.findPackage(id, venueId);
  }

  deletePackage(id, venueId) {
    const used = this.db.prepare(
      'SELECT COUNT(*) AS total FROM portal_venue_sessions WHERE package_id = ? AND venue_id = ?'
    ).get(id, venueId);
    if (used && used.total > 0) {
      const error = new Error('Paket masih dipakai pada jadwal. Hapus/ubah jadwal terlebih dahulu.');
      error.statusCode = 409;
      throw error;
    }
    return this.db.prepare(
      'DELETE FROM portal_venue_packages WHERE id = ? AND venue_id = ?'
    ).run(id, venueId).changes > 0;
  }

  // ======================================================================
  // JADWAL / SESI
  // ======================================================================
  /** Peserta pesanan wisata keluarga (orang tua) yang masih aktif pada sesi. */
  parentSeatsForSession(sessionId) {
    const row = this.db.prepare(`
      SELECT COALESCE(SUM(child_count + adult_count), 0) AS total
      FROM portal_parent_orders
      WHERE kind = 'wisata' AND session_id = ?
        AND status IN ('pending_payment', 'waiting_verification', 'reserved', 'paid', 'completed')
    `).get(sessionId);
    return (row ? Number(row.total) : 0) + this.ticketSeatsForSession(sessionId);
  }

  /** Peserta tiket User yang masih aktif pada sesi. */
  ticketSeatsForSession(sessionId) {
    try {
      const row = this.db.prepare(`
        SELECT COALESCE(SUM(participant_count), 0) AS total
        FROM portal_tickets
        WHERE session_id = ? AND status IN ('pending_payment', 'waiting_verification', 'paid', 'visited', 'rejected')
      `).get(sessionId);
      return row ? Number(row.total) : 0;
    } catch (err) {
      return 0;
    }
  }

  /** Rincian kursi terpakai per sumber: rombongan sekolah, orang tua, tiket user. */
  seatBreakdown(sessionId) {
    const school = this.db.prepare(`
      SELECT COALESCE(SUM(student_count), 0) AS total FROM booking_requests
      WHERE session_id = ? AND venue_local_id IS NOT NULL AND status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED')
    `).get(sessionId);
    const parent = this.db.prepare(`
      SELECT COALESCE(SUM(child_count + adult_count), 0) AS total FROM portal_parent_orders
      WHERE kind = 'wisata' AND session_id = ?
        AND status IN ('pending_payment', 'waiting_verification', 'reserved', 'paid', 'completed')
    `).get(sessionId);
    return {
      sekolah: Number(school && school.total) || 0,
      orangTua: Number(parent && parent.total) || 0,
      tiket: this.ticketSeatsForSession(sessionId),
    };
  }

  bookedForSession(sessionId) {
    const row = this.db.prepare(`
      SELECT COALESCE(SUM(student_count), 0) AS total
      FROM booking_requests
      WHERE session_id = ? AND venue_local_id IS NOT NULL
        AND status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED')
    `).get(sessionId);
    return (row ? Number(row.total) : 0) + this.parentSeatsForSession(sessionId);
  }

  bookedForSessionExcept(sessionId, bookingId) {
    const row = this.db.prepare(`
      SELECT COALESCE(SUM(student_count), 0) AS total
      FROM booking_requests
      WHERE session_id = ? AND venue_local_id IS NOT NULL
        AND status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED')
        AND id <> ?
    `).get(sessionId, bookingId);
    return (row ? Number(row.total) : 0) + this.parentSeatsForSession(sessionId);
  }

  // ----------------------------------------------------------------------
  // Jadwal mingguan
  // ----------------------------------------------------------------------
  getSchedule(venueId) {
    const row = this.findVenueById(venueId);
    if (!row) return null;
    const raw = safeJson(row.weekly_schedule_json, null);
    return {
      active: Boolean(raw),
      weekly: sanitizeWeekly(raw),
      holidays: sanitizeHolidays(safeJson(row.schedule_holidays_json, [])),
      windowDays: Math.min(365, Math.max(7, Number(row.booking_window_days) || 60)),
    };
  }

  saveSchedule(venueId, data) {
    const current = this.getSchedule(venueId);
    if (!current) return null;
    const weekly = data.weekly !== undefined ? sanitizeWeekly(data.weekly) : current.weekly;
    const holidays = data.holidays !== undefined ? sanitizeHolidays(data.holidays) : current.holidays;
    const windowDays = data.windowDays !== undefined
      ? Math.min(365, Math.max(7, parseInt(data.windowDays, 10) || 60))
      : current.windowDays;
    this.db.prepare(`
      UPDATE portal_venues
      SET weekly_schedule_json = ?, schedule_holidays_json = ?, booking_window_days = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(weekly), JSON.stringify(holidays), windowDays, nowIso(), venueId);
    const result = this.syncScheduleSessions(venueId, { full: true });
    return { schedule: this.getSchedule(venueId), ...result };
  }

  /** Jumlah pesanan apa pun (semua status) yang merujuk sesi; sesi seperti ini tidak dihapus. */
  sessionReferenceCount(sessionId) {
    let total = 0;
    [
      'SELECT COUNT(*) AS n FROM booking_requests WHERE session_id = ?',
      'SELECT COUNT(*) AS n FROM portal_parent_orders WHERE session_id = ?',
      'SELECT COUNT(*) AS n FROM portal_tickets WHERE session_id = ?',
    ].forEach((sql) => {
      try { total += Number(this.db.prepare(sql).get(sessionId).n) || 0; } catch (err) { /* tabel belum ada */ }
    });
    return total;
  }

  /**
   * Buat sesi per tanggal dari jadwal mingguan untuk rentang hari ini s.d. batas pemesanan.
   * Mode ringan (default): hanya menambah sesi yang belum ada.
   * Mode full (setelah jadwal disimpan): sesi jadwal yang tidak lagi berlaku dihapus bila
   * belum dipesan, atau ditutup bila sudah ada pesanan; sesi yang masih berlaku diperbarui.
   */
  syncScheduleSessions(venueId, { full = false } = {}) {
    const schedule = this.getSchedule(venueId);
    const out = { created: 0, updated: 0, removed: 0, closed: 0 };
    if (!schedule || !schedule.active) return out;
    const today = todayJakarta();
    const end = addDaysIso(today, schedule.windowDays);
    const rows = this.db.prepare(`
      SELECT * FROM portal_venue_sessions
      WHERE venue_id = ? AND visit_date >= ? AND visit_date <= ?
    `).all(venueId, today, end);
    const byDate = new Map();
    rows.forEach((r) => {
      const list = byDate.get(r.visit_date) || [];
      list.push(r);
      byDate.set(r.visit_date, list);
    });
    const validPkgIds = new Set(this.listPackages(venueId, { activeOnly: false }).map((p) => Number(p.id)));
    const timestamp = nowIso();
    const insert = this.db.prepare(`
      INSERT INTO portal_venue_sessions
        (venue_id, package_id, title, visit_date, start_time, end_time, quota, status, notes, audience, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open', '', ?, 'jadwal', ?, ?)
    `);
    const update = this.db.prepare(`
      UPDATE portal_venue_sessions
      SET package_id = ?, title = ?, end_time = ?, quota = ?, audience = ?, status = ?, source = 'jadwal', updated_at = ?
      WHERE id = ?
    `);
    const run = this.db.transaction(() => {
      for (let date = today; date <= end; date = addDaysIso(date, 1)) {
        const desired = slotsForDate(schedule.weekly, schedule.holidays, date);
        const existing = byDate.get(date) || [];
        const wanted = new Set(desired.map((s) => s.start));
        desired.forEach((slot) => {
          const pkgId = slot.packageId && validPkgIds.has(Number(slot.packageId)) ? Number(slot.packageId) : null;
          const match = existing.find((r) => r.start_time === slot.start);
          if (!match) {
            insert.run(venueId, pkgId, slot.title, date, slot.start, slot.end, slot.quota, slot.audience, timestamp, timestamp);
            out.created += 1;
            return;
          }
          // Sesi tambahan (manual) dan sesi yang diubah satu per satu oleh pengelola tidak ditimpa.
          if (!full || match.source === 'manual' || match.source === 'jadwal_ubah') return;
          const booked = this.bookedForSession(match.id);
          // Sesi yang sebelumnya ditutup otomatis karena jadwal berubah dibuka lagi.
          const status = match.source === 'jadwal_off' ? 'open' : match.status;
          update.run(pkgId, slot.title, slot.end, Math.max(slot.quota, booked), slot.audience, status, timestamp, match.id);
          out.updated += 1;
        });
        if (!full) continue;
        // Sesi tambahan (manual) ikut ditutup pada hari libur yang diatur tutup,
        // dan dibuka kembali bila tanggal itu tidak lagi diliburkan.
        const holidayClosed = schedule.holidays.some((h) => h.date === date && h.mode === 'tutup');
        existing.forEach((r) => {
          if (holidayClosed && r.source === 'manual' && r.status === 'open') {
            this.db.prepare(`
              UPDATE portal_venue_sessions SET status = 'closed', source = 'manual_libur', updated_at = ? WHERE id = ?
            `).run(timestamp, r.id);
            out.closed += 1;
          } else if (!holidayClosed && r.source === 'manual_libur') {
            this.db.prepare(`
              UPDATE portal_venue_sessions SET status = 'open', source = 'manual', updated_at = ? WHERE id = ?
            `).run(timestamp, r.id);
          }
        });
        existing
          .filter((r) => (r.source === 'jadwal' || r.source === 'jadwal_ubah') && !wanted.has(r.start_time))
          .forEach((r) => {
            if (this.sessionReferenceCount(r.id) === 0) {
              this.db.prepare('DELETE FROM portal_venue_sessions WHERE id = ?').run(r.id);
              out.removed += 1;
            } else {
              this.db.prepare(`
                UPDATE portal_venue_sessions SET status = 'closed', source = 'jadwal_off', updated_at = ? WHERE id = ?
              `).run(timestamp, r.id);
              out.closed += 1;
            }
          });
      }
    });
    run();
    return out;
  }

  /** Info kalender untuk pemesan: batas tanggal dan daftar hari libur/tanggal khusus. */
  calendarInfo(venueId) {
    const schedule = this.getSchedule(venueId);
    const today = todayJakarta();
    if (!schedule || !schedule.active) return { today, lastDate: null, holidays: [] };
    const lastDate = addDaysIso(today, schedule.windowDays);
    return {
      today,
      lastDate,
      holidays: schedule.holidays
        .filter((h) => h.date >= today && h.date <= lastDate)
        .map((h) => ({ date: h.date, name: h.name, closed: h.mode === 'tutup' })),
    };
  }

  listSessions(venueId, { from = null, to = null } = {}) {
    this.syncScheduleSessions(venueId);
    const clauses = ['venue_id = ?'];
    const params = [venueId];
    if (from) { clauses.push('visit_date >= ?'); params.push(from); }
    if (to) { clauses.push('visit_date <= ?'); params.push(to); }
    const rows = this.db.prepare(`
      SELECT * FROM portal_venue_sessions
      WHERE ${clauses.join(' AND ')}
      ORDER BY visit_date ASC, start_time ASC
    `).all(...params);
    return rows.map((row) => shapeSession(row, this.bookedForSession(row.id)));
  }

  findSession(id, venueId) {
    return this.db.prepare(
      'SELECT * FROM portal_venue_sessions WHERE id = ? AND venue_id = ?'
    ).get(id, venueId) || null;
  }

  publicSessions(venueId) {
    this.syncScheduleSessions(venueId);
    const today = todayJakarta();
    return this.db.prepare(`
      SELECT * FROM portal_venue_sessions
      WHERE venue_id = ? AND visit_date >= ?
      ORDER BY visit_date ASC, start_time ASC
      LIMIT 2000
    `).all(venueId, today).map((row) => shapeSession(row, this.bookedForSession(row.id)));
  }

  createSession(venueId, data) {
    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_venue_sessions
        (venue_id, package_id, title, visit_date, start_time, end_time, quota, status, notes, audience, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      venueId,
      data.packageId || null,
      String(data.title || 'Sesi Kunjungan').trim(),
      String(data.visitDate || '').trim(),
      String(data.startTime || '').trim(),
      String(data.endTime || '').trim(),
      Math.max(1, parseInt(data.quota, 10) || 50),
      data.status === 'closed' ? 'closed' : 'open',
      String(data.notes || '').trim(),
      normSessionAudience(data.audience),
      timestamp,
      timestamp
    );
    return this.findSession(inserted.lastInsertRowid, venueId);
  }

  updateSession(id, venueId, data) {
    const current = this.findSession(id, venueId);
    if (!current) return null;
    this.db.prepare(`
      UPDATE portal_venue_sessions
      SET package_id = ?, title = ?, visit_date = ?, start_time = ?, end_time = ?,
          quota = ?, status = ?, notes = ?, audience = ?, source = ?, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(
      data.packageId !== undefined ? data.packageId : current.package_id,
      data.title !== undefined ? String(data.title).trim() : current.title,
      data.visitDate !== undefined ? String(data.visitDate).trim() : current.visit_date,
      data.startTime !== undefined ? String(data.startTime).trim() : current.start_time,
      data.endTime !== undefined ? String(data.endTime).trim() : current.end_time,
      data.quota !== undefined ? Math.max(1, parseInt(data.quota, 10) || 50) : current.quota,
      data.status !== undefined
        ? (data.status === 'closed' ? 'closed' : 'open')
        : current.status,
      data.notes !== undefined ? String(data.notes).trim() : current.notes,
      data.audience !== undefined ? normSessionAudience(data.audience) : normSessionAudience(current.audience),
      // Sesi dari jadwal mingguan yang diubah satu per satu tidak lagi ditimpa saat jadwal disimpan.
      current.source === 'jadwal' ? 'jadwal_ubah' : (current.source || 'manual'),
      nowIso(),
      id,
      venueId
    );
    return this.findSession(id, venueId);
  }

  deleteSession(id, venueId) {
    const target = this.findSession(id, venueId);
    if (target && String(target.source || '').startsWith('jadwal')) {
      const error = new Error('Sesi ini dibuat dari jadwal mingguan. Tutup sesinya, atau ubah jadwal mingguan / hari libur.');
      error.statusCode = 409;
      throw error;
    }
    const used = this.db.prepare(`
      SELECT COUNT(*) AS total FROM booking_requests
      WHERE session_id = ? AND venue_local_id = ?
    `).get(id, venueId);
    if (used && used.total > 0) {
      const error = new Error('Jadwal sudah dipakai pengajuan. Tutup jadwal daripada menghapusnya.');
      error.statusCode = 409;
      throw error;
    }
    return this.db.prepare(
      'DELETE FROM portal_venue_sessions WHERE id = ? AND venue_id = ?'
    ).run(id, venueId).changes > 0;
  }
  // ======================================================================
  // ADD-ON (makan siang, suvenir, foto, dll.)
  // ======================================================================
  listAddons(venueId, { activeOnly = false, buyer = null } = {}) {
    const rows = this.db.prepare(`
      SELECT * FROM portal_venue_addons WHERE venue_id = ?
      ${activeOnly ? "AND status = 'active'" : ''}
      ORDER BY sort_order ASC, id ASC
    `).all(venueId);
    return rows
      .filter((row) => !buyer || audienceAllows(row.audience, buyer))
      .map(shapeAddon);
  }

  findAddon(id, venueId) {
    return this.db.prepare('SELECT * FROM portal_venue_addons WHERE id = ? AND venue_id = ?')
      .get(id, venueId) || null;
  }

  validateAddonInput(data, current = null) {
    const pick = (key, fallback) => (data[key] !== undefined ? data[key] : fallback);
    const name = String(pick('name', current ? current.name : '') || '').trim();
    if (name.length < 2) {
      const err = new Error('Nama add-on minimal 2 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const price = parseInt(pick('price', current ? current.price : 0), 10);
    if (!Number.isFinite(price) || price < 0) {
      const err = new Error('Harga add-on tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    return {
      name,
      description: String(pick('description', current ? current.description : '') || '').trim(),
      price,
      unit: pick('unit', current ? current.unit : 'per_orang') === 'per_item' ? 'per_item' : 'per_orang',
      audience: normAudience(pick('audience', current ? current.audience : 'semua')),
      status: pick('status', current ? current.status : 'active') === 'inactive' ? 'inactive' : 'active',
      sortOrder: parseInt(pick('sortOrder', current ? current.sort_order : 0), 10) || 0,
    };
  }

  createAddon(venueId, data = {}) {
    const v = this.validateAddonInput(data);
    const timestamp = nowIso();
    const inserted = this.db.prepare(`
      INSERT INTO portal_venue_addons
        (venue_id, name, description, price, unit, audience, status, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(venueId, v.name, v.description, v.price, v.unit, v.audience, v.status, v.sortOrder, timestamp, timestamp);
    return shapeAddon(this.findAddon(inserted.lastInsertRowid, venueId));
  }

  updateAddon(id, venueId, data = {}) {
    const current = this.findAddon(id, venueId);
    if (!current) return null;
    const v = this.validateAddonInput(data, current);
    this.db.prepare(`
      UPDATE portal_venue_addons
      SET name = ?, description = ?, price = ?, unit = ?, audience = ?, status = ?, sort_order = ?, updated_at = ?
      WHERE id = ? AND venue_id = ?
    `).run(v.name, v.description, v.price, v.unit, v.audience, v.status, v.sortOrder, nowIso(), id, venueId);
    return shapeAddon(this.findAddon(id, venueId));
  }

  deleteAddon(id, venueId) {
    return this.db.prepare('DELETE FROM portal_venue_addons WHERE id = ? AND venue_id = ?')
      .run(id, venueId).changes > 0;
  }

  /**
   * Hitung add-on terpilih di server (harga diambil dari database, bukan klien).
   * `selection`: [{ id, qty }]. Add-on "per orang" otomatis dikali `people`.
   */
  priceAddons(venueId, selection, { buyer = null, people = 1 } = {}) {
    const list = Array.isArray(selection) ? selection : safeJson(selection, []);
    const items = [];
    const seen = new Set();
    for (const entry of Array.isArray(list) ? list : []) {
      const id = parseInt(entry && (entry.id ?? entry.addonId), 10);
      if (!Number.isFinite(id) || seen.has(id)) continue;
      seen.add(id);
      const row = this.findAddon(id, venueId);
      if (!row || row.status !== 'active') {
        const err = new Error('Ada add-on yang sudah tidak tersedia. Muat ulang halaman lalu pilih kembali.');
        err.statusCode = 409;
        throw err;
      }
      if (buyer && !audienceAllows(row.audience, buyer)) {
        const err = new Error(`Add-on "${row.name}" tidak tersedia untuk pemesanan ini.`);
        err.statusCode = 400;
        throw err;
      }
      const qty = row.unit === 'per_orang'
        ? Math.max(1, parseInt(people, 10) || 1)
        : Math.max(1, Math.min(500, parseInt(entry.qty ?? entry.quantity, 10) || 1));
      const price = Number(row.price) || 0;
      items.push({
        id: row.id,
        name: row.name,
        unit: row.unit,
        unitLabel: row.unit === 'per_item' ? 'per item' : 'per orang',
        price,
        qty,
        total: price * qty,
      });
    }
    return { items, total: items.reduce((sum, item) => sum + item.total, 0) };
  }
}

const instance = new VenueModel();

module.exports = instance;
module.exports.VenueModel = VenueModel;
module.exports.shapeVenue = shapeVenue;
module.exports.shapeManager = shapeManager;
module.exports.shapePackage = shapePackage;
module.exports.shapeSession = shapeSession;
module.exports.publicVenue = publicVenue;
module.exports.safeJson = safeJson;
module.exports.sanitizeMapPins = sanitizeMapPins;
module.exports.PIN_CATEGORIES = PIN_CATEGORIES;
module.exports.shapeAddon = shapeAddon;
module.exports.AUDIENCE_LABELS = AUDIENCE_LABELS;
module.exports.normAudience = normAudience;
module.exports.audienceAllows = audienceAllows;
module.exports.meetsLeadTime = meetsLeadTime;
module.exports.sanitizeAvailableDays = sanitizeAvailableDays;
module.exports.packageAllowsDate = packageAllowsDate;
module.exports.availableDaysLabel = availableDaysLabel;
module.exports.lastOrderDate = lastOrderDate;
module.exports.daysUntil = daysUntil;
module.exports.todayJakarta = todayJakarta;
module.exports.nowTimeJakarta = nowTimeJakarta;
module.exports.normSessionAudience = normSessionAudience;
module.exports.effectiveManagementMode = effectiveManagementMode;
module.exports.managementFields = managementFields;
module.exports.coverUrl = coverUrl;
module.exports.stampUrl = stampUrl;
module.exports.frameUrl = frameUrl;
module.exports.sanitizePosts = sanitizePosts;
module.exports.sanitizeBenefits = sanitizeBenefits;
module.exports.sipCard = sipCard;
module.exports.normalizeSipDesign = normalizeSipDesign;
