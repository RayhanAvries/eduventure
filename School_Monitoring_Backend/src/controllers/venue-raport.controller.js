const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const raportModel = require('../models/raport.model');
const raportService = require('../services/raport.service');
const raportPdf = require('../services/raport-pdf.service');
const uploadService = require('../services/upload.service');
const { SCALE_LABELS, STAGE_META } = require('../data/raport-indicators');

/**
 * VenueRaportController - empat misi stage, penilaian, kartu digital, dan PDF.
 *
 * Semua data dibatasi pada wisata yang sedang masuk (`req.venue`).
 * Misi bersifat CRUD per wisata; penilaian per anak per kunjungan.
 */

const STAGES = ['Experience', 'Engage', 'Conceptualize', 'Apply'];

function bad(res, code, message, status = 400) {
  return res.status(status).json({ success: false, code, message });
}

function asInt(value, fallback = null) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function statsFor(participant) {
  const rows = participant.indicators.map((indicator) => ({
    ...indicator,
    skor: Number.isFinite(Number(indicator.score)) ? Number(indicator.score) : 0,
    capaian: indicator.scale || SCALE_LABELS[Number(indicator.score) || 0],
  }));
  const average = rows.length
    ? rows.reduce((sum, row) => sum + row.skor, 0) / rows.length
    : 0;
  const stageStats = {};
  for (const stage of STAGES) {
    const stageRows = rows.filter((row) => (row.stages && row.stages.length ? row.stages : [row.stage]).includes(stage));
    stageStats[stage] = {
      average: stageRows.length
        ? stageRows.reduce((sum, row) => sum + row.skor, 0) / stageRows.length
        : 0,
      scale: stageRows.length
        ? SCALE_LABELS[Math.round(stageRows.reduce((sum, row) => sum + row.skor, 0) / stageRows.length)] || '-'
        : '-',
      names: stageRows.map((row) => row.name),
      meta: STAGE_META[stage],
    };
  }
  return { rows, average, stageStats, completed: rows.filter((row) => row.completed).length, total: rows.length };
}

function pickedStages(body) {
  const raw = body.stages !== undefined ? body.stages : [body.stage];
  return raportModel.normalizeStages(raw);
}

function listIndicators(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        indicators: raportModel.listIndicators(req.venue.id, { activeOnly: false }),
      },
    });
  } catch (err) {
    next(err);
  }
}

function createIndicator(req, res, next) {
  try {
    const body = req.body || {};
    if (String(body.name || '').trim().length < 3) {
      return bad(res, 'INVALID_NAME', 'Nama misi minimal 3 karakter.');
    }
    if (!pickedStages(body).length) {
      return bad(res, 'INVALID_STAGE', 'Pilih minimal satu stage.');
    }
    const indicator = raportModel.createIndicator(req.venue.id, body);
    res.status(201).json({
      success: true,
      data: {
        indicator: raportModel.shapeIndicator(indicator),
        message: 'Misi ditambahkan.',
      },
    });
  } catch (err) {
    if (err.statusCode === 409) {
      return bad(res, 'STAGE_TAKEN', err.message, 409);
    }
    if (/UNIQUE/i.test(err.message)) {
      return bad(res, 'CODE_TAKEN', 'Kode misi sudah dipakai pada wisata ini.', 409);
    }
    next(err);
  }
}

function updateIndicator(req, res, next) {
  try {
    const body = req.body || {};
    if (body.name !== undefined && String(body.name).trim().length < 3) {
      return bad(res, 'INVALID_NAME', 'Nama misi minimal 3 karakter.');
    }
    if ((body.stages !== undefined || body.stage !== undefined) && !pickedStages(body).length) {
      return bad(res, 'INVALID_STAGE', 'Pilih minimal satu stage.');
    }
    const updated = raportModel.updateIndicator(asInt(req.params.id), req.venue.id, body);
    if (!updated) return bad(res, 'INDICATOR_NOT_FOUND', 'Misi tidak ditemukan.', 404);
    res.json({
      success: true,
      data: {
        indicator: raportModel.shapeIndicator(updated),
        message: 'Misi diperbarui.',
      },
    });
  } catch (err) {
    if (err.statusCode === 409) {
      return bad(res, 'STAGE_TAKEN', err.message, 409);
    }
    if (/UNIQUE/i.test(err.message)) {
      return bad(res, 'CODE_TAKEN', 'Kode misi sudah dipakai pada wisata ini.', 409);
    }
    next(err);
  }
}

function badgeDir() {
  const dir = path.join(config.uploadsDir, 'badges');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function removeBadgeFile(fileName) {
  if (!fileName) return;
  const target = path.join(config.uploadsDir, fileName);
  try { fs.unlinkSync(target); } catch (err) { /* sudah tidak ada */ }
}

function uploadBadge(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const indicator = raportModel.findIndicator(id, req.venue.id);
    if (!indicator) return bad(res, 'INDICATOR_NOT_FOUND', 'Misi tidak ditemukan.', 404);
    if (!req.file) return bad(res, 'BADGE_REQUIRED', 'Pilih gambar badge PNG atau JPG.', 400);

    const ext = req.file.mimetype === 'image/png' ? '.png' : '.jpg';
    const fileName = path.join(
      'badges',
      `venue${req.venue.id}-mission${id}-${crypto.randomBytes(5).toString('hex')}${ext}`
    );
    badgeDir();
    fs.writeFileSync(path.join(config.uploadsDir, fileName), req.file.buffer);
    removeBadgeFile(indicator.badge_image);
    const updated = raportModel.setBadgeImage(id, req.venue.id, fileName);
    res.json({
      success: true,
      data: {
        indicator: raportModel.shapeIndicator(updated),
        message: 'Badge misi diperbarui.',
      },
    });
  } catch (err) {
    next(err);
  }
}

function deleteBadge(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const indicator = raportModel.findIndicator(id, req.venue.id);
    if (!indicator) return bad(res, 'INDICATOR_NOT_FOUND', 'Misi tidak ditemukan.', 404);
    if (!indicator.badge_image && !indicator.badge_name && !indicator.badge_icon) {
      return bad(res, 'BADGE_EMPTY', 'Misi belum memiliki badge.', 400);
    }
    // Hapus badge seluruhnya: gambar, nama, ikon, dan warna.
    if (indicator.badge_image) removeBadgeFile(indicator.badge_image);
    const updated = raportModel.clearBadgeImage(id, req.venue.id);
    res.json({
      success: true,
      data: {
        indicator: raportModel.shapeIndicator(updated),
        message: 'Badge misi dihapus.',
      },
    });
  } catch (err) {
    next(err);
  }
}

function serveBadge(req, res, next) {
  try {
    const indicator = raportModel.findIndicator(asInt(req.params.id), req.venue.id);
    if (!indicator || !indicator.badge_image) {
      return bad(res, 'BADGE_NOT_FOUND', 'Badge tidak ditemukan.', 404);
    }
    const target = path.resolve(config.uploadsDir, indicator.badge_image);
    const badgeRoot = path.resolve(config.uploadsDir, 'badges');
    if (!target.startsWith(badgeRoot) || !fs.existsSync(target)) {
      return bad(res, 'BADGE_NOT_FOUND', 'Berkas badge tidak ditemukan.', 404);
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Type', target.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    return res.sendFile(target);
  } catch (err) {
    next(err);
  }
}

function deleteIndicator(req, res, next) {
  try {
    const indicator = raportModel.findIndicator(asInt(req.params.id), req.venue.id);
    if (!indicator) return bad(res, 'INDICATOR_NOT_FOUND', 'Misi tidak ditemukan.', 404);
    const removed = raportModel.deleteIndicator(indicator.id, req.venue.id);
    if (!removed) return bad(res, 'INDICATOR_NOT_FOUND', 'Misi tidak ditemukan.', 404);
    removeBadgeFile(indicator.badge_image);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode === 409) return bad(res, 'INDICATOR_USED', err.message, 409);
    next(err);
  }
}

/** Sekolah dianggap datang bila kunjungan sudah check-in / selesai. */
function arrived(booking) {
  return ['CHECKED_IN', 'COMPLETED'].includes(String((booking && booking.visit_status) || '').toUpperCase());
}

function listBookings(req, res, next) {
  try {
    res.json({
      success: true,
      data: { bookings: raportModel.listBookingParticipants(req.venue.id) },
    });
  } catch (err) {
    next(err);
  }
}

function participantDetail(req, res, next) {
  try {
    const participant = raportModel.findParticipant(
      req.venue.id,
      asInt(req.params.bookingId),
      asInt(req.params.childId)
    );
    if (!participant) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);
    res.json({
      success: true,
      data: {
        participant: {
          booking: {
            id: participant.booking.id,
            bookingCode: participant.booking.booking_code,
            visitDate: participant.booking.visit_date,
            startTime: participant.booking.start_time,
            endTime: participant.booking.end_time,
            packageName: participant.booking.package_name,
            status: participant.booking.status,
            visitStatus: participant.booking.visit_status,
          },
          child: {
            id: participant.child.id,
            name: participant.child.name,
            className: participant.child.class_name,
            gender: participant.child.gender,
            birthDate: participant.child.birth_date,
          },
          teacher: participant.teacher ? {
            name: participant.teacher.name,
            schoolName: participant.teacher.school_name,
            city: participant.teacher.city,
          } : null,
          indicators: participant.indicators,
          result: participant.result,
          total: participant.total,
          assessed: participant.assessed,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

function saveAssessment(req, res, next) {
  try {
    const participant = raportModel.findParticipant(
      req.venue.id,
      asInt(req.params.bookingId),
      asInt(req.params.childId)
    );
    if (!participant) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);
    if (!arrived(participant.booking)) {
      return bad(res, 'NOT_ARRIVED', 'Sekolah belum datang. Penilaian baru bisa diisi setelah rombongan check-in di pintu masuk.', 409);
    }

    const scores = Array.isArray(req.body.scores) ? req.body.scores : [];
    if (scores.length === 0) {
      return bad(res, 'EMPTY_ASSESSMENT', 'Isi minimal satu misi.');
    }
    const entries = scores.map((item) => ({
      indicatorId: asInt(item.indicator_id ?? item.indicatorId),
      score: asInt(item.score, 0),
      note: item.note,
      completed: Boolean(item.completed ?? item.selesai),
    })).filter((item) => item.indicatorId);
    if (entries.length === 0) {
      return bad(res, 'INVALID_ASSESSMENT', 'Misi penilaian tidak valid.');
    }

    raportModel.saveAssessments({
      venueId: req.venue.id,
      bookingId: participant.booking.id,
      childId: participant.child.id,
      entries,
      manager: req.venueManager,
    });
    raportModel.deleteResult(participant.booking.id, participant.child.id);

    const updated = raportModel.findParticipant(
      req.venue.id,
      participant.booking.id,
      participant.child.id
    );
    res.json({
      success: true,
      data: {
        participant: {
          total: updated.total,
          assessed: updated.assessed,
          indicators: updated.indicators,
          result: updated.result,
        },
        message: 'Penilaian tersimpan.',
      },
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'INVALID_ASSESSMENT', err.message, 400);
    next(err);
  }
}

function deleteAssessment(req, res, next) {
  try {
    const participant = raportModel.findParticipant(
      req.venue.id,
      asInt(req.params.bookingId),
      asInt(req.params.childId)
    );
    if (!participant) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);
    if (!arrived(participant.booking)) {
      return bad(res, 'NOT_ARRIVED', 'Sekolah belum datang. Penilaian baru bisa diisi setelah rombongan check-in di pintu masuk.', 409);
    }
    raportModel.deleteAssessments(participant.booking.id, participant.child.id);
    res.json({
      success: true,
      data: {
        deleted: true,
        total: participant.total,
        assessed: 0,
        message: 'Penilaian dan hasil raport dihapus.',
      },
    });
  } catch (err) {
    next(err);
  }
}

async function generate(req, res, next) {
  try {
    const bookingId = asInt(req.params.bookingId);
    const childId = asInt(req.params.childId);
    const force = Boolean(req.body && req.body.force);
    const participant = raportModel.findParticipant(req.venue.id, bookingId, childId);
    if (!participant) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);
    if (!arrived(participant.booking)) {
      return bad(res, 'NOT_ARRIVED', 'Sekolah belum datang. Penilaian baru bisa diisi setelah rombongan check-in di pintu masuk.', 409);
    }
    if (participant.total === 0) {
      return bad(res, 'INDICATOR_REQUIRED', 'Belum ada misi aktif. Tambahkan misi terlebih dahulu.', 400);
    }
    if (participant.assessed < participant.total) {
      return bad(
        res,
        'ASSESSMENT_INCOMPLETE',
        `Penilaian belum lengkap (${participant.assessed} dari ${participant.total} misi). Lengkapi semua misi agar raport akurat.`,
        400
      );
    }
    const generated = await raportService.generateForParticipant({
      venueId: req.venue.id,
      bookingId,
      childId,
      manager: req.venueManager,
      venue: req.venue,
      force,
    });
    if (!generated) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);

    const refreshed = raportModel.findParticipant(req.venue.id, bookingId, childId);
    const stats = statsFor(refreshed);
    res.json({
      success: true,
      data: {
        result: refreshed.result,
        average: stats.average,
        generated: generated.generated,
        message: generated.generated
          ? 'E-Raport berhasil dibuat.'
          : 'E-Raport sudah ada. Gunakan generate ulang bila perlu memperbarui.',
      },
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'ASSESSMENT_REQUIRED', err.message, 400);
    next(err);
  }
}

async function pdf(req, res, next) {
  try {
    const bookingId = asInt(req.params.bookingId);
    const childId = asInt(req.params.childId);
    let participant = raportModel.findParticipant(req.venue.id, bookingId, childId);
    if (!participant) return bad(res, 'PARTICIPANT_NOT_FOUND', 'Peserta kunjungan tidak ditemukan.', 404);
    if (participant.assessments.length === 0) {
      return bad(res, 'ASSESSMENT_REQUIRED', 'Lengkapi penilaian sebelum membuat PDF.', 400);
    }
    if (participant.total === 0) {
      return bad(res, 'INDICATOR_REQUIRED', 'Belum ada misi aktif.', 400);
    }
    if (participant.assessed < participant.total) {
      return bad(
        res,
        'ASSESSMENT_INCOMPLETE',
        `Penilaian belum lengkap (${participant.assessed} dari ${participant.total} misi).`,
        400
      );
    }

    if (!participant.result) {
      await raportService.generateForParticipant({
        venueId: req.venue.id,
        bookingId,
        childId,
        manager: req.venueManager,
        venue: req.venue,
        force: false,
      });
      participant = raportModel.findParticipant(req.venue.id, bookingId, childId);
    }

    const stats = statsFor(participant);
    return raportPdf.streamRaport(res, {
      venue: req.venue,
      booking: participant.booking,
      child: participant.child,
      teacher: participant.teacher,
      manager: req.venueManager,
      indicators: participant.indicators,
      result: participant.result,
      average: stats.average,
      stageStats: stats.stageStats,
      completedMissions: stats.completed,
      totalMissions: stats.total,
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'ASSESSMENT_REQUIRED', err.message, 400);
    return next(err);
  }
}

module.exports = {
  listIndicators,
  createIndicator,
  updateIndicator,
  deleteIndicator,
  uploadBadge,
  deleteBadge,
  serveBadge,
  listBookings,
  participantDetail,
  saveAssessment,
  deleteAssessment,
  generate,
  pdf,
  statsFor,
};
