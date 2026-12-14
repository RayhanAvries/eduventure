const validity = require('../utils/cert-validity');
const { getDatabase } = require('./database');

/**
 * ScanOfficerModel - siapa saja yang boleh scan QR tiket di satu wisata.
 *
 * Dua jalur:
 *   1. Fasilitator bersertifikat aktif yang terikat ke wisata itu (sertifikat
 *      dari wisata itu atau ditempatkan admin ke sana) otomatis boleh scan,
 *      tanpa didaftarkan satu per satu.
 *   2. Akun User lain yang dipercaya pemilik, ditambahkan lewat email.
 * Petugas scan tidak menilai dan tidak memberi badge.
 */
class ScanOfficerModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  listForVenue(venueId) {
    return this.db.prepare(`
      SELECT o.id, o.teacher_id, o.added_by, o.created_at, t.name, t.email, t.phone
      FROM venue_scan_officers o
      JOIN portal_teachers t ON t.id = o.teacher_id
      WHERE o.venue_id = ?
      ORDER BY t.name COLLATE NOCASE
    `).all(venueId).map((row) => ({
      id: row.id,
      teacherId: row.teacher_id,
      name: row.name,
      email: row.email,
      phone: row.phone || null,
      addedBy: row.added_by || null,
      createdAt: row.created_at,
    }));
  }

  add(venueId, email, addedBy) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      throw Object.assign(new Error('Isi email akun User yang akan dijadikan petugas scan.'), { statusCode: 400 });
    }
    const teacher = this.db.prepare("SELECT id, name, status FROM portal_teachers WHERE LOWER(email) = ?").get(clean);
    if (!teacher) {
      throw Object.assign(new Error('Email ini belum punya akun User. Minta orangnya daftar dulu di halaman Daftar.'), { statusCode: 404 });
    }
    if (teacher.status && teacher.status !== 'active') {
      throw Object.assign(new Error('Akun ini sedang tidak aktif.'), { statusCode: 409 });
    }
    this.db.prepare(`
      INSERT OR IGNORE INTO venue_scan_officers (venue_id, teacher_id, added_by, created_at)
      VALUES (?, ?, ?, ?)
    `).run(venueId, teacher.id, addedBy || null, new Date().toISOString());
    return this.listForVenue(venueId);
  }

  /** Fasilitator bersertifikat aktif yang terikat ke wisata ini (otomatis boleh scan). */
  listFacilitatorsForVenue(venueId) {
    return this.db.prepare(`
      SELECT DISTINCT t.id, t.name, t.email, t.phone
      FROM portal_teacher_trainings tr
      JOIN portal_teachers t ON t.id = tr.teacher_id
      WHERE (tr.venue_id = ? OR tr.placement_venue_id = ?)
        AND COALESCE(tr.course_type, '') <> 'school_visit'
        AND COALESCE(t.status, 'active') = 'active'
        AND ${validity.certActiveSql('tr')}
      ORDER BY t.name COLLATE NOCASE
    `).all(venueId, venueId).map((row) => ({
      teacherId: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone || null,
    }));
  }

  /** Id wisata tempat akun ini punya sertifikat fasilitator aktif. */
  certifiedVenueIds(teacherId) {
    const rows = this.db.prepare(`
      SELECT tr.venue_id, tr.placement_venue_id
      FROM portal_teacher_trainings tr
      WHERE tr.teacher_id = ?
        AND COALESCE(tr.course_type, '') <> 'school_visit'
        AND ${validity.certActiveSql('tr')}
    `).all(teacherId);
    const ids = new Set();
    rows.forEach((r) => [r.venue_id, r.placement_venue_id].filter(Boolean).forEach((id) => ids.add(Number(id))));
    return ids;
  }

  remove(id, venueId) {
    return this.db.prepare('DELETE FROM venue_scan_officers WHERE id = ? AND venue_id = ?').run(id, venueId).changes > 0;
  }

  venuesForTeacher(teacherId) {
    const ids = this.certifiedVenueIds(teacherId);
    this.db.prepare('SELECT venue_id FROM venue_scan_officers WHERE teacher_id = ?').all(teacherId)
      .forEach((r) => ids.add(Number(r.venue_id)));
    if (!ids.size) return [];
    const list = [...ids];
    return this.db.prepare(`
      SELECT v.id, v.name, v.code, v.city
      FROM portal_venues v
      WHERE v.id IN (${list.map(() => '?').join(',')})
      ORDER BY v.name COLLATE NOCASE
    `).all(...list).map((row) => ({ id: row.id, name: row.name, code: row.code, city: row.city || null }));
  }

  isOfficer(teacherId, venueId) {
    if (this.db.prepare('SELECT 1 FROM venue_scan_officers WHERE teacher_id = ? AND venue_id = ?').get(teacherId, venueId)) return true;
    return this.certifiedVenueIds(teacherId).has(Number(venueId));
  }
}

module.exports = new ScanOfficerModel();
module.exports.ScanOfficerModel = ScanOfficerModel;
