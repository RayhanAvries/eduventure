/**
 * Empat misi stage bawaan Raport Digital kunjungan wisata.
 *
 * Nama, deskripsi, dan badge setiap misi dapat diubah pemilik wisata.
 * Raport kunjungan tidak memakai AI.
 */
const DEFAULT_INDICATORS = [
  {
    code: 'M1',
    name: 'Mengalami dan Mengenali',
    description: 'Anak dikenalkan pada situasi gempa melalui dongeng digital interaktif Nino dan Nina, simulasi sederhana, dan pengenalan tanda-tanda gempa.',
    stage: 'Experience',
    category: 'Kesiapsiagaan',
    sortOrder: 1,
    badgeName: 'Penjelajah Gempa',
    badgeIcon: '1',
    badgeColor: '#F59E0B',
  },
  {
    code: 'M2',
    name: 'Berinteraksi dan Terlibat',
    description: 'Anak berinteraksi dengan permainan, memilih tindakan aman, menjawab tantangan, serta mengenali benda-benda yang diperlukan saat keadaan darurat.',
    stage: 'Engage',
    category: 'Kesiapsiagaan',
    sortOrder: 2,
    badgeName: 'Pemain Siaga',
    badgeIcon: '2',
    badgeColor: '#3B82F6',
  },
  {
    code: 'M3',
    name: 'Memahami Konsep',
    description: 'Anak memahami langkah mitigasi gempa, seperti berlindung, melindungi kepala, mengenali jalur evakuasi, serta memahami fungsi isi Tas Siaga.',
    stage: 'Conceptualize',
    category: 'Kesiapsiagaan',
    sortOrder: 3,
    badgeName: 'Pemikir Tanggap',
    badgeIcon: '3',
    badgeColor: '#8B5CF6',
  },
  {
    code: 'M4',
    name: 'Mempraktikkan',
    description: 'Anak mempraktikkan apa yang telah dipelajari melalui simulasi berlindung, evakuasi, penggunaan perlengkapan Tas Siaga, dan aktivitas praktik langsung.',
    stage: 'Apply',
    category: 'Kesiapsiagaan',
    sortOrder: 4,
    badgeName: 'Praktisi Siaga',
    badgeIcon: '4',
    badgeColor: '#10B981',
  },
];

const STAGE_META = {
  Experience: { label: 'Pengalaman Awal', short: 'Mengalami dan mengenali' },
  Engage: { label: 'Keterlibatan Aktif', short: 'Berinteraksi dan terlibat' },
  Conceptualize: { label: 'Pemahaman Konsep', short: 'Memahami konsep' },
  Apply: { label: 'Penerapan Tindakan', short: 'Mempraktikkan' },
};

const SCALE_LABELS = [
  'Belum Mampu',
  'Mulai Berkembang',
  'Berkembang Sesuai Harapan',
  'Berkembang Sangat Baik',
];

module.exports = { DEFAULT_INDICATORS, STAGE_META, SCALE_LABELS };
