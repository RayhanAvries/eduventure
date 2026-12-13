const { getDatabase } = require('./database');

/**
 * Direktori seluruh akun portal untuk panel Admin (/admin -> Akun).
 * Role: Admin, Guru, Pengelola Wisata, Sekolah (Kepala Sekolah), Anak.
 */
class AccountDirectoryModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  listAccounts() {
    const accounts = [];
    accounts.push({
      id: 'admin',
      type: 'Admin',
      role: 'Superadmin Kidversa',
      name: 'Superadmin Kidversa',
      email: 'kunci admin',
      status: 'active',
      detail: 'Akses panel /admin',
      createdAt: null,
    });

    const teachers = this.db.prepare(`
      SELECT t.id, t.name, t.email, t.phone, t.school_name, t.status, t.created_at,
             tr.status AS training_status
      FROM portal_teachers t
      LEFT JOIN portal_teacher_trainings tr ON tr.teacher_id = t.id
      WHERE t.email <> 'pendaftaran.keluarga@kidversa.local'
      ORDER BY t.created_at DESC
    `).all();
    const TRAINING_ROLE = {
      training: 'Guru (sedang pelatihan)',
      ready: 'Guru (menunggu verifikasi pelatihan)',
      certified: 'Guru Pemandu Tersertifikasi',
    };
    for (const row of teachers) {
      accounts.push({
        id: `teacher-${row.id}`,
        type: 'Guru',
        role: TRAINING_ROLE[row.training_status] || 'Guru',
        name: row.name,
        email: row.email,
        status: row.status,
        detail: row.school_name || '-',
        createdAt: row.created_at,
      });
    }

    const managers = this.db.prepare(`
      SELECT m.id, m.name, m.email, m.phone, m.role, m.status, m.created_at,
             v.name AS venue_name, v.code AS venue_code
      FROM portal_venue_managers m
      LEFT JOIN portal_venues v ON v.id = m.venue_id
      ORDER BY m.created_at DESC
    `).all();
    for (const row of managers) {
      accounts.push({
        id: `venue-manager-${row.id}`,
        type: 'Pengelola Wisata',
        role: row.role === 'owner' ? 'Pemilik Wisata' : 'Guru Pendamping',
        name: row.name,
        email: row.email,
        status: row.status,
        detail: row.venue_name ? `${row.venue_name} (${row.venue_code})` : '-',
        createdAt: row.created_at,
      });
    }

    const schools = this.db.prepare(`
      SELECT id, name, access_code, license_status, created_at
      FROM portal_schools ORDER BY created_at DESC
    `).all();
    for (const row of schools) {
      accounts.push({
        id: `school-${row.id}`,
        type: 'Sekolah',
        role: 'Kepala Sekolah',
        name: row.name,
        email: '-',
        status: row.license_status,
        detail: `Kode sekolah ${row.access_code}`,
        createdAt: row.created_at,
      });
    }

    const children = this.db.prepare(`
      SELECT c.id, c.name, c.class_name, c.access_code, c.access_code_active,
             c.created_at, t.school_name
      FROM portal_children c
      LEFT JOIN portal_teachers t ON t.id = c.teacher_id
      ORDER BY c.created_at DESC
    `).all();
    for (const row of children) {
      accounts.push({
        id: `child-${row.id}`,
        type: 'Anak',
        role: 'Akses Orang Tua',
        name: row.name,
        email: 'kode akses',
        status: row.access_code_active ? 'active' : 'inactive',
        detail: `Kode ${row.access_code} • ${row.class_name}${row.school_name ? ` • ${row.school_name}` : ''}`,
        createdAt: row.created_at,
      });
    }

    const childrenCount = children.length;

    // Satu email login cukup tampil satu kali agar daftar tidak membingungkan.
    const uniqueAccounts = [];
    const seenEmails = new Set();
    for (const account of accounts) {
      const key = String(account.email || '').toLowerCase();
      if (key.includes('@')) {
        if (seenEmails.has(key)) continue;
        seenEmails.add(key);
      }
      uniqueAccounts.push(account);
    }

    return {
      accounts: uniqueAccounts,
      summary: {
        total: uniqueAccounts.length,
        admin: 1,
        teachers: teachers.length,
        venueManagers: managers.filter((row) => row.role === 'owner').length,
        schools: schools.length,
        children: childrenCount,
      },
    };
  }
}

module.exports = new AccountDirectoryModel();
