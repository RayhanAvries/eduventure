/**
 * redesign-smoke.js - uji fitur Tahap 1 redesain superapp.
 *
 * Cakupan:
 *   1. Master wilayah Indonesia (38 provinsi, 514 kab/kota) + pencarian.
 *   2. Peta wisata: simpan lokasi & titik pos (/venue/profile/map) + peta publik.
 *   3. Fasilitator: daftar dengan wilayah/wisata/topik + ubah preferensi + tampil di admin.
 *   4. School Visit: guru & kepala sekolah menambah anak langsung, guru pendamping,
 *      kebutuhan fasilitas tersimpan pada pengajuan.
 *   5. Orang tua: adventureProfile (ID Card Adventure) ikut di /parent/access.
 * Kontrak API lama tidak diubah; uji ini hanya memakai endpoint baru/tambahan.
 */

const BASE = (process.env.SMOKE_BASE || 'http://127.0.0.1:3199/api/v1').replace(/\/+$/, '');
const ADMIN_KEY = process.env.SMOKE_ADMIN_KEY || 'kidversa-admin-2026';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) { passed += 1; console.log(`  OK  ${name}`); } else {
    failed += 1;
    failures.push(`${name}${detail ? ` - ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}
function section(title) { console.log(`\n${title}`); }

async function request(path, { method = 'GET', body, headers: extra = {}, cookie = '' } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extra,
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

async function main() {
  const stamp = Date.now().toString(36).toUpperCase();
  console.log('='.repeat(78));
  console.log('SMOKE TEST - Redesain Tahap 1 (wilayah, peta, fasilitator, School Visit, ID Card Adventure)');
  console.log(`API : ${BASE}`);
  console.log('='.repeat(78));

  section('1. Master wilayah Indonesia');
  const provinces = await request('/regions/provinces');
  check('daftar provinsi 200', provinces.status === 200, `HTTP ${provinces.status}`);
  check('38 provinsi', provinces.payload?.data?.provinces?.length === 38, provinces.payload?.data?.provinces?.length);
  check('514 kabupaten/kota', provinces.payload?.data?.totals?.all === 514, JSON.stringify(provinces.payload?.data?.totals));
  const search = await request('/regions?q=bandung');
  const labels = (search.payload?.data?.regions || []).map((r) => r.label);
  check('cari "bandung" menemukan Kota & Kabupaten Bandung', labels.includes('Kota Bandung') && labels.includes('Kabupaten Bandung'), labels.join(', '));
  const byProvince = await request(`/regions?province=${encodeURIComponent('DI Yogyakarta')}&limit=50`);
  check('filter provinsi DIY = 5 wilayah', byProvince.payload?.data?.regions?.length === 5, byProvince.payload?.data?.regions?.length);
  // Topik dipindahkan ke /public/education-topics bersama Pelatihan Guru Pemandu.
  const topics = await request(`/public/education-topics?province=${encodeURIComponent('Jawa Barat')}`);
  const gempa = (topics.payload?.data?.topics || []).find((t) => t.code === 'GEMPA-TSUNAMI');
  check('topik edukasi tersedia', (topics.payload?.data?.topics || []).length >= 8);
  check('topik gempa disarankan untuk Jawa Barat', Boolean(gempa && gempa.recommended));

  section('2. Peta wisata (pemilik) + peta publik');
  const venueRegister = await request('/venue/auth/register', {
    method: 'POST',
    body: {
      venue_name: `Wisata Peta ${stamp}`,
      kind: 'Eduwisata Kesiapsiagaan',
      city: 'Kota Bandung',
      owner_name: 'Pemilik Peta',
      email: `owner.peta.${stamp.toLowerCase()}@example.com`,
      password: 'rahasia123',
      whatsapp: '081234567890',
    },
  });
  check('daftar wisata', venueRegister.status === 201, `HTTP ${venueRegister.status}`);
  const venueCookie = venueRegister.setCookie;
  const venueCode = venueRegister.payload?.data?.venue?.code;
  const venueId = venueRegister.payload?.data?.venue?.id;

  const badMap = await request('/venue/profile/map', {
    method: 'PUT', cookie: venueCookie, body: { latitude: 200, longitude: 107.6 },
  });
  check('koordinat tidak valid ditolak 400', badMap.status === 400, `HTTP ${badMap.status}`);

  const saveMap = await request('/venue/profile/map', {
    method: 'PUT',
    cookie: venueCookie,
    body: {
      province: 'Jawa Barat',
      latitude: -6.9175,
      longitude: 107.6191,
      mapZoom: 16,
      mapPins: [
        { name: 'Parkir Bus Sekolah', category: 'parkir', lat: -6.9171, lng: 107.6188, color: '#0F766E' },
        { name: 'Pos 1 Misi Experience', category: 'pos', lat: -6.9178, lng: 107.6195 },
        { name: 'Tanpa koordinat', category: 'pos' },
      ],
    },
  });
  check('simpan peta 200', saveMap.status === 200, `HTTP ${saveMap.status} ${saveMap.payload?.message || ''}`);
  const savedVenue = saveMap.payload?.data?.venue || {};
  check('koordinat tersimpan', savedVenue.latitude === -6.9175 && savedVenue.longitude === 107.6191);
  // Peta hanya titik lokasi wisata: titik pos yang dikirim diabaikan.
  check('titik pos tidak disimpan', savedVenue.mapPins?.length === 0, savedVenue.mapPins?.length);
  check('provinsi tersimpan', savedVenue.province === 'Jawa Barat', savedVenue.province);

  const publicVenues = await request(`/public/venues?province=${encodeURIComponent('Jawa Barat')}`);
  const mapped = (publicVenues.payload?.data?.venues || []).find((v) => v.code === venueCode);
  check('peta publik tanpa login 200', publicVenues.status === 200, `HTTP ${publicVenues.status}`);
  check('wisata tampil di peta publik tanpa titik pos', Boolean(mapped && mapped.latitude != null && mapped.mapPins.length === 0));
  check('peta publik tidak membocorkan email pengelola', mapped && mapped.email === undefined && mapped.whatsapp === undefined);
  const publicDetail = await request(`/public/venues/${venueCode}`);
  check('detail lokasi publik 200', publicDetail.status === 200 && publicDetail.payload?.data?.venue?.latitude === -6.9175);

  // Portal fasilitator terpisah dihapus 2026-11-30 dan digantikan Pelatihan Guru
  // Pemandu (akun guru). Uji ini memastikan rute lama tidak lagi dilayani.
  section('3. Rute fasilitator lama sudah digantikan Pelatihan Guru Pemandu');
  const legacyFac = await request('/facilitator/auth/register', { method: 'POST', body: { name: 'X' } });
  check('rute /facilitator lama tidak dilayani', legacyFac.status === 404, `HTTP ${legacyFac.status}`);
  check('wisata uji tersimpan untuk peta', Boolean(venueId && venueCode));

  section('4. School Visit: tambah anak langsung + guru pendamping');
  const school = await request('/auth/register-school', {
    method: 'POST',
    body: { school_name: `SD Peta ${stamp}`, city: 'Kota Bandung', education_level: 'SD', headmaster_name: 'Kepala Peta' },
  });
  check('sekolah terdaftar', school.status === 201, `HTTP ${school.status}`);
  const codes = school.payload.data.codes;
  const schoolId = school.payload.data.school.id;
  await request(`/admin/schools/${schoolId}/license`, {
    method: 'POST', headers: { 'x-admin-key': ADMIN_KEY }, body: { status: 'active', months: 12, plan_tier: 'pro' },
  });
  const hm = await request('/headmaster/login', { method: 'POST', body: { code: codes.headmasterCode } });
  const hmCookie = hm.setCookie;
  await request('/headmaster/classes', { method: 'POST', cookie: hmCookie, body: { name: '4A' } });

  const anon = await request('/school-visit/children', { method: 'POST', body: { name: 'Anak Anonim', class_name: '4A' } });
  check('tambah anak tanpa login ditolak 401', anon.status === 401, `HTTP ${anon.status}`);
  const hmNoTeacher = await request('/school-visit/children', {
    method: 'POST', cookie: hmCookie, body: { name: 'Anak Kepsek', gender: 'P', class_name: '4A' },
  });
  check('kepsek tanpa guru diberi pesan jelas', hmNoTeacher.status === 400 && hmNoTeacher.payload?.code === 'NO_TEACHER', `HTTP ${hmNoTeacher.status}`);

  const teacher = await request('/auth/register', {
    method: 'POST',
    body: { name: 'Guru Pendamping', email: `guru.peta.${stamp.toLowerCase()}@example.com`, password: 'rahasia123', school_code: codes.schoolCode },
  });
  const teacherCookie = teacher.setCookie;
  const teacherId = teacher.payload?.data?.teacher?.id;

  const badClass = await request('/school-visit/children', {
    method: 'POST', cookie: teacherCookie, body: { name: 'Anak Kelas Salah', class_name: '9Z' },
  });
  check('kelas yang belum dibuat ditolak', badClass.status === 400 && badClass.payload?.code === 'CLASS_NOT_FOUND', `HTTP ${badClass.status}`);
  const teacherChild = await request('/school-visit/children', {
    method: 'POST',
    cookie: teacherCookie,
    body: { name: 'Raka Petualang', gender: 'L', class_name: '4A', parent_name: 'Ibu Raka', parent_phone: '081200000001' },
  });
  check('guru menambah anak 201', teacherChild.status === 201, `HTTP ${teacherChild.status} ${teacherChild.payload?.message || ''}`);
  const childA = teacherChild.payload?.data?.child || {};
  check('kode orang tua NN- dibuat otomatis', /^NN-/.test(childA.accessCode || ''), childA.accessCode);

  const hmChild = await request('/school-visit/children', {
    method: 'POST', cookie: hmCookie, body: { name: 'Sari Pemberani', gender: 'P', class_name: '4A' },
  });
  check('kepsek menambah anak 201', hmChild.status === 201, `HTTP ${hmChild.status} ${hmChild.payload?.message || ''}`);
  const childB = hmChild.payload?.data?.child || {};

  const sessionTeacher = await request('/school-visit/session', { cookie: teacherCookie });
  const sv = sessionTeacher.payload?.data || {};
  check('sesi memuat anak baru', (sv.children || []).some((c) => c.id === childA.id) && (sv.children || []).some((c) => c.id === childB.id));
  check('sesi memuat kelas, guru, & pilihan fasilitas', (sv.classes || []).length >= 1 && (sv.teachers || []).length >= 1 && (sv.facilityOptions || []).length >= 5);
  check('guru boleh impor Excel', sv.canImportExcel === true);

  const info = await request('/school-visit');
  const program = (info.payload?.data?.programs || [])[0];
  const createReq = await request('/school-visit/requests', {
    method: 'POST',
    cookie: teacherCookie,
    body: {
      programId: program?.id,
      childIds: [childA.id, childB.id],
      paymentMethod: 'BANK_TRANSFER',
      companionTeacherIds: [teacherId, 999999],
      facilityNeeds: ['aula', 'proyektor', 'tidak-ada'],
      notes: 'Mohon disiapkan di aula lantai 1.',
    },
  });
  check('pengajuan School Visit 201', createReq.status === 201, `HTTP ${createReq.status} ${createReq.payload?.message || ''}`);
  const created = createReq.payload?.data?.request || {};
  check('guru pendamping tersimpan (hanya guru sekolah)', created.companionTeachers?.length === 1 && created.companionTeachers[0].id === teacherId);
  check('kebutuhan fasilitas tersimpan', created.facilityNeeds?.map((f) => f.code).join(',') === 'aula,proyektor');

  section('5. ID Card Adventure di portal orang tua');
  const parent = await request('/parent/access', { method: 'POST', body: { code: childA.accessCode } });
  check('orang tua masuk 200', parent.status === 200, `HTTP ${parent.status} ${parent.payload?.message || ''}`);
  const adv = parent.payload?.data?.adventureProfile;
  check('adventureProfile tersedia', Boolean(adv), JSON.stringify(adv));
  check('ID petualang ADV-xxxx', /^ADV-\d{4,}$/.test(adv?.adventureId || ''), adv?.adventureId);
  check('profil awal: 0 kunjungan & peringkat Calon Petualang', adv?.totalVisits === 0 && adv?.explorerRank === 'Calon Petualang');

  console.log('\n' + '='.repeat(78));
  console.log(`HASIL: ${passed} lulus, ${failed} gagal`);
  console.log('='.repeat(78));
  if (failed > 0) {
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
