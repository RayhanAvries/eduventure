const BASE = (import.meta.env.VITE_API_BASE || '/api/v1').replace(/\/+$/, '');

/** URL dasar API, dipakai untuk tautan unduhan (PDF) yang memakai cookie. */
export function apiBase() {
  return BASE;
}

/** POST yang membalas PDF; mengembalikan object URL + nomor surat resmi. */
async function postPdf(path, payload) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload || {}),
  });
  if (!response.ok) {
    let message = `Permintaan gagal (${response.status}).`;
    try {
      const body = await response.json();
      if (body && (body.message || body.error)) message = body.message || body.error;
    } catch (err) { /* bukan JSON */ }
    throw new Error(message);
  }
  const blob = await response.blob();
  return {
    url: URL.createObjectURL(blob),
    letterNumber: response.headers.get('x-letter-number') || '',
  };
}

/**
 * Klien API Portal Nino & Nina Adventure.
 *
 * Semua permintaan mengirim cookie sesi guru (`credentials: 'include'`).
 * Akses orang tua memakai kode akses, bukan cookie.
 */

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Pesan jelas saat server tidak mengirim pesan JSON (mis. proxy Vite gagal). */
function describeHttpFailure(status) {
  if (status === 502 || status === 503 || status === 504 || status === 500) {
    return `Server portal tidak merespons (HTTP ${status}). Pastikan backend menyala di port 3100, lalu coba lagi.`;
  }
  if (status === 404) return 'Alamat layanan tidak ditemukan (HTTP 404). Muat ulang halaman; bila berulang, backend mungkin versi lama dan perlu dinyalakan ulang.';
  if (status === 401) return 'Sesi Anda sudah berakhir. Silakan masuk kembali.';
  if (status === 403) return 'Anda tidak memiliki akses untuk tindakan ini (HTTP 403).';
  if (status === 413) return 'Data atau berkas yang dikirim terlalu besar.';
  if (status === 429) return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
  return `Permintaan gagal (HTTP ${status}). Coba lagi beberapa saat.`;
}

/** Header identitas anak untuk Portal Orang Tua. */
export function parentAuthHeaders({ code = '', childId = null } = {}) {
  if (code) return { 'X-Parent-Code': code };
  if (childId) return { 'X-Parent-Child': String(childId) };
  return {};
}

/** Kode akses anak yang sedang dibuka di Portal Orang Tua (tab yang sama). */
export function parentCode() {
  try {
    return window.sessionStorage.getItem('nn.parent.code') || '';
  } catch (err) {
    return '';
  }
}

function parentHeaders() {
  const code = parentCode();
  return code ? { 'X-Parent-Code': code } : {};
}

/**
 * Mode Admin Kidversa mengelola satu wisata: permintaan /venue/... dari panel
 * pengaturan wisata dikirim dengan kunci admin + id wisata, bukan sesi pengelola.
 */
let adminVenueContext = null;
export function setAdminVenueContext(ctx) {
  adminVenueContext = ctx && ctx.key && ctx.venueId ? { key: ctx.key, venueId: String(ctx.venueId), venueCode: ctx.venueCode || '' } : null;
}

async function request(path, options = {}) {
  const { method = 'GET', body, signal, headers: extraHeaders = {} } = options;
  const headers = { Accept: 'application/json', ...extraHeaders };
  if (adminVenueContext && path.startsWith('/venue/') && !path.startsWith('/venue/auth/')) {
    headers['x-admin-key'] = adminVenueContext.key;
    headers['x-admin-venue'] = adminVenueContext.venueId;
  }
  const isForm = body instanceof FormData;

  if (body && !isForm) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(
      'Server portal tidak dapat dihubungi. Periksa koneksi internet; bila di komputer sendiri, pastikan backend menyala (npm start di School_Monitoring_Backend, port 3100), lalu coba lagi.',
      0,
      'NETWORK_ERROR'
    );
  }

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch (err) {
    payload = null;
  }

  if (!response.ok) {
    const message = (payload && payload.message) || describeHttpFailure(response.status);
    const error = new ApiError(message, response.status, (payload && payload.code) || 'REQUEST_FAILED');
    if (payload && payload.ref) error.ref = payload.ref;
    if (payload && payload.data) error.data = payload.data;
    throw error;
  }

  if (text && !payload) {
    throw new ApiError(
      'Server membalas dengan format yang tidak dikenali. Muat ulang halaman; bila berulang, pastikan alamat API (VITE_API_BASE) mengarah ke backend portal.',
      response.status,
      'BAD_RESPONSE'
    );
  }

  return payload ? payload.data : null;
}

/** Mengunduh berkas (xlsx/pdf/csv) dengan menyertakan cookie sesi. */
async function downloadFile(path, fallbackName = 'unduhan', extraHeaders = {}) {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: { Accept: '*/*', ...extraHeaders },
  });

  if (!response.ok) {
    let message = `Gagal mengunduh (HTTP ${response.status}).`;
    try {
      const body = await response.json();
      if (body && body.message) message = body.message;
    } catch (err) { /* biarkan pesan bawaan */ }
    throw new ApiError(message, response.status, 'DOWNLOAD_FAILED');
  }

  const disposition = response.headers.get('content-disposition') || '';
  const match = /filename="?([^"]+)"?/.exec(disposition);
  const filename = match ? match[1] : fallbackName;

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return filename;
}

export /** Unduh PDF dari API (dengan cookie / header admin) lalu simpan sebagai file. */
async function downloadPdf(path, headers = {}, fallbackName = 'Dokumen.pdf') {
  const res = await fetch(`${BASE}${path}`, { headers, credentials: 'include' });
  if (!res.ok) {
    let message = 'PDF belum bisa dibuat. Coba lagi.';
    try { message = (await res.json()).message || message; } catch (err) { /* bukan JSON */ }
    throw new ApiError(message, res.status, 'PDF_FAILED');
  }
  const blob = await res.blob();
  const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return name;
}

const api = {
  // --- meta & kesehatan ---------------------------------------------------
  meta: (signal) => request('/meta', { signal }),
  health: (signal) => request('/health', { signal }),

  // --- guru: akun ---------------------------------------------------------
  schools: (signal) => request('/auth/schools', { signal }),
  schoolByCode: (code) => request(`/auth/school-by-code/${encodeURIComponent(code)}`),
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  // Masuk terpadu: server mengenali jenis akun dari email / kode akses.
  signIn: (payload) => request('/auth/sign-in', { method: 'POST', body: payload }),
  authSession: (signal) => request('/auth/session', { signal }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: (signal) => request('/auth/me', { signal }),
  updateProfile: (payload) => request('/auth/profile', { method: 'PUT', body: payload }),
  joinSchool: (schoolCode) => request('/auth/join-school', { method: 'POST', body: { school_code: schoolCode } }),
  // Super app: pindah sekolah aktif & buka Dashboard Kepala Sekolah dari akun yang sama.
  switchSchool: (schoolId) => request('/auth/switch-school', { method: 'POST', body: { school_id: schoolId } }),
  openHeadmaster: () => request('/auth/open-headmaster', { method: 'POST' }),
  // Petugas scan (akun User yang dipercaya pengelola wisata)
  scanMyVenues: (signal) => request('/scan/venues', { signal }),
  scanAsOfficer: (venueId, payload) => request(`/scan/venues/${encodeURIComponent(venueId)}`, { method: 'POST', body: payload }),
  changePassword: (payload) => request('/auth/change-password', { method: 'POST', body: payload }),
  schoolAccounts: (signal) => request('/auth/school-accounts', { signal }),
  createSchoolAccount: (payload) => request('/auth/school-accounts', { method: 'POST', body: payload }),
  updateSchoolAccount: (id, payload) => request(`/auth/school-accounts/${id}`, { method: 'PUT', body: payload }),

  // --- guru: anak ---------------------------------------------------------
  children: (params = {}, signal) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.class_name) query.set('class_name', params.class_name);
    if (params.entry_status) query.set('entry_status', params.entry_status);
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/children${suffix}`, { signal });
  },
  createChild: (payload) => request('/children', { method: 'POST', body: payload }),
  // Cari anak yang sudah punya Eduventure Journey Digital (pindahan / naik kelas) lalu tarik ke kelas.
  lookupChild: (payload) => request('/children/lookup', { method: 'POST', body: payload }),
  claimChild: (id, payload) => request(`/children/${id}/claim`, { method: 'POST', body: payload }),
  classes: () => request('/children/classes'),
  createClass: (payload) => request('/children/classes', { method: 'POST', body: payload }),
  seedClasses: (payload = {}) => request('/children/classes/seed', { method: 'POST', body: payload }),
  deleteClass: (id) => request(`/children/classes/${id}`, { method: 'DELETE' }),
  promoteChildrenPreview: (payload) => request('/children/promote-preview', { method: 'POST', body: payload }),
  promoteChildren: (payload) => request('/children/promote', { method: 'POST', body: payload }),
  transferChildClass: (payload) => request('/children/transfer-class', { method: 'POST', body: payload }),
  childHistory: (id, signal) => request(`/children/${id}/history`, { signal }),
  updateChild: (id, payload) => request(`/children/${id}`, { method: 'PUT', body: payload }),
  deleteChild: (id) => request(`/children/${id}`, { method: 'DELETE' }),
  regenerateCode: (id) => request(`/children/${id}/regenerate-code`, { method: 'POST' }),
  importChildren: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/children/import', { method: 'POST', body: form });
  },
  exportChildren: () => downloadFile('/children/export.xlsx', 'Data-Anak.xlsx'),
  classPhotos: () => request('/class-photos'),
  classPhotosZip: (type, id) => downloadFile(`/class-photos/${type}/${id}.zip`, 'Foto-Kegiatan.zip'),
  downloadTemplate: () => downloadFile('/children/template.xlsx', 'Template-Impor-Anak.xlsx'),



  // --- pengelola wisata & staf lapangan (portal /pengelola-wisata) ----------------
  venueMe: (signal) => request('/venue/auth/me', { signal }),
  venueRegister: (payload) => request('/venue/auth/register', { method: 'POST', body: payload }),
  venueLogin: (payload) => request('/venue/auth/login', { method: 'POST', body: payload }),
  venueLogout: () => request('/venue/auth/logout', { method: 'POST', body: {} }),
  venueChangePassword: (payload) =>
    request('/venue/auth/password', { method: 'PUT', body: payload }),
  venueDashboard: (signal) => request('/venue/dashboard', { signal }),
  venueProfile: (signal) => request('/venue/profile', { signal }),
  venueUpdateProfile: (payload) => request('/venue/profile', { method: 'PUT', body: payload }),
  venueSavePhotoboothFrame: (image) => request('/venue/profile/photobooth-frame', { method: 'PUT', body: { image } }),
  venueDeletePhotoboothFrame: () => request('/venue/profile/photobooth-frame', { method: 'DELETE' }),
  venueSaveStampImage: (image) => request('/venue/profile/stamp-image', { method: 'PUT', body: { image } }),
  venueDeleteStampImage: () => request('/venue/profile/stamp-image', { method: 'DELETE' }),
  // Gambar publik dari backend (cap wisata, cap misi) -> alamat lengkap.
  publicAssetUrl: (url) => (url ? `${BASE}${String(url).replace(/^\/api\/v1/, '')}` : ''),
  venuePackages: (signal) => request('/venue/packages', { signal }),
  venueCreatePackage: (payload) => request('/venue/packages', { method: 'POST', body: payload }),
  venueUpdatePackage: (id, payload) => request(`/venue/packages/${id}`, { method: 'PUT', body: payload }),
  venueDeletePackage: (id) => request(`/venue/packages/${id}`, { method: 'DELETE' }),
  venueAddons: (signal) => request('/venue/addons', { signal }),
  venueCreateAddon: (payload) => request('/venue/addons', { method: 'POST', body: payload }),
  venueUpdateAddon: (id, payload) => request(`/venue/addons/${id}`, { method: 'PUT', body: payload }),
  venueDeleteAddon: (id) => request(`/venue/addons/${id}`, { method: 'DELETE' }),
  venueSessions: (params = {}) => {
    const query = new URLSearchParams();
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    return request(`/venue/sessions${query.toString() ? `?${query}` : ''}`);
  },
  venueCreateSession: (payload) => request('/venue/sessions', { method: 'POST', body: payload }),
  venueSchedule: () => request('/venue/schedule'),
  venueSaveSchedule: (payload) => request('/venue/schedule', { method: 'PUT', body: payload }),
  venueCreateSessionsBulk: (payload) => request('/venue/sessions/bulk', { method: 'POST', body: payload }),
  venueUpdateSession: (id, payload) => request(`/venue/sessions/${id}`, { method: 'PUT', body: payload }),
  venueDeleteSession: (id) => request(`/venue/sessions/${id}`, { method: 'DELETE' }),
  venueStaff: (signal) => request('/venue/staff', { signal }),
  venueCreateStaff: (payload) => request('/venue/staff', { method: 'POST', body: payload }),
  venueUpdateStaff: (id, payload) => request(`/venue/staff/${id}`, { method: 'PUT', body: payload }),
  venueDeleteStaff: (id) => request(`/venue/staff/${id}`, { method: 'DELETE' }),
  venueVisitReport: (params = {}) => request(`/venue/reports/visits?${new URLSearchParams(params).toString()}`),
  /** Unduh PDF laporan kunjungan (berlaku juga di panel admin yang mengelola wisata). */
  venueVisitReportPdf: (params = {}) => {
    const headers = {};
    if (adminVenueContext) {
      headers['x-admin-key'] = adminVenueContext.key;
      headers['x-admin-venue'] = adminVenueContext.venueId;
    }
    return downloadPdf(`/venue/reports/visits.pdf?${new URLSearchParams(params).toString()}`, headers, 'Laporan-Kunjungan.pdf');
  },
  venueReports: (from, to) => {
    const query = new URLSearchParams();
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    return request(`/venue/reports${query.toString() ? `?${query}` : ''}`);
  },
  // --- Raport digital per wisata ------------------------------------------
  venueRaportIndicators: (signal) => request('/venue/raport/indicators', { signal }),
  venueCreateRaportIndicator: (payload) =>
    request('/venue/raport/indicators', { method: 'POST', body: payload }),
  venueUpdateRaportIndicator: (id, payload) =>
    request(`/venue/raport/indicators/${id}`, { method: 'PUT', body: payload }),
  venueDeleteRaportIndicator: (id) =>
    request(`/venue/raport/indicators/${id}`, { method: 'DELETE' }),
  // Gambar <img> tidak membawa header admin: di panel admin pakai alamat badge publik.
  venueRaportBadgeUrl: (id, cacheKey = '') => {
    const q = cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : '';
    if (adminVenueContext && adminVenueContext.venueCode) {
      return `${BASE}/public/venues/${encodeURIComponent(adminVenueContext.venueCode)}/missions/${id}/badge${q}`;
    }
    return `${BASE}/venue/raport/indicators/${id}/badge${q}`;
  },
  venueUploadRaportBadge: (id, formData) =>
    request(`/venue/raport/indicators/${id}/badge`, { method: 'POST', body: formData }),
  venueDeleteRaportBadge: (id) =>
    request(`/venue/raport/indicators/${id}/badge`, { method: 'DELETE' }),

  // --- kepala sekolah ------------------------------------------------------
  registerSchool: (payload) => request('/auth/register-school', { method: 'POST', body: payload }),
  headmasterInvite: () => request('/headmaster/invite'),
  headmasterLogin: (code) => request('/headmaster/login', { method: 'POST', body: { code } }),
  headmasterMe: () => request('/headmaster/me'),
  headmasterUpdate: (payload) => request('/headmaster/me', { method: 'PUT', body: payload }),
  headmasterLogout: () => request('/headmaster/logout', { method: 'POST' }),
  addressDistricts: (province, city, signal) =>
    request(`/public/address/districts?province=${encodeURIComponent(province)}&city=${encodeURIComponent(city)}`, { signal }),
  addressVillages: (province, city, district, signal) =>
    request(`/public/address/villages?province=${encodeURIComponent(province)}&city=${encodeURIComponent(city)}&district=${encodeURIComponent(district)}`, { signal }),
  addressByPostalCode: (code, signal) => request(`/public/address/postal/${encodeURIComponent(code)}`, { signal }),
  memberCardProfile: (token, signal) => request(`/public/member-card/${encodeURIComponent(token)}`, { signal }),
  headmasterClasses: () => request('/headmaster/classes'),
  headmasterCreateClass: (payload) => request('/headmaster/classes', {
    method: 'POST',
    body: typeof payload === 'string' ? { name: payload } : payload,
  }),
  headmasterSeedClasses: (payload = {}) => request('/headmaster/classes/seed', { method: 'POST', body: payload }),
  headmasterDeleteClass: (id) => request(`/headmaster/classes/${id}`, { method: 'DELETE' }),
  headmasterTeachers: () => request('/headmaster/teachers'),
  headmasterCreateTeacher: (payload) => request('/headmaster/teachers', { method: 'POST', body: payload }),
  headmasterUpdateTeacher: (id, payload) => request(`/headmaster/teachers/${id}`, { method: 'PUT', body: payload }),
  headmasterMonitoring: (signal) => request('/headmaster/monitoring', { signal }),

  // --- superadmin Kidversa (kunci admin) -----------------------------------
  adminVerifyKey: (key) => request('/admin/auth/verify', { method: 'POST', body: { key } }),
  adminRotateKey: (key) => request('/admin/auth/rotate', { method: 'POST', body: {}, headers: { 'x-admin-key': key } }),
  adminSchools: (key) => request('/admin/schools', { headers: { 'x-admin-key': key } }),
  adminSetLicense: (key, id, payload) => request(`/admin/schools/${id}/license`, {
    method: 'POST',
    headers: { 'x-admin-key': key },
    body: payload,
  }),
  adminTransactions: (key, status = '', signal) =>
    request(`/admin/transactions${status ? `?status=${encodeURIComponent(status)}` : ''}`, {
      signal,
      headers: { 'x-admin-key': key },
    }),
  adminDownloadTransactionsCsv: (key, params = {}) => {
    const query = new URLSearchParams();
    if (params.category) query.set('category', params.category);
    if (params.status) query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    const suffix = query.toString() ? `?${query}` : '';
    return downloadFile(`/admin/transactions/export.csv${suffix}`, 'rekap-transaksi-kidversa.csv', { 'x-admin-key': key });
  },
  adminVerifyTransaction: (key, id, payload = {}) =>
    request(`/admin/transactions/${id}/verify`, {
      method: 'POST',
      headers: { 'x-admin-key': key },
      body: payload,
    }),
  adminRejectTransaction: (key, id, payload = {}) =>
    request(`/admin/transactions/${id}/reject`, {
      method: 'POST',
      headers: { 'x-admin-key': key },
      body: payload,
    }),
  adminUpdatePaymentMethods: (key, paymentMethods) =>
    request('/admin/payment-methods', { method: 'PUT', body: { paymentMethods }, headers: { 'x-admin-key': key } }),
  adminBankAccounts: (key, signal) =>
    request('/admin/bank-accounts', { signal, headers: { 'x-admin-key': key } }),
  adminCreateBankAccount: (key, payload) =>
    request('/admin/bank-accounts', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateBankAccount: (key, code, payload) =>
    request(`/admin/bank-accounts/${encodeURIComponent(code)}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteBankAccount: (key, code) =>
    request(`/admin/bank-accounts/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminAccounts: (key, signal) =>
    request('/admin/accounts', { signal, headers: { 'x-admin-key': key } }),
  adminVenues: (key, signal) =>
    request('/admin/venues', { signal, headers: { 'x-admin-key': key } }),
  // Desain kartu Surat Izin Petualang (SIP) per wisata.
  adminSipCards: (key, signal) =>
    request('/admin/sip-cards', { signal, headers: { 'x-admin-key': key } }),
  adminUpdateSipCard: (key, venueId, payload) =>
    request(`/admin/sip-cards/${venueId}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminSaveVenueStamp: (key, venueId, image) =>
    request(`/admin/sip-cards/${venueId}/stamp`, { method: image ? 'PUT' : 'DELETE', body: image ? { image } : undefined, headers: { 'x-admin-key': key } }),
  adminParentPayments: (key, status = '', signal) =>
    request(`/admin/parent-payments${status ? `?status=${encodeURIComponent(status)}` : ''}`, { headers: { 'x-admin-key': key }, signal }),
  adminParentPaymentAction: (key, id, payload) =>
    request(`/admin/parent-payments/${id}/action`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherTrainings: (key, signal) =>
    request('/admin/teacher-trainings', { signal, headers: { 'x-admin-key': key } }),
  adminTeacherTrainingAction: (key, id, action, payload = {}) =>
    request(`/admin/teacher-trainings/${id}/${action}`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTrainingModules: (key, signal) =>
    request('/admin/training-modules', { signal, headers: { 'x-admin-key': key } }),
  adminCreateTrainingModule: (key, payload) =>
    request('/admin/training-modules', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateTrainingModule: (key, id, payload) =>
    request(`/admin/training-modules/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteTrainingModule: (key, id) =>
    request(`/admin/training-modules/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminTrainingScores: (adminKey, venueId = null, signal) =>
    request(`/admin/training-scores${venueId ? `?venueId=${venueId}` : ''}`, { signal, headers: { 'x-admin-key': adminKey } }),

  adminUpdateVenueTraining: (adminKey, venueId, body) =>
    request(`/admin/training-venues/${venueId}`, { method: 'PUT', body, headers: { 'x-admin-key': adminKey } }),
  adminUpdateCourseFee: (adminKey, venueId, packageId, trainingFee) =>
    request(`/admin/training-courses/${venueId}/${packageId}/fee`, { method: 'PUT', body: { trainingFee }, headers: { 'x-admin-key': adminKey } }),

  adminUpdateTrainingCourseFee: (key, venueId, packageId, trainingFee) =>
    request(`/admin/training-courses/${venueId}/${packageId}/fee`, { method: 'PUT', body: { trainingFee }, headers: { 'x-admin-key': key } }),
  adminCertificateTemplate: (key, signal) =>
    request('/admin/training-certificate-template', { signal, headers: { 'x-admin-key': key } }),
  adminSaveCertificateTemplate: (key, payload) =>
    request('/admin/training-certificate-template', { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminSchoolVisitTeachers: (key, signal) =>
    request('/admin/school-visit-teachers', { signal, headers: { 'x-admin-key': key } }),
  adminSchoolVisits: (key, signal) =>
    request('/admin/school-visits', { signal, headers: { 'x-admin-key': key } }),
  adminSchoolVisitDetail: (key, id) =>
    request(`/admin/school-visits/${id}`, { headers: { 'x-admin-key': key } }),
  adminSchoolVisitIndicators: (key, signal) =>
    request('/admin/school-visit-indicators', { signal, headers: { 'x-admin-key': key } }),
  adminCreateSchoolVisitIndicator: (key, payload) =>
    request('/admin/school-visit-indicators', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateSchoolVisitIndicator: (key, id, payload) =>
    request(`/admin/school-visit-indicators/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteSchoolVisitIndicator: (key, id) =>
    request(`/admin/school-visit-indicators/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminUploadSchoolVisitIndicatorBadge: (key, id, formData) =>
    request(`/admin/school-visit-indicators/${id}/badge`, { method: 'POST', body: formData, headers: { 'x-admin-key': key } }),
  adminDeleteSchoolVisitIndicatorBadge: (key, id) =>
    request(`/admin/school-visit-indicators/${id}/badge`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminApproveSchoolVisit: (key, id, payload) =>
    request(`/admin/school-visits/${id}/approve`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminRejectSchoolVisit: (key, id, payload) =>
    request(`/admin/school-visits/${id}/reject`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminCompleteSchoolVisit: (key, id) =>
    request(`/admin/school-visits/${id}/complete`, { method: 'POST', body: {}, headers: { 'x-admin-key': key } }),
  adminMarkSchoolVisitPayment: (key, id, payload) =>
    request(`/admin/school-visits/${id}/payment`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminSchoolVisitPrograms: (key, signal) =>
    request('/admin/school-visit-programs', { signal, headers: { 'x-admin-key': key } }),
  adminCreateSchoolVisitProgram: (key, payload) =>
    request('/admin/school-visit-programs', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateSchoolVisitProgram: (key, id, payload) =>
    request(`/admin/school-visit-programs/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteSchoolVisitProgram: (key, id) =>
    request(`/admin/school-visit-programs/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminSchoolVisitSchedule: (key, signal) =>
    request('/admin/school-visit-schedule', { signal, headers: { 'x-admin-key': key } }),
  adminCreateSchoolVisit: (key, payload) =>
    request('/admin/school-visits', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminRescheduleSchoolVisit: (key, id, payload) =>
    request(`/admin/school-visits/${id}/schedule`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminSchoolVisitChildren: (key, schoolId) =>
    request(`/admin/school-visit-children?school_id=${encodeURIComponent(schoolId)}`, { headers: { 'x-admin-key': key } }),
  adminSchoolVisitFacilities: (key) =>
    request('/admin/school-visit-facilities', { headers: { 'x-admin-key': key } }),
  adminSaveSchoolVisitFacilities: (key, facilities) =>
    request('/admin/school-visit-facilities', { method: 'PUT', body: { facilities }, headers: { 'x-admin-key': key } }),
  adminSchoolVisitQris: (key) =>
    request('/admin/school-visit-qris', { headers: { 'x-admin-key': key } }),
  adminCreateSchoolVisitQris: (key, formData) =>
    request('/admin/school-visit-qris', { method: 'POST', body: formData, headers: { 'x-admin-key': key } }),
  adminUpdateSchoolVisitQris: (key, code, formData) =>
    request(`/admin/school-visit-qris/${encodeURIComponent(code)}`, { method: 'PUT', body: formData, headers: { 'x-admin-key': key } }),
  adminDeleteSchoolVisitQris: (key, code) =>
    request(`/admin/school-visit-qris/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminInvoiceSignature: (key) =>
    request('/admin/school-visit-invoice-signature', { headers: { 'x-admin-key': key } }),
  adminUpdateInvoiceSignature: (key, payload) =>
    request('/admin/school-visit-invoice-signature', { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminUploadInvoiceSignature: (key, formData) =>
    request('/admin/school-visit-invoice-signature/image', { method: 'POST', body: formData, headers: { 'x-admin-key': key } }),
  adminDeleteInvoiceSignature: (key) =>
    request('/admin/school-visit-invoice-signature/image', { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminLetterSignature: (key) =>
    request('/admin/visit-letter-signature', { headers: { 'x-admin-key': key } }),
  adminUpdateLetterSignature: (key, payload) =>
    request('/admin/visit-letter-signature', { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminUploadLetterSignature: (key, formData) =>
    request('/admin/visit-letter-signature/image', { method: 'POST', body: formData, headers: { 'x-admin-key': key } }),
  adminDeleteLetterSignature: (key) =>
    request('/admin/visit-letter-signature/image', { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminSchoolVisitStarScale: (key) =>
    request('/admin/school-visit-star-scale', { headers: { 'x-admin-key': key } }),
  adminUpdateSchoolVisitStarScale: (key, levels) =>
    request('/admin/school-visit-star-scale', { method: 'PUT', body: { levels }, headers: { 'x-admin-key': key } }),
  adminUpdateSchoolVisitSchedule: (key, payload) =>
    request('/admin/school-visit-schedule', { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),

  // --- Kidversa School Visit ----------------------------------------------
  schoolVisitCatalog: (signal) => request('/school-visit', { signal }),
  schoolVisitSession: (signal) => request('/school-visit/session', { signal }),
  schoolVisitCreateRequest: (payload) => request('/school-visit/requests', { method: 'POST', body: payload }),
  schoolVisitCreateBooking: (payload) => request('/school-visit/bookings', { method: 'POST', body: payload }),
  schoolVisitSendWhatsApp: (code) => request(`/school-visit/requests/${encodeURIComponent(code)}/whatsapp`, { method: 'POST', body: {} }),
  adminSendSchoolVisitWhatsApp: (key, id) => request(`/admin/school-visits/${id}/whatsapp`, { method: 'POST', body: {}, headers: { 'x-admin-key': key } }),
  // Excel data anak / peserta School Visit (ekspor & impor).
  schoolVisitExcelExport: async (mode, rows) => {
    const response = await fetch(`${BASE}/school-visit/excel/export`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, rows }),
    });
    if (!response.ok) throw new ApiError(`Gagal membuat Excel (HTTP ${response.status}).`, response.status, 'EXPORT_FAILED');
    const disposition = response.headers.get('content-disposition') || '';
    const match = /filename="?([^"]+)"?/.exec(disposition);
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = match ? match[1] : 'Data-School-Visit.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  schoolVisitExcelImport: (file, mode) => {
    const form = new FormData();
    form.append('file', file);
    form.append('mode', mode);
    return request('/school-visit/excel/import', { method: 'POST', body: form });
  },
  schoolVisitConfirmPayment: (code, payload) =>
    request(`/school-visit/requests/${encodeURIComponent(code)}/confirm`, { method: 'POST', body: payload }),
  schoolVisitTrack: (code, signal) => request(`/school-visit/requests/${encodeURIComponent(code)}`, { signal }),
  // PDF invoice: pakai token acak bila ada (aman dibuka dari mana saja), kode pesanan hanya untuk pemilik yang login.
  schoolVisitInvoicePdfUrl: (code, token = '') => (token
    ? `${BASE}/school-visit/invoice/${encodeURIComponent(token)}/pdf`
    : `${BASE}/school-visit/requests/${encodeURIComponent(code)}/invoice.pdf`),
  schoolVisitInvoiceTokenPdfUrl: (token) => `${BASE}/school-visit/invoice/${encodeURIComponent(token)}/pdf`,
  schoolVisitInvoiceByToken: (token, signal) => request(`/school-visit/invoice/${encodeURIComponent(token)}`, { signal }),
  // Pelatihan & penempatan Fasilitator per Wisata -> Program (akun guru).
  teacherTraining: (trainingIdOrSignal = null, maybeSignal = undefined) => {
    const isSignal = trainingIdOrSignal && typeof trainingIdOrSignal === 'object' && 'aborted' in trainingIdOrSignal;
    const tid = isSignal ? null : trainingIdOrSignal;
    const signal = isSignal ? trainingIdOrSignal : maybeSignal;
    return request(`/teacher-training${tid ? `?trainingId=${encodeURIComponent(tid)}` : ''}`, { signal });
  },
  teacherTrainingEnroll: (payload = {}) => request('/teacher-training/enroll', { method: 'POST', body: payload }),
  teacherTrainingRenew: (payload) => request('/teacher-training/renew', { method: 'POST', body: payload }),
  teacherTrainingPreferences: (payload) => request('/teacher-training/preferences', { method: 'PUT', body: payload }),
  teacherTrainingPayment: (payload) => request('/teacher-training/payment', { method: 'POST', body: payload }),
  teacherTrainingCompleteModule: (moduleId, payload = {}) =>
    request(`/teacher-training/modules/${moduleId}/complete`, { method: 'POST', body: payload }),
  facilitatorCalls: (signal) => request('/teacher-training/facilitator/calls', { signal }),
  facilitatorRespondCall: (callId, payload) =>
    request(`/teacher-training/facilitator/calls/${callId}/respond`, { method: 'POST', body: payload }),
  facilitatorBaps: (signal) => request('/teacher-training/facilitator/bap', { signal }),
  facilitatorMap: (signal) => request('/teacher-training/facilitator/map', { signal }),
  facilitatorHome: (signal) => request('/teacher-training/facilitator/home', { signal }),
  facilitatorTeamJoin: (sourceType, sourceId) =>
    request('/teacher-training/facilitator/team-join', { method: 'POST', body: { source_type: sourceType, source_id: sourceId } }),
  facilitatorAssessList: (signal) => request('/teacher-training/facilitator/assess', { signal }),
  facilitatorAssessSession: (type, id, signal) =>
    request(`/teacher-training/facilitator/assess/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, { signal }),
  facilitatorAssessPost: (type, id, indicatorId) =>
    request(`/teacher-training/facilitator/assess/${encodeURIComponent(type)}/${encodeURIComponent(id)}/post`, { method: 'PUT', body: { indicator_id: indicatorId } }),
  facilitatorBooth: (type, id) =>
    request(`/teacher-training/facilitator/assess/${encodeURIComponent(type)}/${encodeURIComponent(id)}/booth`, { method: 'POST', body: { webUrl: window.location.origin } }),
  facilitatorAssessRate: (type, id, payload) =>
    request(`/teacher-training/facilitator/assess/${encodeURIComponent(type)}/${encodeURIComponent(id)}/rate`, { method: 'PUT', body: payload }),
  facilitatorPulse: (signal) => request('/teacher-training/facilitator/pulse', { signal }),
  facilitatorClaim: (sourceType, sourceId) =>
    request('/teacher-training/facilitator/claim', { method: 'POST', body: { source_type: sourceType, source_id: sourceId } }),
  facilitatorSetPrefs: (payload) => request('/teacher-training/facilitator/prefs', { method: 'PUT', body: payload }),
  teacherTrainingRedeemCode: (payload) => request('/teacher-training/redeem-code', { method: 'POST', body: payload }),
  // Fasilitator bersertifikat & honor bulanan (BAP = Berita Acara Pembayaran)
  adminFacilitators: (key, signal) => request('/admin/facilitators', { signal, headers: { 'x-admin-key': key } }),
  adminFacilitatorHonor: (key, period, signal) => request(`/admin/facilitator-honor?period=${encodeURIComponent(period || '')}`, { signal, headers: { 'x-admin-key': key } }),
  adminFacilitatorHonorRates: (key, rates) => request('/admin/facilitator-honor/rates', { method: 'PUT', body: rates, headers: { 'x-admin-key': key } }),
  adminFacilitatorHonorAction: (key, teacherId, action, payload) =>
    request(`/admin/facilitator-honor/${teacherId}/${action}`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminFacilitatorBapPdf: (key, teacherId, period) =>
    downloadPdf(`/admin/facilitator-honor/${teacherId}/bap.pdf?period=${encodeURIComponent(period)}`, { 'x-admin-key': key }, 'BAP-Honor.pdf'),
  facilitatorHonor: (signal) => request('/teacher-training/facilitator/honor', { signal }),
  facilitatorBapPdf: (period) => downloadPdf(`/teacher-training/facilitator/honor/${encodeURIComponent(period)}/bap.pdf`, {}, 'BAP-Honor.pdf'),
  adminFacilitatorPlot: (key, signal) => request('/admin/facilitator-plot', { signal, headers: { 'x-admin-key': key } }),
  adminFacilitatorAssign: (key, payload) =>
    request('/admin/facilitator-plot/assign', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminFacilitatorUnassign: (key, payload) =>
    request('/admin/facilitator-plot/unassign', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminFacilitatorLimits: (key) => request('/admin/facilitator-limits', { headers: { 'x-admin-key': key } }),
  adminSaveFacilitatorLimit: (key, id, payload) =>
    request(`/admin/facilitator-limits/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminFacilitatorCodes: (key, signal) => request('/admin/facilitator-codes', { signal, headers: { 'x-admin-key': key } }),
  adminCreateFacilitatorCode: (key, payload) =>
    request('/admin/facilitator-codes', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateFacilitatorCode: (key, id, payload) =>
    request(`/admin/facilitator-codes/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteFacilitatorCode: (key, id) =>
    request(`/admin/facilitator-codes/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  educationTopics: (province = '', signal) =>
    request(`/public/education-topics${province ? `?province=${encodeURIComponent(province)}` : ''}`, { signal }),

  // Guru yang ditugaskan Admin memandu & menilai kunjungan.
  schoolVisitAssignments: (signal) => request('/school-visit/assignments', { signal }),
  schoolVisitAssignmentDetail: (id, signal) => request(`/school-visit/assignments/${id}`, { signal }),
  schoolVisitSaveAssessment: (id, payload) =>
    request(`/school-visit/assignments/${id}/assessment`, { method: 'POST', body: payload }),
  schoolVisitDeletePhoto: (id, photoId) =>
    request(`/school-visit/assignments/${id}/photos/${photoId}`, { method: 'DELETE' }),
  // Foto School Visit: url dari server berawalan /api/v1, diarahkan ke BASE.
  schoolVisitPhotoUrl: (url) => (url ? `${BASE}${String(url).replace(/^\/api\/v1/, '')}` : ''),
  schoolVisitSaveChildStars: (id, childId, entries) =>
    request(`/school-visit/assignments/${id}/child-stars`, { method: 'POST', body: { child_id: childId, entries } }),
  // E-Rapor School Visit (guru kelas / kepala sekolah; memakai cookie sesi).
  schoolVisitErapor: (signal) => request('/school-visit/erapor', { signal }),
  schoolVisitEraporChild: (visitId, childId) => request(`/school-visit/erapor/${visitId}/children/${childId}`),
  schoolVisitEraporPdfUrl: (visitId, childId) => `${BASE}/school-visit/erapor/${visitId}/children/${childId}/pdf`,
  schoolVisitEraporZipUrl: ({ visit = null, kelas = null } = {}) => {
    const q = new URLSearchParams();
    if (visit) q.set('visit', visit);
    if (kelas) q.set('kelas', kelas);
    const qs = q.toString();
    return `${BASE}/school-visit/erapor/zip${qs ? `?${qs}` : ''}`;
  },
  // E-Rapor untuk orang tua (header kode akses).
  parentSchoolVisitErapor: (auth, visitId) => request(`/parent/school-visit-erapor/${visitId}`, { headers: auth }),
  parentSchoolVisitEraporPdf: async (auth, visitId) => {
    const response = await fetch(`${BASE}/parent/school-visit-erapor/${visitId}/pdf`, { headers: auth || {}, credentials: 'include' });
    if (!response.ok) {
      let message = `Unduhan gagal (HTTP ${response.status}).`;
      try { const body = await response.json(); if (body && body.message) message = body.message; } catch (err) { /* bukan JSON */ }
      throw new Error(message);
    }
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    return { blob: await response.blob(), fileName: match ? match[1] : 'E-Rapor-School-Visit.pdf' };
  },
  // Rekomendasi tugas rumah (AI) untuk orang tua.
  parentHomework: (auth, visitId) => request(`/parent/school-visit-erapor/${visitId}/homework`, { headers: auth }),
  parentHomeworkCreate: (auth, visitId) => request(`/parent/school-visit-erapor/${visitId}/homework`, { method: 'POST', headers: auth }),
  parentHomeworkPdf: async (auth, visitId) => {
    const response = await fetch(`${BASE}/parent/school-visit-erapor/${visitId}/homework/pdf`, { headers: auth || {}, credentials: 'include' });
    if (!response.ok) {
      let message = `Unduhan gagal (HTTP ${response.status}).`;
      try { const body = await response.json(); if (body && body.message) message = body.message; } catch (err) { /* bukan JSON */ }
      throw new Error(message);
    }
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    return { blob: await response.blob(), fileName: match ? match[1] : 'Tugas-Rumah.pdf' };
  },
  schoolVisitIndicatorBadgeUrl: (id, cacheKey = '') =>
    `${BASE}/school-visit/indicators/${id}/badge${cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : ''}`,

  // --- guru: member eksklusif (Silver/Gold/Platinum), E-Book & Merchandise -
  teacherMemberOverview: (signal) => request('/teacher-member/overview', { signal }),
  teacherMemberCheckout: (payload) => request('/teacher-member/checkout', { method: 'POST', body: payload }),
  teacherMemberConfirmTx: (id, payload) =>
    request(`/teacher-member/transactions/${id}/confirm`, { method: 'POST', body: payload }),
  teacherMemberCancelTx: (id) =>
    request(`/teacher-member/transactions/${id}/cancel`, { method: 'POST', body: {} }),
  teacherMemberCreateMerchOrder: (payload) =>
    request('/teacher-member/merchandise/orders', { method: 'POST', body: payload }),
  teacherMemberConfirmMerchOrder: (id, payload) =>
    request(`/teacher-member/merchandise/orders/${id}/confirm`, { method: 'POST', body: payload }),
  teacherMemberCancelMerchOrder: (id) =>
    request(`/teacher-member/merchandise/orders/${id}/cancel`, { method: 'POST', body: {} }),

  // --- guru & semua role: toko resmi admin kidversa -----------------------
  storeAddons: (context, signal) =>
    request(`/store/addons?context=${encodeURIComponent(context)}`, { signal, headers: parentHeaders() }),
  storeEndSession: () => request('/store/session/end', { method: 'POST', body: {} }),
  storeCatalog: (signal) => request('/store/catalog', { signal, headers: parentHeaders() }),
  storeCreateOrder: (payload) => request('/store/orders', { method: 'POST', body: payload, headers: parentHeaders() }),
  storeConfirmOrder: (id, payload) =>
    request(`/store/orders/${id}/confirm`, { method: 'POST', body: payload, headers: parentHeaders() }),
  storeCancelOrder: (id) =>
    request(`/store/orders/${id}/cancel`, { method: 'POST', headers: parentHeaders() }),
  storeTrackOrder: (orderNumber, signal) =>
    request(`/store/orders/track?order_number=${encodeURIComponent(orderNumber)}`, { signal, headers: parentHeaders() }),

  // --- admin: member eksklusif guru, E-Book Google Books & Merchandise ----
  adminTeacherMemberOverview: (key, signal) =>
    request('/admin/teacher-member/overview', { signal, headers: { 'x-admin-key': key } }),
  adminTeacherMemberUpdateConfig: (key, payload) =>
    request('/admin/teacher-member/config', { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberUpdatePlan: (key, id, payload) =>
    request(`/admin/teacher-member/plans/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberCreateEbook: (key, payload) =>
    request('/admin/teacher-member/ebooks', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberUpdateEbook: (key, id, payload) =>
    request(`/admin/teacher-member/ebooks/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberDeleteEbook: (key, id) =>
    request(`/admin/teacher-member/ebooks/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminTeacherMemberCreateWebinar: (key, payload) =>
    request('/admin/teacher-member/webinars', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberUpdateWebinar: (key, id, payload) =>
    request(`/admin/teacher-member/webinars/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberDeleteWebinar: (key, id) =>
    request(`/admin/teacher-member/webinars/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminTeacherMemberCreateMerchandise: (key, payload) =>
    request('/admin/teacher-member/merchandise', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberUpdateMerchandise: (key, id, payload) =>
    request(`/admin/teacher-member/merchandise/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberDeleteMerchandise: (key, id) =>
    request(`/admin/teacher-member/merchandise/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminTeacherMemberVerifyTx: (key, id) =>
    request(`/admin/teacher-member/transactions/${id}/verify`, { method: 'POST', body: {}, headers: { 'x-admin-key': key } }),
  adminTeacherMemberRejectTx: (key, id, payload = {}) =>
    request(`/admin/teacher-member/transactions/${id}/reject`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberVerifyOrder: (key, id, payload = {}) =>
    request(`/admin/teacher-member/orders/${id}/verify`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberRejectOrder: (key, id, payload = {}) =>
    request(`/admin/teacher-member/orders/${id}/reject`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTeacherMemberGrantTier: (key, teacherId, payload) =>
    request(`/admin/teacher-member/teachers/${teacherId}/grant`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),

  // --- guru: kunjungan ----------------------------------------------------
  // --- orang tua ----------------------------------------------------------
  // Akun orang tua.
  parentMe: (signal) => request('/parent/account/me', { signal }),
  parentRegister: (payload) => request('/parent/account/register', { method: 'POST', body: payload }),
  parentLogin: (payload) => request('/parent/account/login', { method: 'POST', body: payload }),
  parentLogout: () => request('/parent/account/logout', { method: 'POST', body: {} }),
  parentUpdateProfile: (payload) => request('/parent/account/profile', { method: 'PUT', body: payload }),
  parentChangePassword: (payload) => request('/parent/account/password', { method: 'PUT', body: payload }),
  parentPreviewChild: (code) => request('/parent/account/children/preview', { method: 'POST', body: { code } }),
  parentLinkChild: (code, relation = '') =>
    request('/parent/account/children', { method: 'POST', body: { code, relation } }),
  parentUnlinkChild: (childId) => request(`/parent/account/children/${childId}`, { method: 'DELETE' }),
  // Orang tua mengisi data anak sendiri -> Eduventure Journey Digital + kode akses otomatis.
  parentRegisterChild: (payload) => request('/parent/account/children/register', { method: 'POST', body: payload }),
  parentUpdateChildSchool: (childId, payload) =>
    request(`/parent/account/children/${childId}/school`, { method: 'PUT', body: payload }),

  // Belanja & data anak. `auth` = header identitas anak dari parentAuthHeaders()
  // (kode akses atau anak tertaut di akun), tidak pernah ditaruh di URL.
  parentShopVenues: (auth, signal) => request('/parent/shop/venues', { signal, headers: auth }),
  parentShopActivities: (auth, signal) => request('/parent/shop/activities', { signal, headers: auth }),
  parentPassport: (auth, signal) => request('/parent/passport', { signal, headers: auth }),
  parentPassportReset: (auth) => request('/parent/passport/reset', { method: 'POST', body: {}, headers: auth }),
  parentPassportPhoto: (auth, photo) => request('/parent/passport/photo', { method: 'PUT', body: { photo }, headers: auth }),
  parentPassportPhotoDelete: (auth) => request('/parent/passport/photo', { method: 'DELETE', headers: auth }),
  parentFamilyPassports: (signal) => request('/parent/account/passports', { signal }),
  publicPassport: (token, signal) => request(`/public/passport/${encodeURIComponent(token)}`, { signal }),
  parentShopOrders: (auth, signal) => request('/parent/shop/orders', { signal, headers: auth }),
  parentShopCreateOrder: (auth, payload) =>
    request('/parent/shop/orders', { method: 'POST', body: payload, headers: auth }),
  parentShopSubmitProof: (auth, orderCode, payload) =>
    request(`/parent/shop/orders/${encodeURIComponent(orderCode)}/proof`, { method: 'POST', body: payload, headers: auth }),
  parentShopCancel: (auth, orderCode) =>
    request(`/parent/shop/orders/${encodeURIComponent(orderCode)}/cancel`, { method: 'POST', body: {}, headers: auth }),

  // --- Publik tanpa login: wilayah & peta wisata --------------------------
  regionProvinces: (signal) => request('/regions/provinces', { signal }),
  regionSearch: ({ q = '', province = '', limit = 30 } = {}, signal) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (province) params.set('province', province);
    params.set('limit', String(limit));
    return request(`/regions?${params.toString()}`, { signal });
  },
  publicMemberPlans: (signal) => request('/public/member-plans', { signal }),
  publicVenues: ({ province = '', city = '', q = '' } = {}, signal) => {
    const params = new URLSearchParams();
    if (province) params.set('province', province);
    if (city) params.set('city', city);
    if (q) params.set('q', q);
    const qs = params.toString();
    return request(`/public/venues${qs ? `?${qs}` : ''}`, { signal });
  },
  publicVenue: (code, signal) => request(`/public/venues/${encodeURIComponent(code)}`, { signal }),
  schoolVisitInfo: (signal) => request('/school-visit', { signal }),

  // --- Tambahan redesain --------------------------------------------------
  venueUpdateMap: (payload) => request('/venue/profile/map', { method: 'PUT', body: payload }),
  schoolVisitAddChild: (payload) => request('/school-visit/children', { method: 'POST', body: payload }),

  // --- Kidversa School Eduventure Management --------------------------------
  // Pengelola wisata: jasa manajemen & mode pengelolaan.
  venueManagementService: (signal) => request('/venue/management-service', { signal }),
  venueManagementOrder: (payload) => request('/venue/management-service/order', { method: 'POST', body: payload }),
  venueManagementConfirm: (payload) => request('/venue/management-service/confirm', { method: 'POST', body: payload }),
  venueManagementCancel: (id) => request(`/venue/management-service/orders/${id}/cancel`, { method: 'POST', body: {} }),
  venueManagementMode: (mode) => request('/venue/management-service/mode', { method: 'PUT', body: { mode } }),
  venueManagementRedeem: (code) => request('/venue/management-service/redeem', { method: 'POST', body: { code } }),
  // Guru.
  // Kepala sekolah.
  headmasterManagementEngagements: (signal) => request('/headmaster/eduventure/engagements', { signal }),
  headmasterManagementRespond: (id, payload) =>
    request(`/headmaster/eduventure/engagements/${id}/respond`, { method: 'POST', body: payload }),
  // Admin Manajemen Kunjungan.
  adminManagementOverview: (key, signal) =>
    request('/admin/eduventure/management', { signal, headers: { 'x-admin-key': key } }),
  adminManagementCreatePlan: (key, payload) =>
    request('/admin/eduventure/management/plans', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementUpdatePlan: (key, id, payload) =>
    request(`/admin/eduventure/management/plans/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementDeletePlan: (key, id) =>
    request(`/admin/eduventure/management/plans/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminManagementCreateVoucher: (key, payload) =>
    request('/admin/eduventure/management/vouchers', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementUpdateVoucher: (key, id, payload) =>
    request(`/admin/eduventure/management/vouchers/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementDeleteVoucher: (key, id) =>
    request(`/admin/eduventure/management/vouchers/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminManagementOrderAction: (key, id, action, payload = {}) =>
    request(`/admin/eduventure/management/orders/${id}/${action}`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  // ---------------------------------------------------- Tiket wisata User / Keluarga
  ticketCatalog: (venueCode, buyerOrSignal, maybeSignal) => {
    const buyer = typeof buyerOrSignal === 'string' ? buyerOrSignal : '';
    const signal = typeof buyerOrSignal === 'string' ? maybeSignal : buyerOrSignal;
    return request(`/tickets/catalog/${encodeURIComponent(venueCode)}${buyer ? `?buyer=${encodeURIComponent(buyer)}` : ''}`, { signal });
  },
  ticketTemplate: (venueCode = '') =>
    downloadFile(`/tickets/template.xlsx${venueCode ? `?venue=${encodeURIComponent(venueCode)}` : ''}`, 'Template-Peserta-Tiket-Kidversa.xlsx'),
  ticketParseParticipants: (file, venueCode = '') => {
    const form = new FormData();
    form.append('file', file);
    if (venueCode) form.append('venueCode', venueCode);
    return request(`/tickets/participants/parse${venueCode ? `?venue=${encodeURIComponent(venueCode)}` : ''}`, { method: 'POST', body: form });
  },
  ticketLetterUrl: (code) => `${BASE}/tickets/${encodeURIComponent(code)}/letter`,
  ticketLetterSigner: (code) => request(`/tickets/${encodeURIComponent(code)}/letter-signer`),
  saveTicketLetterSigner: (code, payload) =>
    request(`/tickets/${encodeURIComponent(code)}/letter-signer`, { method: 'PUT', body: payload }),
  deleteTicketLetterSigner: (code) =>
    request(`/tickets/${encodeURIComponent(code)}/letter-signer`, { method: 'DELETE' }),
  venueTicketLetterUrl: (id) => `${BASE}/venue/tickets/${id}/letter`,
  ticketExportParticipantsCsv: (code) =>
    downloadFile(`/tickets/${encodeURIComponent(code)}/participants.csv`, `Peserta-${code}.csv`),
  ticketCreate: (payload) => request('/tickets', { method: 'POST', body: payload }),
  myTickets: (signal) => request('/tickets', { signal }),
  ticketDetail: (code, signal) => request(`/tickets/${encodeURIComponent(code)}`, { signal }),
  ticketUpdateParticipants: (code, participants) =>
    request(`/tickets/${encodeURIComponent(code)}/participants`, { method: 'PUT', body: { participants } }),
  ticketRequestApproval: (code) => request(`/tickets/${encodeURIComponent(code)}/request-approval`, { method: 'POST', body: {} }),
  venueRequests: (signal) => request('/venue/requests', { signal }),
  venueDecideRequest: (id, approve, reason = '') => request(`/venue/requests/${id}/decision`, { method: 'POST', body: { approve, reason } }),
  adminWhatsapp: (key) => request('/admin/whatsapp-admin', { headers: { 'x-admin-key': key } }),
  adminSaveWhatsapp: (key, phone) => request('/admin/whatsapp-admin', { method: 'PUT', headers: { 'x-admin-key': key }, body: { phone } }),
  ticketSubmitProof: (code, payload) => request(`/tickets/${encodeURIComponent(code)}/proof`, { method: 'POST', body: payload }),
  ticketCancel: (code) => request(`/tickets/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: {} }),
  ticketDeletePhoto: (code, photoId) =>
    request(`/tickets/${encodeURIComponent(code)}/photos/${photoId}`, { method: 'DELETE' }),
  myEtickets: (code, signal) => request(`/tickets/${encodeURIComponent(code)}/etickets`, { signal }),
  publicEticket: (token, signal) => request(`/public/e-ticket/${encodeURIComponent(token)}`, { signal }),
  // Eduventure Journey Digital (akun User & publik dari QR e-tiket).
  myJourney: (holder, signal) => request(`/tickets/journey${holder ? `?holder=${encodeURIComponent(holder)}` : ''}`, { signal }),
  verifyJourney: (hash, signal) => request(`/public/journey-verify/${encodeURIComponent(hash)}`, { signal }),
  publicJourney: (token, signal) => request(`/public/journey/${encodeURIComponent(token)}`, { signal }),
  venueScanEticket: (payload) => request('/venue/tickets/scan', { method: 'POST', body: payload }),
  venueScanOfficers: (signal) => request('/venue/scan-officers', { signal }),
  venuePayouts: (from, to) => request(`/venue/payouts?${new URLSearchParams({ from: from || '', to: to || '' })}`),
  adminVenuePayoutOverview: (key) => request('/admin/venue-payouts', { headers: { 'x-admin-key': key } }),
  adminVenuePayouts: (key, venueId, from, to) => request(`/admin/venues/${venueId}/payouts?${new URLSearchParams({ from: from || '', to: to || '' })}`, { headers: { 'x-admin-key': key } }),
  adminCreateVenuePayout: (key, venueId, payload) => request(`/admin/venues/${venueId}/payouts`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteVenuePayout: (key, id) => request(`/admin/venue-payouts/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminSaveVenuePayoutSettings: (key, venueId, payload) => request(`/admin/venues/${venueId}/payout-settings`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminCreateVenue: (key, payload) => request('/admin/venues', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteVenue: (key, venueId) => request(`/admin/venues/${venueId}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  adminVenueAccounts: (key, venueId) => request(`/admin/venues/${venueId}/accounts`, { headers: { 'x-admin-key': key } }),
  adminCreateVenueAccount: (key, venueId, payload) => request(`/admin/venues/${venueId}/accounts`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminUpdateVenueAccount: (key, venueId, id, payload) => request(`/admin/venues/${venueId}/accounts/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminDeleteVenueAccount: (key, venueId, id) => request(`/admin/venues/${venueId}/accounts/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
  venueAddScanOfficer: (email) => request('/venue/scan-officers', { method: 'POST', body: { email } }),
  venueRemoveScanOfficer: (id) => request(`/venue/scan-officers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  venueTickets: (signal) => request('/venue/tickets', { signal }),
  venueTicketTypes: (signal) => request('/venue/ticket-types', { signal }),
  venueCreateTicketType: (payload) => request('/venue/ticket-types', { method: 'POST', body: payload }),
  venueUpdateTicketType: (id, payload) => request(`/venue/ticket-types/${id}`, { method: 'PUT', body: payload }),
  venueDeleteTicketType: (id) => request(`/venue/ticket-types/${id}`, { method: 'DELETE' }),
  venueTicketAction: (id, payload) => request(`/venue/tickets/${id}/action`, { method: 'POST', body: payload }),
  adminTickets: (key, status = '', signal) =>
    request(`/admin/tickets${status ? `?status=${encodeURIComponent(status)}` : ''}`, { signal, headers: { 'x-admin-key': key } }),
  adminTicketAction: (key, id, payload) =>
    request(`/admin/tickets/${id}/action`, { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminTicketNotifyVenue: (key, id, mode = 'send') =>
    request(`/admin/tickets/${id}/notify-venue`, { method: 'POST', body: { mode }, headers: { 'x-admin-key': key } }),
  adminTicketLetter: (key, id, code) =>
    downloadFile(`/admin/tickets/${id}/letter`, `Surat-Kunjungan-${code || id}.pdf`, { 'x-admin-key': key }),

  adminManagementSchools: (key, signal) => request('/admin/eduventure/schools', { signal, headers: { 'x-admin-key': key } }),
  adminManagementCreateEngagement: (key, payload) =>
    request('/admin/eduventure/engagements', { method: 'POST', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementUpdateEngagement: (key, id, payload) =>
    request(`/admin/eduventure/engagements/${id}`, { method: 'PUT', body: payload, headers: { 'x-admin-key': key } }),
  adminManagementDeleteEngagement: (key, id) =>
    request(`/admin/eduventure/engagements/${id}`, { method: 'DELETE', headers: { 'x-admin-key': key } }),
};

export { ApiError, downloadFile };
export default api;
