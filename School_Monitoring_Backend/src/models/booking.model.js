const fs = require('fs');
const path = require('path');
const { getDatabase } = require('./database');
const config = require('../config');

/**
 * BookingModel - Pengajuan kunjungan ke venue + dokumen surat.
 *
 * Portal mencatat pengajuannya sendiri (agar guru dapat melihat riwayat tanpa
 * membuka aplikasi venue), dan menyimpan salinan surat yang diunggah.
 * Keputusan persetujuan tetap milik venue (`venue_status`).
 */

const SELECT = `
  id, teacher_id, venue_code, venue_name, venue_local_id, venue_reservation_id, booking_code,
  session_id, session_title, visit_date, start_time, end_time, package_id, package_code, package_name,
  student_count, teacher_count, companion_count, child_ids, teacher_ids, letter_number, pic_name, pic_phone, pic_email,
  notes, status, venue_status, venue_notes, visit_status, facilitator_notes, checked_in_at, completed_at,
  addons_json, addons_total, package_total, management_mode, service_stage,
  last_synced_at, created_at, updated_at
`;

class BookingModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  create(teacherId, data) {
    const timestamp = new Date().toISOString();
    const inserted = this.db.prepare(`
      INSERT INTO booking_requests (
        teacher_id, venue_code, venue_name, venue_local_id, venue_reservation_id, booking_code, session_id, session_title,
        visit_date, start_time, end_time, package_id, package_code, package_name,
        student_count, teacher_count, companion_count, child_ids, teacher_ids, letter_number, pic_name, pic_phone, pic_email,
        notes, status, venue_status, visit_status, addons_json, addons_total, package_total,
        management_mode, service_stage,
        last_synced_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      teacherId,
      data.venue_code || null,
      data.venue_name || null,
      data.venue_local_id || null,
      data.venue_reservation_id || null,
      data.booking_code || null,
      data.session_id,
      data.session_title || null,
      data.visit_date || null,
      data.start_time || null,
      data.end_time || null,
      data.package_id || null,
      data.package_code || null,
      data.package_name || null,
      parseInt(data.student_count, 10) || 0,
      parseInt(data.teacher_count, 10) || 1,
      parseInt(data.companion_count, 10) || 0,
      data.child_ids || null,
      data.teacher_ids || null,
      data.letter_number || null,
      data.pic_name || null,
      data.pic_phone || null,
      data.pic_email || null,
      data.notes || null,
      data.status || 'PENDING',
      data.venue_status || null,
      data.visit_status || null,
      data.addons_json || '[]',
      parseInt(data.addons_total, 10) || 0,
      parseInt(data.package_total, 10) || 0,
      data.management_mode === 'kidversa_managed' ? 'kidversa_managed' : 'self_managed',
      data.service_stage || null,
      timestamp,
      timestamp,
      timestamp
    );

    return this.findById(inserted.lastInsertRowid);
  }

  findById(id) {
    return this.db.prepare(`SELECT ${SELECT} FROM booking_requests WHERE id = ?`).get(id) || null;
  }

  findByIdForTeacher(id, teacherId) {
    return this.db.prepare(
      `SELECT ${SELECT} FROM booking_requests WHERE id = ? AND teacher_id = ?`
    ).get(id, teacherId) || null;
  }

  listByTeacher(teacherId, limit = 50) {
    return this.db.prepare(`
      SELECT ${SELECT} FROM booking_requests
      WHERE teacher_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(teacherId, limit);
  }

  /** Semua pengajuan dari guru-guru pada satu sekolah. */
  listBySchool(schoolId, limit = 100) {
    return this.db.prepare(`
      SELECT b.* FROM booking_requests b
      JOIN portal_teachers t ON t.id = b.teacher_id
      WHERE t.school_id = ?
      ORDER BY b.created_at DESC
      LIMIT ?
    `).all(schoolId, limit);
  }

  findByIdForSchool(id, schoolId) {
    return this.db.prepare(`
      SELECT b.* FROM booking_requests b
      JOIN portal_teachers t ON t.id = b.teacher_id
      WHERE b.id = ? AND t.school_id = ?
    `).get(id, schoolId) || null;
  }

  /** Pengajuan yang masuk ke satu venue lokal (portal pengelola wisata). */
  listByVenue(venueId, { status = null, limit = 100 } = {}) {
    const clauses = ['venue_local_id = ?'];
    const params = [Number(venueId)];
    if (status) {
      clauses.push('status = ?');
      params.push(String(status));
    }
    params.push(Math.max(1, Math.min(500, Number(limit) || 100)));
    return this.db.prepare(`
      SELECT ${SELECT} FROM booking_requests
      WHERE ${clauses.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...params);
  }

  findByIdForVenue(id, venueId) {
    return this.db.prepare(
      `SELECT ${SELECT} FROM booking_requests WHERE id = ? AND venue_local_id = ?`
    ).get(id, Number(venueId)) || null;
  }

  /** Perubahan status oleh pengelola venue (lokal). */
  updateVenueStatus(id, updates = {}) {
    const current = this.findById(id);
    if (!current) return null;
    const timestamp = new Date().toISOString();
    const fields = [];
    const params = [];
    const set = (column, value) => {
      if (value === undefined) return;
      fields.push(`${column} = ?`);
      params.push(value);
    };

    set('status', updates.status);
    set('venue_status', updates.venueStatus);
    set('venue_notes', updates.venueNotes);
    set('visit_status', updates.visitStatus);
    set('facilitator_notes', updates.facilitatorNotes);
    set('checked_in_at', updates.checkedInAt);
    set('completed_at', updates.completedAt);
    set('service_stage', updates.serviceStage);
    fields.push('last_synced_at = ?');
    params.push(timestamp);
    fields.push('updated_at = ?');
    params.push(timestamp);
    params.push(id);

    this.db.prepare(`UPDATE booking_requests SET ${fields.join(', ')} WHERE id = ?`).run(...params);
    return this.findById(id);
  }

  listDocumentsByBooking(bookingId) {
    return this.db.prepare(`
      SELECT id, teacher_id, booking_request_id, kind, original_name, file_name, mime, size, created_at
      FROM portal_documents
      WHERE booking_request_id = ?
      ORDER BY created_at ASC
    `).all(bookingId);
  }

  findDocumentById(documentId) {
    return this.db.prepare('SELECT * FROM portal_documents WHERE id = ?').get(documentId) || null;
  }

  attachVenueResult(id, result) {
    const timestamp = new Date().toISOString();
    this.db.prepare(`
      UPDATE booking_requests
      SET venue_reservation_id = ?, booking_code = ?, venue_status = ?,
          status = ?, last_synced_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      result.venue_reservation_id || null,
      result.booking_code || null,
      result.status || null,
      result.status || 'PENDING',
      timestamp,
      timestamp,
      id
    );
    return this.findById(id);
  }

  updateStatus(id, status, venueStatus = null, venueNotes = null) {
    const timestamp = new Date().toISOString();
    this.db.prepare(`
      UPDATE booking_requests
      SET status = ?, venue_status = COALESCE(?, venue_status),
          venue_notes = COALESCE(?, venue_notes),
          last_synced_at = ?, updated_at = ?
      WHERE id = ?
    `).run(status, venueStatus, venueNotes, timestamp, timestamp, id);
    return this.findById(id);
  }

  // =========================================================================
  // DOKUMEN
  // =========================================================================

  saveDocument(teacherId, file, meta = {}) {
    const timestamp = new Date().toISOString();
    const inserted = this.db.prepare(`
      INSERT INTO portal_documents (
        teacher_id, booking_request_id, kind, original_name, file_name, mime, size, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      teacherId,
      meta.booking_request_id || null,
      meta.kind || 'lainnya',
      file.originalname || 'dokumen',
      file.filename,
      file.mimetype || null,
      file.size || 0,
      timestamp
    );

    return this.db.prepare('SELECT * FROM portal_documents WHERE id = ?').get(inserted.lastInsertRowid);
  }

  attachDocumentToBooking(documentId, bookingRequestId) {
    this.db.prepare(
      'UPDATE portal_documents SET booking_request_id = ? WHERE id = ?'
    ).run(bookingRequestId, documentId);
    return this.db.prepare('SELECT * FROM portal_documents WHERE id = ?').get(documentId);
  }

  listDocumentsByTeacher(teacherId, limit = 100) {
    return this.db.prepare(`
      SELECT d.*, b.booking_code
      FROM portal_documents d
      LEFT JOIN booking_requests b ON b.id = d.booking_request_id
      WHERE d.teacher_id = ?
      ORDER BY d.created_at DESC
      LIMIT ?
    `).all(teacherId, limit);
  }

  findDocumentForTeacher(documentId, teacherId) {
    return this.db.prepare(
      'SELECT * FROM portal_documents WHERE id = ? AND teacher_id = ?'
    ).get(documentId, teacherId) || null;
  }

  documentPath(document) {
    return path.join(config.uploadsDir, document.file_name);
  }

  documentExists(document) {
    try {
      return fs.existsSync(this.documentPath(document));
    } catch (err) {
      return false;
    }
  }

  deleteDocument(documentId, teacherId) {
    const document = this.findDocumentForTeacher(documentId, teacherId);
    if (!document) return false;
    try {
      const filePath = this.documentPath(document);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (err) {
      // Berkas fisik boleh hilang; baris database tetap dibersihkan.
    }
    this.db.prepare('DELETE FROM portal_documents WHERE id = ? AND teacher_id = ?')
      .run(documentId, teacherId);
    return true;
  }
}

module.exports = new BookingModel();
module.exports.BookingModel = BookingModel;