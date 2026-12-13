const crypto = require('crypto');
const photoTags = require('../utils/photo-tags');
const { getDatabase } = require('../models/database');
const teacherModel = require('../models/teacher.model');
const managementModel = require('../models/avries.model');
const { DEFAULT_SCHOOL_VISIT_INDICATORS } = require('../data/school-visit-indicators');
const childModel = require('../models/child.model');

/**
 * PassportService - Eduventure Journey Digital anak.
 *
 * Berisi semua perjalanan anak ke destinasi wisata (kunjungan selesai dan
 * anak tidak tercatat absen), lengkap dengan cap kunjungan, badge misi,
 * rekap, dan rekomendasi. Ditambah School Visit yang selesai dan rencana
 * perjalanan berikutnya.
 *
 * Akses:
 *   - orang tua (kode akses / akun) : data lengkap
 *   - publik lewat QR Adventure Card : token acak, nama disingkat, tanpa kelas
 */

const { parseJson } = managementModel;

const RANKS = [
  { code: 'calon', label: 'Calon Petualang', stars: 0, visits: 0 },
  { code: 'muda', label: 'Petualang Muda', stars: 3, visits: 1 },
  { code: 'tangguh', label: 'Petualang Tangguh', stars: 8, visits: 3 },
  { code: 'siaga', label: 'Penjelajah Siaga', stars: 15, visits: 5 },
  { code: 'legenda', label: 'Legenda Petualang', stars: 25, visits: 8 },
];

const STAMP_COLORS = ['#5B2A86', '#0F766E', '#B45309', '#1D4ED8', '#BE185D', '#15803D', '#7C3AED', '#C2410C'];

function rankFor(stars, visits) {
  let current = RANKS[0];
  RANKS.forEach((rank) => { if (stars >= rank.stars && visits >= rank.visits) current = rank; });
  const next = RANKS[RANKS.indexOf(current) + 1] || null;
  return {
    current,
    next: next ? {
      label: next.label,
      starsNeeded: Math.max(0, next.stars - stars),
      visitsNeeded: Math.max(0, next.visits - visits),
    } : null,
  };
}

function parseIds(raw) {
  const list = parseJson(raw, []);
  return Array.isArray(list) ? list.map((v) => parseInt(v, 10)).filter(Boolean) : [];
}

function colorFor(seed) {
  const n = String(seed || '').split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return STAMP_COLORS[n % STAMP_COLORS.length];
}

function childBookings(db, childId) {
  return db.prepare(`
    SELECT b.*, v.city AS v_city, v.province AS v_province, v.kind AS v_kind, v.code AS v_code,
           (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
    FROM booking_requests b
    LEFT JOIN portal_venues v ON v.id = b.venue_local_id
    WHERE b.venue_local_id IS NOT NULL
      AND (b.child_ids LIKE ? OR b.child_ids LIKE ? OR b.child_ids LIKE ? OR b.child_ids = ?)
    ORDER BY b.visit_date ASC, b.id ASC
  `).all(`[${childId},%`, `%,${childId},%`, `%,${childId}]`, `[${childId}]`)
    .filter((row) => parseIds(row.child_ids).includes(Number(childId)));
}

function missionBadges(db, bookingId, childId) {
  try {
    return db.prepare(`
      SELECT i.code, i.name, i.badge_name, i.badge_color, a.completed, a.is_absent
      FROM portal_raport_assessments a
      JOIN portal_raport_indicators i ON i.id = a.indicator_id
      WHERE a.booking_id = ? AND a.child_id = ?
      ORDER BY i.sort_order, i.id
    `).all(bookingId, childId);
  } catch (err) {
    return [];
  }
}

/** URL cap wisata PNG (null bila wisata belum mengunggah cap). */
function stampUrlFor(code, hasStamp, at) {
  if (!code || !hasStamp) return null;
  return `/api/v1/public/venues/${encodeURIComponent(code)}/stamp?v=${String(at || '').replace(/[^0-9]/g, '').slice(0, 14)}`;
}

function venueCodeOf(db, venueId) {
  try {
    const row = db.prepare('SELECT code FROM portal_venues WHERE id = ?').get(venueId);
    return row ? row.code : null;
  } catch (err) {
    return null;
  }
}

/** Misi (cap kecil) sebuah wisata, ditandai sudah/belum didapat. */
function venueMissions(db, venueId, doneCodes = new Set()) {
  if (!venueId) return [];
  const code = venueCodeOf(db, venueId);
  try {
    return db.prepare(`
      SELECT id, code, name, badge_name, badge_color, badge_image, updated_at FROM portal_raport_indicators
      WHERE venue_id = ? AND status = 'active' ORDER BY sort_order ASC, id ASC
    `).all(venueId).map((m, i) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      badgeName: m.badge_name || m.name,
      color: /^#[0-9a-f]{6}$/i.test(m.badge_color || '') ? m.badge_color : STAMP_COLORS[i % STAMP_COLORS.length],
      badgeUrl: m.badge_image && code
        ? `/api/v1/public/venues/${encodeURIComponent(code)}/missions/${m.id}/badge?v=${String(m.updated_at || '').replace(/[^0-9]/g, '').slice(0, 14)}`
        : null,
      done: doneCodes.has(m.code),
    }));
  } catch (err) {
    return [];
  }
}

/**
 * Tiket wisata terpadu (portal_tickets + portal_ticket_participants) milik anak
 * lewat `child_id` (dibeli lewat akun Keluarga / Orang Tua).
 */
function familyUnifiedTicketTrips(db, childId, { withPhotos = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const rows = db.prepare(`
      SELECT p.id AS participant_id, p.qr_token, p.checked_in_at, p.checked_in_by,
             t.id AS ticket_id, t.ticket_code, t.venue_id, t.package_id, t.package_name, t.visit_date, t.status, t.title,
             t.buyer_type, t.parent_id,
             v.name AS venue_name, v.code AS v_code, v.city AS v_city, v.province AS v_province, v.kind AS v_kind,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      JOIN portal_venues v ON v.id = t.venue_id
      WHERE p.child_id = ?
        AND (t.status = 'visited' OR p.checked_in_at IS NOT NULL OR (t.status = 'paid' AND t.visit_date < ?)
             OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id))
      ORDER BY t.visit_date ASC, t.id ASC
    `).all(childId, today);

    return rows.map((row) => {
      const doneIds = new Set();
      try {
        db.prepare('SELECT indicator_id FROM portal_ticket_participant_stamps WHERE participant_id = ?')
          .all(row.participant_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
      } catch (e) { /* abaikan */ }
      if (doneIds.size === 0) {
        try {
          db.prepare('SELECT indicator_id FROM portal_ticket_mission_stamps WHERE ticket_id = ?')
            .all(row.ticket_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
        } catch (e) { /* abaikan */ }
      }
      const allMissions = venueMissions(db, row.venue_id).map((m) => ({
        ...m,
        done: doneIds.has(Number(m.id)),
      }));
      const earned = allMissions.filter((m) => m.done);
      let photos = [];
      if (withPhotos && row.qr_token) {
        try {
          photos = photoTags.ticketPhotoRows(db, row.ticket_id, row.participant_id).map((ph) => `/api/v1/public/journey/${encodeURIComponent(row.qr_token)}/photos/${ph.id}`);
        } catch (e) { photos = []; }
      }
      const isFamilyOrder = row.buyer_type === 'family' || Boolean(row.parent_id);
      return {
        type: 'wisata',
        source: isFamilyOrder ? 'keluarga' : 'user_guru',
        sourceLabel: isFamilyOrder ? 'Kunjungan Keluarga' : 'Kunjungan User / Guru / Sekolah',
        key: `tk${row.participant_id}`,
        venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
        venueId: row.venue_id,
        packageId: row.package_id || null,
        bookingId: null,
        orderId: row.ticket_id,
        stampCode: `${row.v_code || 'VW'}-T${String(row.ticket_id).padStart(4, '0')}`,
        stampColor: colorFor(row.v_code || row.venue_name),
        stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
        venueName: row.venue_name || 'Destinasi wisata',
        venueKind: row.v_kind || 'Wisata edukasi',
        city: row.v_city || '',
        province: row.v_province || '',
        visitDate: row.visit_date,
        packageName: row.package_name || row.title || '',
        attendance: 'present',
        stars: 0,
        missionCount: allMissions.length,
        missionsDone: earned.length,
        missions: allMissions,
        photos,
        photoLimit: PHOTO_LIMIT,
        locked: false,
        badges: earned.map((a) => ({ code: a.code, name: a.badgeName || a.name, color: a.color || null })),
        status: null,
        activityRecap: '',
        highlights: [],
        recommendations: [],
        documentation: [],
        managedByKidversa: false,
      };
    });
  } catch (err) {
    return [];
  }
}

/** Foto photobooth pesanan wisata keluarga (tautan berkunci acak). */
function orderPhotos(db, orderId) {
  try {
    return db.prepare('SELECT id, access_key FROM portal_parent_order_photos WHERE order_id = ? ORDER BY created_at ASC, id ASC')
      .all(orderId).map((p) => `/api/v1/parent/photos/${p.id}/${p.access_key}`);
  } catch (err) {
    return [];
  }
}

const PHOTO_LIMIT = 10;

function journeyFor(db, row, child, index) {
  const record = managementModel.getRecord(row.id);
  const post = record.postVisit || {};
  const edu = record.eduventure || {};
  const attendance = (edu.attendance || {})[child.id] || (edu.attendance || {})[String(child.id)] || null;
  const raport = db.prepare(`
    SELECT status_kesiapsiagaan, ringkasan_capaian, rekomendasi_json, generated_at
    FROM portal_raports WHERE booking_id = ? AND child_id = ?
  `).get(row.id, child.id);
  const managed = row.management_mode === 'kidversa_managed';
  const issued = managed && post.passportStatus === 'issued';
  const assessments = missionBadges(db, row.id, child.id);
  const earned = assessments.filter((a) => a.completed && !a.is_absent);
  const raportRecs = raport ? parseJson(raport.rekomendasi_json, []) : [];
  const recommendations = issued
    ? (post.recommendations || [])
    : raportRecs.map((r) => (typeof r === 'string' ? r : (r && (r.text || r.rekomendasi || r.judul)) || '')).filter(Boolean).slice(0, 4);
  const docs = Array.isArray(edu.documentation) ? edu.documentation : [];
  return {
    type: 'wisata',
    source: 'sekolah',
    sourceLabel: 'Kunjungan sekolah',
    key: `b${row.id}`,
    venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
    venueId: row.venue_local_id || null,
    packageId: row.package_id || null,
    no: index + 1,
    bookingId: row.id,
    stampCode: `${row.v_code || 'VW'}-${String(row.id).padStart(4, '0')}`,
    stampColor: colorFor(row.v_code || row.venue_name),
    stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
    venueName: row.venue_name || 'Destinasi wisata',
    venueKind: row.v_kind || 'Wisata edukasi',
    city: row.v_city || '',
    province: row.v_province || '',
    visitDate: row.visit_date,
    packageName: row.package_name || '',
    attendance,
    // Wisata tidak memberi bintang; bintang hanya dari School Visit.
    stars: 0,
    missionsDone: earned.length,
    missionCount: assessments.length,
    missions: (() => {
      const list = venueMissions(db, row.venue_local_id, new Set(earned.map((a) => a.code)));
      if (list.length) return list;
      return assessments.map((a, i) => ({ id: `${row.id}-${i}`, code: a.code, name: a.name, badgeName: a.badge_name || a.name, color: a.badge_color || null, done: Boolean(a.completed && !a.is_absent) }));
    })(),
    photos: docs.map((d) => d.photoUrl).filter(Boolean),
    photoLimit: PHOTO_LIMIT,
    locked: false,
    badges: earned.map((a) => ({ code: a.code, name: a.badge_name || a.name, color: a.badge_color || null })),
    status: raport ? raport.status_kesiapsiagaan : null,
    activityRecap: issued ? (post.activityRecap || '') : (raport ? raport.ringkasan_capaian : ''),
    highlights: issued ? (post.highlights || []) : [],
    recommendations,
    documentation: docs.slice(-3).map((d) => ({ title: d.title, summary: d.summary || '', photoUrl: d.photoUrl || null })),
    managedByKidversa: managed,
  };
}

/**
 * Wisata keluarga: pesanan orang tua untuk anak ini yang sudah selesai
 * (atau lunas dan tanggalnya sudah lewat).
 */
function familyTripsFor(db, childId, { withPhotos = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  try {
    return db.prepare(`
      SELECT o.id, o.venue_id, o.package_id, o.visit_date, o.title, v.name AS venue_name, v.code AS v_code, v.city AS v_city,
             v.province AS v_province, v.kind AS v_kind,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_parent_orders o
      JOIN portal_venues v ON v.id = o.venue_id
      WHERE o.kind = 'wisata' AND o.child_id = ?
        AND (o.status = 'completed' OR (o.status = 'paid' AND o.visit_date < ?))
      ORDER BY o.visit_date ASC
    `).all(childId, today).map((row) => ({
      type: 'wisata',
      source: 'keluarga',
      sourceLabel: 'Wisata keluarga',
      key: `o${row.id}`,
      venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
      venueId: row.venue_id,
      packageId: row.package_id || null,
      bookingId: null,
      orderId: row.id,
      stampCode: `${row.v_code || 'VW'}-K${String(row.id).padStart(4, '0')}`,
      stampColor: colorFor(row.v_code || row.venue_name),
      stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
      venueName: row.venue_name || 'Destinasi wisata',
      venueKind: row.v_kind || 'Wisata',
      city: row.v_city || '',
      province: row.v_province || '',
      visitDate: row.visit_date,
      packageName: row.title || '',
      attendance: 'present',
      stars: 0,
      missionCount: 0,
      missions: venueMissions(db, row.venue_id),
      photos: withPhotos ? orderPhotos(db, row.id) : [],
      photoLimit: PHOTO_LIMIT,
      locked: false,
      badges: [],
      status: null,
      activityRecap: '',
      highlights: [],
      recommendations: [],
      documentation: [],
      managedByKidversa: false,
    }));
  } catch (err) {
    return [];
  }
}

/**
 * Tiket wisata terpadu (portal_tickets + portal_ticket_participants) milik anak
 * lewat `child_id` (dibeli lewat akun Keluarga / Orang Tua).
 */
function familyUnifiedTicketTrips(db, childId, { withPhotos = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const rows = db.prepare(`
      SELECT p.id AS participant_id, p.qr_token, p.checked_in_at, p.checked_in_by,
             t.id AS ticket_id, t.ticket_code, t.venue_id, t.package_id, t.package_name, t.visit_date, t.status, t.title,
             t.buyer_type, t.parent_id,
             v.name AS venue_name, v.code AS v_code, v.city AS v_city, v.province AS v_province, v.kind AS v_kind,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      JOIN portal_venues v ON v.id = t.venue_id
      WHERE p.child_id = ?
        AND (t.status = 'visited' OR p.checked_in_at IS NOT NULL OR (t.status = 'paid' AND t.visit_date < ?)
             OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id))
      ORDER BY t.visit_date ASC, t.id ASC
    `).all(childId, today);

    return rows.map((row) => {
      const doneIds = new Set();
      try {
        db.prepare('SELECT indicator_id FROM portal_ticket_participant_stamps WHERE participant_id = ?')
          .all(row.participant_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
      } catch (e) { /* abaikan */ }
      if (doneIds.size === 0) {
        try {
          db.prepare('SELECT indicator_id FROM portal_ticket_mission_stamps WHERE ticket_id = ?')
            .all(row.ticket_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
        } catch (e) { /* abaikan */ }
      }
      const allMissions = venueMissions(db, row.venue_id).map((m) => ({
        ...m,
        done: doneIds.has(Number(m.id)),
      }));
      const earned = allMissions.filter((m) => m.done);
      let photos = [];
      if (withPhotos && row.qr_token) {
        try {
          photos = photoTags.ticketPhotoRows(db, row.ticket_id, row.participant_id).map((ph) => `/api/v1/public/journey/${encodeURIComponent(row.qr_token)}/photos/${ph.id}`);
        } catch (e) { photos = []; }
      }
      const isFamilyOrder = row.buyer_type === 'family' || Boolean(row.parent_id);
      return {
        type: 'wisata',
        source: isFamilyOrder ? 'keluarga' : 'user_guru',
        sourceLabel: isFamilyOrder ? 'Kunjungan Keluarga' : 'Kunjungan User / Guru / Sekolah',
        key: `tk${row.participant_id}`,
        venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
        venueId: row.venue_id,
        packageId: row.package_id || null,
        bookingId: null,
        orderId: row.ticket_id,
        stampCode: `${row.v_code || 'VW'}-T${String(row.ticket_id).padStart(4, '0')}`,
        stampColor: colorFor(row.v_code || row.venue_name),
        stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
        venueName: row.venue_name || 'Destinasi wisata',
        venueKind: row.v_kind || 'Wisata edukasi',
        city: row.v_city || '',
        province: row.v_province || '',
        visitDate: row.visit_date,
        packageName: row.package_name || row.title || '',
        attendance: 'present',
        stars: 0,
        missionCount: allMissions.length,
        missionsDone: earned.length,
        missions: allMissions,
        photos,
        photoLimit: PHOTO_LIMIT,
        locked: false,
        badges: earned.map((a) => ({ code: a.code, name: a.badgeName || a.name, color: a.color || null })),
        status: null,
        activityRecap: '',
        highlights: [],
        recommendations: [],
        documentation: [],
        managedByKidversa: false,
      };
    });
  } catch (err) {
    return [];
  }
}

/**
 * Wisata yang sudah dipesan tetapi belum dikunjungi: tampil di Eduventure Journey Digital
 * sebagai cap bayangan (terkunci), badge misi terkunci, dan slot foto
 * kenangan terkunci. Terbuka otomatis setelah kunjungan selesai.
 */
function lockedJourneysFor(db, child, bookings) {
  const today = new Date().toISOString().slice(0, 10);
  const list = [];
  bookings
    .filter((row) => ['APPROVED', 'PENDING'].includes(row.status) && row.visit_status !== 'COMPLETED' && String(row.visit_date || '') >= today)
    .forEach((row) => list.push({
      key: `lb${row.id}`,
      venueId: row.venue_local_id || null,
      packageId: row.package_id || null,
      packageName: row.package_name || '',
      source: 'sekolah',
      sourceLabel: row.status === 'APPROVED' ? 'Kunjungan sekolah · terjadwal' : 'Kunjungan sekolah · menunggu',
      venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
      venueName: row.venue_name || 'Destinasi wisata',
      city: row.v_city || '',
      visitDate: row.visit_date,
      stampColor: colorFor(row.v_code || row.venue_name),
      stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
      missions: venueMissions(db, row.venue_local_id),
      photos: [],
      photoLimit: PHOTO_LIMIT,
      locked: true,
    }));
  try {
    db.prepare(`
      SELECT o.id, o.venue_id, o.package_id, o.title, o.visit_date, o.status, v.name AS venue_name, v.code AS v_code, v.city AS v_city,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_parent_orders o JOIN portal_venues v ON v.id = o.venue_id
      WHERE o.kind = 'wisata' AND o.child_id = ?
        AND o.status IN ('pending_payment', 'waiting_verification', 'reserved', 'paid')
        AND o.visit_date >= ?
      ORDER BY o.visit_date ASC
    `).all(child.id, today).forEach((row) => list.push({
      key: `lo${row.id}`,
      venueId: row.venue_id,
      packageId: row.package_id || null,
      packageName: row.title || '',
      source: 'keluarga',
      sourceLabel: row.status === 'paid' ? 'Wisata keluarga · siap' : 'Wisata keluarga · menunggu bayar',
      venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
      venueName: row.venue_name || 'Destinasi wisata',
      city: row.v_city || '',
      visitDate: row.visit_date,
      stampColor: colorFor(row.v_code || row.venue_name),
      stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
      missions: venueMissions(db, row.venue_id),
      photos: [],
      photoLimit: PHOTO_LIMIT,
      locked: true,
    }));
  } catch (err) { /* abaikan */ }
  try {
    db.prepare(`
      SELECT p.id AS participant_id, t.id AS ticket_id, t.venue_id, t.package_id, t.title, t.visit_date, t.status,
             v.name AS venue_name, v.code AS v_code, v.city AS v_city,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      JOIN portal_venues v ON v.id = t.venue_id
      WHERE p.child_id = ?
        AND t.status IN ('pending_payment', 'waiting_verification', 'paid')
        AND t.visit_date >= ?
        AND p.checked_in_at IS NULL
        AND t.status <> 'visited'
        AND NOT EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id)
      ORDER BY t.visit_date ASC
    `).all(child.id, today).forEach((row) => list.push({
      key: `ltk${row.participant_id}`,
      venueId: row.venue_id,
      packageId: row.package_id || null,
      packageName: row.title || '',
      source: 'keluarga',
      sourceLabel: row.status === 'paid' ? 'Tiket wisata keluarga · siap' : 'Tiket wisata keluarga · menunggu',
      venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
      venueName: row.venue_name || 'Destinasi wisata',
      city: row.v_city || '',
      visitDate: row.visit_date,
      stampColor: colorFor(row.v_code || row.venue_name),
      stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
      missions: venueMissions(db, row.venue_id),
      photos: [],
      photoLimit: PHOTO_LIMIT,
      locked: true,
    }));
  } catch (err) { /* abaikan */ }
  return list
    .sort((a, b) => String(a.visitDate).localeCompare(String(b.visitDate)))
    .map((j, i) => ({ ...j, no: i + 1, visitNo: 1, venueVisits: 1 }));
}

const CATALOG_LIMIT = 24;

/**
 * semua wisata aktif yang sudah mengunggah cap PNG transparan tetapi belum
 * pernah (dan belum akan) dikunjungi anak: tampil di Eduventure Journey Digital sebagai cap
 * terkunci beserta badge misi kecilnya, sebagai ajakan petualangan berikutnya.
 */
function catalogJourneysFor(db, takenKeys) {
  try {
    return db.prepare(`
      SELECT id, code, name, city, stamp_image_at FROM portal_venues
      WHERE status = 'active' AND stamp_image IS NOT NULL
      ORDER BY name COLLATE NOCASE ASC
    `).all()
      .filter((v) => !takenKeys.has(String(v.code || v.name || '').toUpperCase()))
      .slice(0, CATALOG_LIMIT)
      .map((v, i) => ({
        key: `lv${v.id}`,
        source: 'katalog',
        sourceLabel: 'Belum dikunjungi',
        venueKey: String(v.code || v.name || '').toUpperCase(),
        venueCode: v.code,
        venueName: v.name || 'Destinasi wisata',
        city: v.city || '',
        visitDate: null,
        stampColor: colorFor(v.code || v.name),
        stampUrl: stampUrlFor(v.code, true, v.stamp_image_at),
        missions: venueMissions(db, v.id),
        photos: [],
        photoLimit: PHOTO_LIMIT,
        locked: true,
        catalog: true,
        no: i + 1,
        visitNo: 1,
        venueVisits: 1,
      }));
  } catch (err) {
    return [];
  }
}

/**
 * Tiket wisata terpadu (portal_tickets + portal_ticket_participants) milik anak
 * lewat `child_id` (dibeli lewat akun Keluarga / Orang Tua).
 */
function familyUnifiedTicketTrips(db, childId, { withPhotos = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const rows = db.prepare(`
      SELECT p.id AS participant_id, p.qr_token, p.checked_in_at, p.checked_in_by,
             t.id AS ticket_id, t.ticket_code, t.venue_id, t.package_id, t.package_name, t.visit_date, t.status, t.title,
             t.buyer_type, t.parent_id,
             v.name AS venue_name, v.code AS v_code, v.city AS v_city, v.province AS v_province, v.kind AS v_kind,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      JOIN portal_venues v ON v.id = t.venue_id
      WHERE p.child_id = ?
        AND (t.status = 'visited' OR p.checked_in_at IS NOT NULL OR (t.status = 'paid' AND t.visit_date < ?)
             OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id))
      ORDER BY t.visit_date ASC, t.id ASC
    `).all(childId, today);

    return rows.map((row) => {
      const doneIds = new Set();
      try {
        db.prepare('SELECT indicator_id FROM portal_ticket_participant_stamps WHERE participant_id = ?')
          .all(row.participant_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
      } catch (e) { /* abaikan */ }
      if (doneIds.size === 0) {
        try {
          db.prepare('SELECT indicator_id FROM portal_ticket_mission_stamps WHERE ticket_id = ?')
            .all(row.ticket_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
        } catch (e) { /* abaikan */ }
      }
      const allMissions = venueMissions(db, row.venue_id).map((m) => ({
        ...m,
        done: doneIds.has(Number(m.id)),
      }));
      const earned = allMissions.filter((m) => m.done);
      let photos = [];
      if (withPhotos && row.qr_token) {
        try {
          photos = photoTags.ticketPhotoRows(db, row.ticket_id, row.participant_id).map((ph) => `/api/v1/public/journey/${encodeURIComponent(row.qr_token)}/photos/${ph.id}`);
        } catch (e) { photos = []; }
      }
      const isFamilyOrder = row.buyer_type === 'family' || Boolean(row.parent_id);
      return {
        type: 'wisata',
        source: isFamilyOrder ? 'keluarga' : 'user_guru',
        sourceLabel: isFamilyOrder ? 'Kunjungan Keluarga' : 'Kunjungan User / Guru / Sekolah',
        key: `tk${row.participant_id}`,
        venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
        venueId: row.venue_id,
        packageId: row.package_id || null,
        bookingId: null,
        orderId: row.ticket_id,
        stampCode: `${row.v_code || 'VW'}-T${String(row.ticket_id).padStart(4, '0')}`,
        stampColor: colorFor(row.v_code || row.venue_name),
        stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
        venueName: row.venue_name || 'Destinasi wisata',
        venueKind: row.v_kind || 'Wisata edukasi',
        city: row.v_city || '',
        province: row.v_province || '',
        visitDate: row.visit_date,
        packageName: row.package_name || row.title || '',
        attendance: 'present',
        stars: 0,
        missionCount: allMissions.length,
        missionsDone: earned.length,
        missions: allMissions,
        photos,
        photoLimit: PHOTO_LIMIT,
        locked: false,
        badges: earned.map((a) => ({ code: a.code, name: a.badgeName || a.name, color: a.color || null })),
        status: null,
        activityRecap: '',
        highlights: [],
        recommendations: [],
        documentation: [],
        managedByKidversa: false,
      };
    });
  } catch (err) {
    return [];
  }
}

// Semua sampul Eduventure Journey Digital Kidversa berwarna ungu.
const COVER_TONES = ['plum'];
const MAX_PHOTO_CHARS = 450000;

function setPhoto(childId, dataUrl) {
  const img = String(dataUrl || '').trim();
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
    const err = new Error('Foto harus berupa gambar JPG, PNG, atau WEBP.');
    err.statusCode = 400;
    throw err;
  }
  if (img.length > MAX_PHOTO_CHARS) {
    const err = new Error('Ukuran foto terlalu besar. Gunakan foto yang lebih kecil.');
    err.statusCode = 400;
    throw err;
  }
  getDatabase().prepare('UPDATE portal_children SET passport_photo = ?, passport_photo_at = ? WHERE id = ?')
    .run(img, new Date().toISOString(), childId);
}

function removePhoto(childId) {
  getDatabase().prepare('UPDATE portal_children SET passport_photo = NULL, passport_photo_at = NULL WHERE id = ?').run(childId);
}

// Penilaian lama (skala 0-3) dibaca sebagai bintang 1-5.
const LEGACY_SCORE_TO_STARS = { 0: 1, 1: 2, 2: 4, 3: 5 };
const STAR_LABEL = { 1: 'Mulai Mengenal', 2: 'Mulai Berkembang', 3: 'Berkembang Sesuai Harapan', 4: 'Berkembang Baik', 5: 'Sangat Baik' };

function visitMissions(db, visitId, programId, childId = null) {
  try {
    require('../models/school-visit.model').ensureRubricSchema(); // eslint-disable-line global-require
    return db.prepare(`
      SELECT i.id, i.code, i.name, i.badge_name, i.badge_color, i.badge_image, i.updated_at, a.stars, a.score, a.scale, a.note,
             COALESCE(cl.stars, cs.stars) AS child_stars, cl.id AS level_id
      FROM portal_school_visit_indicators i
      LEFT JOIN portal_school_visit_assessments a ON a.indicator_id = i.id AND a.visit_id = ?
      LEFT JOIN portal_school_visit_child_stars cs ON cs.indicator_id = i.id AND cs.visit_id = ? AND cs.child_id = ?
      LEFT JOIN portal_school_visit_child_levels cl ON cl.indicator_id = i.id AND cl.visit_id = ? AND cl.child_id = ?
      WHERE (i.active = 1 OR a.id IS NOT NULL OR cs.id IS NOT NULL OR cl.id IS NOT NULL) AND (i.program_id IS NULL OR i.program_id = ?)
      ORDER BY CASE WHEN i.program_id = ? THEN 0 ELSE 1 END, i.order_num, i.id
    `).all(visitId, visitId, childId || -1, visitId, childId || -1, programId || -1, programId || -1).map((row) => {
      const scale = getStarLabels(db);
      const badgeUrl = row.badge_image ? `/api/v1/school-visit/indicators/${row.id}/badge?v=${encodeURIComponent(row.updated_at || '')}` : null;
      if (row.child_stars || row.level_id) {
        const cs = Number(row.child_stars) || 0;
        return {
          id: row.id, code: row.code, name: row.name, badgeName: row.badge_name || row.name, badgeUrl,
          color: row.badge_color || '#4E1D69', stars: cs,
          starLabel: cs ? (scale[Math.round(cs)] || STAR_LABEL[Math.round(cs)]) : 'Belum muncul', best: cs === 5, note: row.note || '',
        };
      }
      let stars = parseInt(row.stars, 10);
      if (!(stars >= 1 && stars <= 5)) {
        stars = row.score === null || row.score === undefined ? 0 : (LEGACY_SCORE_TO_STARS[row.score] || 1);
      }
      const def = DEFAULT_SCHOOL_VISIT_INDICATORS.find((d) => d.code === row.code) || {};
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        badgeName: row.badge_name || def.badgeName || row.name,
        badgeUrl,
        color: row.badge_color || def.badgeColor || '#4E1D69',
        stars,
        starLabel: stars ? (row.stars ? (row.scale || STAR_LABEL[stars]) : STAR_LABEL[stars]) : 'Belum dinilai',
        best: stars === 5,
        note: row.note || '',
      };
    });
  } catch (err) {
    return [];
  }
}

/** Arti bintang dari pengaturan Admin (fallback ke bawaan). */
function getStarLabels(db) {
  try {
    const row = db.prepare("SELECT value FROM portal_school_visit_meta WHERE key = 'star_scale'").get();
    const list = row ? JSON.parse(row.value) : [];
    const out = { ...STAR_LABEL };
    (Array.isArray(list) ? list : []).forEach((l, i) => { if (l && l.label) out[l.stars || i + 1] = l.label; });
    return out;
  } catch (err) {
    return { ...STAR_LABEL };
  }
}

function visitPhotos(db, visitId, childId) {
  try {
    return photoTags.visitPhotoRows(db, visitId, childId).map((row) => ({
      id: row.id,
      url: `/api/v1/school-visit/photos/${row.id}/${row.access_key}`,
      caption: row.caption || '',
      createdAt: row.created_at,
    }));
  } catch (err) {
    return [];
  }
}

/**
 * Tiket wisata terpadu (portal_tickets + portal_ticket_participants) milik anak
 * lewat `child_id` (dibeli lewat akun Keluarga / Orang Tua).
 */
function familyUnifiedTicketTrips(db, childId, { withPhotos = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const rows = db.prepare(`
      SELECT p.id AS participant_id, p.qr_token, p.checked_in_at, p.checked_in_by,
             t.id AS ticket_id, t.ticket_code, t.venue_id, t.package_id, t.package_name, t.visit_date, t.status, t.title,
             t.buyer_type, t.parent_id,
             v.name AS venue_name, v.code AS v_code, v.city AS v_city, v.province AS v_province, v.kind AS v_kind,
             (v.stamp_image IS NOT NULL) AS v_has_stamp, v.stamp_image_at AS v_stamp_at
      FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      JOIN portal_venues v ON v.id = t.venue_id
      WHERE p.child_id = ?
        AND (t.status = 'visited' OR p.checked_in_at IS NOT NULL OR (t.status = 'paid' AND t.visit_date < ?)
             OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id)
             OR EXISTS (SELECT 1 FROM portal_photo_tags g WHERE g.photo_type = 'ticket' AND g.child_key = 'p' || p.id))
      ORDER BY t.visit_date ASC, t.id ASC
    `).all(childId, today);

    return rows.map((row) => {
      const doneIds = new Set();
      try {
        db.prepare('SELECT indicator_id FROM portal_ticket_participant_stamps WHERE participant_id = ?')
          .all(row.participant_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
      } catch (e) { /* abaikan */ }
      if (doneIds.size === 0) {
        try {
          db.prepare('SELECT indicator_id FROM portal_ticket_mission_stamps WHERE ticket_id = ?')
            .all(row.ticket_id).forEach((s) => doneIds.add(Number(s.indicator_id)));
        } catch (e) { /* abaikan */ }
      }
      const allMissions = venueMissions(db, row.venue_id).map((m) => ({
        ...m,
        done: doneIds.has(Number(m.id)),
      }));
      const earned = allMissions.filter((m) => m.done);
      let photos = [];
      if (withPhotos && row.qr_token) {
        try {
          photos = photoTags.ticketPhotoRows(db, row.ticket_id, row.participant_id).map((ph) => `/api/v1/public/journey/${encodeURIComponent(row.qr_token)}/photos/${ph.id}`);
        } catch (e) { photos = []; }
      }
      const isFamilyOrder = row.buyer_type === 'family' || Boolean(row.parent_id);
      // Anak yang sudah diberi badge pasti hadir, walau tiketnya tidak discan.
      const rated = Boolean(db.prepare('SELECT 1 FROM portal_ticket_participant_stamps WHERE participant_id = ?').get(row.participant_id));
      return {
        type: 'wisata',
        source: isFamilyOrder ? 'keluarga' : 'user_guru',
        sourceLabel: isFamilyOrder ? 'Kunjungan Keluarga' : 'Kunjungan User / Guru / Sekolah',
        key: `tk${row.participant_id}`,
        venueKey: String(row.v_code || row.venue_name || '').toUpperCase(),
        venueId: row.venue_id,
        packageId: row.package_id || null,
        bookingId: null,
        orderId: row.ticket_id,
        stampCode: `${row.v_code || 'VW'}-T${String(row.ticket_id).padStart(4, '0')}`,
        stampColor: colorFor(row.v_code || row.venue_name),
        stampUrl: stampUrlFor(row.v_code, row.v_has_stamp, row.v_stamp_at),
        venueName: row.venue_name || 'Destinasi wisata',
        venueKind: row.v_kind || 'Wisata edukasi',
        city: row.v_city || '',
        province: row.v_province || '',
        visitDate: row.visit_date,
        packageName: row.package_name || row.title || '',
        attendance: 'present',
        arrived: Boolean(row.checked_in_at) || rated,
        stars: 0,
        missionCount: allMissions.length,
        missionsDone: earned.length,
        missions: allMissions,
        photos,
        photoLimit: PHOTO_LIMIT,
        locked: false,
        badges: earned.map((a) => ({ code: a.code, name: a.badgeName || a.name, color: a.color || null })),
        status: null,
        activityRecap: '',
        highlights: [],
        recommendations: [],
        documentation: [],
        managedByKidversa: false,
      };
    });
  } catch (err) {
    return [];
  }
}

/**
 * School Visit yang diikuti anak: yang sudah selesai, atau yang sedang berjalan
 * dan anaknya sudah mendapat badge. Setiap misi dinilai
 * bintang 1-5; total bintang = jumlah bintang semua misi. Foto photobooth
 * hanya disertakan untuk orang tua (bukan tampilan publik QR).
 */
function schoolVisitsFor(db, childId, { withPhotos = true } = {}) {
  try {
    return db.prepare(`
      SELECT sv.id, sv.status, sv.program_id, sv.request_code, COALESCE(sv.scheduled_date, sv.preferred_date) AS visit_date,
             p.title AS program_title, p.code AS program_code, sv.school_name,
             f.name AS guide_name
      FROM portal_school_visits sv
      JOIN json_each(sv.child_ids) je
      LEFT JOIN portal_school_visit_programs p ON p.id = sv.program_id
      LEFT JOIN portal_teachers f ON f.id = sv.assigned_teacher_id
      WHERE CAST(je.value AS INTEGER) = ?
        AND (sv.status = 'completed' OR (sv.status = 'approved' AND EXISTS (
          SELECT 1 FROM portal_school_visit_child_stars cs WHERE cs.visit_id = sv.id AND cs.child_id = ?
          UNION ALL SELECT 1 FROM portal_school_visit_child_levels cl WHERE cl.visit_id = sv.id AND cl.child_id = ?))
          OR (sv.status = 'approved' AND EXISTS (
          SELECT 1 FROM portal_photo_tags g WHERE g.photo_type = 'school_visit' AND g.child_key = 'c' || ?
            AND g.photo_id IN (SELECT id FROM portal_school_visit_photos WHERE visit_id = sv.id))))
      ORDER BY visit_date ASC
    `).all(childId, childId, childId, childId).map((row, i) => {
      const completed = row.status === 'completed';
      let missions = visitMissions(db, row.id, row.program_id, childId);
      // Sebelum selesai, hanya badge milik anak ini yang dihitung.
      if (!completed) {
        const own = new Set(db.prepare(`SELECT indicator_id FROM portal_school_visit_child_stars WHERE visit_id = ? AND child_id = ?
          UNION SELECT indicator_id FROM portal_school_visit_child_levels WHERE visit_id = ? AND child_id = ?`)
          .all(row.id, childId, row.id, childId).map((s) => Number(s.indicator_id)));
        missions = missions.map((m) => (own.has(Number(m.id)) ? m : { ...m, stars: 0, best: false, starLabel: 'Belum dinilai', note: '' }));
      }
      const rated = missions.filter((m) => m.stars > 0);
      const stars = rated.reduce((sum, m) => sum + m.stars, 0);
      return {
        type: 'school_visit',
        key: `sv${row.id}`,
        no: i + 1,
        title: row.program_title || 'Kidversa School Visit',
        programCode: row.program_code || '',
        organizer: 'Kidversa',
        schoolName: row.school_name || '',
        guideName: row.guide_name || '',
        visitDate: row.visit_date,
        stampColor: colorFor(row.program_code || row.program_title),
        stars,
        maxStars: missions.length * 5,
        missions: missions.length,
        missionList: missions,
        bestBadges: missions.filter((m) => m.best).map((m) => m.badgeName),
        photos: withPhotos ? visitPhotos(db, row.id, childId) : [],
        hasErapor: completed,
      };
    });
  } catch (err) {
    return [];
  }
}

/** Token acak untuk tautan publik Eduventure Journey Digital (QR di Adventure Card). */
function ensureToken(childId) {
  const db = getDatabase();
  const row = db.prepare('SELECT passport_token FROM portal_children WHERE id = ?').get(childId);
  if (!row) return null;
  if (row.passport_token) return row.passport_token;
  const token = crypto.randomBytes(12).toString('base64url');
  db.prepare('UPDATE portal_children SET passport_token = ? WHERE id = ?').run(token, childId);
  return token;
}

/** Token baru: QR lama tidak berlaku lagi. */
function resetToken(childId) {
  const token = crypto.randomBytes(12).toString('base64url');
  getDatabase().prepare('UPDATE portal_children SET passport_token = ? WHERE id = ?').run(token, childId);
  return token;
}

function findChildByToken(token) {
  const clean = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(clean)) return null;
  return getDatabase().prepare('SELECT * FROM portal_children WHERE passport_token = ?').get(clean) || null;
}

function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'Petualang';
  return `${parts[0]} ${parts.slice(1).map((p) => `${p.charAt(0).toUpperCase()}.`).join(' ')}`;
}

/**
 * Data Eduventure Journey Digital. `audience` = 'parent' (lengkap) atau 'public' (nama
 * disingkat, tanpa kelas dan nomor akses).
 */
function passportBook(child, { audience = 'parent' } = {}) {
  const db = getDatabase();
  const teacher = teacherModel.findById(child.teacher_id);
  const familyOwned = childModel.isFamilyOwned(child);
  const bookings = childBookings(db, child.id);
  const completed = bookings.filter((row) => row.status === 'APPROVED' && row.visit_status === 'COMPLETED');
  const schoolTrips = completed
    .map((row, i) => journeyFor(db, row, child, i))
    .filter((j) => j.attendance !== 'absent');
  // Semua perjalanan (sekolah + keluarga + tiket terpadu) urut tanggal; kunjungan ke tempat
  // yang sama dihitung berurutan (kunjungan ke-1, ke-2, dst).
  const all = [
    ...schoolTrips,
    ...familyTripsFor(db, child.id, { withPhotos: audience !== 'public' }),
    ...familyUnifiedTicketTrips(db, child.id, { withPhotos: audience !== 'public' }),
  ]
    .sort((a, b) => String(a.visitDate || '').localeCompare(String(b.visitDate || '')) || a.key.localeCompare(b.key));
  const perVenue = {};
  all.forEach((j) => { perVenue[j.venueKey] = (perVenue[j.venueKey] || 0) + 1; });
  const seen = {};
  const journeys = all.map((j, i) => {
    seen[j.venueKey] = (seen[j.venueKey] || 0) + 1;
    return { ...j, no: i + 1, visitNo: seen[j.venueKey], venueVisits: perVenue[j.venueKey] };
  });
  const destinationMap = new Map();
  journeys.forEach((j) => {
    if (!destinationMap.has(j.venueKey)) {
      destinationMap.set(j.venueKey, { venueName: j.venueName, city: j.city, color: j.stampColor, visits: 0, dates: [], firstKey: j.key });
    }
    const d = destinationMap.get(j.venueKey);
    d.visits += 1;
    d.dates.push(j.visitDate);
  });
  const destinations = Array.from(destinationMap.values());
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = bookings
    .filter((row) => ['APPROVED', 'PENDING'].includes(row.status) && row.visit_status !== 'COMPLETED' && String(row.visit_date || '') >= today)
    .map((row) => ({
      venueName: row.venue_name,
      city: row.v_city || '',
      visitDate: row.visit_date,
      packageName: row.package_name || '',
      confirmed: row.status === 'APPROVED',
    }));
  const schoolVisits = schoolVisitsFor(db, child.id, { withPhotos: audience !== 'public' });
  const lockedJourneys = lockedJourneysFor(db, child, bookings);

  const stars = journeys.reduce((s, j) => s + j.stars, 0) + schoolVisits.reduce((s, v) => s + v.stars, 0);
  const missions = journeys.reduce((s, j) => s + (j.missionCount || 0), 0) + schoolVisits.reduce((s, v) => s + v.missions, 0);
  const visits = journeys.length + schoolVisits.length;
  const rank = rankFor(stars, visits);
  const cities = [...new Set(journeys.map((j) => j.city).filter(Boolean))];
  const isPublic = audience === 'public';
  const photoRow = db.prepare('SELECT passport_photo FROM portal_children WHERE id = ?').get(child.id) || {};
  const photo = !isPublic && photoRow.passport_photo ? photoRow.passport_photo : null;

  return {
    holder: {
      name: isPublic ? shortName(child.name) : child.name,
      firstName: String(child.name || 'Petualang').split(' ')[0],
      className: isPublic || child.class_name === '-' ? null : (child.class_name || null),
      academicYear: isPublic ? null : (child.academic_year || null),
      entryStatus: isPublic ? null : (child.entry_status || 'aktif'),
      history: isPublic ? [] : childModel.enrollmentHistory(child.id),
      schoolName: childModel.schoolNameFor(child, teacher),
      schoolCity: teacher && !familyOwned ? teacher.city || '' : '',
      jenjang: teacher && !familyOwned ? teacher.education_level || '' : '',
      adventureId: `ADV-${String(child.id).padStart(4, '0')}`,
      passportNumber: `KVP${String(child.id).padStart(6, '0')}`,
      issuedAt: journeys[0] ? journeys[0].visitDate : (child.created_at ? String(child.created_at).slice(0, 10) : today),
      rank: rank.current.label,
      rankCode: rank.current.code,
      nextRank: rank.next,
      photo,
      hasPhoto: Boolean(photoRow.passport_photo),
      coverTone: COVER_TONES[Number(child.id) % COVER_TONES.length],
    },
    stats: {
      visits,
      trips: journeys.length,
      schoolTrips: journeys.filter((j) => j.source === 'sekolah').length,
      familyTrips: journeys.filter((j) => j.source === 'keluarga').length,
      repeatVisits: journeys.filter((j) => j.visitNo > 1).length,
      destinations: destinations.length,
      schoolVisits: schoolVisits.length,
      stars,
      missions,
      badges: journeys.reduce((s, j) => s + j.badges.length, 0)
        + schoolVisits.reduce((s, v) => s + v.bestBadges.length, 0),
      schoolPhotos: schoolVisits.reduce((s, v) => s + v.photos.length, 0),
      cities: cities.length,
      cityNames: cities,
    },
    journeys,
    lockedJourneys,
    catalogJourneys: catalogJourneysFor(db, new Set([...journeys, ...lockedJourneys].map((j) => j.venueKey))),
    destinations,
    schoolVisits,
    upcoming,
    audience,
  };
}

/** Rak Eduventure Journey Digital keluarga: semua anak tertaut pada akun orang tua. */
function familyShelf(parentId) {
  const db = getDatabase();
  const links = db.prepare('SELECT child_id FROM portal_parent_children WHERE parent_id = ? ORDER BY linked_at ASC').all(parentId);
  const books = links
    .map((link) => db.prepare('SELECT * FROM portal_children WHERE id = ?').get(link.child_id))
    .filter((child) => child && child.access_code_active)
    .map((child) => ({ childId: child.id, book: passportBook(child, { audience: 'parent' }) }));
  const venues = new Set();
  const cities = new Set();
  let trips = 0;
  let stars = 0;
  books.forEach(({ book }) => {
    book.destinations.forEach((d) => venues.add(d.venueName));
    book.stats.cityNames.forEach((c) => cities.add(c));
    trips += book.stats.trips;
    stars += book.stats.stars;
  });
  return {
    children: books.map(({ childId, book }) => ({
      childId,
      holder: book.holder,
      stats: book.stats,
      lastTrip: book.journeys.length ? book.journeys[book.journeys.length - 1] : null,
    })),
    totals: { children: books.length, trips, destinations: venues.size, cities: cities.size, stars },
  };
}

module.exports = {
  passportBook,
  familyShelf,
  setPhoto,
  removePhoto,
  ensureToken,
  resetToken,
  findChildByToken,
  rankFor,
};
