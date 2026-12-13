/**
 * Foto photobooth yang diberi nama anak (portal_photo_tags).
 *
 * Foto bertanda hanya tampil di lembar anak yang ditandai. Foto tanpa tanda
 * (foto lama) tetap tampil untuk semua peserta kunjungan itu.
 *
 * photo_type: 'ticket' | 'school_visit'
 * child_key : 'p<id peserta tiket>' | 'c<id anak>'
 */

const visibleSql = (type) => `(
  NOT EXISTS (SELECT 1 FROM portal_photo_tags g WHERE g.photo_type = '${type}' AND g.photo_id = ph.id)
  OR EXISTS (SELECT 1 FROM portal_photo_tags g WHERE g.photo_type = '${type}' AND g.photo_id = ph.id AND g.child_key = ?)
)`;

function ticketPhotoRows(db, ticketId, participantId) {
  return db.prepare(`
    SELECT ph.id, ph.created_at FROM portal_ticket_photos ph
    WHERE ph.ticket_id = ? AND ${visibleSql('ticket')}
    ORDER BY ph.created_at ASC, ph.id ASC
  `).all(ticketId, `p${participantId}`);
}

function visitPhotoRows(db, visitId, childId) {
  return db.prepare(`
    SELECT ph.id, ph.access_key, ph.caption, ph.created_at FROM portal_school_visit_photos ph
    WHERE ph.visit_id = ? AND ${visibleSql('school_visit')}
    ORDER BY ph.created_at ASC, ph.id ASC
  `).all(visitId, `c${childId}`);
}

/** Benar bila foto tiket boleh dilihat salah satu peserta ini. */
function ticketPhotoVisibleTo(db, photoId, participantIds) {
  const keys = db.prepare("SELECT child_key FROM portal_photo_tags WHERE photo_type = 'ticket' AND photo_id = ?")
    .all(photoId).map((r) => r.child_key);
  return !keys.length || participantIds.some((id) => keys.includes(`p${id}`));
}

module.exports = { ticketPhotoRows, visitPhotoRows, ticketPhotoVisibleTo };
