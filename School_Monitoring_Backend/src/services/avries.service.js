const { getDatabase } = require('../models/database');
const bookingModel = require('../models/booking.model');
const venueModel = require('../models/venue.model');
const childModel = require('../models/child.model');
const teacherModel = require('../models/teacher.model');
const managementModel = require('../models/avries.model');
const notification = require('./notification.service');
const {
  BRAND,
  SERVICES,
  STAGES,
  STAGE_KEYS,
  MANAGEMENT_MODES,
  ENGAGEMENT_KINDS,
  ENGAGEMENT_STATUSES,
  DEFAULT_PRE_VISIT,
  DEFAULT_TASK_DIVISION,
} = require('../data/avries');

const { fail, cleanText, cleanList, parseJson } = managementModel;

/**
 * ManagementService - alur 6 tahap layanan Kidversa pada kunjungan sekolah.
 *
 * Kunjungan pada wisata `kidversa_managed` menyimpan tahapnya sendiri
 * (`booking_requests.service_stage`) dan diproses Admin Kidversa. Kunjungan
 * `self_managed` tidak diubah: tahapnya diturunkan dari status yang diisi
 * pengelola wisata sehingga guru tetap melihat timeline yang sama.
 *
 * Eduventure Journey Digital disusun deterministik dari data kunjungan dan
 * penilaian misi; tidak memakai AI (AI hanya untuk Rapot Perilaku harian).
 */

const CLOSED_STATUSES = ['REJECTED', 'CANCELLED', 'FAILED'];

function nowIso() {
  return new Date().toISOString();
}

function parseIds(raw) {
  const list = parseJson(raw, []);
  return Array.isArray(list) ? list.map((id) => parseInt(id, 10)).filter(Boolean) : [];
}

function isManaged(row) {
  return Boolean(row && row.management_mode === 'kidversa_managed');
}

function stageOf(row) {
  if (!row) return 'inquiry';
  if (isManaged(row) && STAGE_KEYS.includes(row.service_stage)) return row.service_stage;
  if (row.visit_status === 'COMPLETED') return 'post_visit_record';
  if (row.visit_status === 'CHECKED_IN') return 'eduventure_day';
  if (row.status === 'APPROVED') return 'pre_visit_prep';
  return 'registration_confirmation';
}

function timeline(stageKey, closed = false) {
  const currentOrder = (STAGES.find((s) => s.key === stageKey) || STAGES[1]).order;
  return STAGES.map((stage) => {
    let state = 'upcoming';
    if (stage.order < currentOrder) state = 'done';
    else if (stage.order === currentOrder) state = closed ? 'closed' : 'current';
    // Tahap terakhir dianggap selesai saat passport terbit dan engagement berjalan.
    return { key: stage.key, order: stage.order, title: stage.title, label: stage.label, summary: stage.summary, state };
  });
}

function participantsOf(row) {
  return parseIds(row.child_ids)
    .map((id) => childModel.findById(id))
    .filter(Boolean)
    .map((child) => ({ id: child.id, name: child.name, className: child.class_name || '' }));
}

function schoolOf(row) {
  const teacher = teacherModel.findById(row.teacher_id);
  return {
    schoolId: teacher ? teacher.school_id || null : null,
    schoolName: teacher ? teacher.school_name || '' : '',
    schoolCity: teacher ? teacher.city || '' : '',
    teacherName: teacher ? teacher.name : '',
  };
}

/** Badge misi yang diraih satu anak pada satu kunjungan (dari penilaian wisata). */
function badgesFor(bookingId, childId) {
  try {
    return getDatabase().prepare(`
      SELECT i.code, i.name, i.stage, i.badge_name, i.badge_color, a.completed, a.is_absent
      FROM portal_raport_assessments a
      JOIN portal_raport_indicators i ON i.id = a.indicator_id
      WHERE a.booking_id = ? AND a.child_id = ?
      ORDER BY i.sort_order, i.id
    `).all(bookingId, childId).map((row) => ({
      code: row.code,
      mission: row.name,
      stage: row.stage,
      badge: row.badge_name || row.name,
      color: row.badge_color || null,
      earned: Boolean(row.completed) && !row.is_absent,
    }));
  } catch (err) {
    return [];
  }
}

function handledByText(managed) {
  return managed
    ? 'Administrasi oleh Kidversa.'
    : 'Administrasi oleh pengelola wisata.';
}

/** Ringkasan manajemen kunjungan untuk daftar kunjungan (guru, kepala sekolah, pengelola wisata). */
function summary(row) {
  const managed = isManaged(row);
  const stage = stageOf(row);
  const closed = CLOSED_STATUSES.includes(row.status);
  const record = managementModel.getRecord(row.id);
  const pre = record.preVisit || {};
  const edu = record.eduventure || {};
  const post = record.postVisit || {};
  const attendance = edu.attendance || {};
  const coordination = Array.isArray(record.coordination) ? record.coordination : [];
  const stageInfo = STAGES.find((s) => s.key === stage);
  return {
    managementMode: managed ? 'kidversa_managed' : 'self_managed',
    managedByKidversa: managed,
    managedLabel: MANAGEMENT_MODES[managed ? 'kidversa_managed' : 'self_managed'].label,
    handledBy: handledByText(managed),
    stage,
    stageTitle: stageInfo ? stageInfo.title : stage,
    stageLabel: stageInfo ? stageInfo.label : stage,
    stageOrder: stageInfo ? stageInfo.order : 0,
    closed,
    timeline: timeline(stage, closed),
    preVisit: {
      available: Boolean(pre.sentAt),
      sentAt: pre.sentAt || null,
      ack: pre.ack || null,
    },
    eduventure: {
      checkedInAt: row.checked_in_at || null,
      completedAt: row.completed_at || null,
      presentCount: Object.values(attendance).filter((v) => v === 'present').length,
      documentationCount: Array.isArray(edu.documentation) ? edu.documentation.length : 0,
    },
    postVisit: {
      passportIssued: post.passportStatus === 'issued',
      issuedAt: post.issuedAt || null,
      recommendationCount: Array.isArray(post.recommendations) ? post.recommendations.length : 0,
    },
    coordinationCount: coordination.length,
    lastCoordination: coordination.length ? coordination[coordination.length - 1] : null,
  };
}

function passportFor(row, child, post, attendance) {
  const badges = badgesFor(row.id, child.id);
  const status = attendance[child.id] || attendance[String(child.id)] || null;
  return {
    childId: child.id,
    childName: child.name,
    className: child.className,
    attendance: status,
    badges: badges.filter((b) => b.earned),
    missions: badges.length,
    stars: badges.filter((b) => b.earned).length,
    passportCode: `DAP-${String(row.id).padStart(4, '0')}-${String(child.id).padStart(4, '0')}`,
    issuedAt: post.issuedAt || null,
  };
}

/**
 * Detail manajemen satu kunjungan.
 * audience: 'school' (guru/kepala sekolah) | 'venue' | 'admin'.
 * Untuk sekolah, paket persiapan hanya tampil setelah dikirim dan passport
 * hanya tampil setelah diterbitkan.
 */
function detail(row, { audience = 'school' } = {}) {
  const base = summary(row);
  const record = managementModel.getRecord(row.id);
  const pre = record.preVisit || {};
  const edu = record.eduventure || {};
  const post = record.postVisit || {};
  const attendance = edu.attendance || {};
  const participants = participantsOf(row);
  const finalIds = Array.isArray(pre.participantsFinal) && pre.participantsFinal.length
    ? pre.participantsFinal.map(Number)
    : participants.map((p) => p.id);
  const isSchool = audience === 'school';
  const showPre = !isSchool || Boolean(pre.sentAt);
  const showPost = !isSchool || post.passportStatus === 'issued';

  return {
    ...base,
    bookingId: row.id,
    bookingCode: row.booking_code,
    venueName: row.venue_name,
    visitDate: row.visit_date,
    startTime: row.start_time,
    endTime: row.end_time,
    packageName: row.package_name,
    ...schoolOf(row),
    registration: isSchool
      ? { confirmedAt: (record.registration || {}).confirmationSentAt || null, scheduleNote: (record.registration || {}).scheduleNote || null }
      : record.registration || {},
    preVisit: showPre ? {
      available: Boolean(pre.sentAt),
      sentAt: pre.sentAt || null,
      teacherGuide: pre.teacherGuide || (base.managedByKidversa ? '' : null),
      equipment: pre.equipment || [],
      safetyInfo: pre.safetyInfo || [],
      childPrep: pre.childPrep || '',
      participants: participants.filter((p) => finalIds.includes(p.id)),
      ack: pre.ack || null,
    } : { available: false, sentAt: null, participants: [], ack: null },
    eduventure: {
      checkedInAt: row.checked_in_at || null,
      completedAt: row.completed_at || null,
      taskDivision: edu.taskDivision || (base.managedByKidversa ? DEFAULT_TASK_DIVISION : null),
      attendance: participants.map((p) => ({ ...p, status: attendance[p.id] || attendance[String(p.id)] || null })),
      documentation: Array.isArray(edu.documentation) ? edu.documentation : [],
      notes: edu.notes || '',
    },
    postVisit: showPost ? {
      passportStatus: post.passportStatus || 'draft',
      passportIssued: post.passportStatus === 'issued',
      issuedAt: post.issuedAt || null,
      activityRecap: post.activityRecap || '',
      highlights: post.highlights || [],
      recommendations: post.recommendations || [],
      passports: participants.map((child) => passportFor(row, child, post, attendance)),
    } : { passportStatus: 'draft', passportIssued: false, passports: [] },
    coordination: isSchool ? [] : (record.coordination || []),
    defaults: isSchool ? undefined : { preVisit: DEFAULT_PRE_VISIT, taskDivision: DEFAULT_TASK_DIVISION },
  };
}

// ==========================================================================
// OPERASI ADMIN KIDVERSA (khusus kunjungan kidversa_managed)
// ==========================================================================
function requireManagedBooking(id) {
  const row = bookingModel.findById(parseInt(id, 10));
  if (!row) throw fail('Kunjungan tidak ditemukan.', 404, 'BOOKING_NOT_FOUND');
  if (!isManaged(row)) {
    throw fail('Kunjungan ini dikelola langsung oleh pengelola wisata, bukan oleh tim Kidversa.', 409, 'NOT_KIDVERSA_MANAGED');
  }
  return row;
}

function notifySchool(row, status, notes) {
  return notification.notifyStatusChange({
    booking: row,
    status,
    notes: notes || null,
    venueName: row.venue_name,
    phone: row.pic_phone,
  }).catch(() => ({ sent: false }));
}

async function processRegistration(id, { action, notes, scheduleNote, actor = 'Tim Kidversa' } = {}) {
  const row = requireManagedBooking(id);
  const act = String(action || '').trim();
  if (!['confirm', 'revision', 'reject'].includes(act)) throw fail('Aksi registrasi harus confirm, revision, atau reject.');
  if (CLOSED_STATUSES.includes(row.status)) throw fail('Pengajuan ini sudah ditutup.', 409, 'INVALID_TRANSITION');
  if (row.status === 'APPROVED' && act !== 'confirm') {
    throw fail('Kunjungan yang sudah dikonfirmasi tidak dapat dikembalikan ke revisi atau ditolak.', 409, 'INVALID_TRANSITION');
  }
  const text = cleanText(notes, 1000);
  const ts = nowIso();
  const record = managementModel.getRecord(row.id);
  let updated;

  if (act === 'confirm') {
    if (row.session_id && row.venue_local_id) {
      const session = venueModel.findSession(row.session_id, row.venue_local_id);
      if (!session) throw fail('Jadwal kunjungan sudah tidak tersedia di destinasi.', 409, 'SESSION_NOT_FOUND');
      const used = venueModel.bookedForSessionExcept(session.id, row.id);
      if (used + (Number(row.student_count) || 0) > Number(session.quota)) {
        throw fail('Kuota jadwal destinasi tidak mencukupi. Koordinasikan jadwal lain dengan pihak wisata.', 409, 'SESSION_FULL');
      }
    }
    updated = bookingModel.updateVenueStatus(row.id, {
      status: 'APPROVED',
      venueStatus: 'APPROVED',
      venueNotes: text || row.venue_notes || 'Dikonfirmasi oleh tim Kidversa Eduventure Management.',
      visitStatus: row.visit_status && row.visit_status !== 'PENDING' ? row.visit_status : 'SCHEDULED',
      serviceStage: STAGE_KEYS.indexOf(row.service_stage) > STAGE_KEYS.indexOf('pre_visit_prep') ? row.service_stage : 'pre_visit_prep',
    });
    const registration = {
      ...record.registration,
      verifiedAt: (record.registration && record.registration.verifiedAt) || ts,
      verifiedBy: cleanText(actor, 80),
      scheduleLockedAt: ts,
      scheduleNote: cleanText(scheduleNote, 500) || null,
      confirmationSentAt: ts,
      notes: text || null,
    };
    const preVisit = record.preVisit && Object.keys(record.preVisit).length
      ? record.preVisit
      : { ...DEFAULT_PRE_VISIT, sentAt: null };
    managementModel.saveRecord(row.id, { registration, preVisit });
    managementModel.addCoordination(row.id, {
      from: 'kidversa',
      author: actor,
      message: `Jadwal ${row.visit_date || ''} ${row.start_time || ''} dikunci dan konfirmasi dikirim ke sekolah.`
        + (registration.scheduleNote ? ` Catatan jadwal: ${registration.scheduleNote}` : ''),
    });
  } else {
    const status = act === 'revision' ? 'REVISION_REQUIRED' : 'REJECTED';
    updated = bookingModel.updateVenueStatus(row.id, {
      status,
      venueStatus: status,
      venueNotes: text || row.venue_notes,
      visitStatus: status === 'REJECTED' ? 'CANCELLED' : row.visit_status,
      serviceStage: 'registration_confirmation',
    });
    managementModel.saveRecord(row.id, {
      registration: { ...record.registration, verifiedAt: ts, verifiedBy: cleanText(actor, 80), notes: text || null, lastAction: act },
    });
  }
  const notified = await notifySchool(updated, updated.status, text);
  return { booking: updated, notification: notified };
}

function savePreVisit(id, data = {}, { actor = 'Tim Kidversa' } = {}) {
  const row = requireManagedBooking(id);
  if (row.status !== 'APPROVED') throw fail('Konfirmasi pendaftaran dulu sebelum menyusun persiapan kunjungan.', 409, 'NOT_APPROVED');
  const record = managementModel.getRecord(row.id);
  const current = record.preVisit || {};
  const allIds = parseIds(row.child_ids);
  const requested = Array.isArray(data.participantsFinal || data.participants_final)
    ? (data.participantsFinal || data.participants_final).map((v) => parseInt(v, 10)).filter((v) => allIds.includes(v))
    : (current.participantsFinal || allIds);
  const send = data.send === true || data.send === 'true';
  const next = {
    ...current,
    teacherGuide: data.teacherGuide !== undefined ? cleanText(data.teacherGuide, 3000) : (current.teacherGuide || DEFAULT_PRE_VISIT.teacherGuide),
    equipment: data.equipment !== undefined ? cleanList(data.equipment) : (current.equipment || DEFAULT_PRE_VISIT.equipment),
    safetyInfo: data.safetyInfo !== undefined ? cleanList(data.safetyInfo) : (current.safetyInfo || DEFAULT_PRE_VISIT.safetyInfo),
    childPrep: data.childPrep !== undefined ? cleanText(data.childPrep, 1500) : (current.childPrep || DEFAULT_PRE_VISIT.childPrep),
    participantsFinal: requested.length ? requested : allIds,
    preparedBy: cleanText(actor, 80),
    preparedAt: nowIso(),
  };
  if (!next.teacherGuide) throw fail('Panduan guru wajib diisi.');
  if (send) next.sentAt = nowIso();
  managementModel.saveRecord(row.id, { preVisit: next });
  return bookingModel.findById(row.id);
}

function acknowledgePreVisit(row, { status, note, by }) {
  const record = managementModel.getRecord(row.id);
  const pre = record.preVisit || {};
  if (!pre.sentAt) throw fail('Paket persiapan kunjungan belum dikirim oleh tim Kidversa.', 409, 'PRE_VISIT_NOT_SENT');
  if (!['ready', 'need_help'].includes(status)) throw fail('Status kesiapan harus "ready" atau "need_help".');
  const ack = {
    status,
    statusLabel: status === 'ready' ? 'Sekolah siap berangkat' : 'Sekolah membutuhkan bantuan',
    note: cleanText(note, 500) || null,
    by: cleanText(by, 120) || 'Sekolah',
    at: nowIso(),
  };
  managementModel.saveRecord(row.id, { preVisit: { ...pre, ack } });
  if (isManaged(row)) {
    managementModel.addCoordination(row.id, {
      from: 'kidversa',
      author: ack.by,
      message: `Konfirmasi kesiapan sekolah: ${ack.statusLabel}${ack.note ? ` — ${ack.note}` : ''}`,
    });
  }
  return ack;
}

function eduventureAction(id, data = {}, { actor = 'Tim Kidversa' } = {}) {
  const row = requireManagedBooking(id);
  if (row.status !== 'APPROVED') throw fail('Kunjungan belum dikonfirmasi.', 409, 'NOT_APPROVED');
  const action = String(data.action || 'save').trim();
  if (!['check_in', 'save', 'complete'].includes(action)) throw fail('Aksi hari kegiatan harus check_in, save, atau complete.');
  if (row.visit_status === 'COMPLETED' && action !== 'save') throw fail('Kunjungan sudah selesai.', 409, 'ALREADY_COMPLETED');
  const record = managementModel.getRecord(row.id);
  const edu = { ...(record.eduventure || {}) };
  const allIds = parseIds(row.child_ids);

  if (data.attendance && typeof data.attendance === 'object') {
    const attendance = { ...(edu.attendance || {}) };
    Object.entries(data.attendance).forEach(([childId, value]) => {
      const cid = parseInt(childId, 10);
      if (allIds.includes(cid) && ['present', 'absent'].includes(value)) attendance[cid] = value;
    });
    edu.attendance = attendance;
  }
  if (data.taskDivision && typeof data.taskDivision === 'object') {
    edu.taskDivision = {
      venue: cleanList(data.taskDivision.venue, { max: 12 }),
      kidversa: cleanList(data.taskDivision.kidversa, { max: 12 }),
    };
  } else if (!edu.taskDivision) {
    edu.taskDivision = DEFAULT_TASK_DIVISION;
  }
  if (data.notes !== undefined) edu.notes = cleanText(data.notes, 2000);
  const doc = data.documentation;
  if (doc && (doc.title || doc.summary)) {
    const title = cleanText(doc.title, 160);
    const docSummary = cleanText(doc.summary, 1500);
    if (!title && !docSummary) throw fail('Dokumentasi memerlukan judul atau ringkasan.');
    const photoUrl = cleanText(doc.photoUrl, 500);
    if (photoUrl && !/^https?:\/\//i.test(photoUrl)) throw fail('Tautan foto dokumentasi harus diawali http:// atau https://');
    edu.documentation = [...(Array.isArray(edu.documentation) ? edu.documentation : []), {
      id: Date.now(),
      title: title || 'Dokumentasi kegiatan',
      summary: docSummary,
      photoUrl: photoUrl || null,
      by: cleanText(actor, 80),
      at: nowIso(),
    }].slice(-60);
  }

  const ts = nowIso();
  const updates = {};
  if (action === 'check_in') {
    updates.visitStatus = 'CHECKED_IN';
    updates.checkedInAt = row.checked_in_at || ts;
    updates.serviceStage = 'eduventure_day';
    edu.registrationOpenedAt = edu.registrationOpenedAt || ts;
  }
  if (action === 'complete') {
    updates.visitStatus = 'COMPLETED';
    updates.completedAt = ts;
    if (!row.checked_in_at) updates.checkedInAt = ts;
    updates.serviceStage = 'post_visit_record';
    updates.facilitatorNotes = edu.notes || row.facilitator_notes;
  }
  managementModel.saveRecord(row.id, { eduventure: edu });
  return Object.keys(updates).length ? bookingModel.updateVenueStatus(row.id, updates) : bookingModel.findById(row.id);
}

function savePostVisit(id, data = {}, { actor = 'Tim Kidversa' } = {}) {
  const row = requireManagedBooking(id);
  const issue = data.issue === true || data.issue === 'true';
  if (issue && row.visit_status !== 'COMPLETED') {
    throw fail('Eduventure Journey Digital diterbitkan setelah hari kegiatan selesai.', 409, 'VISIT_NOT_COMPLETED');
  }
  const record = managementModel.getRecord(row.id);
  const post = { ...(record.postVisit || {}) };
  if (data.activityRecap !== undefined) post.activityRecap = cleanText(data.activityRecap, 3000);
  if (data.highlights !== undefined) post.highlights = cleanList(data.highlights, { max: 12 });
  if (data.recommendations !== undefined) post.recommendations = cleanList(data.recommendations, { max: 12 });
  if (issue) {
    if (!post.activityRecap) throw fail('Isi rekap aktivitas sebelum menerbitkan Eduventure Journey Digital.');
    post.passportStatus = 'issued';
    post.issuedAt = post.issuedAt || nowIso();
    post.issuedBy = cleanText(actor, 80);
  } else if (!post.passportStatus) {
    post.passportStatus = 'draft';
  }

  // Tahap 6: rekomendasi pertama otomatis menjadi tindak lanjut di CRM sekolah.
  const school = schoolOf(row);
  if (issue && !post.engagementId && school.schoolName) {
    const first = (post.recommendations || [])[0];
    const engagement = managementModel.createEngagement({
      schoolId: school.schoolId,
      schoolName: school.schoolName,
      bookingId: row.id,
      kind: 'next_visit',
      title: first || `Rencana kunjungan lanjutan setelah ${row.venue_name || 'kunjungan'}`,
      notes: `Tindak lanjut otomatis dari Post-Visit Learning Record ${row.booking_code || ''}.`.trim(),
      status: 'planned',
      shareWithSchool: true,
    }, { createdBy: actor });
    post.engagementId = engagement.id;
  }
  managementModel.saveRecord(row.id, { postVisit: post });
  if (issue) return bookingModel.updateVenueStatus(row.id, { serviceStage: 'school_engagement' });
  return bookingModel.findById(row.id);
}

function listManagedBookings({ stage = null } = {}) {
  const rows = getDatabase().prepare(`
    SELECT * FROM booking_requests
    WHERE management_mode = 'kidversa_managed'
    ORDER BY COALESCE(visit_date, created_at) DESC, id DESC
    LIMIT 500
  `).all();
  return rows
    .filter((row) => !stage || stageOf(row) === stage)
    .map((row) => ({
      id: row.id,
      bookingCode: row.booking_code,
      venueName: row.venue_name,
      venueId: row.venue_local_id,
      visitDate: row.visit_date,
      startTime: row.start_time,
      packageName: row.package_name,
      studentCount: row.student_count,
      status: row.status,
      visitStatus: row.visit_status,
      picName: row.pic_name,
      picPhone: row.pic_phone,
      createdAt: row.created_at,
      ...schoolOf(row),
      management: summary(row),
    }));
}

/** CRM sekolah: riwayat kunjungan per sekolah + tindak lanjut. */
function schoolRelationships() {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT b.*, t.school_id AS t_school_id, t.school_name AS t_school_name, t.city AS t_city
    FROM booking_requests b
    JOIN portal_teachers t ON t.id = b.teacher_id
    WHERE b.venue_local_id IS NOT NULL
    ORDER BY b.visit_date DESC
  `).all();
  const engagements = managementModel.listEngagements();
  const map = new Map();
  const keyOf = (id, name) => (id ? `id:${id}` : `name:${String(name || '').toLowerCase()}`);
  const ensure = (id, name, city) => {
    const key = keyOf(id, name);
    if (!map.has(key)) {
      map.set(key, {
        schoolId: id || null,
        schoolName: name || 'Sekolah',
        city: city || '',
        totalVisits: 0,
        completedVisits: 0,
        managedVisits: 0,
        lastVisitDate: null,
        nextVisitDate: null,
        venues: [],
        engagements: [],
      });
    }
    return map.get(key);
  };
  const today = new Date().toISOString().slice(0, 10);
  rows.forEach((row) => {
    if (CLOSED_STATUSES.includes(row.status)) return;
    const item = ensure(row.t_school_id, row.t_school_name, row.t_city);
    item.totalVisits += 1;
    if (row.visit_status === 'COMPLETED') {
      item.completedVisits += 1;
      if (!item.lastVisitDate || row.visit_date > item.lastVisitDate) item.lastVisitDate = row.visit_date;
    } else if (row.visit_date && row.visit_date >= today
      && (!item.nextVisitDate || row.visit_date < item.nextVisitDate)) {
      item.nextVisitDate = row.visit_date;
    }
    if (isManaged(row)) item.managedVisits += 1;
    if (row.venue_name && !item.venues.includes(row.venue_name)) item.venues.push(row.venue_name);
  });
  engagements.forEach((eng) => {
    const item = ensure(eng.schoolId, eng.schoolName, '');
    item.engagements.push(eng);
  });
  return Array.from(map.values()).map((item) => {
    const open = item.engagements.filter((e) => !['done', 'declined'].includes(e.status));
    const nextFollowUp = open
      .filter((e) => e.scheduledDate)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0] || null;
    let engagementStatus = 'baru';
    if (item.engagements.some((e) => e.status === 'scheduled' || e.status === 'interested')) engagementStatus = 'aktif';
    else if (open.length) engagementStatus = 'tindak_lanjut';
    else if (item.completedVisits > 0) engagementStatus = 'perlu_follow_up';
    return {
      ...item,
      openFollowUps: open.length,
      nextFollowUp,
      engagementStatus,
      engagementStatusLabel: {
        baru: 'Sekolah Baru',
        aktif: 'Engagement Aktif',
        tindak_lanjut: 'Ada Tindak Lanjut',
        perlu_follow_up: 'Perlu Follow-up',
      }[engagementStatus],
    };
  }).sort((a, b) => String(b.lastVisitDate || b.nextVisitDate || '').localeCompare(String(a.lastVisitDate || a.nextVisitDate || '')));
}

/**
 * Eduventure Journey Digital untuk orang tua: semua kunjungan wisata anak yang
 * sudah selesai. Kunjungan Dikelola Kidversa memakai rekap & rekomendasi yang diterbitkan
 * Admin; kunjungan Dikelola Wisata memakai data raport kunjungan (tanpa AI).
 */
function passportsForChild(child) {
  try {
    const db = getDatabase();
    const rows = db.prepare(`
      SELECT * FROM booking_requests
      WHERE venue_local_id IS NOT NULL AND visit_status = 'COMPLETED'
        AND (child_ids LIKE ? OR child_ids LIKE ? OR child_ids LIKE ? OR child_ids = ?)
      ORDER BY visit_date DESC
    `).all(`[${child.id},%`, `%,${child.id},%`, `%,${child.id}]`, `[${child.id}]`)
      .filter((row) => parseIds(row.child_ids).includes(Number(child.id)));

    return rows.map((row) => {
      const managed = isManaged(row);
      const record = managementModel.getRecord(row.id);
      const post = record.postVisit || {};
      const edu = record.eduventure || {};
      const raport = db.prepare('SELECT status_kesiapsiagaan, ringkasan_capaian, rekomendasi_json, generated_at FROM portal_raports WHERE booking_id = ? AND child_id = ?')
        .get(row.id, child.id);
      if (managed && post.passportStatus !== 'issued') return null;
      if (!managed && !raport) return null;
      const passport = passportFor(row, { id: child.id, name: child.name, className: child.class_name }, post, edu.attendance || {});
      const docs = Array.isArray(edu.documentation) ? edu.documentation : [];
      const raportRecs = raport ? parseJson(raport.rekomendasi_json, []) : [];
      return {
        bookingId: row.id,
        bookingCode: row.booking_code,
        passportCode: passport.passportCode,
        venueName: row.venue_name,
        packageName: row.package_name,
        visitDate: row.visit_date,
        managedByKidversa: managed,
        managedLabel: managed ? 'Dikelola Kidversa' : 'Dikelola Wisata',
        issuedAt: managed ? post.issuedAt : (raport ? raport.generated_at : null),
        attendance: passport.attendance,
        activityRecap: managed ? (post.activityRecap || '') : (raport ? raport.ringkasan_capaian : ''),
        highlights: managed ? (post.highlights || []) : [],
        status: raport ? raport.status_kesiapsiagaan : null,
        badges: passport.badges,
        stars: passport.stars,
        missions: passport.missions,
        documentation: docs.slice(-3).map((d) => ({ title: d.title, summary: d.summary, photoUrl: d.photoUrl || null, at: d.at })),
        recommendations: managed
          ? (post.recommendations || [])
          : raportRecs.map((r) => (typeof r === 'string' ? r : (r && (r.text || r.rekomendasi || r.judul)) || '')).filter(Boolean).slice(0, 5),
      };
    }).filter(Boolean);
  } catch (err) {
    return [];
  }
}

function metaPayload() {
  return {
    brand: BRAND,
    services: SERVICES,
    stages: STAGES,
    managementModes: Object.values(MANAGEMENT_MODES),
    engagementKinds: ENGAGEMENT_KINDS,
    engagementStatuses: ENGAGEMENT_STATUSES,
  };
}

module.exports = {
  isManaged,
  stageOf,
  timeline,
  summary,
  detail,
  requireManagedBooking,
  processRegistration,
  savePreVisit,
  acknowledgePreVisit,
  eduventureAction,
  savePostVisit,
  listManagedBookings,
  schoolRelationships,
  passportsForChild,
  metaPayload,
  schoolOf,
  participantsOf,
  CLOSED_STATUSES,
};
