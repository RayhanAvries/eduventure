const managementModel = require('../models/avries.model');
const managementService = require('../services/avries.service');
const managementPdf = require('../services/avries-pdf.service');
const bookingModel = require('../models/booking.model');
const venueModel = require('../models/venue.model');
const subscriptionModel = require('../models/subscription.model');
const { MANAGEMENT_MODES } = require('../data/avries');

/**
 * ManagementController - Kidversa School Eduventure Management.
 *
 *   Pengelola wisata : /api/v1/venue/management-service, koordinasi kunjungan
 *   Admin Kidversa   : /api/v1/admin/eduventure/... (paket, verifikasi, 6 tahap, CRM)
 *   Guru             : /api/v1/bookings/:id/eduventure-service, engagement sekolah
 *   Kepala sekolah   : /api/v1/headmaster/eduventure/...
 */

function sendError(res, err, next) {
  if (err && err.statusCode && err.statusCode < 500) {
    return res.status(err.statusCode).json({ success: false, code: err.code || 'REQUEST_INVALID', message: err.message });
  }
  return next(err);
}

function bad(res, code, message, status = 400) {
  return res.status(status).json({ success: false, code, message });
}

function asInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

// ==========================================================================
// PENGELOLA WISATA
// ==========================================================================
function managementOverview(venueRow) {
  const venue = venueModel.shapeVenue(venueRow);
  const orders = managementModel.listOrders({ venueId: venueRow.id, limit: 50 });
  const open = managementModel.openOrderForVenue(venueRow.id);
  const activePlan = venueRow.management_plan_id ? managementModel.findPlan(String(venueRow.management_plan_id)) : null;
  const serviceActive = Boolean(venueRow.management_expires_at && String(venueRow.management_expires_at) > new Date().toISOString());
  return {
    venue,
    mode: venue.managementMode,
    savedMode: venue.managementModeSaved,
    serviceActive,
    activePlan: activePlan ? managementModel.shapePlan(activePlan) : null,
    expiresAt: venueRow.management_expires_at || null,
    changedAt: venueRow.management_changed_at || null,
    canSwitchToKidversa: serviceActive,
    modes: Object.values(MANAGEMENT_MODES),
    plans: managementModel.listPlans(),
    paymentMethods: managementModel.paymentMethods(),
    bankAccounts: subscriptionModel.listBankAccounts({ includeInactive: false }),
    activeInvoice: open ? managementModel.shapeOrder(open) : null,
    orders: orders.map((row) => managementModel.shapeOrder(row, { includeProofImage: false })),
  };
}

/** GET /api/v1/venue/management-service */
function venueManagementService(req, res, next) {
  try {
    res.json({ success: true, data: managementOverview(venueModel.findVenueById(req.venue.id)) });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/management-service/order */
function venueOrderService(req, res, next) {
  try {
    const body = req.body || {};
    const order = managementModel.createOrder({
      venueId: req.venue.id,
      managerId: req.venueManager.id,
      plan: body.plan_code || body.planCode || body.plan_id || body.planId,
      paymentMethod: body.payment_method || body.paymentMethod,
      payerName: body.payer_name || body.payerName || req.venueManager.name,
      payerPhone: body.payer_phone || body.payerPhone || req.venueManager.phone,
      notes: body.notes,
    });
    res.status(201).json({
      success: true,
      data: {
        order: managementModel.shapeOrder(order),
        overview: managementOverview(venueModel.findVenueById(req.venue.id)),
        message: `Invoice ${order.invoice_number} terbit.`,
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/management-service/confirm  (body: order_id opsional) */
function venueConfirmService(req, res, next) {
  try {
    const body = req.body || {};
    let orderId = asInt(body.order_id || body.orderId || req.params.id);
    if (!orderId) {
      const open = managementModel.openOrderForVenue(req.venue.id);
      if (!open) return bad(res, 'ORDER_NOT_FOUND', 'Tidak ada invoice jasa manajemen yang menunggu pembayaran.', 404);
      orderId = open.id;
    }
    const order = managementModel.confirmOrder(orderId, req.venue.id, body);
    res.json({
      success: true,
      data: {
        order: managementModel.shapeOrder(order),
        overview: managementOverview(venueModel.findVenueById(req.venue.id)),
        message: 'Bukti terkirim. Menunggu verifikasi Admin.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/management-service/orders/:id/cancel */
function venueCancelService(req, res, next) {
  try {
    const order = managementModel.cancelOrder(asInt(req.params.id), req.venue.id);
    res.json({
      success: true,
      data: {
        order: managementModel.shapeOrder(order),
        overview: managementOverview(venueModel.findVenueById(req.venue.id)),
        message: 'Invoice dibatalkan.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/management-service/redeem  { code } */
function venueRedeemCode(req, res, next) {
  try {
    const order = managementModel.redeemVoucher({
      venueId: req.venue.id,
      managerId: req.venueManager.id,
      code: (req.body || {}).code,
      payerName: req.venueManager.name,
    });
    res.status(201).json({
      success: true,
      data: {
        order: managementModel.shapeOrder(order),
        overview: managementOverview(venueModel.findVenueById(req.venue.id)),
        message: `Kode diterima. Jasa manajemen gratis aktif sampai ${String(order.period_end).slice(0, 10)}.`,
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** PUT /api/v1/venue/management-service/mode */
function venueSetMode(req, res, next) {
  try {
    const mode = String((req.body || {}).mode || '').trim();
    managementModel.setVenueMode(req.venue.id, mode);
    const overview = managementOverview(venueModel.findVenueById(req.venue.id));
    res.json({
      success: true,
      data: {
        ...overview,
        message: mode === 'kidversa_managed'
          ? 'Dikelola Kidversa aktif untuk pengajuan berikutnya.'
          : 'Dikelola Wisata aktif untuk pengajuan berikutnya.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** POST /api/v1/venue/bookings/:id/coordination */
function venueAddCoordination(req, res, next) {
  try {
    const row = bookingModel.findByIdForVenue(asInt(req.params.id), req.venue.id);
    if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
    managementModel.addCoordination(row.id, {
      from: 'venue',
      author: `${req.venueManager.name} (${req.venue.name})`,
      message: (req.body || {}).message,
    });
    res.status(201).json({
      success: true,
      data: { management: managementService.detail(row, { audience: 'venue' }), message: 'Catatan terkirim ke Kidversa.' },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

// ==========================================================================
// ADMIN KIDVERSA
// ==========================================================================
function adminActor(req) {
  return String((req.body && req.body.actor) || req.headers['x-admin-name'] || 'Tim Kidversa').slice(0, 80);
}

/** GET /api/v1/admin/eduventure/management */
function adminManagementOverview(req, res, next) {
  try {
    const orders = managementModel.listOrders({ status: req.query.status || null });
    const venues = venueModel.listVenues().map((venue) => {
      const row = venueModel.findVenueById(venue.id);
      const plan = row.management_plan_id ? managementModel.findPlan(String(row.management_plan_id)) : null;
      return {
        id: venue.id,
        code: venue.code,
        name: venue.name,
        city: venue.city,
        status: venue.status,
        managementMode: venue.managementMode,
        managementLabel: venue.managementLabel,
        managementExpiresAt: venue.managementExpiresAt,
        planName: plan ? plan.name : null,
        managedBookings: bookingModel.listByVenue(venue.id, { limit: 500 })
          .filter((b) => b.management_mode === 'kidversa_managed').length,
      };
    });
    const shaped = orders.map((row) => managementModel.shapeOrder(row));
    res.json({
      success: true,
      data: {
        plans: managementModel.listPlans({ includeInactive: true }),
        vouchers: managementModel.listVouchers(),
        maxMonths: managementModel.MAX_MONTHS,
        orders: shaped,
        venues,
        stats: {
          waitingVerification: shaped.filter((o) => o.status === 'waiting_verification').length,
          pending: shaped.filter((o) => o.status === 'pending').length,
          paid: shaped.filter((o) => o.status === 'paid').length,
          revenue: shaped.filter((o) => o.status === 'paid').reduce((sum, o) => sum + o.totalAmount, 0),
          freeActivations: shaped.filter((o) => o.isFree).length,
          kidversaManagedVenues: venues.filter((v) => v.managementMode === 'kidversa_managed').length,
          selfManagedVenues: venues.filter((v) => v.managementMode !== 'kidversa_managed').length,
        },
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminCreatePlan(req, res, next) {
  try {
    res.status(201).json({ success: true, data: { plan: managementModel.createPlan(req.body || {}), message: 'Paket ditambahkan.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminUpdatePlan(req, res, next) {
  try {
    res.json({ success: true, data: { plan: managementModel.updatePlan(asInt(req.params.id), req.body || {}), message: 'Paket jasa diperbarui.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminDeletePlan(req, res, next) {
  try {
    const result = managementModel.deletePlan(asInt(req.params.id));
    res.json({
      success: true,
      data: {
        ...result,
        message: result.deleted ? 'Paket jasa dihapus.' : 'Paket sudah pernah dipesan, jadi dinonaktifkan agar riwayat invoice tetap utuh.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminCreateVoucher(req, res, next) {
  try {
    res.status(201).json({ success: true, data: { voucher: managementModel.createVoucher(req.body || {}), message: 'Kode gratis dibuat.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminUpdateVoucher(req, res, next) {
  try {
    res.json({ success: true, data: { voucher: managementModel.updateVoucher(asInt(req.params.id), req.body || {}), message: 'Kode diperbarui.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminDeleteVoucher(req, res, next) {
  try {
    const result = managementModel.deleteVoucher(asInt(req.params.id));
    res.json({
      success: true,
      data: { ...result, message: result.deleted ? 'Kode dihapus.' : 'Kode sudah dipakai, jadi dinonaktifkan.' },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminVerifyOrder(req, res, next) {
  try {
    const order = managementModel.verifyOrder(asInt(req.params.id), { verifiedBy: adminActor(req), notes: (req.body || {}).notes });
    res.json({
      success: true,
      data: {
        order: managementModel.shapeOrder(order),
        message: `${order.invoice_number} lunas. ${order.venue_name || 'Wisata'} Dikelola Kidversa sampai ${String(order.period_end).slice(0, 10)}.`,
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminRejectOrder(req, res, next) {
  try {
    const order = managementModel.rejectOrder(asInt(req.params.id), { verifiedBy: adminActor(req), reason: (req.body || {}).reason });
    res.json({ success: true, data: { order: managementModel.shapeOrder(order), message: 'Bukti pembayaran ditolak dan pengelola wisata diminta memperbaiki.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** GET /api/v1/admin/eduventure/bookings?stage= */
function adminListBookings(req, res, next) {
  try {
    const stage = String(req.query.stage || '').trim() || null;
    const all = managementService.listManagedBookings();
    const counts = {};
    all.forEach((item) => { counts[item.management.stage] = (counts[item.management.stage] || 0) + 1; });
    res.json({
      success: true,
      data: {
        bookings: stage ? all.filter((item) => item.management.stage === stage) : all,
        counts,
        total: all.length,
        meta: managementService.metaPayload(),
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminBookingDetail(req, res, next) {
  try {
    const row = managementService.requireManagedBooking(req.params.id);
    res.json({ success: true, data: { management: managementService.detail(row, { audience: 'admin' }) } });
  } catch (err) {
    sendError(res, err, next);
  }
}

async function adminRegistration(req, res, next) {
  try {
    const body = req.body || {};
    const result = await managementService.processRegistration(req.params.id, {
      action: body.action,
      notes: body.notes,
      scheduleNote: body.schedule_note || body.scheduleNote,
      actor: adminActor(req),
    });
    res.json({
      success: true,
      data: {
        management: managementService.detail(result.booking, { audience: 'admin' }),
        booking: { id: result.booking.id, status: result.booking.status, visitStatus: result.booking.visit_status },
        notification: result.notification,
        message: {
          APPROVED: 'Pendaftaran dikonfirmasi, jadwal dikunci, dan sekolah menerima konfirmasi.',
          REVISION_REQUIRED: 'Sekolah diminta memperbaiki pengajuan.',
          REJECTED: 'Pengajuan ditolak.',
        }[result.booking.status] || 'Status diperbarui.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminPreVisit(req, res, next) {
  try {
    const row = managementService.savePreVisit(req.params.id, req.body || {}, { actor: adminActor(req) });
    const sent = (req.body || {}).send === true || (req.body || {}).send === 'true';
    res.json({
      success: true,
      data: {
        management: managementService.detail(row, { audience: 'admin' }),
        message: sent ? 'Paket Pre-Visit Preparation terkirim ke guru dan kepala sekolah.' : 'Draf persiapan kunjungan tersimpan.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminEduventure(req, res, next) {
  try {
    const row = managementService.eduventureAction(req.params.id, req.body || {}, { actor: adminActor(req) });
    const action = (req.body || {}).action || 'save';
    res.json({
      success: true,
      data: {
        management: managementService.detail(row, { audience: 'admin' }),
        message: {
          check_in: 'Registrasi peserta dibuka dan kunjungan ditandai check-in.',
          complete: 'Hari kegiatan selesai. Lanjutkan ke Post-Visit Learning Record.',
          save: 'Catatan hari kegiatan tersimpan.',
        }[action],
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminPostVisit(req, res, next) {
  try {
    const row = managementService.savePostVisit(req.params.id, req.body || {}, { actor: adminActor(req) });
    const issued = (req.body || {}).issue === true || (req.body || {}).issue === 'true';
    res.json({
      success: true,
      data: {
        management: managementService.detail(row, { audience: 'admin' }),
        message: issued
          ? 'Eduventure Journey Digital terbit untuk sekolah dan orang tua. Tindak lanjut sekolah tercatat di CRM.'
          : 'Draf catatan pasca-kunjungan tersimpan.',
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminCoordination(req, res, next) {
  try {
    const row = managementService.requireManagedBooking(req.params.id);
    managementModel.addCoordination(row.id, { from: 'kidversa', author: adminActor(req), message: (req.body || {}).message });
    res.status(201).json({
      success: true,
      data: { management: managementService.detail(row, { audience: 'admin' }), message: 'Catatan koordinasi terkirim ke pengelola wisata.' },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

/** GET /api/v1/admin/eduventure/schools - CRM sekolah */
function adminSchools(req, res, next) {
  try {
    const schools = managementService.schoolRelationships();
    res.json({
      success: true,
      data: {
        schools,
        stats: {
          schools: schools.length,
          openFollowUps: schools.reduce((sum, s) => sum + s.openFollowUps, 0),
          needFollowUp: schools.filter((s) => s.engagementStatus === 'perlu_follow_up').length,
          active: schools.filter((s) => s.engagementStatus === 'aktif').length,
        },
        meta: managementService.metaPayload(),
      },
    });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminCreateEngagement(req, res, next) {
  try {
    const engagement = managementModel.createEngagement(req.body || {}, { createdBy: adminActor(req) });
    res.status(201).json({ success: true, data: { engagement, message: 'Tindak lanjut sekolah tercatat.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminUpdateEngagement(req, res, next) {
  try {
    const engagement = managementModel.updateEngagement(asInt(req.params.id), req.body || {});
    res.json({ success: true, data: { engagement, message: 'Tindak lanjut diperbarui.' } });
  } catch (err) {
    sendError(res, err, next);
  }
}

function adminDeleteEngagement(req, res, next) {
  try {
    res.json({ success: true, data: managementModel.deleteEngagement(asInt(req.params.id)) });
  } catch (err) {
    sendError(res, err, next);
  }
}

// ==========================================================================
// SEKOLAH: GURU & KEPALA SEKOLAH
// ==========================================================================
function teacherBooking(req) {
  const id = asInt(req.params.bookingId);
  const own = bookingModel.findByIdForTeacher(id, req.teacher.id);
  if (own) return own;
  return req.teacher.school_id ? bookingModel.findByIdForSchool(id, req.teacher.school_id) : null;
}

function headmasterBooking(req) {
  const id = asInt(req.params.bookingId);
  return req.headmaster.school_id
    ? bookingModel.findByIdForSchool(id, req.headmaster.school_id)
    : bookingModel.findByIdForTeacher(id, req.headmaster.teacher_id);
}

function schoolDetailHandler(resolve) {
  return (req, res, next) => {
    try {
      const row = resolve(req);
      if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
      res.json({ success: true, data: { management: managementService.detail(row, { audience: 'school' }), meta: managementService.metaPayload() } });
    } catch (err) {
      sendError(res, err, next);
    }
  };
}

function schoolPdfHandler(resolve) {
  return async (req, res, next) => {
    try {
      const row = resolve(req);
      if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
      const detail = managementService.detail(row, { audience: 'school' });
      if (!detail.preVisit.available) {
        return bad(res, 'PRE_VISIT_NOT_SENT', 'Paket persiapan kunjungan belum tersedia.', 409);
      }
      const buffer = await managementPdf.buildPreVisitBuffer(detail);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="PreVisit-${row.booking_code || row.id}.pdf"`);
      res.send(buffer);
    } catch (err) {
      sendError(res, err, next);
    }
  };
}

function schoolAckHandler(resolve, whoOf) {
  return (req, res, next) => {
    try {
      const row = resolve(req);
      if (!row) return bad(res, 'BOOKING_NOT_FOUND', 'Kunjungan tidak ditemukan.', 404);
      const body = req.body || {};
      const ack = managementService.acknowledgePreVisit(row, { status: body.status, note: body.note, by: whoOf(req) });
      res.json({
        success: true,
        data: { ack, management: managementService.detail(bookingModel.findById(row.id), { audience: 'school' }), message: 'Kesiapan terkirim.' },
      });
    } catch (err) {
      sendError(res, err, next);
    }
  };
}

function schoolEngagementsHandler(schoolIdOf) {
  return (req, res, next) => {
    try {
      const schoolId = schoolIdOf(req);
      res.json({
        success: true,
        data: {
          engagements: schoolId ? managementModel.listEngagements({ schoolId, sharedOnly: true }) : [],
          meta: managementService.metaPayload(),
        },
      });
    } catch (err) {
      sendError(res, err, next);
    }
  };
}

function schoolRespondHandler(schoolIdOf, whoOf) {
  return (req, res, next) => {
    try {
      const schoolId = schoolIdOf(req);
      if (!schoolId) return bad(res, 'SCHOOL_REQUIRED', 'Akun belum terhubung ke sekolah.', 409);
      const body = req.body || {};
      const engagement = managementModel.respondEngagement(asInt(req.params.id), schoolId, {
        response: body.response,
        note: body.note,
        by: whoOf(req),
      });
      res.json({ success: true, data: { engagement, message: 'Tanggapan terkirim.' } });
    } catch (err) {
      sendError(res, err, next);
    }
  };
}

const teacherWho = (req) => `${req.teacher.name} (Guru)`;
const headmasterWho = (req) => `${req.headmaster.name || 'Kepala Sekolah'} (Kepala Sekolah)`;
const teacherSchool = (req) => req.teacher.school_id || null;
const headmasterSchool = (req) => req.headmaster.school_id || null;

module.exports = {
  // pengelola wisata
  venueManagementService,
  venueOrderService,
  venueConfirmService,
  venueCancelService,
  venueSetMode,
  venueRedeemCode,
  venueAddCoordination,
  // admin
  adminManagementOverview,
  adminCreatePlan,
  adminUpdatePlan,
  adminDeletePlan,
  adminCreateVoucher,
  adminUpdateVoucher,
  adminDeleteVoucher,
  adminVerifyOrder,
  adminRejectOrder,
  adminListBookings,
  adminBookingDetail,
  adminRegistration,
  adminPreVisit,
  adminEduventure,
  adminPostVisit,
  adminCoordination,
  adminSchools,
  adminCreateEngagement,
  adminUpdateEngagement,
  adminDeleteEngagement,
  // guru
  teacherDetail: schoolDetailHandler(teacherBooking),
  teacherPreVisitPdf: schoolPdfHandler(teacherBooking),
  teacherAck: schoolAckHandler(teacherBooking, teacherWho),
  teacherEngagements: schoolEngagementsHandler(teacherSchool),
  teacherRespond: schoolRespondHandler(teacherSchool, teacherWho),
  // kepala sekolah
  headmasterDetail: schoolDetailHandler(headmasterBooking),
  headmasterPreVisitPdf: schoolPdfHandler(headmasterBooking),
  headmasterAck: schoolAckHandler(headmasterBooking, headmasterWho),
  headmasterEngagements: schoolEngagementsHandler(headmasterSchool),
  headmasterRespond: schoolRespondHandler(headmasterSchool, headmasterWho),
};
