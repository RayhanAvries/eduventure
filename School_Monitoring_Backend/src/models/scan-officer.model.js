const { getDatabase } = require('./database');

/**
 * ScanOfficerModel - akun yang dipercaya pengelola wisata untuk scan QR tiket.
 *
 * Scan QR tidak harus dilakukan pemilik wisata. Pemilik menambahkan akun User
 * (guru, fasilitator, atau akun lain yang ia percaya) memakai email akunnya.
 * Akun itu lalu melihat menu "Scan Tiket" dan hanya bisa scan untuk wisata
 * tersebut. Petugas scan tidak menilai dan tidak memberi badge.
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

  remove(id, venueId) {
    return this.db.prepare('DELETE FROM venue_scan_officers WHERE id = ? AND venue_id = ?').run(id, venueId).changes > 0;
  }

  venuesForTeacher(teacherId) {
    return this.db.prepare(`
      SELECT v.id, v.name, v.code, v.city
      FROM venue_scan_officers o
      JOIN portal_venues v ON v.id = o.venue_id
      WHERE o.teacher_id = ?
      ORDER BY v.name COLLATE NOCASE
    `).all(teacherId).map((row) => ({ id: row.id, name: row.name, code: row.code, city: row.city || null }));
  }

  isOfficer(teacherId, venueId) {
    return Boolean(this.db.prepare('SELECT 1 FROM venue_scan_officers WHERE teacher_id = ? AND venue_id = ?').get(teacherId, venueId));
  }
}

module.exports = new ScanOfficerModel();
module.exports.ScanOfficerModel = ScanOfficerModel;
