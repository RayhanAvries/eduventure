const archiver = require('archiver');
const { getDatabase } = require('../models/database');

/**
 * Foto photobooth untuk guru kelas: School Visit dan kunjungan wisata.
 *
 * Foto hanya disimpan sekali (tabel foto yang juga dibaca Eduventure Journey).
 * ZIP dibuat saat diunduh dan langsung dialirkan ke guru, tidak disimpan di server.
 *
 * Aturan lihat: foto bertanda hanya untuk guru dari anak yang ditandai; foto tanpa
 * tanda untuk semua guru peserta. Pemesan tiket melihat semua foto tiketnya.
 */

const SOURCES = {
  school_visit: { table: 'portal_school_visit_photos', column: 'visit_id', tag: 'school_visit' },
  ticket: { table: 'portal_ticket_photos', column: 'ticket_id', tag: 'ticket' },
};

const marks = (list) => list.map(() => '?').join(',');

/** Kunjungan yang diikuti anak-anak guru ini, beserta kunci tanda fotonya. */
function visitsOf(db, teacherId) {
  const childIds = db.prepare('SELECT id FROM portal_children WHERE teacher_id = ?').all(teacherId).map((r) => Number(r.id));
  const list = [];

  if (childIds.length) {
    db.prepare(`
      SELECT sv.id, COALESCE(sv.scheduled_date, sv.preferred_date) AS day, p.title AS program, je.value AS child_id
      FROM portal_school_visits sv
      JOIN json_each(sv.child_ids) je
      LEFT JOIN portal_school_visit_programs p ON p.id = sv.program_id
      WHERE sv.status IN ('approved', 'completed') AND CAST(je.value AS INTEGER) IN (${marks(childIds)})
    `).all(...childIds).forEach((row) => {
      let visit = list.find((v) => v.type === 'school_visit' && v.id === row.id);
      if (!visit) {
        visit = { type: 'school_visit', id: row.id, title: row.program || 'School Visit', date: row.day, keys: new Set(), all: false };
        list.push(visit);
      }
      visit.keys.add(`c${Number(row.child_id)}`);
    });
  }

  const byChild = childIds.length ? `OR tp.child_id IN (${marks(childIds)})` : '';
  db.prepare(`
    SELECT t.id, t.visit_date AS day, t.teacher_id, v.name AS venue, tp.id AS participant_id, tp.child_id
    FROM portal_tickets t
    JOIN portal_venues v ON v.id = t.venue_id
    JOIN portal_ticket_participants tp ON tp.ticket_id = t.id
    WHERE t.status IN ('paid', 'visited') AND (t.teacher_id = ? ${byChild})
  `).all(teacherId, ...childIds).forEach((row) => {
    let visit = list.find((v) => v.type === 'ticket' && v.id === row.id);
    if (!visit) {
      visit = { type: 'ticket', id: row.id, title: row.venue, date: row.day, keys: new Set(), all: Number(row.teacher_id) === Number(teacherId) };
      list.push(visit);
    }
    visit.keys.add(`p${row.participant_id}`);
  });

  return list;
}

/** Foto satu kunjungan yang boleh diterima guru (tanpa isi gambar). */
function photosOf(db, visit) {
  const source = SOURCES[visit.type];
  const rows = db.prepare(`SELECT id FROM ${source.table} WHERE ${source.column} = ? ORDER BY created_at, id`).all(visit.id);
  const tags = db.prepare('SELECT child_key, child_name FROM portal_photo_tags WHERE photo_type = ? AND photo_id = ?');
  return rows
    .map((row) => ({ id: row.id, tags: tags.all(source.tag, row.id) }))
    .filter((photo) => visit.all || !photo.tags.length || photo.tags.some((t) => visit.keys.has(t.child_key)));
}

function listFor(teacherId) {
  const db = getDatabase();
  return visitsOf(db, teacherId)
    .map((visit) => ({ type: visit.type, id: visit.id, title: visit.title, date: visit.date, count: photosOf(db, visit).length }))
    .filter((visit) => visit.count > 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

const safeName = (text) => String(text || '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60);

/** Alirkan ZIP ke respons. Mengembalikan false bila guru tidak berhak / belum ada foto. */
async function streamZip(res, teacherId, type, id) {
  const db = getDatabase();
  const visit = visitsOf(db, teacherId).find((v) => v.type === type && v.id === Number(id));
  const photos = visit ? photosOf(db, visit) : [];
  if (!photos.length) return false;

  const filename = `Foto-${safeName(visit.title) || 'Kegiatan'}-${String(visit.date || '').slice(0, 10)}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, '')}"`);
  res.setHeader('Cache-Control', 'no-store');

  // JPEG sudah terkompresi, jadi cukup dibungkus (hemat waktu server).
  const archive = archiver('zip', { store: true });
  archive.on('error', () => res.destroy());
  res.on('close', () => { if (!res.writableFinished) archive.abort(); });
  archive.pipe(res);

  const read = db.prepare(`SELECT image FROM ${SOURCES[type].table} WHERE id = ?`);
  for (let i = 0; i < photos.length; i += 1) {
    if (res.destroyed) return true;
    const row = read.get(photos[i].id);
    const match = row && String(row.image).match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
    if (!match) continue;
    const names = photos[i].tags.filter((t) => visit.all || visit.keys.has(t.child_key)).map((t) => safeName(t.child_name)).join('_');
    // Satu foto diproses dulu sebelum membaca berikutnya, agar memori tetap kecil.
    const added = new Promise((resolve) => { archive.once('entry', resolve); res.once('close', resolve); });
    archive.append(Buffer.from(match[2], 'base64'), {
      name: `${String(i + 1).padStart(3, '0')}${names ? `-${names.slice(0, 80)}` : ''}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`,
    });
    await added;
  }
  await archive.finalize();
  return true;
}

module.exports = { listFor, streamZip };
