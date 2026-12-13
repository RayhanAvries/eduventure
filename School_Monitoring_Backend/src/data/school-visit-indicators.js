/**
 * Misi awal Kidversa School Visit.
 * Admin dapat menambah, mengubah, menonaktifkan, atau menghapusnya.
 */
const DEFAULT_SCHOOL_VISIT_INDICATORS = [
  {
    code: 'SVI-01',
    name: 'Mengenali Risiko di Sekolah',
    description: 'Menyebutkan sumber bahaya dan tanda peringatan di lingkungan sekolah.',
    badgeName: 'Pengamat Risiko Terbaik',
    badgeColor: '#4E1D69',
    badgeSize: '5cm x 5cm',
    orderNum: 1,
  },
  {
    code: 'SVI-02',
    name: 'Mengikuti Arahan Keselamatan',
    description: 'Mendengarkan instruksi guru pemandu dan mengikuti prosedur dengan tertib.',
    badgeName: 'Komandan Evakuasi Terbaik',
    badgeColor: '#0D7A3E',
    badgeSize: '5cm x 5cm',
    orderNum: 2,
  },
  {
    code: 'SVI-03',
    name: 'Bekerja Sama dalam Simulasi',
    description: 'Berkolaborasi dengan teman saat simulasi dan menjaga keselamatan kelompok.',
    badgeName: 'Tim Mitigasi Terbaik',
    badgeColor: '#0369A1',
    badgeSize: '5cm x 5cm',
    orderNum: 3,
  },
  {
    code: 'SVI-04',
    name: 'Menjelaskan Tindakan Aman',
    description: 'Mampu menjelaskan langkah yang harus dilakukan saat keadaan darurat.',
    badgeName: 'Duta Keluarga Siaga Terbaik',
    badgeColor: '#B45309',
    badgeSize: '5cm x 5cm',
    orderNum: 4,
  },
];

module.exports = { DEFAULT_SCHOOL_VISIT_INDICATORS };
