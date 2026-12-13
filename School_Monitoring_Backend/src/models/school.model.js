const crypto = require('crypto');
const { getDatabase } = require('./database');

/**
 * SchoolModel - Sekolah + paket layanan (Free vs Pro Berbayar).
 *
 * Alur baru:
 *   1. Sekolah mendaftar -> langsung aktif pada paket FREE (kunjungan wisata &
 *      Kidversa School Visit terbuka). Sekolah juga dapat membuat akun login.
 *   2. Untuk membuka Deteksi Perilaku Kelas & Rapot Perilaku Anak, sekolah
 *      melakukan transaksi berbayar -> setelah terverifikasi lunas, paket
 *      naik ke PRO selama durasi langganan.
 */

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateAccessCode() {
  const bytes = crypto.randomBytes(5);
  let code = '';
  for (let i = 0; i < 5; i += 1) code += ALPHABET[bytes[i] % ALPHABET.length];
  return `SC-${code}`;
}

const SELECT = `
  id, name, city, address, education_level, phone, email, access_code,
  plan_tier, active_plan_code, license_status, license_expires_at, license_months, approved_by,
  approved_at, notes, created_at, updated_at
`;

function toPublic(row) {
  if (!row) return null;
  const planTierRaw = row.plan_tier || 'free';
  const expired = planTierRaw === 'pro'
    && row.license_expires_at
    && new Date(row.license_expires_at).getTime() < Date.now();
  const isSuspended = row.license_status === 'suspended';
  const effectivePlan = (!isSuspended && planTierRaw === 'pro' && row.license_status === 'active' && !expired)
    ? 'pro'
    : 'free';

  return {
    id: row.id,
    name: row.name,
    city: row.city,
    address: row.address,
    latitude: row.latitude != null ? Number(row.latitude) : null,
    longitude: row.longitude != null ? Number(row.longitude) : null,
    addressParts: {
      country: row.country || 'Indonesia',
      province: row.province || '',
      city: row.city || '',
      district: row.district || '',
      village: row.village || '',
      postalCode: row.postal_code || '',
      street: row.street || '',
    },
    educationLevel: row.education_level,
    phone: row.phone,
    email: row.email,
    accessCode: row.access_code,
    planTier: effectivePlan,
    activePlanCode: effectivePlan === 'pro' ? (row.active_plan_code || null) : 'free',
    planLabel: effectivePlan === 'pro' ? 'Paket Pro (Berbayar)' : 'Paket Free (Gratis)',
    isPaid: effectivePlan === 'pro',
    licenseStatus: isSuspended ? 'suspended' : (expired ? 'expired' : (row.license_status || 'active')),
    licenseExpiresAt: row.license_expires_at,
    licenseMonths: row.license_months,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    notes: row.notes,
    isActive: !isSuspended && (row.license_status === 'active' || effectivePlan === 'free'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class SchoolModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  findById(id) {
    return this.db.prepare(`SELECT ${SELECT} FROM portal_schools WHERE id = ?`).get(id) || null;
  }

  findByCode(code) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) return null;
    return this.db.prepare(`SELECT ${SELECT} FROM portal_schools WHERE UPPER(access_code) = ?`).get(normalized) || null;
  }

  findByName(name) {
    const normalized = String(name || '').trim();
    if (!normalized) return null;
    return this.db.prepare(`SELECT ${SELECT} FROM portal_schools WHERE LOWER(name) = LOWER(?)`).get(normalized) || null;
  }

  create(data = {}) {
    const now = new Date().toISOString();
    let code = generateAccessCode();
    let guard = 0;
    while (this.findByCode(code) && guard < 20) {
      code = generateAccessCode();
      guard += 1;
    }

    const planTier = data.planTier === 'pro' ? 'pro' : 'free';
    const licenseStatus = data.licenseStatus || 'active';

    const inserted = this.db.prepare(`
      INSERT INTO portal_schools
        (name, city, address, country, province, district, village, postal_code, street,
         education_level, phone, email, access_code,
         plan_tier, license_status, license_expires_at, license_months, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(
      String(data.name || '').trim(),
      data.city || null,
      data.address || null,
      data.country || 'Indonesia',
      data.province || null,
      data.district || null,
      data.village || null,
      data.postalCode || null,
      data.street || null,
      data.educationLevel || 'SD',
      data.phone || null,
      data.email || null,
      code,
      planTier,
      licenseStatus,
      Number(data.licenseMonths) || 12,
      data.notes || null,
      now,
      now
    );

    return this.findById(inserted.lastInsertRowid);
  }

  /** Aktivasi/perpanjangan paket Pro berbayar (dipanggil dari transaksi atau superadmin). */
  activatePro(id, { months = 12, planCode = null, approvedBy = 'system', notes = null } = {}) {
    const school = this.findById(id);
    if (!school) return null;

    const now = new Date();
    const isCurrentlyPro = school.plan_tier === 'pro' && school.license_status === 'active';
    let start = now;
    if (isCurrentlyPro && school.license_expires_at) {
      const existingExp = new Date(school.license_expires_at);
      if (!Number.isNaN(existingExp.getTime()) && existingExp.getTime() > now.getTime()) {
        start = existingExp;
      }
    }
    const addMonths = Math.max(1, parseInt(months, 10) || 12);
    const expires = new Date(start.getTime());
    expires.setMonth(expires.getMonth() + addMonths);

    this.db.prepare(`
      UPDATE portal_schools
      SET plan_tier = 'pro',
          active_plan_code = COALESCE(?, active_plan_code),
          license_status = 'active', license_expires_at = ?,
          license_months = ?, approved_by = ?, approved_at = ?,
          notes = COALESCE(?, notes), updated_at = ?
      WHERE id = ?
    `).run(
      planCode || null,
      expires.toISOString(),
      addMonths,
      approvedBy,
      now.toISOString(),
      notes,
      now.toISOString(),
      id
    );

    return {
      school: this.findById(id),
      periodStart: start.toISOString(),
      periodEnd: expires.toISOString(),
    };
  }

  /** Aktivasi/perpanjangan lisensi oleh superadmin. */
  setLicense(id, { status, planTier, months, approvedBy, notes }) {
    const school = this.findById(id);
    if (!school) return null;

    const now = new Date();
    const targetPlan = planTier || (status === 'active' ? 'pro' : school.plan_tier || 'free');

    if (status === 'active' && targetPlan === 'pro') {
      return this.activatePro(id, {
        months: Number(months) || Number(school.license_months) || 12,
        approvedBy: approvedBy || 'superadmin',
        notes: notes || null,
      }).school;
    }

    if (status === 'active' && targetPlan === 'free') {
      this.db.prepare(`
        UPDATE portal_schools
        SET plan_tier = 'free', active_plan_code = 'free', license_status = 'active', license_expires_at = NULL,
            notes = COALESCE(?, notes), updated_at = ?
        WHERE id = ?
      `).run(notes || null, now.toISOString(), id);
      return this.findById(id);
    }

    this.db.prepare(`
      UPDATE portal_schools
      SET license_status = ?, notes = COALESCE(?, notes), updated_at = ?
      WHERE id = ?
    `).run(status, notes || null, now.toISOString(), id);

    return this.findById(id);
  }

  listAll({ status } = {}) {
    if (status) {
      return this.db.prepare(`SELECT ${SELECT} FROM portal_schools WHERE license_status = ? ORDER BY created_at DESC`).all(status);
    }
    return this.db.prepare(`SELECT ${SELECT} FROM portal_schools ORDER BY created_at DESC`).all();
  }

  countTeachers(schoolId) {
    const row = this.db.prepare('SELECT COUNT(*) AS total FROM portal_teachers WHERE school_id = ?').get(schoolId);
    return row ? row.total : 0;
  }

  static toPublic(row) {
    return toPublic(row);
  }
}

const instance = new SchoolModel();

module.exports = instance;
module.exports.SchoolModel = SchoolModel;
module.exports.generateAccessCode = generateAccessCode;
module.exports.toPublicSchool = toPublic;
