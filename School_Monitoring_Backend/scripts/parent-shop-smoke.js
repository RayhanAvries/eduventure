/**
 * parent-shop-smoke.js - uji alur PEMBELIAN OLEH ORANG TUA.
 *
 * Alur yang diuji:
 *   pengelola: paket umum/sekolah + batas H- + add-on + rekening ->
 *   guru: hanya paket sekolah, add-on dihitung server, batas H- ditegakkan ->
 *   orang tua: wisata keluarga (transfer & bayar di lokasi), add-on kunjungan
 *   sekolah anak, iuran School Visit -> pengelola & admin memverifikasi ->
 *   toko mengenali orang tua dari kode akses.
 *
 * Jalankan terhadap server UJI (bukan database asli):
 *   PORT=3199 PORTAL_DB_PATH=<salinan.sqlite> node server.js
 *   node scripts/parent-shop-smoke.js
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
    failures.push(`${name}${detail ? ` - ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

function section(title) { console.log(`\n${title}`); }

async function request(path, { method = 'GET', body, headers = {}, cookie = '' } = {}) {
  const res = await fetch(`${BASE}${path}`, {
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
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch (err) { payload = { raw: text }; }
  return { status: res.status, payload, setCookie: setCookies.map((c) => c.split(';')[0]).join('; ') };
}

function futureDate(days) {
  return new Date(Date.now() + 7 * 3600000 + days * 86400000).toISOString().slice(0, 10);
}

/** Tanggal >= `days` hari lagi yang jatuh pada Senin-Jumat (hari buka School Visit). */
function futureWeekday(days) {
  for (let i = days; i < days + 7; i += 1) {
    const d = futureDate(i);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return d;
  }
  return futureDate(days);
}

const brief = (res) => `HTTP ${res.status} ${JSON.stringify(res.payload).slice(0, 220)}`;

async function main() {
  const stamp = Date.now().toString(36).toUpperCase();
  console.log('='.repeat(78));
  console.log('SMOKE TEST - Pembelian oleh Orang Tua');
  console.log(`API : ${BASE}`);
  console.log('='.repeat(78));

  // ----------------------------------------------------------------- sekolah
  section('1. Sekolah, guru, anak');
  const school = await request('/auth/register-school', {
    method: 'POST',
    body: { school_name: `SDN Ortu ${stamp}`, city: 'Kota Bandung', education_level: 'SD', headmaster_name: 'Kepala Uji' },
  });
  check('daftar sekolah', school.status === 201, brief(school));
  const schoolData = school.payload.data.school;
  const hmLogin = await request('/headmaster/login', { method: 'POST', body: { code: school.payload.data.codes.headmasterCode } });
  await request('/headmaster/classes', { method: 'POST', body: { name: '4A' }, cookie: hmLogin.setCookie });
  const license = await request(`/admin/schools/${schoolData.id}/license`, {
    method: 'POST', body: { status: 'active', months: 12 }, headers: { 'x-admin-key': ADMIN_KEY },
  });
  check('aktivasi lisensi', license.status === 200, brief(license));
  const teacherReg = await request('/auth/register', {
    method: 'POST',
    body: { name: 'Guru Uji', email: `guru.ortu.${stamp.toLowerCase()}@example.com`, password: 'rahasia123', school_code: school.payload.data.codes.schoolCode },
  });
  check('daftar guru', teacherReg.status === 201, brief(teacherReg));
  const tCookie = teacherReg.setCookie;
  const children = [];
  for (const name of ['Alya Putri', 'Bima Pratama']) {
    const res = await request('/children', {
      method: 'POST', cookie: tCookie,
      body: { name, gender: 'P', class_name: '4A', parent_name: `Ibu ${name.split(' ')[0]}`, parent_phone: '081200000001' },
    });
    children.push(res.payload.data.child);
  }
  check('dua anak punya kode akses', children.every((c) => c && c.accessCode), JSON.stringify(children.map((c) => c && c.accessCode)));
  const parentHeaders = { 'x-parent-code': children[0].accessCode };
  const parent2Headers = { 'x-parent-code': children[1].accessCode };

  // ------------------------------------------------------------------ wisata
  section('2. Pengelola: paket, batas H-, add-on, rekening');
  const vReg = await request('/venue/auth/register', {
    method: 'POST',
    body: {
      venue_name: `Wisata Ortu ${stamp}`, kind: 'Eduwisata', city: 'Kota Bandung', address: 'Jl. Uji 2',
      description: 'Uji', whatsapp: '081234567890', owner_name: 'Pengelola', email: `mitra.ortu.${stamp.toLowerCase()}@example.com`,
      password: 'rahasia123', phone: '081234567891',
    },
  });
  check('daftar wisata', vReg.status === 201, brief(vReg));
  const vCookie = vReg.setCookie;
  const venueCode = vReg.payload.data.venue.code;

  const prof = await request('/venue/profile', {
    method: 'PUT', cookie: vCookie,
    body: { bank_name: 'BCA', bank_account_number: '1234-5678-90', bank_account_holder: 'PT Wisata Uji', allow_onsite_payment: true },
  });
  check('rekening wisata tersimpan', prof.status === 200 && prof.payload.data.venue.bankAccountNumber === '1234567890', brief(prof));

  const pkgs = (await request('/venue/packages', { cookie: vCookie })).payload.data.packages;
  const schoolPkg = pkgs[0];
  const upd = await request(`/venue/packages/${schoolPkg.id}`, {
    method: 'PUT', cookie: vCookie, body: { audience: 'sekolah', min_lead_days: 3, price: 20000, duration_minutes: 120 },
  });
  check('paket sekolah: audience & H-3', upd.status === 200 && upd.payload.data.package.audience === 'sekolah'
    && upd.payload.data.package.minLeadDays === 3 && upd.payload.data.package.durationMinutes === 120, brief(upd));

  const famRes = await request('/venue/packages', {
    method: 'POST', cookie: vCookie,
    body: { name: 'Paket Keluarga', code: 'PKT-KLG', duration_minutes: 90, price: 30000, adult_price: 20000, audience: 'umum', min_lead_days: 3, posts: [] },
  });
  check('paket keluarga (umum)', famRes.status === 201 && famRes.payload.data.package.adultPrice === 20000, brief(famRes));
  const famPkg = famRes.payload.data.package;

  const mkAddon = async (body) => (await request('/venue/addons', { method: 'POST', cookie: vCookie, body })).payload.data.addon;
  const makan = await mkAddon({ name: 'Makan siang', price: 25000, unit: 'per_orang', audience: 'semua' });
  const suvenir = await mkAddon({ name: 'Suvenir', price: 15000, unit: 'per_item', audience: 'umum' });
  const foto = await mkAddon({ name: 'Foto rombongan', price: 10000, unit: 'per_orang', audience: 'sekolah' });
  check('tiga add-on dibuat', makan && suvenir && foto && suvenir.unitLabel === 'per item');
  const badAddon = await request('/venue/addons', { method: 'POST', cookie: vCookie, body: { name: 'x', price: 1 } });
  check('add-on tanpa nama ditolak', badAddon.status === 400, brief(badAddon));

  const mkSession = async (packageId, days) => (await request('/venue/sessions', {
    method: 'POST', cookie: vCookie,
    body: { package_id: packageId, title: 'Sesi', visit_date: futureDate(days), start_time: '08:00', end_time: '11:00', quota: 40, status: 'open' },
  })).payload.data.session;
  const famFar = await mkSession(famPkg.id, 10);
  const famSoon = await mkSession(famPkg.id, 2);
  const schoolFar = await mkSession(schoolPkg.id, 10);
  const schoolSoon = await mkSession(schoolPkg.id, 1);
  check('empat jadwal dibuat', famFar && famSoon && schoolFar && schoolSoon);

  // -------------------------------------------------------------------- guru
  section('3. Guru: paket sekolah, add-on, batas H-');
  const detail = await request(`/bookings/venues/${venueCode}`, { cookie: tCookie });
  check('guru tidak melihat paket umum', detail.status === 200
    && detail.payload.data.packages.every((p) => p.audience !== 'umum'), brief(detail));
  check('guru tidak melihat jadwal paket umum', detail.payload.data.sessions.every((s) => Number(s.packageId) !== famPkg.id));
  const tAddonIds = (detail.payload.data.addons || []).map((a) => a.id).sort();
  check('add-on sekolah: makan & foto', JSON.stringify(tAddonIds) === JSON.stringify([makan.id, foto.id].sort()), JSON.stringify(tAddonIds));

  const applyBody = (extra) => ({
    venue_code: venueCode, session_id: schoolFar.id, package_id: schoolPkg.id,
    child_ids: JSON.stringify(children.map((c) => c.id)), teacher_count: 1, companion_count: 0,
    pic_name: 'Guru Uji', pic_phone: '081234567892', ...extra,
  });
  const applyPublic = await request('/bookings/apply', { method: 'POST', cookie: tCookie, body: applyBody({ package_id: famPkg.id, session_id: famFar.id }) });
  check('guru tidak bisa pesan paket umum', applyPublic.status === 400, brief(applyPublic));
  const applySoon = await request('/bookings/apply', { method: 'POST', cookie: tCookie, body: applyBody({ session_id: schoolSoon.id }) });
  check('pesanan H-1 ditolak (batas H-3)', applySoon.status === 409 && applySoon.payload.code === 'LEAD_TIME_PASSED', brief(applySoon));
  const applyUmumAddon = await request('/bookings/apply', { method: 'POST', cookie: tCookie, body: applyBody({ addons: JSON.stringify([{ id: suvenir.id, qty: 1 }]) }) });
  check('add-on khusus umum ditolak untuk guru', applyUmumAddon.status === 400, brief(applyUmumAddon));
  const apply = await request('/bookings/apply', {
    method: 'POST', cookie: tCookie,
    body: applyBody({ addons: JSON.stringify([{ id: makan.id }, { id: foto.id }]) }),
  });
  check('pengajuan guru dengan add-on', apply.status === 201, brief(apply));
  const booking = apply.payload.data.booking;
  // 2 anak + 1 guru = 3 orang: makan 3x25.000 + foto 3x10.000 = 105.000; paket 2x20.000 = 40.000
  check('total add-on dihitung server', booking.addonsTotal === 105000 && booking.packageTotal === 40000, `${booking.addonsTotal} / ${booking.packageTotal}`);

  // ---------------------------------------------------------- orang tua wisata
  section('4. Orang tua: wisata keluarga');
  const famVenues = await request('/parent/shop/venues', { headers: parentHeaders });
  check('daftar wisata keluarga', famVenues.status === 200 && famVenues.payload.data.venues.some((v) => v.code === venueCode), brief(famVenues));
  const famDetail = await request(`/parent/shop/venues/${venueCode}`, { headers: parentHeaders });
  const fd = famDetail.payload.data;
  check('hanya paket umum untuk orang tua', fd.packages.length === 1 && fd.packages[0].id === famPkg.id, JSON.stringify(fd.packages.map((p) => p.name)));
  check('add-on umum: makan & suvenir', JSON.stringify(fd.addons.map((a) => a.id).sort()) === JSON.stringify([makan.id, suvenir.id].sort()));
  check('opsi bayar transfer & lokasi', fd.payment.transfer.available && fd.payment.onsite.available);
  const noCode = await request('/parent/shop/venues');
  check('tanpa kode akses ditolak', noCode.status === 400, brief(noCode));

  const orderBody = (extra) => ({
    kind: 'wisata', venueCode, packageId: famPkg.id, sessionId: famFar.id, childCount: 2, adultCount: 1,
    addons: [{ id: makan.id }, { id: suvenir.id, qty: 2 }], paymentMethod: 'transfer',
    parentName: 'Ibu Alya', parentPhone: '081200000001', ...extra,
  });
  const soon = await request('/parent/shop/orders', { method: 'POST', headers: parentHeaders, body: orderBody({ sessionId: famSoon.id }) });
  check('wisata keluarga H-2 ditolak', soon.status === 409, brief(soon));
  const schoolOnly = await request('/parent/shop/orders', { method: 'POST', headers: parentHeaders, body: orderBody({ packageId: schoolPkg.id, sessionId: schoolFar.id }) });
  check('paket khusus sekolah ditolak untuk orang tua', schoolOnly.status === 400, brief(schoolOnly));
  const tamper = await request('/parent/shop/orders', { method: 'POST', headers: parentHeaders, body: orderBody({ addons: [{ id: foto.id }] }) });
  check('add-on khusus sekolah ditolak untuk wisata keluarga', tamper.status === 400, brief(tamper));

  const order = await request('/parent/shop/orders', { method: 'POST', headers: parentHeaders, body: orderBody({ total: 1 }) });
  check('pesanan wisata keluarga dibuat', order.status === 201, brief(order));
  const o = order.payload.data.order;
  // 2 x 30.000 + 1 x 20.000 = 80.000; makan 3 x 25.000 = 75.000; suvenir 2 x 15.000 = 30.000 -> 185.000
  check('total dihitung server (abaikan total klien)', o.total === 185000 && o.status === 'pending_payment', `${o.total} ${o.status}`);
  check('tujuan transfer = rekening wisata', /BCA 1234567890/.test(o.paymentTarget), o.paymentTarget);

  const session2 = (await request(`/parent/shop/venues/${venueCode}`, { headers: parentHeaders })).payload.data.sessions.find((s) => s.id === famFar.id);
  check('kuota sesi berkurang 3 orang', session2.remainingSeats === 37, String(session2.remainingSeats));

  const otherParent = await request(`/parent/shop/orders/${o.orderCode}/proof`, {
    method: 'POST', headers: parent2Headers, body: { senderName: 'X', proofReference: 'REF123' },
  });
  check('orang tua lain tidak bisa mengubah pesanan', otherParent.status === 404, brief(otherParent));
  const badProof = await request(`/parent/shop/orders/${o.orderCode}/proof`, { method: 'POST', headers: parentHeaders, body: { senderName: 'Ibu Alya' } });
  check('bukti tanpa referensi ditolak', badProof.status === 400, brief(badProof));
  const proof = await request(`/parent/shop/orders/${o.orderCode}/proof`, {
    method: 'POST', headers: parentHeaders, body: { senderName: 'Ibu Alya', proofReference: 'TRF-889911' },
  });
  check('bukti transfer terkirim', proof.status === 200 && proof.payload.data.order.status === 'waiting_verification', brief(proof));

  const onsite = await request('/parent/shop/orders', {
    method: 'POST', headers: parent2Headers, body: orderBody({ childCount: 1, adultCount: 0, addons: [], paymentMethod: 'onsite' }),
  });
  check('pesanan bayar di lokasi = reserved', onsite.status === 201 && onsite.payload.data.order.status === 'reserved', brief(onsite));

  // ------------------------------------------------------- pengelola verifikasi
  section('5. Pengelola: pesanan keluarga');
  const vOrders = await request('/venue/family-orders', { cookie: vCookie });
  check('pengelola melihat 2 pesanan', vOrders.status === 200 && vOrders.payload.data.orders.length === 2, brief(vOrders));
  check('perlu tindakan = 2', vOrders.payload.data.counts.needsAction === 2, JSON.stringify(vOrders.payload.data.counts));
  const rejectNoReason = await request(`/venue/family-orders/${o.id}/action`, { method: 'POST', cookie: vCookie, body: { action: 'reject' } });
  check('tolak tanpa alasan ditolak', rejectNoReason.status === 400, brief(rejectNoReason));
  const verify = await request(`/venue/family-orders/${o.id}/action`, { method: 'POST', cookie: vCookie, body: { action: 'verify' } });
  check('pengelola konfirmasi lunas', verify.status === 200 && verify.payload.data.order.status === 'paid', brief(verify));
  const complete = await request(`/venue/family-orders/${onsite.payload.data.order.id}/action`, { method: 'POST', cookie: vCookie, body: { action: 'complete' } });
  check('bayar di lokasi ditandai selesai', complete.status === 200 && complete.payload.data.order.status === 'completed', brief(complete));
  const cancelPaid = await request(`/parent/shop/orders/${o.orderCode}/cancel`, { method: 'POST', headers: parentHeaders });
  check('orang tua tidak bisa batalkan pesanan lunas', cancelPaid.status === 400, brief(cancelPaid));

  // -------------------------------------------------- add-on kunjungan sekolah
  section('6. Orang tua: add-on kunjungan sekolah');
  const acts = await request('/parent/shop/activities', { headers: parentHeaders });
  const trip = (acts.payload.data.trips || []).find((t) => t.bookingId === booking.id);
  check('kunjungan sekolah anak tampil', Boolean(trip), brief(acts));
  check('add-on sekolah tersedia (makan & foto)', trip && trip.addons.length === 2 && trip.canOrder);
  const tripOrder = await request('/parent/shop/orders', {
    method: 'POST', headers: parentHeaders,
    body: { kind: 'trip_addon', bookingId: booking.id, addons: [{ id: makan.id }], paymentMethod: 'transfer', parentName: 'Ibu Alya', parentPhone: '081200000001' },
  });
  check('add-on untuk anak = 25.000', tripOrder.status === 201 && tripOrder.payload.data.order.total === 25000, brief(tripOrder));

  // ---------------------------------------------------------- iuran School Visit
  section('7. Orang tua: iuran School Visit');
  const svInfo = await request('/school-visit');
  const program = svInfo.payload.data.programs[0];
  const svSoon = await request('/school-visit/requests', {
    method: 'POST', cookie: tCookie,
    body: { program_id: program.id, child_ids: children.map((c) => c.id), preferred_date: futureDate(0), preferred_time: '08:00', payer: 'orang_tua', payment_method: 'BANK_TRANSFER' },
  });
  check('School Visit hari ini ditolak (batas H-)', svSoon.status === 400, brief(svSoon));
  const sv = await request('/school-visit/requests', {
    method: 'POST', cookie: tCookie,
    body: { program_id: program.id, child_ids: children.map((c) => c.id), preferred_date: futureWeekday(8), preferred_time: '08:00', payer: 'orang_tua' },
  });
  check('School Visit iuran orang tua dibuat', sv.status === 201 && sv.payload.data.request.payer === 'orang_tua'
    && sv.payload.data.request.paymentStatus === 'parent_collect', brief(sv));
  const svReq = sv.payload.data.request;
  const schoolProof = await request(`/school-visit/requests/${svReq.requestCode}/confirm`, {
    method: 'POST', cookie: tCookie, body: { proof_reference: 'X123' },
  });
  check('sekolah tidak perlu unggah bukti', schoolProof.status === 400, brief(schoolProof));

  const payVisit = async (headers, ref) => {
    const a = await request('/parent/shop/activities', { headers });
    const visit = a.payload.data.visits.find((v) => v.schoolVisitId === svReq.id);
    const created = await request('/parent/shop/orders', {
      method: 'POST', headers, body: { kind: 'school_visit', schoolVisitId: svReq.id, parentName: 'Orang Tua', parentPhone: '081200000009' },
    });
    const proofRes = await request(`/parent/shop/orders/${created.payload.data.order.orderCode}/proof`, {
      method: 'POST', headers, body: { senderName: 'Orang Tua', proofReference: ref },
    });
    return { visit, created, proofRes };
  };
  const p1 = await payVisit(parentHeaders, 'SV-REF-1');
  check('tagihan iuran tampil & bisa dibayar', p1.visit && p1.visit.canPay && p1.visit.amount === program.price, JSON.stringify(p1.visit && { canPay: p1.visit.canPay, amount: p1.visit.amount }));
  check('iuran = harga per anak', p1.created.status === 201 && p1.created.payload.data.order.total === program.price, brief(p1.created));
  const dup = await request('/parent/shop/orders', { method: 'POST', headers: parentHeaders, body: { kind: 'school_visit', schoolVisitId: svReq.id, parentName: 'Ortu', parentPhone: '081200000009' } });
  check('iuran ganda ditolak', dup.status === 409, brief(dup));
  const p2 = await payVisit(parent2Headers, 'SV-REF-2');
  check('anak kedua membayar iuran', p2.proofRes.status === 200, brief(p2.proofRes));

  const adminList = await request('/admin/parent-payments', { headers: { 'x-admin-key': ADMIN_KEY } });
  const mine = adminList.payload.data.payments.filter((pay) => pay.schoolVisitId === svReq.id);
  check('admin melihat 2 iuran', mine.length === 2, brief(adminList));
  for (const pay of mine) {
    await request(`/admin/parent-payments/${pay.id}/action`, { method: 'POST', headers: { 'x-admin-key': ADMIN_KEY }, body: { action: 'verify' } });
  }
  const svAfter = await request('/school-visit/session', { cookie: tCookie });
  const svRow = JSON.stringify(svAfter.payload).includes(svReq.requestCode)
    ? (svAfter.payload.data.requests || []).find((r) => r.requestCode === svReq.requestCode)
    : null;
  check('semua iuran lunas -> School Visit lunas', svRow && svRow.paymentStatus === 'paid'
    && svRow.parentCollection && svRow.parentCollection.paidChildren === 2, JSON.stringify(svRow && { s: svRow.paymentStatus, c: svRow.parentCollection }));

  // -------------------------------------------------------------------- toko
  section('8. Toko mengenali orang tua');
  const store = await request('/store/catalog', { headers: parentHeaders });
  check('pembeli toko = Orang Tua', store.status === 200 && store.payload.data.buyer.role === 'orang_tua'
    && store.payload.data.buyer.childName === 'Alya Putri', brief(store));

  const orders = await request('/parent/shop/orders', { headers: parentHeaders });
  check('riwayat pesanan orang tua (3)', orders.status === 200 && orders.payload.data.orders.length === 3, String(orders.payload.data.orders.length));

  // ------------------------------------------------------------ akun orang tua
  section('9. Akun orang tua & tautan anak');
  const pEmail = `ortu.${stamp.toLowerCase()}@example.com`;
  const badReg = await request('/parent/account/register', {
    method: 'POST', body: { name: 'Ibu Alya', email: pEmail, phone: '081200000001', password: 'rahasia1', code: 'NN-SALAH' },
  });
  check('daftar dengan kode salah ditolak (akun tidak dibuat)', badReg.status === 404, brief(badReg));
  const reg = await request('/parent/account/register', {
    method: 'POST', body: { name: 'Ibu Alya', email: pEmail, phone: '081200000001', password: 'rahasia1', code: children[0].accessCode },
  });
  check('daftar akun + tautkan anak pertama', reg.status === 201 && reg.payload.data.children.length === 1, brief(reg));
  let pCookie = reg.setCookie;
  const dupReg = await request('/parent/account/register', {
    method: 'POST', body: { name: 'Ibu Alya', email: pEmail, phone: '081200000001', password: 'rahasia1' },
  });
  check('email ganda ditolak', dupReg.status === 409, brief(dupReg));
  const login = await request('/parent/account/login', { method: 'POST', body: { email: pEmail, password: 'rahasia1' } });
  check('masuk akun', login.status === 200, brief(login));
  pCookie = login.setCookie || pCookie;
  const wrong = await request('/parent/account/login', { method: 'POST', body: { email: pEmail, password: 'salah123' } });
  check('kata sandi salah ditolak', wrong.status === 401, brief(wrong));

  const preview = await request('/parent/account/children/preview', { method: 'POST', cookie: pCookie, body: { code: children[1].accessCode } });
  check('tarik nama anak dari kode', preview.status === 200 && preview.payload.data.child.name === 'Bima Pratama', brief(preview));
  const link = await request('/parent/account/children', { method: 'POST', cookie: pCookie, body: { code: children[1].accessCode } });
  check('tautkan anak kedua', link.status === 201 && link.payload.data.children.length === 2, brief(link));
  const relink = await request('/parent/account/children', { method: 'POST', cookie: pCookie, body: { code: children[1].accessCode } });
  check('tautan ganda ditolak', relink.status === 409, brief(relink));

  const asChild = { 'x-parent-child': String(children[1].id) };
  const acc = await request('/parent/access', { method: 'POST', cookie: pCookie, headers: asChild, body: {} });
  check('lihat data anak lewat akun (tanpa kode)', acc.status === 200 || acc.status === 402, brief(acc));
  const accOrders = await request('/parent/shop/orders', { cookie: pCookie, headers: asChild });
  check('pesanan anak kedua terbaca lewat akun', accOrders.status === 200 && accOrders.payload.data.orders.length >= 1, brief(accOrders));
  const famAcc = await request('/parent/shop/orders', {
    method: 'POST', cookie: pCookie, headers: asChild,
    body: { kind: 'wisata', venueCode, packageId: famPkg.id, sessionId: famFar.id, childCount: 1, adultCount: 1, addons: [], paymentMethod: 'transfer' },
  });
  check('beli tiket wisata lewat akun (kontak otomatis)', famAcc.status === 201 && famAcc.payload.data.order.parentName === 'Ibu Alya', brief(famAcc));
  const noLink = await request('/parent/shop/orders', { cookie: pCookie, headers: { 'x-parent-child': '999999' } });
  check('anak yang tidak tertaut ditolak', noLink.status === 404, brief(noLink));
  const storeAcc = await request('/store/catalog', { cookie: pCookie });
  check('toko mengenali akun orang tua', storeAcc.status === 200 && storeAcc.payload.data.buyer.role === 'orang_tua'
    && storeAcc.payload.data.buyer.email === pEmail, brief(storeAcc));
  const unlink = await request(`/parent/account/children/${children[1].id}`, { method: 'DELETE', cookie: pCookie });
  check('lepas tautan anak', unlink.status === 200 && unlink.payload.data.children.length === 1, brief(unlink));
  const me = await request('/parent/account/me', { cookie: pCookie });
  check('profil akun', me.status === 200 && me.payload.data.parent.email === pEmail, brief(me));

  console.log(`\n${'='.repeat(78)}\nHasil: ${passed} OK, ${failed} gagal`);
  if (failures.length) {
    console.log('Gagal:');
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
