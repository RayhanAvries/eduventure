/**
 * import-eduvisit.js - memindahkan katalog EduVisit ke venue lokal monitoring.
 *
 * Sumber:
 *   - database EduVisit (bila folder masih ada), atau
 *   - storage/legacy/eduvisit-catalog.json (hasil ekspor sebelumnya).
 *
 * Hasil:
 *   - venue lokal `BPBD-JABAR`
 *   - paket, jadwal, pos, dan indikator AI Rapot
 *   - akun pemilik (email/kata sandi dicetak atau dari environment)
 *
 * Jalankan dari School_Monitoring_Backend:
 *   node scripts/import-eduvisit.js
 *   node scripts/import-eduvisit.js --export-only
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { getDatabase, closeDatabase } = require('../src/models/database');

const ROOT = path.join(__dirname, '..');
const LEGACY_ROOT = process.env.EDUVISIT_ROOT
  || path.join(ROOT, '..', 'Kidversa EduVisit BPBD Jawa Barat');
const LEGACY_DB = path.join(LEGACY_ROOT, 'storage', 'database', 'kidversa.sqlite');
const CATALOG_PATH = path.join(ROOT, 'storage', 'legacy', 'eduvisit-catalog.json');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readLegacy() {
  if (!fs.existsSync(LEGACY_DB)) {
    throw new Error(`Database EduVisit tidak ditemukan: ${LEGACY_DB}`);
  }
  const db = new Database(LEGACY_DB, { readonly: true });
  try {
    const packages = db.prepare(`
      SELECT code, name, description, duration_minutes, base_price,
             min_students, max_students, is_default, status, sort_order
      FROM visit_packages
      ORDER BY sort_order ASC, id ASC
    `).all();

    const posts = db.prepare(`
      SELECT id, post_code AS code, title, description, order_num, status
      FROM education_posts
      ORDER BY order_num ASC, id ASC
    `).all();
    const postById = new Map(posts.map((post) => [post.id, post]));

    const packagePosts = db.prepare(`
      SELECT vpp.package_id, vpp.post_id, vpp.sequence, vp.code AS package_code
      FROM visit_package_posts vpp
      JOIN visit_packages vp ON vp.id = vpp.package_id
      ORDER BY vpp.package_id ASC, vpp.sequence ASC
    `).all();

    const sessions = db.prepare(`
      SELECT id, title, visit_date, start_time, end_time, capacity,
             publication_status, internal_notes
      FROM visit_sessions
      ORDER BY visit_date ASC, start_time ASC
    `).all();

    const indicators = db.prepare(`
      SELECT code, name, description, category_role, learning_stage,
             status, level_1, level_2, level_3, level_4
      FROM raport_indicators
      ORDER BY post_id ASC, code ASC
    `).all();

    const packagesWithPosts = packages.map((item) => ({
      ...item,
      posts: packagePosts
        .filter((row) => row.package_code === item.code)
        .map((row) => {
          const post = postById.get(row.post_id);
          return post ? { code: post.code, title: post.title } : null;
        })
        .filter(Boolean),
    }));

    return {
      source: 'EduVisit SQLite',
      exportedAt: new Date().toISOString(),
      venue: {
        code: 'BPBD-JABAR',
        name: 'BPBD Provinsi Jawa Barat',
        kind: 'Eduwisata Kesiapsiagaan Bencana',
        city: 'Kota Bandung',
        address: 'Jalan Soekarno-Hatta, Kota Bandung',
        description: 'Eduwisata kesiapsiagaan bencana untuk sekolah: storytelling, simulasi gempa, pemadam api, flying fox, dan pos edukasi lainnya.',
        whatsapp: '081234567890',
        email: 'bpbd@kidversa.local',
      },
      packages: packagesWithPosts,
      posts,
      sessions,
      indicators,
    };
  } finally {
    db.close();
  }
}

function writeCatalog(catalog) {
  ensureDir(path.dirname(CATALOG_PATH));
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), 'utf8');
  return CATALOG_PATH;
}

function parsePosts(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function importCatalog(catalog) {
  const db = getDatabase();
  const code = catalog.venue.code || 'BPBD-JABAR';
  const existing = db.prepare('SELECT * FROM portal_venues WHERE UPPER(code) = UPPER(?)').get(code);
  if (existing) {
    console.log(`Venue lokal ${code} sudah ada (id=${existing.id}); tidak diimpor ulang.`);
    return {
      created: false,
      venue: existing,
      ownerEmail: null,
      ownerPassword: null,
    };
  }

  const timestamp = new Date().toISOString();
  const ownerEmail = String(process.env.BPBD_OWNER_EMAIL || 'bpbd@kidversa.local').trim().toLowerCase();
  const ownerPassword = String(
    process.env.BPBD_OWNER_PASSWORD || `Bpbd-${crypto.randomBytes(5).toString('base64url')}`
  );
  const ownerName = String(process.env.BPBD_OWNER_NAME || 'Pengelola BPBD Jawa Barat');

  let createdVenueId = null;
  const run = db.transaction(() => {
    const inserted = db.prepare(`
      INSERT INTO portal_venues
        (code, name, kind, city, address, description, whatsapp, email, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(
      code,
      catalog.venue.name,
      catalog.venue.kind,
      catalog.venue.city,
      catalog.venue.address,
      catalog.venue.description,
      catalog.venue.whatsapp,
      catalog.venue.email,
      timestamp,
      timestamp
    );
    createdVenueId = inserted.lastInsertRowid;

    db.prepare(`
      INSERT INTO portal_venue_managers
        (venue_id, name, email, password_hash, phone, role, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'owner', 'active', ?, ?)
    `).run(
      createdVenueId,
      ownerName,
      ownerEmail,
      bcrypt.hashSync(ownerPassword, 10),
      catalog.venue.whatsapp,
      timestamp,
      timestamp
    );

    const insertPackage = db.prepare(`
      INSERT INTO portal_venue_packages
        (venue_id, code, name, description, duration_minutes, price,
         min_students, max_students, posts_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of catalog.packages) {
      insertPackage.run(
        createdVenueId,
        item.code,
        item.name,
        item.description,
        item.duration_minutes || 60,
        item.base_price || 0,
        Math.max(1, item.min_students || 1),
        Math.max(1, item.max_students || 200),
        JSON.stringify(item.posts || []),
        item.status === 'inactive' ? 'inactive' : 'active',
        timestamp,
        timestamp
      );
    }

    const insertSession = db.prepare(`
      INSERT INTO portal_venue_sessions
        (venue_id, package_id, title, visit_date, start_time, end_time, quota,
         status, notes, created_at, updated_at)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of catalog.sessions) {
      if (!item.visit_date || !item.start_time || !item.end_time) continue;
      insertSession.run(
        createdVenueId,
        item.title || 'Sesi Kunjungan',
        item.visit_date,
        item.start_time,
        item.end_time,
        Math.max(1, item.capacity || 50),
        item.publication_status === 'closed' ? 'closed' : 'open',
        item.internal_notes || null,
        timestamp,
        timestamp
      );
    }

    const insertIndicator = db.prepare(`
      INSERT OR IGNORE INTO portal_raport_indicators
        (venue_id, code, name, description, stage, category, sort_order,
         status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let sort = 1;
    for (const item of catalog.indicators) {
      const stage = ['Experience', 'Engage', 'Conceptualize', 'Apply'].includes(item.learning_stage)
        ? item.learning_stage
        : 'Apply';
      insertIndicator.run(
        createdVenueId,
        String(item.code || `IND-${sort}`).toUpperCase(),
        item.name,
        item.description || '',
        stage,
        item.category_role || 'Kesiapsiagaan',
        sort,
        item.status === 'inactive' ? 'inactive' : 'active',
        timestamp,
        timestamp
      );
      sort += 1;
    }
  });

  run();
  const venue = db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(createdVenueId);
  return {
    created: true,
    venue,
    ownerEmail,
    ownerPassword,
    packages: catalog.packages.length,
    sessions: catalog.sessions.length,
    indicators: catalog.indicators.length,
    posts: catalog.posts.length,
  };
}

function main() {
  const exportOnly = process.argv.includes('--export-only');
  ensureDir(path.dirname(CATALOG_PATH));

  let catalog = null;
  if (fs.existsSync(LEGACY_DB)) {
    catalog = readLegacy();
    writeCatalog(catalog);
    console.log(`Katalog diekspor ke ${CATALOG_PATH}`);
  } else if (fs.existsSync(CATALOG_PATH)) {
    catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    console.log(`Membaca katalog dari ${CATALOG_PATH}`);
  } else {
    throw new Error('Tidak ada database EduVisit maupun katalog JSON.');
  }

  if (exportOnly) {
    closeDatabase();
    return;
  }

  const result = importCatalog(catalog);
  if (!result.created) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('Impor selesai:');
    console.log(`  venue      : ${result.venue.name} (${result.venue.code})`);
    console.log(`  paket      : ${result.packages}`);
    console.log(`  jadwal     : ${result.sessions}`);
    console.log(`  indikator  : ${result.indicators}`);
    console.log(`  pos        : ${result.posts}`);
    console.log(`  email login: ${result.ownerEmail}`);
    console.log(`  kata sandi : ${result.ownerPassword}`);
    console.log('  Ganti kata sandi melalui tab Profil setelah masuk.');
  }
  closeDatabase();
}

try {
  main();
} catch (err) {
  console.error('Gagal:', err.message);
  process.exit(1);
}
