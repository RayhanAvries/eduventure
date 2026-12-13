const config = require('../config');
const { getDatabase } = require('../models/database');
const teacherMemberModel = require('../models/teacher-member.model');
const subscriptionModel = require('../models/subscription.model');

/**
 * TeacherMemberAdminController - Panel Superadmin (/admin) untuk mengelola
 * Membership Eksklusif Guru (Silver, Gold, Platinum), Rekening Bank Resmi,
 * E-Book Google Books, Katalog Merchandise,
 * dan verifikasi pembayaran.
 */

/** GET /api/v1/admin/teacher-member/overview */
function overview(req, res, next) {
  try {
    const plans = teacherMemberModel.listPlans({ includeInactive: true });
    const configData = teacherMemberModel.getConfig();
    const bankAccounts = subscriptionModel.listBankAccounts({ includeInactive: true });
    const ebooks = teacherMemberModel.listEbooks({ includeInactive: true });
    const webinars = teacherMemberModel.listWebinars({ includeInactive: true });
    const merchandise = teacherMemberModel.listMerchandise({ includeInactive: true });
    const transactions = teacherMemberModel.listAllTransactions();
    const orders = teacherMemberModel.listAllMerchOrders();
    const teachers = getDatabase().prepare(`
      SELECT id, name, email, phone, nip, nuptk, specialty, school_name, teacher_code, member_tier, member_status,
             member_expires_at, member_activated_at, member_referral_bonus_days
      FROM portal_teachers
      WHERE email <> 'pendaftaran.keluarga@kidversa.local'
      ORDER BY created_at DESC
    `).all();

    res.json({
      success: true,
      data: {
        plans,
        config: configData,
        bankAccounts,
        ebooks,
        webinars,
        merchandise,
        transactions,
        orders,
        teachers: teachers.map((row) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phone: row.phone,
          nip: row.nip || null,
          nuptk: row.nuptk || null,
          specialty: row.specialty || null,
          schoolName: row.school_name,
          teacherCode: row.teacher_code,
          membership: teacherMemberModel.resolveMembership(row),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/v1/admin/teacher-member/config */
function updateConfig(req, res, next) {
  try {
    const updated = teacherMemberModel.updateConfig(req.body || {});
    res.json({
      success: true,
      data: {
        config: updated,
        message: 'Konfigurasi Member Guru & biaya Pelatihan Guru Pemandu disimpan.',
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'CONFIG_INVALID', message: err.message });
    next(err);
  }
}

/** PUT /api/v1/admin/teacher-member/plans/:id */
function updatePlan(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const plan = teacherMemberModel.updatePlan(id, req.body || {});
    if (!plan) return res.status(404).json({ success: false, code: 'PLAN_NOT_FOUND', message: 'Tier member tidak ditemukan.' });
    res.json({ success: true, data: { plan, message: `Tier ${plan.name} diperbarui.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'PLAN_INVALID', message: err.message });
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/ebooks */
function createEbook(req, res, next) {
  try {
    const ebook = teacherMemberModel.createEbook(req.body || {});
    res.status(201).json({ success: true, data: { ebook, message: `E-Book "${ebook.title}" ditambahkan.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'EBOOK_INVALID', message: err.message });
    next(err);
  }
}

/** PUT /api/v1/admin/teacher-member/ebooks/:id */
function updateEbook(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ebook = teacherMemberModel.updateEbook(id, req.body || {});
    if (!ebook) return res.status(404).json({ success: false, code: 'EBOOK_NOT_FOUND', message: 'E-Book tidak ditemukan.' });
    res.json({ success: true, data: { ebook, message: `E-Book "${ebook.title}" diperbarui.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'EBOOK_INVALID', message: err.message });
    next(err);
  }
}

/** DELETE /api/v1/admin/teacher-member/ebooks/:id */
function deleteEbook(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ok = teacherMemberModel.deleteEbook(id);
    if (!ok) return res.status(404).json({ success: false, code: 'EBOOK_NOT_FOUND', message: 'E-Book tidak ditemukan.' });
    res.json({ success: true, data: { deleted: true, message: 'E-Book dihapus.' } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/webinars */
function createWebinar(req, res, next) {
  try {
    const webinar = teacherMemberModel.createWebinar(req.body || {});
    res.status(201).json({ success: true, data: { webinar, message: `Webinar "${webinar.title}" ditambahkan.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'WEBINAR_INVALID', message: err.message });
    next(err);
  }
}

/** PUT /api/v1/admin/teacher-member/webinars/:id */
function updateWebinar(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const webinar = teacherMemberModel.updateWebinar(id, req.body || {});
    if (!webinar) return res.status(404).json({ success: false, code: 'WEBINAR_NOT_FOUND', message: 'Webinar tidak ditemukan.' });
    res.json({ success: true, data: { webinar, message: `Webinar "${webinar.title}" diperbarui.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'WEBINAR_INVALID', message: err.message });
    next(err);
  }
}

/** DELETE /api/v1/admin/teacher-member/webinars/:id */
function deleteWebinar(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ok = teacherMemberModel.deleteWebinar(id);
    if (!ok) return res.status(404).json({ success: false, code: 'WEBINAR_NOT_FOUND', message: 'Webinar tidak ditemukan.' });
    res.json({ success: true, data: { deleted: true, message: 'Webinar dihapus.' } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/merchandise */
function createMerchandise(req, res, next) {
  try {
    const item = teacherMemberModel.createMerchandise(req.body || {});
    res.status(201).json({ success: true, data: { item, message: `Merchandise "${item.name}" ditambahkan.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'MERCH_INVALID', message: err.message });
    next(err);
  }
}

/** PUT /api/v1/admin/teacher-member/merchandise/:id */
function updateMerchandise(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const item = teacherMemberModel.updateMerchandise(id, req.body || {});
    if (!item) return res.status(404).json({ success: false, code: 'MERCH_NOT_FOUND', message: 'Merchandise tidak ditemukan.' });
    res.json({ success: true, data: { item, message: `Merchandise "${item.name}" diperbarui.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'MERCH_INVALID', message: err.message });
    next(err);
  }
}

/** DELETE /api/v1/admin/teacher-member/merchandise/:id */
function deleteMerchandise(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ok = teacherMemberModel.deleteMerchandise(id);
    if (!ok) return res.status(404).json({ success: false, code: 'MERCH_NOT_FOUND', message: 'Merchandise tidak ditemukan.' });
    res.json({ success: true, data: { deleted: true, message: 'Merchandise dihapus.' } });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/transactions/:id/verify */
function verifyTx(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const tx = teacherMemberModel.verifyMembershipTx(id, { verifiedBy: config.admin.name });
    res.json({
      success: true,
      data: {
        transaction: tx,
        message: `Pembayaran ${tx.invoiceNumber} lunas & ${tx.planName} aktif untuk ${tx.teacherName}.`,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'VERIFY_FAILED', message: err.message });
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/transactions/:id/reject */
function rejectTx(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const tx = teacherMemberModel.rejectMembershipTx(id, {
      reason: body.reason || body.rejection_reason,
      verifiedBy: config.admin.name,
    });
    res.json({ success: true, data: { transaction: tx, message: `Tagihan ${tx.invoiceNumber} ditolak.` } });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'REJECT_FAILED', message: err.message });
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/orders/:id/verify */
function verifyOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const order = teacherMemberModel.verifyMerchandiseOrder(id, {
      verifiedBy: config.admin.name,
      status: body.status || 'paid',
      trackingNumber: body.tracking_number || body.trackingNumber || '',
    });
    res.json({
      success: true,
      data: {
        order,
        message: `Pesanan ${order.orderNumber} diperbarui ke status ${order.status}.`,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'VERIFY_ORDER_FAILED', message: err.message });
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/orders/:id/reject */
function rejectOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const order = teacherMemberModel.rejectMerchandiseOrder(id, {
      reason: body.reason || body.rejection_reason,
      verifiedBy: config.admin.name,
    });
    res.json({
      success: true,
      data: {
        order,
        message: `Pesanan ${order.orderNumber} ditolak dan stok dikembalikan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, code: 'REJECT_ORDER_FAILED', message: err.message });
    next(err);
  }
}

/** POST /api/v1/admin/teacher-member/teachers/:id/grant */
function grantTier(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const tierCode = String(body.tier_code || body.tierCode || 'silver').toLowerCase();
    const plan = teacherMemberModel.findPlanByCode(tierCode);
    if (!plan) {
      return res.status(400).json({ success: false, code: 'PLAN_INVALID', message: 'Pilih tier silver, gold, atau platinum.' });
    }
    const months = parseInt(body.months, 10) || plan.durationMonths;
    const activated = teacherMemberModel.activateTeacherTier(id, { tierCode: plan.code, months });
    if (!activated) {
      return res.status(404).json({ success: false, code: 'TEACHER_NOT_FOUND', message: 'Akun guru tidak ditemukan.' });
    }
    res.json({
      success: true,
      data: {
        ...activated,
        message: `${plan.name} berhasil diaktifkan untuk ${months} bulan.`,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  overview,
  updateConfig,
  updatePlan,
  createEbook,
  updateEbook,
  deleteEbook,
  createWebinar,
  updateWebinar,
  deleteWebinar,
  createMerchandise,
  updateMerchandise,
  deleteMerchandise,
  verifyTx,
  rejectTx,
  verifyOrder,
  rejectOrder,
  grantTier,
};
