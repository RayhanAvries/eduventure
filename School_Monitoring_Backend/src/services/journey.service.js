const crypto = require('crypto');
const photoTags = require('../utils/photo-tags');
const config = require('../config');
const { getDatabase } = require('../models/database');
const venueModel = require('../models/venue.model');

/**
 * JourneyService - Lembar Eduventure Journey Digital.
 *
 * Buku perjalanan (pengganti Paspor -> Eduventure Journey Digital). Setiap halaman = satu
 * wisata + program yang diikuti:
 *
 *   1. Surat Izin Petualang (SIP) Digital
 *      Diterbitkan per peserta per program saat tiket dipesan. Memuat wisata,
 *      program, jadwal, aturan petualangan, dan CAP PROGRAM. Setiap program
 *      punya warna cap dan daftar misi sendiri.
 *   2. Badge Eduventure Digital
 *      Setiap misi punya badge (gambar PNG dari wisata atau badge bawaan).
 *      Fasilitator (guru pendamping wisata) menstempel badge misi ke lembar
 *      peserta. Bila semua misi program selesai, BADGE WISATA diraih.
 *   3. Lembar Eduventure Journey
 *      Kumpulan SIP + badge dari semua wisata. Program yang lengkap (memuat
 *      semua misi wisata) membuat halaman wisata itu terisi penuh.
 *
 * Sumber lembar:
 *   - akun User  : pemegang tiket (dikelompokkan per nama peserta)
 *   - publik     : dari kode e-tiket (QR) satu peserta
 *   - orang tua  : anak (kunjungan sekolah + wisata keluarga), lihat toChildBook
 */

const PALETTE = ['#5B2A86', '#0F766E', '#B45309', '#1D4ED8', '#BE185D', '#15803D', '#7C3AED', '#C2410C'];

const DEFAULT_RULES = [
  'Datang 15 menit sebelum sesi dan tunjukkan e-tiket.',
  'Ikuti arahan fasilitator di setiap pos misi.',
  'Selesaikan misi untuk mendapat badge di lembar ini.',
  'Jaga keselamatan, kebersihan, dan saling membantu.',
];

const EXPLORE_LIMIT = 12;

function colorFor(seed) {
  const n = String(seed || '').split('').reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 100003, 7);
  return PALETTE[n % PALETTE.length];
}

function hex(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toUpperCase() : fallback;
}

function stampVersion(value) {
  return String(value || '').replace(/[^0-9]/g, '').slice(0, 14);
}

function normName(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
}

function holderKeyOf(name) {
  return normName(name).replace(/\s+/g, '-').slice(0, 60) || 'peserta';
}

/** Cache per permintaan: misi & program tiap wisata dibaca sekali. */
function makeCtx(db = getDatabase()) {
  return { db, venues: new Map() };
}

function venueRow(ctx, venueId) {
  if (!ctx.venues.has(venueId)) {
    const row = venueModel.findVenueById(venueId);
    ctx.venues.set(venueId, row ? { row, info: null } : null);
  }
  return ctx.venues.get(venueId);
}

function missionList(ctx, venue) {
  let rows = [];
  try {
    rows = ctx.db.prepare(`
      SELECT id, code, name, description, stage, badge_name, badge_color, badge_image, updated_at
      FROM portal_raport_indicators WHERE venue_id = ? AND status = 'active'
      ORDER BY sort_order ASC, id ASC
    `).all(venue.id);
  } catch (err) {
    rows = [];
  }
  return rows.map((m, i) => ({
    id: m.id,
    code: m.code,
    name: m.name,
    description: m.description || '',
    stage: m.stage || '',
    badgeName: m.badge_name || m.name,
    color: hex(m.badge_color, PALETTE[i % PALETTE.length]),
    badgeUrl: m.badge_image
      ? `/api/v1/public/venues/${encodeURIComponent(venue.code)}/missions/${m.id}/badge?v=${stampVersion(m.updated_at)}`
      : null,
  }));
}

/** Program = paket wisata aktif. Misi kosong berarti semua misi wisata. */
function programView(pkg, missions, venue) {
  const byId = new Map(missions.map((m) => [Number(m.id), m]));
  const chosen = (pkg.missionIds || []).length
    ? pkg.missionIds.map((id) => byId.get(Number(id))).filter(Boolean)
    : missions.slice();
  const stampColor = hex(pkg.stampColor, colorFor(`${venue.code}-${pkg.code}`));
  return {
    id: pkg.id,
    code: pkg.code,
    name: pkg.name,
    description: pkg.description || '',
    durationMinutes: pkg.durationMinutes || null,
    posts: pkg.posts || [],
    missionIds: chosen.map((m) => m.id),
    missions: chosen,
    missionCount: chosen.length,
    totalMissions: missions.length,
    complete: missions.length > 0 && chosen.length === missions.length,
    stampColor,
    badgeName: pkg.badgeName || `Badge Wisata · ${String(pkg.name).replace(/^paket\s+/i, '')}`,
    badgeColor: hex(pkg.badgeColor, stampColor),
    sipRules: (pkg.sipRules || []).length ? pkg.sipRules : DEFAULT_RULES,
    audience: pkg.audience,
    availableDays: pkg.availableDays || [],
    availableDaysLabel: pkg.availableDaysLabel || 'Setiap hari buka',
  };
}

/** Tiket satuan: hanya cap kunjungan, misi berbadge ada di program. */
function freeProgram(venue) {
  const color = colorFor(`${venue.code}-MANDIRI`);
  return {
    id: null,
    code: 'MANDIRI',
    name: 'Jelajah Mandiri',
    description: 'Tiket satuan tanpa program. Cap kunjungan tetap tercetak; badge misi tersedia di program wisata.',
    durationMinutes: null,
    posts: [],
    missionIds: [],
    missions: [],
    missionCount: 0,
    totalMissions: 0,
    complete: false,
    stampColor: color,
    badgeName: '',
    badgeColor: color,
    sipRules: DEFAULT_RULES,
    free: true,
  };
}

/** Info wisata + katalog program (dipakai halaman pesan tiket & lembar). */
function venueInfo(ctx, venueId) {
  const holder = venueRow(ctx, venueId);
  if (!holder) return null;
  if (holder.info) return holder.info;
  const row = holder.row;
  const missions = missionList(ctx, row);
  let packages = [];
  try {
    packages = venueModel.listPackages(row.id, { activeOnly: true });
  } catch (err) {
    packages = [];
  }
  const programs = packages.map((p) => programView(p, missions, row));
  const free = freeProgram(row);
  free.totalMissions = missions.length;
  holder.info = {
    id: row.id,
    key: String(row.code || row.name || '').toUpperCase(),
    code: row.code,
    name: row.name,
    kind: row.kind || 'Wisata edukasi',
    city: row.city || '',
    province: row.province || '',
    address: row.address || '',
    color: colorFor(row.code || row.name),
    stampUrl: venueModel.stampUrl(row),
    coverUrl: venueModel.coverUrl(row),
    sipCard: venueModel.sipCard(row),
    missions,
    programs,
    freeProgram: free,
    hasCompleteProgram: programs.some((p) => p.complete),
  };
  return holder.info;
}

function programById(info, programId) {
  if (!info) return null;
  return info.programs.find((p) => Number(p.id) === Number(programId)) || null;
}

/**
 * Daftar badge misi satu halaman: misi program dulu, lalu misi wisata lain
 * (tampil samar sebagai "ada di program lain").
 */
function missionSlots(info, program, doneMap) {
  const inProgram = new Set(program.missionIds.map(Number));
  const list = info.missions.map((m) => {
    const d = doneMap.get(Number(m.id)) || null;
    return {
      ...m,
      inProgram: inProgram.has(Number(m.id)),
      done: Boolean(d),
      stampedAt: d ? d.at : null,
      stampedBy: d ? d.by || '' : '',
    };
  });
  return [...list.filter((m) => m.inProgram), ...list.filter((m) => !m.inProgram)];
}

function finishEntry(entry) {
  const own = entry.missions.filter((m) => m.inProgram);
  const done = own.filter((m) => m.done);
  // Selesai hanya bila SEMUA badge di lembar ini sudah didapat.
  const all = entry.missions;
  const allDone = all.filter((m) => m.done);
  const earned = all.length > 0 && allDone.length === all.length && entry.capStamped;
  const lastAt = allDone.map((m) => m.stampedAt).filter(Boolean).sort().pop() || null;
  return {
    ...entry,
    missionsTotal: own.length,
    missionsDone: done.length,
    extraDone: entry.missions.filter((m) => !m.inProgram && m.done).length,
    badgeEarned: earned,
    badgeAt: earned ? lastAt : null,
    progress: all.length ? Math.round((allDone.length / all.length) * 100) : (entry.capStamped ? 100 : 0),
  };
}

// ======================================================================
// TIKET (akun User)
// ======================================================================
const TICKET_STATE = {
  pending_payment: ['menunggu', 'Menunggu pembayaran'],
  waiting_verification: ['menunggu', 'Menunggu verifikasi'],
  rejected: ['menunggu', 'Pembayaran ditolak'],
  paid: ['siap', 'Siap berpetualang'],
  visited: ['aktif', 'Sedang / sudah berpetualang'],
};

function participantStamps(db, participantId, ticketId) {
  const map = new Map();
  try {
    db.prepare('SELECT indicator_id, stamped_by, stamped_at FROM portal_ticket_participant_stamps WHERE participant_id = ?')
      .all(participantId).forEach((s) => map.set(Number(s.indicator_id), { at: s.stamped_at, by: s.stamped_by }));
  } catch (err) { /* tabel lama */ }
  // Cap lama per pesanan (sebelum cap per peserta) tetap dihitung.
  try {
    db.prepare('SELECT indicator_id, stamped_by, stamped_at FROM portal_ticket_mission_stamps WHERE ticket_id = ?')
      .all(ticketId).forEach((s) => {
        if (!map.has(Number(s.indicator_id))) map.set(Number(s.indicator_id), { at: s.stamped_at, by: s.stamped_by });
      });
  } catch (err) { /* abaikan */ }
  return map;
}

/** Program yang dipegang satu peserta tiket. */
function programForParticipant(info, ticket, participant) {
  // Peserta paket, atau tiket satuan pada sesi khusus program, ikut program itu.
  if (ticket.package_id && (participant.in_package || !Number(ticket.package_qty))) {
    const p = programById(info, ticket.package_id);
    if (p) return p;
    // Paket sudah nonaktif: tampilkan dari data paket apa adanya.
    try {
      const raw = venueModel.findPackage(ticket.package_id, ticket.venue_id);
      if (raw) return programView(venueModel.shapePackage(raw), info.missions, { code: info.code });
    } catch (err) { /* abaikan */ }
  }
  return info.freeProgram;
}

/**
 * Foto photobooth tiket (16:9, landscape). URL disesuaikan dengan pembaca:
 * pemilik akun, pengelola wisata, atau publik (lewat kode e-tiket).
 */
function ticketPhotos(ctx, ticket, participant, audience) {
  let rows = [];
  try {
    rows = photoTags.ticketPhotoRows(ctx.db, ticket.id, participant.id);
  } catch (err) {
    rows = [];
  }
  const base = audience === 'venue' ? '/api/v1/venue/tickets/photos/'
    : audience === 'public' && ctx.publicToken ? `/api/v1/public/journey/${ctx.publicToken}/photos/`
      : audience === 'owner' ? '/api/v1/tickets/photos/' : null;
  if (!base) return [];
  return rows.map((p) => ({ id: `tp${p.id}`, url: `${base}${p.id}`, takenAt: p.created_at, landscape: true }));
}

function venueVisitCountForParticipant(db, ticket, participant) {
  try {
    if (participant.child_id) {
      return Number(db.prepare(`
        SELECT COUNT(*) AS n FROM portal_ticket_participants p
        JOIN portal_tickets t ON t.id = p.ticket_id
        WHERE p.child_id = ? AND t.venue_id = ? AND (p.checked_in_at IS NOT NULL OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id)) AND t.status != 'cancelled'
      `).get(participant.child_id, ticket.venue_id).n) || 0;
    }
    return Number(db.prepare(`
      SELECT COUNT(*) AS n FROM portal_ticket_participants p
      JOIN portal_tickets t ON t.id = p.ticket_id
      WHERE t.teacher_id = ? AND LOWER(TRIM(p.full_name)) = LOWER(TRIM(?))
        AND t.venue_id = ? AND (p.checked_in_at IS NOT NULL OR EXISTS (SELECT 1 FROM portal_ticket_participant_stamps s WHERE s.participant_id = p.id)) AND t.status != 'cancelled'
    `).get(ticket.teacher_id, participant.full_name, ticket.venue_id).n) || 0;
  } catch (err) {
    return participant.checked_in_at ? 1 : 0;
  }
}

function ticketEntry(ctx, ticket, participant, { audience = 'owner' } = {}) {
  const info = venueInfo(ctx, ticket.venue_id);
  if (!info) return null;
  const program = programForParticipant(info, ticket, participant);
  const stamps = participantStamps(ctx.db, participant.id, ticket.id);
  const [state, stateLabel] = TICKET_STATE[ticket.status] || ['menunggu', ticket.status];
  const rated = Boolean(ctx.db.prepare('SELECT 1 FROM portal_ticket_participant_stamps WHERE participant_id = ?').get(participant.id));
  const capStamped = Boolean(participant.checked_in_at) || rated;
  const venueVisitCount = venueVisitCountForParticipant(ctx.db, ticket, participant);
  const no = Number(participant.sort_order || 0) + 1;
  return finishEntry({
    key: `t${participant.id}`,
    participantId: participant.id,
    source: 'tiket',
    sourceLabel: 'Tiket wisata',
    sipNo: `SIP/${ticket.ticket_code}/${String(no).padStart(2, '0')}`,
    ticketCode: audience === 'owner' || audience === 'venue' ? ticket.ticket_code : null,
    eticketToken: audience === 'owner' ? participant.qr_token : null,
    venueKey: info.key,
    venueCode: info.code,
    venueName: info.name,
    city: info.city,
    programId: program.id,
    programCode: program.code,
    programName: program.name,
    programDescription: program.description,
    programComplete: program.complete,
    programFree: Boolean(program.free),
    programPosts: program.posts,
    stampColor: program.stampColor,
    badgeName: program.badgeName,
    badgeColor: program.badgeColor,
    sipRules: program.sipRules,
    visitDate: ticket.visit_date,
    startTime: ticket.start_time || '',
    endTime: ticket.end_time || '',
    holderName: participant.full_name,
    holderAge: participant.age,
    ticketTypeName: participant.ticket_type_name || 'Tiket',
    state: capStamped ? 'aktif' : state,
    stateLabel: participant.checked_in_at ? 'Sudah hadir di tempat wisata' : rated ? 'Sudah dinilai' : stateLabel,
    locked: !capStamped,
    capStamped,
    venueVisitCount,
    capAt: participant.checked_in_at || null,
    capBy: participant.checked_in_by || '',
    missions: missionSlots(info, program, stamps),
    photos: ticketPhotos(ctx, ticket, participant, audience),
    photoLimit: 0,
  });
}

function participantRowsForTeacher(db, teacherId) {
  return db.prepare(`
    SELECT p.*, t.id AS t_id FROM portal_ticket_participants p
    JOIN portal_tickets t ON t.id = p.ticket_id
    WHERE t.teacher_id = ? AND t.parent_id IS NULL AND t.status != 'cancelled'
    ORDER BY t.visit_date ASC, t.start_time ASC, p.sort_order ASC, p.id ASC
  `).all(teacherId);
}

/** Satu entri lembar untuk peserta tiket (dipakai panel fasilitator). */
function entryForParticipant(participantId, { audience = 'venue' } = {}) {
  const ctx = makeCtx();
  const p = ctx.db.prepare('SELECT * FROM portal_ticket_participants WHERE id = ?').get(participantId);
  if (!p) return null;
  const ticket = ctx.db.prepare('SELECT * FROM portal_tickets WHERE id = ?').get(p.ticket_id);
  if (!ticket) return null;
  return ticketEntry(ctx, ticket, p, { audience });
}

/** Ringkasan program & misi untuk satu pesanan tiket (detail tiket, fasilitator). */
function entriesForTicket(ticket, { audience = 'owner' } = {}) {
  const ctx = makeCtx();
  return ctx.db.prepare('SELECT * FROM portal_ticket_participants WHERE ticket_id = ? ORDER BY sort_order, id')
    .all(ticket.id)
    .map((p) => ticketEntry(ctx, ticket, p, { audience }))
    .filter(Boolean);
}

// ======================================================================
// SUSUN BUKU
// ======================================================================
function exploreVenues(ctx, takenIds) {
  let rows = [];
  try {
    rows = ctx.db.prepare("SELECT id FROM portal_venues WHERE status = 'active' ORDER BY name COLLATE NOCASE ASC").all();
  } catch (err) {
    rows = [];
  }
  return rows
    .filter((r) => !takenIds.has(Number(r.id)))
    .map((r) => venueInfo(ctx, r.id))
    .filter((v) => v && (v.programs.length || v.missions.length))
    .slice(0, EXPLORE_LIMIT)
    .map((v) => ({
      key: `x${v.id}`,
      venueCode: v.code,
      venueName: v.name,
      kind: v.kind,
      city: v.city,
      color: v.color,
      stampUrl: v.stampUrl,
      coverUrl: v.coverUrl,
      missions: v.missions,
      programs: v.programs,
    }));
}

/**
 * Kelompokkan entri per wisata. Halaman wisata "terisi penuh" bila semua
 * misi wisata sudah terstempel (lewat program lengkap atau beberapa program).
 */
function groupVenues(ctx, entries) {
  const map = new Map();
  entries.forEach((e) => {
    if (!map.has(e.venueKey)) {
      const info = e.venueId ? venueInfo(ctx, e.venueId) : null;
      map.set(e.venueKey, {
        key: e.venueKey,
        venueId: e.venueId || (info && info.id) || null,
        code: e.venueCode,
        name: e.venueName,
        city: e.city,
        kind: info ? info.kind : '',
        color: info ? info.color : colorFor(e.venueKey),
        stampUrl: info ? info.stampUrl : null,
        coverUrl: info ? info.coverUrl : null,
        sipCard: info ? info.sipCard : null,
        address: info ? info.address : '',
        totalMissions: info ? info.missions.length : 0,
        missions: info ? info.missions : [],
        programs: info ? info.programs.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          missionIds: p.missionIds,
          missionCount: p.missionCount,
          totalMissions: p.totalMissions,
          complete: p.complete,
          stampColor: p.stampColor,
          badgeName: p.badgeName,
          badgeColor: p.badgeColor,
          durationMinutes: p.durationMinutes,
        })) : [],
        entries: [],
      });
    }
    map.get(e.venueKey).entries.push(e);
  });
  return [...map.values()].map((v) => {
    const doneIds = new Set();
    const doneMeta = new Map();
    v.entries.forEach((e) => e.missions.forEach((m) => {
      if (m.done) {
        const id = Number(m.id);
        doneIds.add(id);
        const prev = doneMeta.get(id);
        const count = (prev ? prev.count : 0) + 1; // berapa kali misi ini diikuti (x2, x3, ...)
        if (!prev || String(m.stampedAt || '') > String(prev.stampedAt || '')) {
          doneMeta.set(id, { stampedAt: m.stampedAt || e.visitDate || null, stampedBy: m.stampedBy || '', count });
        } else {
          prev.count = count;
        }
      }
    }));
    const visitCount = v.entries.filter((e) => e.capStamped).length;
    v.entries.forEach((e) => { e.venueVisitCount = visitCount; });

    // Gabungkan semua misi/wahana di wisata ini (dari katalog wisata maupun riwayat kunjungan).
    const baseMissions = (v.missions && v.missions.length)
      ? v.missions
      : [...new Map(v.entries.flatMap((e) => e.missions || []).map((m) => [Number(m.id), m])).values()];
    const mergedMissions = baseMissions.map((m) => {
      const hit = doneMeta.get(Number(m.id));
      return {
        ...m,
        done: Boolean(hit),
        stampedAt: hit ? hit.stampedAt : null,
        stampedBy: hit ? hit.stampedBy : '',
        doneCount: hit ? hit.count : 0,
      };
    });

    const dates = [...new Set(v.entries.map((e) => String(e.visitDate || '').slice(0, 10)).filter(Boolean))].sort();
    // Foto photobooth semua kunjungan ke wisata ini (tanpa duplikat antarpeserta).
    const seen = new Set();
    const photos = [];
    v.entries.forEach((e) => (e.photos || []).forEach((ph) => {
      const id = typeof ph === 'string' ? ph : (ph.id || ph.url);
      if (seen.has(id)) return;
      seen.add(id);
      photos.push(typeof ph === 'string'
        ? { id, url: ph, takenAt: e.visitDate, programName: e.programName }
        : { ...ph, takenAt: ph.takenAt || e.visitDate, programName: e.programName });
    }));
    const takenPrograms = new Set(v.entries.filter((e) => e.programId).map((e) => Number(e.programId)));
    return {
      ...v,
      visitCount,
      mergedMissions,
      missionsCollected: doneIds.size,
      collectedIds: [...doneIds],
      full: v.totalMissions > 0 && doneIds.size >= v.totalMissions,
      visited: v.entries.some((e) => e.capStamped),
      firstDate: dates[0] || null,
      lastDate: dates[dates.length - 1] || null,
      visitDates: dates,
      programsTaken: v.programs.filter((p) => takenPrograms.has(Number(p.id))).length,
      programBadges: v.entries.filter((e) => e.badgeEarned).length,
      photos,
    };
  });
}

function statsOf(venues) {
  const entries = venues.flatMap((v) => v.entries);
  return {
    venues: venues.length,
    visitedVenues: venues.filter((v) => v.visited).length,
    fullVenues: venues.filter((v) => v.full).length,
    sip: entries.length,
    caps: entries.filter((e) => e.capStamped).length,
    missionBadges: entries.reduce((s, e) => s + e.missionsDone + (e.extraDone || 0), 0),
    missionSlots: entries.reduce((s, e) => s + e.missionsTotal, 0),
    programBadges: venues.filter((v) => v.full).length, // wisata yang semua badgenya didapat
    completePrograms: entries.filter((e) => e.programComplete).length,
    cities: [...new Set(entries.map((e) => e.city).filter(Boolean))].length,
  };
}

const RANKS = [
  { min: 0, label: 'Calon Penjelajah' },
  { min: 1, label: 'Penjelajah Muda' },
  { min: 4, label: 'Penjelajah Tangguh' },
  { min: 10, label: 'Penjelajah Hebat' },
  { min: 20, label: 'Legenda Eduventure' },
];

function rankOf(badges) {
  let cur = RANKS[0];
  RANKS.forEach((r) => { if (badges >= r.min) cur = r; });
  const next = RANKS[RANKS.indexOf(cur) + 1] || null;
  return { label: cur.label, next: next ? { label: next.label, badgesNeeded: next.min - badges } : null };
}

// ======================================================================
// SEGEL KEASLIAN (QR di Lembar Jejak Petualang)
// ======================================================================
/**
 * Hash HMAC-SHA256 (kunci rahasia server) dari data inti satu halaman wisata.
 * Hash dicatat saat lembar disusun; pemindai QR memeriksanya ke server, jadi
 * hash palsu tidak mungkin dibuat di luar server.
 */
function sealVenue(ctx, holder, v) {
  const progs = v.entries
    .map((e) => `${e.programName}:${e.missions.filter((m) => m.inProgram && m.done).map((m) => m.id).sort((x, y) => x - y).join('.')}:${e.badgeEarned ? 1 : 0}`)
    .sort()
    .join(';');
  const scope = `${holder.journeyNo || holder.name}|${v.key}`;
  const payload = [scope, holder.name, (v.visitDates || []).join(','), progs].join('|');
  const hash = crypto.createHmac('sha256', String(config.portal.sessionSecret)).update(payload).digest('hex');
  const ownTotal = v.entries.reduce((n, e) => n + e.missionsTotal, 0);
  const ownDone = v.entries.reduce((n, e) => n + e.missionsDone, 0);
  let issuedAt = new Date().toISOString();
  try {
    const found = ctx.db.prepare('SELECT issued_at FROM portal_journey_seals WHERE hash = ?').get(hash);
    if (found) {
      issuedAt = found.issued_at;
    } else {
      ctx.db.prepare(`INSERT OR IGNORE INTO portal_journey_seals
        (hash, scope, holder_name, journey_no, venue_name, visit_dates, missions_done, missions_total, program_badges, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(hash, scope, holder.name, holder.journeyNo || '', v.name, (v.visitDates || []).join(','), ownDone, ownTotal, v.entries.filter((e) => e.badgeEarned).length, issuedAt);
    }
  } catch (err) { /* tabel belum ada: segel tetap dikirim, verifikasi akan gagal */ }
  return { hash, issuedAt };
}

/** Periksa hash dari QR. Hanya hash yang pernah diterbitkan server yang sah. */
function verifySeal(hash) {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) return { valid: false, reason: 'format' };
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM portal_journey_seals WHERE hash = ?').get(clean);
  if (!row) return { valid: false, reason: 'unknown' };
  const latest = db.prepare('SELECT hash FROM portal_journey_seals WHERE scope = ? ORDER BY id DESC LIMIT 1').get(row.scope);
  const dates = String(row.visit_dates || '').split(',').filter(Boolean);
  return {
    valid: true,
    current: !latest || latest.hash === clean,
    document: {
      holderFirstName: String(row.holder_name || '').split(/\s+/)[0],
      venueName: row.venue_name,
      visitDates: dates,
      missionsDone: row.missions_done,
      missionsTotal: row.missions_total,
      programBadges: row.program_badges,
      issuedAt: row.issued_at,
      journeyNoMasked: String(row.journey_no || '').replace(/\d(?=\d{2})/g, '*'),
    },
  };
}

function buildBook(ctx, { holder, entries, extra = {} }) {
  const sorted = entries.slice().sort((a, b) => String(a.visitDate || '').localeCompare(String(b.visitDate || ''))
    || String(a.key).localeCompare(String(b.key)));
  sorted.forEach((e, i) => { e.no = i + 1; });
  const venues = groupVenues(ctx, sorted);
  venues.forEach((v) => { v.seal = sealVenue(ctx, holder, v); });
  // School Visit punya rapor sendiri (Rapor Petualangan School Visit), jadi
  // tidak masuk Eduventure Journey dan tidak mendapat Surat Izin Petualang.
  const stats = statsOf(venues);
  const taken = new Set(venues.map((v) => Number(v.venueId)).filter(Boolean));
  const rank = rankOf(stats.missionBadges + stats.programBadges * 2);
  return {
    kind: 'eduventure-journey',
    holder: { ...holder, rank: rank.label, nextRank: rank.next },
    stats,
    venues,
    explore: exploreVenues(ctx, taken),
    schoolVisits: [],
    ...extra,
  };
}

/** Lembar untuk akun User: satu buku per nama peserta tiket. */
function bookForTeacher(teacher, holderKey = '') {
  const ctx = makeCtx();
  const rows = participantRowsForTeacher(ctx.db, teacher.id);
  const groups = new Map();
  rows.forEach((p) => {
    const key = holderKeyOf(p.full_name);
    if (!groups.has(key)) groups.set(key, { key, name: p.full_name, age: p.age, rows: [] });
    groups.get(key).rows.push(p);
  });
  const holders = [...groups.values()].map((g) => ({ key: g.key, name: g.name, age: g.age, sip: g.rows.length }));
  const chosen = groups.get(holderKey) || [...groups.values()][0] || null;
  const tickets = new Map();
  const entries = chosen ? chosen.rows.map((p) => {
    if (!tickets.has(p.ticket_id)) tickets.set(p.ticket_id, ctx.db.prepare('SELECT * FROM portal_tickets WHERE id = ?').get(p.ticket_id));
    const e = ticketEntry(ctx, tickets.get(p.ticket_id), p, { audience: 'owner' });
    if (e) e.venueId = tickets.get(p.ticket_id).venue_id;
    return e;
  }).filter(Boolean) : [];
  const name = chosen ? chosen.name : (teacher.name || 'Penjelajah');
  const first = chosen ? chosen.rows[0] : null;
  const book = buildBook(ctx, {
    holder: {
      name,
      firstName: String(name).split(/\s+/)[0],
      subtitle: `Peserta Eduventure · dipesan ${teacher.name || 'pengguna Kidversa'}`,
      ageLabel: chosen && chosen.age !== null && chosen.age !== undefined ? `${chosen.age} tahun` : '',
      journeyNo: `LEJ-${String(teacher.id).padStart(4, '0')}-${first ? String(first.id).padStart(5, '0') : '00000'}`,
      issuedAt: entries.length ? entries.map((e) => e.visitDate).sort()[0] : String(teacher.created_at || '').slice(0, 10),
      photo: null,
    },
    entries,
  });
  return {
    holders,
    activeHolder: chosen ? chosen.key : null,
    book,
    shareToken: first ? first.qr_token : null,
  };
}

/** Lembar untuk akun Keluarga: beralih per anak yang tertaut (bisa >1 anak). */
function bookForParentAccount(parent, holderKey = '') {
  // eslint-disable-next-line global-require
  const parentAccounts = require('../models/parent-account.model');
  // eslint-disable-next-line global-require
  const passportService = require('./passport.service');
  // eslint-disable-next-line global-require
  const childModel = require('../models/child.model');
  const children = parentAccounts.listChildren(parent.id);
  const holders = children.map((c) => ({
    key: `child-${c.id}`,
    childId: c.id,
    name: c.name,
    age: c.age,
    className: c.className,
    schoolName: c.schoolName,
    sip: 1,
  }));
  const chosen = holders.find((h) => h.key === holderKey || String(h.childId) === String(holderKey)) || holders[0] || null;
  if (!chosen) {
    return {
      holders: [],
      activeHolder: null,
      book: buildBook(makeCtx(), {
        holder: {
          name: parent.name || 'Keluarga Kidversa',
          firstName: String(parent.name || 'Keluarga').split(/\s+/)[0],
          subtitle: 'Tambahkan profil anak di menu Akun & Anak',
          ageLabel: '',
          journeyNo: `KVG-${String(parent.id).padStart(4, '0')}`,
          issuedAt: String(parent.created_at || '').slice(0, 10),
          photo: null,
        },
        entries: [],
      }),
      shareToken: null,
      shareUrlPath: '/orang-tua',
    };
  }
  const child = childModel.findById(chosen.childId);
  const token = passportService.ensureToken(child.id);
  const book = toChildBook(passportService.passportBook(child, { audience: 'parent' }));
  return {
    holders,
    activeHolder: chosen.key,
    book,
    shareToken: null,
    shareUrlPath: `/eduventure-journey/${token}`,
  };
}

/** Lembar publik dari kode e-tiket (QR): semua tiket peserta bernama sama dari pemesan yang sama. */
function bookForToken(token) {
  const ctx = makeCtx();
  const clean = String(token || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (clean.length < 8) return null;
  ctx.publicToken = clean;
  const p = ctx.db.prepare('SELECT * FROM portal_ticket_participants WHERE qr_token = ?').get(clean);
  if (!p) return null;
  const ticket = ctx.db.prepare('SELECT * FROM portal_tickets WHERE id = ?').get(p.ticket_id);
  if (!ticket) return null;
  const key = holderKeyOf(p.full_name);
  const rows = participantRowsForTeacher(ctx.db, ticket.teacher_id).filter((r) => holderKeyOf(r.full_name) === key);
  const tickets = new Map();
  const entries = rows.map((r) => {
    if (!tickets.has(r.ticket_id)) tickets.set(r.ticket_id, ctx.db.prepare('SELECT * FROM portal_tickets WHERE id = ?').get(r.ticket_id));
    const e = ticketEntry(ctx, tickets.get(r.ticket_id), r, { audience: 'public' });
    if (e) e.venueId = tickets.get(r.ticket_id).venue_id;
    return e;
  }).filter(Boolean);
  return buildBook(ctx, {
    holder: {
      name: p.full_name,
      firstName: String(p.full_name).split(/\s+/)[0],
      subtitle: 'Peserta Eduventure Kidversa',
      ageLabel: p.age !== null && p.age !== undefined ? `${p.age} tahun` : '',
      journeyNo: `LEJ-${String(ticket.teacher_id).padStart(4, '0')}-${String(rows[0] ? rows[0].id : p.id).padStart(5, '0')}`,
      issuedAt: entries.length ? entries.map((e) => e.visitDate).sort()[0] : ticket.visit_date,
      photo: null,
    },
    entries,
    extra: { audience: 'public' },
  });
}

/**
 * Foto photobooth untuk lembar publik: hanya foto dari tiket yang memuat
 * peserta bernama sama dari pemesan yang sama dengan kode e-tiket.
 */
function publicPhoto(token, photoId) {
  const db = getDatabase();
  const clean = String(token || '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (clean.length < 8 || !Number.isFinite(Number(photoId))) return null;
  const p = db.prepare('SELECT p.full_name, t.teacher_id FROM portal_ticket_participants p JOIN portal_tickets t ON t.id = p.ticket_id WHERE p.qr_token = ?').get(clean);
  if (!p) return null;
  const row = db.prepare(`
    SELECT ph.image, ph.ticket_id FROM portal_ticket_photos ph
    JOIN portal_tickets t ON t.id = ph.ticket_id
    WHERE ph.id = ? AND t.teacher_id = ? AND t.status != 'cancelled'
  `).get(Number(photoId), p.teacher_id);
  if (!row) return null;
  const key = holderKeyOf(p.full_name);
  const same = db.prepare('SELECT id, full_name FROM portal_ticket_participants WHERE ticket_id = ?').all(row.ticket_id)
    .filter((r) => holderKeyOf(r.full_name) === key);
  return same.length && photoTags.ticketPhotoVisibleTo(db, Number(photoId), same.map((r) => r.id)) ? { image: row.image } : null;
}

/** Katalog program satu wisata untuk halaman pemesanan tiket. */
function programCatalog(venueId) {
  const info = venueInfo(makeCtx(), venueId);
  if (!info) return { missions: [], programs: [], freeProgram: null, hasCompleteProgram: false };
  return {
    missions: info.missions,
    programs: info.programs,
    freeProgram: info.freeProgram,
    hasCompleteProgram: info.hasCompleteProgram,
  };
}

// ======================================================================
// ANAK (Portal Orang Tua & QR Adventure Card)
// ======================================================================
/**
 * Ubah data Eduventure Journey Digital anak (passport.service) menjadi struktur Lembar
 * Eduventure Journey: setiap kunjungan sekolah / wisata keluarga = satu SIP
 * dengan program paketnya; misi selesai dari penilaian fasilitator.
 */
function toChildBook(passport) {
  const ctx = makeCtx();
  const h = passport.holder || {};
  const toEntry = (j) => {
    const info = j.venueId ? venueInfo(ctx, j.venueId) : null;
    let program = info && j.packageId ? programById(info, j.packageId) : null;
    if (!program && info) {
      // Kunjungan tanpa paket: semua misi wisata dinilai fasilitator.
      program = {
        ...info.freeProgram,
        id: null,
        code: 'KUNJUNGAN',
        name: j.packageName || (j.source === 'sekolah' ? 'Kunjungan Sekolah' : 'Wisata Keluarga'),
        missionIds: info.missions.map((m) => m.id),
        missionCount: info.missions.length,
        complete: info.missions.length > 0,
        free: false,
        badgeName: `Tuntas ${info.name}`,
      };
    }
    const doneCodes = new Map();
    (j.missions || []).forEach((m) => { if (m.done) doneCodes.set(String(m.code || m.id), { at: j.visitDate, by: 'Fasilitator wisata' }); });
    const missions = info && program
      ? missionSlots(info, program, new Map(info.missions
        .filter((m) => doneCodes.has(String(m.code)) || doneCodes.has(String(m.id)))
        .map((m) => [Number(m.id), doneCodes.get(String(m.code)) || doneCodes.get(String(m.id))])))
      : (j.missions || []).map((m, i) => ({
        id: m.id || i, code: m.code, name: m.name, badgeName: m.badgeName || m.name, color: m.color || j.stampColor,
        badgeUrl: m.badgeUrl || null, inProgram: true, done: Boolean(m.done), stampedAt: m.done ? j.visitDate : null, stampedBy: '',
      }));
    const locked = Boolean(j.locked);
    // Tiket wisata: kartu SIP baru terbit setelah anak tercatat hadir di lokasi.
    const capStamped = !locked && !j.catalog && j.arrived !== false;
    return finishEntry({
      key: j.key,
      venueId: j.venueId || (info && info.id) || null,
      source: j.source || 'sekolah',
      sourceLabel: j.sourceLabel || 'Kunjungan',
      sipNo: `SIP/${(info && info.code) || 'KV'}/${String(j.bookingId || j.orderId || j.no || 0).padStart(4, '0')}`,
      venueKey: j.venueKey || (info && info.key) || String(j.venueName || '').toUpperCase(),
      venueCode: (info && info.code) || j.venueCode || '',
      venueName: j.venueName,
      city: j.city || '',
      programId: program ? program.id : null,
      programCode: program ? program.code : '',
      programName: program ? program.name : (j.packageName || 'Kunjungan'),
      programDescription: program ? program.description : '',
      programComplete: program ? program.complete : false,
      programFree: Boolean(program && program.free),
      programPosts: program ? program.posts : [],
      stampColor: (program && program.stampColor) || j.stampColor,
      badgeName: (program && program.badgeName) || '',
      badgeColor: (program && program.badgeColor) || j.stampColor,
      sipRules: program ? program.sipRules : DEFAULT_RULES,
      visitDate: j.visitDate,
      startTime: '',
      endTime: '',
      holderName: h.name,
      state: capStamped ? 'aktif' : 'siap',
      stateLabel: capStamped ? 'Cap program sudah terstempel' : (j.sourceLabel || 'Terjadwal'),
      locked: !capStamped,
      capStamped,
      capAt: capStamped ? j.visitDate : null,
      capBy: '',
      missions,
      photos: j.photos || [],
      photoLimit: j.photoLimit || 0,
      activityRecap: j.activityRecap || '',
    });
  };
  const entries = [...(passport.journeys || []), ...(passport.lockedJourneys || [])].map(toEntry);
  return buildBook(ctx, {
    holder: {
      name: h.name,
      firstName: h.firstName,
      subtitle: [h.schoolName, h.className].filter(Boolean).join(' · '),
      ageLabel: '',
      journeyNo: String(h.passportNumber || '').replace(/^KVP/, 'LEJ-'),
      issuedAt: h.issuedAt,
      photo: h.photo || null,
      hasPhoto: Boolean(h.hasPhoto),
      schoolName: h.schoolName || '',
      className: h.className || '',
      academicYear: h.academicYear || '',
      history: h.history || [],
    },
    entries,
    extra: {
      upcoming: passport.upcoming || [],
      audience: passport.audience,
    },
  });
}

module.exports = {
  bookForTeacher,
  bookForParentAccount,
  bookForToken,
  publicPhoto,
  verifySeal,
  entryForParticipant,
  entriesForTicket,
  programCatalog,
  toChildBook,
  holderKeyOf,
  DEFAULT_RULES,
};
