/**
 * venue-smoke.js - uji kontrak PORTAL PENGELOLA WISATA (/mitra).
 *
 * Alur yang diuji:
 *   daftar wisata -> paket & jadwal -> guru melihat wisata lokal ->
 *   guru mengajukan kunjungan -> pengelola menyetujui -> guru melihat status ->
 *   surat PDF, peserta, check-in, laporan, akun fasilitator & batas peran.
 *
 * Jalankan (server uji :3199, database uji):
 *   node scripts/venue-smoke.js
 */

const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:3199/api/v1').replace(/\/+$/, '');
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';

let passed = 0;
let failed = 0;
const failures = [];
let teacherCookie = '';
let venueCookie = '';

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

async function request(path, { method = 'GET', body, headers: extra = {}, raw = false, timeoutMs = 30000, cookie = '' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...extra,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const setCookie = setCookies.map((item) => item.split(';')[0]).join('; ');
    if (raw) {
      const buffer = Buffer.from(await res.arrayBuffer());
      return { status: res.status, headers: res.headers, buffer, setCookie };
    }
    const text = await res.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch (err) { payload = { raw: text }; }
    return { status: res.status, headers: res.headers, payload, setCookie };
  } finally {
    clearTimeout(timer);
  }
}

async function teacher(path, options = {}) {
  const res = await request(path, { ...options, cookie: teacherCookie });
  if (res.setCookie && !path.startsWith('/venue/')) teacherCookie = res.setCookie;
  return res;
}

async function venue(path, options = {}) {
  const res = await request(path, { ...options, cookie: venueCookie });
  if (res.setCookie && path.startsWith('/venue/')) venueCookie = res.setCookie;
  return res;
}

function futureDate(days = 7) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

async function main() {
  const stamp = Date.now().toString(36).toUpperCase();
  console.log('='.repeat(78));
  console.log('SMOKE TEST — Portal Pengelola Wisata');
  console.log(`API : ${BASE}`);
  console.log('='.repeat(78));

  // ------------------------------------------------------------------ akun
  section('1. Akun sekolah + guru');
  const school = await request('/auth/register-school', {
    method: 'POST',
    body: {
      school_name: `SDN Mitra Wisata ${stamp}`,
      city: 'Kota Bandung',
      education_level: 'SD',
      headmaster_name: 'Kepala Mitra',
    },
  });
  check('daftar sekolah', school.status === 201, `HTTP ${school.status}`);
  const schoolData = school.payload.data.school;
  const schoolCode = school.payload.data.codes.schoolCode;
  const headmasterCode = school.payload.data.codes.headmasterCode;

  const hmLogin = await request('/headmaster/login', {
    method: 'POST',
    body: { code: headmasterCode },
  });
  check('login kepala sekolah', hmLogin.status === 200, `HTTP ${hmLogin.status}`);
  const hmCookie = hmLogin.setCookie || teacherCookie;
  const classCreate = await request('/headmaster/classes', {
    method: 'POST',
    body: { name: '4A' },
    cookie: hmCookie,
  });
  check('buat kelas 4A', classCreate.status === 201, `HTTP ${classCreate.status}`);

  const license = await request(`/admin/schools/${schoolData.id}/license`, {
    method: 'POST',
    body: { status: 'active', months: 12 },
    headers: { 'x-admin-key': ADMIN_KEY },
  });
  check('aktivasi lisensi', license.status === 200, `HTTP ${license.status}`);

  const teacherEmail = `guru.mitra.${stamp.toLowerCase()}@example.com`;
  const teacherRegister = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Guru Mitra',
      email: teacherEmail,
      password: 'rahasia123',
      school_code: schoolCode,
    },
  });
  check('daftar guru', teacherRegister.status === 201, `HTTP ${teacherRegister.status}`);
  teacherCookie = teacherRegister.setCookie;

  const childNames = ['Alya Putri', 'Bima Pratama', 'Citra Lestari'];
  const children = [];
  for (const [index, name] of childNames.entries()) {
    const res = await teacher('/children', {
      method: 'POST',
      body: { name, gender: index === 1 ? 'L' : 'P', class_name: '4A' },
    });
    children.push(res.payload.data.child);
  }
  check('tambah 3 anak', children.length === 3 && children.every((child) => child.id), children.length);

  // --------------------------------------------------------------- wisata
  section('2. Pendaftaran wisata (pengelola)');
  const venueEmail = `mitra.${stamp.toLowerCase()}@example.com`;
  const venueRegister = await request('/venue/auth/register', {
    method: 'POST',
    body: {
      venue_name: `Wisata Edukasi ${stamp}`,
      kind: 'Eduwisata Kesiapsiagaan',
      city: 'Kota Bandung',
      address: 'Jl. Uji No. 1',
      description: 'Wisata edukasi untuk uji otomatis.',
      whatsapp: '081234567890',
      owner_name: 'Pengelola Uji',
      email: venueEmail,
      password: 'rahasia123',
      phone: '081234567891',
    },
  });
  check('daftar wisata', venueRegister.status === 201, `HTTP ${venueRegister.status} ${JSON.stringify(venueRegister.payload).slice(0, 160)}`);
  venueCookie = venueRegister.setCookie;
  const venueData = venueRegister.payload.data.venue;
  check('kode wisata', Boolean(venueData && venueData.code && venueData.code.startsWith('VW-')), venueData && venueData.code);

  const venueMe = await venue('/venue/auth/me');
  check('sesi pengelola', venueMe.status === 200 && venueMe.payload.data.manager.role === 'owner', `HTTP ${venueMe.status}`);
  check('paket umum otomatis', Boolean(venueMe.payload.data.venue), venueMe.payload.data.venue && venueMe.payload.data.venue.name);

  const packagesRes = await venue('/venue/packages');
  const packages = packagesRes.payload.data.packages;
  check('paket awal tersedia', packages.length >= 1, packages.length);
  const defaultPackage = packages[0];

  const sessionRes = await venue('/venue/sessions', {
    method: 'POST',
    body: {
      package_id: defaultPackage.id,
      title: 'Sesi Pagi',
      visit_date: futureDate(7),
      start_time: '08:00',
      end_time: '11:00',
      quota: 50,
      status: 'open',
      notes: 'Uji otomatis',
    },
  });
  check('buat jadwal', sessionRes.status === 201, `HTTP ${sessionRes.status} ${JSON.stringify(sessionRes.payload).slice(0, 160)}`);
  const session = sessionRes.payload.data.session;

  const packageCreate = await venue('/venue/packages', {
    method: 'POST',
    body: {
      name: 'Paket Siaga',
      code: 'PKT-SIAGA',
      duration_minutes: 90,
      price: 15000,
      min_students: 10,
      max_students: 80,
      posts: [{ code: 'POS-01', title: 'Pos Siaga' }],
      status: 'active',
    },
  });
  check('tambah paket', packageCreate.status === 201, `HTTP ${packageCreate.status}`);
  const extraPackage = packageCreate.payload.data.package;
  const packageUpdate = await venue(`/venue/packages/${extraPackage.id}`, {
    method: 'PUT',
    body: { price: 20000, status: 'active' },
  });
  check('ubah paket', packageUpdate.status === 200 && packageUpdate.payload.data.package.price === 20000, `HTTP ${packageUpdate.status}`);
  const packageDelete = await venue(`/venue/packages/${extraPackage.id}`, { method: 'DELETE' });
  check('hapus paket', packageDelete.status === 200, `HTTP ${packageDelete.status}`);

  // ----------------------------------------------------------- guru melihat
  section('3. Guru melihat wisata lokal');
  const venueList = await teacher('/bookings/venues');
  check('wisata lokal muncul untuk guru', Boolean(
    venueList.payload.data.venues.some((item) => item.code === venueData.code)
  ));

  const detail = await teacher(`/bookings/venues/${venueData.code}`);
  check('detail wisata lokal', detail.status === 200, `HTTP ${detail.status}`);
  check('paket terbaca guru', detail.payload.data.packages.length >= 1);
  check('jadwal terbaca guru', detail.payload.data.sessions.length >= 1);
  check('jadwal dapat dipesan', detail.payload.data.sessions[0].is_bookable === true);

  const options = await teacher(`/bookings/options?venue=${venueData.code}`);
  check('opsi kunjungan lokal', options.status === 200 && options.payload.data.sessions.length >= 1, `HTTP ${options.status}`);

  // --------------------------------------------------------------- ajukan
  section('4. Guru mengajukan kunjungan');
  const preview = await teacher('/bookings/preview-letter', {
    method: 'POST',
    raw: true,
    body: {
      venue_code: venueData.code,
      session_id: session.id,
      package_id: defaultPackage.id,
      child_ids: JSON.stringify(children.map((child) => child.id)),
      teacher_count: 1,
      companion_count: 0,
      pic_name: 'Guru Mitra',
      pic_phone: '081234567892',
    },
  });
  check('pratinjau surat lokal', preview.status === 200 && preview.buffer.slice(0, 4).toString() === '%PDF', `HTTP ${preview.status}`);

  const apply = await teacher('/bookings/apply', {
    method: 'POST',
    body: {
      venue_code: venueData.code,
      session_id: session.id,
      package_id: defaultPackage.id,
      child_ids: JSON.stringify(children.map((child) => child.id)),
      teacher_count: 1,
      companion_count: 0,
      pic_name: 'Guru Mitra',
      pic_phone: '081234567892',
      pic_email: teacherEmail,
      notes: 'Mohon konfirmasi kedatangan.',
    },
  });
  check('pengajuan diterima', apply.status === 201, `HTTP ${apply.status} ${JSON.stringify(apply.payload).slice(0, 200)}`);
  const booking = apply.payload.data.booking;
  check('kode booking lokal', Boolean(booking && booking.bookingCode && booking.bookingCode.startsWith('VM-')), booking && booking.bookingCode);
  check('status menunggu', booking.status === 'PENDING');

  // ------------------------------------------------------------- pengelola
  section('5. Pengelola memproses kunjungan');
  const dashboard = await venue('/venue/dashboard');
  check('dashboard pengelola', dashboard.status === 200, `HTTP ${dashboard.status}`);
  check('pengajuan masuk ke dashboard', dashboard.payload.data.stats.pending >= 1, dashboard.payload.data.stats.pending);

  const bookingList = await venue('/venue/bookings?status=PENDING');
  check('daftar kunjungan pending', bookingList.payload.data.bookings.some((row) => row.id === booking.id));
  const bookingDetail = await venue(`/venue/bookings/${booking.id}`);
  check('detail kunjungan', bookingDetail.status === 200, `HTTP ${bookingDetail.status}`);
  check('peserta terbaca', bookingDetail.payload.data.booking.participants.length === 3, bookingDetail.payload.data.booking.participants.length);
  check('surat guru tersedia', bookingDetail.payload.data.booking.letterNumber, bookingDetail.payload.data.booking.letterNumber);

  const letter = await venue(`/venue/bookings/${booking.id}/letter`, { raw: true });
  check('unduh surat PDF', letter.status === 200 && letter.buffer.slice(0, 4).toString() === '%PDF', `HTTP ${letter.status}`);

  const approve = await venue(`/venue/bookings/${booking.id}/status`, {
    method: 'POST',
    body: { status: 'APPROVED', notes: 'Silakan datang pukul 08.00.' },
  });
  check('setujui kunjungan', approve.status === 200 && approve.payload.data.booking.status === 'APPROVED', `HTTP ${approve.status}`);

  const checkin = await venue(`/venue/bookings/${booking.id}/visit-status`, {
    method: 'POST',
    body: { visit_status: 'CHECKED_IN', notes: 'Peserta tiba.' },
  });
  check('check-in kunjungan', checkin.status === 200 && checkin.payload.data.booking.visitStatus === 'CHECKED_IN', `HTTP ${checkin.status}`);

  const complete = await venue(`/venue/bookings/${booking.id}/visit-status`, {
    method: 'POST',
    body: { visit_status: 'COMPLETED', notes: 'Kunjungan selesai.' },
  });
  check('selesaikan kunjungan', complete.status === 200 && complete.payload.data.booking.visitStatus === 'COMPLETED', `HTTP ${complete.status}`);

  // ---------------------------------------------------------------- guru
  section('6. Guru melihat status terbaru');
  const teacherBookings = await teacher('/bookings');
  const teacherBooking = teacherBookings.payload.data.bookings.find((row) => row.id === booking.id);
  check('status terlihat guru', Boolean(teacherBooking && teacherBooking.status === 'APPROVED'), teacherBooking && teacherBooking.status);
  check('status kunjungan terlihat guru', teacherBooking.visitStatus === 'COMPLETED', teacherBooking.visitStatus);
  const sync = await teacher(`/bookings/${booking.id}/sync`, { method: 'POST', body: {} });
  check('perbarui status lokal', sync.status === 200, `HTTP ${sync.status}`);

  // --------------------------------------------------------------- laporan
  section('7. Laporan dan profil');
  const reports = await venue(`/venue/reports?from=${futureDate(0)}&to=${futureDate(30)}`);
  check('laporan kunjungan', reports.status === 200 && reports.payload.data.totals.bookings >= 1, `HTTP ${reports.status}`);
  check('laporan menghitung peserta', reports.payload.data.totals.participants >= 3, reports.payload.data.totals.participants);

  const profileUpdate = await venue('/venue/profile', {
    method: 'PUT',
    body: { description: 'Deskripsi diperbarui oleh uji otomatis.' },
  });
  check('ubah profil wisata', profileUpdate.status === 200 && profileUpdate.payload.data.venue.description.includes('uji otomatis'));

  // ---------------------------------------------------------------- staf
  // Sejak 2026-11-30 guru pendamping ditempatkan Admin dari guru tersertifikasi;
  // pemilik wisata tidak lagi membuat akun staf sendiri.
  section('8. Guru pendamping (penempatan Admin) dan batas peran');
  const staffCreate = await venue('/venue/staff', {
    method: 'POST',
    body: {
      name: 'Guru Pendamping Uji',
      email: `pendamping.${stamp.toLowerCase()}@example.com`,
      password: 'rahasia123',
    },
  });
  check(
    'pemilik tidak membuat akun pendamping sendiri',
    staffCreate.status === 403 && staffCreate.payload.code === 'STAFF_BY_PLACEMENT',
    `HTTP ${staffCreate.status}`
  );
  const staffList = await venue('/venue/staff');
  check('daftar guru pendamping terbaca pemilik', staffList.status === 200 && Array.isArray(staffList.payload.data.staff), `HTTP ${staffList.status}`);
  const anonProfileEdit = await request('/venue/profile', { method: 'PUT', body: { name: 'X' } });
  check('tanpa sesi tidak dapat ubah profil', anonProfileEdit.status === 401, `HTTP ${anonProfileEdit.status}`);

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
