/**
 * Masa berlaku sertifikat fasilitator.
 *
 * Lama berlaku diatur per tempat wisata (portal_venues.cert_valid_months,
 * kosong = 12 bulan, 0 = tanpa batas). Saat sertifikat terbit, tanggal
 * habisnya disimpan di portal_teacher_trainings.cert_expires_at. Sertifikat
 * lama yang belum punya tanggal habis dihitung dari tanggal terbitnya.
 */

const DEFAULT_VALID_MONTHS = 12;
const NO_EXPIRY = '9999-12-31';
const RENEW_NOTICE_DAYS = 30;
const SCHOOL_VISIT = 'school_visit';
/** Pengaturan pelatihan School Visit (JSON) di subscription_meta. */
const SV_META = 'school_visit_training_json';

function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addMonths(isoDate, months) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return NO_EXPIRY;
  d.setUTCMonth(d.getUTCMonth() + Number(months));
  return d.toISOString().slice(0, 10);
}

function venueValidMonths(db, venueId) {
  const row = venueId ? db.prepare('SELECT cert_valid_months FROM portal_venues WHERE id = ?').get(venueId) : null;
  const value = row && row.cert_valid_months !== null && row.cert_valid_months !== undefined
    ? Number(row.cert_valid_months)
    : DEFAULT_VALID_MONTHS;
  return Number.isFinite(value) ? Math.max(0, value) : DEFAULT_VALID_MONTHS;
}

function svSettings(db) {
  const row = db.prepare('SELECT value FROM subscription_meta WHERE key = ?').get(SV_META);
  try { return row ? JSON.parse(row.value) || {} : {}; } catch (err) { return {}; }
}

function validMonthsFor(db, row) {
  if (row.course_type !== SCHOOL_VISIT) return venueValidMonths(db, row.venue_id);
  const value = Number(svSettings(db).certValidMonths);
  return Number.isFinite(value) ? Math.max(0, value) : DEFAULT_VALID_MONTHS;
}

/** Tanggal habis (YYYY-MM-DD) atau NO_EXPIRY. */
function expiryOf(db, row) {
  if (row.cert_expires_at) return String(row.cert_expires_at).slice(0, 10);
  const months = validMonthsFor(db, row);
  if (months <= 0) return NO_EXPIRY;
  return addMonths(row.certified_at || row.created_at, months);
}

function isCertActive(db, row) {
  return Boolean(row && row.status === 'certified' && expiryOf(db, row) >= todayLocal());
}

/** Syarat SQL "sertifikat masih berlaku" untuk tabel portal_teacher_trainings. */
function certActiveSql(alias = 'portal_teacher_trainings') {
  const months = `(CASE WHEN ${alias}.course_type = '${SCHOOL_VISIT}'
    THEN COALESCE((SELECT json_extract(sm.value, '$.certValidMonths') FROM subscription_meta sm WHERE sm.key = '${SV_META}'), ${DEFAULT_VALID_MONTHS})
    ELSE COALESCE((SELECT cv.cert_valid_months FROM portal_venues cv WHERE cv.id = ${alias}.venue_id), ${DEFAULT_VALID_MONTHS}) END)`;
  return `(${alias}.status = 'certified' AND (CASE
    WHEN ${alias}.cert_expires_at IS NOT NULL THEN ${alias}.cert_expires_at >= date('now', 'localtime')
    WHEN ${months} <= 0 THEN 1
    ELSE date(COALESCE(${alias}.certified_at, ${alias}.created_at), '+' || ${months} || ' months') >= date('now', 'localtime')
  END))`;
}

module.exports = {
  DEFAULT_VALID_MONTHS,
  NO_EXPIRY,
  RENEW_NOTICE_DAYS,
  SCHOOL_VISIT,
  SV_META,
  svSettings,
  validMonthsFor,
  todayLocal,
  addMonths,
  venueValidMonths,
  expiryOf,
  isCertActive,
  certActiveSql,
};
