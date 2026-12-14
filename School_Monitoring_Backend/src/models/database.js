/**
 * Database Portal Nino & Nina Adventure (SQLite terpisah).
 *
 * PORTAL ADALAH HALAMAN UTAMA GURU, ANAK, DAN ORANG TUA.
 * Karena itu portal memegang data yang menjadi miliknya sendiri:
 *   - akun guru (portal_teachers)
 *   - akun anak + kode akses orang tua (portal_children)
 *   - catatan sikap & perilaku harian (behavior_logs, behavior_scores)
 *   - pengajuan kunjungan + dokumen surat (booking_requests, portal_documents)
 *   - cache narasi AI (insight_cache)
 *
 * Data kunjungan resmi & penilaian venue disimpan di database portal untuk
 * venue lokal; integrasi venue eksternal bersifat opsional.
 * Portal hanya merujuk `venue_reservation_id` / `venue_student_id` tanpa
 * foreign key lintas layanan, sehingga venue dapat diganti tanpa migrasi data.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const config = require('../config');

let instance = null;

const SCHEMA = `
-- ===========================================================================
-- 1. AKUN GURU
-- ===========================================================================
CREATE TABLE IF NOT EXISTS portal_teachers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash   TEXT NOT NULL,
  phone           TEXT,
  venue_code      TEXT NOT NULL DEFAULT 'BPBD-JABAR',
  venue_school_id INTEGER,
  school_name     TEXT,
  city            TEXT,
  school_address  TEXT,
  headmaster_name TEXT,
  headmaster_nip  TEXT,
  headmaster_signature TEXT,
  education_level TEXT NOT NULL DEFAULT 'SD'
                  CHECK(education_level IN ('PAUD', 'SD', 'SMP', 'SMA')),
  status          TEXT NOT NULL DEFAULT 'active'
                  CHECK(status IN ('active', 'inactive')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_teachers_email ON portal_teachers(email);
CREATE INDEX IF NOT EXISTS idx_teachers_school ON portal_teachers(venue_school_id);

-- ===========================================================================
-- 2. AKUN ANAK + KODE AKSES ORANG TUA
-- ===========================================================================
CREATE TABLE IF NOT EXISTS portal_children (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id            INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  name                  TEXT NOT NULL,
  gender                TEXT NOT NULL DEFAULT 'L' CHECK(gender IN ('L', 'P')),
  class_name            TEXT NOT NULL DEFAULT 'Kelas A',
  nisn                  TEXT,
  birth_date            TEXT,
  parent_name           TEXT,
  parent_phone          TEXT,
  access_code           TEXT NOT NULL UNIQUE,
  access_code_active    INTEGER NOT NULL DEFAULT 1,
  venue_student_id      INTEGER,
  venue_reservation_id  INTEGER,
  notes                 TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_children_teacher ON portal_children(teacher_id, class_name);
CREATE INDEX IF NOT EXISTS idx_children_code ON portal_children(access_code);
CREATE INDEX IF NOT EXISTS idx_children_code_lower ON portal_children(LOWER(access_code));
CREATE INDEX IF NOT EXISTS idx_children_venue ON portal_children(venue_student_id);

-- ===========================================================================
-- 3. CATATAN SIKAP & PERILAKU HARIAN (diisi guru)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS behavior_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  child_id     INTEGER NOT NULL REFERENCES portal_children(id) ON DELETE CASCADE,
  teacher_id   INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  log_date     TEXT NOT NULL,
  mood         TEXT,
  general_note TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE(child_id, log_date)
);

CREATE INDEX IF NOT EXISTS idx_behavior_logs_child ON behavior_logs(child_id, log_date);
CREATE INDEX IF NOT EXISTS idx_behavior_logs_teacher ON behavior_logs(teacher_id, log_date);

CREATE TABLE IF NOT EXISTS behavior_scores (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  log_id         INTEGER NOT NULL REFERENCES behavior_logs(id) ON DELETE CASCADE,
  dimension_code TEXT NOT NULL,
  dimension_name TEXT NOT NULL,
  score          INTEGER NOT NULL CHECK(score BETWEEN 0 AND 3),
  observation    TEXT,
  created_at     TEXT NOT NULL,
  UNIQUE(log_id, dimension_code)
);

-- ===========================================================================
-- 4. PENGAJUAN KUNJUNGAN KE VENUE
-- ===========================================================================
CREATE TABLE IF NOT EXISTS booking_requests (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id            INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  venue_code            TEXT,
  venue_name            TEXT,
  venue_reservation_id  INTEGER,
  booking_code          TEXT,
  session_id            INTEGER NOT NULL,
  session_title         TEXT,
  visit_date            TEXT,
  start_time            TEXT,
  end_time              TEXT,
  package_id            INTEGER,
  package_code          TEXT,
  package_name          TEXT,
  student_count         INTEGER NOT NULL DEFAULT 0,
  teacher_count         INTEGER NOT NULL DEFAULT 1,
  companion_count       INTEGER NOT NULL DEFAULT 0,
  child_ids             TEXT,
  pic_name              TEXT,
  pic_phone             TEXT,
  pic_email             TEXT,
  notes                 TEXT,
  venue_notes           TEXT,
  status                TEXT NOT NULL DEFAULT 'PENDING'
                        CHECK(status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED', 'REJECTED', 'CANCELLED', 'FAILED')),
  venue_status          TEXT,
  last_synced_at        TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_booking_teacher ON booking_requests(teacher_id, created_at);

-- ===========================================================================
-- 5. DOKUMEN (surat permohonan, surat tugas, lampiran)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS portal_documents (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id         INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  booking_request_id INTEGER REFERENCES booking_requests(id) ON DELETE SET NULL,
  kind               TEXT NOT NULL DEFAULT 'lainnya'
                     CHECK(kind IN ('surat_permohonan', 'surat_tugas', 'lainnya')),
  original_name      TEXT NOT NULL,
  file_name          TEXT NOT NULL,
  mime               TEXT,
  size               INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_teacher ON portal_documents(teacher_id, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_booking ON portal_documents(booking_request_id);

-- ===========================================================================
-- 6. CACHE NARASI AI
-- ===========================================================================
CREATE TABLE IF NOT EXISTS insight_cache (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cache_key     TEXT NOT NULL UNIQUE,
  audience      TEXT NOT NULL CHECK(audience IN ('teacher', 'parent')),
  scope         TEXT NOT NULL CHECK(scope IN ('daily', 'period')),
  subject_ref   TEXT NOT NULL,
  payload_hash  TEXT NOT NULL,
  content_json  TEXT NOT NULL,
  model_used    TEXT,
  engine        TEXT,
  fallback_used INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_insight_cache_key ON insight_cache(cache_key, expires_at);
CREATE INDEX IF NOT EXISTS idx_insight_cache_subject ON insight_cache(subject_ref);
`;

/**
 * Skema DETEKSI PERILAKU KELAS (kamera + sesi + potret analisis).
 *
 * Tabel dipisah dari tabel akademik karena sifatnya operasional:
 *   - detection_cameras   : CCTV milik SEKOLAH, dikelompokkan per kelas.
 *   - detection_sessions  : satu sesi "mulai deteksi" oleh guru.
 *   - detection_observations : potret ringkas tiap beberapa detik.
 *
 * Kata sandi CCTV TIDAK pernah disimpan apa adanya: kolom `password_enc`
 * berisi AES-256-GCM (lihat services/secret.service.js).
 */
const DETECTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS detection_cameras (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  school_key   TEXT NOT NULL,
  school_id    INTEGER,
  class_name   TEXT NOT NULL DEFAULT '',
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'rtsp'
               CHECK(kind IN ('browser', 'rtsp', 'mjpeg', 'hls', 'snapshot')),
  url          TEXT NOT NULL DEFAULT '',
  username     TEXT,
  password_enc TEXT,
  notes        TEXT,
  enabled      INTEGER NOT NULL DEFAULT 1,
  created_by   INTEGER,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_detection_cameras_scope
  ON detection_cameras(school_key, class_name);

CREATE TABLE IF NOT EXISTS detection_sessions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id    INTEGER NOT NULL,
  school_key    TEXT NOT NULL,
  school_id     INTEGER,
  school_name   TEXT,
  class_name    TEXT NOT NULL DEFAULT '',
  camera_id     INTEGER,
  camera_name   TEXT,
  source_kind   TEXT NOT NULL DEFAULT 'browser',
  status        TEXT NOT NULL DEFAULT 'running'
                CHECK(status IN ('running', 'done', 'aborted')),
  frames        INTEGER NOT NULL DEFAULT 0,
  started_at    TEXT NOT NULL,
  ended_at      TEXT,
  last_seen_at  TEXT,
  summary_json  TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_detection_sessions_teacher
  ON detection_sessions(teacher_id, started_at);
CREATE INDEX IF NOT EXISTS idx_detection_sessions_status
  ON detection_sessions(status, started_at);

CREATE TABLE IF NOT EXISTS detection_observations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  INTEGER NOT NULL REFERENCES detection_sessions(id) ON DELETE CASCADE,
  captured_at TEXT NOT NULL,
  students    INTEGER NOT NULL DEFAULT 0,
  score       REAL NOT NULL DEFAULT 0,
  decision    TEXT,
  activity    TEXT,
  counts_json TEXT NOT NULL DEFAULT '{}',
  width       INTEGER,
  height      INTEGER
);

CREATE INDEX IF NOT EXISTS idx_detection_observations_session
  ON detection_observations(session_id, captured_at);
`;

/**
 * Skema PENGELOLA WISATA (mitra) di dalam portal.
 *
 * Venue yang dikelola sendiri oleh pemiliknya tidak lagi bergantung pada
 * aplikasi EduVisit: paket, jadwal, kunjungan sekolah, persetujuan, dan guru
 * pendamping tersimpan di database portal.
 */
const VENUE_SCHEMA = `
CREATE TABLE IF NOT EXISTS portal_venues (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'Eduwisata',
  city        TEXT,
  address     TEXT,
  description TEXT,
  whatsapp    TEXT,
  email       TEXT,
  status      TEXT NOT NULL DEFAULT 'active'
              CHECK(status IN ('active', 'suspended')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_venue_managers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id      INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  phone         TEXT,
  role          TEXT NOT NULL DEFAULT 'owner'
                CHECK(role IN ('owner', 'fasilitator')),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK(status IN ('active', 'inactive')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_venue_managers_venue ON portal_venue_managers(venue_id);

CREATE TABLE IF NOT EXISTS portal_venue_packages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id         INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  code             TEXT NOT NULL,
  name             TEXT NOT NULL,
  description      TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  price            INTEGER NOT NULL DEFAULT 0,
  min_students     INTEGER NOT NULL DEFAULT 1,
  max_students     INTEGER NOT NULL DEFAULT 200,
  posts_json       TEXT NOT NULL DEFAULT '[]',
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK(status IN ('active', 'inactive')),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE(venue_id, code)
);

CREATE INDEX IF NOT EXISTS idx_venue_packages_venue ON portal_venue_packages(venue_id);

CREATE TABLE IF NOT EXISTS portal_venue_sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id   INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  package_id INTEGER REFERENCES portal_venue_packages(id) ON DELETE SET NULL,
  title      TEXT,
  visit_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time   TEXT NOT NULL,
  quota      INTEGER NOT NULL DEFAULT 50,
  status     TEXT NOT NULL DEFAULT 'open'
             CHECK(status IN ('open', 'closed')),
  notes      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_venue_sessions_venue
  ON portal_venue_sessions(venue_id, visit_date);
`;

/**
 * Skema Raport Digital Kunjungan per wisata (TANPA AI).
 *
 * Setiap venue memiliki indikatornya sendiri (CRUD), penilaian per anak per
 * kunjungan, dan hasil kartu raport digital yang disimpan agar PDF dapat diunduh ulang.
 * AI_Rapot_Perilaku tidak digunakan untuk raport kunjungan wisata.
 */
const RAPORT_SCHEMA = `
CREATE TABLE IF NOT EXISTS portal_raport_indicators (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id    INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  description TEXT,
  stage       TEXT NOT NULL DEFAULT 'Apply'
              CHECK(stage IN ('Experience', 'Engage', 'Conceptualize', 'Apply')),
  category    TEXT NOT NULL DEFAULT 'Kesiapsiagaan',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  badge_name  TEXT,
  badge_icon  TEXT,
  badge_color TEXT,
  badge_image TEXT,
  status      TEXT NOT NULL DEFAULT 'active'
              CHECK(status IN ('active', 'inactive')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE(venue_id, code)
);

CREATE INDEX IF NOT EXISTS idx_raport_indicators_venue
  ON portal_raport_indicators(venue_id, sort_order);

CREATE TABLE IF NOT EXISTS portal_raport_assessments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id         INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  booking_id       INTEGER NOT NULL REFERENCES booking_requests(id) ON DELETE CASCADE,
  child_id         INTEGER NOT NULL REFERENCES portal_children(id) ON DELETE CASCADE,
  indicator_id     INTEGER NOT NULL REFERENCES portal_raport_indicators(id) ON DELETE CASCADE,
  score            INTEGER NOT NULL CHECK(score BETWEEN 0 AND 3),
  scale            TEXT NOT NULL,
  note             TEXT,
  completed        INTEGER NOT NULL DEFAULT 0,
  is_absent        INTEGER NOT NULL DEFAULT 0,
  assessed_by      INTEGER,
  assessed_by_name TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE(booking_id, child_id, indicator_id)
);

CREATE INDEX IF NOT EXISTS idx_raport_assess_booking
  ON portal_raport_assessments(booking_id, child_id);

CREATE TABLE IF NOT EXISTS portal_raports (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id              INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
  booking_id            INTEGER NOT NULL REFERENCES booking_requests(id) ON DELETE CASCADE,
  child_id              INTEGER NOT NULL REFERENCES portal_children(id) ON DELETE CASCADE,
  status_kesiapsiagaan  TEXT NOT NULL,
  ringkasan_capaian     TEXT NOT NULL,
  stage_experience      TEXT,
  stage_engage          TEXT,
  stage_conceptualize   TEXT,
  stage_apply           TEXT,
  narasi_perkembangan   TEXT NOT NULL,
  rekomendasi_json      TEXT NOT NULL DEFAULT '[]',
  catatan_guru_json     TEXT NOT NULL DEFAULT '[]',
  evaluasi_indikator_json TEXT NOT NULL DEFAULT '[]',
  evaluasi_wahana_json  TEXT NOT NULL DEFAULT '[]',
  model_used            TEXT,
  engine                TEXT NOT NULL DEFAULT 'rule-based',
  fallback_used         INTEGER NOT NULL DEFAULT 1,
  generated_at          TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  UNIQUE(booking_id, child_id)
);

CREATE INDEX IF NOT EXISTS idx_raports_venue ON portal_raports(venue_id, generated_at);
`;

/**
 * Skema LAMA (arsip): pendaftar program sebelum digabung ke akun guru.
 * Tabel ini tidak dipakai lagi oleh aplikasi; isinya dipindahkan ke
 * portal_teacher_trainings oleh teacher-training.model dan tetap disimpan.
 * portal_training_modules tetap dipakai untuk modul Pelatihan Guru Pemandu.
 */
const FACILITATOR_SCHEMA = `
CREATE TABLE IF NOT EXISTS portal_facilitators (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id              INTEGER REFERENCES portal_venues(id) ON DELETE SET NULL,
  name                  TEXT NOT NULL,
  email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash         TEXT NOT NULL,
  phone                 TEXT,
  status                TEXT NOT NULL DEFAULT 'pending_training'
                        CHECK(status IN ('pending_training', 'ready', 'active', 'rejected', 'inactive')),
  training_completed_at TEXT,
  approved_at           TEXT,
  approved_by           TEXT,
  admin_notes           TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_facilitators_status ON portal_facilitators(status);
CREATE INDEX IF NOT EXISTS idx_facilitators_venue ON portal_facilitators(venue_id);

CREATE TABLE IF NOT EXISTS portal_training_modules (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  description      TEXT,
  content          TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 15,
  order_num        INTEGER NOT NULL DEFAULT 0,
  required         INTEGER NOT NULL DEFAULT 1,
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK(status IN ('active', 'inactive')),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_training_progress (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  facilitator_id INTEGER NOT NULL REFERENCES portal_facilitators(id) ON DELETE CASCADE,
  module_id     INTEGER NOT NULL REFERENCES portal_training_modules(id) ON DELETE CASCADE,
  score         INTEGER,
  completed_at  TEXT NOT NULL,
  UNIQUE(facilitator_id, module_id)
);

CREATE INDEX IF NOT EXISTS idx_training_progress_facilitator
  ON portal_training_progress(facilitator_id);
`;

/**
 * Skema KIDVERSA SCHOOL VISIT.
 *
 * Berbeda dari kunjungan wisata: program ini dibawa tim Kidversa ke sekolah.
 * Sekolah mengajukan permintaan, admin menjadwalkan dan menugaskan guru pemandu.
 */
const SCHOOL_VISIT_SCHEMA = `
CREATE TABLE IF NOT EXISTS portal_school_visit_programs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL,
  audience         TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 90,
  max_participants INTEGER NOT NULL DEFAULT 100,
  price            INTEGER NOT NULL DEFAULT 0,
  includes_json    TEXT NOT NULL DEFAULT '[]',
  benefits_json    TEXT NOT NULL DEFAULT '[]',
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK(status IN ('active', 'inactive')),
  order_num        INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_school_visits (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  request_code    TEXT NOT NULL UNIQUE,
  school_name     TEXT NOT NULL,
  school_address  TEXT,
  city            TEXT,
  pic_name        TEXT NOT NULL,
  pic_email       TEXT,
  pic_phone       TEXT,
  program_id      INTEGER NOT NULL REFERENCES portal_school_visit_programs(id),
  preferred_date  TEXT,
  preferred_time  TEXT,
  participants    INTEGER NOT NULL DEFAULT 0,
  child_ids       TEXT NOT NULL DEFAULT '[]',
  class_level     TEXT,
  notes           TEXT,
  price           INTEGER NOT NULL DEFAULT 0,
  payment_status  TEXT NOT NULL DEFAULT 'unpaid',
  payment_code    TEXT,
  paid_at         TEXT,
  status          TEXT NOT NULL DEFAULT 'submitted'
                  CHECK(status IN ('submitted', 'approved', 'rejected', 'completed', 'cancelled')),
  facilitator_id  INTEGER REFERENCES portal_facilitators(id) ON DELETE SET NULL,
  scheduled_date  TEXT,
  scheduled_time  TEXT,
  admin_notes     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_school_visits_status ON portal_school_visits(status);
CREATE INDEX IF NOT EXISTS idx_school_visits_facilitator ON portal_school_visits(facilitator_id);

CREATE TABLE IF NOT EXISTS portal_school_visit_indicators (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  program_id  INTEGER,
  badge_name  TEXT,
  badge_color TEXT DEFAULT '#4E1D69',
  badge_image TEXT,
  badge_size  TEXT NOT NULL DEFAULT '5cm x 5cm',
  order_num   INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_school_visit_meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS portal_school_visit_assessments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_id        INTEGER NOT NULL REFERENCES portal_school_visits(id) ON DELETE CASCADE,
  indicator_id    INTEGER NOT NULL REFERENCES portal_school_visit_indicators(id) ON DELETE CASCADE,
  score           INTEGER NOT NULL DEFAULT 0,
  scale           TEXT,
  note            TEXT,
  completed       INTEGER NOT NULL DEFAULT 0,
  assessed_by     INTEGER,
  assessed_by_name TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE(visit_id, indicator_id)
);

CREATE INDEX IF NOT EXISTS idx_school_visit_assessments_visit
  ON portal_school_visit_assessments(visit_id);
`;

/**
 * Skema MEMBER EKSKLUSIF GURU (Silver, Gold, Platinum), E-Book Google Books,
 * serta Katalog & Pesanan Merchandise Kidversa.
 *
 * Eksklusif untuk akun guru (`portal_teachers`), tidak berlaku untuk
 * kepala sekolah (`portal_headmasters`).
 */
const TEACHER_MEMBER_SCHEMA = `
CREATE TABLE IF NOT EXISTS teacher_member_plans (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  code                     TEXT NOT NULL UNIQUE CHECK(code IN ('silver', 'gold', 'platinum')),
  name                     TEXT NOT NULL,
  tagline                  TEXT,
  price                    INTEGER NOT NULL DEFAULT 100000,
  duration_months          INTEGER NOT NULL DEFAULT 3,
  facilitator_discount_pct INTEGER NOT NULL DEFAULT 15,
  merchandise_discount_pct INTEGER NOT NULL DEFAULT 10,
  referral_discount_amount INTEGER NOT NULL DEFAULT 15000,
  referral_bonus_days      INTEGER NOT NULL DEFAULT 15,
  badge                    TEXT,
  recommended              INTEGER NOT NULL DEFAULT 0,
  perks_json               TEXT NOT NULL DEFAULT '[]',
  order_num                INTEGER NOT NULL DEFAULT 0,
  active                   INTEGER NOT NULL DEFAULT 1,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_member_ebooks (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL UNIQUE,
  title            TEXT NOT NULL,
  author           TEXT,
  description      TEXT,
  google_books_url TEXT NOT NULL,
  min_tier         TEXT NOT NULL DEFAULT 'silver' CHECK(min_tier IN ('silver', 'gold', 'platinum')),
  order_num        INTEGER NOT NULL DEFAULT 0,
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_member_webinars (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  speaker     TEXT,
  description TEXT,
  schedule_at TEXT,
  platform    TEXT,
  meeting_url TEXT NOT NULL,
  min_tier    TEXT NOT NULL DEFAULT 'silver' CHECK(min_tier IN ('silver', 'gold', 'platinum')),
  order_num   INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_member_transactions (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number           TEXT NOT NULL UNIQUE,
  teacher_id               INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  plan_code                TEXT NOT NULL,
  plan_name                TEXT NOT NULL,
  duration_months          INTEGER NOT NULL DEFAULT 3,
  base_amount              INTEGER NOT NULL DEFAULT 0,
  referral_code            TEXT,
  referrer_teacher_id      INTEGER REFERENCES portal_teachers(id) ON DELETE SET NULL,
  referral_discount_amount INTEGER NOT NULL DEFAULT 0,
  referral_bonus_applied   INTEGER NOT NULL DEFAULT 0,
  admin_fee                INTEGER NOT NULL DEFAULT 0,
  total_amount             INTEGER NOT NULL DEFAULT 0,
  payment_method           TEXT NOT NULL,
  payment_channel_label    TEXT,
  payment_target           TEXT,
  payer_name               TEXT,
  payer_email              TEXT,
  payer_phone              TEXT,
  proof_reference          TEXT,
  proof_note               TEXT,
  proof_image              TEXT,
  paid_amount_reported     INTEGER,
  transfer_date            TEXT,
  status                   TEXT NOT NULL DEFAULT 'pending'
                           CHECK(status IN ('pending', 'waiting_verification', 'paid', 'rejected', 'cancelled', 'expired')),
  period_start             TEXT,
  period_end               TEXT,
  expires_at               TEXT,
  paid_at                  TEXT,
  verified_by              TEXT,
  verified_at              TEXT,
  rejection_reason         TEXT,
  notes                    TEXT,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_teacher_member_tx_teacher
  ON teacher_member_transactions(teacher_id, created_at);
CREATE INDEX IF NOT EXISTS idx_teacher_member_tx_status
  ON teacher_member_transactions(status, created_at);

CREATE TABLE IF NOT EXISTS merchandise_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'Merchandise',
  description TEXT,
  price       INTEGER NOT NULL DEFAULT 0,
  stock       INTEGER NOT NULL DEFAULT 0,
  badge       TEXT,
  image_url   TEXT,
  order_num   INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS merchandise_orders (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number          TEXT NOT NULL UNIQUE,
  teacher_id            INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
  member_tier           TEXT,
  discount_pct          INTEGER NOT NULL DEFAULT 0,
  items_json            TEXT NOT NULL DEFAULT '[]',
  subtotal_amount       INTEGER NOT NULL DEFAULT 0,
  discount_amount       INTEGER NOT NULL DEFAULT 0,
  admin_fee             INTEGER NOT NULL DEFAULT 0,
  total_amount          INTEGER NOT NULL DEFAULT 0,
  payment_method        TEXT NOT NULL,
  payment_channel_label TEXT,
  payment_target        TEXT,
  recipient_name        TEXT NOT NULL,
  recipient_phone       TEXT,
  shipping_address      TEXT NOT NULL,
  proof_reference       TEXT,
  proof_note            TEXT,
  proof_image           TEXT,
  paid_amount_reported  INTEGER,
  transfer_date         TEXT,
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK(status IN ('pending', 'waiting_verification', 'paid', 'shipped', 'completed', 'rejected', 'cancelled')),
  tracking_number       TEXT,
  verified_by           TEXT,
  verified_at           TEXT,
  rejection_reason      TEXT,
  notes                 TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_merch_orders_teacher
  ON merchandise_orders(teacher_id, created_at);
CREATE INDEX IF NOT EXISTS idx_merch_orders_status
  ON merchandise_orders(status, created_at);
`;

/**
 * Membuat kode sekolah (dibagikan ke guru agar bergabung).
 */
function generateSchoolCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(5);
  let code = '';
  for (let i = 0; i < 5; i += 1) code += alphabet[bytes[i] % alphabet.length];
  return `SC-${code}`;
}

/** Backfill kelas dari data anak yang sudah ada. */
function backfillClasses(db) {
  const rows = db.prepare(`
    SELECT DISTINCT t.school_id AS schoolId, c.class_name AS className
    FROM portal_children c
    JOIN portal_teachers t ON t.id = c.teacher_id
    WHERE t.school_id IS NOT NULL
      AND c.class_name IS NOT NULL
      AND TRIM(c.class_name) <> ''
  `).all();

  const insert = db.prepare('INSERT OR IGNORE INTO portal_classes (school_id, name, created_at) VALUES (?, ?, ?)');
  const now = new Date().toISOString();
  for (const row of rows) {
    insert.run(row.schoolId, String(row.className).trim(), now);
  }
}

/**
 * Backfill: guru lama (belum punya sekolah) dibuatkan baris sekolah aktif,
 * lalu kepala sekolah ditautkan ke sekolah tersebut.
 */
function backfillSchools(db) {
  const teachers = db.prepare(`
    SELECT id, school_name, city, school_address, education_level
    FROM portal_teachers
    WHERE school_id IS NULL AND school_name IS NOT NULL AND TRIM(school_name) <> ''
  `).all();

  for (const teacher of teachers) {
    const name = String(teacher.school_name).trim();
    let school = db.prepare('SELECT * FROM portal_schools WHERE LOWER(name) = LOWER(?)').get(name);

    if (!school) {
      const now = new Date();
      const expires = new Date(now);
      expires.setFullYear(expires.getFullYear() + 1);
      db.prepare(`
        INSERT INTO portal_schools
          (name, city, address, education_level, access_code, license_status,
           license_expires_at, license_months, approved_by, approved_at, notes,
           created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'active', ?, 12, 'migrasi', ?, ?, ?, ?)
      `).run(
        name,
        teacher.city || null,
        teacher.school_address || null,
        teacher.education_level || 'SD',
        generateSchoolCode(),
        expires.toISOString(),
        now.toISOString(),
        'Data lama dimigrasikan otomatis dengan lisensi 12 bulan.',
        now.toISOString(),
        now.toISOString()
      );
      school = db.prepare('SELECT * FROM portal_schools WHERE LOWER(name) = LOWER(?)').get(name);
    }

    if (school) {
      db.prepare('UPDATE portal_teachers SET school_id = ? WHERE id = ?').run(school.id, teacher.id);
    }
  }

  // Tautkan kepala sekolah lama ke sekolah (lewat guru pembuatnya).
  const headmasters = db.prepare('SELECT id, teacher_id FROM portal_headmasters WHERE school_id IS NULL').all();
  for (const row of headmasters) {
    if (!row.teacher_id) continue;
    const teacher = db.prepare('SELECT school_id FROM portal_teachers WHERE id = ?').get(row.teacher_id);
    if (teacher && teacher.school_id) {
      db.prepare('UPDATE portal_headmasters SET school_id = ? WHERE id = ?').run(teacher.school_id, row.id);
    }
  }
}

function getDatabase(dbPath = config.dbPath) {
  if (instance) return instance;

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  instance = new Database(dbPath);
  instance.pragma('journal_mode = WAL');
  instance.pragma('foreign_keys = ON');
  instance.pragma('busy_timeout = 5000');
  instance.exec(SCHEMA);

  // Migrasi ringan: tambah kolom baru pada database yang sudah ada.
  const teacherColumns = instance.prepare('PRAGMA table_info(portal_teachers)').all()
    .map((column) => column.name);
  if (!teacherColumns.includes('city')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN city TEXT');
  }
  if (!teacherColumns.includes('school_address')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN school_address TEXT');
  }
  if (!teacherColumns.includes('headmaster_name')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN headmaster_name TEXT');
  }
  if (!teacherColumns.includes('headmaster_nip')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN headmaster_nip TEXT');
  }
  if (!teacherColumns.includes('headmaster_signature')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN headmaster_signature TEXT');
  }
  if (!teacherColumns.includes('teacher_code')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN teacher_code TEXT');
  }
  if (!teacherColumns.includes('assigned_class')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN assigned_class TEXT');
  }

  // Backfill teacher_code (GR-XXXXX) bagi akun guru/sekolah lama yang belum memilikinya.
  const teachersWithoutCode = instance.prepare(
    "SELECT id FROM portal_teachers WHERE teacher_code IS NULL OR TRIM(teacher_code) = ''"
  ).all();
  if (teachersWithoutCode.length > 0) {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const updCode = instance.prepare('UPDATE portal_teachers SET teacher_code = ? WHERE id = ?');
    for (const row of teachersWithoutCode) {
      let candidate = '';
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const bytes = crypto.randomBytes(5);
        let seg = '';
        for (let i = 0; i < 5; i += 1) seg += alphabet[bytes[i] % alphabet.length];
        const code = `GR-${seg}`;
        const dup = instance.prepare('SELECT 1 FROM portal_teachers WHERE teacher_code = ?').get(code);
        if (!dup) { candidate = code; break; }
      }
      if (candidate) updCode.run(candidate, row.id);
    }
  }

  // booking_requests: kolom wisata (venue) untuk multi-wisata.
  const bookingColumns = instance.prepare('PRAGMA table_info(booking_requests)').all()
    .map((column) => column.name);
  if (!bookingColumns.includes('venue_code')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN venue_code TEXT');
  }
  if (!bookingColumns.includes('venue_name')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN venue_name TEXT');
  }
  if (!bookingColumns.includes('child_ids')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN child_ids TEXT');
  }
  if (!bookingColumns.includes('venue_notes')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN venue_notes TEXT');
  }
  if (!bookingColumns.includes('letter_number')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN letter_number TEXT');
  }
  if (!bookingColumns.includes('teacher_ids')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN teacher_ids TEXT');
  }

  // -------------------------------------------------------------------------
  // Nomor surat resmi (dipesan saat pratinjau, dipakai saat dikirim)
  // -------------------------------------------------------------------------
  instance.exec(`
    CREATE TABLE IF NOT EXISTS letter_numbers (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      key        TEXT NOT NULL UNIQUE,
      number     TEXT NOT NULL,
      year       INTEGER NOT NULL,
      seq        INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_letter_numbers_year ON letter_numbers(year);
  `);

  // -------------------------------------------------------------------------
  // Kepala sekolah (dashboard sendiri, akses lewat kode)
  // -------------------------------------------------------------------------
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_headmasters (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id  INTEGER,
      school_id   INTEGER,
      access_code TEXT NOT NULL UNIQUE,
      name        TEXT,
      nip         TEXT,
      signature   TEXT,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_headmasters_teacher ON portal_headmasters(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_headmasters_school ON portal_headmasters(school_id);
  `);

  // -------------------------------------------------------------------------
  // SEKOLAH & LISENSI (paket free aktif otomatis; fitur pro berbayar)
  // -------------------------------------------------------------------------
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_schools (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      name               TEXT NOT NULL,
      city               TEXT,
      address            TEXT,
      education_level    TEXT NOT NULL DEFAULT 'SD',
      phone              TEXT,
      email              TEXT,
      access_code        TEXT NOT NULL UNIQUE,
      plan_tier          TEXT NOT NULL DEFAULT 'free'
                         CHECK(plan_tier IN ('free', 'pro')),
      license_status     TEXT NOT NULL DEFAULT 'active'
                         CHECK(license_status IN ('pending', 'active', 'suspended', 'expired')),
      license_expires_at TEXT,
      license_months     INTEGER NOT NULL DEFAULT 12,
      approved_by        TEXT,
      approved_at        TEXT,
      notes              TEXT,
      created_at         TEXT NOT NULL,
      updated_at         TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_schools_status ON portal_schools(license_status);
  `);

  const schoolCols = instance.prepare('PRAGMA table_info(portal_schools)').all()
    .map((column) => column.name);
  // Alamat terstruktur: Negara > Provinsi > Kota/Kab > Kecamatan > Kelurahan > Kode pos.
  for (const col of ['country', 'province', 'district', 'village', 'postal_code', 'street']) {
    if (!schoolCols.includes(col)) instance.exec(`ALTER TABLE portal_schools ADD COLUMN ${col} TEXT`);
  }
  if (!schoolCols.includes('plan_tier')) {
    instance.exec("ALTER TABLE portal_schools ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'free'");
    // Sekolah lama yang sudah diaktifkan dengan masa berlaku berbayar dipertahankan sebagai 'pro'.
    instance.exec("UPDATE portal_schools SET plan_tier = 'pro' WHERE license_status = 'active' AND license_expires_at IS NOT NULL");
  }

  // -------------------------------------------------------------------------
  // TRANSAKSI LANGGANAN SEKOLAH (Free -> Pro berbayar)
  // -------------------------------------------------------------------------
  instance.exec(`
    CREATE TABLE IF NOT EXISTS school_transactions (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number        TEXT NOT NULL UNIQUE,
      school_id             INTEGER NOT NULL REFERENCES portal_schools(id) ON DELETE CASCADE,
      created_by_teacher_id INTEGER REFERENCES portal_teachers(id) ON DELETE SET NULL,
      plan_code             TEXT NOT NULL,
      plan_name             TEXT NOT NULL,
      duration_months       INTEGER NOT NULL DEFAULT 1,
      base_amount           INTEGER NOT NULL DEFAULT 0,
      admin_fee             INTEGER NOT NULL DEFAULT 0,
      discount_amount       INTEGER NOT NULL DEFAULT 0,
      total_amount          INTEGER NOT NULL DEFAULT 0,
      payment_method        TEXT NOT NULL,
      payment_channel_label TEXT,
      payment_target        TEXT,
      payer_name            TEXT,
      payer_email           TEXT,
      payer_phone           TEXT,
      proof_note            TEXT,
      proof_reference       TEXT,
      proof_image           TEXT,
      paid_amount_reported  INTEGER,
      transfer_date         TEXT,
      status                TEXT NOT NULL DEFAULT 'pending'
                            CHECK(status IN ('pending', 'waiting_verification', 'paid', 'rejected', 'cancelled', 'expired')),
      period_start          TEXT,
      period_end            TEXT,
      expires_at            TEXT,
      paid_at               TEXT,
      verified_by           TEXT,
      verified_at           TEXT,
      rejection_reason      TEXT,
      notes                 TEXT,
      created_at            TEXT NOT NULL,
      updated_at            TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_school_tx_school ON school_transactions(school_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_school_tx_status ON school_transactions(status, created_at);

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      code              TEXT NOT NULL UNIQUE,
      name              TEXT NOT NULL,
      tier              TEXT NOT NULL DEFAULT 'pro' CHECK(tier IN ('free', 'pro')),
      duration_months   INTEGER NOT NULL DEFAULT 1,
      base_price        INTEGER NOT NULL DEFAULT 0,
      discount_amount   INTEGER NOT NULL DEFAULT 0,
      price             INTEGER NOT NULL DEFAULT 0,
      badge             TEXT,
      recommended       INTEGER NOT NULL DEFAULT 0,
      description       TEXT,
      features_json     TEXT NOT NULL DEFAULT '[]',
      locked_json       TEXT NOT NULL DEFAULT '[]',
      feature_keys_json TEXT NOT NULL DEFAULT '{}',
      sop_terms         TEXT,
      order_num         INTEGER NOT NULL DEFAULT 0,
      active            INTEGER NOT NULL DEFAULT 1,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  const planColumns = instance.prepare('PRAGMA table_info(subscription_plans)').all()
    .map((column) => column.name);
  if (!planColumns.includes('feature_keys_json')) {
    instance.exec("ALTER TABLE subscription_plans ADD COLUMN feature_keys_json TEXT NOT NULL DEFAULT '{}'");
  }

  const schoolColumns = instance.prepare('PRAGMA table_info(portal_schools)').all()
    .map((column) => column.name);
  if (!schoolColumns.includes('active_plan_code')) {
    instance.exec('ALTER TABLE portal_schools ADD COLUMN active_plan_code TEXT');
  }

  const txColumns = instance.prepare('PRAGMA table_info(school_transactions)').all()
    .map((column) => column.name);
  if (!txColumns.includes('proof_cleared_at')) {
    instance.exec('ALTER TABLE school_transactions ADD COLUMN proof_cleared_at TEXT');
  }
  if (!txColumns.includes('sop_snapshot')) {
    instance.exec('ALTER TABLE school_transactions ADD COLUMN sop_snapshot TEXT');
  }
  if (!txColumns.includes('proof_hash')) {
    instance.exec('ALTER TABLE school_transactions ADD COLUMN proof_hash TEXT');
  }

  if (!teacherColumns.includes('school_id')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN school_id INTEGER');
  }

  // portal_headmasters lama (teacher_id NOT NULL, tanpa school_id) dibangun
  // ulang agar kepala sekolah bisa mendaftar tanpa menunggu guru.
  const headmasterColumns = instance.prepare('PRAGMA table_info(portal_headmasters)').all()
    .map((column) => column.name);
  if (!headmasterColumns.includes('school_id')) {
    instance.exec(`
      CREATE TABLE IF NOT EXISTS portal_headmasters_new (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id  INTEGER,
        school_id   INTEGER,
        access_code TEXT NOT NULL UNIQUE,
        name        TEXT,
        nip         TEXT,
        signature   TEXT,
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );

      INSERT INTO portal_headmasters_new
        (id, teacher_id, access_code, name, nip, signature, created_at, updated_at)
      SELECT id, teacher_id, access_code, name, nip, signature, created_at, updated_at
      FROM portal_headmasters;

      DROP TABLE portal_headmasters;
      ALTER TABLE portal_headmasters_new RENAME TO portal_headmasters;

      CREATE INDEX IF NOT EXISTS idx_headmasters_teacher ON portal_headmasters(teacher_id);
      CREATE INDEX IF NOT EXISTS idx_headmasters_school ON portal_headmasters(school_id);
    `);
  }

  // Kelas: hanya kepala sekolah / admin sekolah yang mengelola (satu kelas per baris).
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_classes (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id     INTEGER NOT NULL,
      name          TEXT NOT NULL,
      grade_level   INTEGER,
      class_code    TEXT,
      academic_year TEXT,
      created_at    TEXT NOT NULL,
      UNIQUE(school_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_classes_school ON portal_classes(school_id);
  `);

  const classCols = instance.prepare('PRAGMA table_info(portal_classes)').all()
    .map((column) => column.name);
  if (!classCols.includes('grade_level')) {
    instance.exec('ALTER TABLE portal_classes ADD COLUMN grade_level INTEGER');
  }
  if (!classCols.includes('class_code')) {
    instance.exec('ALTER TABLE portal_classes ADD COLUMN class_code TEXT');
  }
  if (!classCols.includes('academic_year')) {
    instance.exec('ALTER TABLE portal_classes ADD COLUMN academic_year TEXT');
  }

  const childCols = instance.prepare('PRAGMA table_info(portal_children)').all()
    .map((column) => column.name);
  if (!childCols.includes('entry_status')) {
    instance.exec("ALTER TABLE portal_children ADD COLUMN entry_status TEXT NOT NULL DEFAULT 'aktif'");
  }
  if (!childCols.includes('academic_year')) {
    instance.exec('ALTER TABLE portal_children ADD COLUMN academic_year TEXT');
  }
  if (!childCols.includes('previous_class')) {
    instance.exec('ALTER TABLE portal_children ADD COLUMN previous_class TEXT');
  }

  // -------------------------------------------------------------------------
  // DETEKSI PERILAKU KELAS (kamera, sesi, potret analisis)
  // -------------------------------------------------------------------------
  instance.exec(DETECTION_SCHEMA);

  const observationColumns = instance.prepare('PRAGMA table_info(detection_observations)').all()
    .map((column) => column.name);
  if (!observationColumns.includes('activity')) {
    instance.exec('ALTER TABLE detection_observations ADD COLUMN activity TEXT');
  }

  // -------------------------------------------------------------------------
  // PENGELOLA WISATA (mitra) — venue, staf, paket, jadwal
  // -------------------------------------------------------------------------
  instance.exec(VENUE_SCHEMA);
  instance.exec(RAPORT_SCHEMA);
  instance.exec(FACILITATOR_SCHEMA);
  instance.exec(SCHOOL_VISIT_SCHEMA);
  instance.exec(TEACHER_MEMBER_SCHEMA);

  const memberTeacherCols = instance.prepare('PRAGMA table_info(portal_teachers)').all()
    .map((column) => column.name);
  if (!memberTeacherCols.includes('member_tier')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_tier TEXT');
  }
  if (!memberTeacherCols.includes('member_status')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_status TEXT');
  }
  if (!memberTeacherCols.includes('member_expires_at')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_expires_at TEXT');
  }
  if (!memberTeacherCols.includes('member_activated_at')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_activated_at TEXT');
  }
  if (!memberTeacherCols.includes('member_card_token')) {
    // Token acak untuk QR kartu member -> halaman profil publik (tanpa data kontak).
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_card_token TEXT');
    instance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_member_card_token ON portal_teachers(member_card_token)');
  }
  if (!memberTeacherCols.includes('member_referral_bonus_days')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN member_referral_bonus_days INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberTeacherCols.includes('nip')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN nip TEXT');
  }
  if (!memberTeacherCols.includes('nuptk')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN nuptk TEXT');
  }
  if (!memberTeacherCols.includes('specialty')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN specialty TEXT');
  }
  if (!memberTeacherCols.includes('payout_bank_name')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN payout_bank_name TEXT');
  }
  if (!memberTeacherCols.includes('payout_account_number')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN payout_account_number TEXT');
  }
  if (!memberTeacherCols.includes('payout_account_holder')) {
    instance.exec('ALTER TABLE portal_teachers ADD COLUMN payout_account_holder TEXT');
  }

  const facilitatorCols = instance.prepare('PRAGMA table_info(portal_facilitators)').all()
    .map((column) => column.name);
  if (!facilitatorCols.includes('teacher_id')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN teacher_id INTEGER');
  }
  if (!facilitatorCols.includes('teacher_code')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN teacher_code TEXT');
  }
  if (!facilitatorCols.includes('member_tier')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN member_tier TEXT');
  }
  if (!facilitatorCols.includes('training_base_fee')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_base_fee INTEGER NOT NULL DEFAULT 0');
  }
  if (!facilitatorCols.includes('training_discount_pct')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_discount_pct INTEGER NOT NULL DEFAULT 0');
  }
  if (!facilitatorCols.includes('training_discount_amount')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_discount_amount INTEGER NOT NULL DEFAULT 0');
  }
  if (!facilitatorCols.includes('training_final_fee')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_final_fee INTEGER NOT NULL DEFAULT 0');
  }
  if (!facilitatorCols.includes('training_payment_status')) {
    instance.exec("ALTER TABLE portal_facilitators ADD COLUMN training_payment_status TEXT NOT NULL DEFAULT 'unpaid'");
  }
  if (!facilitatorCols.includes('training_payment_method')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_payment_method TEXT');
  }
  if (!facilitatorCols.includes('training_payment_channel_label')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_payment_channel_label TEXT');
  }
  if (!facilitatorCols.includes('training_payment_target')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_payment_target TEXT');
  }
  if (!facilitatorCols.includes('sender_bank')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN sender_bank TEXT');
  }
  if (!facilitatorCols.includes('sender_account_name')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN sender_account_name TEXT');
  }
  if (!facilitatorCols.includes('proof_reference')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN proof_reference TEXT');
  }
  if (!facilitatorCols.includes('proof_note')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN proof_note TEXT');
  }
  if (!facilitatorCols.includes('proof_image')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN proof_image TEXT');
  }
  if (!facilitatorCols.includes('proof_hash')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN proof_hash TEXT');
  }
  if (!facilitatorCols.includes('proof_cleared_at')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN proof_cleared_at TEXT');
  }
  if (!facilitatorCols.includes('paid_amount_reported')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN paid_amount_reported INTEGER');
  }
  if (!facilitatorCols.includes('transfer_date')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN transfer_date TEXT');
  }
  if (!facilitatorCols.includes('training_paid_at')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_paid_at TEXT');
  }
  if (!facilitatorCols.includes('training_verified_by')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_verified_by TEXT');
  }
  if (!facilitatorCols.includes('training_verified_at')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_verified_at TEXT');
  }
  if (!facilitatorCols.includes('training_rejection_reason')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN training_rejection_reason TEXT');
  }
  if (!facilitatorCols.includes('payout_bank_name')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN payout_bank_name TEXT');
  }
  if (!facilitatorCols.includes('payout_account_number')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN payout_account_number TEXT');
  }
  if (!facilitatorCols.includes('payout_account_holder')) {
    instance.exec('ALTER TABLE portal_facilitators ADD COLUMN payout_account_holder TEXT');
  }

  const memberTxCols = instance.prepare('PRAGMA table_info(teacher_member_transactions)').all()
    .map((column) => column.name);
  if (!memberTxCols.includes('sender_bank')) {
    instance.exec('ALTER TABLE teacher_member_transactions ADD COLUMN sender_bank TEXT');
  }
  if (!memberTxCols.includes('sender_account_name')) {
    instance.exec('ALTER TABLE teacher_member_transactions ADD COLUMN sender_account_name TEXT');
  }
  if (!memberTxCols.includes('proof_hash')) {
    instance.exec('ALTER TABLE teacher_member_transactions ADD COLUMN proof_hash TEXT');
  }
  if (!memberTxCols.includes('proof_cleared_at')) {
    instance.exec('ALTER TABLE teacher_member_transactions ADD COLUMN proof_cleared_at TEXT');
  }

  const merchOrderInfo = instance.prepare('PRAGMA table_info(merchandise_orders)').all();
  const merchOrderCols = merchOrderInfo.map((column) => column.name);
  const merchTeacherCol = merchOrderInfo.find((column) => column.name === 'teacher_id');
  const needsMerchRebuild = (merchTeacherCol && Number(merchTeacherCol.notnull) === 1)
    || !merchOrderCols.includes('buyer_role')
    || !merchOrderCols.includes('buyer_key');

  if (needsMerchRebuild) {
    instance.exec('PRAGMA foreign_keys = OFF;');
    const migrateMerch = instance.transaction(() => {
      instance.exec(`
        CREATE TABLE merchandise_orders_new (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          order_number          TEXT NOT NULL UNIQUE,
          teacher_id            INTEGER REFERENCES portal_teachers(id) ON DELETE SET NULL,
          buyer_role            TEXT NOT NULL DEFAULT 'guru',
          buyer_key             TEXT,
          buyer_name            TEXT,
          buyer_email           TEXT,
          member_tier           TEXT,
          discount_pct          INTEGER NOT NULL DEFAULT 0,
          items_json            TEXT NOT NULL DEFAULT '[]',
          subtotal_amount       INTEGER NOT NULL DEFAULT 0,
          discount_amount       INTEGER NOT NULL DEFAULT 0,
          admin_fee             INTEGER NOT NULL DEFAULT 0,
          total_amount          INTEGER NOT NULL DEFAULT 0,
          payment_method        TEXT NOT NULL,
          payment_channel_label TEXT,
          payment_target        TEXT,
          recipient_name        TEXT NOT NULL,
          recipient_phone       TEXT,
          shipping_address      TEXT NOT NULL,
          sender_bank           TEXT,
          sender_account_name   TEXT,
          proof_reference       TEXT,
          proof_note            TEXT,
          proof_image           TEXT,
          proof_hash            TEXT,
          proof_cleared_at      TEXT,
          paid_amount_reported  INTEGER,
          transfer_date         TEXT,
          status                TEXT NOT NULL DEFAULT 'pending'
                                CHECK(status IN ('pending', 'waiting_verification', 'paid', 'shipped', 'completed', 'rejected', 'cancelled')),
          tracking_number       TEXT,
          verified_by           TEXT,
          verified_at           TEXT,
          rejection_reason      TEXT,
          notes                 TEXT,
          created_at            TEXT NOT NULL,
          updated_at            TEXT NOT NULL
        );
        INSERT INTO merchandise_orders_new (
          id, order_number, teacher_id, buyer_role, buyer_key, buyer_name,
          member_tier, discount_pct, items_json, subtotal_amount, discount_amount,
          admin_fee, total_amount, payment_method, payment_channel_label, payment_target,
          recipient_name, recipient_phone, shipping_address,
          sender_bank, sender_account_name, proof_reference, proof_note,
          proof_image, proof_hash, proof_cleared_at, paid_amount_reported, transfer_date,
          status, tracking_number, verified_by, verified_at, rejection_reason,
          notes, created_at, updated_at
        )
        SELECT
          id, order_number, teacher_id, 'guru',
          CASE WHEN teacher_id IS NOT NULL THEN ('teacher:' || teacher_id) ELSE NULL END,
          recipient_name,
          member_tier, discount_pct, items_json, subtotal_amount, discount_amount,
          admin_fee, total_amount, payment_method, payment_channel_label, payment_target,
          recipient_name, recipient_phone, shipping_address,
          ${merchOrderCols.includes('sender_bank') ? 'sender_bank' : 'NULL'},
          ${merchOrderCols.includes('sender_account_name') ? 'sender_account_name' : 'NULL'},
          proof_reference, proof_note,
          proof_image,
          ${merchOrderCols.includes('proof_hash') ? 'proof_hash' : 'NULL'},
          ${merchOrderCols.includes('proof_cleared_at') ? 'proof_cleared_at' : 'NULL'},
          paid_amount_reported, transfer_date,
          status, tracking_number, verified_by, verified_at, rejection_reason,
          notes, created_at, updated_at
        FROM merchandise_orders;
        DROP TABLE merchandise_orders;
        ALTER TABLE merchandise_orders_new RENAME TO merchandise_orders;
        CREATE INDEX IF NOT EXISTS idx_merch_orders_teacher ON merchandise_orders(teacher_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_merch_orders_buyer ON merchandise_orders(buyer_key, created_at);
        CREATE INDEX IF NOT EXISTS idx_merch_orders_status ON merchandise_orders(status, created_at);
      `);
    });
    migrateMerch();
    instance.exec('PRAGMA foreign_keys = ON;');
  }

  const bookingCols = instance.prepare('PRAGMA table_info(booking_requests)').all()
    .map((column) => column.name);
  if (!bookingCols.includes('venue_local_id')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN venue_local_id INTEGER');
  }
  if (!bookingCols.includes('visit_status')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN visit_status TEXT');
  }
  if (!bookingCols.includes('facilitator_notes')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN facilitator_notes TEXT');
  }
  if (!bookingCols.includes('checked_in_at')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN checked_in_at TEXT');
  }
  if (!bookingCols.includes('completed_at')) {
    instance.exec('ALTER TABLE booking_requests ADD COLUMN completed_at TEXT');
  }

  const raportAssessmentCols = instance.prepare('PRAGMA table_info(portal_raport_assessments)').all()
    .map((column) => column.name);
  if (!raportAssessmentCols.includes('completed')) {
    instance.exec('ALTER TABLE portal_raport_assessments ADD COLUMN completed INTEGER NOT NULL DEFAULT 0');
  }

  const raportIndicatorCols = instance.prepare('PRAGMA table_info(portal_raport_indicators)').all()
    .map((column) => column.name);
  if (!raportIndicatorCols.includes('badge_name')) {
    instance.exec('ALTER TABLE portal_raport_indicators ADD COLUMN badge_name TEXT');
  }
  if (!raportIndicatorCols.includes('badge_icon')) {
    instance.exec('ALTER TABLE portal_raport_indicators ADD COLUMN badge_icon TEXT');
  }
  if (!raportIndicatorCols.includes('badge_color')) {
    instance.exec('ALTER TABLE portal_raport_indicators ADD COLUMN badge_color TEXT');
  }
  if (!raportIndicatorCols.includes('badge_image')) {
    instance.exec('ALTER TABLE portal_raport_indicators ADD COLUMN badge_image TEXT');
  }
  // Satu misi boleh berada di lebih dari satu stage. `stage` tetap stage utama (yang pertama).
  if (!raportIndicatorCols.includes('stages')) {
    instance.exec('ALTER TABLE portal_raport_indicators ADD COLUMN stages TEXT');
  }

  const programCols = instance.prepare('PRAGMA table_info(portal_school_visit_programs)').all()
    .map((column) => column.name);
  if (!programCols.includes('price')) {
    instance.exec('ALTER TABLE portal_school_visit_programs ADD COLUMN price INTEGER NOT NULL DEFAULT 0');
  }
  const visitCols = instance.prepare('PRAGMA table_info(portal_school_visits)').all()
    .map((column) => column.name);
  if (!visitCols.includes('child_ids')) {
    instance.exec("ALTER TABLE portal_school_visits ADD COLUMN child_ids TEXT NOT NULL DEFAULT '[]'");
  }
  if (!visitCols.includes('price')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN price INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('payment_status')) {
    instance.exec("ALTER TABLE portal_school_visits ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'");
  }
  if (!visitCols.includes('payment_code')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN payment_code TEXT');
  }
  if (!visitCols.includes('paid_at')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN paid_at TEXT');
  }
  if (!visitCols.includes('school_id')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN school_id INTEGER');
  }
  if (!visitCols.includes('unit_price')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN unit_price INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('subtotal')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN subtotal INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('admin_fee')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN admin_fee INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('payment_method')) {
    instance.exec("ALTER TABLE portal_school_visits ADD COLUMN payment_method TEXT DEFAULT 'BANK_TRANSFER'");
  }
  if (!visitCols.includes('payment_channel_label')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN payment_channel_label TEXT');
  }
  if (!visitCols.includes('payment_target')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN payment_target TEXT');
  }
  if (!visitCols.includes('proof_reference')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN proof_reference TEXT');
  }
  if (!visitCols.includes('proof_note')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN proof_note TEXT');
  }
  if (!visitCols.includes('proof_image')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN proof_image TEXT');
  }
  if (!visitCols.includes('paid_amount_reported')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN paid_amount_reported INTEGER');
  }
  if (!visitCols.includes('transfer_date')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN transfer_date TEXT');
  }
  if (!visitCols.includes('expires_at')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN expires_at TEXT');
  }
  if (!visitCols.includes('rejection_reason')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN rejection_reason TEXT');
  }
  if (!visitCols.includes('payment_scheme')) {
    instance.exec("ALTER TABLE portal_school_visits ADD COLUMN payment_scheme TEXT NOT NULL DEFAULT 'full'");
  }
  if (!visitCols.includes('dp_percent')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN dp_percent INTEGER NOT NULL DEFAULT 50');
  }
  if (!visitCols.includes('dp_amount')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN dp_amount INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('paid_amount')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN paid_amount INTEGER NOT NULL DEFAULT 0');
  }
  if (!visitCols.includes('payment_stage')) {
    instance.exec("ALTER TABLE portal_school_visits ADD COLUMN payment_stage TEXT NOT NULL DEFAULT 'full'");
  }
  if (!visitCols.includes('dp_paid_at')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN dp_paid_at TEXT');
  }
  if (!visitCols.includes('proof_hash')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN proof_hash TEXT');
  }
  if (!visitCols.includes('proof_purged_at')) {
    instance.exec('ALTER TABLE portal_school_visits ADD COLUMN proof_purged_at TEXT');
  }

  const svProgramCols = instance.prepare('PRAGMA table_info(portal_school_visit_programs)').all()
    .map((column) => column.name);
  if (!svProgramCols.includes('benefits_json')) {
    instance.exec("ALTER TABLE portal_school_visit_programs ADD COLUMN benefits_json TEXT NOT NULL DEFAULT '[]'");
  }

  // Kelompok topik School Visit (Siaga Bencana, Keselamatan Diri, dst).
  if (!svProgramCols.includes('category')) {
    instance.exec('ALTER TABLE portal_school_visit_programs ADD COLUMN category TEXT');
  }

  // Penilaian misi School Visit berbentuk bintang 1-5.
  const svAssessCols = instance.prepare('PRAGMA table_info(portal_school_visit_assessments)').all()
    .map((column) => column.name);
  // Kriteria tiap bintang (1-5) per misi, diisi Admin.
  const svIndColsStar = instance.prepare('PRAGMA table_info(portal_school_visit_indicators)').all()
    .map((column) => column.name);
  // Badge misi didapat bila bintang anak mencapai batas ini (diatur Admin per misi).
  if (!svIndColsStar.includes('badge_min_stars')) {
    instance.exec('ALTER TABLE portal_school_visit_indicators ADD COLUMN badge_min_stars INTEGER NOT NULL DEFAULT 3');
  }
  if (!svIndColsStar.includes('star_criteria_json')) {
    instance.exec("ALTER TABLE portal_school_visit_indicators ADD COLUMN star_criteria_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!svAssessCols.includes('stars')) {
    instance.exec('ALTER TABLE portal_school_visit_assessments ADD COLUMN stars INTEGER');
  }

  // Bintang per anak (opsional): menimpa bintang kelompok untuk anak tertentu.
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_school_visit_child_stars (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id     INTEGER NOT NULL REFERENCES portal_school_visits(id) ON DELETE CASCADE,
      child_id     INTEGER NOT NULL,
      indicator_id INTEGER NOT NULL,
      stars        INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
      updated_at   TEXT NOT NULL,
      UNIQUE(visit_id, child_id, indicator_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sv_child_stars ON portal_school_visit_child_stars(visit_id, child_id);
  `);

  // Foto kenangan photobooth School Visit (diambil guru pemandu Kidversa).
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_school_visit_photos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id    INTEGER NOT NULL REFERENCES portal_school_visits(id) ON DELETE CASCADE,
      image       TEXT NOT NULL,
      access_key  TEXT NOT NULL,
      caption     TEXT,
      taken_by    INTEGER,
      taken_by_name TEXT,
      created_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_school_visit_photos_visit
      ON portal_school_visit_photos(visit_id, created_at);
  `);

  const svIndCols = instance.prepare('PRAGMA table_info(portal_school_visit_indicators)').all()
    .map((column) => column.name);
  if (!svIndCols.includes('program_id')) {
    instance.exec('ALTER TABLE portal_school_visit_indicators ADD COLUMN program_id INTEGER');
  }
  if (!svIndCols.includes('badge_name')) {
    instance.exec('ALTER TABLE portal_school_visit_indicators ADD COLUMN badge_name TEXT');
  }
  if (!svIndCols.includes('badge_color')) {
    instance.exec("ALTER TABLE portal_school_visit_indicators ADD COLUMN badge_color TEXT DEFAULT '#4E1D69'");
  }
  if (!svIndCols.includes('badge_image')) {
    instance.exec('ALTER TABLE portal_school_visit_indicators ADD COLUMN badge_image TEXT');
  }
  if (!svIndCols.includes('badge_size')) {
    instance.exec("ALTER TABLE portal_school_visit_indicators ADD COLUMN badge_size TEXT NOT NULL DEFAULT '5cm x 5cm'");
  }

  // Migrasi ringan program lama yang bernilai 0 agar langsung memiliki tarif per anak wajar.
  instance.exec(`
    UPDATE portal_school_visit_programs
    SET price = CASE code
      WHEN 'SV-01' THEN 25000
      WHEN 'SV-02' THEN 35000
      WHEN 'SV-03' THEN 30000
      WHEN 'SV-04' THEN 20000
      ELSE 25000
    END
    WHERE price = 0
  `);

  // ---------------------------------------------------------------------
  // Redesain 2026-11: peta wisata, wilayah guru pemandu, kebutuhan School Visit.
  // Semua kolom baru opsional (NULL/default) sehingga data & API lama aman.
  // ---------------------------------------------------------------------
  const addMissing = (table, columns) => {
    const existing = instance.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    Object.entries(columns).forEach(([name, ddl]) => {
      if (!existing.includes(name)) instance.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
    });
  };

  addMissing('portal_venues', {
    province: 'TEXT',
    latitude: 'REAL',
    longitude: 'REAL',
    map_zoom: 'INTEGER NOT NULL DEFAULT 14',
    map_pins_json: "TEXT NOT NULL DEFAULT '[]'",
    // Alamat terstruktur { country, province, city, district, village, postalCode, street }
    address_parts_json: "TEXT NOT NULL DEFAULT '{}'",
  });

  addMissing('portal_facilitators', {
    province: 'TEXT',
    city: 'TEXT',
    preferred_venue_id: 'INTEGER',
    selected_topics_json: "TEXT NOT NULL DEFAULT '[]'",
  });

  addMissing('portal_school_visits', {
    companion_teacher_ids: "TEXT NOT NULL DEFAULT '[]'",
    facility_needs_json: "TEXT NOT NULL DEFAULT '[]'",
    // Titik koordinat sekolah tujuan kunjungan tim Kidversa.
    school_latitude: 'REAL',
    school_longitude: 'REAL',
  });

  addMissing('portal_schools', {
    latitude: 'REAL',
    longitude: 'REAL',
  });

  // ---------------------------------------------------------------------
  // 2026-11-30: pembelian oleh orang tua, add-on wisata, batas H- pemesanan.
  // ---------------------------------------------------------------------
  addMissing('portal_venue_packages', {
    // Siapa yang boleh memesan: 'semua' (umum & sekolah), 'sekolah', 'umum'.
    audience: "TEXT NOT NULL DEFAULT 'semua'",
    // Pemesanan ditutup H- sekian hari sebelum tanggal kunjungan.
    min_lead_days: 'INTEGER NOT NULL DEFAULT 3',
    // Harga pendamping dewasa untuk pesanan umum / keluarga.
    adult_price: 'INTEGER NOT NULL DEFAULT 0',
  });

  addMissing('portal_venues', {
    bank_name: 'TEXT',
    bank_account_number: 'TEXT',
    bank_account_holder: 'TEXT',
    // Pembeli umum boleh memilih bayar di lokasi saat datang.
    allow_onsite_payment: 'INTEGER NOT NULL DEFAULT 1',
  });

  addMissing('booking_requests', {
    addons_json: "TEXT NOT NULL DEFAULT '[]'",
    addons_total: 'INTEGER NOT NULL DEFAULT 0',
    package_total: 'INTEGER NOT NULL DEFAULT 0',
  });

  addMissing('portal_school_visits', {
    // 'sekolah' = dibayar sekolah (alur lama), 'orang_tua' = iuran per anak.
    payer: "TEXT NOT NULL DEFAULT 'sekolah'",
    // Guru yang ditugaskan memandu & menilai kunjungan (guru pemandu tersertifikasi).
    assigned_teacher_id: 'INTEGER',
    // Pemesanan oleh user tanpa sekolah (komunitas, lembaga, keluarga, dll).
    organizer_type: "TEXT NOT NULL DEFAULT 'sekolah'",
    booked_by_teacher_id: 'INTEGER',
    participants_json: "TEXT NOT NULL DEFAULT '[]'",
    // Status kiriman invoice ke WhatsApp (Fonnte).
    wa_status: 'TEXT',
    wa_sent_at: 'TEXT',
    wa_note: 'TEXT',
    wa_with_pdf: 'INTEGER NOT NULL DEFAULT 0',
    wa_target: 'TEXT',
    // Token acak untuk tautan invoice publik (dikirim lewat WhatsApp).
    invoice_token: 'TEXT',
    // Nomor surat invoice otomatis, mis. 001/KDV-SV/INV/XII/2026.
    letter_number: 'TEXT',
  });
  instance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_school_visits_invoice_token ON portal_school_visits(invoice_token)');
  instance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_school_visits_letter_number ON portal_school_visits(letter_number)');

  // Produk Kidversa yang bisa dibeli sebagai add-on wisata / School Visit,
  // dan pesanan toko yang diserahkan saat kunjungan (tanpa ongkir).
  addMissing('merchandise_items', {
    addon_contexts: "TEXT NOT NULL DEFAULT '[]'",
    addon_note: 'TEXT',
  });
  addMissing('merchandise_orders', {
    fulfillment: "TEXT NOT NULL DEFAULT 'shipping'",
    context_type: 'TEXT',
    context_ref: 'TEXT',
    context_label: 'TEXT',
    context_date: 'TEXT',
  });

  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_venue_addons (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id    INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      name        TEXT NOT NULL,
      description TEXT,
      price       INTEGER NOT NULL DEFAULT 0,
      unit        TEXT NOT NULL DEFAULT 'per_orang'
                  CHECK(unit IN ('per_orang', 'per_item')),
      audience    TEXT NOT NULL DEFAULT 'semua'
                  CHECK(audience IN ('semua', 'sekolah', 'umum')),
      status      TEXT NOT NULL DEFAULT 'active'
                  CHECK(status IN ('active', 'inactive')),
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_venue_addons_venue ON portal_venue_addons(venue_id);

    -- Pesanan oleh orang tua: wisata keluarga, add-on kunjungan sekolah,
    -- dan iuran School Visit per anak.
    CREATE TABLE IF NOT EXISTS portal_parent_orders (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code           TEXT NOT NULL UNIQUE,
      kind                 TEXT NOT NULL
                           CHECK(kind IN ('wisata', 'trip_addon', 'school_visit')),
      child_id             INTEGER NOT NULL,
      parent_name          TEXT NOT NULL,
      parent_phone         TEXT,
      parent_email         TEXT,
      venue_id             INTEGER,
      package_id           INTEGER,
      session_id           INTEGER,
      booking_id           INTEGER,
      school_visit_id      INTEGER,
      title                TEXT NOT NULL,
      visit_date           TEXT,
      start_time           TEXT,
      end_time             TEXT,
      child_count          INTEGER NOT NULL DEFAULT 0,
      adult_count          INTEGER NOT NULL DEFAULT 0,
      unit_price           INTEGER NOT NULL DEFAULT 0,
      adult_price          INTEGER NOT NULL DEFAULT 0,
      subtotal             INTEGER NOT NULL DEFAULT 0,
      addons_json          TEXT NOT NULL DEFAULT '[]',
      addons_total         INTEGER NOT NULL DEFAULT 0,
      total                INTEGER NOT NULL DEFAULT 0,
      payment_method       TEXT NOT NULL DEFAULT 'transfer'
                           CHECK(payment_method IN ('transfer', 'onsite')),
      payment_target       TEXT,
      verifier             TEXT NOT NULL DEFAULT 'venue'
                           CHECK(verifier IN ('venue', 'admin')),
      sender_name          TEXT,
      proof_reference      TEXT,
      transfer_date        TEXT,
      proof_note           TEXT,
      notes                TEXT,
      status               TEXT NOT NULL DEFAULT 'pending_payment'
                           CHECK(status IN ('pending_payment', 'waiting_verification', 'reserved',
                                            'paid', 'rejected', 'cancelled', 'completed')),
      rejection_reason     TEXT,
      verified_by          TEXT,
      verified_at          TEXT,
      created_at           TEXT NOT NULL,
      updated_at           TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_parent_orders_child ON portal_parent_orders(child_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_parent_orders_venue ON portal_parent_orders(venue_id, status);
    CREATE INDEX IF NOT EXISTS idx_parent_orders_visit ON portal_parent_orders(school_visit_id);
  `);
  // Pesanan orang tua: simpan foto bukti transfer (bukti hanya berupa gambar).
  addMissing('portal_parent_orders', { proof_image: 'TEXT' });

  // ---------------------------------------------------------------------
  // 2026-11-30: PELATIHAN & PENEMPATAN GURU PEMANDU.
  // Peran "fasilitator" dihapus; guru sendiri yang dilatih, diverifikasi
  // Admin, lalu ditempatkan di wisata atau ditugaskan ke School Visit.
  // Data lama portal_facilitators tetap disimpan dan dipindahkan ke sini
  // oleh teacher-training.model (tanpa menghapus apa pun).
  // ---------------------------------------------------------------------
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_teacher_trainings (
      id                       INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id               INTEGER NOT NULL UNIQUE REFERENCES portal_teachers(id) ON DELETE CASCADE,
      status                   TEXT NOT NULL DEFAULT 'training'
                               CHECK(status IN ('training', 'ready', 'certified', 'rejected', 'inactive')),
      training_base_fee        INTEGER NOT NULL DEFAULT 0,
      training_discount_pct    INTEGER NOT NULL DEFAULT 0,
      training_discount_amount INTEGER NOT NULL DEFAULT 0,
      training_final_fee       INTEGER NOT NULL DEFAULT 0,
      member_tier              TEXT,
      payment_status           TEXT NOT NULL DEFAULT 'unpaid'
                               CHECK(payment_status IN ('unpaid', 'waiting_verification', 'paid', 'waived', 'rejected')),
      payment_method           TEXT,
      payment_channel_label    TEXT,
      payment_target           TEXT,
      sender_bank              TEXT,
      sender_account_name      TEXT,
      proof_reference          TEXT,
      proof_note               TEXT,
      proof_image              TEXT,
      proof_hash               TEXT,
      proof_cleared_at         TEXT,
      paid_amount_reported     INTEGER,
      transfer_date            TEXT,
      paid_at                  TEXT,
      verified_by              TEXT,
      verified_at              TEXT,
      payment_rejection_reason TEXT,
      province                 TEXT,
      city                     TEXT,
      preferred_venue_id       INTEGER,
      selected_topics_json     TEXT NOT NULL DEFAULT '[]',
      placement_venue_id       INTEGER REFERENCES portal_venues(id) ON DELETE SET NULL,
      placed_at                TEXT,
      training_completed_at    TEXT,
      certified_at             TEXT,
      certified_by             TEXT,
      admin_notes              TEXT,
      legacy_facilitator_id    INTEGER UNIQUE,
      created_at               TEXT NOT NULL,
      updated_at               TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_trainings_status ON portal_teacher_trainings(status);

    CREATE TABLE IF NOT EXISTS portal_teacher_training_progress (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id   INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      module_id    INTEGER NOT NULL REFERENCES portal_training_modules(id) ON DELETE CASCADE,
      completed_at TEXT NOT NULL,
      UNIQUE(teacher_id, module_id)
    );
  `);

  // ---------------------------------------------------------------------
  // 2026-12-01: Kidversa School Eduventure Management.
  // Mode pengelolaan wisata (self_managed / kidversa_managed), paket & order
  // jasa manajemen, catatan 6 tahap layanan per kunjungan, dan CRM sekolah.
  // Semua kolom baru memakai default sehingga data & API lama tetap aman.
  // ---------------------------------------------------------------------
  addMissing('portal_venues', {
    management_mode: "TEXT NOT NULL DEFAULT 'self_managed'",
    management_plan_id: 'INTEGER',
    management_expires_at: 'TEXT',
    management_changed_at: 'TEXT',
  });

  addMissing('booking_requests', {
    // Disalin dari mode wisata saat pengajuan dibuat agar perubahan mode
    // berikutnya tidak memindahkan kunjungan yang sedang berjalan.
    management_mode: "TEXT NOT NULL DEFAULT 'self_managed'",
    service_stage: 'TEXT',
  });

  instance.exec(`
    CREATE TABLE IF NOT EXISTS venue_management_plans (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      code            TEXT NOT NULL UNIQUE,
      name            TEXT NOT NULL,
      description     TEXT,
      price           INTEGER NOT NULL DEFAULT 0,
      duration_months INTEGER NOT NULL DEFAULT 3,
      features_json   TEXT NOT NULL DEFAULT '[]',
      status          TEXT NOT NULL DEFAULT 'active'
                      CHECK(status IN ('active', 'inactive')),
      sort_order      INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS venue_management_orders (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number        TEXT NOT NULL UNIQUE,
      venue_id              INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      manager_id            INTEGER,
      plan_id               INTEGER,
      plan_code             TEXT NOT NULL,
      plan_name             TEXT NOT NULL,
      duration_months       INTEGER NOT NULL DEFAULT 3,
      base_amount           INTEGER NOT NULL DEFAULT 0,
      admin_fee             INTEGER NOT NULL DEFAULT 0,
      total_amount          INTEGER NOT NULL DEFAULT 0,
      payment_method        TEXT NOT NULL,
      payment_channel_label TEXT,
      payment_target        TEXT,
      payer_name            TEXT,
      payer_phone           TEXT,
      sender_bank           TEXT,
      sender_account_name   TEXT,
      proof_reference       TEXT,
      proof_note            TEXT,
      proof_image           TEXT,
      proof_hash            TEXT,
      proof_cleared_at      TEXT,
      paid_amount_reported  INTEGER,
      transfer_date         TEXT,
      status                TEXT NOT NULL DEFAULT 'pending'
                            CHECK(status IN ('pending', 'waiting_verification', 'paid', 'rejected', 'cancelled', 'expired')),
      period_start          TEXT,
      period_end            TEXT,
      expires_at            TEXT,
      paid_at               TEXT,
      verified_by           TEXT,
      verified_at           TEXT,
      rejection_reason      TEXT,
      notes                 TEXT,
      created_at            TEXT NOT NULL,
      updated_at            TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vm_orders_venue ON venue_management_orders(venue_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_vm_orders_status ON venue_management_orders(status, created_at);

    -- Catatan 6 tahap layanan Kidversa per kunjungan sekolah (booking_requests).
    CREATE TABLE IF NOT EXISTS avries_visit_records (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id         INTEGER NOT NULL UNIQUE REFERENCES booking_requests(id) ON DELETE CASCADE,
      registration_json  TEXT NOT NULL DEFAULT '{}',
      coordination_json  TEXT NOT NULL DEFAULT '[]',
      pre_visit_json     TEXT NOT NULL DEFAULT '{}',
      eduventure_json    TEXT NOT NULL DEFAULT '{}',
      post_visit_json    TEXT NOT NULL DEFAULT '{}',
      created_at         TEXT NOT NULL,
      updated_at         TEXT NOT NULL
    );

    -- School Relationship Management: tindak lanjut & program per sekolah.
    CREATE TABLE IF NOT EXISTS avries_school_engagements (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id         INTEGER,
      school_name       TEXT NOT NULL,
      booking_id        INTEGER,
      kind              TEXT NOT NULL DEFAULT 'follow_up'
                        CHECK(kind IN ('follow_up', 'next_visit', 'thematic_program', 'community_activity')),
      title             TEXT NOT NULL,
      notes             TEXT,
      scheduled_date    TEXT,
      status            TEXT NOT NULL DEFAULT 'planned'
                        CHECK(status IN ('planned', 'contacted', 'interested', 'scheduled', 'done', 'declined')),
      share_with_school INTEGER NOT NULL DEFAULT 1,
      school_response   TEXT,
      responded_by      TEXT,
      responded_at      TEXT,
      created_by        TEXT,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_avries_eng_school ON avries_school_engagements(school_id, created_at);
  `);

  // ---------------------------------------------------------------------
  // 2026-12-01: kode gratis jasa manajemen (diatur Admin, ditukar wisata).
  // ---------------------------------------------------------------------
  addMissing('venue_management_orders', {
    voucher_code: 'TEXT',
    discount_amount: 'INTEGER NOT NULL DEFAULT 0',
  });

  instance.exec(`
    CREATE TABLE IF NOT EXISTS venue_management_vouchers (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      code            TEXT NOT NULL UNIQUE COLLATE NOCASE,
      plan_id         INTEGER,
      duration_months INTEGER NOT NULL DEFAULT 12,
      max_uses        INTEGER NOT NULL DEFAULT 1,
      used_count      INTEGER NOT NULL DEFAULT 0,
      venue_id        INTEGER,
      valid_until     TEXT,
      status          TEXT NOT NULL DEFAULT 'active'
                      CHECK(status IN ('active', 'inactive')),
      notes           TEXT,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    );
  `);

  // 2026-12-01: tautan Eduventure Journey Digital dari QR Adventure Card (token acak per anak).
  addMissing('portal_children', {
    passport_token: 'TEXT',
    // Pas foto anak (data URL JPEG/PNG/WEBP, sudah dikecilkan) dari orang tua.
    passport_photo: 'TEXT',
    passport_photo_at: 'TEXT',
  });
  instance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_children_passport_token ON portal_children(passport_token)');

  // ---------------------------------------------------------------------
  // 2026-12-02: Tiket wisata untuk akun User (dibeli dari peta halaman utama).
  // Peserta diisi per orang (nama lengkap, jenis kelamin, umur) dan diterima
  // pengelola wisata. Wisata "Dikelola Kidversa" -> uang masuk ke rekening
  // Kidversa (diverifikasi Admin); selain itu ke rekening pengelola wisata.
  // Eduventure Journey Digital User: cap wisata + badge per misi + foto photobooth 16:9.
  // ---------------------------------------------------------------------
  // Frame photobooth 16:9 (PNG transparan) yang diunggah pemilik wisata,
  // dan foto photobooth pesanan wisata keluarga (untuk Eduventure Journey Digital anak).
  addMissing('portal_venues', {
    photobooth_frame: 'TEXT',
    photobooth_frame_at: 'TEXT',
  });
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_parent_order_photos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id    INTEGER NOT NULL REFERENCES portal_parent_orders(id) ON DELETE CASCADE,
      image       TEXT NOT NULL,
      access_key  TEXT NOT NULL,
      created_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_parent_order_photos ON portal_parent_order_photos(order_id, created_at);
  `);
  addMissing('portal_venues', {
    has_photobooth: 'INTEGER NOT NULL DEFAULT 0',
    // Foto sampul wisata (data URL JPEG kecil) untuk kotak gambar di peta.
    cover_image: 'TEXT',
  });

  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_tickets (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code       TEXT NOT NULL UNIQUE,
      teacher_id        INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      venue_id          INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      package_id        INTEGER,
      session_id        INTEGER,
      title             TEXT NOT NULL,
      visit_date        TEXT NOT NULL,
      start_time        TEXT,
      end_time          TEXT,
      participant_count INTEGER NOT NULL DEFAULT 0,
      unit_price        INTEGER NOT NULL DEFAULT 0,
      adult_price       INTEGER NOT NULL DEFAULT 0,
      total             INTEGER NOT NULL DEFAULT 0,
      payee             TEXT NOT NULL DEFAULT 'venue' CHECK(payee IN ('venue', 'kidversa')),
      payment_target    TEXT,
      buyer_name        TEXT NOT NULL,
      buyer_phone       TEXT,
      buyer_email       TEXT,
      sender_name       TEXT,
      proof_reference   TEXT,
      transfer_date     TEXT,
      proof_note        TEXT,
      status            TEXT NOT NULL DEFAULT 'pending_payment'
                        CHECK(status IN ('pending_payment', 'waiting_verification', 'paid', 'rejected', 'cancelled', 'visited')),
      rejection_reason  TEXT,
      verified_by       TEXT,
      verified_at       TEXT,
      visited_at        TEXT,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tickets_teacher ON portal_tickets(teacher_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tickets_venue ON portal_tickets(venue_id, visit_date);
    CREATE INDEX IF NOT EXISTS idx_tickets_session ON portal_tickets(session_id);

    CREATE TABLE IF NOT EXISTS portal_ticket_participants (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id  INTEGER NOT NULL REFERENCES portal_tickets(id) ON DELETE CASCADE,
      full_name  TEXT NOT NULL,
      gender     TEXT NOT NULL CHECK(gender IN ('L', 'P')),
      age        INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_participants ON portal_ticket_participants(ticket_id, sort_order);

    CREATE TABLE IF NOT EXISTS portal_ticket_mission_stamps (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id    INTEGER NOT NULL REFERENCES portal_tickets(id) ON DELETE CASCADE,
      indicator_id INTEGER NOT NULL,
      stamped_by   TEXT,
      stamped_at   TEXT NOT NULL,
      UNIQUE(ticket_id, indicator_id)
    );

    CREATE TABLE IF NOT EXISTS portal_ticket_photos (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id  INTEGER NOT NULL REFERENCES portal_tickets(id) ON DELETE CASCADE,
      image      TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_photos ON portal_ticket_photos(ticket_id, created_at);

    -- Jenis tiket yang dikelola pengelola wisata (mis. Anak, Dewasa, Paket Keluarga).
    CREATE TABLE IF NOT EXISTS portal_venue_ticket_types (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id    INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      name        TEXT NOT NULL,
      description TEXT,
      price       INTEGER NOT NULL DEFAULT 0,
      status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_venue_ticket_types ON portal_venue_ticket_types(venue_id, sort_order);
  `);

  // Paket untuk pengunjung umum: isi tiket per jenis (jumlah + harga per orang
  // dalam paket) dan daftar yang didapatkan. Pos tetap di posts_json (terstruktur).
  addMissing('portal_venue_packages', {
    ticket_items_json: "TEXT NOT NULL DEFAULT '[]'",
    benefits_json: "TEXT NOT NULL DEFAULT '[]'",
  });
  // Jadwal: untuk siapa sesi dibuka (semua / umum / sekolah).
  addMissing('portal_venue_sessions', {
    audience: "TEXT NOT NULL DEFAULT 'semua'",
  });
  // Jadwal mingguan (Senin-Minggu, jam sesi per hari) dan hari libur/tanggal khusus.
  // Sesi per tanggal dibuat otomatis dari jadwal ini (source = 'jadwal').
  addMissing('portal_venues', {
    weekly_schedule_json: 'TEXT',
    schedule_holidays_json: "TEXT NOT NULL DEFAULT '[]'",
    booking_window_days: 'INTEGER NOT NULL DEFAULT 60',
  });
  addMissing('portal_venue_sessions', {
    source: "TEXT NOT NULL DEFAULT 'manual'",
  });
  // Batas H- pembelian tiket satuan (paket punya batasnya sendiri).
  addMissing('portal_venues', {
    ticket_lead_days: 'INTEGER NOT NULL DEFAULT 0',
  });
  // Penanda tangan pemohon pada Surat Kunjungan (diisi pemesan, NIP opsional).
  addMissing('portal_tickets', {
    letter_signer_name: 'TEXT',
    letter_signer_role: 'TEXT',
    letter_signer_nip: 'TEXT',
    letter_signer_signature: 'TEXT',
  });
  addMissing('portal_tickets', {
    package_qty: 'INTEGER NOT NULL DEFAULT 0',
    package_name: 'TEXT',
  });
  // Eduventure: add-on produk Toko Kidversa yang dipesan bersama tiket.
  addMissing('portal_tickets', {
    addon_order_id: 'INTEGER',
  });

  // Setiap pemegang tiket menyimpan salinan jenis & harga tiketnya.
  addMissing('portal_ticket_participants', {
    ticket_type_id: 'INTEGER',
    ticket_type_name: 'TEXT',
    price: 'INTEGER NOT NULL DEFAULT 0',
  });
  // 1 = bagian dari paket, 0 = tiket satuan / tambahan berharga normal.
  addMissing('portal_ticket_participants', {
    in_package: 'INTEGER NOT NULL DEFAULT 0',
  });

  // E-tiket per pengunjung: kode QR unik + catatan masuk (scan di lokasi wisata).
  addMissing('portal_ticket_participants', {
    qr_token: 'TEXT',
    checked_in_at: 'TEXT',
    checked_in_by: 'TEXT',
  });
  {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const missing = instance.prepare('SELECT id FROM portal_ticket_participants WHERE qr_token IS NULL').all();
    const setToken = instance.prepare('UPDATE portal_ticket_participants SET qr_token = ? WHERE id = ?');
    missing.forEach((row) => {
      const bytes = require('crypto').randomBytes(10);
      let token = '';
      for (let i = 0; i < 10; i += 1) token += alphabet[bytes[i] % alphabet.length];
      setToken.run(token, row.id);
    });
  }
  instance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_participant_qr ON portal_ticket_participants(qr_token)');

  // ---------------------------------------------------------------------
  // 2026-12-04: cap wisata PNG transparan (tampil terkunci di Eduventure Journey Digital),
  // anak didaftarkan orang tua, dan riwayat sekolah/kelas per anak.
  // ---------------------------------------------------------------------
  addMissing('portal_venues', {
    stamp_image: 'TEXT',
    stamp_image_at: 'TEXT',
  });

  // 2026-12-06: Kartu Surat Izin Petualang (SIP) per wisata, desain dikelola Admin Kidversa.
  //   sip_card_design : JSON (template, warna, judul, subjudul, tampilkan logo)
  //   sip_card_bg     : gambar latar kartu (data URL PNG/JPEG, opsional)
  addMissing('portal_venues', {
    sip_card_design: 'TEXT',
    sip_card_bg: 'TEXT',
    sip_card_bg_at: 'TEXT',
  });
  addMissing('portal_children', {
    registered_by_parent_id: 'INTEGER',
    manual_school_name: 'TEXT',
  });
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_child_enrollments (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id     INTEGER NOT NULL REFERENCES portal_children(id) ON DELETE CASCADE,
      teacher_id   INTEGER,
      school_name  TEXT,
      class_name   TEXT,
      academic_year TEXT,
      reason       TEXT NOT NULL DEFAULT 'baru',
      started_at   TEXT NOT NULL,
      ended_at     TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_child_enrollments ON portal_child_enrollments(child_id, started_at);
  `);
  {
    // Anak lama: satu baris riwayat aktif dari data saat ini.
    const missing = instance.prepare(`
      SELECT c.id, c.teacher_id, c.class_name, c.academic_year, c.created_at, t.school_name
      FROM portal_children c LEFT JOIN portal_teachers t ON t.id = c.teacher_id
      WHERE NOT EXISTS (SELECT 1 FROM portal_child_enrollments e WHERE e.child_id = c.id)
    `).all();
    const add = instance.prepare(`
      INSERT INTO portal_child_enrollments (child_id, teacher_id, school_name, class_name, academic_year, reason, started_at)
      VALUES (?, ?, ?, ?, ?, 'baru', ?)
    `);
    missing.forEach((r) => add.run(r.id, r.teacher_id, r.school_name || null, r.class_name, r.academic_year || null, r.created_at));
  }

  // ---------------------------------------------------------------------
  // 2026-12-06: Lembar Eduventure Journey Digital.
  //   - Setiap program (paket wisata) punya misi sendiri, cap program, dan
  //     badge program (diraih saat semua misi program selesai).
  //   - Surat Izin Petualang (SIP) memuat aturan petualangan per program.
  //   - Fasilitator (guru pendamping) menstempel badge misi per peserta.
  // ---------------------------------------------------------------------
  addMissing('portal_venue_packages', {
    mission_ids_json: "TEXT NOT NULL DEFAULT '[]'",
    stamp_color: 'TEXT',
    badge_name: 'TEXT',
    badge_color: 'TEXT',
    sip_rules_json: "TEXT NOT NULL DEFAULT '[]'",
    available_days_json: "TEXT NOT NULL DEFAULT '[]'",
  });
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_ticket_participant_stamps (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      participant_id INTEGER NOT NULL REFERENCES portal_ticket_participants(id) ON DELETE CASCADE,
      indicator_id   INTEGER NOT NULL,
      stamped_by     TEXT,
      stamped_at     TEXT NOT NULL,
      UNIQUE(participant_id, indicator_id)
    );
    CREATE INDEX IF NOT EXISTS idx_participant_stamps ON portal_ticket_participant_stamps(participant_id);
  `);

  // Segel keaslian Lembar Jejak Petualang (hash HMAC-SHA256 per halaman wisata).
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_journey_seals (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      hash           TEXT NOT NULL UNIQUE,
      scope          TEXT NOT NULL,
      holder_name    TEXT NOT NULL,
      journey_no     TEXT,
      venue_name     TEXT NOT NULL,
      visit_dates    TEXT NOT NULL DEFAULT '',
      missions_done  INTEGER NOT NULL DEFAULT 0,
      missions_total INTEGER NOT NULL DEFAULT 0,
      program_badges INTEGER NOT NULL DEFAULT 0,
      issued_at      TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journey_seals_scope ON portal_journey_seals(scope, id);
  `);

  // Akun keluarga terpadu di tiket, tautan anak ke peserta e-tiket, kapasitas kelas, & audit mutasi kelas.
  addMissing('portal_tickets', {
    parent_id: 'INTEGER',
    buyer_type: "TEXT NOT NULL DEFAULT 'user'",
    child_ids_json: 'TEXT',
    group_category: "TEXT NOT NULL DEFAULT 'school'",
    institution_name: 'TEXT',
    backup_pic_name: 'TEXT',
    backup_pic_phone: 'TEXT',
    group_notes: 'TEXT',
    idempotency_key: 'TEXT',
    proof_image: 'TEXT',
    // Kabar WhatsApp Admin Kidversa -> pengelola wisata setelah pembayaran dikonfirmasi.
    venue_wa_status: 'TEXT',
    venue_wa_at: 'TEXT',
    venue_wa_error: 'TEXT',
  });
  addMissing('portal_ticket_participants', {
    child_id: 'INTEGER',
  });
  addMissing('portal_classes', {
    capacity: 'INTEGER',
    homeroom_teacher_id: 'INTEGER',
  });
  addMissing('portal_child_enrollments', {
    school_id: 'INTEGER',
    from_class_name: 'TEXT',
    from_teacher_id: 'INTEGER',
    actor_role: 'TEXT',
    actor_name: 'TEXT',
    promotion_batch_id: 'TEXT',
    notes: 'TEXT',
  });
  instance.exec(`
    CREATE INDEX IF NOT EXISTS idx_tickets_parent ON portal_tickets(parent_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ticket_participants_child ON portal_ticket_participants(child_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_idempotency ON portal_tickets(teacher_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS portal_ticket_scan_logs (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id       INTEGER NOT NULL,
      ticket_id      INTEGER NOT NULL,
      participant_id INTEGER,
      action         TEXT NOT NULL,
      token          TEXT,
      actor_name     TEXT NOT NULL,
      actor_role     TEXT NOT NULL DEFAULT 'owner',
      reason         TEXT,
      created_at     TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_scan_logs_ticket ON portal_ticket_scan_logs(ticket_id, created_at);
  `);

  // Toko Admin: SKU, batas stok menipis, komponen HPP sederhana, dan file gambar tersimpan.
  addMissing('merchandise_items', {
    sku: 'TEXT',
    min_stock: 'INTEGER NOT NULL DEFAULT 5',
    cost_material: 'INTEGER NOT NULL DEFAULT 0',
    cost_packaging: 'INTEGER NOT NULL DEFAULT 0',
    cost_operational: 'INTEGER NOT NULL DEFAULT 0',
    hpp: 'INTEGER NOT NULL DEFAULT 0',
    image_data: 'TEXT',
  });

  // Pelatihan LMS per Wisata & Program + pembayaran/sertifikat terpisah per program.
  addMissing('portal_venue_packages', {
    training_fee: 'INTEGER',
  });
  // Pelatihan fasilitator: satu wisata satu pembayaran (biaya per tempat wisata).
  addMissing('portal_venues', {
    training_fee: 'INTEGER',
  });
  // Bintang 1-5 per wahana dari fasilitator (baris tanpa bintang = badge lama tanpa nilai).
  addMissing('portal_ticket_participant_stamps', {
    stars: 'INTEGER',
  });
  addMissing('portal_training_modules', {
    venue_id: 'INTEGER',
    package_id: 'INTEGER',
    lesson_type: "TEXT NOT NULL DEFAULT 'article'",
    youtube_url: 'TEXT',
    attachment_name: 'TEXT',
    attachment_data: 'TEXT',
    attachment_mime: 'TEXT',
    quiz_questions_json: "TEXT NOT NULL DEFAULT '[]'",
    passing_score: 'INTEGER NOT NULL DEFAULT 70',
  });
  addMissing('portal_teacher_training_progress', {
    training_id: 'INTEGER',
    score: 'INTEGER',
    passed: 'INTEGER NOT NULL DEFAULT 1',
    answers_json: 'TEXT',
  });
  const ttpDef = instance.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'portal_teacher_training_progress'").get();
  if (ttpDef && /UNIQUE\s*\(\s*teacher_id\s*,\s*module_id\s*\)/i.test(ttpDef.sql)) {
    instance.exec(`
      CREATE TABLE portal_teacher_training_progress_v2 (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        training_id  INTEGER,
        teacher_id   INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
        module_id    INTEGER NOT NULL REFERENCES portal_training_modules(id) ON DELETE CASCADE,
        score        INTEGER,
        passed       INTEGER NOT NULL DEFAULT 1,
        answers_json TEXT,
        completed_at TEXT NOT NULL,
        UNIQUE(training_id, module_id)
      );
      INSERT INTO portal_teacher_training_progress_v2 (id, training_id, teacher_id, module_id, score, passed, answers_json, completed_at)
      SELECT p.id, COALESCE(p.training_id, (SELECT id FROM portal_teacher_trainings WHERE teacher_id = p.teacher_id LIMIT 1)),
             p.teacher_id, p.module_id, p.score, COALESCE(p.passed, 1), p.answers_json, p.completed_at
      FROM portal_teacher_training_progress p;
      DROP TABLE portal_teacher_training_progress;
      ALTER TABLE portal_teacher_training_progress_v2 RENAME TO portal_teacher_training_progress;
      CREATE INDEX IF NOT EXISTS idx_ttp_teacher ON portal_teacher_training_progress(teacher_id, training_id);
    `);
  }

  // Hapus constraint UNIQUE lama pada teacher_id di portal_teacher_trainings agar 1 guru dapat
  // mendaftar & membayar pelatihan berbeda untuk tiap (wisata, program).
  const ttDef = instance.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'portal_teacher_trainings'").get();
  if (ttDef && /teacher_id\s+INTEGER\s+NOT\s+NULL\s+UNIQUE/i.test(ttDef.sql)) {
    const legacyCols = instance.prepare("PRAGMA table_info('portal_teacher_trainings')").all().map((c) => c.name);
    const colList = legacyCols.join(', ');
    instance.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE portal_teacher_trainings_v2 (
        id                       INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id               INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
        venue_id                 INTEGER,
        package_id               INTEGER,
        status                   TEXT NOT NULL DEFAULT 'training'
                                 CHECK(status IN ('training', 'ready', 'certified', 'rejected', 'inactive')),
        training_base_fee        INTEGER NOT NULL DEFAULT 0,
        training_discount_pct    INTEGER NOT NULL DEFAULT 0,
        training_discount_amount INTEGER NOT NULL DEFAULT 0,
        training_final_fee       INTEGER NOT NULL DEFAULT 0,
        member_tier              TEXT,
        payment_status           TEXT NOT NULL DEFAULT 'unpaid'
                                 CHECK(payment_status IN ('unpaid', 'waiting_verification', 'paid', 'waived', 'rejected')),
        payment_method           TEXT,
        payment_channel_label    TEXT,
        payment_target           TEXT,
        sender_bank              TEXT,
        sender_account_name      TEXT,
        proof_reference          TEXT,
        proof_note               TEXT,
        proof_image              TEXT,
        proof_hash               TEXT,
        proof_cleared_at         TEXT,
        paid_amount_reported     INTEGER,
        transfer_date            TEXT,
        paid_at                  TEXT,
        verified_by              TEXT,
        verified_at              TEXT,
        payment_rejection_reason TEXT,
        province                 TEXT,
        city                     TEXT,
        preferred_venue_id       INTEGER,
        selected_topics_json     TEXT NOT NULL DEFAULT '[]',
        placement_venue_id       INTEGER REFERENCES portal_venues(id) ON DELETE SET NULL,
        placed_at                TEXT,
        training_completed_at    TEXT,
        certified_at             TEXT,
        certified_by             TEXT,
        certificate_number       TEXT,
        certificate_code         TEXT,
        admin_notes              TEXT,
        legacy_facilitator_id    INTEGER UNIQUE,
        created_at               TEXT NOT NULL,
        updated_at               TEXT NOT NULL
      );
      INSERT INTO portal_teacher_trainings_v2 (${colList}) SELECT ${colList} FROM portal_teacher_trainings;
      DROP TABLE portal_teacher_trainings;
      ALTER TABLE portal_teacher_trainings_v2 RENAME TO portal_teacher_trainings;
      CREATE INDEX IF NOT EXISTS idx_teacher_trainings_status ON portal_teacher_trainings(status);
      PRAGMA foreign_keys = ON;
    `);
  }
  addMissing('portal_teacher_trainings', {
    venue_id: 'INTEGER',
    package_id: 'INTEGER',
    certificate_number: 'TEXT',
    certificate_code: 'TEXT',
  });
  // Masa berlaku sertifikat, kelas online/offline, dan kode pelatihan offline.
  addMissing('portal_venues', {
    training_mode: 'TEXT',
    training_location: 'TEXT',
    training_schedule: 'TEXT',
    cert_valid_months: 'INTEGER',
  });
  addMissing('portal_teacher_trainings', {
    cert_expires_at: 'TEXT',
    class_mode: 'TEXT',
    via_code: 'TEXT',
  });
  // Pelatihan School Visit: kelas tersendiri di luar tempat wisata (course_type = 'school_visit').
  addMissing('portal_teacher_trainings', { course_type: 'TEXT' });
  // Biaya pelatihan fasilitator per program School Visit (kosong = biaya umum School Visit).
  addMissing('portal_school_visit_programs', { training_fee: 'INTEGER' });
  addMissing('portal_training_modules', { course_type: 'TEXT' });
  // Photobooth v2: kode sesi per kunjungan & nama anak pada tiap foto.
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_booth_sessions (
      code        TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id   INTEGER NOT NULL,
      created_by  TEXT NOT NULL,
      expires_at  TEXT NOT NULL,
      created_at  TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS portal_photo_tags (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      photo_type TEXT NOT NULL,
      photo_id   INTEGER NOT NULL,
      child_key  TEXT NOT NULL,
      child_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_photo_tags ON portal_photo_tags(photo_type, photo_id);
  `);
  // Alamat portal tempat sesi dibuat, dipakai untuk QR yang discan orang tua.
  addMissing('portal_booth_sessions', { web_url: 'TEXT' });
  // Batas fasilitator yang diatur Admin Kidversa.
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_facilitator_limits (
      teacher_id    INTEGER PRIMARY KEY,
      paused        INTEGER NOT NULL DEFAULT 0,
      max_per_month INTEGER,
      blocked_json  TEXT NOT NULL DEFAULT '[]',
      updated_at    TEXT
    );
  `);
  // Setiap pengerjaan kuis dicatat untuk rekap nilai (termasuk yang belum lulus).
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_training_quiz_attempts (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      training_id     INTEGER NOT NULL,
      teacher_id      INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      module_id       INTEGER NOT NULL,
      score           INTEGER NOT NULL,
      passed          INTEGER NOT NULL DEFAULT 0,
      correct_count   INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL DEFAULT 0,
      passing_score   INTEGER NOT NULL DEFAULT 70,
      created_at      TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quiz_attempts_training ON portal_training_quiz_attempts(training_id, module_id);
  `);
  addMissing('portal_headmasters', {
    email: 'TEXT',
    password_hash: 'TEXT',
  });
  instance.exec(`
    CREATE INDEX IF NOT EXISTS idx_teacher_trainings_teacher_course
      ON portal_teacher_trainings(teacher_id, venue_id, package_id);

    CREATE TABLE IF NOT EXISTS portal_facilitator_calls (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id        INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      source_type       TEXT NOT NULL,
      source_id         INTEGER NOT NULL,
      venue_id          INTEGER,
      title             TEXT NOT NULL,
      visit_date        TEXT,
      visit_time        TEXT,
      location_name     TEXT,
      participant_count INTEGER NOT NULL DEFAULT 0,
      status            TEXT NOT NULL DEFAULT 'pending'
                        CHECK(status IN ('pending', 'hadir', 'tidak_hadir')),
      note              TEXT,
      responded_at      TEXT,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      UNIQUE(teacher_id, source_type, source_id)
    );

    CREATE TABLE IF NOT EXISTS portal_facilitator_baps (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      bap_number        TEXT NOT NULL UNIQUE,
      teacher_id        INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      source_type       TEXT NOT NULL,
      source_id         INTEGER NOT NULL,
      venue_id          INTEGER,
      activity_title    TEXT NOT NULL,
      location_name     TEXT,
      activity_date     TEXT,
      participant_count INTEGER NOT NULL DEFAULT 0,
      work_summary      TEXT NOT NULL,
      status            TEXT NOT NULL DEFAULT 'tercatat',
      recorded_at       TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      UNIQUE(teacher_id, source_type, source_id)
    );
  `);

  // -------------------------------------------------------------------------
  // SUPER APP: satu akun guru di banyak sekolah & petugas scan wisata
  // -------------------------------------------------------------------------
  // Anak mencatat sekolahnya sendiri, agar guru yang berpindah sekolah aktif
  // tidak mencampur data. Data lama (NULL) tetap ikut sekolah gurunya.
  const childColsSa = instance.prepare('PRAGMA table_info(portal_children)').all().map((c) => c.name);
  if (!childColsSa.includes('school_id')) {
    instance.exec('ALTER TABLE portal_children ADD COLUMN school_id INTEGER');
  }
  instance.exec(`
    CREATE INDEX IF NOT EXISTS idx_children_school ON portal_children(school_id);

    -- Sekolah yang diikuti seorang guru/fasilitator (boleh lebih dari satu).
    -- portal_teachers.school_id = sekolah yang sedang aktif dipakai.
    CREATE TABLE IF NOT EXISTS portal_teacher_schools (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id     INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      school_id      INTEGER NOT NULL,
      assigned_class TEXT,
      joined_at      TEXT NOT NULL,
      UNIQUE(teacher_id, school_id)
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_schools_teacher ON portal_teacher_schools(teacher_id);

    -- Akun (guru/fasilitator/akun lain) yang dipercaya pengelola wisata untuk scan QR tiket.
    CREATE TABLE IF NOT EXISTS venue_scan_officers (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id    INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      teacher_id  INTEGER NOT NULL REFERENCES portal_teachers(id) ON DELETE CASCADE,
      added_by    TEXT,
      created_at  TEXT NOT NULL,
      UNIQUE(venue_id, teacher_id)
    );
    CREATE INDEX IF NOT EXISTS idx_scan_officers_teacher ON venue_scan_officers(teacher_id);

    -- Setoran Admin Kidversa ke pengelola wisata (uang tiket masuk ke rekening Kidversa dulu).
    CREATE TABLE IF NOT EXISTS portal_venue_payouts (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      venue_id      INTEGER NOT NULL REFERENCES portal_venues(id) ON DELETE CASCADE,
      period_from   TEXT,
      period_to     TEXT,
      amount        INTEGER NOT NULL DEFAULT 0,
      transfer_date TEXT NOT NULL,
      reference     TEXT,
      note          TEXT,
      created_by    TEXT,
      created_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_venue_payouts_venue ON portal_venue_payouts(venue_id, transfer_date);
  `);

  // Alur pemesanan: surat -> ACC pengelola -> bayar -> ACC admin; WhatsApp tiap langkah.
  instance.exec(`
    CREATE TABLE IF NOT EXISTS portal_app_settings (
      key        TEXT PRIMARY KEY,
      value      TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS portal_wa_outbox (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kind       TEXT NOT NULL,
      ref        TEXT,
      target     TEXT,
      message    TEXT NOT NULL,
      sent       INTEGER NOT NULL DEFAULT 0,
      link       TEXT,
      error      TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_outbox_ref ON portal_wa_outbox(ref, created_at);
  `);
  const flowTicketCols = instance.prepare('PRAGMA table_info(portal_tickets)').all().map((c) => c.name);
  // Pesanan lama dianggap sudah disetujui; pesanan baru berbayar mulai dari 'draft'.
  if (!flowTicketCols.includes('approval_status')) instance.exec("ALTER TABLE portal_tickets ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'");
  if (!flowTicketCols.includes('approval_note')) instance.exec('ALTER TABLE portal_tickets ADD COLUMN approval_note TEXT');
  if (!flowTicketCols.includes('approval_requested_at')) instance.exec('ALTER TABLE portal_tickets ADD COLUMN approval_requested_at TEXT');
  if (!flowTicketCols.includes('approved_at')) instance.exec('ALTER TABLE portal_tickets ADD COLUMN approved_at TEXT');
  const flowItemCols = instance.prepare('PRAGMA table_info(merchandise_items)').all().map((c) => c.name);
  if (flowItemCols.length && !flowItemCols.includes('preorder_days')) {
    instance.exec('ALTER TABLE merchandise_items ADD COLUMN preorder_days INTEGER NOT NULL DEFAULT 3');
  }

  const payoutVenueCols = instance.prepare('PRAGMA table_info(portal_venues)').all().map((c) => c.name);
  if (!payoutVenueCols.includes('share_pct')) instance.exec('ALTER TABLE portal_venues ADD COLUMN share_pct INTEGER NOT NULL DEFAULT 100');
  if (!payoutVenueCols.includes('payout_bank_name')) instance.exec('ALTER TABLE portal_venues ADD COLUMN payout_bank_name TEXT');
  if (!payoutVenueCols.includes('payout_account_number')) instance.exec('ALTER TABLE portal_venues ADD COLUMN payout_account_number TEXT');
  if (!payoutVenueCols.includes('payout_account_holder')) instance.exec('ALTER TABLE portal_venues ADD COLUMN payout_account_holder TEXT');

  backfillSchools(instance);
  backfillClasses(instance);

  return instance;
}

function closeDatabase() {
  if (instance) {
    try { instance.close(); } catch (err) { /* sudah tertutup */ }
    instance = null;
  }
}

module.exports = { getDatabase, closeDatabase, SCHEMA, DETECTION_SCHEMA, VENUE_SCHEMA, RAPORT_SCHEMA, FACILITATOR_SCHEMA, SCHOOL_VISIT_SCHEMA };
