/**
 * Kidversa School Eduventure Management.
 *
 * Satu sumber konstanta untuk branding, 4 layanan administrasi, 6 tahap alur
 * layanan, dan pembagian tugas mode pengelolaan wisata. Dibaca oleh
 * /api/v1/meta, portal pengelola wisata, panel Admin, guru, kepala sekolah,
 * dan orang tua sehingga istilahnya selalu sama.
 */

const BRAND = {
  name: 'Kidversa Eduventure',
  fullName: 'Kidversa School Eduventure Management',
  operator: 'Kidversa',
  program: 'Nino & Nina Eduventure',
  positioning: 'Administrative and Learning Experience Partner for Schools',
  positioningAlt: 'Education Adventure Management Partner',
  summary: 'Kidversa mengurus administrasi kunjungan Nino & Nina Eduventure. Guru fokus mendampingi anak.',
  roleBoundary: 'Sekolah tetap mendidik. Destinasi wisata tetap mengajar di lokasi. Kidversa mengurus administrasi, jadwal, dan dokumentasi.',
};

const SERVICES = [
  {
    code: 'registration_booking',
    title: 'School Registration & Booking',
    summary: 'Pendaftaran, verifikasi, dan penguncian jadwal.',
  },
  {
    code: 'visit_participant',
    title: 'Visit & Participant Management',
    summary: 'Peserta, panduan guru, perlengkapan, dan keselamatan.',
  },
  {
    code: 'learning_documentation',
    title: 'Learning Documentation',
    summary: 'Dokumentasi, rekap aktivitas, dan Eduventure Journey Digital.',
  },
  {
    code: 'school_relationship',
    title: 'School Relationship Management',
    summary: 'Kunjungan lanjutan, program tematik, dan komunitas.',
  },
];

const STAGES = [
  {
    key: 'inquiry',
    order: 1,
    title: 'School Inquiry',
    label: 'Informasi Program',
    summary: 'Sekolah melihat program, paket, dan jadwal.',
  },
  {
    key: 'registration_confirmation',
    order: 2,
    title: 'Registration & Confirmation',
    label: 'Pendaftaran & Konfirmasi',
    summary: 'Pengajuan diverifikasi dan jadwal dikunci.',
  },
  {
    key: 'pre_visit_prep',
    order: 3,
    title: 'Pre-Visit Preparation',
    label: 'Persiapan Kunjungan',
    summary: 'Panduan guru, peserta, perlengkapan, keselamatan.',
  },
  {
    key: 'eduventure_day',
    order: 4,
    title: 'Eduventure Day',
    label: 'Hari Kegiatan',
    summary: 'Wisata mengajar, Kidversa mengurus registrasi dan dokumentasi.',
  },
  {
    key: 'post_visit_record',
    order: 5,
    title: 'Post-Visit Learning Record',
    label: 'Catatan Pasca-Kunjungan',
    summary: 'Eduventure Journey Digital, rekap, dan rekomendasi.',
  },
  {
    key: 'school_engagement',
    order: 6,
    title: 'School Engagement',
    label: 'Hubungan Berkelanjutan',
    summary: 'Kunjungan berikutnya dan program lanjutan.',
  },
];

const STAGE_KEYS = STAGES.map((stage) => stage.key);

const MANAGEMENT_MODES = {
  self_managed: {
    key: 'self_managed',
    label: 'Dikelola Wisata',
    title: 'Dikelola Wisata',
    summary: 'Wisata mengurus semua kunjungan sekolah sendiri.',
    venueTasks: [
      'Menyetujui atau menolak pengajuan kunjungan sekolah',
      'Koordinasi jadwal dan informasi persiapan langsung dengan sekolah',
      'Check-in peserta dan penyelesaian kunjungan',
      'Edukasi lapangan dan penilaian misi bersama guru pendamping',
      'Menerbitkan raport kunjungan',
    ],
    kidversaTasks: [
      'Menyediakan platform pemesanan, surat permohonan, dan raport digital',
    ],
  },
  kidversa_managed: {
    key: 'kidversa_managed',
    label: 'Dikelola Kidversa',
    title: 'Dikelola Kidversa',
    summary: 'Kidversa mengurus administrasi. Wisata fokus mengajar.',
    venueTasks: [
      'Profil destinasi, paket, dan harga dasar',
      'Kuota jadwal kunjungan',
      'Misi stage dan materi edukasi',
      'Menjalankan edukasi lapangan pada Eduventure Day',
      'Penilaian misi bersama guru pendamping',
    ],
    kidversaTasks: [
      'Registration & Confirmation: verifikasi pengajuan, koordinasi jadwal, konfirmasi ke sekolah',
      'Pre-Visit Preparation: panduan guru, peserta final, perlengkapan, informasi keselamatan',
      'Eduventure Day: registrasi/check-in peserta dan dokumentasi program',
      'Post-Visit Learning Record: Eduventure Journey Digital, rekap aktivitas, rekomendasi lanjutan',
      'School Engagement: tindak lanjut dan program berkelanjutan dengan sekolah',
    ],
  },
};

const ENGAGEMENT_KINDS = {
  follow_up: 'Tindak Lanjut',
  next_visit: 'Rekomendasi Kunjungan Berikutnya',
  thematic_program: 'Program Tematik',
  community_activity: 'Aktivitas Komunitas',
};

const ENGAGEMENT_STATUSES = {
  planned: 'Direncanakan',
  contacted: 'Sudah Dihubungi',
  interested: 'Sekolah Berminat',
  scheduled: 'Terjadwal',
  done: 'Selesai',
  declined: 'Belum Berminat',
};

const DEFAULT_PRE_VISIT = {
  teacherGuide: 'Datang 15 menit sebelum jadwal dan lapor ke meja registrasi. Guru mendampingi kelompok anak '
    + 'sepanjang kegiatan; materi edukasi lapangan dipandu oleh destinasi wisata mitra.',
  equipment: ['Botol minum pribadi', 'Topi atau pelindung kepala', 'Pakaian dan sepatu yang nyaman', 'Kartu identitas peserta'],
  safetyInfo: [
    'Anak selalu berada di kelompok dan dalam pengawasan guru pendamping',
    'Kenali titik kumpul dan jalur evakuasi saat pengarahan awal',
    'Informasikan alergi atau kebutuhan khusus anak kepada tim sebelum kegiatan',
  ],
  childPrep: 'Sarapan sebelum berangkat, istirahat cukup, dan ceritakan singkat kegiatan yang akan diikuti.',
};

const DEFAULT_TASK_DIVISION = {
  venue: ['Edukasi lapangan sesuai misi stage', 'Penilaian misi bersama guru pendamping', 'Keamanan area destinasi'],
  kidversa: ['Registrasi dan check-in peserta', 'Administrasi peserta dan kehadiran', 'Dokumentasi program'],
};

module.exports = {
  BRAND,
  SERVICES,
  STAGES,
  STAGE_KEYS,
  MANAGEMENT_MODES,
  ENGAGEMENT_KINDS,
  ENGAGEMENT_STATUSES,
  DEFAULT_PRE_VISIT,
  DEFAULT_TASK_DIVISION,
};
