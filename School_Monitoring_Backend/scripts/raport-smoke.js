/**
 * raport-smoke.js - uji raport digital 4 misi stage + kartu PDF.
 *
 * Cakupan: indikator CRUD, penilaian 6 indikator, generate (AI/fallback),
 * PDF A4, batas peran fasilitator, dan penolakan hapus indikator terpakai.
 *
 * Jalankan terhadap server uji :3199 dengan database uji.
 */

const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:3199/api/v1').replace(/\/+$/, '');
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';
const fs = require('fs');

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
    failures.push(`${name}${detail ? ` - ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

async function request(path, { method = 'GET', body, headers: extra = {}, raw = false, timeoutMs = 90000, cookie = '' } = {}) {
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
  console.log('SMOKE TEST - Raport Digital 4 Misi Stage + Kartu PDF');
  console.log(`API : ${BASE}`);
  console.log('='.repeat(78));

  section('1. Sekolah, kelas, guru, dan anak');
  const school = await request('/auth/register-school', {
    method: 'POST',
    body: {
      school_name: `SDN Raport ${stamp}`,
      city: 'Kota Bandung',
      education_level: 'SD',
      headmaster_name: 'Kepala Raport',
    },
  });
  check('daftar sekolah', school.status === 201, `HTTP ${school.status}`);
  const schoolData = school.payload.data.school;
  const codes = school.payload.data.codes;

  const hmLogin = await request('/headmaster/login', {
    method: 'POST',
    body: { code: codes.headmasterCode },
  });
  const hmCookie = hmLogin.setCookie;
  await request('/headmaster/classes', {
    method: 'POST',
    body: { name: '5A' },
    cookie: hmCookie,
  });

  await request(`/admin/schools/${schoolData.id}/license`, {
    method: 'POST',
    body: { status: 'active', months: 12 },
    headers: { 'x-admin-key': ADMIN_KEY },
  });

  const teacherEmail = `guru.raport.${stamp.toLowerCase()}@example.com`;
  const teacherRegister = await request('/auth/register', {
    method: 'POST',
    body: { name: 'Guru Raport', email: teacherEmail, password: 'rahasia123', school_code: codes.schoolCode },
  });
  check('daftar guru', teacherRegister.status === 201, `HTTP ${teacherRegister.status}`);
  teacherCookie = teacherRegister.setCookie;

  const children = [];
  for (const [index, name] of ['Alya Nuraini', 'Bima Saputra', 'Citra Ramadhani'].entries()) {
    const created = await teacher('/children', {
      method: 'POST',
      body: { name, gender: index === 1 ? 'L' : 'P', class_name: '5A', birth_date: '2017-05-10' },
    });
    children.push(created.payload.data.child);
  }
  check('tiga anak siap', children.length === 3 && children.every((child) => child.id));

  section('2. Wisata + misi CRUD');
  const venueEmail = `mitra.raport.${stamp.toLowerCase()}@example.com`;
  const venueRegister = await request('/venue/auth/register', {
    method: 'POST',
    body: {
      venue_name: `Wisata Raport ${stamp}`,
      kind: 'Eduwisata Kesiapsiagaan',
      city: 'Kota Bandung',
      owner_name: 'Pengelola Raport',
      email: venueEmail,
      password: 'rahasia123',
      whatsapp: '081234567890',
    },
  });
  check('daftar wisata', venueRegister.status === 201, `HTTP ${venueRegister.status}`);
  venueCookie = venueRegister.setCookie;
  const venueData = venueRegister.payload.data.venue;
  const packages = (await venue('/venue/packages')).payload.data.packages;
  const defaultPackage = packages[0];

  const defaultIndicators = await venue('/venue/raport/indicators');
  const indicators = defaultIndicators.payload.data.indicators;
  check('empat misi stage bawaan', indicators.length === 4, indicators.length);
  check('badge misi bawaan', indicators.every((item) => item.badgeName && item.badgeIcon && item.badgeColor), indicators.map((item) => item.badgeName).join(','));

  const sessionRes = await venue('/venue/sessions', {
    method: 'POST',
    body: {
      package_id: defaultPackage.id,
      visit_date: futureDate(7),
      start_time: '08:00',
      end_time: '11:00',
      quota: 50,
    },
  });
  const session = sessionRes.payload.data.session;

  section('3. Kunjungan & peserta');
  const apply = await teacher('/bookings/apply', {
    method: 'POST',
    body: {
      venue_code: venueData.code,
      session_id: session.id,
      package_id: defaultPackage.id,
      child_ids: JSON.stringify(children.map((child) => child.id)),
      teacher_count: 1,
      companion_count: 0,
      pic_name: 'Guru Raport',
      pic_phone: '081234567892',
      pic_email: teacherEmail,
      notes: 'Kunjungan untuk uji raport.',
    },
  });
  check('pengajuan kunjungan', apply.status === 201, `HTTP ${apply.status}`);
  const booking = apply.payload.data.booking;

  const approve = await venue(`/venue/bookings/${booking.id}/status`, {
    method: 'POST',
    body: { status: 'APPROVED', notes: 'Disetujui.' },
  });
  check('setujui kunjungan', approve.status === 200, `HTTP ${approve.status}`);

  const list = await venue('/venue/raport/bookings');
  check('daftar raport per kunjungan', list.status === 200 && list.payload.data.bookings.length >= 1, `HTTP ${list.status}`);
  const visit = list.payload.data.bookings.find((row) => row.bookingId === booking.id);
  check('tiga peserta terbaca', visit && visit.participants.length === 3, visit && visit.participants.length);

  section('4. Penilaian indikator');
  const child = children[0];
  const detail = await venue(`/venue/raport/bookings/${booking.id}/participants/${child.id}`);
  check('detail peserta + indikator', detail.status === 200 && detail.payload.data.participant.indicators.length === 4, `HTTP ${detail.status}`);

  const scores = detail.payload.data.participant.indicators.map((indicator, index) => ({
    indicator_id: indicator.id,
    score: [2, 3, 2, 1][index] || 2,
    note: ['Mengalami dongeng dan tanda gempa.', 'Terlibat dalam permainan.', 'Memahami alasan aman.', 'Berlatih simulasi.'][index] || '',
    completed: true,
  }));
  const save = await venue(`/venue/raport/bookings/${booking.id}/participants/${child.id}`, {
    method: 'PUT',
    body: { scores },
  });
  check('simpan penilaian', save.status === 200 && save.payload.data.participant.assessed === 4, `HTTP ${save.status}`);
  check('empat misi selesai', save.payload.data.participant.indicators.filter((item) => item.completed).length === 4);

  const incomplete = await venue(`/venue/raport/bookings/${booking.id}/participants/${children[1].id}`, {
    method: 'PUT',
    body: { scores: scores.slice(0, 3) },
  });
  check('penilaian parsial tersimpan', incomplete.status === 200, `HTTP ${incomplete.status}`);

  section('5. Generate kartu digital');
  const generate = await venue(`/venue/raport/bookings/${booking.id}/participants/${child.id}/generate`, {
    method: 'POST',
    body: {},
  });
  check('generate raport', generate.status === 200, `HTTP ${generate.status} ${JSON.stringify(generate.payload).slice(0, 180)}`);
  const result = generate.payload && generate.payload.data && generate.payload.data.result;
  check('status kesiapsiagaan', Boolean(result && result.statusKesiapsiagaan), result && result.statusKesiapsiagaan);
  check('ringkasan kartu digital', Boolean(result && result.ringkasanCapaian && result.ringkasanCapaian.includes('misi selesai')), result && result.ringkasanCapaian);
  check('tanpa AI', result && result.engine === 'digital' && result.modelUsed === 'digital-card', result && `${result.engine}/${result.modelUsed}`);
  check('evaluasi empat misi', result && result.evaluasiIndikator.length === 4, result && result.evaluasiIndikator.length);
  check('empat misi selesai pada hasil', result && result.evaluasiIndikator.filter((row) => row.completed).length === 4, result && result.evaluasiIndikator.filter((row) => row.completed).length);
  check('badge pada hasil', result && result.evaluasiIndikator.every((row) => row.badge_name && row.badge_color), result && result.evaluasiIndikator.map((row) => row.badge_name).join(','));

  const regenerate = await venue(`/venue/raport/bookings/${booking.id}/participants/${child.id}/generate`, {
    method: 'POST',
    body: { force: true },
  });
  check('generate ulang', regenerate.status === 200, `HTTP ${regenerate.status}`);

  section('6. PDF kartu digital');
  const pdf = await venue(`/venue/raport/bookings/${booking.id}/participants/${child.id}/pdf`, { raw: true, timeoutMs: 90000 });
  if (pdf.status === 200) fs.writeFileSync('storage/raport-sample.pdf', pdf.buffer);
  check('PDF dibuat', pdf.status === 200 && pdf.buffer.slice(0, 4).toString() === '%PDF', `HTTP ${pdf.status}`);
  check('ukuran PDF memadai', pdf.buffer.length > 3000, pdf.buffer.length);
  const text = pdf.buffer.toString('latin1');
  check('PDF memuat kartu digital', /RAPORT DIGITAL/.test(text) || /Raport Digital/.test(text));

  const clear = await venue(`/venue/raport/bookings/${booking.id}/participants/${children[1].id}`, { method: 'DELETE' });
  check('hapus penilaian peserta', clear.status === 200, `HTTP ${clear.status}`);
  const afterClear = await venue(`/venue/raport/bookings/${booking.id}/participants/${children[1].id}`);
  check('penilaian kembali kosong', afterClear.payload.data.participant.assessed === 0, afterClear.payload.data.participant.assessed);

  section('7. CRUD misi stage + badge');
  const duplicate = await venue('/venue/raport/indicators', {
    method: 'POST',
    body: { code: 'I7', name: 'Misi Stage Ganda', stage: 'Apply' },
  });
  check('misi ganda per stage ditolak', duplicate.status === 409, `HTTP ${duplicate.status}`);
  const updated = await venue(`/venue/raport/indicators/${indicators[0].id}`, {
    method: 'PUT',
    body: {
      name: 'Misi Stage Diperbarui',
      badgeName: 'Badge Uji',
      badgeIcon: '9',
      badgeColor: '#123456',
    },
  });
  check('ubah nama misi', updated.status === 200 && updated.payload.data.indicator.name === 'Misi Stage Diperbarui', `HTTP ${updated.status}`);
  check('ubah badge misi', updated.status === 200 && updated.payload.data.indicator.badgeName === 'Badge Uji' && updated.payload.data.indicator.badgeColor === '#123456');
  const usedDelete = await venue(`/venue/raport/indicators/${indicators[0].id}`, { method: 'DELETE' });
  check('misi terpakai tidak dapat dihapus', usedDelete.status === 409, `HTTP ${usedDelete.status}`);

  // Sejak 2026-11-30 akun pendamping ditempatkan Admin (bukan dibuat pemilik wisata).
  section('8. Batas peran pendamping & akses tanpa sesi');
  const staffCreate = await venue('/venue/staff', {
    method: 'POST',
    body: { name: 'Pendamping Raport', email: `pendamping.raport.${stamp.toLowerCase()}@example.com`, password: 'rahasia123' },
  });
  check('akun pendamping hanya lewat penempatan Admin', staffCreate.status === 403, `HTTP ${staffCreate.status}`);
  const anonIndicator = await request('/venue/raport/indicators', {
    method: 'POST',
    body: { code: 'I8', name: 'Tidak Boleh', stage: 'Apply' },
  });
  check('tanpa sesi tidak dapat tambah indikator', anonIndicator.status === 401, `HTTP ${anonIndicator.status}`);
  const ownerList = await venue('/venue/raport/bookings');
  check('pemilik dapat melihat daftar raport', ownerList.status === 200, `HTTP ${ownerList.status}`);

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
