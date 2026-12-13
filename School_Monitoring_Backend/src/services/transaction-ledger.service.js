/**
 * TransactionLedgerService - Menyatukan seluruh transaksi sekolah (Langganan Pro
 * & Kidversa School Visit) ke format buku besar terpadu yang sangat informatif,
 * lengkap dengan rincian finansial, timeline audit, serta ekspor CSV Excel-ready.
 */

const subscriptionModel = require('../models/subscription.model');
const schoolVisitModel = require('../models/school-visit.model');
const managementModel = require('../models/avries.model');

const STATUS_LABELS = {
  pending: 'Menunggu Pembayaran',
  unpaid: 'Menunggu Pembayaran',
  waiting_verification: 'Menunggu Verifikasi Admin',
  dp_paid: 'DP 50% Lunas (Menunggu Pelunasan)',
  paid: 'Lunas',
  waived: 'Dibebaskan',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function moneyText(value) {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
}

function buildVisitTimeline(visit) {
  const events = [
    {
      title: 'Pengajuan & Invoice Kunjungan Terbit',
      timestamp: visit.createdAt,
      actor: visit.picName || visit.schoolName,
      detail: `Invoice ${visit.invoiceNumber} • ${visit.participants} anak (${visit.paymentScheme === 'dp' ? `Skema DP ${visit.dpPercent}%` : 'Skema Lunas 100%'}).`,
      tone: 'muted',
    },
  ];

  if (visit.proofReference || visit.proofHash || visit.proofNote) {
    events.push({
      title: 'Konfirmasi Pembayaran Dikirim',
      timestamp: visit.updatedAt,
      actor: visit.picName || visit.schoolName,
      detail: [
        visit.proofReference ? `Ref: ${visit.proofReference}` : null,
        visit.paidAmountReported ? `Nominal: ${moneyText(visit.paidAmountReported)}` : null,
        visit.transferDate ? `Tanggal transfer: ${visit.transferDate}` : null,
        visit.proofHash ? `SHA-256: ${visit.proofHash}` : null,
      ].filter(Boolean).join(' • '),
      tone: 'warn',
    });
  }

  if (visit.dpPaidAt) {
    events.push({
      title: `DP ${visit.dpPercent}% Disetujui Admin`,
      timestamp: visit.dpPaidAt,
      actor: 'Admin Kidversa',
      detail: `Terbayar ${moneyText(visit.dpAmount)} • Sisa pelunasan ${moneyText(visit.remainingAmount)}.`,
      tone: 'info',
    });
  }

  if (visit.paymentStatus === 'rejected') {
    events.push({
      title: 'Bukti Pembayaran Ditolak',
      timestamp: visit.updatedAt,
      actor: 'Admin Kidversa',
      detail: visit.rejectionReason || 'Bukti transfer perlu diperiksa dan diunggah ulang.',
      tone: 'danger',
    });
  }

  if (visit.paidAt && ['paid', 'waived'].includes(visit.paymentStatus)) {
    events.push({
      title: visit.paymentStatus === 'waived' ? 'Biaya Dibebaskan Admin' : 'Pembayaran Lunas Terverifikasi',
      timestamp: visit.paidAt,
      actor: 'Admin Kidversa',
      detail: `Total diterima ${moneyText(visit.totalAmount)} • Status kunjungan: ${visit.status}.`,
      tone: 'ok',
    });
  }

  if (visit.proofPurgedAt) {
    events.push({
      title: 'Gambar Bukti Transfer Dihapus Otomatis (SOP)',
      timestamp: visit.proofPurgedAt,
      actor: 'Sistem Keamanan Data',
      detail: visit.proofHash
        ? `File gambar dibersihkan untuk menjaga privasi bank sekolah; jejak hash ${visit.proofHash} tetap tersimpan.`
        : 'File gambar bukti transfer dibersihkan otomatis setelah persetujuan.',
      tone: 'ok',
    });
  }

  return events;
}

function normalizeSubscriptionTx(tx) {
  return {
    uid: `sub-${tx.id}`,
    sourceId: tx.id,
    category: 'subscription',
    categoryLabel: 'Langganan Paket Pro',
    invoiceNumber: tx.invoiceNumber,
    referenceCode: tx.planCode,
    title: tx.planName,
    subtitle: `Durasi ${tx.durationMonths} bulan${tx.periodEnd ? ` • Aktif s/d ${String(tx.periodEnd).slice(0, 10)}` : ''}`,
    schoolId: tx.schoolId,
    schoolName: tx.schoolName || '-',
    schoolCity: tx.schoolCity || '-',
    creatorName: tx.creatorName || tx.payerName || '-',
    payerName: tx.payerName || '-',
    payerPhone: tx.payerPhone || '-',
    payerEmail: tx.payerEmail || '-',
    paymentMethod: tx.paymentMethod,
    paymentChannelLabel: tx.paymentChannelLabel,
    paymentTarget: tx.paymentTarget || '-',
    paymentScheme: 'full',
    paymentSchemeLabel: 'Lunas 100%',
    baseAmount: Number(tx.baseAmount) || 0,
    discountAmount: Number(tx.discountAmount) || 0,
    adminFee: Number(tx.adminFee) || 0,
    totalAmount: Number(tx.totalAmount) || 0,
    paidAmount: Number(tx.paidAmount) || (tx.status === 'paid' ? Number(tx.totalAmount) || 0 : 0),
    remainingAmount: Number(tx.remainingAmount ?? (tx.status === 'paid' ? 0 : tx.totalAmount)) || 0,
    dueNowAmount: Number(tx.dueNowAmount ?? (['pending', 'rejected'].includes(tx.status) ? tx.totalAmount : 0)) || 0,
    status: tx.status,
    statusLabel: STATUS_LABELS[tx.status] || tx.status,
    proofReference: tx.proofReference || null,
    proofHash: tx.proofHash || null,
    proofNote: tx.proofNote || null,
    proofImage: tx.proofImage || null,
    hasProofImage: Boolean(tx.hasProofImage),
    proofClearedAt: tx.proofClearedAt || null,
    paidAmountReported: tx.paidAmountReported || null,
    transferDate: tx.transferDate || null,
    verifiedBy: tx.verifiedBy || null,
    verifiedAt: tx.verifiedAt || null,
    rejectionReason: tx.rejectionReason || null,
    notes: tx.notes || null,
    merchantName: tx.merchantName || 'PT Kidversa Edukasi Nusantara',
    merchantLegal: tx.merchantLegal || '',
    merchantAddress: tx.merchantAddress || '',
    supportWhatsapp: tx.supportWhatsapp || '',
    supportEmail: tx.supportEmail || '',
    sopTerms: tx.sopTerms || '',
    taxNote: tx.taxNote || '',
    instructions: tx.instructions || [],
    expiresAt: tx.expiresAt || null,
    paidAt: tx.paidAt || null,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
    timeline: tx.timeline || [],
    detailMeta: {
      durationMonths: tx.durationMonths,
      periodStart: tx.periodStart,
      periodEnd: tx.periodEnd,
    },
    rawTransaction: tx,
  };
}

function normalizeSchoolVisitTx(visit) {
  const status = visit.paymentStatus === 'unpaid' ? 'pending' : visit.paymentStatus;
  const programCode = visit.program ? visit.program.code : 'SV';
  const programTitle = visit.program ? visit.program.title : 'Program Kidversa School Visit';
  return {
    uid: `sv-${visit.id}`,
    sourceId: visit.id,
    category: 'school_visit',
    categoryLabel: 'Kidversa School Visit',
    invoiceNumber: visit.invoiceNumber || `INV-${visit.requestCode}`,
    referenceCode: visit.requestCode,
    title: `${programCode} — ${programTitle}`,
    subtitle: `${visit.participants} anak${visit.preferredDate ? ` • Rencana ${visit.preferredDate}` : ''}`,
    schoolId: visit.schoolId || null,
    schoolName: visit.schoolName || '-',
    schoolCity: visit.city || '-',
    creatorName: visit.picName || visit.schoolName || '-',
    payerName: visit.picName || '-',
    payerPhone: visit.picPhone || '-',
    payerEmail: visit.picEmail || '-',
    paymentMethod: visit.paymentMethod || 'BANK_TRANSFER',
    paymentChannelLabel: visit.paymentChannelLabel || visit.paymentMethod || '-',
    paymentTarget: visit.paymentTarget || '-',
    paymentScheme: visit.paymentScheme || 'full',
    paymentSchemeLabel: visit.paymentScheme === 'dp'
      ? `Uang Muka (DP ${visit.dpPercent || 50}%) + Pelunasan`
      : 'Lunas 100%',
    baseAmount: Number(visit.subtotal) || 0,
    discountAmount: 0,
    adminFee: Number(visit.adminFee) || 0,
    totalAmount: Number(visit.totalAmount) || 0,
    paidAmount: Number(visit.paidAmount) || 0,
    remainingAmount: Number(visit.remainingAmount) || 0,
    dueNowAmount: Number(visit.dueNowAmount) || 0,
    status,
    statusLabel: STATUS_LABELS[status] || status,
    proofReference: visit.proofReference || null,
    proofHash: visit.proofHash || null,
    proofNote: visit.proofNote || null,
    proofImage: visit.proofImage || null,
    hasProofImage: Boolean(visit.hasProofImage),
    proofClearedAt: visit.proofPurgedAt || null,
    paidAmountReported: visit.paidAmountReported || null,
    transferDate: visit.transferDate || null,
    verifiedBy: ['paid', 'dp_paid', 'waived'].includes(visit.paymentStatus) ? 'Admin Kidversa' : null,
    verifiedAt: visit.paidAt || visit.dpPaidAt || null,
    rejectionReason: visit.rejectionReason || null,
    notes: visit.notes || null,
    merchantName: 'PT Kidversa Edukasi Nusantara',
    merchantLegal: 'Invoice Resmi Program Kidversa School Visit',
    merchantAddress: '',
    supportWhatsapp: '',
    supportEmail: '',
    sopTerms: visit.paymentScheme === 'dp'
      ? `DP ${visit.dpPercent || 50}% untuk mengunci jadwal & guru pemandu; pelunasan maksimal H-3 sebelum kegiatan.`
      : 'Pembayaran penuh sebelum penugasan guru pemandu dan jadwal kegiatan.',
    taxNote: 'Biaya dihitung per anak peserta sesuai jumlah peserta terdaftar.',
    instructions: visit.instructions || [],
    expiresAt: visit.expiresAt || null,
    paidAt: visit.paidAt || null,
    createdAt: visit.createdAt,
    updatedAt: visit.updatedAt,
    timeline: buildVisitTimeline(visit),
    detailMeta: {
      requestCode: visit.requestCode,
      visitStatus: visit.status,
      participants: visit.participants,
      unitPrice: visit.unitPrice,
      dpPercent: visit.dpPercent,
      dpAmount: visit.dpAmount,
      dpPaidAt: visit.dpPaidAt,
      paymentStage: visit.paymentStage,
      preferredDate: visit.preferredDate,
      scheduledDate: visit.scheduledDate,
      scheduledTime: visit.scheduledTime,
      assignedTeacherName: visit.assignedTeacher ? visit.assignedTeacher.name : null,
      invoicePdfUrl: visit.invoiceToken
        ? `/api/v1/school-visit/invoice/${encodeURIComponent(visit.invoiceToken)}/pdf`
        : `/api/v1/school-visit/requests/${encodeURIComponent(visit.requestCode)}/invoice.pdf`,
      invoiceToken: visit.invoiceToken || null,
    },
    rawVisit: visit,
  };
}

/** Pembelian jasa manajemen (bayar atau kode gratis) oleh pengelola wisata. */
function normalizeVenueManagementTx(row) {
  const order = managementModel.shapeOrder(row);
  const timeline = [{
    title: order.isFree ? `Kode Gratis ${order.voucherCode} Dipakai` : 'Invoice Jasa Manajemen Terbit',
    timestamp: order.createdAt,
    actor: order.payerName || order.venueName,
    detail: `${order.planName} • ${order.durationMonths} bulan • ${moneyText(order.totalAmount)}`,
    tone: 'muted',
  }];
  if (order.proofReference || order.proofHash || order.proofNote) {
    timeline.push({
      title: 'Konfirmasi Pembayaran Dikirim',
      timestamp: order.updatedAt,
      actor: order.senderAccountName || order.payerName,
      detail: [order.proofReference ? `Ref: ${order.proofReference}` : null, order.proofHash ? `SHA-256: ${order.proofHash}` : null]
        .filter(Boolean).join(' • '),
      tone: 'warn',
    });
  }
  if (order.status === 'rejected') {
    timeline.push({ title: 'Bukti Pembayaran Ditolak', timestamp: order.verifiedAt, actor: order.verifiedBy, detail: order.rejectionReason, tone: 'danger' });
  }
  if (order.status === 'paid') {
    timeline.push({
      title: 'Lunas & Mode Dikelola Kidversa Aktif',
      timestamp: order.paidAt,
      actor: order.verifiedBy || 'Admin Kidversa',
      detail: `Masa jasa ${String(order.periodStart || '').slice(0, 10)} s/d ${String(order.periodEnd || '').slice(0, 10)}.`,
      tone: 'ok',
    });
  }
  return {
    uid: `vm-${order.id}`,
    sourceId: order.id,
    category: 'venue_management',
    categoryLabel: 'Jasa Manajemen',
    invoiceNumber: order.invoiceNumber,
    referenceCode: order.planCode,
    title: order.planName,
    subtitle: `Durasi ${order.durationMonths} bulan${order.periodEnd ? ` • Aktif s/d ${String(order.periodEnd).slice(0, 10)}` : ''}`,
    schoolId: null,
    schoolName: order.venueName || '-',
    schoolCity: order.venueCity || '-',
    creatorName: order.payerName || '-',
    payerName: order.payerName || '-',
    payerPhone: order.payerPhone || '-',
    payerEmail: '-',
    paymentMethod: order.paymentMethod,
    paymentChannelLabel: order.paymentChannelLabel,
    paymentTarget: order.paymentTarget || '-',
    paymentScheme: 'full',
    paymentSchemeLabel: 'Lunas 100%',
    baseAmount: order.baseAmount,
    discountAmount: order.discountAmount,
    adminFee: order.adminFee,
    totalAmount: order.totalAmount,
    paidAmount: order.paidAmount,
    remainingAmount: order.status === 'paid' ? 0 : order.totalAmount,
    dueNowAmount: ['pending', 'rejected'].includes(order.status) ? order.totalAmount : 0,
    status: order.status,
    statusLabel: STATUS_LABELS[order.status] || order.status,
    proofReference: order.proofReference || null,
    proofHash: order.proofHash || null,
    proofNote: order.proofNote || null,
    proofImage: order.proofImage || null,
    hasProofImage: order.hasProofImage,
    proofClearedAt: order.proofClearedAt || null,
    paidAmountReported: order.paidAmountReported || null,
    transferDate: order.transferDate || null,
    verifiedBy: order.verifiedBy || null,
    verifiedAt: order.verifiedAt || null,
    rejectionReason: order.rejectionReason || null,
    notes: order.notes || null,
    merchantName: 'PT Kidversa Edukasi Nusantara',
    merchantLegal: 'Invoice Jasa Manajemen Wisata — Kidversa',
    merchantAddress: '',
    supportWhatsapp: '',
    supportEmail: '',
    sopTerms: 'Jasa aktif setelah pembayaran diverifikasi Admin; mode Dikelola Kidversa berlaku selama masa jasa.',
    taxNote: '',
    instructions: [],
    expiresAt: order.expiresAt || null,
    paidAt: order.paidAt || null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    timeline,
    detailMeta: { venueCode: order.venueCode, periodStart: order.periodStart, periodEnd: order.periodEnd },
    rawOrder: order,
  };
}

function listVenueManagementTx() {
  try {
    return managementModel.listOrders({ limit: 300 }).map(normalizeVenueManagementTx);
  } catch (err) {
    return [];
  }
}

function listForSchool(school) {
  const subTxs = subscriptionModel.listBySchool(school.id);
  const allVisits = schoolVisitModel.listRequests();
  const matchedVisits = allVisits.filter((v) => (
    (v.schoolId && Number(v.schoolId) === Number(school.id))
    || (!v.schoolId && v.schoolName && school.name && v.schoolName.toLowerCase() === school.name.toLowerCase())
  ));

  const combined = [
    ...subTxs.map(normalizeSubscriptionTx),
    ...matchedVisits.map(normalizeSchoolVisitTx),
  ].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return {
    allTransactions: combined,
    summary: summarizeLedger(combined),
  };
}

function listAllForAdmin({ category = null, status = null, search = '' } = {}) {
  const subTxs = subscriptionModel.listAll({ limit: 300 });
  const visits = schoolVisitModel.listRequests();

  const all = [
    ...subTxs.map(normalizeSubscriptionTx),
    ...visits.map(normalizeSchoolVisitTx),
    ...listVenueManagementTx(),
  ].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const query = String(search || '').trim().toLowerCase();
  const filtered = all.filter((item) => {
    if (category && item.category !== category) return false;
    if (status && item.status !== status) return false;
    if (query) {
      const haystack = [
        item.invoiceNumber,
        item.referenceCode,
        item.title,
        item.schoolName,
        item.schoolCity,
        item.payerName,
        item.proofReference,
        item.proofHash,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return {
    allTransactions: filtered,
    unifiedStats: summarizeLedger(all),
  };
}

function summarizeLedger(items) {
  let totalTransactions = 0;
  let subscriptionCount = 0;
  let schoolVisitCount = 0;
  let waitingVerification = 0;
  let pending = 0;
  let dpPaid = 0;
  let paid = 0;
  let rejected = 0;
  let totalBilled = 0;
  let totalPaidReceived = 0;
  let totalOutstanding = 0;
  let subscriptionRevenue = 0;
  let schoolVisitRevenue = 0;
  let venueManagementCount = 0;
  let venueManagementRevenue = 0;

  for (const item of items) {
    totalTransactions += 1;
    if (item.category === 'subscription') subscriptionCount += 1;
    else if (item.category === 'venue_management') venueManagementCount += 1;
    else schoolVisitCount += 1;

    if (item.status === 'waiting_verification') waitingVerification += 1;
    else if (item.status === 'pending') pending += 1;
    else if (item.status === 'dp_paid') dpPaid += 1;
    else if (item.status === 'paid' || item.status === 'waived') paid += 1;
    else if (item.status === 'rejected') rejected += 1;

    if (!['cancelled', 'expired'].includes(item.status)) {
      totalBilled += item.totalAmount;
      totalPaidReceived += item.paidAmount;
      if (item.status !== 'paid' && item.status !== 'waived') {
        totalOutstanding += item.remainingAmount;
      }
      if (item.category === 'subscription') {
        subscriptionRevenue += item.paidAmount;
      } else if (item.category === 'venue_management') {
        venueManagementRevenue += item.paidAmount;
      } else {
        schoolVisitRevenue += item.paidAmount;
      }
    }
  }

  return {
    totalTransactions,
    subscriptionCount,
    schoolVisitCount,
    waitingVerification,
    pending,
    dpPaid,
    paid,
    rejected,
    totalBilled,
    totalPaidReceived,
    totalOutstanding,
    subscriptionRevenue,
    schoolVisitRevenue,
    venueManagementCount,
    venueManagementRevenue,
  };
}

function csvCell(value) {
  const str = String(value === null || value === undefined ? '' : value).replace(/\r?\n/g, ' ');
  return `"${str.replace(/"/g, '""')}"`;
}

function toCsv(items) {
  const headers = [
    'No. Invoice',
    'Kategori',
    'Sekolah',
    'Kota',
    'Program / Paket',
    'Skema Bayar',
    'Kanal Pembayaran',
    'Harga Dasar (Rp)',
    'Diskon (Rp)',
    'Biaya Admin (Rp)',
    'Total Tagihan (Rp)',
    'Sudah Dibayar (Rp)',
    'Sisa Tagihan (Rp)',
    'Status',
    'Penanggung Jawab',
    'No. Telepon',
    'Referensi Transfer',
    'Hash SHA-256 Bukti',
    'Tanggal Transfer',
    'Waktu Dibuat',
    'Waktu Lunas',
  ];
  const rows = items.map((tx) => [
    tx.invoiceNumber,
    tx.categoryLabel,
    tx.schoolName,
    tx.schoolCity,
    tx.title,
    tx.paymentSchemeLabel,
    tx.paymentChannelLabel,
    tx.baseAmount,
    tx.discountAmount,
    tx.adminFee,
    tx.totalAmount,
    tx.paidAmount,
    tx.remainingAmount,
    tx.statusLabel,
    tx.payerName,
    tx.payerPhone,
    tx.proofReference || '-',
    tx.proofHash || '-',
    tx.transferDate || '-',
    tx.createdAt || '',
    tx.paidAt || '-',
  ].map(csvCell).join(','));

  return `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\n')}`;
}

module.exports = {
  normalizeSubscriptionTx,
  normalizeSchoolVisitTx,
  normalizeVenueManagementTx,
  listForSchool,
  listAllForAdmin,
  summarizeLedger,
  toCsv,
};
