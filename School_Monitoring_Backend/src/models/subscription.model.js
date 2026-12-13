const crypto = require('crypto');
const { getDatabase } = require('./database');
const schoolModel = require('./school.model');

/**
 * SubscriptionModel - Paket berlangganan sekolah (Free vs Pro), hak akses fitur
 * dinamis per paket (Deteksi AI, Rapot Perilaku, Narasi AI, Portal Orang Tua,
 * Excel, Kunjungan Wisata, School Visit), ketentuan resmi invoice, dan transaksi.
 */

const FEATURE_CATALOG = [
  {
    key: 'deteksiPerilaku',
    label: 'Deteksi Perilaku Kelas AI (Kamera & CCTV)',
    description: 'Analisis keterlibatan belajar dan deteksi perilaku siswa real-time melalui kamera perangkat atau CCTV sekolah.',
    group: 'Fitur Pro',
  },
  {
    key: 'rapotPerilaku',
    label: 'Ceklis Harian & Rapot Perilaku Anak',
    description: 'Pencatatan sikap 5 dimensi harian, grafik radar, tren perkembangan mingguan, serta cetak rapot A4.',
    group: 'Fitur Pro',
  },
  {
    key: 'aiNarasi',
    label: 'AI Rapot Perilaku Anak',
    description: 'Penyusunan ringkasan dan rekomendasi perkembangan perilaku anak (5 dimensi sikap) otomatis berbasis AI — khusus untuk analisis perilaku siswa.',
    group: 'Fitur Pro',
  },
  {
    key: 'parentPortal',
    label: 'Portal Orang Tua & Kode Akses Siswa',
    description: 'Akses orang tua untuk memantau rapot perilaku dan narasi perkembangan putra/putrinya via kode siswa.',
    group: 'Fitur Pro',
  },
  {
    key: 'excelDataAnak',
    label: 'Impor & Ekspor Excel Data Anak',
    description: 'Unggah massal siswa menggunakan template Excel dan ekspor laporan daftar anak per kelas.',
    group: 'Layanan Sekolah',
  },
  {
    key: 'kunjunganWisata',
    label: 'Kunjungan Wisata Edukasi & Surat PDF',
    description: 'Pemilihan destinasi eduwisata, pengajuan jadwal kunjungan, serta pembuatan surat permohonan PDF resmi.',
    group: 'Layanan Sekolah',
  },
  {
    key: 'schoolVisit',
    label: 'Program Kidversa School Visit',
    description: 'Katalog program kunjungan tim Kidversa ke sekolah beserta invoice & pelacakan penilaian misi.',
    group: 'Layanan Sekolah',
  },
];

const DEFAULT_FREE_FEATURES = {
  deteksiPerilaku: false,
  rapotPerilaku: false,
  aiNarasi: false,
  parentPortal: false,
  excelDataAnak: true,
  kunjunganWisata: true,
  schoolVisit: true,
};

const DEFAULT_PRO_FEATURES = {
  deteksiPerilaku: true,
  rapotPerilaku: true,
  aiNarasi: true,
  parentPortal: true,
  excelDataAnak: true,
  kunjunganWisata: true,
  schoolVisit: true,
};

function normalizeFeatureKeys(raw, tier = 'pro') {
  const base = tier === 'free' ? DEFAULT_FREE_FEATURES : DEFAULT_PRO_FEATURES;
  let parsed = raw;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw); } catch (err) { parsed = null; }
  }
  const src = parsed && typeof parsed === 'object' ? parsed : {};
  const result = {};
  for (const item of FEATURE_CATALOG) {
    result[item.key] = src[item.key] !== undefined ? Boolean(src[item.key]) : Boolean(base[item.key]);
  }
  return result;
}

const DEFAULT_PLANS = [
  {
    code: 'free',
    name: 'Paket Free (Gratis)',
    tier: 'free',
    durationMonths: 0,
    basePrice: 0,
    discountAmount: 0,
    price: 0,
    badge: 'Aktif Otomatis',
    recommended: false,
    description: 'Akses dasar untuk administrasi kunjungan wisata edukasi, daftar siswa, dan Kidversa School Visit.',
    features: [
      'Dashboard sekolah dan pembuatan akun login guru',
      'Pengajuan kunjungan wisata edukasi dan surat otomatis',
      'Katalog dan pengajuan program Kidversa School Visit',
      'Manajemen daftar siswa & impor/ekspor Excel',
    ],
    lockedFeatures: [
      'Deteksi Perilaku Kelas AI (Kamera & CCTV)',
      'Ceklis Harian & Rapot Perilaku Anak (5 Dimensi)',
      'AI Rapot Perilaku Anak & Portal Akses Orang Tua',
    ],
    featureKeys: { ...DEFAULT_FREE_FEATURES },
    sopTerms: 'Otomatis aktif setelah sekolah mendaftar. Dapat ditingkatkan ke Paket Pro kapan saja.',
    orderNum: 0,
    active: true,
  },
  {
    code: 'pro_monthly',
    name: 'Paket Pro Bulanan',
    tier: 'pro',
    durationMonths: 1,
    basePrice: 299000,
    discountAmount: 0,
    price: 299000,
    badge: 'Fleksibel',
    recommended: false,
    description: 'Akses penuh seluruh fitur monitoring perilaku siswa, AI Rapot Perilaku Anak, dan deteksi kelas selama 1 bulan.',
    features: [
      'Semua layanan dasar Paket Free',
      'Deteksi Perilaku Kelas AI real-time via Kamera & CCTV',
      'Ceklis Harian & Rapot Perilaku Anak 5 Dimensi lengkap dengan Radar & PDF',
      'AI Rapot Perilaku Anak (khusus perilaku) & Portal Akses Orang Tua',
    ],
    lockedFeatures: [],
    featureKeys: { ...DEFAULT_PRO_FEATURES },
    sopTerms: 'Berlaku 1 bulan penuh untuk seluruh guru dan kelas di sekolah terhitung sejak pembayaran terverifikasi lunas.',
    orderNum: 1,
    active: true,
  },
  {
    code: 'pro_semester',
    name: 'Paket Pro Semester (6 Bulan)',
    tier: 'pro',
    durationMonths: 6,
    basePrice: 1794000,
    discountAmount: 304000,
    price: 1490000,
    badge: 'Hemat 17%',
    recommended: false,
    description: 'Perlindungan dan pemantauan karakter siswa lengkap untuk satu semester akademik.',
    features: [
      'Semua fitur Deteksi Perilaku, AI Rapot Perilaku Anak & Portal Orang Tua',
      'Masa aktif penuh 6 bulan (1 semester)',
      'Multi-guru dan multi-kelas tanpa batasan siswa',
      'Ekspor laporan Excel & cetak AI Rapot Perilaku Anak A4',
    ],
    lockedFeatures: [],
    featureKeys: { ...DEFAULT_PRO_FEATURES },
    sopTerms: 'Berlaku 6 bulan penuh sejak pembayaran terverifikasi lunas. Mendukung pertanggungjawaban dana sekolah / BOS.',
    orderNum: 2,
    active: true,
  },
  {
    code: 'pro_yearly',
    name: 'Paket Pro Tahunan (12 Bulan)',
    tier: 'pro',
    durationMonths: 12,
    basePrice: 3588000,
    discountAmount: 1098000,
    price: 2490000,
    badge: 'Paling Hemat',
    recommended: true,
    description: 'Solusi lengkap satu tahun ajaran untuk seluruh guru, siswa, dan orang tua.',
    features: [
      'Seluruh fitur Deteksi Perilaku, Ceklis 5 Dimensi, AI Rapot Perilaku Anak & Portal Orang Tua selama 12 bulan',
      'Hemat Rp 1.098.000 dibanding langganan bulanan',
      'Prioritas dukungan teknis & konfigurasi CCTV sekolah',
      'Penyimpanan riwayat sesi deteksi & AI Rapot Perilaku Anak sepanjang tahun ajaran',
    ],
    lockedFeatures: [],
    featureKeys: { ...DEFAULT_PRO_FEATURES },
    sopTerms: 'Berlaku satu tahun ajaran penuh (12 bulan) sejak pembayaran terverifikasi lunas beserta dukungan onboarding teknis.',
    orderNum: 3,
    active: true,
  },
];

const DEFAULT_PAYMENT_METHODS = [
  {
    code: 'VA_BCA',
    label: 'BCA Virtual Account',
    category: 'Virtual Account',
    adminFee: 2500,
    prefix: '88010',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka aplikasi BCA Mobile / myBCA atau ATM BCA terdekat.',
      'Pilih menu m-Transfer > BCA Virtual Account.',
      'Masukkan nomor Virtual Account yang tertera pada invoice.',
      'Pastikan nama merchant tertera "Kidversa EduVisit" dan nominal sesuai total tagihan.',
      'Simpan bukti transaksi lalu konfirmasi pada halaman invoice ini.',
    ],
  },
  {
    code: 'VA_MANDIRI',
    label: 'Mandiri Virtual Account',
    category: 'Virtual Account',
    adminFee: 2500,
    prefix: '89012',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka aplikasi Livin by Mandiri atau ATM Mandiri.',
      'Pilih menu Bayar > Buat Pembayaran Baru > Multipayment.',
      'Masukkan kode penyedia jasa atau nomor Virtual Account pada invoice.',
      'Periksa detail tagihan dan selesaikan transaksi dengan PIN Anda.',
    ],
  },
  {
    code: 'VA_BRI',
    label: 'BRI Virtual Account (BRIVA)',
    category: 'Virtual Account',
    adminFee: 2500,
    prefix: '77015',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka aplikasi BRImo atau ATM BRI.',
      'Pilih menu BRIVA > Pembayaran Baru.',
      'Masukkan nomor BRIVA yang tertera pada tagihan dan konfirmasi nominal.',
    ],
  },
  {
    code: 'VA_BNI',
    label: 'BNI Virtual Account',
    category: 'Virtual Account',
    adminFee: 2500,
    prefix: '98801',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka BNI Mobile Banking atau ATM BNI.',
      'Pilih menu Transfer > Virtual Account Billing.',
      'Masukkan nomor Virtual Account dan pastikan jumlah tagihan sesuai.',
    ],
  },
  {
    code: 'QRIS',
    label: 'QRIS Pembayaran Instan',
    category: 'QRIS',
    adminFee: 0,
    prefix: 'QRIS-KDV',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka aplikasi e-wallet atau mobile banking pendukung QRIS (BCA, Mandiri, BRI, GoPay, OVO, Dana).',
      'Pindai kode QRIS pada detail tagihan.',
      'Pastikan nominal pembayaran sama persis dengan Total Tagihan.',
      'Unggah tangkapan layar bukti berhasil pada formulir konfirmasi.',
    ],
  },
  {
    code: 'BANK_TRANSFER',
    label: 'Transfer Bank BJB (Rekening Resmi)',
    bankName: 'Bank BJB',
    accountNumber: '009812345001',
    branch: 'KC Utama Bandung',
    category: 'Transfer Bank',
    adminFee: 0,
    prefix: '009812345001',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Transfer melalui ATM, mobile banking, atau teller ke nomor rekening Bank BJB resmi di atas.',
      'Masukkan kode invoice atau nama Anda pada berita transfer.',
      'Unggah foto struk / screenshot bukti transfer serta isi form konfirmasi pembayaran.',
    ],
  },
  {
    code: 'BANK_BCA',
    label: 'Transfer Bank BCA (Rekening Resmi)',
    bankName: 'Bank BCA',
    accountNumber: '7750812345',
    branch: 'KCU Soekarno Hatta Bandung',
    category: 'Transfer Bank',
    adminFee: 0,
    prefix: '7750812345',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka BCA Mobile / myBCA atau ATM BCA, lalu pilih Transfer ke Rekening BCA.',
      'Masukkan nomor rekening BCA PT Kidversa Edukasi Nusantara dengan nominal pas.',
      'Isi data bank & nama pengirim serta unggah bukti transfer pada form konfirmasi.',
    ],
  },
  {
    code: 'BANK_MANDIRI',
    label: 'Transfer Bank Mandiri (Rekening Resmi)',
    bankName: 'Bank Mandiri',
    accountNumber: '1300024681359',
    branch: 'KC Bandung Asia Afrika',
    category: 'Transfer Bank',
    adminFee: 0,
    prefix: '1300024681359',
    accountHolder: 'PT Kidversa Edukasi Nusantara',
    active: true,
    instructions: [
      'Buka Livin by Mandiri atau ATM Mandiri, lalu pilih Transfer ke Rekening Mandiri.',
      'Masukkan nomor rekening Mandiri PT Kidversa Edukasi Nusantara.',
      'Simpan bukti transaksi dan isi form konfirmasi pembayaran.',
    ],
  },
];

const DEFAULT_SOP_CONFIG = {
  merchantName: 'PT Kidversa Edukasi Nusantara',
  merchantLegal: 'NPWP: 09.812.345.6-423.000 • Penyedia Resmi Platform Monitoring Sekolah',
  merchantAddress: 'Jl. Soekarno Hatta No. 450, Kota Bandung, Jawa Barat',
  supportWhatsapp: '0811-2233-4455',
  supportEmail: 'finance@kidversa.id',
  invoiceExpiryHours: 24,
  activationSla: 'Maksimal 1x24 jam kerja setelah bukti pembayaran dikonfirmasi.',
  taxNote: 'Harga paket sudah nett dan sah digunakan untuk dokumentasi keuangan sekolah / dana BOS (di luar biaya administrasi kanal VA bank apabila berlaku).',
  paymentSchemeNote: 'Pembayaran penuh (100%) per periode paket mengaktifkan seluruh hak fitur paket bagi akun kepala sekolah, guru, siswa, dan orang tua sekolah secara bersamaan.',
  autoDeleteProofOnVerify: true,
  sopSteps: [
    {
      step: '01',
      title: 'Batas Waktu & Nominal Pembayaran Resmi',
      detail: 'Pembayaran wajib dilakukan sesuai total tagihan pada invoice melalui rekening atau Virtual Account resmi yang tertera sebelum batas waktu jatuh tempo berakhir.',
    },
    {
      step: '02',
      title: 'Aktivasi Otomatis & Cakupan Layanan Sekolah',
      detail: 'Begitu pembayaran terverifikasi Lunas oleh bagian keuangan kami, seluruh fitur yang tercantum dalam paket pada invoice ini langsung terbuka bagi semua akun guru dan siswa di sekolah sepanjang masa aktif.',
    },
    {
      step: '03',
      title: 'Kerahasiaan Data Bank & Penghapusan Bukti Transfer',
      detail: 'Sistem mencatat sidik jari kriptografis (SHA-256) pada bukti transfer untuk keperluan audit. Setelah pembayaran berstatus Lunas, file gambar bukti transfer otomatis dihapus dari server guna menjaga kerahasiaan data perbankan sekolah.',
    },
    {
      step: '04',
      title: 'Keabsahan Dokumen Tagihan & Kuitansi Pelunasan',
      detail: 'Invoice yang telah berstatus Lunas memuat tanggal verifikasi, nama pemeriksa resmi, serta periode layanan aktif dan sah sebagai bukti pertanggungjawaban administrasi keuangan / BOS sekolah.',
    },
  ],
};

function nowIso() {
  return new Date().toISOString();
}

function parseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    return fallback;
  }
}

function normalizeStringList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }
  return String(value || '')
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function makeInvoiceNumber() {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const random = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  return `INV-${stamp}-${random}`;
}

function isBankTransferMethod(method) {
  if (!method) return false;
  const cat = String(method.category || '').trim().toLowerCase();
  const code = String(method.code || '').trim().toUpperCase();
  return cat === 'transfer bank' || cat === 'rekening bank' || code === 'BANK_TRANSFER' || /^BANK_/.test(code) || /^REK_/.test(code);
}

function inferBankName(item) {
  if (item.bankName && String(item.bankName).trim()) return String(item.bankName).trim();
  const combined = `${String(item.label || '')} ${String(item.accountHolder || '')}`;
  const named = combined.match(/\b(Bank\s+(?!Resmi\b)[A-Za-z0-9]+)\b/i);
  if (named) return named[1];
  const code = String(item.code || '').toUpperCase();
  if (code === 'BANK_BCA') return 'Bank BCA';
  if (code === 'BANK_BRI') return 'Bank BRI';
  if (code === 'BANK_BNI') return 'Bank BNI';
  if (code === 'BANK_MANDIRI') return 'Bank Mandiri';
  if (code === 'BANK_BSI') return 'Bank BSI';
  if (code === 'BANK_TRANSFER' || code === 'BANK_BJB') return 'Bank BJB';
  return String(item.label || '').trim() || 'Transfer Bank';
}

function formatBankTarget(method) {
  if (!method) return '';
  const bankName = inferBankName(method);
  const acc = String(method.accountNumber || method.prefix || '').trim();
  const holder = String(method.accountHolder || 'PT Kidversa Edukasi Nusantara').trim();
  if (!acc) return `${bankName} (a.n. ${holder})`;
  return `${bankName} • No. Rek ${acc} (a.n. ${holder})`;
}

function makePaymentTarget(method, schoolId) {
  if (isBankTransferMethod(method)) {
    return formatBankTarget(method);
  }
  if (method.code === 'QRIS') {
    return `ID.KIDVERSA.QRIS.${String(schoolId).padStart(4, '0')}`;
  }
  const suffix = `${String(schoolId).padStart(4, '0')}${Math.floor(100000 + Math.random() * 899999)}`;
  return `${method.prefix}${suffix}`;
}

function computeProofHash(proofImage, seed = '') {
  const input = String(proofImage || seed || '').trim();
  if (!input) return null;
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 16).toUpperCase();
}

function normalizeSopConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const steps = Array.isArray(src.sopSteps) && src.sopSteps.length > 0
    ? src.sopSteps.map((item, idx) => ({
      step: String(item.step || String(idx + 1).padStart(2, '0')).trim(),
      title: String(item.title || '').trim(),
      detail: String(item.detail || '').trim(),
    })).filter((item) => item.title && item.detail)
    : DEFAULT_SOP_CONFIG.sopSteps;
  const expiry = parseInt(src.invoiceExpiryHours, 10);
  return {
    merchantName: String(src.merchantName || DEFAULT_SOP_CONFIG.merchantName).trim(),
    merchantLegal: String(src.merchantLegal || DEFAULT_SOP_CONFIG.merchantLegal).trim(),
    merchantAddress: String(src.merchantAddress || DEFAULT_SOP_CONFIG.merchantAddress).trim(),
    supportWhatsapp: String(src.supportWhatsapp || DEFAULT_SOP_CONFIG.supportWhatsapp).trim(),
    supportEmail: String(src.supportEmail || DEFAULT_SOP_CONFIG.supportEmail).trim(),
    invoiceExpiryHours: Number.isFinite(expiry) && expiry >= 1 && expiry <= 168 ? expiry : DEFAULT_SOP_CONFIG.invoiceExpiryHours,
    activationSla: String(src.activationSla || DEFAULT_SOP_CONFIG.activationSla).trim(),
    taxNote: String(src.taxNote || DEFAULT_SOP_CONFIG.taxNote).trim(),
    paymentSchemeNote: String(src.paymentSchemeNote || DEFAULT_SOP_CONFIG.paymentSchemeNote).trim(),
    autoDeleteProofOnVerify: src.autoDeleteProofOnVerify !== undefined
      ? Boolean(src.autoDeleteProofOnVerify)
      : DEFAULT_SOP_CONFIG.autoDeleteProofOnVerify,
    sopSteps: steps.length > 0 ? steps : DEFAULT_SOP_CONFIG.sopSteps,
  };
}

function shapePlan(row) {
  if (!row) return null;
  const basePrice = Math.max(0, Number(row.base_price) || 0);
  const discountAmount = Math.max(0, Number(row.discount_amount) || 0);
  const price = Math.max(0, Number(row.price) || 0);
  const featureKeys = normalizeFeatureKeys(row.feature_keys_json, row.tier);
  const unlockedFeatures = FEATURE_CATALOG.filter((item) => Boolean(featureKeys[item.key])).map((item) => ({
    key: item.key,
    label: item.label,
    description: item.description,
    group: item.group,
  }));
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    tier: row.tier,
    durationMonths: Number(row.duration_months) || 0,
    basePrice,
    discountAmount,
    price,
    discountPercent: basePrice > 0 && discountAmount > 0 ? Math.round((discountAmount / basePrice) * 100) : 0,
    badge: row.badge || '',
    recommended: Boolean(row.recommended),
    description: row.description || '',
    features: parseJson(row.features_json, []),
    lockedFeatures: parseJson(row.locked_json, []),
    featureKeys,
    unlockedFeatures,
    sopTerms: row.sop_terms || '',
    orderNum: Number(row.order_num) || 0,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildSubscriptionTimeline(row, effectiveStatus, sopSnap) {
  const moneyFmt = (v) => `Rp ${Number(v || 0).toLocaleString('id-ID')}`;
  const events = [
    {
      title: 'Invoice Paket Pro Diterbitkan',
      timestamp: row.created_at,
      actor: row.payer_name || 'Operator Sekolah',
      detail: `${row.invoice_number} • ${row.plan_name} (${row.duration_months} bln) • Total tagihan ${moneyFmt(row.total_amount)} via ${row.payment_channel_label || row.payment_method}.`,
      tone: 'muted',
    },
  ];

  if (row.proof_reference || row.proof_hash || row.proof_note || row.paid_amount_reported) {
    events.push({
      title: 'Konfirmasi & Bukti Pembayaran Dikirim',
      timestamp: row.transfer_date || row.updated_at,
      actor: row.payer_name || 'Bendahara Sekolah',
      detail: [
        row.proof_reference ? `Ref: ${row.proof_reference}` : null,
        row.paid_amount_reported ? `Nominal dilaporkan: ${moneyFmt(row.paid_amount_reported)}` : null,
        row.proof_hash ? `SHA-256: ${row.proof_hash}` : null,
        row.proof_note ? `Catatan: ${row.proof_note}` : null,
      ].filter(Boolean).join(' • '),
      tone: 'warn',
    });
  }

  if (effectiveStatus === 'rejected') {
    events.push({
      title: 'Konfirmasi Pembayaran Ditolak',
      timestamp: row.verified_at || row.updated_at,
      actor: row.verified_by || 'Admin Kidversa',
      detail: row.rejection_reason || 'Bukti pembayaran perlu diperbaiki dan dikirim ulang.',
      tone: 'danger',
    });
  }

  if (effectiveStatus === 'paid') {
    events.push({
      title: 'Pembayaran Diverifikasi Lunas & Paket Pro Aktif',
      timestamp: row.verified_at || row.paid_at || row.updated_at,
      actor: row.verified_by || 'Admin Kidversa',
      detail: `Aktif mulai ${String(row.period_start || '').slice(0, 10) || '-'} s/d ${String(row.period_end || '').slice(0, 10) || '-'}.`,
      tone: 'ok',
    });
  }

  if (row.proof_cleared_at) {
    events.push({
      title: 'Gambar Bukti Transfer Dihapus Otomatis',
      timestamp: row.proof_cleared_at,
      actor: 'Sistem Keamanan Data',
      detail: row.proof_hash
        ? `File gambar dibersihkan otomatis setelah verifikasi lunas sesuai ketentuan invoice; jejak sidik jari SHA-256 (${row.proof_hash}) tetap tersimpan.`
        : 'File gambar bukti transfer dibersihkan otomatis setelah verifikasi lunas untuk menjaga privasi dan keringanan penyimpanan.',
      tone: 'ok',
    });
  }

  if (effectiveStatus === 'cancelled') {
    events.push({
      title: 'Tagihan Dibatalkan Sekolah',
      timestamp: row.updated_at,
      actor: row.payer_name || 'Sekolah',
      detail: 'Invoice dibatalkan sebelum verifikasi pelunasan.',
      tone: 'danger',
    });
  } else if (effectiveStatus === 'expired') {
    events.push({
      title: 'Batas Waktu Invoice Berakhir',
      timestamp: row.expires_at,
      actor: 'Sistem',
      detail: 'Batas waktu pembayaran terlewati; buat tagihan baru untuk melanjutkan pembayaran.',
      tone: 'danger',
    });
  }

  return events;
}

function shapeTransaction(row, schoolRow = null, fallbackMethods = DEFAULT_PAYMENT_METHODS, fallbackSop = DEFAULT_SOP_CONFIG) {
  if (!row) return null;
  const expired = row.status === 'pending' && row.expires_at && new Date(row.expires_at).getTime() < Date.now();
  const effectiveStatus = expired ? 'expired' : row.status;
  const method = fallbackMethods.find((m) => m.code === row.payment_method)
    || DEFAULT_PAYMENT_METHODS.find((m) => m.code === row.payment_method)
    || null;
  const school = schoolRow || schoolModel.findById(row.school_id);
  const sopSnap = parseJson(row.sop_snapshot, null);
  let creatorName = null;
  if (row.created_by_teacher_id) {
    try {
      const creator = getDatabase().prepare('SELECT name FROM portal_teachers WHERE id = ?').get(row.created_by_teacher_id);
      creatorName = creator ? creator.name : null;
    } catch (err) {
      creatorName = null;
    }
  }
  const totalAmount = Number(row.total_amount) || 0;
  const paidAmount = effectiveStatus === 'paid' ? totalAmount : 0;
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const dueNowAmount = ['pending', 'rejected'].includes(effectiveStatus) ? remainingAmount : 0;

  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    schoolId: row.school_id,
    schoolName: school ? school.name : null,
    schoolCity: school ? school.city : null,
    createdByTeacherId: row.created_by_teacher_id,
    creatorName,
    planCode: row.plan_code,
    planName: row.plan_name,
    durationMonths: row.duration_months,
    baseAmount: row.base_amount,
    adminFee: row.admin_fee,
    discountAmount: row.discount_amount,
    totalAmount,
    paidAmount,
    remainingAmount,
    dueNowAmount,
    paymentMethod: row.payment_method,
    paymentChannelLabel: row.payment_channel_label || (method ? method.label : row.payment_method),
    paymentTarget: row.payment_target,
    instructions: method ? method.instructions : [],
    payerName: row.payer_name,
    payerEmail: row.payer_email,
    payerPhone: row.payer_phone,
    proofNote: row.proof_note,
    proofReference: row.proof_reference,
    proofHash: row.proof_hash || null,
    hasProofImage: Boolean(row.proof_image),
    proofImage: row.proof_image || null,
    proofClearedAt: row.proof_cleared_at || null,
    paidAmountReported: row.paid_amount_reported,
    transferDate: row.transfer_date,
    status: effectiveStatus,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    notes: row.notes,
    merchantName: (sopSnap && sopSnap.merchantName) || fallbackSop.merchantName,
    merchantLegal: (sopSnap && sopSnap.merchantLegal) || fallbackSop.merchantLegal,
    merchantAddress: (sopSnap && sopSnap.merchantAddress) || fallbackSop.merchantAddress,
    supportWhatsapp: (sopSnap && sopSnap.supportWhatsapp) || fallbackSop.supportWhatsapp,
    supportEmail: (sopSnap && sopSnap.supportEmail) || fallbackSop.supportEmail,
    sopTerms: (sopSnap && sopSnap.planSopTerms) || '',
    taxNote: (sopSnap && sopSnap.taxNote) || fallbackSop.taxNote,
    activationSla: (sopSnap && sopSnap.activationSla) || fallbackSop.activationSla,
    paymentSchemeNote: (sopSnap && sopSnap.paymentSchemeNote) || fallbackSop.paymentSchemeNote,
    invoiceClauses: (sopSnap && Array.isArray(sopSnap.invoiceClauses) && sopSnap.invoiceClauses.length > 0)
      ? sopSnap.invoiceClauses
      : fallbackSop.sopSteps,
    unlockedFeatures: (sopSnap && Array.isArray(sopSnap.unlockedFeatures)) ? sopSnap.unlockedFeatures : [],
    autoDeleteProofOnVerify: sopSnap && sopSnap.autoDeleteProofOnVerify !== undefined
      ? Boolean(sopSnap.autoDeleteProofOnVerify)
      : Boolean(fallbackSop.autoDeleteProofOnVerify),
    schoolPromoPct: (sopSnap && Number(sopSnap.schoolPromoPct)) || 0,
    schoolPromoAmount: (sopSnap && Number(sopSnap.schoolPromoAmount)) || 0,
    schoolPromoActiveMembers: (sopSnap && Number(sopSnap.schoolPromoActiveMembers)) || 0,
    timeline: buildSubscriptionTimeline(row, effectiveStatus, sopSnap),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class SubscriptionModel {
  constructor(db = getDatabase()) {
    this.db = db;
  }

  ensureSeeded() {
    const seeded = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'plans_seeded'").get();
    if (!seeded) {
      const existingCount = this.db.prepare('SELECT COUNT(*) AS total FROM subscription_plans').get().total;
      if (existingCount === 0) {
        const timestamp = nowIso();
        const insert = this.db.prepare(`
          INSERT INTO subscription_plans (
            code, name, tier, duration_months, base_price, discount_amount, price,
            badge, recommended, description, features_json, locked_json, feature_keys_json, sop_terms,
            order_num, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const run = this.db.transaction(() => {
          for (const plan of DEFAULT_PLANS) {
            insert.run(
              plan.code,
              plan.name,
              plan.tier,
              plan.durationMonths,
              plan.basePrice,
              plan.discountAmount,
              plan.price,
              plan.badge || '',
              plan.recommended ? 1 : 0,
              plan.description || '',
              JSON.stringify(plan.features || []),
              JSON.stringify(plan.lockedFeatures || []),
              JSON.stringify(normalizeFeatureKeys(plan.featureKeys, plan.tier)),
              plan.sopTerms || '',
              plan.orderNum || 0,
              plan.active === false ? 0 : 1,
              timestamp,
              timestamp
            );
          }
          this.db.prepare(`
            INSERT INTO subscription_meta (key, value) VALUES ('plans_seeded', '1')
            ON CONFLICT(key) DO UPDATE SET value = '1'
          `).run();
        });
        run();
      } else {
        this.db.prepare(`
          INSERT INTO subscription_meta (key, value) VALUES ('plans_seeded', '1')
          ON CONFLICT(key) DO UPDATE SET value = '1'
        `).run();
      }
    }

    const sopRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'sop_config'").get();
    if (!sopRow) {
      this.db.prepare(`
        INSERT INTO subscription_meta (key, value) VALUES ('sop_config', ?)
        ON CONFLICT(key) DO NOTHING
      `).run(JSON.stringify(DEFAULT_SOP_CONFIG));
    }

    const methodRow = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'payment_methods'").get();
    if (!methodRow) {
      this.db.prepare(`
        INSERT INTO subscription_meta (key, value) VALUES ('payment_methods', ?)
        ON CONFLICT(key) DO NOTHING
      `).run(JSON.stringify(DEFAULT_PAYMENT_METHODS));
    }
  }

  getSopConfig() {
    this.ensureSeeded();
    const row = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'sop_config'").get();
    return normalizeSopConfig(parseJson(row && row.value, DEFAULT_SOP_CONFIG));
  }

  updateSopConfig(data = {}) {
    this.ensureSeeded();
    const current = this.getSopConfig();
    const next = normalizeSopConfig({ ...current, ...(data || {}) });
    if (next.merchantName.length < 3) {
      const err = new Error('Nama perusahaan / penerima resmi minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare(`
      INSERT INTO subscription_meta (key, value) VALUES ('sop_config', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(next));
    return next;
  }

  listPaymentMethods({ includeInactive = false } = {}) {
    this.ensureSeeded();
    const row = this.db.prepare("SELECT value FROM subscription_meta WHERE key = 'payment_methods'").get();
    const saved = parseJson(row && row.value, DEFAULT_PAYMENT_METHODS);
    const list = (Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_PAYMENT_METHODS).map((item) => {
      const code = String(item.code || '').trim().toUpperCase();
      const category = String(item.category || 'Transfer Bank').trim();
      const isBank = isBankTransferMethod({ code, category });
      const accountNumber = String(item.accountNumber || item.prefix || '').trim();
      const bankName = isBank ? inferBankName({ ...item, code }) : '';
      return {
        code,
        label: String(item.label || '').trim(),
        category,
        bankName,
        accountNumber,
        branch: String(item.branch || '').trim(),
        isBankTransfer: isBank,
        adminFee: Math.max(0, parseInt(item.adminFee, 10) || 0),
        prefix: accountNumber,
        accountHolder: String(item.accountHolder || 'PT Kidversa Edukasi Nusantara').trim(),
        active: item.active !== false,
        instructions: Array.isArray(item.instructions)
          ? item.instructions.map((s) => String(s || '').trim()).filter(Boolean)
          : normalizeStringList(item.instructions),
      };
    }).filter((item) => item.code && item.label);
    return includeInactive ? list : list.filter((item) => item.active);
  }

  /**
   * Mengembalikan HANYA Rekening Bank Resmi yang dikelola oleh Admin Kidversa.
   * Dipakai khusus untuk alur pembayaran Member Guru, Merchandise, dan Pelatihan Guru Pemandu.
   */
  listBankAccounts({ includeInactive = false } = {}) {
    return this.listPaymentMethods({ includeInactive }).filter((item) => item.isBankTransfer);
  }

  requireActiveBankAccount(code) {
    const accounts = this.listBankAccounts({ includeInactive: false });
    if (accounts.length === 0) {
      const err = new Error('Admin belum mengaktifkan rekening bank tujuan pembayaran.');
      err.statusCode = 400;
      throw err;
    }
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return accounts[0];
    const matched = accounts.find((acc) => acc.code === clean);
    if (!matched) {
      const err = new Error('Pilih rekening bank resmi aktif yang disediakan oleh Admin Kidversa.');
      err.statusCode = 400;
      throw err;
    }
    return matched;
  }

  updatePaymentMethods(methodsInput) {
    this.ensureSeeded();
    if (!Array.isArray(methodsInput) || methodsInput.length === 0) {
      const err = new Error('Daftar metode pembayaran tidak boleh kosong.');
      err.statusCode = 400;
      throw err;
    }
    const existing = this.listPaymentMethods({ includeInactive: true });
    const cleaned = methodsInput.map((item) => {
      const code = String(item.code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
      const fallback = existing.find((m) => m.code === code) || {};
      const category = String(item.category || fallback.category || 'Transfer Bank').trim();
      const accountNumber = String(
        item.accountNumber !== undefined ? item.accountNumber
          : (item.prefix !== undefined ? item.prefix : (fallback.accountNumber || fallback.prefix || ''))
      ).trim();
      const bankName = String(item.bankName !== undefined ? item.bankName : (fallback.bankName || '')).trim();
      return {
        code,
        label: String(item.label || fallback.label || (bankName ? `Transfer ${bankName}` : '')).trim(),
        category,
        bankName,
        accountNumber,
        branch: String(item.branch !== undefined ? item.branch : (fallback.branch || '')).trim(),
        adminFee: Math.max(0, parseInt(item.adminFee, 10) || 0),
        prefix: accountNumber,
        accountHolder: String(item.accountHolder !== undefined ? item.accountHolder : (fallback.accountHolder || 'PT Kidversa Edukasi Nusantara')).trim(),
        active: item.active !== false,
        instructions: item.instructions !== undefined
          ? normalizeStringList(item.instructions)
          : (fallback.instructions || []),
      };
    }).filter((item) => item.code && item.label);

    if (!cleaned.some((item) => item.active)) {
      const err = new Error('Minimal satu kanal pembayaran harus dalam kondisi aktif.');
      err.statusCode = 400;
      throw err;
    }
    this.db.prepare(`
      INSERT INTO subscription_meta (key, value) VALUES ('payment_methods', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(JSON.stringify(cleaned));
    return this.listPaymentMethods({ includeInactive: true });
  }

  upsertBankAccount(data = {}, existingCode = null) {
    this.ensureSeeded();
    const bankName = String(data.bankName ?? data.bank_name ?? '').trim();
    const accountNumber = String(data.accountNumber ?? data.account_number ?? data.prefix ?? '').trim();
    const accountHolder = String(data.accountHolder ?? data.account_holder ?? '').trim();
    const branch = String(data.branch || '').trim();
    if (bankName.length < 2) {
      const err = new Error('Nama bank minimal 2 karakter (misal: Bank BCA, Bank BRI, Bank Mandiri).');
      err.statusCode = 400;
      throw err;
    }
    if (accountNumber.replace(/[^0-9A-Za-z]/g, '').length < 5) {
      const err = new Error('Nomor rekening minimal 5 karakter.');
      err.statusCode = 400;
      throw err;
    }
    if (accountHolder.length < 3) {
      const err = new Error('Nama pemilik rekening (Atas Nama) minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }

    const all = this.listPaymentMethods({ includeInactive: true });
    const targetCode = existingCode
      ? String(existingCode).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '')
      : (
        String(data.code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '')
        || `BANK_${bankName.toUpperCase().replace(/^BANK\s+/i, '').replace(/[^A-Z0-9]+/g, '_')}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      );
    const normalizedCode = targetCode === 'BANK_TRANSFER' || /^BANK_|^REK_/.test(targetCode)
      ? targetCode
      : `BANK_${targetCode}`;

    const label = String(data.label || `Transfer ${bankName} (Rekening Resmi)`).trim();
    const instructions = data.instructions !== undefined
      ? normalizeStringList(data.instructions)
      : [
        `Transfer melalui ATM, mobile banking, atau teller ke ${bankName} nomor rekening ${accountNumber} a.n. ${accountHolder}.`,
        'Pastikan nominal transfer sesuai persis dengan total tagihan pada halaman pembayaran.',
        'Isi bank & nama pengirim serta unggah bukti transfer pada formulir konfirmasi.',
      ];

    const entry = {
      code: normalizedCode,
      label,
      category: 'Transfer Bank',
      bankName,
      accountNumber,
      branch,
      adminFee: Math.max(0, parseInt(data.adminFee ?? data.admin_fee, 10) || 0),
      prefix: accountNumber,
      accountHolder,
      active: data.active !== false,
      instructions: instructions.length > 0 ? instructions : ['Transfer ke rekening resmi di atas dan unggah bukti pembayaran.'],
    };

    const idx = all.findIndex((item) => item.code === (existingCode ? String(existingCode).trim().toUpperCase() : normalizedCode));
    let next;
    if (idx >= 0) {
      next = [...all];
      next[idx] = { ...next[idx], ...entry, code: next[idx].code };
    } else {
      if (all.some((item) => item.code === normalizedCode)) {
        const err = new Error(`Kode rekening "${normalizedCode}" sudah digunakan.`);
        err.statusCode = 409;
        throw err;
      }
      next = [entry, ...all];
    }

    if (!next.some((item) => item.isBankTransfer || isBankTransferMethod(item) ? item.active : false)) {
      const err = new Error('Minimal satu rekening bank resmi harus tetap aktif.');
      err.statusCode = 400;
      throw err;
    }

    this.updatePaymentMethods(next);
    const updated = this.listBankAccounts({ includeInactive: true }).find((acc) => acc.code === (idx >= 0 ? all[idx].code : normalizedCode));
    return updated;
  }

  deleteBankAccount(code) {
    this.ensureSeeded();
    const clean = String(code || '').trim().toUpperCase();
    const all = this.listPaymentMethods({ includeInactive: true });
    const target = all.find((item) => item.code === clean && item.isBankTransfer);
    if (!target) return false;
    const remainingBanks = all.filter((item) => item.code !== clean && item.isBankTransfer);
    if (remainingBanks.length === 0 || !remainingBanks.some((item) => item.active)) {
      const err = new Error('Minimal satu rekening bank resmi yang aktif harus dipertahankan.');
      err.statusCode = 400;
      throw err;
    }
    const next = all.filter((item) => item.code !== clean);
    this.updatePaymentMethods(next);
    return true;
  }

  listPlans({ includeInactive = false, tier = null } = {}) {
    this.ensureSeeded();
    const clauses = [];
    const params = [];
    if (!includeInactive) clauses.push('active = 1');
    if (tier) {
      clauses.push('tier = ?');
      params.push(tier);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(`
      SELECT * FROM subscription_plans
      ${where}
      ORDER BY CASE WHEN tier = 'free' THEN 0 ELSE 1 END, order_num, id
    `).all(...params);
    return rows.map((row) => shapePlan(row));
  }

  findPlanById(id) {
    this.ensureSeeded();
    const row = this.db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(id);
    return shapePlan(row);
  }

  findPlanByCode(code, { onlyActive = false } = {}) {
    this.ensureSeeded();
    const normalized = String(code || '').trim();
    if (!normalized) return null;
    const row = this.db.prepare(`
      SELECT * FROM subscription_plans
      WHERE code = ? ${onlyActive ? 'AND active = 1' : ''}
    `).get(normalized);
    return shapePlan(row);
  }

  resolvePlanAmounts(data, current = null) {
    const tier = current ? current.tier : (data.tier === 'free' ? 'free' : 'pro');
    if (tier === 'free') {
      return { basePrice: 0, discountAmount: 0, price: 0, durationMonths: 0 };
    }
    const durationMonths = parseInt(
      data.durationMonths ?? data.duration_months ?? (current ? current.durationMonths : 1),
      10
    );
    if (!Number.isFinite(durationMonths) || durationMonths < 1 || durationMonths > 60) {
      const err = new Error('Durasi paket Pro harus antara 1 sampai 60 bulan.');
      err.statusCode = 400;
      throw err;
    }

    const rawBase = data.basePrice !== undefined ? data.basePrice : data.base_price;
    const rawDiscount = data.discountAmount !== undefined ? data.discountAmount : data.discount_amount;
    const rawPrice = data.price;

    let basePrice = rawBase !== undefined ? Math.max(0, parseInt(rawBase, 10) || 0) : (current ? current.basePrice : 0);
    let discountAmount = rawDiscount !== undefined ? Math.max(0, parseInt(rawDiscount, 10) || 0) : (current ? current.discountAmount : 0);

    if (rawBase === undefined && rawPrice !== undefined) {
      basePrice = Math.max(0, parseInt(rawPrice, 10) || 0);
      if (rawDiscount === undefined) discountAmount = 0;
    }
    if (basePrice <= 0 && rawPrice !== undefined) {
      basePrice = Math.max(0, parseInt(rawPrice, 10) || 0);
    }
    if (basePrice < 1000) {
      const err = new Error('Harga dasar paket Pro minimal Rp 1.000.');
      err.statusCode = 400;
      throw err;
    }
    if (discountAmount > basePrice) {
      const err = new Error('Potongan harga tidak boleh melebihi harga dasar.');
      err.statusCode = 400;
      throw err;
    }
    const price = Math.max(0, basePrice - discountAmount);
    if (price < 1000) {
      const err = new Error('Harga jual akhir paket Pro minimal Rp 1.000.');
      err.statusCode = 400;
      throw err;
    }
    return { basePrice, discountAmount, price, durationMonths };
  }

  createPlan(data = {}) {
    this.ensureSeeded();
    const name = String(data.name || '').trim();
    if (name.length < 3) {
      const err = new Error('Nama paket Pro minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }
    const rawCode = String(data.code || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const code = rawCode || `pro_${crypto.randomBytes(3).toString('hex')}`;
    if (code === 'free') {
      const err = new Error('Kode paket "free" sudah dicadangkan untuk akun gratis.');
      err.statusCode = 400;
      throw err;
    }

    const amounts = this.resolvePlanAmounts({ ...data, tier: 'pro' });
    const recommended = Boolean(data.recommended);
    const features = normalizeStringList(data.features);
    const lockedFeatures = normalizeStringList(data.lockedFeatures);
    const featureKeys = normalizeFeatureKeys(data.featureKeys ?? data.feature_keys, 'pro');
    const timestamp = nowIso();

    const run = this.db.transaction(() => {
      if (recommended) {
        this.db.prepare("UPDATE subscription_plans SET recommended = 0 WHERE tier = 'pro'").run();
      }
      const inserted = this.db.prepare(`
        INSERT INTO subscription_plans (
          code, name, tier, duration_months, base_price, discount_amount, price,
          badge, recommended, description, features_json, locked_json, feature_keys_json, sop_terms,
          order_num, active, created_at, updated_at
        ) VALUES (?, ?, 'pro', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        code,
        name,
        amounts.durationMonths,
        amounts.basePrice,
        amounts.discountAmount,
        amounts.price,
        String(data.badge || '').trim(),
        recommended ? 1 : 0,
        String(data.description || '').trim(),
        JSON.stringify(features.length > 0 ? features : DEFAULT_PLANS[1].features),
        JSON.stringify(lockedFeatures),
        JSON.stringify(featureKeys),
        String(data.sopTerms || data.sop_terms || '').trim(),
        parseInt(data.orderNum ?? data.order_num, 10) || 10,
        data.active === false ? 0 : 1,
        timestamp,
        timestamp
      );
      return this.findPlanById(inserted.lastInsertRowid);
    });
    return run();
  }

  updatePlan(id, data = {}) {
    this.ensureSeeded();
    const current = this.db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(id);
    if (!current) return null;
    const currentShaped = shapePlan(current);

    const name = data.name !== undefined ? String(data.name).trim() : current.name;
    if (name.length < 3) {
      const err = new Error('Nama paket minimal 3 karakter.');
      err.statusCode = 400;
      throw err;
    }

    const amounts = this.resolvePlanAmounts(data, currentShaped);
    const isFree = current.tier === 'free';
    const nextCode = (!isFree && data.code !== undefined)
      ? String(data.code).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || current.code
      : current.code;

    const recommended = isFree
      ? 0
      : (data.recommended !== undefined ? (data.recommended ? 1 : 0) : current.recommended);
    const active = isFree
      ? 1
      : (data.active !== undefined ? (data.active ? 1 : 0) : current.active);
    const features = data.features !== undefined ? normalizeStringList(data.features) : currentShaped.features;
    const lockedFeatures = data.lockedFeatures !== undefined
      ? normalizeStringList(data.lockedFeatures)
      : currentShaped.lockedFeatures;
    const featureKeys = (data.featureKeys !== undefined || data.feature_keys !== undefined)
      ? normalizeFeatureKeys(data.featureKeys ?? data.feature_keys, isFree ? 'free' : 'pro')
      : currentShaped.featureKeys;

    const run = this.db.transaction(() => {
      if (recommended === 1) {
        this.db.prepare("UPDATE subscription_plans SET recommended = 0 WHERE tier = 'pro' AND id != ?").run(id);
      }
      this.db.prepare(`
        UPDATE subscription_plans
        SET code = ?, name = ?, duration_months = ?, base_price = ?, discount_amount = ?, price = ?,
            badge = ?, recommended = ?, description = ?, features_json = ?, locked_json = ?, feature_keys_json = ?, sop_terms = ?,
            order_num = ?, active = ?, updated_at = ?
        WHERE id = ?
      `).run(
        nextCode,
        name,
        amounts.durationMonths,
        amounts.basePrice,
        amounts.discountAmount,
        amounts.price,
        data.badge !== undefined ? String(data.badge || '').trim() : (current.badge || ''),
        recommended,
        data.description !== undefined ? String(data.description || '').trim() : (current.description || ''),
        JSON.stringify(features),
        JSON.stringify(lockedFeatures),
        JSON.stringify(featureKeys),
        (data.sopTerms !== undefined || data.sop_terms !== undefined)
          ? String(data.sopTerms ?? data.sop_terms ?? '').trim()
          : (current.sop_terms || ''),
        (data.orderNum ?? data.order_num) !== undefined
          ? parseInt(data.orderNum ?? data.order_num, 10) || 0
          : current.order_num,
        active,
        nowIso(),
        id
      );
      if (nextCode !== current.code) {
        this.db.prepare('UPDATE school_transactions SET plan_code = ? WHERE plan_code = ?').run(nextCode, current.code);
      }
      return this.findPlanById(id);
    });
    return run();
  }

  deletePlan(id) {
    this.ensureSeeded();
    const current = this.db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(id);
    if (!current) return false;
    if (current.tier === 'free') {
      const err = new Error('Paket Free bawaan tidak dapat dihapus.');
      err.statusCode = 400;
      throw err;
    }
    const used = this.db.prepare('SELECT COUNT(*) AS total FROM school_transactions WHERE plan_code = ?').get(current.code).total;
    if (used > 0) {
      const err = new Error('Paket sudah pernah digunakan dalam invoice transaksi. Nonaktifkan status jualnya saja agar riwayat transaksi tetap utuh.');
      err.statusCode = 409;
      throw err;
    }
    const info = this.db.prepare('DELETE FROM subscription_plans WHERE id = ?').run(id);
    return info.changes > 0;
  }

  getCatalog({ includeInactive = false } = {}) {
    this.ensureSeeded();
    return {
      plans: this.listPlans({ includeInactive }),
      paymentMethods: this.listPaymentMethods({ includeInactive }),
      sop: this.getSopConfig(),
      featureCatalog: FEATURE_CATALOG,
    };
  }

  resolveSchoolFeatureAccess(publicSchool) {
    this.ensureSeeded();
    if (!publicSchool) return { ...DEFAULT_PRO_FEATURES };
    const isPaid = Boolean(publicSchool.isPaid);
    const planCode = isPaid ? (publicSchool.activePlanCode || null) : 'free';
    if (planCode) {
      const plan = this.findPlanByCode(planCode);
      if (plan && plan.featureKeys) {
        return { ...plan.featureKeys };
      }
    }
    return isPaid ? { ...DEFAULT_PRO_FEATURES } : { ...DEFAULT_FREE_FEATURES };
  }

  hasFeatureAccess(publicSchool, featureKey = null) {
    if (!publicSchool) return true;
    if (!featureKey) return Boolean(publicSchool.isPaid);
    const access = this.resolveSchoolFeatureAccess(publicSchool);
    return Boolean(access[featureKey]);
  }

  findById(id) {
    return this.db.prepare('SELECT * FROM school_transactions WHERE id = ?').get(id) || null;
  }

  findByInvoice(invoiceNumber) {
    return this.db.prepare('SELECT * FROM school_transactions WHERE invoice_number = ?').get(invoiceNumber) || null;
  }

  listBySchool(schoolId, limit = 50) {
    const methods = this.listPaymentMethods({ includeInactive: true });
    const sop = this.getSopConfig();
    const rows = this.db.prepare(`
      SELECT * FROM school_transactions
      WHERE school_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `).all(schoolId, limit);
    const school = schoolModel.findById(schoolId);
    return rows.map((row) => shapeTransaction(row, school, methods, sop));
  }

  listAll({ status = null, limit = 100 } = {}) {
    const methods = this.listPaymentMethods({ includeInactive: true });
    const sop = this.getSopConfig();
    const rows = status
      ? this.db.prepare('SELECT * FROM school_transactions WHERE status = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(status, limit)
      : this.db.prepare('SELECT * FROM school_transactions ORDER BY created_at DESC, id DESC LIMIT ?').all(limit);
    return rows.map((row) => shapeTransaction(row, null, methods, sop));
  }

  stats() {
    const row = this.db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'waiting_verification' THEN 1 ELSE 0 END) AS waitingVerification,
        SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
        COALESCE(SUM(CASE WHEN status = 'paid' THEN total_amount ELSE 0 END), 0) AS totalRevenue
      FROM school_transactions
    `).get();
    return {
      total: row.total || 0,
      pending: row.pending || 0,
      waitingVerification: row.waitingVerification || 0,
      paid: row.paid || 0,
      rejected: row.rejected || 0,
      totalRevenue: row.totalRevenue || 0,
    };
  }

  createTransaction({
    schoolId,
    teacherId,
    planCode,
    paymentMethod,
    payerName,
    payerEmail,
    payerPhone,
    notes,
  }) {
    this.ensureSeeded();
    const school = schoolModel.findById(schoolId);
    if (!school) throw new Error('Sekolah tidak ditemukan.');

    const plan = this.findPlanByCode(planCode, { onlyActive: true });
    if (!plan || plan.tier !== 'pro') throw new Error('Paket langganan tidak valid atau sedang dinonaktifkan.');

    const activeMethods = this.listPaymentMethods({ includeInactive: false });
    const method = activeMethods.find((m) => m.code === String(paymentMethod || '').trim().toUpperCase());
    if (!method) throw new Error('Metode pembayaran tidak valid atau sedang tidak aktif.');

    const cleanPayer = String(payerName || '').trim();
    if (cleanPayer.length < 3) {
      throw new Error('Nama penanggung jawab pembayaran minimal 3 karakter.');
    }

    const sop = this.getSopConfig();
    const baseAmount = plan.basePrice;
    const planDiscount = plan.discountAmount || 0;
    // Harga paket sekolah tidak bergantung pada keanggotaan guru.
    const discountAmount = planDiscount;
    const adminFee = method.adminFee || 0;
    const totalAmount = Math.max(0, baseAmount - discountAmount + adminFee);
    const createdAt = nowIso();
    const expiryHours = sop.invoiceExpiryHours || 24;
    const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();

    let invoiceNumber = makeInvoiceNumber();
    while (this.findByInvoice(invoiceNumber)) {
      invoiceNumber = makeInvoiceNumber();
    }

    const paymentTarget = makePaymentTarget(method, schoolId);
    const sopSnapshot = JSON.stringify({
      merchantName: sop.merchantName,
      merchantLegal: sop.merchantLegal,
      merchantAddress: sop.merchantAddress,
      supportWhatsapp: sop.supportWhatsapp,
      supportEmail: sop.supportEmail,
      taxNote: sop.taxNote,
      activationSla: sop.activationSla,
      paymentSchemeNote: sop.paymentSchemeNote,
      autoDeleteProofOnVerify: sop.autoDeleteProofOnVerify,
      planSopTerms: plan.sopTerms || '',
      unlockedFeatures: plan.unlockedFeatures || [],
      invoiceClauses: sop.sopSteps || [],
    });

    const inserted = this.db.prepare(`
      INSERT INTO school_transactions (
        invoice_number, school_id, created_by_teacher_id,
        plan_code, plan_name, duration_months,
        base_amount, admin_fee, discount_amount, total_amount,
        payment_method, payment_channel_label, payment_target,
        payer_name, payer_email, payer_phone, notes, sop_snapshot,
        status, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      invoiceNumber,
      schoolId,
      teacherId || null,
      plan.code,
      plan.name,
      plan.durationMonths,
      baseAmount,
      adminFee,
      discountAmount,
      totalAmount,
      method.code,
      method.label,
      paymentTarget,
      cleanPayer,
      payerEmail ? String(payerEmail).trim() : null,
      payerPhone ? String(payerPhone).trim() : null,
      notes ? String(notes).trim() : null,
      sopSnapshot,
      expiresAt,
      createdAt,
      createdAt
    );

    return shapeTransaction(this.findById(inserted.lastInsertRowid), school, activeMethods, sop);
  }

  confirmPayment(id, schoolId, {
    proofReference,
    proofNote,
    proofImage,
    paidAmountReported,
    transferDate,
  }) {
    const current = this.findById(id);
    if (!current || Number(current.school_id) !== Number(schoolId)) {
      const err = new Error('Transaksi tidak ditemukan pada sekolah ini.');
      err.statusCode = 404;
      throw err;
    }
    if (current.status === 'paid') {
      throw new Error('Transaksi ini sudah diverifikasi lunas.');
    }
    if (current.status === 'cancelled') {
      throw new Error('Transaksi yang sudah dibatalkan tidak dapat dikonfirmasi.');
    }

    const ref = String(proofReference || '').trim();
    const note = String(proofNote || '').trim();
    const img = proofImage ? String(proofImage).trim() : null;

    if (!img) {
      throw new Error('Unggah foto bukti transfer.');
    }
    let proofHash = null;
    if (img) {
      if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(img)) {
        throw new Error('Bukti transfer harus berupa gambar PNG, JPG, atau WEBP.');
      }
      if (img.length > 2000000) {
        throw new Error('Ukuran gambar bukti transfer maksimal 1,5 MB.');
      }
      const b64 = img.split(',')[1] || '';
      proofHash = crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex').slice(0, 24).toUpperCase();
    }

    const now = nowIso();
    this.db.prepare(`
      UPDATE school_transactions
      SET status = 'waiting_verification',
          proof_reference = COALESCE(?, proof_reference),
          proof_note = COALESCE(?, proof_note),
          proof_image = COALESCE(?, proof_image),
          proof_hash = COALESCE(?, proof_hash),
          paid_amount_reported = COALESCE(?, paid_amount_reported),
          transfer_date = COALESCE(?, transfer_date),
          rejection_reason = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(
      ref || null,
      note || null,
      img || null,
      proofHash,
      paidAmountReported ? parseInt(paidAmountReported, 10) : current.total_amount,
      transferDate ? String(transferDate).slice(0, 10) : now.slice(0, 10),
      now,
      id
    );

    return shapeTransaction(
      this.findById(id),
      null,
      this.listPaymentMethods({ includeInactive: true }),
      this.getSopConfig()
    );
  }

  cancelTransaction(id, schoolId) {
    const current = this.findById(id);
    if (!current || Number(current.school_id) !== Number(schoolId)) {
      const err = new Error('Transaksi tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    if (!['pending', 'rejected'].includes(current.status)) {
      throw new Error('Hanya tagihan yang belum diverifikasi yang dapat dibatalkan.');
    }
    this.db.prepare("UPDATE school_transactions SET status = 'cancelled', updated_at = ? WHERE id = ?")
      .run(nowIso(), id);
    return shapeTransaction(
      this.findById(id),
      null,
      this.listPaymentMethods({ includeInactive: true }),
      this.getSopConfig()
    );
  }

  verifyPaid(id, { verifiedBy = 'Superadmin', notes = null } = {}) {
    const current = this.findById(id);
    if (!current) return null;
    const methods = this.listPaymentMethods({ includeInactive: true });
    const sop = this.getSopConfig();
    if (current.status === 'paid') return shapeTransaction(current, null, methods, sop);
    if (current.status === 'cancelled') {
      throw new Error('Transaksi yang sudah dibatalkan tidak dapat diverifikasi.');
    }

    const now = nowIso();
    const shouldClearProof = Boolean(sop.autoDeleteProofOnVerify && current.proof_image);
    const run = this.db.transaction(() => {
      const activated = schoolModel.activatePro(current.school_id, {
        months: current.duration_months,
        planCode: current.plan_code,
        approvedBy: verifiedBy,
        notes: `Aktivasi paket ${current.plan_name} (${current.invoice_number})`,
      });

      this.db.prepare(`
        UPDATE school_transactions
        SET status = 'paid',
            paid_at = COALESCE(paid_at, ?),
            verified_by = ?,
            verified_at = ?,
            period_start = ?,
            period_end = ?,
            proof_image = CASE WHEN ? = 1 THEN NULL ELSE proof_image END,
            proof_cleared_at = CASE WHEN ? = 1 THEN ? ELSE proof_cleared_at END,
            rejection_reason = NULL,
            notes = COALESCE(?, notes),
            updated_at = ?
        WHERE id = ?
      `).run(
        now,
        verifiedBy,
        now,
        activated.periodStart,
        activated.periodEnd,
        shouldClearProof ? 1 : 0,
        shouldClearProof ? 1 : 0,
        now,
        notes || null,
        now,
        id
      );
    });
    run();

    return shapeTransaction(this.findById(id), null, methods, sop);
  }

  rejectTransaction(id, { verifiedBy = 'Superadmin', reason = 'Bukti pembayaran belum valid.' } = {}) {
    const current = this.findById(id);
    if (!current) return null;
    if (current.status === 'paid') {
      throw new Error('Transaksi yang sudah lunas tidak dapat ditolak.');
    }
    const now = nowIso();
    this.db.prepare(`
      UPDATE school_transactions
      SET status = 'rejected',
          verified_by = ?,
          verified_at = ?,
          rejection_reason = ?,
          updated_at = ?
      WHERE id = ?
    `).run(verifiedBy, now, String(reason || 'Bukti pembayaran belum sesuai.').trim(), now, id);
    return shapeTransaction(
      this.findById(id),
      null,
      this.listPaymentMethods({ includeInactive: true }),
      this.getSopConfig()
    );
  }
}

module.exports = new SubscriptionModel();
module.exports.PLANS = DEFAULT_PLANS;
module.exports.PAYMENT_METHODS = DEFAULT_PAYMENT_METHODS;
module.exports.DEFAULT_SOP_CONFIG = DEFAULT_SOP_CONFIG;
module.exports.FEATURE_CATALOG = FEATURE_CATALOG;
module.exports.shapeTransaction = shapeTransaction;
module.exports.formatBankTarget = formatBankTarget;
module.exports.isBankTransferMethod = isBankTransferMethod;
module.exports.computeProofHash = computeProofHash;
