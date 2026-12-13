const teacherMemberModel = require('../models/teacher-member.model');
const subscriptionModel = require('../models/subscription.model');
const authController = require('./auth.controller');
const schoolModel = require('../models/school.model');

/** Status paket sekolah guru (Rapor Perilaku & Deteksi dibeli Kepala Sekolah). */
function schoolPlanOf(teacher) {
  if (!teacher || !teacher.school_id) return { hasSchool: false, isPaid: false, features: {} };
  const school = schoolModel.findById(teacher.school_id);
  if (!school) return { hasSchool: false, isPaid: false, features: {} };
  const pub = schoolModel.toPublicSchool(school);
  return {
    hasSchool: true,
    schoolName: school.name,
    isPaid: Boolean(pub.isPaid),
    activePlanCode: pub.activePlanCode || 'free',
    licenseExpiresAt: pub.licenseExpiresAt || null,
    features: subscriptionModel.resolveSchoolFeatureAccess(pub),
  };
}

/**
 * TeacherMemberController - Membership Eksklusif Guru (Silver, Gold, Platinum),
 * akses E-Book Google Books, webinar, diskon Pelatihan Guru Pemandu, dan Katalog &
 * Checkout Merchandise.
 *
 * Seluruh endpoint memakai `requireTeacher` (akun guru `portal_teachers`),
 * bukan kepala sekolah (`/kepala-sekolah`).
 */

/** GET /api/v1/teacher-member/overview */
function overview(req, res, next) {
  try {
    const teacher = req.teacher;
    const membership = teacherMemberModel.resolveMembership(teacher);
    const plans = teacherMemberModel.listPlans();
    const config = teacherMemberModel.getConfig();
    const bankAccounts = subscriptionModel.listBankAccounts({ includeInactive: false });
    const paymentMethods = bankAccounts;
    const ebooks = teacherMemberModel.listEbooksForTeacher(teacher);
    const webinars = teacherMemberModel.listWebinarsForTeacher(teacher);
    const merchandise = teacherMemberModel.listMerchandise({
      discountPct: membership.isMemberActive ? membership.merchandiseDiscountPct : 0,
    });
    const transactions = teacherMemberModel.listTransactionsByTeacher(teacher.id);
    const orders = teacherMemberModel.listMerchOrdersByTeacher(teacher.id);
    const referralStats = teacherMemberModel.referralStatsForTeacher(teacher.id);
    const trainingFee = teacherMemberModel.computeTrainingFee(teacher);

    res.json({
      success: true,
      data: {
        teacher: authController.publicTeacher(teacher),
        membership,
        plans,
        config,
        bankAccounts,
        paymentMethods,
        ebooks,
        webinars,
        merchandise,
        transactions,
        orders,
        referralStats,
        trainingFee,
        schoolPlan: schoolPlanOf(teacher),
        cardToken: teacherMemberModel.ensureCardToken(teacher.id),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/teacher-member/checkout */
function checkout(req, res, next) {
  try {
    const body = req.body || {};
    const tx = teacherMemberModel.createMembershipCheckout({
      teacher: req.teacher,
      planCode: body.plan_code || body.planCode,
      paymentMethod: body.payment_method || body.paymentMethod,
      referralCode: body.referral_code || body.referralCode || '',
      payerName: body.payer_name || body.payerName || req.teacher.name,
      payerEmail: body.payer_email || body.payerEmail || req.teacher.email,
      payerPhone: body.payer_phone || body.payerPhone || req.teacher.phone,
      notes: body.notes,
      senderBank: body.sender_bank || body.senderBank,
      senderAccountName: body.sender_account_name || body.senderAccountName,
      proofReference: body.proof_reference || body.proofReference,
      proofNote: body.proof_note || body.proofNote,
      proofImage: body.proof_image || body.proofImage,
      paidAmountReported: body.paid_amount_reported || body.paidAmountReported,
      transferDate: body.transfer_date || body.transferDate,
    });

    const msg = tx.status === 'waiting_verification'
      ? `Tagihan ${tx.invoiceNumber} & bukti pembayaran berhasil dikirim! Admin Kidversa akan segera memeriksa & meng-ACC.`
      : `Tagihan ${tx.invoiceNumber} berhasil dibuat. Selesaikan transfer & unggah bukti pembayaran agar Admin dapat meng-ACC.`;

    res.status(201).json({
      success: true,
      data: {
        transaction: tx,
        message: msg,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MEMBER_CHECKOUT_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/teacher-member/transactions/:id/confirm */
function confirmTransaction(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const tx = teacherMemberModel.confirmMembershipPayment(id, req.teacher.id, {
      senderBank: body.sender_bank || body.senderBank,
      senderAccountName: body.sender_account_name || body.senderAccountName,
      proofReference: body.proof_reference || body.proofReference,
      proofNote: body.proof_note || body.proofNote,
      proofImage: body.proof_image || body.proofImage,
      paidAmountReported: body.paid_amount_reported || body.paidAmountReported,
      transferDate: body.transfer_date || body.transferDate,
    });

    res.json({
      success: true,
      data: {
        transaction: tx,
        message: 'Konfirmasi pembayaran dikirim. Admin Kidversa akan segera memverifikasi.',
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MEMBER_CONFIRM_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/teacher-member/transactions/:id/cancel */
function cancelTransaction(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const tx = teacherMemberModel.cancelMembershipTx(id, req.teacher.id);
    res.json({
      success: true,
      data: {
        transaction: tx,
        message: `Tagihan ${tx.invoiceNumber} dibatalkan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MEMBER_CANCEL_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/teacher-member/merchandise/orders */
function createMerchOrder(req, res, next) {
  try {
    const body = req.body || {};
    const order = teacherMemberModel.createMerchandiseOrder({
      teacher: req.teacher,
      items: body.items,
      paymentMethod: body.payment_method || body.paymentMethod,
      recipientName: body.recipient_name || body.recipientName || req.teacher.name,
      recipientPhone: body.recipient_phone || body.recipientPhone || req.teacher.phone,
      shippingAddress: body.shipping_address || body.shippingAddress,
      notes: body.notes,
    });

    res.status(201).json({
      success: true,
      data: {
        order,
        message: `Pesanan merchandise ${order.orderNumber} berhasil dibuat.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MERCH_ORDER_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/teacher-member/merchandise/orders/:id/confirm */
function confirmMerchOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const order = teacherMemberModel.confirmMerchandiseOrder(id, req.teacher.id, {
      senderBank: body.sender_bank || body.senderBank,
      senderAccountName: body.sender_account_name || body.senderAccountName,
      proofReference: body.proof_reference || body.proofReference,
      proofNote: body.proof_note || body.proofNote,
      proofImage: body.proof_image || body.proofImage,
      paidAmountReported: body.paid_amount_reported || body.paidAmountReported,
      transferDate: body.transfer_date || body.transferDate,
    });

    res.json({
      success: true,
      data: {
        order,
        message: 'Bukti pembayaran merchandise dikirim. Menunggu verifikasi admin.',
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MERCH_CONFIRM_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/teacher-member/merchandise/orders/:id/cancel */
function cancelMerchOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const order = teacherMemberModel.cancelMerchandiseOrder(id, req.teacher.id);
    res.json({
      success: true,
      data: {
        order,
        message: `Pesanan ${order.orderNumber} dibatalkan dan stok dikembalikan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'MERCH_CANCEL_INVALID', message: err.message });
    }
    next(err);
  }
}

module.exports = {
  overview,
  checkout,
  confirmTransaction,
  cancelTransaction,
  createMerchOrder,
  confirmMerchOrder,
  cancelMerchOrder,
};
