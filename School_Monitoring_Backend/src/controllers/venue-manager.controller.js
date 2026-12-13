const venueModel = require('../models/venue.model');
const addressService = require('../services/address.service');
const bookingModel = require('../models/booking.model');
const childModel = require('../models/child.model');
const teacherModel = require('../models/teacher.model');
const venueAuth = require('../services/venue-auth.service');
const localVenue = require('../services/local-venue.service');
const letterService = require('../services/letter.service');
const notification = require('../services/notification.service');
const managementService = require('../services/avries.service');
const fs = require('fs');

/**
 * VenueManagerController - portal PENGELOLA WISATA (/pengelola-wisata).
 *
 * Peran:
 *   - owner       : pemilik wisata, mengelola profil, paket, jadwal, staf.
 *   - guru pendamping (role internal 'fasilitator') : guru tersertifikasi yang
 *     ditempatkan Admin; melihat kunjungan dan memperbarui status
 *                   kunjungan (check-in/selesai).
 *
 * Persetujuan kunjungan sekolah dilakukan di sini, bukan di aplikasi venue
 * eksternal.
 */

function bad(res, code, message, status = 400) {
  return res.status(status).json({ success: false, code, message });
}

function asInt(value, fallback = null) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function todayJakarta() {
  return localVenue.todayJakarta();
}

function monthStartJakarta() {
  return `${todayJakarta().slice(0, 7)}-01`;
}

function parseIds(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(Number).filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

function publicManager(manager) {
  return {
    id: manager.id,
    name: manager.name,
    email: manager.email,
    phone: manager.phone,
    role: manager.role,
    status: manager.status,
  };
}

function compactBooking(row) {
  const teacher = teacherModel.findById(row.teacher_id);
  return {
    id: row.id,
    bookingCode: row.booking_code,
    venueCode: row.venue_code,
    venueName: row.venue_name,
    status: row.status,
    venueStatus: row.venue_status,
    visitStatus: row.visit_status,
    visitDate: row.visit_date,
    startTime: row.start_time,
    endTime: row.end_time,
    sessionTitle: row.session_title,
    packageName: row.package_name,
    packageCode: row.package_code,
    studentCount: row.student_count,
    teacherCount: row.teacher_count,
    companionCount: row.companion_count,
    picName: row.pic_name,
    picPhone: row.pic_phone,
    picEmail: row.pic_email,
    notes: row.notes,
    venueNotes: row.venue_notes,
    facilitatorNotes: row.facilitator_notes,
    letterNumber: row.letter_number,
    checkedInAt: row.checked_in_at,
    completedAt: row.completed_at,
    addons: venueModel.safeJson(row.addons_json, []),
    addonsTotal: Number(row.addons_total) || 0,
    packageTotal: Number(row.package_total) || 0,
    estimatedTotal: (Number(row.package_total) || 0) + (Number(row.addons_total) || 0),
    managementMode: row.management_mode === 'kidversa_managed' ? 'kidversa_managed' : 'self_managed',
    managedByKidversa: row.management_mode === 'kidversa_managed',
    management: managementService.summary(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    schoolName: teacher ? teacher.school_name : '',
    schoolCity: teacher ? teacher.city : '',
    teacherName: teacher ? teacher.name : '',
    teacherPhone: teacher ? teacher.phone : '',
    teacherEmail: teacher ? teacher.email : '',
  };
}

function fullBooking(row) {
  const teacher = teacherModel.findById(row.teacher_id);
  const childIds = parseIds(row.child_ids);
  const participants = childIds
    .map((id) => childModel.findById(id))
    .filter(Boolean)
    .map((child) => ({
      id: child.id,
      name: child.name,
      className: child.class_name,
      gender: child.gender,
      parentName: child.parent_name,
      parentPhone: child.parent_phone,
    }));

  const teacherIds = parseIds(row.teacher_ids);
  const teachers = teacherIds
    .map((id) => teacherModel.findById(id))
    .filter(Boolean)
    .map((item) => ({ id: item.id, name: item.name, email: item.email, phone: item.phone }));
  if (teacher) {
    teachers.unshift({ id: teacher.id, name: teacher.name, email: teacher.email, phone: teacher.phone });
  }

  const documents = bookingModel.listDocumentsByBooking(row.id).map((doc) => ({
    id: doc.id,
    kind: doc.kind,
    name: doc.original_name,
    mime: doc.mime,
    size: doc.size,
    createdAt: doc.created_at,
    url: `/venue/bookings/${row.id}/documents/${doc.id}`,
  }));

  const session = row.session_id
    ? venueModel.findSession(row.session_id, row.venue_local_id)
    : null;
  const booked = session ? venueModel.bookedForSession(session.id) : 0;

  return {
    ...compactBooking(row),
    managementDetail: managementService.detail(row, { audience: 'venue' }),
    school: teacher ? {
      name: teacher.school_name,
      city: teacher.city,
      address: teacher.school_address,
      level: teacher.education_level,
      headmasterName: teacher.headmaster_name,
    } : null,
    teacher: teacher ? {
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone,
      schoolName: teacher.school_name,
    } : null,
    participants,
    teachers,
    documents,
    session: session ? {
      id: session.id,
      quota: session.quota,
      booked,
      remaining: Math.max(0, Number(session.quota) - booked),
      status: session.status,
      title: session.title,
      visitDate: session.visit_date,
      startTime: session.start_time,
      endTime: session.end_time,
    } : null,
  };
}

function assertVenueActive(venue) {
  if (!venue || venue.status !== 'active') {
    const error = new Error('Wisata tidak aktif.');
    error.statusCode = 403;
    throw error;
  }
}

/** GET /api/v1/venue/auth/me */
function me(req, res) {
  const session = venueAuth.current(req);
  if (!session) {
    return res.json({ success: true, data: { authenticated: false } });
  }
  res.json({
    success: true,
    data: {
      authenticated: true,
      manager: publicManager(session.manager),
      venue: venueModel.shapeVenue(session.venue),
      permissions: {
        manage: session.manager.role === 'owner',
      },
    },
  });
}

/** POST /api/v1/venue/auth/register */
function register(req, res, next) {
  try {
    const body = req.body || {};
    const venueName = String(body.venue_name || body.venueName || '').trim();
    const city = String(body.city || '').trim();
    const ownerName = String(body.owner_name || body.ownerName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (venueName.length < 3) return bad(res, 'INVALID_VENUE', 'Nama wisata minimal 3 karakter.');
    if (city.length < 3) return bad(res, 'INVALID_CITY', 'Kota/Kabupaten wajib diisi.');
    if (ownerName.length < 3) return bad(res, 'INVALID_OWNER', 'Nama penanggung jawab minimal 3 karakter.');
    if (!validEmail(email)) return bad(res, 'INVALID_EMAIL', 'Format email tidak valid.');
    if (password.length < 6) return bad(res, 'WEAK_PASSWORD', 'Kata sandi minimal 6 karakter.');

    const parts = body.address_parts && typeof body.address_parts === 'object' ? body.address_parts : null;
    if (parts && (parts.country || 'Indonesia') === 'Indonesia') {
      const problem = addressService.validateIndonesianAddress(parts);
      if (problem) return bad(res, 'INVALID_ADDRESS', problem);
    }
    const venue = venueModel.createVenueWithOwner({
      venueName,
      kind: body.kind,
      city,
      province: body.province || (parts && parts.province),
      address: body.address,
      addressParts: parts || undefined,
      description: body.description,
      whatsapp: body.whatsapp,
      venueEmail: body.venue_email || body.venueEmail,
      ownerName,
      email,
      password,
      phone: body.phone,
    });

    const manager = venueModel.findManagerByEmail(email);
    require('./sign-in.controller').clearAllSessions(res);
    venueAuth.issueCookie(res, manager, venue);

    res.status(201).json({
      success: true,
      data: {
        manager: publicManager(manager),
        venue: venueModel.shapeVenue(venue),
        message: 'Wisata terdaftar. Lengkapi paket dan jadwal agar guru dapat mengajukan kunjungan.',
      },
    });
  } catch (err) {
    if (/sudah terdaftar/i.test(err.message)) {
      return bad(res, 'EMAIL_TAKEN', err.message, 409);
    }
    next(err);
  }
}

/** POST /api/v1/venue/auth/login */
function login(req, res, next) {
  try {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const manager = venueModel.findManagerByEmail(email);

    if (!manager || !venueModel.verifyManagerPassword(password, manager.password_hash)) {
      return bad(res, 'INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.', 401);
    }
    if (manager.status !== 'active') {
      return bad(res, 'ACCOUNT_INACTIVE', 'Akun pengelola tidak aktif. Hubungi pemilik wisata.', 403);
    }

    const venue = venueModel.findVenueById(manager.venue_id);
    assertVenueActive(venue);

    require('./sign-in.controller').clearAllSessions(res);
    venueAuth.issueCookie(res, manager, venue);
    res.json({
      success: true,
      data: {
        manager: publicManager(manager),
        venue: venueModel.shapeVenue(venue),
        permissions: { manage: manager.role === 'owner' },
      },
    });
  } catch (err) {
    if (err.statusCode === 403) return bad(res, 'VENUE_INACTIVE', err.message, 403);
    next(err);
  }
}

/** POST /api/v1/venue/auth/logout */
function logout(req, res) {
  venueAuth.clearCookie(res);
  res.clearCookie('nn.store.sid', { path: '/' });
  // Masuk terpadu: tutup juga sesi peran lain.
  require('./sign-in.controller').clearAllSessions(res);
  res.json({ success: true, data: { loggedOut: true } });
}

/** PUT /api/v1/venue/auth/password */
function changePassword(req, res, next) {
  try {
    const body = req.body || {};
    venueModel.changePassword(
      req.venueManager.id,
      String(body.old_password || body.oldPassword || ''),
      String(body.new_password || body.newPassword || '')
    );
    res.json({ success: true, data: { message: 'Kata sandi berhasil diubah.' } });
  } catch (err) {
    if (err.statusCode === 400) {
      return bad(res, 'INVALID_PASSWORD', err.message, 400);
    }
    next(err);
  }
}

/** GET /api/v1/venue/dashboard */
function dashboard(req, res, next) {
  try {
    const venue = req.venue;
    const today = todayJakarta();

    res.json({
      success: true,
      data: {
        manager: publicManager(req.venueManager),
        venue: venueModel.shapeVenue(venue),
        counts: {
          pendingRequests: require('../models/database').getDatabase()
            .prepare("SELECT COUNT(*) AS n FROM portal_tickets WHERE venue_id = ? AND approval_status = 'pending' AND status = 'pending_payment'")
            .get(venue.id).n,
        },
        stats: {
          packages: venueModel.listPackages(venue.id, { activeOnly: false }).length,
          sessions: venueModel.listSessions(venue.id).length,
        },
        management: {
          mode: venueModel.effectiveManagementMode(venue),
          label: venueModel.managementFields(venue).managementLabel,
          expiresAt: venue.management_expires_at || null,
          eduventureDay: {
            venue: ['Edukasi lapangan sesuai misi stage', 'Penilaian misi bersama guru pendamping'],
            kidversa: ['Registrasi & administrasi peserta', 'Dokumentasi program'],
          },
        },
        nextSessions: venueModel.listSessions(venue.id)
          .filter((session) => session.visit_date >= today)
          .slice(0, 6),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/venue/profile */
function profile(req, res) {
  res.json({
    success: true,
    data: { venue: venueModel.shapeVenue(req.venue) },
  });
}

/** PUT /api/v1/venue/profile */
/** PUT/DELETE /venue-manager/profile/photobooth-frame - frame photobooth. */
function savePhotoboothFrame(req, res, next) {
  try {
    const image = req.method === 'DELETE' ? null : (req.body || {}).image;
    if (req.method !== 'DELETE' && !image) return bad(res, 'FRAME_REQUIRED', 'Pilih gambar frame PNG.');
    const updated = venueModel.setPhotoboothFrame(req.venue.id, image);
    return res.json({
      success: true,
      data: { venue: venueModel.shapeVenue(updated), message: image ? 'Frame photobooth tersimpan.' : 'Frame photobooth dihapus.' },
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'FRAME_INVALID', err.message);
    return next(err);
  }
}

/** PUT/DELETE /venue/profile/stamp-image - cap wisata PNG transparan untuk Eduventure Journey Digital. */
function saveStampImage(req, res, next) {
  try {
    const image = req.method === 'DELETE' ? null : (req.body || {}).image;
    if (req.method !== 'DELETE' && !image) return bad(res, 'STAMP_REQUIRED', 'Pilih gambar cap PNG.');
    const updated = venueModel.setStampImage(req.venue.id, image);
    return res.json({
      success: true,
      data: {
        venue: venueModel.shapeVenue(updated),
        message: image ? 'Cap wisata tersimpan. Cap tampil terkunci di Lembar Eduventure semua petualang.' : 'Cap wisata dihapus.',
      },
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'STAMP_INVALID', err.message);
    return next(err);
  }
}

function updateProfile(req, res, next) {
  try {
    const body = req.body || {};
    if (body.name !== undefined && String(body.name).trim().length < 3) {
      return bad(res, 'INVALID_NAME', 'Nama wisata minimal 3 karakter.');
    }
    if (body.whatsapp !== undefined && body.whatsapp
      && !/^[0-9+\-\s]{8,20}$/.test(String(body.whatsapp).trim())) {
      return bad(res, 'INVALID_WHATSAPP', 'Nomor WhatsApp tidak valid.');
    }
    const parts = body.address_parts && typeof body.address_parts === 'object' ? body.address_parts : undefined;
    if (parts && (parts.country || 'Indonesia') === 'Indonesia') {
      const problem = addressService.validateIndonesianAddress(parts);
      if (problem) return bad(res, 'INVALID_ADDRESS', problem);
    }
    // Foto sampul untuk kotak gambar di peta: data URL gambar, maks ~700 KB. '' = hapus.
    let coverInput;
    const rawCover = body.cover_image ?? body.coverImage;
    if (rawCover !== undefined) {
      const cover = String(rawCover || '');
      if (cover && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cover)) {
        return bad(res, 'INVALID_COVER', 'Foto sampul harus berupa gambar JPG, PNG, atau WEBP.');
      }
      if (cover.length > 950000) {
        return bad(res, 'COVER_TOO_LARGE', 'Foto sampul terlalu besar. Pilih gambar yang lebih kecil.');
      }
      coverInput = cover;
    }
    const updated = venueModel.updateVenue(req.venue.id, {
      name: body.name,
      kind: body.kind,
      city: body.city,
      province: body.province,
      address: body.address,
      addressParts: parts,
      description: body.description,
      whatsapp: body.whatsapp,
      email: body.email,
      bankName: body.bank_name ?? body.bankName,
      bankAccountNumber: body.bank_account_number ?? body.bankAccountNumber,
      bankAccountHolder: body.bank_account_holder ?? body.bankAccountHolder,
      allowOnsitePayment: body.allow_onsite_payment ?? body.allowOnsitePayment,
      ticketLeadDays: body.ticket_lead_days ?? body.ticketLeadDays,
      coverImage: coverInput,
    });
    res.json({
      success: true,
      data: { venue: venueModel.shapeVenue(updated), message: 'Profil wisata tersimpan.' },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/v1/venue/profile/map  (pemilik)
 * Body: { latitude, longitude, mapZoom, province?, city?, address? }
 * Peta hanya menyimpan titik lokasi wisata (titik pos tidak dipakai).
 */
function updateMap(req, res, next) {
  try {
    const body = req.body || {};
    const updated = venueModel.updateVenueMap(req.venue.id, body);
    res.json({
      success: true,
      data: { venue: venueModel.shapeVenue(updated), message: 'Lokasi wisata tersimpan.' },
    });
  } catch (err) {
    if (err.statusCode === 400) return bad(res, 'INVALID_LOCATION', err.message);
    next(err);
  }
}

// ===========================================================================
// PAKET
// ===========================================================================
function listPackages(req, res, next) {
  try {
    res.json({
      success: true,
      data: { packages: venueModel.listPackages(req.venue.id, { activeOnly: false }) },
    });
  } catch (err) {
    next(err);
  }
}

function createPackage(req, res, next) {
  try {
    const body = req.body || {};
    if (String(body.name || '').trim().length < 3) {
      return bad(res, 'INVALID_NAME', 'Nama program minimal 3 karakter.');
    }
    const pkg = venueModel.createPackage(req.venue.id, {
      code: body.code,
      name: body.name,
      description: body.description,
      durationMinutes: body.duration_minutes ?? body.durationMinutes,
      price: body.price,
      minStudents: body.min_students ?? body.minStudents,
      maxStudents: body.max_students ?? body.maxStudents,
      posts: Array.isArray(body.posts) ? body.posts : [],
      status: body.status,
      // Program wisata khusus rombongan sekolah (tidak untuk keluarga).
      audience: 'sekolah',
      minLeadDays: body.min_lead_days ?? body.minLeadDays,
      adultPrice: body.adult_price ?? body.adultPrice,
      ticketItems: [],
      benefits: body.benefits,
      missionIds: body.mission_ids ?? body.missionIds,
      stampColor: body.stamp_color ?? body.stampColor,
      badgeName: body.badge_name ?? body.badgeName,
      badgeColor: body.badge_color ?? body.badgeColor,
      sipRules: body.sip_rules ?? body.sipRules,
      availableDays: body.available_days ?? body.availableDays,
    });
    res.status(201).json({
      success: true,
      data: { package: venueModel.shapePackage(pkg), message: 'Program ditambahkan.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return bad(res, 'CODE_TAKEN', 'Kode program sudah dipakai.', 409);
    }
    if (err.statusCode === 400) return bad(res, 'INVALID_PACKAGE', err.message);
    next(err);
  }
}

function updatePackage(req, res, next) {
  try {
    const id = asInt(req.params.id);
    // Program wisata khusus rombongan sekolah (tidak untuk keluarga).
    const updated = venueModel.updatePackage(id, req.venue.id, { ...(req.body || {}), audience: 'sekolah', ticket_items: [], ticketItems: [] });
    if (!updated) return bad(res, 'PACKAGE_NOT_FOUND', 'Program tidak ditemukan.', 404);
    res.json({
      success: true,
      data: { package: venueModel.shapePackage(updated), message: 'Program diperbarui.' },
    });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return bad(res, 'CODE_TAKEN', 'Kode program sudah dipakai.', 409);
    }
    if (err.statusCode === 400) return bad(res, 'INVALID_PACKAGE', err.message);
    next(err);
  }
}

function deletePackage(req, res, next) {
  try {
    const removed = venueModel.deletePackage(asInt(req.params.id), req.venue.id);
    if (!removed) return bad(res, 'PACKAGE_NOT_FOUND', 'Program tidak ditemukan.', 404);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode === 409) return bad(res, 'PACKAGE_USED', err.message, 409);
    next(err);
  }
}

// ===========================================================================
// JADWAL
// ===========================================================================
function listSessions(req, res, next) {
  try {
    const from = String(req.query.from || '').trim() || null;
    const to = String(req.query.to || '').trim() || null;
    res.json({
      success: true,
      data: {
        sessions: venueModel.listSessions(req.venue.id, { from, to })
          .map((s) => ({ ...s, seats: venueModel.seatBreakdown(s.id) })),
        packages: venueModel.listPackages(req.venue.id, { activeOnly: true }),
      },
    });
  } catch (err) {
    next(err);
  }
}

function createSession(req, res, next) {
  try {
    const body = req.body || {};
    const visitDate = String(body.visit_date || body.visitDate || '').trim();
    const startTime = String(body.start_time || body.startTime || '').trim();
    const endTime = String(body.end_time || body.endTime || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
      return bad(res, 'INVALID_DATE', 'Tanggal kunjungan wajib diisi (YYYY-MM-DD).');
    }
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      return bad(res, 'INVALID_TIME', 'Jam mulai dan selesai wajib diisi (HH:MM).');
    }
    if (endTime <= startTime) {
      return bad(res, 'INVALID_TIME', 'Jam selesai harus setelah jam mulai.');
    }
    const packageId = asInt(body.package_id ?? body.packageId);
    if (packageId && !venueModel.findPackage(packageId, req.venue.id)) {
      return bad(res, 'PACKAGE_NOT_FOUND', 'Program tidak ditemukan.');
    }
    const session = venueModel.createSession(req.venue.id, {
      packageId,
      audience: body.audience,
      title: body.title,
      visitDate,
      startTime,
      endTime,
      quota: body.quota,
      status: body.status,
      notes: body.notes,
    });
    res.status(201).json({
      success: true,
      data: {
        session: venueModel.shapeSession(session, venueModel.bookedForSession(session.id)),
        message: 'Jadwal ditambahkan.',
      },
    });
  } catch (err) {
    next(err);
  }
}

function updateSession(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const body = req.body || {};
    const current = venueModel.findSession(id, req.venue.id);
    if (!current) return bad(res, 'SESSION_NOT_FOUND', 'Jadwal tidak ditemukan.', 404);

    const visitDate = body.visit_date ?? body.visitDate ?? current.visit_date;
    const startTime = body.start_time ?? body.startTime ?? current.start_time;
    const endTime = body.end_time ?? body.endTime ?? current.end_time;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(visitDate))) {
      return bad(res, 'INVALID_DATE', 'Tanggal kunjungan tidak valid.');
    }
    if (!/^\d{2}:\d{2}$/.test(String(startTime)) || !/^\d{2}:\d{2}$/.test(String(endTime))) {
      return bad(res, 'INVALID_TIME', 'Jam kunjungan tidak valid.');
    }
    if (String(endTime) <= String(startTime)) {
      return bad(res, 'INVALID_TIME', 'Jam selesai harus setelah jam mulai.');
    }

    const booked = venueModel.bookedForSession(id);
    const nextQuota = body.quota !== undefined
      ? Math.max(1, parseInt(body.quota, 10) || 50)
      : Number(current.quota) || 50;
    if (nextQuota < booked) {
      return bad(
        res,
        'QUOTA_TOO_SMALL',
        `Kuota tidak boleh lebih kecil dari peserta yang sudah terdaftar (${booked} siswa).`,
        409
      );
    }

    const nextPackageId = body.package_id ?? body.packageId;
    if (nextPackageId && !venueModel.findPackage(nextPackageId, req.venue.id)) {
      return bad(res, 'PACKAGE_NOT_FOUND', 'Paket tidak ditemukan pada wisata ini.');
    }

    const updated = venueModel.updateSession(id, req.venue.id, {
      packageId: body.package_id ?? body.packageId,
      audience: body.audience,
      title: body.title,
      visitDate,
      startTime,
      endTime,
      quota: body.quota,
      status: body.status,
      notes: body.notes,
    });
    res.json({
      success: true,
      data: {
        session: venueModel.shapeSession(updated, venueModel.bookedForSession(updated.id)),
        message: 'Jadwal diperbarui.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /venue/sessions/bulk
 * Buat banyak jadwal sekaligus: daftar tanggal x daftar slot jam.
 * Body: { dates: ['YYYY-MM-DD'], slots: [{ title, start_time, end_time }], quota, audience, package_id }
 * Jadwal dengan tanggal + jam mulai yang sama dilewati (tidak dobel).
 */
function createSessionsBulk(req, res, next) {
  try {
    const body = req.body || {};
    const dates = Array.from(new Set((Array.isArray(body.dates) ? body.dates : [])
      .map((d) => String(d || '').trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
    const slots = (Array.isArray(body.slots) ? body.slots : []).map((s) => ({
      title: String((s && s.title) || 'Sesi Kunjungan').trim().slice(0, 80) || 'Sesi Kunjungan',
      startTime: String((s && (s.start_time || s.startTime)) || '').trim(),
      endTime: String((s && (s.end_time || s.endTime)) || '').trim(),
    }));
    if (!dates.length) return bad(res, 'INVALID_DATE', 'Pilih minimal satu tanggal.');
    if (dates.length > 120) return bad(res, 'TOO_MANY', 'Maksimal 120 tanggal sekali buat.');
    if (dates[0] < venueModel.todayJakarta()) return bad(res, 'INVALID_DATE', 'Tanggal tidak boleh sebelum hari ini.');
    if (!slots.length) return bad(res, 'INVALID_TIME', 'Tambahkan minimal satu slot jam.');
    for (const s of slots) {
      if (!/^\d{2}:\d{2}$/.test(s.startTime) || !/^\d{2}:\d{2}$/.test(s.endTime) || s.endTime <= s.startTime) {
        return bad(res, 'INVALID_TIME', `Slot "${s.title}": jam selesai harus setelah jam mulai.`);
      }
    }
    const packageId = asInt(body.package_id ?? body.packageId);
    if (packageId && !venueModel.findPackage(packageId, req.venue.id)) {
      return bad(res, 'PACKAGE_NOT_FOUND', 'Program tidak ditemukan.');
    }
    const existing = new Set(venueModel.listSessions(req.venue.id, { from: dates[0], to: dates[dates.length - 1] })
      .map((s) => `${s.visitDate}|${s.startTime}`));
    let created = 0;
    let skipped = 0;
    dates.forEach((date) => {
      slots.forEach((slot) => {
        if (existing.has(`${date}|${slot.startTime}`)) { skipped += 1; return; }
        venueModel.createSession(req.venue.id, {
          packageId,
          audience: body.audience,
          title: slot.title,
          visitDate: date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          quota: body.quota,
          status: 'open',
          notes: body.notes,
        });
        created += 1;
      });
    });
    res.status(201).json({
      success: true,
      data: {
        created,
        skipped,
        message: `${created} jadwal dibuat${skipped ? `, ${skipped} dilewati karena sudah ada` : ''}.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

function deleteSession(req, res, next) {
  try {
    const removed = venueModel.deleteSession(asInt(req.params.id), req.venue.id);
    if (!removed) return bad(res, 'SESSION_NOT_FOUND', 'Jadwal tidak ditemukan.', 404);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    if (err.statusCode === 409) return bad(res, 'SESSION_USED', err.message, 409);
    next(err);
  }
}

/** GET /venue/schedule - jadwal mingguan, hari libur, dan batas pemesanan. */
function getSchedule(req, res, next) {
  try {
    res.json({ success: true, data: { schedule: venueModel.getSchedule(req.venue.id), today: venueModel.todayJakarta() } });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /venue/schedule
 * Body: { weekly: { days: { '1': { open, slots: [{ title, start, end, quota, audience }] }, ... '0': {...} } },
 *         holidays: [{ date, name, mode: 'tutup'|'buka'|'khusus', slots }], windowDays }
 */
function saveSchedule(req, res, next) {
  try {
    const body = req.body || {};
    const checkSlots = (slots, where) => {
      for (const s of Array.isArray(slots) ? slots : []) {
        const start = String((s && s.start) || '');
        const end = String((s && s.end) || '');
        if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
          return `${where}: jam mulai dan jam selesai wajib diisi.`;
        }
        if (end <= start) return `${where}: jam selesai harus setelah jam mulai (${start} - ${end}).`;
      }
      const starts = (Array.isArray(slots) ? slots : []).map((s) => s && s.start);
      if (new Set(starts).size !== starts.length) return `${where}: ada dua sesi dengan jam mulai yang sama.`;
      return null;
    };
    const DAY_NAMES = { 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis', 5: 'Jumat', 6: 'Sabtu', 0: 'Minggu' };
    const days = (body.weekly && body.weekly.days) || {};
    for (const key of Object.keys(DAY_NAMES)) {
      const day = days[key];
      if (day && day.open) {
        const problem = checkSlots(day.slots, DAY_NAMES[key]);
        if (problem) return bad(res, 'INVALID_TIME', problem);
      }
    }
    for (const h of Array.isArray(body.holidays) ? body.holidays : []) {
      if (h && h.mode === 'khusus') {
        const problem = checkSlots(h.slots, h.name || h.date);
        if (problem) return bad(res, 'INVALID_TIME', problem);
      }
    }
    const result = venueModel.saveSchedule(req.venue.id, {
      weekly: body.weekly,
      holidays: body.holidays,
      windowDays: body.windowDays ?? body.window_days,
    });
    const parts = [];
    if (result.created) parts.push(`${result.created} sesi baru`);
    if (result.removed) parts.push(`${result.removed} sesi lama dihapus`);
    if (result.closed) parts.push(`${result.closed} sesi ditutup untuk pesanan baru (sudah ada pemesan atau jatuh pada hari libur)`);
    res.json({
      success: true,
      data: {
        ...result,
        message: `Jadwal tersimpan${parts.length ? `: ${parts.join(', ')}` : ''}.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ===========================================================================
// KUNJUNGAN
// ===========================================================================
function listBookings(req, res, next) {
  try {
    const status = String(req.query.status || '').trim() || null;
    const rows = bookingModel.listByVenue(req.venue.id, { status, limit: 300 });
    res.json({
      success: true,
      data: {
        bookings: rows.map(compactBooking),
        counts: {
          all: rows.length,
          pending: rows.filter((row) => row.status === 'PENDING').length,
          approved: rows.filter((row) => row.status === 'APPROVED').length,
          rejected: rows.filter((row) => row.status === 'REJECTED').length,
          revision: rows.filter((row) => row.status === 'REVISION_REQUIRED').length,
          completed: rows.filter((row) => row.visit_status === 'COMPLETED').length,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

function bookingDetail(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const row = bookingModel.findByIdForVenue(id, req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
    res.json({ success: true, data: { booking: fullBooking(row) } });
  } catch (err) {
    next(err);
  }
}

function notifyTeacher(row, status, notes) {
  return notification.notifyStatusChange({
    booking: row,
    status,
    notes: notes || null,
    venueName: row.venue_name,
    phone: row.pic_phone,
  }).catch(() => ({ sent: false }));
}

async function setBookingStatus(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const row = bookingModel.findByIdForVenue(id, req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);

    if (managementService.isManaged(row)) {
      return bad(
        res,
        'MANAGED_BY_KIDVERSA',
        'Kunjungan ini Dikelola Kidversa. Konfirmasi diurus Kidversa; kirim catatan koordinasi bila perlu.',
        409
      );
    }

    const status = String(req.body.status || '').trim().toUpperCase();
    const notes = String(req.body.notes || '').trim();
    if (!['APPROVED', 'REJECTED', 'REVISION_REQUIRED', 'CANCELLED'].includes(status)) {
      return bad(res, 'INVALID_STATUS', 'Status tidak dikenal.');
    }
    if (['REJECTED', 'CANCELLED'].includes(row.status)
      || (row.status === 'APPROVED' && ['REJECTED', 'REVISION_REQUIRED'].includes(status))) {
      return bad(res, 'INVALID_TRANSITION', 'Status kunjungan ini tidak dapat diubah ke status tersebut.', 409);
    }

    if (status === 'APPROVED' && row.session_id) {
      const session = venueModel.findSession(row.session_id, req.venue.id);
      if (!session) return bad(res, 'SESSION_NOT_FOUND', 'Jadwal kunjungan sudah tidak ada.', 409);
      const used = venueModel.bookedForSessionExcept(session.id, row.id);
      if (used + (Number(row.student_count) || 0) > Number(session.quota)) {
        return bad(
          res,
          'SESSION_FULL',
          'Kuota jadwal tidak mencukupi untuk menyetujui kunjungan ini.',
          409
        );
      }
    }

    const visitStatus = status === 'APPROVED'
      ? 'SCHEDULED'
      : (['REJECTED', 'CANCELLED'].includes(status) ? 'CANCELLED' : null);

    const updated = bookingModel.updateVenueStatus(id, {
      status,
      venueStatus: status,
      venueNotes: notes || row.venue_notes,
      visitStatus,
    });

    const notificationResult = await notifyTeacher(updated, status, notes);

    res.json({
      success: true,
      data: {
        booking: fullBooking(updated),
        notification: notificationResult,
        message: status === 'APPROVED'
          ? 'Kunjungan disetujui. Guru dapat melihat status terbaru.'
          : status === 'REJECTED'
            ? 'Kunjungan ditolak.'
            : status === 'REVISION_REQUIRED'
              ? 'Guru diminta memperbaiki pengajuan.'
              : 'Kunjungan dibatalkan.',
      },
    });
  } catch (err) {
    next(err);
  }
}

async function setVisitStatus(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const row = bookingModel.findByIdForVenue(id, req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
    if (managementService.isManaged(row)) {
      return bad(
        res,
        'MANAGED_BY_KIDVERSA',
        'Check-in kunjungan ini diurus Kidversa. Wisata fokus edukasi dan penilaian misi.',
        409
      );
    }
    if (row.status !== 'APPROVED') {
      return bad(res, 'NOT_APPROVED', 'Kunjungan harus disetujui sebelum check-in.', 409);
    }

    const visitStatus = String(req.body.visit_status || req.body.visitStatus || '').trim().toUpperCase();
    if (!['CHECKED_IN', 'COMPLETED', 'CANCELLED'].includes(visitStatus)) {
      return bad(res, 'INVALID_VISIT_STATUS', 'Status kunjungan tidak dikenal.');
    }

    const timestamp = new Date().toISOString();
    const updates = {
      visitStatus,
      facilitatorNotes: String(req.body.notes || '').trim() || row.facilitator_notes,
    };
    if (visitStatus === 'CHECKED_IN') updates.checkedInAt = timestamp;
    if (visitStatus === 'COMPLETED') {
      updates.completedAt = timestamp;
      if (!row.checked_in_at) updates.checkedInAt = timestamp;
    }
    if (visitStatus === 'CANCELLED') {
      updates.status = 'CANCELLED';
      updates.venueStatus = 'CANCELLED';
    }

    const updated = bookingModel.updateVenueStatus(id, updates);
    res.json({
      success: true,
      data: {
        booking: fullBooking(updated),
        message: visitStatus === 'CHECKED_IN'
          ? 'Kunjungan ditandai check-in.'
          : visitStatus === 'COMPLETED'
            ? 'Kunjungan selesai dan catatan guru pendamping tersimpan.'
            : 'Kunjungan dibatalkan.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/v1/venue/bookings/:id/letter */
function bookingLetter(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const row = bookingModel.findByIdForVenue(id, req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);

    const teacher = teacherModel.findById(row.teacher_id);
    if (!teacher) return bad(res, 'TEACHER_NOT_FOUND', 'Data guru tidak ditemukan.', 404);

    const children = parseIds(row.child_ids)
      .map((childId) => childModel.findById(childId))
      .filter(Boolean)
      .map((child) => ({
        name: child.name,
        class_name: child.class_name,
        gender: child.gender,
      }));

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="Surat-Kunjungan-${(row.booking_code || row.id).toString().replace(/[^A-Za-z0-9-]/g, '')}.pdf"`
    );

    return letterService.streamLetter(res, {
      booking: row,
      teacher,
      children,
      venue: localVenue.info(req.venue),
    });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/v1/venue/bookings/:id/documents/:documentId */
function downloadDocument(req, res, next) {
  try {
    const id = asInt(req.params.id);
    const row = bookingModel.findByIdForVenue(id, req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);

    const doc = bookingModel.findDocumentById(asInt(req.params.documentId));
    if (!doc || Number(doc.booking_request_id) !== Number(row.id)) {
      return bad(res, 'DOCUMENT_NOT_FOUND', 'Dokumen tidak ditemukan.', 404);
    }
    const filePath = bookingModel.documentPath(doc);
    if (!fs.existsSync(filePath)) {
      return bad(res, 'FILE_MISSING', 'Berkas dokumen sudah tidak ada di server.', 404);
    }
    res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${String(doc.original_name || 'dokumen').replace(/"/g, '')}"`
    );
    return fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    return next(err);
  }
}

// ===========================================================================
// STAF
// ===========================================================================
function listStaff(req, res, next) {
  try {
    res.json({ success: true, data: { staff: venueModel.listManagers(req.venue.id) } });
  } catch (err) {
    next(err);
  }
}

/**
 * Guru pendamping tidak dibuat langsung oleh pemilik wisata. Admin Kidversa
 * menempatkan guru yang sudah lulus Pelatihan Guru Pemandu ke wisata ini.
 */
function createStaff(req, res) {
  return bad(
    res,
    'STAFF_BY_PLACEMENT',
    'Guru pendamping ditempatkan oleh Admin Kidversa dari guru yang sudah lulus Pelatihan Guru Pemandu. Hubungi Admin untuk meminta penempatan.',
    403
  );
}

function updateStaff(req, res, next) {
  try {
    const id = asInt(req.params.id);
    if (id === req.venueManager.id) {
      return bad(res, 'SELF_EDIT', 'Ubah profil Anda melalui menu Profil.', 400);
    }
    const updated = venueModel.updateManager(id, req.venue.id, req.body || {});
    if (!updated) return bad(res, 'STAFF_NOT_FOUND', 'Guru pendamping tidak ditemukan.', 404);
    res.json({
      success: true,
      data: { staff: venueModel.shapeManager(updated), message: 'Data guru pendamping diperbarui.' },
    });
  } catch (err) {
    next(err);
  }
}

function deleteStaff(req, res, next) {
  try {
    const id = asInt(req.params.id);
    if (id === req.venueManager.id) {
      return bad(res, 'SELF_DELETE', 'Anda tidak dapat menghapus akun sendiri.', 400);
    }
    const removed = venueModel.deleteManager(id, req.venue.id);
    if (!removed) return bad(res, 'STAFF_NOT_FOUND', 'Guru pendamping tidak ditemukan.', 404);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
}

// ===========================================================================
// LAPORAN
// ===========================================================================
/** GET /api/v1/venue/reports/visits?period=week|month|year|custom&date=&from=&to= */
function visitReport(req, res, next) {
  try {
    // eslint-disable-next-line global-require
    const report = require('../services/venue-report.service').build(req.venue.id, req.query || {});
    res.json({ success: true, data: { report } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
}

/** GET /api/v1/venue/reports/visits.pdf - laporan resmi siap cetak. */
function visitReportPdf(req, res, next) {
  try {
    // eslint-disable-next-line global-require
    const svc = require('../services/venue-report.service');
    const report = svc.build(req.venue.id, req.query || {});
    const doc = svc.createPdf(report, { preparedBy: req.venueManager && !req.venueAdmin ? req.venueManager.name : '' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${svc.fileName(report)}"`);
    doc.pipe(res);
    doc.end();
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
}

function reports(req, res, next) {
  try {
    const from = String(req.query.from || '').trim() || monthStartJakarta();
    const to = String(req.query.to || '').trim() || todayJakarta();
    const rows = bookingModel.listByVenue(req.venue.id, { limit: 1000 })
      .filter((row) => {
        const date = String(row.visit_date || '').slice(0, 10);
        return date >= from && date <= to;
      });

    const byStatus = {};
    const byPackage = {};
    let participants = 0;
    let completedVisits = 0;
    for (const row of rows) {
      byStatus[row.status] = (byStatus[row.status] || 0) + 1;
      const key = row.package_name || 'Tanpa paket';
      byPackage[key] = byPackage[key] || { name: key, visits: 0, participants: 0 };
      byPackage[key].visits += 1;
      if (row.status === 'APPROVED') {
        byPackage[key].participants += Number(row.student_count) || 0;
        participants += Number(row.student_count) || 0;
      }
      if (row.visit_status === 'COMPLETED') completedVisits += 1;
    }

    res.json({
      success: true,
      data: {
        range: { from, to },
        totals: {
          bookings: rows.length,
          participants,
          completedVisits,
          approved: byStatus.APPROVED || 0,
          pending: byStatus.PENDING || 0,
          rejected: byStatus.REJECTED || 0,
        },
        byStatus,
        byPackage: Object.values(byPackage).sort((a, b) => b.visits - a.visits),
        visits: rows.map(compactBooking),
      },
    });
  } catch (err) {
    next(err);
  }
}

// ==========================================================================
// ADD-ON WISATA
// ==========================================================================
function sendError(res, err, next, code = 'REQUEST_INVALID') {
  if (err && err.statusCode) return bad(res, code, err.message, err.statusCode);
  return next(err);
}

function listAddons(req, res, next) {
  try {
    res.json({ success: true, data: { addons: venueModel.listAddons(req.venue.id) } });
  } catch (err) {
    next(err);
  }
}

function createAddon(req, res, next) {
  try {
    const addon = venueModel.createAddon(req.venue.id, req.body || {});
    res.status(201).json({ success: true, data: { addon, message: 'Add-on ditambahkan.' } });
  } catch (err) {
    sendError(res, err, next, 'ADDON_INVALID');
  }
}

function updateAddon(req, res, next) {
  try {
    const addon = venueModel.updateAddon(asInt(req.params.id), req.venue.id, req.body || {});
    if (!addon) return bad(res, 'ADDON_NOT_FOUND', 'Add-on tidak ditemukan.', 404);
    return res.json({ success: true, data: { addon, message: 'Add-on diperbarui.' } });
  } catch (err) {
    return sendError(res, err, next, 'ADDON_INVALID');
  }
}

function deleteAddon(req, res, next) {
  try {
    const ok = venueModel.deleteAddon(asInt(req.params.id), req.venue.id);
    if (!ok) return bad(res, 'ADDON_NOT_FOUND', 'Add-on tidak ditemukan.', 404);
    return res.json({ success: true, data: { message: 'Add-on dihapus.' } });
  } catch (err) {
    return next(err);
  }
}

// ==========================================================================
// PESANAN ORANG TUA (wisata keluarga & add-on kunjungan sekolah)
// ==========================================================================
const ORDER_ACTION_MESSAGES = {
  verify: 'Pembayaran dikonfirmasi. Pesanan ditandai lunas.',
  reject: 'Bukti pembayaran ditolak. Orang tua dapat mengirim ulang bukti.',
  complete: 'Pesanan ditandai selesai.',
  cancel: 'Pesanan dibatalkan.',
};

module.exports = {
  visitReport,
  visitReportPdf,
  savePhotoboothFrame,
  saveStampImage,
  listAddons,
  createAddon,
  updateAddon,
  deleteAddon,
  me,
  register,
  login,
  logout,
  changePassword,
  dashboard,
  profile,
  updateProfile,
  updateMap,
  listPackages,
  createPackage,
  updatePackage,
  deletePackage,
  listSessions,
  createSession,
  createSessionsBulk,
  updateSession,
  deleteSession,
  getSchedule,
  saveSchedule,
  listBookings,
  bookingDetail,
  setBookingStatus,
  setVisitStatus,
  bookingLetter,
  downloadDocument,
  listStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  reports,
};
