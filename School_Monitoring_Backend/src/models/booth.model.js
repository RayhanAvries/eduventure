const crypto = require('crypto');
const { getDatabase } = require('./database');
const venueModel = require('./venue.model');
const facilitatorAssess = require('./facilitator-assess.model');
const validity = require('../utils/cert-validity');

/**
 * Sambungan ke aplikasi Photobooth (folder "photobooth v2").
 *
 * Portal membuat kode sesi untuk satu kunjungan. Photobooth memakai kode itu
 * untuk membaca daftar anak dan mengirim foto beserta nama anak yang dipilih.
 */

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const HOURS = 12;
const MAX_VISIT_BOOTH_PHOTOS = 200;
const DEFAULT_PER_CHILD = 3;
/** Pengaturan photobooth per lokasi: { 'venue:<id>': {frameIds}, school_visit: {enabled, frameIds} }. */
const META_KEY = 'booth_locations_json';
const SCHOOL_VISIT = 'school_visit';

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

class BoothModel {
  get db() {
    return getDatabase();
  }

  settings() {
    const row = this.db.prepare('SELECT value FROM subscription_meta WHERE key = ?').get(META_KEY);
    try { return row ? JSON.parse(row.value) || {} : {}; } catch (err) { return {}; }
  }

  /** Satu pengaturan untuk semua School Visit; tiap wisata punya pengaturan sendiri. */
  location(key) {
    const saved = this.settings()[key] || {};
    const frameIds = Array.isArray(saved.frameIds) ? saved.frameIds : [];
    const maxPerChild = saved.maxPerChild || DEFAULT_PER_CHILD;
    if (key === SCHOOL_VISIT) return { key, enabled: saved.enabled !== false, frameIds, maxPerChild };
    const venue = venueModel.findVenueById(Number(String(key).split(':')[1]));
    if (!venue) throw httpError('Lokasi tidak ditemukan.', 404);
    return { key, enabled: Boolean(venue.has_photobooth), frameIds, maxPerChild, venue };
  }

  requireEnabled(sourceType, row) {
    const loc = this.location(sourceType === 'school_visit' ? SCHOOL_VISIT : `venue:${row.venue_id}`);
    if (!loc.enabled) throw httpError('Photobooth belum diaktifkan Admin Kidversa untuk lokasi ini.', 409);
    return loc;
  }

  /** Daftar "Dipakai di mana saja" untuk Admin Kidversa, lengkap dengan akun fasilitatornya. */
  adminLocations() {
    const facilitators = (where, ...args) => this.db.prepare(`
      SELECT DISTINCT t.name, t.email FROM portal_teacher_trainings tr
      JOIN portal_teachers t ON t.id = tr.teacher_id
      WHERE t.status = 'active' AND ${validity.certActiveSql('tr')} AND ${where}
      ORDER BY t.name
    `).all(...args);
    const sv = this.location(SCHOOL_VISIT);
    return [
      {
        key: SCHOOL_VISIT,
        type: 'school_visit',
        name: 'School Visit',
        detail: 'Satu pengaturan untuk semua sekolah',
        enabled: sv.enabled,
        frameIds: sv.frameIds,
        maxPerChild: sv.maxPerChild,
        facilitators: facilitators("tr.course_type = 'school_visit'"),
      },
      ...venueModel.listVenues({ status: 'active' }).map((v) => {
        const loc = this.location(`venue:${v.id}`);
        return {
          key: loc.key,
          type: 'venue',
          name: v.name,
          detail: v.city || '',
          enabled: loc.enabled,
          frameIds: loc.frameIds,
          maxPerChild: loc.maxPerChild,
          facilitators: facilitators('(tr.venue_id = ? OR tr.placement_venue_id = ?)', v.id, v.id),
        };
      }),
    ];
  }

  saveLocation(key, data = {}) {
    const current = this.location(key);
    const enabled = data.enabled === undefined ? current.enabled : Boolean(data.enabled);
    const frameIds = Array.isArray(data.frameIds)
      ? [...new Set(data.frameIds.map(Number).filter(Number.isInteger))]
      : current.frameIds;
    let { maxPerChild } = current;
    if (data.maxPerChild !== undefined) {
      maxPerChild = parseInt(data.maxPerChild, 10);
      if (!(maxPerChild >= 1 && maxPerChild <= 20)) throw httpError('Batas foto per anak diisi 1 sampai 20.');
    }
    const all = this.settings();
    all[key] = key === SCHOOL_VISIT ? { enabled, frameIds, maxPerChild } : { frameIds, maxPerChild };
    this.db.prepare('INSERT INTO subscription_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(META_KEY, JSON.stringify(all));
    if (key !== SCHOOL_VISIT) {
      this.db.prepare('UPDATE portal_venues SET has_photobooth = ?, updated_at = ? WHERE id = ?')
        .run(enabled ? 1 : 0, new Date().toISOString(), current.venue.id);
    }
    return this.adminLocations();
  }

  devicesTable() {
    this.db.exec('CREATE TABLE IF NOT EXISTS portal_booth_devices (token TEXT PRIMARY KEY, location_key TEXT NOT NULL, created_at TEXT NOT NULL)');
  }

  locationName(loc) {
    return loc.venue ? loc.venue.name : 'School Visit';
  }

  /** Admin Kidversa memasang satu komputer photobooth di satu lokasi (cukup sekali). */
  pairDevice(key) {
    const loc = this.location(key);
    if (!loc.enabled) throw httpError('Aktifkan photobooth di lokasi ini dulu.', 409);
    this.devicesTable();
    const token = crypto.randomBytes(24).toString('hex');
    this.db.prepare('INSERT INTO portal_booth_devices (token, location_key, created_at) VALUES (?, ?, ?)')
      .run(token, loc.key, new Date().toISOString());
    return { token, key: loc.key, name: this.locationName(loc) };
  }

  /**
   * Rombongan yang boleh tampil di komputer ini: hanya lokasinya sendiri.
   * Wisata tidak tercampur dengan wisata lain maupun School Visit.
   */
  deviceHome(token, otherDates = false) {
    this.devicesTable();
    const device = this.db.prepare('SELECT * FROM portal_booth_devices WHERE token = ?').get(String(token || ''));
    if (!device) throw httpError('Komputer ini belum dipasang di lokasi mana pun.', 404);
    const loc = this.location(device.location_key);
    if (!loc.enabled) throw httpError('Photobooth di lokasi ini sedang dimatikan Admin Kidversa.', 409);

    const today = validity.todayLocal();
    const shift = (days) => {
      const d = new Date(`${today}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    const from = otherDates ? shift(-3) : today;
    const to = otherDates ? shift(14) : today;
    const isSv = loc.key === SCHOOL_VISIT;
    const rows = isSv
      ? this.db.prepare(`
          SELECT id, COALESCE(NULLIF(scheduled_date, ''), preferred_date) AS day FROM portal_school_visits
          WHERE status IN ('approved', 'completed') AND COALESCE(NULLIF(scheduled_date, ''), preferred_date) BETWEEN ? AND ?
          ORDER BY day, id`).all(from, to)
      : this.db.prepare(`
          SELECT id, visit_date AS day FROM portal_tickets
          WHERE venue_id = ? AND status IN ('paid', 'visited') AND visit_date BETWEEN ? AND ?
          ORDER BY day, id`).all(loc.venue.id, from, to);

    const sourceType = isSv ? 'school_visit' : 'ticket_visit';
    const visits = rows.map((r) => {
      const { code } = this.createSession(sourceType, r.id, 'Komputer photobooth');
      const row = isSv ? facilitatorAssess.visitRow(r.id) : facilitatorAssess.ticketRow(r.id);
      const data = isSv ? facilitatorAssess.visitData(row) : facilitatorAssess.ticketData(row);
      return {
        code,
        date: r.day,
        isToday: r.day === today,
        group: data.group || data.title,
        title: data.title,
        childCount: data.children.length,
      };
    });
    return { location: this.locationName(loc), visits };
  }

  createSession(sourceType, sourceId, createdBy, webUrl = '') {
    const source = sourceType === 'ticket_visit' ? facilitatorAssess.ticketRow(sourceId) : facilitatorAssess.visitRow(sourceId);
    if (!source) throw httpError('Kunjungan tidak ditemukan.', 404);
    this.requireEnabled(sourceType, source);

    const now = new Date();
    const old = this.db.prepare(
      'SELECT * FROM portal_booth_sessions WHERE source_type = ? AND source_id = ? AND created_by = ? AND expires_at > ? ORDER BY expires_at DESC LIMIT 1'
    ).get(sourceType, sourceId, createdBy, now.toISOString());
    let code = old && old.code;
    let expiresAt = old && old.expires_at;
    if (!code) {
      code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
      expiresAt = new Date(now.getTime() + HOURS * 3600 * 1000).toISOString();
      this.db.prepare('INSERT INTO portal_booth_sessions (code, source_type, source_id, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(code, sourceType, sourceId, createdBy, expiresAt, now.toISOString());
    }
    const web = /^https?:\/\/[^\s/?#]+$/i.test(String(webUrl || '')) ? String(webUrl) : null;
    if (web) this.db.prepare('UPDATE portal_booth_sessions SET web_url = ? WHERE code = ?').run(web, code);
    const data = this.sessionData(code);
    return {
      maxPerChild: data.maxPerChild,
      code,
      expiresAt,
      url: process.env.PHOTOBOOTH_URL || null,
      title: data.title,
      children: data.children.map((c) => ({ key: c.key, name: c.name, photoCount: c.photoCount })),
    };
  }

  findSession(rawCode) {
    const code = String(rawCode || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    const row = code
      ? this.db.prepare('SELECT * FROM portal_booth_sessions WHERE code = ? AND expires_at > ?').get(code, new Date().toISOString())
      : null;
    if (!row) throw httpError('Kode photobooth tidak ditemukan atau sudah kedaluwarsa.', 404);
    return row;
  }

  tagCounts(photoType, photoIds) {
    const counts = new Map();
    if (!photoIds.length) return counts;
    this.db.prepare(
      `SELECT child_key, COUNT(*) AS n FROM portal_photo_tags WHERE photo_type = ? AND photo_id IN (${photoIds.map(() => '?').join(',')}) GROUP BY child_key`
    ).all(photoType, ...photoIds).forEach((r) => counts.set(r.child_key, r.n));
    return counts;
  }

  /** Data kunjungan untuk layar "Siapa yang difoto?". */
  sessionData(rawCode) {
    const session = this.findSession(rawCode);
    const { source_type: type, source_id: id } = session;

    const isTicket = type === 'ticket_visit';
    const row = isTicket ? facilitatorAssess.ticketRow(id) : facilitatorAssess.visitRow(id);
    if (!row || (isTicket ? !['paid', 'visited'].includes(row.status) : !['approved', 'completed'].includes(row.status))) {
      throw httpError('Photobooth untuk kunjungan ini sedang tidak terbuka.', 409);
    }
    const location = this.requireEnabled(type, row);
    const data = isTicket ? facilitatorAssess.ticketData(row) : facilitatorAssess.visitData(row);
    const photoType = isTicket ? 'ticket' : 'school_visit';
    const photoIds = this.db.prepare(isTicket
      ? 'SELECT id FROM portal_ticket_photos WHERE ticket_id = ?'
      : 'SELECT id FROM portal_school_visit_photos WHERE visit_id = ?').all(id).map((p) => p.id);
    const counts = this.tagCounts(photoType, photoIds);
    const venue = isTicket ? venueModel.findVenueById(row.venue_id) : null;
    return {
      code: session.code,
      title: data.title,
      place: data.place,
      date: data.date,
      children: data.children.map((c) => ({
        key: c.key, name: c.name, info: c.info, photoCount: counts.get(c.key) || 0,
      })),
      photoCount: photoIds.length,
      remaining: Math.max(0, MAX_VISIT_BOOTH_PHOTOS - photoIds.length),
      frameVenueCode: venue && venue.photobooth_frame ? venue.code : null,
      frameIds: location.frameIds,
      maxPerChild: location.maxPerChild,
      row,
      session,
    };
  }

  publicSession(code) {
    const { row, session, ...data } = this.sessionData(code);
    return data;
  }

  addPhoto(rawCode, image, childKeys) {
    const data = this.sessionData(rawCode);
    const { source_type: type, source_id: id, created_by: createdBy } = data.session;
    const people = new Map(data.children.map((c) => [c.key, c]));
    const keys = [...new Set((Array.isArray(childKeys) ? childKeys : []).map(String))];
    if (!keys.length) throw httpError('Pilih minimal satu nama anak.');
    if (keys.some((k) => !people.has(k))) throw httpError('Ada anak yang bukan peserta kunjungan ini. Muat ulang daftar nama.', 409);
    const value = String(image || '');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) throw httpError('Foto tidak valid.');
    if (value.length > 2500000) throw httpError('Ukuran foto terlalu besar.');
    if (data.remaining <= 0) throw httpError('Jumlah foto untuk kunjungan ini sudah penuh.', 409);
    const full = keys.map((k) => people.get(k)).filter((c) => c.photoCount >= data.maxPerChild);
    if (full.length) throw httpError(`Foto ${full.map((c) => c.name).join(', ')} sudah mencapai batas ${data.maxPerChild}.`, 409);

    const ts = new Date().toISOString();
    const accessKey = () => crypto.randomBytes(12).toString('hex');
    const photoKey = accessKey();
    let photoId = null;
    this.db.transaction(() => {
      const isTicket = type === 'ticket_visit';
      const inserted = isTicket
        ? this.db.prepare('INSERT INTO portal_ticket_photos (ticket_id, image, created_at) VALUES (?, ?, ?)').run(id, value, ts)
        : this.db.prepare('INSERT INTO portal_school_visit_photos (visit_id, image, access_key, taken_by_name, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(id, value, photoKey, `Photobooth (${createdBy})`, ts);
      photoId = inserted.lastInsertRowid;
      const tag = this.db.prepare('INSERT INTO portal_photo_tags (photo_type, photo_id, child_key, child_name, created_at) VALUES (?, ?, ?, ?, ?)');
      keys.forEach((k) => tag.run(isTicket ? 'ticket' : 'school_visit', inserted.lastInsertRowid, k, people.get(k).name, ts));
    })();
    return {
      names: keys.map((k) => people.get(k).name),
      links: this.scanLinks(data.session, keys, people, photoId, photoKey),
      session: this.publicSession(rawCode),
    };
  }

  /**
   * Tautan untuk QR hasil foto. Tiket wisata membuka Lembar Eduventure tiap anak;
   * School Visit membuka fotonya (lembar publik anak tidak menampilkan foto sekolah).
   */
  scanLinks(session, keys, people, photoId, photoKey) {
    const base = process.env.PORTAL_WEB_URL || session.web_url;
    if (!base) return [];
    if (session.source_type === 'school_visit') {
      return [{ label: 'Foto ini', url: `${base}/api/v1/school-visit/photos/${photoId}/${photoKey}` }];
    }
    const token = this.db.prepare('SELECT qr_token FROM portal_ticket_participants WHERE id = ? AND ticket_id = ?');
    return keys.map((k) => {
      const row = token.get(Number(k.slice(1)), session.source_id);
      return row && row.qr_token ? { label: people.get(k).name, url: `${base}/lembar/${row.qr_token}` } : null;
    }).filter(Boolean);
  }

  /** Cocokkan hasil scan (QR Lembar/Kartu anak atau kode anak) dengan peserta kunjungan ini. */
  scan(rawCode, text) {
    const data = this.sessionData(rawCode);
    const token = String(text || '').trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || '';
    if (token.length < 6) throw httpError('QR tidak dikenali.', 422);
    const upper = token.toUpperCase();
    const isTicket = data.session.source_type === 'ticket_visit';
    const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const child = this.db.prepare('SELECT id, name FROM portal_children WHERE passport_token = ? OR UPPER(access_code) = ?').get(token, upper);
    const participant = this.db.prepare('SELECT id, full_name, child_id, ticket_id FROM portal_ticket_participants WHERE qr_token = ?').get(upper);
    let key = null;
    if (isTicket) {
      const ticketId = data.session.source_id;
      if (participant && participant.ticket_id === ticketId) key = `p${participant.id}`;
      else {
        const childId = child ? child.id : participant && participant.child_id;
        const name = child ? child.name : participant && participant.full_name;
        const rows = this.db.prepare('SELECT id, full_name, child_id FROM portal_ticket_participants WHERE ticket_id = ?').all(ticketId);
        const match = rows.find((r) => childId && r.child_id === childId) || rows.find((r) => name && sameName(r.full_name, name));
        if (match) key = `p${match.id}`;
      }
    } else {
      const childId = child ? child.id : participant && participant.child_id;
      if (childId) key = `c${childId}`;
    }
    const found = key && data.children.find((c) => c.key === key);
    if (!found) throw httpError('Anak ini tidak terdaftar pada kunjungan ini.', 422);
    return { key: found.key, name: found.name, full: found.photoCount >= data.maxPerChild };
  }
}

module.exports = new BoothModel();
