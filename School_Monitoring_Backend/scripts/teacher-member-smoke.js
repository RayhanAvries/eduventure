/**
 * teacher-member-smoke.js - uji menyeluruh program Member Eksklusif Guru
 * (Silver mulai Rp 100rb, Gold, Platinum), E-Book Google Books (dikelola admin),
 * Diskon Pelatihan Fasilitator, Katalog & Checkout Merchandise, serta batas
 * peran (eksklusif Guru, bukan Kepala Sekolah).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.TEST_MEMBER_PORT || 3296);
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-member-smoke-'));

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK  ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` - ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

async function req(urlPath, { method = 'GET', body, headers = {}, cookie = '' } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const setCookie = setCookies.map((item) => item.split(';')[0]).join('; ');
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch (err) { payload = { raw: text }; }
  return { status: res.status, payload, setCookie };
}

async function waitForHealth(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch (err) { /* belum siap */ }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error('Server uji member tidak siap dalam 30 detik.');
}

async function runTests() {
  const stamp = Date.now().toString(36).toUpperCase();

  console.log('\n1. Daftar sekolah, Kepala Sekolah, dan 2 Guru');
  const regSchool = await req('/auth/register-school', {
    method: 'POST',
    body: {
      school_name: `SD Member Uji ${stamp}`,
      city: 'Kota Bandung',
      education_level: 'SD',
      headmaster_name: 'Ibu Kepsek Uji',
    },
  });
  check('sekolah dibuat', regSchool.status === 201, `HTTP ${regSchool.status}`);
  const codes = regSchool.payload.data.codes;

  const hmLogin = await req('/headmaster/login', {
    method: 'POST',
    body: { code: codes.headmasterCode },
  });
  check('kepala sekolah login', hmLogin.status === 200);
  const hmCookie = hmLogin.setCookie;

  // Batas peran: Kepala Sekolah TIDAK bisa mengakses endpoint Member Guru
  const hmBlocked = await req('/teacher-member/overview', { cookie: hmCookie });
  check('kepala sekolah ditolak akses /teacher-member', hmBlocked.status === 401, `HTTP ${hmBlocked.status}`);

  const regGuruA = await req('/auth/register', {
    method: 'POST',
    body: {
      school_code: codes.schoolCode,
      name: 'Guru Pengajak',
      email: `guru.a.${stamp.toLowerCase()}@example.com`,
      password: 'Password123',
      phone: '081111111111',
    },
  });
  check('guru A terdaftar', regGuruA.status === 201);
  const guruACookie = regGuruA.setCookie;
  const guruACode = regGuruA.payload.data.teacher.teacherCode;

  const regGuruB = await req('/auth/register', {
    method: 'POST',
    body: {
      school_code: codes.schoolCode,
      name: 'Guru Pembeli',
      email: `guru.b.${stamp.toLowerCase()}@example.com`,
      password: 'Password123',
      phone: '082222222222',
    },
  });
  check('guru B terdaftar', regGuruB.status === 201);
  const guruBCookie = regGuruB.setCookie;
  const guruBId = regGuruB.payload.data.teacher.id;
  const guruBCode = regGuruB.payload.data.teacher.teacherCode;

  console.log('\n2. Cek tier awal (Silver 100rb) & E-Book terkunci sebelum member');
  const overviewBefore = await req('/teacher-member/overview', { cookie: guruBCookie });
  check('overview guru B terbaca', overviewBefore.status === 200);
  const plans = overviewBefore.payload.data.plans;
  const silver = plans.find((p) => p.code === 'silver');
  const gold = plans.find((p) => p.code === 'gold');
  const platinum = plans.find((p) => p.code === 'platinum');
  check('tier Silver start Rp 100.000', silver && silver.price === 100000 && silver.facilitatorDiscountPct === 15 && silver.merchandiseDiscountPct === 10);
  check('tier Gold Rp 200.000', gold && gold.price === 200000 && gold.facilitatorDiscountPct === 30 && gold.merchandiseDiscountPct === 20);
  check('tier Platinum Rp 350.000', platinum && platinum.price === 350000 && platinum.facilitatorDiscountPct === 50 && platinum.merchandiseDiscountPct === 30);

  const initialEbooks = overviewBefore.payload.data.ebooks;
  check(
    'e-book utama ada dan terkunci sebelum jadi member',
    initialEbooks.length >= 1
      && initialEbooks[0].title.includes('Merancang Pengalaman Belajar Bermakna bagi Anak di Era Digital')
      && initialEbooks[0].unlocked === false
      && initialEbooks[0].googleBooksUrl === null
  );
  const initialWebinars = overviewBefore.payload.data.webinars;
  check(
    'webinar gratis ada dan terkunci sebelum jadi member',
    initialWebinars.length >= 1 && initialWebinars[0].unlocked === false && initialWebinars[0].meetingUrl === null
  );

  console.log('\n3. Admin kelola Google Books URL, Webinar Gratis & katalog Merchandise');
  const customBookUrl = 'https://books.google.co.id/books?id=kidversa-digital-edu';
  const customWebinarUrl = 'https://zoom.us/j/9988776655';
  const adminOverview1 = await req('/admin/teacher-member/overview', { headers: { 'x-admin-key': ADMIN_KEY } });
  check('admin overview member guru terbaca', adminOverview1.status === 200);
  const ebookId = adminOverview1.payload.data.ebooks[0].id;
  const updateEbook = await req(`/admin/teacher-member/ebooks/${ebookId}`, {
    method: 'PUT',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { googleBooksUrl: customBookUrl },
  });
  check('admin ubah URL Google Books', updateEbook.status === 200 && updateEbook.payload.data.ebook.googleBooksUrl === customBookUrl);

  const webinarId = adminOverview1.payload.data.webinars[0].id;
  const updateWebinar = await req(`/admin/teacher-member/webinars/${webinarId}`, {
    method: 'PUT',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { meetingUrl: customWebinarUrl },
  });
  check('admin ubah link Webinar Gratis', updateWebinar.status === 200 && updateWebinar.payload.data.webinar.meetingUrl === customWebinarUrl);

  const createMerch = await req('/admin/teacher-member/merchandise', {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: {
      code: `MRC-UJI-${stamp}`,
      name: 'Topi Lapangan Guru Siaga',
      category: 'Aksesoris',
      price: 100000,
      stock: 10,
      badge: 'Baru',
    },
  });
  check('admin tambah merchandise baru', createMerch.status === 201);
  const testMerchId = createMerch.payload.data.item.id;

  console.log('\n4. Admin kelola Rekening Bank Resmi & Guru B checkout Gold dengan referral');
  const bankList1 = await req('/admin/bank-accounts', { headers: { 'x-admin-key': ADMIN_KEY } });
  check('admin melihat daftar rekening bank resmi', bankList1.status === 200 && bankList1.payload.data.bankAccounts.length >= 1);

  const createdBank = await req('/admin/bank-accounts', {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: {
      bankName: 'Bank BSI Uji',
      accountNumber: '7008889991',
      accountHolder: 'PT Kidversa Edukasi Nusantara',
      branch: 'KC Syariah Bandung',
      active: true,
    },
  });
  check('admin menambah rekening bank resmi baru', createdBank.status === 201 && createdBank.payload.data.account.bankName === 'Bank BSI Uji');
  const bsiCode = createdBank.payload.data.account.code;

  // Pastikan Member Guru HANYA menampilkan Rekening Bank Resmi Admin (bukan VA/QRIS)
  const memberBanks = overviewBefore.payload.data.paymentMethods || [];
  check('member overview hanya menampilkan rekening bank resmi Admin', memberBanks.length >= 1 && memberBanks.every((m) => m.isBankTransfer === true));

  // Cek validasi ketat: non-rekening (QRIS / VA_BCA) ditolak 400 pada checkout Member
  const blockedNonBank = await req('/teacher-member/checkout', {
    method: 'POST',
    cookie: guruBCookie,
    body: {
      plan_code: 'gold',
      payment_method: 'QRIS',
    },
  });
  check('checkout Member menolak metode selain rekening bank Admin (400)', blockedNonBank.status === 400);

  const checkoutGold = await req('/teacher-member/checkout', {
    method: 'POST',
    cookie: guruBCookie,
    body: {
      plan_code: 'gold',
      payment_method: bsiCode,
      referral_code: guruACode,
    },
  });
  check('checkout Gold via rekening Admin berhasil', checkoutGold.status === 201);
  const txGold = checkoutGold.payload.data.transaction;
  check('potongan referral Gold diterapkan (200rb - 25rb = 175rb)', txGold.totalAmount === 175000 && txGold.referralDiscountAmount === 25000);
  check('target pembayaran tepat sesuai rekening Admin', txGold.paymentTarget.includes('7008889991'));

  const confirmGold = await req(`/teacher-member/transactions/${txGold.id}/confirm`, {
    method: 'POST',
    cookie: guruBCookie,
    body: {
      sender_bank: 'Bank BCA',
      sender_account_name: 'Guru Pembeli S.Pd',
      proof_reference: `TRF-${stamp}`,
    },
  });
  check(
    'konfirmasi pembayaran member dengan data pengirim terkirim',
    confirmGold.status === 200
      && confirmGold.payload.data.transaction.status === 'waiting_verification'
      && confirmGold.payload.data.transaction.senderBank === 'Bank BCA'
      && confirmGold.payload.data.transaction.senderAccountName === 'Guru Pembeli S.Pd'
  );

  const verifyGold = await req(`/admin/teacher-member/transactions/${txGold.id}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
  });
  check('admin verifikasi lunas member Gold', verifyGold.status === 200 && verifyGold.payload.data.transaction.status === 'paid');

  const overviewAfterGold = await req('/teacher-member/overview', { cookie: guruBCookie });
  check('status guru B sekarang Gold aktif', overviewAfterGold.payload.data.membership.tier === 'gold' && overviewAfterGold.payload.data.membership.isMemberActive === true);
  check(
    'e-book Google Books sekarang terbuka & mengarah ke URL admin',
    overviewAfterGold.payload.data.ebooks[0].unlocked === true
      && overviewAfterGold.payload.data.ebooks[0].googleBooksUrl === customBookUrl
  );
  check(
    'webinar gratis sekarang terbuka & mengarah ke link admin',
    overviewAfterGold.payload.data.webinars[0].unlocked === true
      && overviewAfterGold.payload.data.webinars[0].meetingUrl === customWebinarUrl
  );

  // Cek apakah Guru A (pengajak) ikut menerima bonus masa aktif!
  const overviewGuruA = await req('/teacher-member/overview', { cookie: guruACookie });
  check(
    'guru A (pengajak) otomatis dapat bonus +20 hari masa aktif',
    overviewGuruA.payload.data.membership.isMemberActive === true
      && overviewGuruA.payload.data.referralStats.referredCount === 1
      && overviewGuruA.payload.data.referralStats.bonusDaysEarned === 20
  );

  console.log('\n5. Guru = Fasilitator (1 akun SSO & diskon otomatis Pelatihan Fasilitator)');
  // Cek SSO: Guru A yang login langsung dikenali /facilitator/auth/me tanpa daftar/login ulang
  const ssoGuruA = await req('/facilitator/auth/me', { cookie: guruACookie });
  check(
    'akun Guru A otomatis masuk Portal Fasilitator tanpa login ulang (SSO)',
    ssoGuruA.status === 200
      && ssoGuruA.payload.data.authenticated === true
      && ssoGuruA.payload.data.facilitator.teacherCode === guruACode
  );

  // Cek login langsung di /facilitator pakai email & password akun Guru B
  const loginGuruBAsFas = await req('/facilitator/auth/login', {
    method: 'POST',
    body: {
      email: `guru.b.${stamp.toLowerCase()}@example.com`,
      password: 'Password123',
    },
  });
  check(
    'login Portal Fasilitator memakai email & kata sandi Guru B langsung berhasil dengan diskon Gold 30%',
    loginGuruBAsFas.status === 200
      && loginGuruBAsFas.payload.data.facilitator.teacherCode === guruBCode
      && loginGuruBAsFas.payload.data.facilitator.trainingDiscountPct === 30
  );

  const feePreviewGold = await req(`/facilitator/training-fee-preview?teacher_code=${guruBCode}`);
  check(
    'pratinjau biaya pelatihan Gold diskon 30% (100rb -> 70rb)',
    feePreviewGold.status === 200
      && feePreviewGold.payload.data.discountPct === 30
      && feePreviewGold.payload.data.finalFee === 70000
  );

  const regFas = await req('/facilitator/auth/register', {
    method: 'POST',
    body: {
      name: 'Fasilitator Guru Gold',
      email: `fas.gold.${stamp.toLowerCase()}@example.com`,
      phone: '083333333333',
      password: 'Password123',
      teacher_code: guruBCode,
    },
  });
  check(
    'daftar fasilitator menautkan kode guru Gold & mencatat diskon 30%',
    regFas.status === 201
      && regFas.payload.data.facilitator.teacherCode === guruBCode
      && regFas.payload.data.facilitator.trainingDiscountPct === 30
      && regFas.payload.data.facilitator.trainingFinalFee === 70000
      && Array.isArray(regFas.payload.data.bankAccounts)
      && regFas.payload.data.bankAccounts.every((b) => b.isBankTransfer === true)
  );
  const fasId = regFas.payload.data.facilitator.id;
  const fasCookie = regFas.setCookie;
  const fasBankCode = regFas.payload.data.bankAccounts[0].code;

  // Pembayaran pelatihan fasilitator hanya lewat rekening bank resmi Admin
  const fasPayBad = await req('/facilitator/training-payment/confirm', {
    method: 'POST',
    cookie: fasCookie,
    body: { bank_account_code: 'QRIS', sender_account_name: 'Fasilitator Guru Gold', proof_reference: 'X-1' },
  });
  check('pembayaran pelatihan fasilitator menolak selain rekening bank Admin (400)', fasPayBad.status === 400);

  const fasPayOk = await req('/facilitator/training-payment/confirm', {
    method: 'POST',
    cookie: fasCookie,
    body: {
      bank_account_code: fasBankCode,
      sender_bank: 'Bank Mandiri',
      sender_account_name: 'Guru Pembeli Gold',
      proof_reference: `FSL-TRF-${stamp}`,
      paid_amount_reported: 70000,
    },
  });
  check(
    'fasilitator mengirim pembayaran pelatihan ke rekening Admin',
    fasPayOk.status === 200 && fasPayOk.payload.data.facilitator.trainingPaymentStatus === 'waiting_verification'
  );

  const fasPayVerify = await req(`/admin/facilitators/${fasId}/payment/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { status: 'paid' },
  });
  check(
    'admin memverifikasi lunas pembayaran pelatihan fasilitator',
    fasPayVerify.status === 200 && fasPayVerify.payload.data.facilitator.trainingPaymentStatus === 'paid'
  );

  // Guru mengisi rekening bank penerimaan honor di Profil -> otomatis sinkron ke Portal Fasilitator
  const guruSavePayout = await req('/auth/profile', {
    method: 'PUT',
    cookie: guruACookie,
    body: {
      payout_bank_name: 'Bank BCA',
      payout_account_number: '1234567890',
      payout_account_holder: 'Guru Pengajak',
    },
  });
  check(
    'guru menyimpan rekening bank penerimaan honor di Profil',
    guruSavePayout.status === 200
      && guruSavePayout.payload.data.teacher.payoutBankName === 'Bank BCA'
      && guruSavePayout.payload.data.teacher.payoutAccountNumber === '1234567890'
  );
  const ssoPayoutCheck = await req('/facilitator/auth/me', { cookie: guruACookie });
  check(
    'rekening honor guru otomatis tersinkron ke Portal Fasilitator SSO',
    ssoPayoutCheck.status === 200
      && ssoPayoutCheck.payload.data.facilitator.payoutBankName === 'Bank BCA'
      && ssoPayoutCheck.payload.data.facilitator.payoutAccountNumber === '1234567890'
  );

  // Fasilitator menyimpan rekening penerimaan honor via Portal Fasilitator & tampil di Admin
  const fasSavePayout = await req('/facilitator/payout-account', {
    method: 'PUT',
    cookie: fasCookie,
    body: {
      payout_bank_name: 'Bank BNI',
      payout_account_number: '9988776655',
      payout_account_holder: 'Fasilitator Guru Gold',
    },
  });
  check(
    'fasilitator menyimpan rekening honor di Portal Fasilitator',
    fasSavePayout.status === 200 && fasSavePayout.payload.data.facilitator.payoutAccountNumber === '9988776655'
  );
  const adminFacList = await req('/admin/facilitators', { headers: { 'x-admin-key': ADMIN_KEY } });
  const matchedAdminFac = (adminFacList.payload?.data?.facilitators || []).find((f) => Number(f.id) === Number(fasId));
  check(
    'admin melihat rekening honor fasilitator pada daftar fasilitator',
    Boolean(matchedAdminFac)
      && matchedAdminFac.payoutBankName === 'Bank BNI'
      && matchedAdminFac.payoutAccountNumber === '9988776655'
      && matchedAdminFac.payoutAccountHolder === 'Fasilitator Guru Gold'
  );

  // Checkout kilat 1-langkah + unggah bukti pembayaran langsung dari sesi Fasilitator (Silver) -> Admin lihat & ACC
  const tinyPngProof = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const fasStandaloneReg = await req('/facilitator/auth/register', {
    method: 'POST',
    body: {
      name: 'Fasilitator Mandiri Member',
      email: `fas.mandiri.${stamp.toLowerCase()}@example.com`,
      phone: '084444444444',
      password: 'Password123',
    },
  });
  const fasMandiriCookie = fasStandaloneReg.setCookie;
  const fasDirectCheckout = await req('/teacher-member/checkout', {
    method: 'POST',
    cookie: fasMandiriCookie,
    body: {
      plan_code: 'silver',
      payment_method: fasBankCode,
      sender_bank: 'Bank BCA',
      proof_image: tinyPngProof,
    },
  });
  check(
    'fasilitator beli member 1-langkah dengan upload bukti langsung berstatus waiting_verification',
    fasDirectCheckout.status === 201
      && fasDirectCheckout.payload.data.transaction.status === 'waiting_verification'
      && fasDirectCheckout.payload.data.transaction.hasProofImage === true
  );
  const fasMemberTxId = fasDirectCheckout.payload.data.transaction.id;
  const adminOverviewForAcc = await req('/admin/teacher-member/overview', { headers: { 'x-admin-key': ADMIN_KEY } });
  const pendingInAdmin = (adminOverviewForAcc.payload?.data?.transactions || []).find((t) => Number(t.id) === Number(fasMemberTxId));
  check(
    'admin melihat transaksi & foto bukti pembayaran fasilitator sebelum ACC',
    Boolean(pendingInAdmin)
      && pendingInAdmin.status === 'waiting_verification'
      && typeof pendingInAdmin.proofImage === 'string'
      && pendingInAdmin.proofImage.startsWith('data:image/png;base64,')
  );
  const adminAccFasMember = await req(`/admin/teacher-member/transactions/${fasMemberTxId}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
  });
  check(
    'admin ACC transaksi member fasilitator -> Silver aktif & diskon pelatihan 15%',
    adminAccFasMember.status === 200 && adminAccFasMember.payload.data.transaction.status === 'paid'
  );
  const fasMeAfterAcc = await req('/facilitator/auth/me', { cookie: fasMandiriCookie });
  check(
    'member tier & diskon pelatihan 15% otomatis aktif pada Portal Fasilitator setelah di-ACC',
    fasMeAfterAcc.status === 200
      && fasMeAfterAcc.payload.data.facilitator.memberTier === 'silver'
      && fasMeAfterAcc.payload.data.facilitator.trainingDiscountPct === 15
  );
  // Perpanjang (extend) member dari Silver -> Gold: masa aktif bertambah di atas expiry aktif
  const firstEndMs = new Date(adminAccFasMember.payload.data.transaction.periodEnd).getTime();
  const fasRenewCheckout = await req('/teacher-member/checkout', {
    method: 'POST',
    cookie: fasMandiriCookie,
    body: {
      plan_code: 'gold',
      payment_method: fasBankCode,
      sender_bank: 'Bank Mandiri',
      proof_image: tinyPngProof,
    },
  });
  const adminAccRenew = await req(`/admin/teacher-member/transactions/${fasRenewCheckout.payload.data.transaction.id}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
  });
  const renewedEndMs = new Date(adminAccRenew.payload.data.transaction.periodEnd).getTime();
  check(
    'perpanjang/upgrade member (Silver -> Gold) menambah durasi di atas sisa masa aktif',
    adminAccRenew.status === 200 && renewedEndMs > firstEndMs + 120 * 24 * 3600 * 1000
  );

  console.log('\n6. Checkout Merchandise dengan diskon Gold (20%) & verifikasi admin');
  const merchOrder = await req('/teacher-member/merchandise/orders', {
    method: 'POST',
    cookie: guruBCookie,
    body: {
      items: [{ itemId: testMerchId, qty: 2 }],
      payment_method: 'BANK_TRANSFER',
      recipient_name: 'Guru Pembeli',
      recipient_phone: '082222222222',
      shipping_address: 'Jl. Pendidikan No. 10, Bandung',
    },
  });
  check(
    'checkout merchandise diskon 20% (2 x 100rb = 200rb -> 160rb)',
    merchOrder.status === 201
      && merchOrder.payload.data.order.discountPct === 20
      && merchOrder.payload.data.order.discountAmount === 40000
      && merchOrder.payload.data.order.totalAmount === 160000
  );
  const orderId = merchOrder.payload.data.order.id;

  const confirmOrder = await req(`/teacher-member/merchandise/orders/${orderId}/confirm`, {
    method: 'POST',
    cookie: guruBCookie,
    body: { sender_bank: 'Bank BRI', sender_account_name: 'Guru Pembeli', proof_reference: `MRC-PAY-${stamp}` },
  });
  check('konfirmasi pembayaran merchandise terkirim', confirmOrder.status === 200);

  const shipOrder = await req(`/admin/teacher-member/orders/${orderId}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { status: 'shipped', tracking_number: `JNE-${stamp}` },
  });
  check(
    'admin verifikasi & tandai pesanan dikirim dengan resi',
    shipOrder.status === 200 && shipOrder.payload.data.order.status === 'shipped' && shipOrder.payload.data.order.trackingNumber === `JNE-${stamp}`
  );

  // Uji tolak pesanan mengembalikan stok
  const merchOrder2 = await req('/teacher-member/merchandise/orders', {
    method: 'POST',
    cookie: guruBCookie,
    body: {
      items: [{ itemId: testMerchId, qty: 3 }],
      payment_method: 'BANK_TRANSFER',
      shipping_address: 'Jl. Pendidikan No. 10, Bandung',
    },
  });
  check('pesanan ke-2 dibuat (stok tersisa 5)', merchOrder2.status === 201);
  await req(`/admin/teacher-member/orders/${merchOrder2.payload.data.order.id}/reject`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { reason: 'Uji tolak & kembalikan stok' },
  });
  const adminAfterReject = await req('/admin/teacher-member/overview', { headers: { 'x-admin-key': ADMIN_KEY } });
  const itemAfterReject = adminAfterReject.payload.data.merchandise.find((i) => i.id === testMerchId);
  check('stok kembali dari 5 ke 8 setelah pesanan ditolak', itemAfterReject && itemAfterReject.stock === 8);

  console.log('\n7. Uji upgrade ke Platinum (diskon pelatihan 50% & merch 30%)');
  const grantPlat = await req(`/admin/teacher-member/teachers/${guruBId}/grant`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { tier_code: 'platinum', months: 12 },
  });
  check('aktivasi Platinum berhasil', grantPlat.status === 200 && grantPlat.payload.data.tier === 'platinum');
  const feePreviewPlat = await req(`/facilitator/training-fee-preview?teacher_code=${guruBCode}`);
  check('diskon pelatihan Platinum 50% (100rb -> 50rb)', feePreviewPlat.payload.data.discountPct === 50 && feePreviewPlat.payload.data.finalFee === 50000);

  console.log('\n8. Promo Kepala Sekolah: min. 5 Guru Member = Diskon 20% Paket Pro Sekolah');
  const hmBefore = await req('/headmaster/monitoring', { cookie: hmCookie });
  check(
    'sebelum 5 guru, promo kepsek belum eligible (2/5)',
    hmBefore.status === 200
      && hmBefore.payload.data.schoolPromo.activeMemberCount === 2
      && hmBefore.payload.data.schoolPromo.eligible === false
      && hmBefore.payload.data.schoolPromo.discountPct === 0
  );

  // Tambah 3 guru lagi dan aktifkan Silver agar total = 5 guru member aktif
  for (let i = 1; i <= 3; i += 1) {
    const regExtra = await req('/auth/register', {
      method: 'POST',
      body: {
        school_code: codes.schoolCode,
        name: `Guru Silver ${i}`,
        email: `guru.s${i}.${stamp.toLowerCase()}@example.com`,
        password: 'Password123',
      },
    });
    const extraId = regExtra.payload.data.teacher.id;
    await req(`/admin/teacher-member/teachers/${extraId}/grant`, {
      method: 'POST',
      headers: { 'x-admin-key': ADMIN_KEY },
      body: { tier_code: 'silver', months: 3 },
    });
  }

  const hmAfter = await req('/headmaster/monitoring', { cookie: hmCookie });
  check(
    'setelah 5 guru member aktif, promo kepsek terbuka diskon 20%',
    hmAfter.status === 200
      && hmAfter.payload.data.schoolPromo.activeMemberCount === 5
      && hmAfter.payload.data.schoolPromo.eligible === true
      && hmAfter.payload.data.schoolPromo.discountPct === 20
  );

  const subOverview = await req('/subscriptions/overview', { cookie: guruBCookie });
  check('overview langganan sekolah melaporkan schoolPromo 20%', subOverview.status === 200 && subOverview.payload.data.schoolPromo.discountPct === 20);

  // Guru tidak boleh membeli paket; pembelian dilakukan Kepala Sekolah.
  const teacherBuy = await req('/subscriptions/checkout', {
    method: 'POST',
    cookie: guruBCookie,
    body: { plan_code: 'pro_yearly', payment_method: 'QRIS', payer_name: 'Guru' },
  });
  check('guru ditolak membeli paket sekolah (403 HEADMASTER_ONLY)', teacherBuy.status === 403 && teacherBuy.payload.code === 'HEADMASTER_ONLY');

  // Checkout Pro Tahunan oleh Kepsek (harga normal 2.490.000 -> ekstra diskon 20% = 498.000 -> 1.992.000 via QRIS)
  const subCheckout = await req('/headmaster/subscription/checkout', {
    method: 'POST',
    cookie: hmCookie,
    body: {
      plan_code: 'pro_yearly',
      payment_method: 'QRIS',
      payer_name: 'Bendahara Sekolah',
    },
  });
  check(
    'checkout Paket Pro otomatis terpotong 20% Promo Kepsek (2.490.000 -> 1.992.000)',
    subCheckout.status === 201
      && subCheckout.payload.data.transaction.schoolPromoPct === 20
      && subCheckout.payload.data.transaction.schoolPromoAmount === 498000
      && subCheckout.payload.data.transaction.totalAmount === 1992000
  );

  console.log('\n9. Guru Akun Free Mandiri (tanpa sekolah) + Kepsek cari NIP & tarik guru ke sekolah');
  const testNip = `199001012020${String(Date.now()).slice(-6)}`;
  const regFree = await req('/auth/register', {
    method: 'POST',
    body: {
      name: 'Guru Mandiri NIP',
      email: `guru.mandiri.${stamp.toLowerCase()}@example.com`,
      password: 'Password123',
      nip: testNip,
      nuptk: '9988776655',
      specialty: 'Matematika SD',
      city: 'Kota Bandung',
    },
  });
  check(
    'guru daftar akun free mandiri tanpa kode sekolah berhasil',
    regFree.status === 201
      && regFree.payload.data.teacher.hasSchool === false
      && regFree.payload.data.teacher.planTier === 'free'
      && regFree.payload.data.teacher.nip === testNip
  );
  const freeCookie = regFree.setCookie;
  const freeTeacherId = regFree.payload.data.teacher.id;

  // Guru tanpa sekolah TIDAK bisa mengakses fitur sekolah (harus terkunci 403)
  const lockedChildren = await req('/children', { cookie: freeCookie });
  const lockedBookings = await req('/bookings/venues', { cookie: freeCookie });
  check(
    'guru tanpa sekolah terkunci dari fitur sekolah (children, bookings)',
    lockedChildren.status === 403
      && lockedBookings.status === 403
  );

  // Guru mandiri tetap bisa beli Member Silver (Rp 100rb) & akses E-Book/Webinar/Merch via rekening Admin
  const freeCheckout = await req('/teacher-member/checkout', {
    method: 'POST',
    cookie: freeCookie,
    body: { plan_code: 'silver', payment_method: 'BANK_TRANSFER' },
  });
  check('guru mandiri checkout Silver 100rb berhasil', freeCheckout.status === 201 && freeCheckout.payload.data.transaction.totalAmount === 100000);
  await req(`/admin/teacher-member/transactions/${freeCheckout.payload.data.transaction.id}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
  });

  // Kepala sekolah mencari guru berdasarkan NIP
  const searchByNip = await req(`/headmaster/search-teachers?q=${encodeURIComponent(testNip)}`, { cookie: hmCookie });
  check(
    'kepsek cari guru via NIP menemukan guru mandiri berstatus Silver',
    searchByNip.status === 200
      && searchByNip.payload.data.teachers.length === 1
      && searchByNip.payload.data.teachers[0].id === freeTeacherId
      && searchByNip.payload.data.teachers[0].membership.tier === 'silver'
  );

  // Kepala sekolah menarik guru tersebut ke sekolahnya
  const pulled = await req('/headmaster/pull-teacher', {
    method: 'POST',
    cookie: hmCookie,
    body: { teacher_id: freeTeacherId, assigned_class: '6A' },
  });
  check(
    'kepsek tarik guru ke sekolah berhasil & jumlah member sekolah bertambah menjadi 6',
    pulled.status === 200
      && pulled.payload.data.teacher.assignedClass === '6A'
      && pulled.payload.data.schoolPromo.activeMemberCount === 6
  );

  // Setelah ditarik ke sekolah, fitur sekolah (data anak & kunjungan) langsung terbuka
  const unlockedChildren = await req('/children', { cookie: freeCookie });
  const unlockedBookings = await req('/bookings/venues', { cookie: freeCookie });
  check('setelah ditarik Kepsek ke sekolah, fitur sekolah terbuka (200)', unlockedChildren.status === 200 && unlockedBookings.status === 200);

  console.log('\n10. Toko Resmi Admin Kidversa terbuka untuk SEMUA role (Kepsek, Orang Tua/Umum, & Guru)');
  const hmCatalog = await req('/store/catalog', { cookie: hmCookie });
  check(
    'kepala sekolah mengakses katalog toko admin (tanpa diskon member, penjual Admin Kidversa)',
    hmCatalog.status === 200
      && hmCatalog.payload.data.seller.name.includes('Admin Kidversa')
      && hmCatalog.payload.data.buyer.role === 'kepala_sekolah'
      && hmCatalog.payload.data.buyer.discountPct === 0
      && hmCatalog.payload.data.items.length > 0
  );
  const storeItem = hmCatalog.payload.data.items[0];
  const storeBankCode = hmCatalog.payload.data.bankAccounts[0].code;

  const hmOrderRes = await req('/store/orders', {
    method: 'POST',
    cookie: hmCookie,
    body: {
      items: [{ itemId: storeItem.id, qty: 1 }],
      payment_method: storeBankCode,
      recipient_name: 'Kepala Sekolah SD Uji',
      recipient_phone: '085555555555',
      shipping_address: 'Jl. Merdeka No. 1, Bandung',
    },
  });
  check(
    'kepala sekolah berhasil checkout barang di Toko Admin Kidversa',
    hmOrderRes.status === 201
      && hmOrderRes.payload.data.order.buyerRole === 'kepala_sekolah'
      && hmOrderRes.payload.data.order.buyerRoleLabel === 'Kepala Sekolah'
      && hmOrderRes.payload.data.order.sellerName.includes('Admin Kidversa')
  );

  // Orang tua / umum (tanpa login guru) checkout 1-langkah + upload bukti bayar
  const parentTinyProof = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const parentOrderRes = await req('/store/orders', {
    method: 'POST',
    body: {
      buyer_role: 'orang_tua',
      items: [{ itemId: storeItem.id, qty: 1 }],
      payment_method: storeBankCode,
      recipient_name: 'Orang Tua Siswa',
      recipient_phone: '086666666666',
      shipping_address: 'Jl. Pelajar No. 9, Cimahi',
      sender_bank: 'Bank BCA',
      proof_image: parentTinyProof,
    },
  });
  check(
    'orang tua/umum berhasil membeli barang + upload bukti 1-langkah (waiting_verification)',
    parentOrderRes.status === 201
      && parentOrderRes.payload.data.order.status === 'waiting_verification'
      && parentOrderRes.payload.data.order.buyerRole === 'orang_tua'
      && parentOrderRes.payload.data.order.hasProofImage === true
  );
  const parentOrderId = parentOrderRes.payload.data.order.id;
  const parentOrderNo = parentOrderRes.payload.data.order.orderNumber;

  const trackedOrder = await req(`/store/orders/track?order_number=${encodeURIComponent(parentOrderNo)}`);
  check(
    'lacak nomor pesanan toko publik mengembalikan status & detail ringkas',
    trackedOrder.status === 200 && trackedOrder.payload.data.order.orderNumber === parentOrderNo
  );

  const adminStoreOrders = await req('/admin/teacher-member/overview', { headers: { 'x-admin-key': ADMIN_KEY } });
  const foundParentOrder = (adminStoreOrders.payload?.data?.orders || []).find((o) => Number(o.id) === Number(parentOrderId));
  check(
    'admin melihat pesanan toko multi-role beserta role Orang Tua & foto bukti',
    Boolean(foundParentOrder)
      && foundParentOrder.buyerRoleLabel === 'Orang Tua'
      && typeof foundParentOrder.proofImage === 'string'
  );
  const adminAccStoreOrder = await req(`/admin/teacher-member/orders/${parentOrderId}/verify`, {
    method: 'POST',
    headers: { 'x-admin-key': ADMIN_KEY },
    body: { status: 'shipped', tracking_number: `KDV-RESI-${stamp}` },
  });
  check(
    'admin ACC & kirim pesanan toko multi-role dengan nomor resi',
    adminAccStoreOrder.status === 200
      && adminAccStoreOrder.payload.data.order.status === 'shipped'
      && adminAccStoreOrder.payload.data.order.trackingNumber === `KDV-RESI-${stamp}`
  );
}

async function main() {
  const dbPath = path.join(TMP, 'portal.sqlite');
  const uploadsDir = path.join(TMP, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(PORT),
      PORTAL_DB_PATH: dbPath,
      PORTAL_UPLOADS_DIR: uploadsDir,
      PORTAL_VENUES: '[]',
      DETECTION_ENABLED: '0',
      OLLAMA_BASE_URL: 'http://127.0.0.1:9',
    },
  });

  let serverLog = '';
  server.stdout.on('data', (c) => { serverLog += c.toString(); });
  server.stderr.on('data', (c) => { serverLog += c.toString(); });

  try {
    await waitForHealth();
    await runTests();
    console.log(`\nHASIL: ${passed} lulus, ${failed} gagal`);
    if (failed > 0) {
      console.error('Detail gagal:', failures);
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('ERROR:', err.message);
    if (serverLog) console.error(serverLog.slice(-2000));
    process.exitCode = 1;
  } finally {
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise((r) => {
        const t = setTimeout(() => { try { server.kill('SIGKILL'); } catch (e) {} r(); }, 3000);
        server.once('exit', () => { clearTimeout(t); r(); });
      });
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (err) {}
  }
}

main();
