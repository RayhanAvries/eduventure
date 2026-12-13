const crypto = require('crypto');
const teacherMemberModel = require('../models/teacher-member.model');
const subscriptionModel = require('../models/subscription.model');
const authService = require('../services/auth.service');
const venueAuthService = require('../services/venue-auth.service');
const schoolModel = require('../models/school.model');
const teacherModel = require('../models/teacher.model');
const childModel = require('../models/child.model');
const parentAuthService = require('../services/parent-auth.service');
const parentAccounts = require('../models/parent-account.model');

const STORE_BUYER_COOKIE = 'nn.store.sid';
const GUEST_COOKIE_TTL_MS = 30 * 24 * 3600 * 1000;

const ROLE_LABELS = {
  guru: 'Guru',
  kepala_sekolah: 'Kepala Sekolah',
  pengelola_wisata: 'Pengelola Wisata',
  orang_tua: 'Orang Tua',
  umum: 'Umum / Sekolah',
};

function readGuestCookie(req) {
  const raw = req.cookies ? req.cookies[STORE_BUYER_COOKIE] : null;
  if (!raw) return null;
  const payload = authService.verify(raw);
  // Reusable HMAC verifier accepts any object if we pack tid/fid/mid/hid, or let's verify directly:
  if (payload && payload.storeKey) return payload;
  try {
    const parts = String(raw).split('.');
    if (parts.length !== 2) return null;
    const expected = authService.sign({ ...JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) });
    if (expected === raw) {
      const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (Number(parsed.exp) >= Date.now() && parsed.storeKey) return parsed;
    }
  } catch (err) {
    /* abaikan */
  }
  return null;
}

function issueGuestCookie(res, { storeKey, role = 'umum', name = '' }) {
  const token = authService.sign({
    tid: 0,
    storeKey,
    role,
    name,
    exp: Date.now() + GUEST_COOKIE_TTL_MS,
  });
  res.cookie(STORE_BUYER_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: GUEST_COOKIE_TTL_MS,
    path: '/',
  });
  return token;
}

/**
 * Mengidentifikasi pembeli saat ini dari cookie role apa pun
 * (Guru, Kepala Sekolah, Pengelola Wisata, Orang Tua, atau Umum).
 */
function resolveStoreBuyer(req) {
  const teacher = authService.currentTeacher(req);
  if (teacher) {
    return {
      role: 'guru',
      roleLabel: ROLE_LABELS.guru,
      key: `teacher:${teacher.id}`,
      teacher,
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone || '',
      address: teacher.school_address || '',
      isAuthenticated: true,
    };
  }

  const hm = authService.currentHeadmaster(req);
  if (hm && hm.headmaster) {
    const school = hm.schoolId ? schoolModel.findById(hm.schoolId) : null;
    return {
      role: 'kepala_sekolah',
      roleLabel: ROLE_LABELS.kepala_sekolah,
      key: `hm:${hm.headmaster.id}`,
      teacher: null,
      name: hm.headmaster.name,
      email: hm.headmaster.email || '',
      phone: hm.headmaster.phone || '',
      address: school ? `${school.name}${school.city ? `, ${school.city}` : ''}` : '',
      isAuthenticated: true,
    };
  }

  const vm = venueAuthService.current(req);
  if (vm && vm.manager) {
    return {
      role: 'pengelola_wisata',
      roleLabel: ROLE_LABELS.pengelola_wisata,
      key: `vm:${vm.manager.id}`,
      teacher: null,
      name: vm.manager.name,
      email: vm.manager.email || '',
      phone: '',
      address: vm.venue ? `${vm.venue.name}${vm.venue.city ? `, ${vm.venue.city}` : ''}` : '',
      isAuthenticated: true,
    };
  }

  // Orang tua dengan akun (cookie sesi orang tua).
  const parentAccount = parentAuthService.current(req);
  if (parentAccount) {
    const kids = parentAccounts.listChildren(parentAccount.id);
    return {
      role: 'orang_tua',
      roleLabel: ROLE_LABELS.orang_tua,
      key: `parentacct:${parentAccount.id}`,
      teacher: null,
      name: parentAccount.name,
      email: parentAccount.email,
      phone: parentAccount.phone || '',
      address: '',
      childName: kids.map((k) => k.firstName).join(', '),
      schoolName: kids[0] ? kids[0].schoolName : '',
      isAuthenticated: true,
    };
  }

  // Orang tua yang membuka toko dari Portal Orang Tua (kode akses anak di header).
  const parentCode = String((req.get && req.get('x-parent-code')) || '').trim().toUpperCase();
  const child = parentCode ? childModel.findByAccessCode(parentCode) : null;
  if (child) {
    const childTeacher = teacherModel.findById(child.teacher_id);
    return {
      role: 'orang_tua',
      roleLabel: ROLE_LABELS.orang_tua,
      key: `parent:${child.id}`,
      teacher: null,
      name: child.parent_name || `Orang tua ${String(child.name || '').split(' ')[0]}`,
      email: '',
      phone: child.parent_phone || '',
      address: '',
      childName: child.name,
      schoolName: childTeacher ? childTeacher.school_name || '' : '',
      isAuthenticated: true,
    };
  }

  const guest = readGuestCookie(req);
  if (guest && guest.storeKey) {
    return {
      role: ROLE_LABELS[guest.role] ? guest.role : 'umum',
      roleLabel: ROLE_LABELS[guest.role] || ROLE_LABELS.umum,
      key: guest.storeKey,
      teacher: null,
      name: guest.name || '',
      email: '',
      phone: '',
      address: '',
      isAuthenticated: false,
    };
  }

  return {
    role: 'umum',
    roleLabel: ROLE_LABELS.umum,
    key: null,
    teacher: null,
    name: '',
    email: '',
    phone: '',
    address: '',
    isAuthenticated: false,
  };
}

/** GET /api/v1/store/addons?context=wisata|school_visit - produk Kidversa untuk add-on kunjungan. */
function addons(req, res, next) {
  try {
    const context = ['wisata', 'school_visit'].includes(String(req.query.context)) ? String(req.query.context) : null;
    if (!context) {
      return res.status(400).json({ success: false, code: 'CONTEXT_REQUIRED', message: 'Pilih konteks add-on: wisata atau school_visit.' });
    }
    const buyer = resolveStoreBuyer(req);
    const membership = buyer.teacher ? teacherMemberModel.resolveMembership(buyer.teacher) : null;
    const discountPct = membership && membership.isMemberActive ? membership.merchandiseDiscountPct : 0;
    const items = teacherMemberModel.listMerchandise({ discountPct, addonContext: context }).filter((i) => i.stock > 0);
    const bankAccounts = subscriptionModel.listBankAccounts({ includeInactive: false });
    return res.json({ success: true, data: { items, bankAccounts, discountPct } });
  } catch (err) {
    return next(err);
  }
}

/** POST /api/v1/store/session/end - "Bukan Anda?": lupakan identitas tamu di toko. */
function endSession(req, res) {
  res.clearCookie(STORE_BUYER_COOKIE, { path: '/' });
  res.json({ success: true, data: { message: 'Identitas pembeli di toko sudah dihapus dari perangkat ini.' } });
}

/** GET /api/v1/store/catalog */
function catalog(req, res, next) {
  try {
    const buyer = resolveStoreBuyer(req);
    const membership = buyer.teacher ? teacherMemberModel.resolveMembership(buyer.teacher) : null;
    const discountPct = membership && membership.isMemberActive ? membership.merchandiseDiscountPct : 0;

    const items = teacherMemberModel.listMerchandise({ discountPct });
    const bankAccounts = subscriptionModel.listBankAccounts({ includeInactive: false });
    const orders = buyer.key || buyer.teacher
      ? teacherMemberModel.listMerchOrdersByBuyer({
        teacherId: buyer.teacher ? buyer.teacher.id : null,
        buyerKey: buyer.key,
      })
      : [];

    res.json({
      success: true,
      data: {
        seller: {
          name: 'Admin Kidversa Indonesia',
          storeName: 'Toko Resmi Admin Kidversa',
          tagline: 'Perlengkapan belajar, atribut ajar, media simulasi & merchandise resmi dikirim langsung oleh Admin Kidversa.',
          verified: true,
        },
        buyer: {
          role: buyer.role,
          roleLabel: buyer.roleLabel,
          name: buyer.name,
          email: buyer.email,
          phone: buyer.phone,
          address: buyer.address,
          memberTier: membership && membership.isMemberActive ? membership.tier : null,
          memberTierLabel: membership && membership.isMemberActive ? membership.tierLabel : null,
          discountPct,
          isAuthenticated: buyer.isAuthenticated,
          // Penanda akun untuk keranjang di perangkat (hash, bukan id mentah).
          cartScope: buyer.key ? crypto.createHash('sha1').update(String(buyer.key)).digest('hex').slice(0, 12) : 'tamu',
          childName: buyer.childName || '',
          schoolName: buyer.schoolName || '',
        },
        items,
        bankAccounts,
        orders,
      },
    });
  } catch (err) {
    next(err);
  }
}

/** POST /api/v1/store/orders */
function createOrder(req, res, next) {
  try {
    const body = req.body || {};
    const buyer = resolveStoreBuyer(req);

    // Pastikan tamu / orang tua tetap memiliki buyerKey sesi persisten untuk unggah bukti & lacak pesanan
    let buyerKey = buyer.key;
    let buyerRole = buyer.role;
    if (!buyer.isAuthenticated) {
      const requestedRole = String(body.buyer_role || body.buyerRole || '').trim().toLowerCase();
      if (ROLE_LABELS[requestedRole] && requestedRole !== 'guru') buyerRole = requestedRole;
      if (!buyerKey) {
        buyerKey = `guest:${crypto.randomBytes(6).toString('hex')}`;
      }
      issueGuestCookie(res, {
        storeKey: buyerKey,
        role: buyerRole,
        name: String(body.recipient_name || body.recipientName || '').trim(),
      });
    }

    const order = teacherMemberModel.createMerchandiseOrder({
      teacher: buyer.teacher,
      buyer: {
        role: buyerRole,
        key: buyerKey,
        name: String(body.recipient_name || body.recipientName || buyer.name || '').trim(),
        email: String(body.buyer_email || body.buyerEmail || buyer.email || '').trim(),
      },
      items: body.items,
      paymentMethod: body.payment_method || body.paymentMethod,
      recipientName: body.recipient_name || body.recipientName || buyer.name,
      recipientPhone: body.recipient_phone || body.recipientPhone || buyer.phone,
      shippingAddress: body.shipping_address || body.shippingAddress || buyer.address,
      notes: body.notes,
      senderBank: body.sender_bank || body.senderBank,
      senderAccountName: body.sender_account_name || body.senderAccountName,
      proofReference: body.proof_reference || body.proofReference,
      proofNote: body.proof_note || body.proofNote,
      proofImage: body.proof_image || body.proofImage,
      paidAmountReported: body.paid_amount_reported || body.paidAmountReported,
      transferDate: body.transfer_date || body.transferDate,
      fulfillment: body.fulfillment === 'pickup_visit' ? 'pickup_visit' : 'shipping',
      context: body.context && typeof body.context === 'object' ? body.context : null,
    });

    const msg = order.status === 'waiting_verification'
      ? `Pesanan ${order.orderNumber} & bukti pembayaran dikirim ke Admin Kidversa! Menunggu verifikasi.`
      : `Pesanan ${order.orderNumber} berhasil dibuat. Lanjutkan transfer ke rekening Admin Kidversa.`;

    res.status(201).json({
      success: true,
      data: { order, message: msg },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'STORE_ORDER_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/store/orders/:id/confirm */
function confirmOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const body = req.body || {};
    const buyer = resolveStoreBuyer(req);
    const order = teacherMemberModel.confirmMerchandiseOrder(id, {
      teacherId: buyer.teacher ? buyer.teacher.id : null,
      buyerKey: buyer.key,
    }, {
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
        message: 'Bukti pembayaran dikirim! Admin Kidversa akan memverifikasi & memproses pengiriman barang.',
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'STORE_CONFIRM_INVALID', message: err.message });
    }
    next(err);
  }
}

/** POST /api/v1/store/orders/:id/cancel */
function cancelOrder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const buyer = resolveStoreBuyer(req);
    const order = teacherMemberModel.cancelMerchandiseOrder(id, {
      teacherId: buyer.teacher ? buyer.teacher.id : null,
      buyerKey: buyer.key,
    });
    res.json({
      success: true,
      data: {
        order,
        message: `Pesanan ${order.orderNumber} dibatalkan dan stok barang dikembalikan.`,
      },
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, code: 'STORE_CANCEL_INVALID', message: err.message });
    }
    next(err);
  }
}

/** GET /api/v1/store/orders/track?order_number=MRC-... */
function trackOrder(req, res, next) {
  try {
    const orderNumber = String(req.query.order_number || req.query.orderNumber || '').trim().toUpperCase();
    if (!orderNumber) {
      return res.status(400).json({ success: false, code: 'ORDER_NUMBER_REQUIRED', message: 'Masukkan nomor pesanan (MRC-...).' });
    }
    const order = teacherMemberModel.findMerchOrderByNumber(orderNumber);
    if (!order) {
      return res.status(404).json({ success: false, code: 'ORDER_NOT_FOUND', message: 'Nomor pesanan tidak ditemukan.' });
    }
    // Kembalikan ringkasan pelacakan aman + izinkan pemilik untuk melihat detail penuh
    const buyer = resolveStoreBuyer(req);
    const isOwner = (buyer.teacher && Number(order.teacherId) === Number(buyer.teacher.id))
      || (buyer.key && order.buyerKey === buyer.key);
    res.json({
      success: true,
      data: {
        order: isOwner ? order : {
          id: order.id,
          orderNumber: order.orderNumber,
          sellerName: order.sellerName,
          buyerRole: order.buyerRole,
          buyerRoleLabel: order.buyerRoleLabel,
          items: order.items,
          totalAmount: order.totalAmount,
          status: order.status,
          trackingNumber: order.trackingNumber,
          paymentChannelLabel: order.paymentChannelLabel,
          paymentTarget: order.paymentTarget,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
        },
        isOwner: Boolean(isOwner),
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  STORE_BUYER_COOKIE,
  addons,
  endSession,
  catalog,
  createOrder,
  confirmOrder,
  cancelOrder,
  trackOrder,
};
