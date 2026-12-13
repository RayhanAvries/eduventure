/**
 * avries-smoke.js - uji integrasi AVRIES (Kidversa School Eduventure Management).
 *
 * Cakupan:
 *   1. Metadata Avries di /meta (4 layanan, 6 tahap, 2 mode).
 *   2. Wisata Dikelola Sendiri (self_managed): alur lama tetap jalan.
 *   3. Pembelian Jasa Manajemen Avries: paket, invoice, bukti bayar,
 *      verifikasi/penolakan Admin, buku besar, mode pengelolaan.
 *   4. Kunjungan Dikelola Kidversa: 6 tahap (registrasi -> pre-visit ->
 *      eduventure day -> post-visit/passport -> school engagement), pembagian
 *      tugas (wisata ditolak saat menyetujui/check-in), koordinasi dua arah.
 *   5. Guru & kepala sekolah: timeline, paket Pre-Visit (PDF), konfirmasi
 *      kesiapan, Post-Visit Learning Record, tanggapan engagement.
 *   6. School Relationship Management (CRM) di Admin + passport orang tua.
 *
 * Jalankan lewat `npm test` (server uji + database sementara).
 */

const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:3199/api/v1').replace(/\/+$/, '');
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK  ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

async function request(path, { method = 'GET', body, headers: extra = {}, raw = false, cookie = '' } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const setCookie = setCookies.map((item) => item.split(';')[0]).join('; ');
  if (raw) {
    return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()), setCookie };
  }
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch (err) { payload = { raw: text }; }
  return { status: res.status, payload, setCookie };
}

const admin = (path, options = {}) => request(path, { ...options, headers: { 'x-admin-key': ADMIN_KEY } });

function futureDate(days = 7) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

async function registerVenue(stamp, suffix) {
  const res = await request('/venue/auth/register', {
    method: 'POST',
    body: {
      venue_name: `Destinasi Mitra ${suffix} ${stamp}`,
      kind: 'Eduwisata',
      city: 'Kota Bandung',
      address: 'Jl. Uji Avries No. 1',
      description: 'Destinasi wisata mitra untuk uji Avries.',
      whatsapp: '081200000001',
      owner_name: `Pengelola ${suffix}`,
      email: `avries.${suffix.toLowerCase()}.${stamp.toLowerCase()}@example.com`,
      password: 'rahasia123',
      phone: '081200000002',
    },
  });
  const cookie = res.setCookie;
  const venue = res.payload && res.payload.data ? res.payload.data.venue : null;
  const packages = (await request('/venue/packages', { cookie })).payload.data.packages;
  const session = (await request('/venue/sessions', {
    method: 'POST',
    cookie,
    body: {
      package_id: packages[0].id,
      title: 'Sesi Pagi',
      visit_date: futureDate(10),
      start_time: '08:00',
      end_time: '11:00',
      quota: 60,
      status: 'open',
    },
  })).payload.data.session;
  return { status: res.status, cookie, venue, pkg: packages[0], session };
}

async function main() {
  const stamp = Date.now().toString(36).toUpperCase();
  console.log('='.repeat(78));
  console.log('SMOKE TEST — Avries (Kidversa School Eduventure Management)');
  console.log(`API : ${BASE}`);
  console.log('='.repeat(78));

  // ------------------------------------------------------------------ meta
  section('1. Metadata Avries');
  const meta = await request('/meta');
  const avriesMeta = meta.payload && meta.payload.data && meta.payload.data.avries;
  check('meta memuat Avries', Boolean(avriesMeta && avriesMeta.brand.name === 'Avries'));
  check('4 layanan administrasi', avriesMeta && avriesMeta.services.length === 4, avriesMeta && avriesMeta.services.length);
  check('6 tahap alur layanan', avriesMeta && avriesMeta.stages.length === 6
    && avriesMeta.stages[0].key === 'inquiry' && avriesMeta.stages[5].key === 'school_engagement');
  check('2 mode pengelolaan', avriesMeta && avriesMeta.managementModes.length === 2);

  // ------------------------------------------------------------ sekolah
  section('2. Sekolah, kepala sekolah, guru, anak');
  const school = await request('/auth/register-school', {
    method: 'POST',
    body: { school_name: `SD Avries ${stamp}`, city: 'Kota Bandung', education_level: 'SD', headmaster_name: 'Kepala Avries' },
  });
  check('daftar sekolah', school.status === 201, `HTTP ${school.status}`);
  const schoolId = school.payload.data.school.id;
  const { schoolCode, headmasterCode } = school.payload.data.codes;
  const hmLogin = await request('/headmaster/login', { method: 'POST', body: { code: headmasterCode } });
  const hmCookie = hmLogin.setCookie;
  check('login kepala sekolah', hmLogin.status === 200, `HTTP ${hmLogin.status}`);
  await request('/headmaster/classes', { method: 'POST', body: { name: '5A' }, cookie: hmCookie });
  const license = await admin(`/admin/schools/${schoolId}/license`, { method: 'POST', body: { status: 'active', months: 12 } });
  check('aktivasi lisensi', license.status === 200, `HTTP ${license.status}`);
  const teacherReg = await request('/auth/register', {
    method: 'POST',
    body: { name: 'Guru Avries', email: `guru.avries.${stamp.toLowerCase()}@example.com`, password: 'rahasia123', school_code: schoolCode },
  });
  check('daftar guru', teacherReg.status === 201, `HTTP ${teacherReg.status}`);
  let teacherCookie = teacherReg.setCookie;
  const teacher = async (path, options = {}) => request(path, { ...options, cookie: teacherCookie });
  const children = [];
  for (const [index, name] of ['Raka Putra', 'Sari Ayu', 'Dimas Arya'].entries()) {
    const res = await teacher('/children', { method: 'POST', body: { name, gender: index === 1 ? 'P' : 'L', class_name: '5A' } });
    children.push(res.payload.data.child);
  }
  check('tambah 3 anak', children.every((c) => c && c.id));
  const childIds = JSON.stringify(children.map((c) => c.id));

  const applyBody = (v) => ({
    venue_code: v.venue.code,
    session_id: v.session.id,
    package_id: v.pkg.id,
    child_ids: childIds,
    teacher_count: 1,
    companion_count: 0,
    pic_name: 'Guru Avries',
    pic_phone: '081200000003',
  });

  // ------------------------------------------------------- self-managed
  section('3. Wisata Dikelola Sendiri (self_managed)');
  const selfVenue = await registerVenue(stamp, 'Mandiri');
  check('daftar wisata mandiri', selfVenue.status === 201, `HTTP ${selfVenue.status}`);
  check('mode bawaan self_managed', selfVenue.venue.managementMode === 'self_managed', selfVenue.venue.managementMode);
  const selfApply = await teacher('/bookings/apply', { method: 'POST', body: applyBody(selfVenue) });
  check('ajukan ke wisata mandiri', selfApply.status === 201, `HTTP ${selfApply.status}`);
  const selfBookingId = selfApply.payload.data.booking.id;
  const selfApprove = await request(`/venue/bookings/${selfBookingId}/status`, {
    method: 'POST', cookie: selfVenue.cookie, body: { status: 'APPROVED', notes: 'Silakan datang.' },
  });
  check('wisata mandiri tetap menyetujui sendiri', selfApprove.status === 200, `HTTP ${selfApprove.status}`);
  check('booking mandiri bertanda Dikelola Wisata', selfApprove.payload.data.booking.managementMode === 'self_managed');
  const selfList = (await teacher('/bookings')).payload.data.bookings.find((b) => b.id === selfBookingId);
  check('timeline 6 tahap untuk booking mandiri', selfList && selfList.avries && selfList.avries.timeline.length === 6);
  check('tahap mandiri diturunkan dari status (pre_visit_prep)', selfList && selfList.avries.stage === 'pre_visit_prep', selfList && selfList.avries.stage);

  // ------------------------------------------------- pembelian jasa
  section('4. Pembelian Jasa Manajemen Avries');
  const managed = await registerVenue(stamp, 'Avries');
  check('daftar wisata kedua', managed.status === 201, `HTTP ${managed.status}`);
  const vm = (path, options = {}) => request(path, { ...options, cookie: managed.cookie });
  const overview = await vm('/venue/management-service');
  check('lihat layanan manajemen', overview.status === 200, `HTTP ${overview.status}`);
  check('mode awal self_managed', overview.payload.data.mode === 'self_managed');
  check('daftar paket jasa tersedia', overview.payload.data.plans.length >= 3, overview.payload.data.plans.length);
  check('metode bayar tersedia', overview.payload.data.paymentMethods.length >= 1);
  check('alias /venue-manager melayani endpoint yang sama',
    (await request('/venue-manager/management-service', { cookie: managed.cookie })).status === 200);

  const earlyMode = await vm('/venue/management-service/mode', { method: 'PUT', body: { mode: 'kidversa_managed' } });
  check('mode Kidversa ditolak tanpa paket aktif', earlyMode.status === 409 && earlyMode.payload.code === 'MANAGEMENT_SERVICE_INACTIVE', `HTTP ${earlyMode.status}`);

  const method = overview.payload.data.paymentMethods[0].code;
  const order = await vm('/venue/management-service/order', {
    method: 'POST', body: { plan_code: 'AVR-START', payment_method: method, payer_name: 'Pengelola Avries' },
  });
  check('pesan jasa Avries', order.status === 201, `HTTP ${order.status} ${JSON.stringify(order.payload).slice(0, 160)}`);
  const orderData = order.payload.data.order;
  check('invoice status pending', orderData.status === 'pending' && /^INV-JM-/.test(orderData.invoiceNumber), orderData.invoiceNumber);
  check('total = harga + biaya admin', orderData.totalAmount === orderData.baseAmount + orderData.adminFee);
  const dupOrder = await vm('/venue/management-service/order', {
    method: 'POST', body: { plan_code: 'AVR-GROW', payment_method: method, payer_name: 'Pengelola Avries' },
  });
  check('tidak boleh dua invoice terbuka', dupOrder.status === 409 && dupOrder.payload.code === 'ORDER_OPEN', `HTTP ${dupOrder.status}`);
  const badProof = await vm('/venue/management-service/confirm', { method: 'POST', body: { proof_image: 'bukan-gambar' } });
  check('bukti bukan gambar ditolak', badProof.status === 400, `HTTP ${badProof.status}`);
  const confirm = await vm('/venue/management-service/confirm', {
    method: 'POST',
    body: {
      order_id: orderData.id,
      proof_reference: 'TRF-AVR-001',
      sender_bank: 'Bank BCA',
      sender_account_name: 'Pengelola Avries',
      proof_image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    },
  });
  check('unggah bukti bayar', confirm.status === 200 && confirm.payload.data.order.status === 'waiting_verification', `HTTP ${confirm.status}`);
  check('hash bukti tercatat', Boolean(confirm.payload.data.order.proofHash));

  const adminOverview = await admin('/admin/avries/management');
  const adminOrder = adminOverview.payload.data.orders.find((o) => o.id === orderData.id);
  check('Admin melihat invoice menunggu verifikasi', adminOrder && adminOrder.status === 'waiting_verification');
  const ledger = await admin('/admin/transactions');
  const ledgerRow = ledger.payload.data.allTransactions.find((t) => t.uid === `vm-${orderData.id}`);
  check('invoice masuk buku besar Admin', Boolean(ledgerRow && ledgerRow.category === 'venue_management'));
  check('ringkasan buku besar menghitung jasa wisata', ledger.payload.data.unifiedStats.venueManagementCount >= 1);

  const verify = await admin(`/admin/avries/management/orders/${orderData.id}/verify`, { method: 'POST', body: {} });
  check('Admin verifikasi lunas', verify.status === 200 && verify.payload.data.order.status === 'paid', `HTTP ${verify.status}`);
  check('bukti gambar dibersihkan setelah lunas', verify.payload.data.order.proofImage === null && Boolean(verify.payload.data.order.proofClearedAt));
  const afterPaid = (await vm('/venue/management-service')).payload.data;
  check('mode otomatis kidversa_managed', afterPaid.mode === 'kidversa_managed', afterPaid.mode);
  check('masa jasa aktif', afterPaid.serviceActive && Boolean(afterPaid.expiresAt));
  const ledgerPaid = (await admin('/admin/transactions')).payload.data.unifiedStats;
  check('pendapatan jasa wisata masuk buku besar', ledgerPaid.venueManagementRevenue >= orderData.totalAmount, ledgerPaid.venueManagementRevenue);

  // Penolakan & pembatalan invoice kedua.
  const order2 = await vm('/venue/management-service/order', {
    method: 'POST', body: { plan_code: 'AVR-GROW', payment_method: method, payer_name: 'Pengelola Avries' },
  });
  check('pesan perpanjangan', order2.status === 201, `HTTP ${order2.status}`);
  await vm(`/venue/management-service/orders/${order2.payload.data.order.id}/confirm`, { method: 'POST', body: { proof_reference: 'TRF-SALAH' } });
  const reject = await admin(`/admin/avries/management/orders/${order2.payload.data.order.id}/reject`, {
    method: 'POST', body: { reason: 'Nominal tidak sesuai.' },
  });
  check('Admin menolak bukti', reject.status === 200 && reject.payload.data.order.status === 'rejected');
  const cancel = await vm(`/venue/management-service/orders/${order2.payload.data.order.id}/cancel`, { method: 'POST', body: {} });
  check('pengelola membatalkan invoice ditolak', cancel.status === 200 && cancel.payload.data.order.status === 'cancelled');

  // CRUD paket jasa oleh Admin.
  const planCreate = await admin('/admin/avries/management/plans', {
    method: 'POST', body: { code: `AVR-T${stamp.slice(-4)}`, name: 'Paket Uji', price: 100000, durationMonths: 1, features: ['Fitur uji'] },
  });
  check('Admin tambah paket jasa', planCreate.status === 201, `HTTP ${planCreate.status} ${JSON.stringify(planCreate.payload).slice(0, 120)}`);
  const planUpdate = await admin(`/admin/avries/management/plans/${planCreate.payload.data.plan.id}`, { method: 'PUT', body: { price: 125000 } });
  check('Admin ubah paket jasa', planUpdate.status === 200 && planUpdate.payload.data.plan.price === 125000);
  const planDelete = await admin(`/admin/avries/management/plans/${planCreate.payload.data.plan.id}`, { method: 'DELETE' });
  check('Admin hapus paket jasa yang belum dipakai', planDelete.status === 200 && planDelete.payload.data.deleted === true);
  const usedPlanDelete = await admin(`/admin/avries/management/plans/${orderData.planId}`, { method: 'DELETE' });
  check('paket terpakai hanya dinonaktifkan', usedPlanDelete.status === 200 && usedPlanDelete.payload.data.deactivated === true);
  await admin(`/admin/avries/management/plans/${orderData.planId}`, { method: 'PUT', body: { status: 'active' } });

  // ------------------------------------------------ kode gratis & 12 bulan
  section('4b. Kode gratis jasa manajemen & paket annual 12 bulan');
  const plans = (await admin('/admin/avries/management')).payload.data.plans;
  const annual = plans.find((p) => p.code === 'AVR-YEAR');
  check('paket annual 12 bulan tersedia', annual && annual.durationMonths === 12 && !/Avries/.test(annual.name), annual && annual.name);
  const annualEdit = await admin(`/admin/avries/management/plans/${annual.id}`, { method: 'PUT', body: { durationMonths: 12, price: 2500000 } });
  check('Admin mengatur paket annual', annualEdit.status === 200 && annualEdit.payload.data.plan.price === 2500000);
  const tooLong = await admin(`/admin/avries/management/plans/${annual.id}`, { method: 'PUT', body: { durationMonths: 13 } });
  check('durasi paket di atas 12 bulan ditolak', tooLong.status === 400, `HTTP ${tooLong.status}`);
  await admin(`/admin/avries/management/plans/${annual.id}`, { method: 'PUT', body: { price: 2400000 } });

  const freeCode = `GRATIS-${stamp.slice(-5)}`;
  const badVoucher = await admin('/admin/avries/management/vouchers', { method: 'POST', body: { code: 'X1-BAD', durationMonths: 13 } });
  check('kode gratis di atas 12 bulan ditolak', badVoucher.status === 400, `HTTP ${badVoucher.status}`);
  const voucher = await admin('/admin/avries/management/vouchers', {
    method: 'POST', body: { code: freeCode, planId: annual.id, durationMonths: 12, maxUses: 1, notes: 'Mitra awal' },
  });
  check('Admin membuat kode gratis 12 bulan', voucher.status === 201 && voucher.payload.data.voucher.usable, `HTTP ${voucher.status} ${JSON.stringify(voucher.payload).slice(0, 140)}`);
  const dupVoucher = await admin('/admin/avries/management/vouchers', { method: 'POST', body: { code: freeCode.toLowerCase() } });
  check('kode ganda ditolak', dupVoucher.status === 409, `HTTP ${dupVoucher.status}`);

  const freeVenue = await registerVenue(stamp, 'Gratis');
  const fv = (path, options = {}) => request(path, { ...options, cookie: freeVenue.cookie });
  const wrongCode = await fv('/venue/management-service/redeem', { method: 'POST', body: { code: 'TIDAK-ADA' } });
  check('kode salah ditolak', wrongCode.status === 404, `HTTP ${wrongCode.status}`);
  const redeem = await fv('/venue/management-service/redeem', { method: 'POST', body: { code: freeCode.toLowerCase() } });
  check('wisata menukar kode gratis', redeem.status === 201, `HTTP ${redeem.status} ${JSON.stringify(redeem.payload).slice(0, 160)}`);
  const freeOrder = redeem.payload.data.order;
  check('invoice gratis Rp0 dan lunas', freeOrder.totalAmount === 0 && freeOrder.status === 'paid' && freeOrder.isFree);
  check('potongan sebesar harga paket', freeOrder.discountAmount === annual.price, freeOrder.discountAmount);
  const months = Math.round((new Date(freeOrder.periodEnd) - new Date(freeOrder.periodStart)) / (30.44 * 86400000));
  check('masa gratis 12 bulan', months === 12, months);
  check('mode langsung Dikelola Kidversa', redeem.payload.data.overview.mode === 'kidversa_managed');
  const reuse = await vm('/venue/management-service/redeem', { method: 'POST', body: { code: freeCode } });
  check('kode habis tidak bisa dipakai lagi', reuse.status === 409 && reuse.payload.code === 'VOUCHER_UNUSABLE', `HTTP ${reuse.status}`);
  const lockedCode = await admin('/admin/avries/management/vouchers', {
    method: 'POST', body: { code: `KHUSUS-${stamp.slice(-5)}`, durationMonths: 3, venueId: freeVenue.venue.id },
  });
  const otherVenue = await vm('/venue/management-service/redeem', { method: 'POST', body: { code: lockedCode.payload.data.voucher.code } });
  check('kode khusus wisata tidak bisa dipakai wisata lain', otherVenue.status === 409 && otherVenue.payload.code === 'VOUCHER_OTHER_VENUE', `HTTP ${otherVenue.status}`);
  const freeLedger = (await admin('/admin/transactions')).payload.data.allTransactions.find((t) => t.uid === `vm-${freeOrder.id}`);
  check('aktivasi gratis tercatat di buku besar', Boolean(freeLedger && freeLedger.totalAmount === 0 && freeLedger.categoryLabel === 'Jasa Manajemen'));
  const usedDelete = await admin(`/admin/avries/management/vouchers/${voucher.payload.data.voucher.id}`, { method: 'DELETE' });
  check('kode terpakai hanya dinonaktifkan', usedDelete.status === 200 && usedDelete.payload.data.deactivated === true);
  const unusedDelete = await admin(`/admin/avries/management/vouchers/${lockedCode.payload.data.voucher.id}`, { method: 'DELETE' });
  check('kode belum terpakai dihapus', unusedDelete.status === 200 && unusedDelete.payload.data.deleted === true);

  // ----------------------------------------- kunjungan Dikelola Kidversa
  section('5. Kunjungan Dikelola Kidversa — Registration & Confirmation');
  const venueForTeacher = await teacher(`/bookings/venues/${managed.venue.code}`);
  check('guru melihat penanda Dikelola Kidversa', venueForTeacher.payload.data.venue.managedByKidversa === true);
  const apply = await teacher('/bookings/apply', { method: 'POST', body: applyBody(managed) });
  check('ajukan ke wisata Avries', apply.status === 201, `HTTP ${apply.status}`);
  const bookingId = apply.payload.data.booking.id;
  const listed = (await teacher('/bookings')).payload.data.bookings.find((b) => b.id === bookingId);
  check('booking tercatat kidversa_managed', listed && listed.managementMode === 'kidversa_managed');
  check('tahap awal registration_confirmation', listed && listed.avries.stage === 'registration_confirmation', listed && listed.avries.stage);

  const venueApprove = await vm(`/venue/bookings/${bookingId}/status`, { method: 'POST', body: { status: 'APPROVED' } });
  check('wisata tidak menyetujui booking Avries', venueApprove.status === 409 && venueApprove.payload.code === 'MANAGED_BY_KIDVERSA', `HTTP ${venueApprove.status}`);
  const venueCoord = await vm(`/venue/bookings/${bookingId}/coordination`, { method: 'POST', body: { message: 'Jadwal pagi tersedia, area pos 2 sedang perawatan.' } });
  check('wisata mengirim koordinasi ke Avries', venueCoord.status === 201, `HTTP ${venueCoord.status}`);
  const venueBookings = (await vm('/venue/bookings')).payload.data.bookings.find((b) => b.id === bookingId);
  check('daftar wisata menampilkan status Avries', venueBookings && venueBookings.managedByKidversa === true);

  const adminList = await admin('/admin/avries/bookings');
  check('Admin melihat kunjungan Avries', adminList.payload.data.bookings.some((b) => b.id === bookingId));
  const preEarly = await admin(`/admin/avries/bookings/${bookingId}/pre-visit`, { method: 'PUT', body: { send: true } });
  check('pre-visit sebelum konfirmasi ditolak', preEarly.status === 409, `HTTP ${preEarly.status}`);
  const selfViaAdmin = await admin(`/admin/avries/bookings/${selfBookingId}`);
  check('booking mandiri tidak diproses Avries', selfViaAdmin.status === 409, `HTTP ${selfViaAdmin.status}`);
  const regConfirm = await admin(`/admin/avries/bookings/${bookingId}/registration`, {
    method: 'POST', body: { action: 'confirm', notes: 'Data sekolah terverifikasi.', schedule_note: 'Kumpul pukul 07.45 di gerbang utama.' },
  });
  check('Admin konfirmasi registrasi', regConfirm.status === 200 && regConfirm.payload.data.booking.status === 'APPROVED', `HTTP ${regConfirm.status}`);
  check('tahap pindah ke pre_visit_prep', regConfirm.payload.data.avries.stage === 'pre_visit_prep');
  check('log koordinasi dua arah', regConfirm.payload.data.avries.coordination.length >= 2
    && regConfirm.payload.data.avries.coordination.some((c) => c.from === 'venue'));

  section('6. Pre-Visit Preparation');
  const teacherBefore = await teacher(`/bookings/${bookingId}/avries`);
  check('guru belum melihat paket sebelum dikirim', teacherBefore.status === 200 && teacherBefore.payload.data.avries.preVisit.available === false);
  const pdfEarly = await teacher(`/bookings/${bookingId}/avries/pre-visit.pdf`, { raw: true });
  check('PDF belum tersedia sebelum dikirim', pdfEarly.status === 409, `HTTP ${pdfEarly.status}`);
  const preSend = await admin(`/admin/avries/bookings/${bookingId}/pre-visit`, {
    method: 'PUT',
    body: {
      teacherGuide: 'Guru mendampingi kelompok sepanjang kegiatan; materi dipandu destinasi wisata mitra.',
      equipment: ['Botol minum', 'Topi', 'Jas hujan ringan'],
      safetyInfo: ['Tetap dalam kelompok', 'Kenali titik kumpul'],
      childPrep: 'Sarapan dan istirahat cukup.',
      send: true,
    },
  });
  check('Admin kirim paket persiapan', preSend.status === 200 && Boolean(preSend.payload.data.avries.preVisit.sentAt), `HTTP ${preSend.status}`);
  const teacherAfter = (await teacher(`/bookings/${bookingId}/avries`)).payload.data.avries;
  check('guru menerima panduan & perlengkapan', teacherAfter.preVisit.available && teacherAfter.preVisit.equipment.length === 3);
  check('daftar peserta final terbaca', teacherAfter.preVisit.participants.length === 3, teacherAfter.preVisit.participants.length);
  check('guru tidak melihat log koordinasi internal', teacherAfter.coordination.length === 0);
  const pdf = await teacher(`/bookings/${bookingId}/avries/pre-visit.pdf`, { raw: true });
  check('unduh PDF Pre-Visit (guru)', pdf.status === 200 && pdf.buffer.slice(0, 4).toString() === '%PDF', `HTTP ${pdf.status}`);
  const ack = await teacher(`/bookings/${bookingId}/avries/ack`, { method: 'POST', body: { status: 'ready', note: 'Bus siap.' } });
  check('guru konfirmasi kesiapan', ack.status === 200 && ack.payload.data.ack.status === 'ready', `HTTP ${ack.status}`);
  const hmDetail = await request(`/headmaster/avries/bookings/${bookingId}`, { cookie: hmCookie });
  check('kepala sekolah melihat detail Avries', hmDetail.status === 200 && hmDetail.payload.data.avries.preVisit.ack.status === 'ready', `HTTP ${hmDetail.status}`);
  const hmPdf = await request(`/headmaster/avries/bookings/${bookingId}/pre-visit.pdf`, { raw: true, cookie: hmCookie });
  check('unduh PDF Pre-Visit (kepala sekolah)', hmPdf.status === 200 && hmPdf.buffer.slice(0, 4).toString() === '%PDF');

  section('7. Eduventure Day');
  const venueCheckin = await vm(`/venue/bookings/${bookingId}/visit-status`, { method: 'POST', body: { visit_status: 'CHECKED_IN' } });
  check('wisata tidak check-in booking Avries', venueCheckin.status === 409 && venueCheckin.payload.code === 'MANAGED_BY_KIDVERSA', `HTTP ${venueCheckin.status}`);
  const passEarly = await admin(`/admin/avries/bookings/${bookingId}/post-visit`, { method: 'PUT', body: { activityRecap: 'x', issue: true } });
  check('passport belum bisa terbit sebelum kegiatan selesai', passEarly.status === 409, `HTTP ${passEarly.status}`);
  const checkIn = await admin(`/admin/avries/bookings/${bookingId}/eduventure`, { method: 'POST', body: { action: 'check_in' } });
  check('Avries check-in peserta', checkIn.status === 200 && checkIn.payload.data.avries.stage === 'eduventure_day', `HTTP ${checkIn.status}`);
  const attendance = { [children[0].id]: 'present', [children[1].id]: 'present', [children[2].id]: 'absent' };
  const save = await admin(`/admin/avries/bookings/${bookingId}/eduventure`, {
    method: 'POST',
    body: {
      action: 'save',
      attendance,
      documentation: { title: 'Pos Mitigasi', summary: 'Anak berlatih jalur evakuasi bersama fasilitator destinasi.' },
      notes: 'Kegiatan berjalan lancar.',
    },
  });
  check('catat kehadiran & dokumentasi', save.status === 200 && save.payload.data.avries.eduventure.documentation.length === 1);
  check('kehadiran tersimpan', save.payload.data.avries.eduventure.attendance.filter((a) => a.status === 'present').length === 2);
  check('pembagian tugas hari-H tersedia', Boolean(save.payload.data.avries.eduventure.taskDivision.venue.length));
  const badDoc = await admin(`/admin/avries/bookings/${bookingId}/eduventure`, {
    method: 'POST', body: { action: 'save', documentation: { title: 'Foto', photoUrl: 'javascript:alert(1)' } },
  });
  check('tautan foto tidak aman ditolak', badDoc.status === 400, `HTTP ${badDoc.status}`);
  const complete = await admin(`/admin/avries/bookings/${bookingId}/eduventure`, { method: 'POST', body: { action: 'complete' } });
  check('kegiatan selesai', complete.status === 200 && complete.payload.data.avries.stage === 'post_visit_record');

  section('8. Post-Visit Learning Record & Digital Adventure Passport');
  const noRecap = await admin(`/admin/avries/bookings/${bookingId}/post-visit`, { method: 'PUT', body: { issue: true } });
  check('passport memerlukan rekap aktivitas', noRecap.status === 400, `HTTP ${noRecap.status}`);
  const issue = await admin(`/admin/avries/bookings/${bookingId}/post-visit`, {
    method: 'PUT',
    body: {
      activityRecap: 'Anak mengikuti tiga misi kesiapsiagaan dan praktik evakuasi.',
      highlights: ['Praktik jalur evakuasi', 'Simulasi titik kumpul'],
      recommendations: ['Program tematik mitigasi banjir semester depan', 'Kunjungan lanjutan ke destinasi mitra lain'],
      issue: true,
    },
  });
  check('Admin terbitkan passport', issue.status === 200 && issue.payload.data.avries.postVisit.passportIssued, `HTTP ${issue.status}`);
  check('tahap pindah ke school_engagement', issue.payload.data.avries.stage === 'school_engagement');
  check('passport per peserta', issue.payload.data.avries.postVisit.passports.length === 3);
  const teacherPost = (await teacher(`/bookings/${bookingId}/avries`)).payload.data.avries;
  check('guru melihat rekap & rekomendasi', teacherPost.postVisit.passportIssued && teacherPost.postVisit.recommendations.length === 2);
  const finalList = (await teacher('/bookings')).payload.data.bookings.find((b) => b.id === bookingId);
  const states = finalList.avries.timeline.map((t) => t.state);
  check('timeline: 5 tahap selesai + tahap 6 berjalan', states.slice(0, 5).every((s) => s === 'done') && states[5] === 'current', states.join(','));
  const letters = (await request('/headmaster/letters', { cookie: hmCookie })).payload.data.letters.find((l) => l.id === bookingId);
  check('monitoring kepala sekolah memuat tahap Avries', letters && letters.avries && letters.avries.stage === 'school_engagement');

  section('9. School Engagement & CRM sekolah');
  const teacherEng = await teacher('/bookings/avries/engagements');
  const autoEng = teacherEng.payload.data.engagements.find((e) => e.bookingId === bookingId);
  check('tindak lanjut otomatis dibagikan ke sekolah', Boolean(autoEng && autoEng.kind === 'next_visit'), JSON.stringify(teacherEng.payload).slice(0, 160));
  const respond = await teacher(`/bookings/avries/engagements/${autoEng.id}/respond`, { method: 'POST', body: { response: 'interested', note: 'Kami tertarik.' } });
  check('guru menanggapi undangan', respond.status === 200 && respond.payload.data.engagement.status === 'interested');
  const thematic = await admin('/admin/avries/engagements', {
    method: 'POST',
    body: { schoolId, kind: 'thematic_program', title: 'Program Tematik Hari Bumi', scheduledDate: futureDate(40), shareWithSchool: true },
  });
  check('Admin catat program tematik', thematic.status === 201, `HTTP ${thematic.status}`);
  const privateNote = await admin('/admin/avries/engagements', {
    method: 'POST', body: { schoolId, kind: 'follow_up', title: 'Telepon kepala sekolah', shareWithSchool: false },
  });
  const hmEng = (await request('/headmaster/avries/engagements', { cookie: hmCookie })).payload.data.engagements;
  check('kepala sekolah melihat undangan yang dibagikan', hmEng.some((e) => e.id === thematic.payload.data.engagement.id));
  check('catatan internal tidak dibagikan', !hmEng.some((e) => e.id === privateNote.payload.data.engagement.id));
  const hmRespond = await request(`/headmaster/avries/engagements/${thematic.payload.data.engagement.id}/respond`, {
    method: 'POST', cookie: hmCookie, body: { response: 'declined' },
  });
  check('kepala sekolah menanggapi program', hmRespond.status === 200 && hmRespond.payload.data.engagement.status === 'declined');
  const crm = await admin('/admin/avries/schools');
  const crmRow = crm.payload.data.schools.find((s) => s.schoolId === schoolId);
  check('CRM memuat riwayat kunjungan sekolah', crmRow && crmRow.completedVisits === 1 && crmRow.managedVisits === 1, JSON.stringify(crmRow || {}).slice(0, 160));
  check('CRM memuat tindak lanjut', crmRow && crmRow.engagements.length >= 3);
  const engUpdate = await admin(`/admin/avries/engagements/${privateNote.payload.data.engagement.id}`, { method: 'PUT', body: { status: 'done' } });
  check('Admin ubah status engagement', engUpdate.status === 200 && engUpdate.payload.data.engagement.status === 'done');
  const engDelete = await admin(`/admin/avries/engagements/${privateNote.payload.data.engagement.id}`, { method: 'DELETE' });
  check('Admin hapus catatan engagement', engDelete.status === 200);

  section('10. Orang tua: Digital Adventure Passport');
  const parent = await request('/parent/access', { method: 'POST', body: { code: children[0].accessCode } });
  check('akses orang tua', parent.status === 200, `HTTP ${parent.status} ${JSON.stringify(parent.payload).slice(0, 120)}`);
  const passports = parent.payload && parent.payload.data && parent.payload.data.adventureProfile
    ? parent.payload.data.adventureProfile.passports : [];
  const passport = (passports || []).find((p) => p.bookingId === bookingId);
  check('passport kunjungan Avries tampil', Boolean(passport), JSON.stringify(passports).slice(0, 160));
  check('passport memuat rekap & rekomendasi', passport && passport.activityRecap && passport.recommendations.length === 2);
  check('passport memuat dokumentasi singkat', passport && passport.documentation.length === 1);
  check('kehadiran anak tercatat', passport && passport.attendance === 'present');

  section('11. Kembali ke Dikelola Wisata');
  const toSelf = await vm('/venue/management-service/mode', { method: 'PUT', body: { mode: 'self_managed' } });
  check('pengelola kembali ke self_managed', toSelf.status === 200 && toSelf.payload.data.mode === 'self_managed', `HTTP ${toSelf.status}`);
  const newApply = await teacher('/bookings/apply', { method: 'POST', body: applyBody(managed) });
  const newRow = (await teacher('/bookings')).payload.data.bookings.find((b) => b.id === newApply.payload.data.booking.id);
  check('pengajuan baru tercatat self_managed', newRow && newRow.managementMode === 'self_managed');
  const ownApprove = await vm(`/venue/bookings/${newRow.id}/status`, { method: 'POST', body: { status: 'APPROVED' } });
  check('wisata menyetujui pengajuan baru sendiri', ownApprove.status === 200, `HTTP ${ownApprove.status}`);
  const oldStill = await vm(`/venue/bookings/${bookingId}/status`, { method: 'POST', body: { status: 'CANCELLED' } });
  check('kunjungan lama tetap milik Avries', oldStill.status === 409);
  const backToKidversa = await vm('/venue/management-service/mode', { method: 'PUT', body: { mode: 'kidversa_managed' } });
  check('aktifkan lagi Dikelola Kidversa (paket masih aktif)', backToKidversa.status === 200 && backToKidversa.payload.data.mode === 'kidversa_managed');

  section('11b. Paspor Petualang + QR');
  const parentHeaders = { 'X-Parent-Code': children[0].accessCode };
  const pp = await request('/parent/passport', { headers: parentHeaders });
  check('orang tua membuka paspor', pp.status === 200, `HTTP ${pp.status} ${JSON.stringify(pp.payload).slice(0, 140)}`);
  const book = pp.payload.data.passport;
  check('paspor memuat perjalanan wisata yang selesai', book.journeys.some((j) => j.bookingId === bookingId), book.journeys.length);
  check('nama lengkap untuk orang tua', book.holder.name === children[0].name, book.holder.name);
  check('cap kunjungan punya kode & warna', book.journeys.every((j) => j.stampCode && j.stampColor));
  check('rencana perjalanan tercatat', Array.isArray(book.upcoming) && book.upcoming.length >= 1, book.upcoming.length);
  const absentHeaders = { 'X-Parent-Code': children[2].accessCode };
  const absentBook = (await request('/parent/passport', { headers: absentHeaders })).payload.data.passport;
  check('anak yang absen tidak mendapat cap', !absentBook.journeys.some((j) => j.bookingId === bookingId));
  const token = pp.payload.data.token;
  check('token QR tersedia', /^[A-Za-z0-9_-]{10,}$/.test(token) && pp.payload.data.path === `/paspor/${token}`);
  const access = await request('/parent/access', { method: 'POST', body: { code: children[0].accessCode } });
  check('token ikut di Adventure Card', access.payload.data.adventureProfile.passportToken === token);
  const pub = await request(`/public/passport/${token}`);
  check('paspor publik dari QR', pub.status === 200 && pub.payload.data.passport.journeys.length === book.journeys.length, `HTTP ${pub.status}`);
  check('paspor publik menyingkat nama & tanpa kelas', pub.payload.data.passport.holder.name !== children[0].name && pub.payload.data.passport.holder.className === null, pub.payload.data.passport.holder.name);
  const reset = await request('/parent/passport/reset', { method: 'POST', headers: parentHeaders, body: {} });
  check('orang tua membuat tautan baru', reset.status === 200 && reset.payload.data.token !== token);
  const oldLink = await request(`/public/passport/${token}`);
  check('tautan lama tidak berlaku', oldLink.status === 404, `HTTP ${oldLink.status}`);
  check('token sembarang ditolak', (await request('/public/passport/abc')).status === 404);

  section('11c. Paspor: pas foto, wisata keluarga, kunjungan berulang, rak keluarga');
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const badPhoto = await request('/parent/passport/photo', { method: 'PUT', headers: parentHeaders, body: { photo: 'bukan-foto' } });
  check('foto tidak valid ditolak', badPhoto.status === 400, `HTTP ${badPhoto.status}`);
  const savePhoto = await request('/parent/passport/photo', { method: 'PUT', headers: parentHeaders, body: { photo: tinyPng } });
  check('orang tua menyimpan pas foto', savePhoto.status === 200 && savePhoto.payload.data.passport.holder.photo === tinyPng, `HTTP ${savePhoto.status}`);
  const publicToken = savePhoto.payload.data.token;
  const pubPhoto = (await request(`/public/passport/${publicToken}`)).payload.data.passport.holder;
  check('foto tidak dibagikan di paspor publik', pubPhoto.photo === null && pubPhoto.hasPhoto === true);
  const cardPhoto = (await request('/parent/access', { method: 'POST', body: { code: children[0].accessCode } })).payload.data.adventureProfile;
  check('foto ikut di Adventure Card', cardPhoto.passportPhoto === tinyPng);

  const familyOrder = await request('/parent/shop/orders', {
    method: 'POST',
    headers: parentHeaders,
    body: {
      kind: 'wisata', venueCode: managed.venue.code, packageId: managed.pkg.id, sessionId: managed.session.id,
      childCount: 1, adultCount: 1, paymentMethod: 'onsite', parentName: 'Orang Tua Uji', parentPhone: '081200000009',
    },
  });
  check('orang tua memesan wisata keluarga', familyOrder.status === 201, `HTTP ${familyOrder.status} ${JSON.stringify(familyOrder.payload).slice(0, 160)}`);
  const familyOrderId = familyOrder.payload.data.order.id;
  const doneFamily = await vm(`/venue/family-orders/${familyOrderId}/action`, { method: 'POST', body: { action: 'complete' } });
  check('wisata menandai kunjungan keluarga selesai', doneFamily.status === 200, `HTTP ${doneFamily.status} ${JSON.stringify(doneFamily.payload).slice(0, 140)}`);
  const book2 = (await request('/parent/passport', { headers: parentHeaders })).payload.data.passport;
  const familyStamp = book2.journeys.find((j) => j.source === 'keluarga');
  check('cap wisata keluarga masuk paspor', Boolean(familyStamp), JSON.stringify(book2.stats));
  const sameVenue = book2.journeys.filter((j) => j.venueName === managed.venue.name);
  check('kunjungan berulang ke tempat sama tercatat', sameVenue.length === 2 && sameVenue[1].visitNo === 2 && sameVenue[0].venueVisits === 2,
    sameVenue.map((j) => `${j.visitNo}/${j.venueVisits}`).join(','));
  const dest = book2.destinations.find((d) => d.venueName === managed.venue.name);
  check('destinasi dikelompokkan dengan jumlah kunjungan', dest && dest.visits === 2 && book2.stats.destinations === book2.destinations.length);
  check('statistik membedakan sekolah & keluarga', book2.stats.familyTrips === 1 && book2.stats.schoolTrips >= 1 && book2.stats.repeatVisits >= 1);

  const parentReg = await request('/parent/account/register', {
    method: 'POST',
    body: { name: 'Orang Tua Keluarga', email: `ortu.${stamp.toLowerCase()}@example.com`, phone: '081200000010', password: 'rahasia123' },
  });
  check('akun orang tua dibuat', parentReg.status === 201 || parentReg.status === 200, `HTTP ${parentReg.status} ${JSON.stringify(parentReg.payload).slice(0, 120)}`);
  const parentCookie = parentReg.setCookie;
  for (const kid of [children[0], children[1]]) {
    await request('/parent/account/children', { method: 'POST', cookie: parentCookie, body: { code: kid.accessCode } });
  }
  const shelf = await request('/parent/account/passports', { cookie: parentCookie });
  check('rak paspor keluarga memuat 2 anak', shelf.status === 200 && shelf.payload.data.children.length === 2, `HTTP ${shelf.status}`);
  check('total keluarga dihitung', shelf.payload.data.totals.children === 2 && shelf.payload.data.totals.trips >= 2, JSON.stringify(shelf.payload.data.totals));
  check('setiap anak punya warna sampul', shelf.payload.data.children.every((c) => c.holder.coverTone));
  const noAuthShelf = await request('/parent/account/passports');
  check('rak keluarga butuh login akun', noAuthShelf.status === 401, `HTTP ${noAuthShelf.status}`);
  const delPhoto = await request('/parent/passport/photo', { method: 'DELETE', headers: parentHeaders });
  check('pas foto bisa dihapus', delPhoto.status === 200 && delPhoto.payload.data.passport.holder.hasPhoto === false);

  section('12. Produk Kidversa otomatis jadi add-on semua wisata');
  const catalogItems = (await request('/store/catalog')).payload.data.items.filter((i) => i.stock > 0);
  const wisataAddons = (await request('/store/addons?context=wisata')).payload.data.items;
  check('katalog Kidversa tersedia', catalogItems.length > 0, catalogItems.length);
  check('semua produk ber-stok muncul sebagai add-on wisata', catalogItems.every((i) => wisataAddons.some((a) => a.id === i.id)),
    `${wisataAddons.length}/${catalogItems.length}`);
  check('konteks wisata otomatis aktif', catalogItems.every((i) => (i.addonContexts || []).includes('wisata')));

  console.log(`\n${'='.repeat(78)}`);
  console.log(`HASIL: ${passed} lulus, ${failed} gagal`);
  if (failures.length > 0) {
    console.log('GAGAL:');
    failures.forEach((item) => console.log(`  - ${item}`));
  }
  console.log('='.repeat(78));
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
