/**
 * Topik edukasi yang dapat dipilih guru pemandu sesuai keahlian & wilayah.
 *
 * `provinces` kosong = relevan di seluruh Indonesia. Bila diisi, topik
 * ditandai "disarankan" untuk provinsi tersebut (risiko bencana / kekhasan
 * wilayah), tetapi tetap boleh dipilih guru pemandu dari wilayah lain.
 */

const SEISMIC = [
  'Aceh', 'Sumatera Utara', 'Sumatera Barat', 'Bengkulu', 'Lampung', 'Banten', 'Jawa Barat',
  'Jawa Tengah', 'DI Yogyakarta', 'Jawa Timur', 'Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur',
  'Sulawesi Utara', 'Sulawesi Tengah', 'Sulawesi Barat', 'Gorontalo', 'Maluku', 'Maluku Utara',
  'Papua', 'Papua Barat', 'Papua Barat Daya', 'Papua Tengah', 'Papua Pegunungan',
];

const VOLCANIC = [
  'Sumatera Utara', 'Sumatera Barat', 'Jambi', 'Bengkulu', 'Lampung', 'Jawa Barat', 'Jawa Tengah',
  'DI Yogyakarta', 'Jawa Timur', 'Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur',
  'Sulawesi Utara', 'Maluku', 'Maluku Utara',
];

const PEATLAND = [
  'Riau', 'Jambi', 'Sumatera Selatan', 'Kalimantan Barat', 'Kalimantan Tengah',
  'Kalimantan Selatan', 'Kalimantan Timur',
];

const COASTAL = [
  'Kepulauan Riau', 'Kepulauan Bangka Belitung', 'Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur',
  'Sulawesi Utara', 'Sulawesi Tenggara', 'Maluku', 'Maluku Utara', 'Papua Barat Daya', 'Papua Barat',
  'Aceh', 'Sumatera Barat', 'Bengkulu',
];

const TOPICS = [
  { code: 'GEMPA-TSUNAMI', name: 'Gempa & Tsunami', description: 'Lindungi kepala, jauhi kaca, dan evakuasi ke tempat tinggi.', provinces: SEISMIC },
  { code: 'BANJIR-CUACA', name: 'Banjir & Cuaca Ekstrem', description: 'Kenali tanda bahaya hujan lebat, banjir, dan angin kencang.', provinces: [] },
  { code: 'KEBAKARAN-EVAKUASI', name: 'Kebakaran & Evakuasi Sekolah', description: 'Latihan jalur evakuasi, titik kumpul, dan cara aman keluar gedung.', provinces: [] },
  { code: 'GUNUNG-API', name: 'Gunung Api & Erupsi', description: 'Masker, abu vulkanik, dan rute menjauh dari zona bahaya.', provinces: VOLCANIC },
  { code: 'TANAH-LONGSOR', name: 'Tanah Longsor', description: 'Kenali lereng rawan dan tanda awal tanah bergerak.', provinces: [] },
  { code: 'KARHUTLA-ASAP', name: 'Kebakaran Hutan & Kabut Asap', description: 'Menjaga pernapasan dan kebiasaan tidak membakar sampah.', provinces: PEATLAND },
  { code: 'LAUT-PESISIR', name: 'Keselamatan Laut & Pesisir', description: 'Aman bermain di pantai, arus balik, dan pelampung.', provinces: COASTAL },
  { code: 'ALAM-KONSERVASI', name: 'Eduwisata Alam & Konservasi', description: 'Cinta lingkungan, menanam, dan menjaga satwa.', provinces: [] },
  { code: 'KARAKTER-PEMIMPIN', name: 'Karakter & Kepemimpinan Anak', description: 'Disiplin, berani, peduli, dan bertanggung jawab lewat permainan.', provinces: [] },
  { code: 'P3K-ANAK', name: 'Pertolongan Pertama Anak', description: 'Luka ringan, mimisan, dan kapan harus memanggil orang dewasa.', provinces: [] },
];

const TOPIC_CODES = new Set(TOPICS.map((t) => t.code));

/** Daftar topik dengan penanda `recommended` untuk provinsi tertentu. */
function topicsForRegion(province = '') {
  const prov = String(province || '').trim().toLowerCase();
  return TOPICS
    .map((t) => ({
      code: t.code,
      name: t.name,
      description: t.description,
      recommended: t.provinces.length === 0 || (prov && t.provinces.some((p) => p.toLowerCase() === prov)),
      regionSpecific: t.provinces.length > 0,
    }))
    .sort((a, b) => Number(b.recommended && b.regionSpecific) - Number(a.recommended && a.regionSpecific));
}

function sanitizeTopicCodes(input) {
  const list = Array.isArray(input) ? input : [];
  return [...new Set(list.map((c) => String(c || '').trim().toUpperCase()).filter((c) => TOPIC_CODES.has(c)))];
}

function topicName(code) {
  const t = TOPICS.find((x) => x.code === code);
  return t ? t.name : code;
}

module.exports = { TOPICS, topicsForRegion, sanitizeTopicCodes, topicName };
