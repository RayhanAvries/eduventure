/**
 * Master wilayah Indonesia: 38 provinsi, 416 kabupaten, 98 kota (514 total).
 *
 * Dipakai oleh:
 *   - GET /api/v1/regions               (pencarian kota/kabupaten)
 *   - GET /api/v1/regions/provinces     (daftar provinsi + koordinat ibu kota)
 *   - validasi wilayah guru pemandu & venue
 * Salinan untuk frontend ada di School_Monitoring_Frontend/src/data/indonesia-regions.js
 * (dibuat dari file ini oleh scripts/build-regions-frontend.js).
 *
 * Koordinat ibu kota provinsi dipakai sebagai titik awal peta bila koordinat
 * kota tertentu belum tersedia.
 */

const PROVINCES = [
  {
    name: 'Aceh', capital: 'Banda Aceh', lat: 5.55, lng: 95.32,
    kab: ['Aceh Barat', 'Aceh Barat Daya', 'Aceh Besar', 'Aceh Jaya', 'Aceh Selatan', 'Aceh Singkil', 'Aceh Tamiang', 'Aceh Tengah', 'Aceh Tenggara', 'Aceh Timur', 'Aceh Utara', 'Bener Meriah', 'Bireuen', 'Gayo Lues', 'Nagan Raya', 'Pidie', 'Pidie Jaya', 'Simeulue'],
    kota: ['Banda Aceh', 'Langsa', 'Lhokseumawe', 'Sabang', 'Subulussalam'],
  },
  {
    name: 'Sumatera Utara', capital: 'Medan', lat: 3.59, lng: 98.67,
    kab: ['Asahan', 'Batu Bara', 'Dairi', 'Deli Serdang', 'Humbang Hasundutan', 'Karo', 'Labuhanbatu', 'Labuhanbatu Selatan', 'Labuhanbatu Utara', 'Langkat', 'Mandailing Natal', 'Nias', 'Nias Barat', 'Nias Selatan', 'Nias Utara', 'Padang Lawas', 'Padang Lawas Utara', 'Pakpak Bharat', 'Samosir', 'Serdang Bedagai', 'Simalungun', 'Tapanuli Selatan', 'Tapanuli Tengah', 'Tapanuli Utara', 'Toba'],
    kota: ['Binjai', 'Gunungsitoli', 'Medan', 'Padangsidimpuan', 'Pematangsiantar', 'Sibolga', 'Tanjungbalai', 'Tebing Tinggi'],
  },
  {
    name: 'Sumatera Barat', capital: 'Padang', lat: -0.95, lng: 100.35,
    kab: ['Agam', 'Dharmasraya', 'Kepulauan Mentawai', 'Lima Puluh Kota', 'Padang Pariaman', 'Pasaman', 'Pasaman Barat', 'Pesisir Selatan', 'Sijunjung', 'Solok', 'Solok Selatan', 'Tanah Datar'],
    kota: ['Bukittinggi', 'Padang', 'Padang Panjang', 'Pariaman', 'Payakumbuh', 'Sawahlunto', 'Solok'],
  },
  {
    name: 'Riau', capital: 'Pekanbaru', lat: 0.51, lng: 101.45,
    kab: ['Bengkalis', 'Indragiri Hilir', 'Indragiri Hulu', 'Kampar', 'Kepulauan Meranti', 'Kuantan Singingi', 'Pelalawan', 'Rokan Hilir', 'Rokan Hulu', 'Siak'],
    kota: ['Dumai', 'Pekanbaru'],
  },
  {
    name: 'Jambi', capital: 'Jambi', lat: -1.61, lng: 103.61,
    kab: ['Batanghari', 'Bungo', 'Kerinci', 'Merangin', 'Muaro Jambi', 'Sarolangun', 'Tanjung Jabung Barat', 'Tanjung Jabung Timur', 'Tebo'],
    kota: ['Jambi', 'Sungai Penuh'],
  },
  {
    name: 'Sumatera Selatan', capital: 'Palembang', lat: -2.99, lng: 104.76,
    kab: ['Banyuasin', 'Empat Lawang', 'Lahat', 'Muara Enim', 'Musi Banyuasin', 'Musi Rawas', 'Musi Rawas Utara', 'Ogan Ilir', 'Ogan Komering Ilir', 'Ogan Komering Ulu', 'Ogan Komering Ulu Selatan', 'Ogan Komering Ulu Timur', 'Penukal Abab Lematang Ilir'],
    kota: ['Lubuklinggau', 'Pagar Alam', 'Palembang', 'Prabumulih'],
  },
  {
    name: 'Bengkulu', capital: 'Bengkulu', lat: -3.8, lng: 102.27,
    kab: ['Bengkulu Selatan', 'Bengkulu Tengah', 'Bengkulu Utara', 'Kaur', 'Kepahiang', 'Lebong', 'Mukomuko', 'Rejang Lebong', 'Seluma'],
    kota: ['Bengkulu'],
  },
  {
    name: 'Lampung', capital: 'Bandar Lampung', lat: -5.43, lng: 105.26,
    kab: ['Lampung Barat', 'Lampung Selatan', 'Lampung Tengah', 'Lampung Timur', 'Lampung Utara', 'Mesuji', 'Pesawaran', 'Pesisir Barat', 'Pringsewu', 'Tanggamus', 'Tulang Bawang', 'Tulang Bawang Barat', 'Way Kanan'],
    kota: ['Bandar Lampung', 'Metro'],
  },
  {
    name: 'Kepulauan Bangka Belitung', capital: 'Pangkalpinang', lat: -2.13, lng: 106.11,
    kab: ['Bangka', 'Bangka Barat', 'Bangka Selatan', 'Bangka Tengah', 'Belitung', 'Belitung Timur'],
    kota: ['Pangkalpinang'],
  },
  {
    name: 'Kepulauan Riau', capital: 'Tanjungpinang', lat: 0.92, lng: 104.45,
    kab: ['Bintan', 'Karimun', 'Kepulauan Anambas', 'Lingga', 'Natuna'],
    kota: ['Batam', 'Tanjungpinang'],
  },
  {
    name: 'DKI Jakarta', capital: 'Jakarta Pusat', lat: -6.18, lng: 106.83,
    kab: ['Kepulauan Seribu'],
    kota: ['Jakarta Barat', 'Jakarta Pusat', 'Jakarta Selatan', 'Jakarta Timur', 'Jakarta Utara'],
  },
  {
    name: 'Jawa Barat', capital: 'Bandung', lat: -6.92, lng: 107.61,
    kab: ['Bandung', 'Bandung Barat', 'Bekasi', 'Bogor', 'Ciamis', 'Cianjur', 'Cirebon', 'Garut', 'Indramayu', 'Karawang', 'Kuningan', 'Majalengka', 'Pangandaran', 'Purwakarta', 'Subang', 'Sukabumi', 'Sumedang', 'Tasikmalaya'],
    kota: ['Bandung', 'Banjar', 'Bekasi', 'Bogor', 'Cimahi', 'Cirebon', 'Depok', 'Sukabumi', 'Tasikmalaya'],
  },
  {
    name: 'Jawa Tengah', capital: 'Semarang', lat: -6.97, lng: 110.42,
    kab: ['Banjarnegara', 'Banyumas', 'Batang', 'Blora', 'Boyolali', 'Brebes', 'Cilacap', 'Demak', 'Grobogan', 'Jepara', 'Karanganyar', 'Kebumen', 'Kendal', 'Klaten', 'Kudus', 'Magelang', 'Pati', 'Pekalongan', 'Pemalang', 'Purbalingga', 'Purworejo', 'Rembang', 'Semarang', 'Sragen', 'Sukoharjo', 'Tegal', 'Temanggung', 'Wonogiri', 'Wonosobo'],
    kota: ['Magelang', 'Pekalongan', 'Salatiga', 'Semarang', 'Surakarta', 'Tegal'],
  },
  {
    name: 'DI Yogyakarta', capital: 'Yogyakarta', lat: -7.8, lng: 110.37,
    kab: ['Bantul', 'Gunungkidul', 'Kulon Progo', 'Sleman'],
    kota: ['Yogyakarta'],
  },
  {
    name: 'Jawa Timur', capital: 'Surabaya', lat: -7.25, lng: 112.75,
    kab: ['Bangkalan', 'Banyuwangi', 'Blitar', 'Bojonegoro', 'Bondowoso', 'Gresik', 'Jember', 'Jombang', 'Kediri', 'Lamongan', 'Lumajang', 'Madiun', 'Magetan', 'Malang', 'Mojokerto', 'Nganjuk', 'Ngawi', 'Pacitan', 'Pamekasan', 'Pasuruan', 'Ponorogo', 'Probolinggo', 'Sampang', 'Sidoarjo', 'Situbondo', 'Sumenep', 'Trenggalek', 'Tuban', 'Tulungagung'],
    kota: ['Batu', 'Blitar', 'Kediri', 'Madiun', 'Malang', 'Mojokerto', 'Pasuruan', 'Probolinggo', 'Surabaya'],
  },
  {
    name: 'Banten', capital: 'Serang', lat: -6.12, lng: 106.15,
    kab: ['Lebak', 'Pandeglang', 'Serang', 'Tangerang'],
    kota: ['Cilegon', 'Serang', 'Tangerang', 'Tangerang Selatan'],
  },
  {
    name: 'Bali', capital: 'Denpasar', lat: -8.65, lng: 115.22,
    kab: ['Badung', 'Bangli', 'Buleleng', 'Gianyar', 'Jembrana', 'Karangasem', 'Klungkung', 'Tabanan'],
    kota: ['Denpasar'],
  },
  {
    name: 'Nusa Tenggara Barat', capital: 'Mataram', lat: -8.58, lng: 116.12,
    kab: ['Bima', 'Dompu', 'Lombok Barat', 'Lombok Tengah', 'Lombok Timur', 'Lombok Utara', 'Sumbawa', 'Sumbawa Barat'],
    kota: ['Bima', 'Mataram'],
  },
  {
    name: 'Nusa Tenggara Timur', capital: 'Kupang', lat: -10.18, lng: 123.6,
    kab: ['Alor', 'Belu', 'Ende', 'Flores Timur', 'Kupang', 'Lembata', 'Malaka', 'Manggarai', 'Manggarai Barat', 'Manggarai Timur', 'Nagekeo', 'Ngada', 'Rote Ndao', 'Sabu Raijua', 'Sikka', 'Sumba Barat', 'Sumba Barat Daya', 'Sumba Tengah', 'Sumba Timur', 'Timor Tengah Selatan', 'Timor Tengah Utara'],
    kota: ['Kupang'],
  },
  {
    name: 'Kalimantan Barat', capital: 'Pontianak', lat: -0.03, lng: 109.33,
    kab: ['Bengkayang', 'Kapuas Hulu', 'Kayong Utara', 'Ketapang', 'Kubu Raya', 'Landak', 'Melawi', 'Mempawah', 'Sambas', 'Sanggau', 'Sekadau', 'Sintang'],
    kota: ['Pontianak', 'Singkawang'],
  },
  {
    name: 'Kalimantan Tengah', capital: 'Palangka Raya', lat: -2.21, lng: 113.92,
    kab: ['Barito Selatan', 'Barito Timur', 'Barito Utara', 'Gunung Mas', 'Kapuas', 'Katingan', 'Kotawaringin Barat', 'Kotawaringin Timur', 'Lamandau', 'Murung Raya', 'Pulang Pisau', 'Seruyan', 'Sukamara'],
    kota: ['Palangka Raya'],
  },
  {
    name: 'Kalimantan Selatan', capital: 'Banjarbaru', lat: -3.44, lng: 114.83,
    kab: ['Balangan', 'Banjar', 'Barito Kuala', 'Hulu Sungai Selatan', 'Hulu Sungai Tengah', 'Hulu Sungai Utara', 'Kotabaru', 'Tabalong', 'Tanah Bumbu', 'Tanah Laut', 'Tapin'],
    kota: ['Banjarbaru', 'Banjarmasin'],
  },
  {
    name: 'Kalimantan Timur', capital: 'Samarinda', lat: -0.5, lng: 117.15,
    kab: ['Berau', 'Kutai Barat', 'Kutai Kartanegara', 'Kutai Timur', 'Mahakam Ulu', 'Paser', 'Penajam Paser Utara'],
    kota: ['Balikpapan', 'Bontang', 'Samarinda'],
  },
  {
    name: 'Kalimantan Utara', capital: 'Tanjung Selor', lat: 2.84, lng: 117.37,
    kab: ['Bulungan', 'Malinau', 'Nunukan', 'Tana Tidung'],
    kota: ['Tarakan'],
  },
  {
    name: 'Sulawesi Utara', capital: 'Manado', lat: 1.47, lng: 124.84,
    kab: ['Bolaang Mongondow', 'Bolaang Mongondow Selatan', 'Bolaang Mongondow Timur', 'Bolaang Mongondow Utara', 'Kepulauan Sangihe', 'Kepulauan Siau Tagulandang Biaro', 'Kepulauan Talaud', 'Minahasa', 'Minahasa Selatan', 'Minahasa Tenggara', 'Minahasa Utara'],
    kota: ['Bitung', 'Kotamobagu', 'Manado', 'Tomohon'],
  },
  {
    name: 'Sulawesi Tengah', capital: 'Palu', lat: -0.9, lng: 119.87,
    kab: ['Banggai', 'Banggai Kepulauan', 'Banggai Laut', 'Buol', 'Donggala', 'Morowali', 'Morowali Utara', 'Parigi Moutong', 'Poso', 'Sigi', 'Tojo Una-Una', 'Tolitoli'],
    kota: ['Palu'],
  },
  {
    name: 'Sulawesi Selatan', capital: 'Makassar', lat: -5.15, lng: 119.43,
    kab: ['Bantaeng', 'Barru', 'Bone', 'Bulukumba', 'Enrekang', 'Gowa', 'Jeneponto', 'Kepulauan Selayar', 'Luwu', 'Luwu Timur', 'Luwu Utara', 'Maros', 'Pangkajene dan Kepulauan', 'Pinrang', 'Sidenreng Rappang', 'Sinjai', 'Soppeng', 'Takalar', 'Tana Toraja', 'Toraja Utara', 'Wajo'],
    kota: ['Makassar', 'Palopo', 'Parepare'],
  },
  {
    name: 'Sulawesi Tenggara', capital: 'Kendari', lat: -3.97, lng: 122.51,
    kab: ['Bombana', 'Buton', 'Buton Selatan', 'Buton Tengah', 'Buton Utara', 'Kolaka', 'Kolaka Timur', 'Kolaka Utara', 'Konawe', 'Konawe Kepulauan', 'Konawe Selatan', 'Konawe Utara', 'Muna', 'Muna Barat', 'Wakatobi'],
    kota: ['Baubau', 'Kendari'],
  },
  {
    name: 'Gorontalo', capital: 'Gorontalo', lat: 0.54, lng: 123.06,
    kab: ['Boalemo', 'Bone Bolango', 'Gorontalo', 'Gorontalo Utara', 'Pohuwato'],
    kota: ['Gorontalo'],
  },
  {
    name: 'Sulawesi Barat', capital: 'Mamuju', lat: -2.68, lng: 118.89,
    kab: ['Majene', 'Mamasa', 'Mamuju', 'Mamuju Tengah', 'Pasangkayu', 'Polewali Mandar'],
    kota: [],
  },
  {
    name: 'Maluku', capital: 'Ambon', lat: -3.7, lng: 128.18,
    kab: ['Buru', 'Buru Selatan', 'Kepulauan Aru', 'Kepulauan Tanimbar', 'Maluku Barat Daya', 'Maluku Tengah', 'Maluku Tenggara', 'Seram Bagian Barat', 'Seram Bagian Timur'],
    kota: ['Ambon', 'Tual'],
  },
  {
    name: 'Maluku Utara', capital: 'Sofifi', lat: 0.74, lng: 127.56,
    kab: ['Halmahera Barat', 'Halmahera Selatan', 'Halmahera Tengah', 'Halmahera Timur', 'Halmahera Utara', 'Kepulauan Sula', 'Pulau Morotai', 'Pulau Taliabu'],
    kota: ['Ternate', 'Tidore Kepulauan'],
  },
  {
    name: 'Papua', capital: 'Jayapura', lat: -2.53, lng: 140.72,
    kab: ['Biak Numfor', 'Jayapura', 'Keerom', 'Kepulauan Yapen', 'Mamberamo Raya', 'Sarmi', 'Supiori', 'Waropen'],
    kota: ['Jayapura'],
  },
  {
    name: 'Papua Barat', capital: 'Manokwari', lat: -0.86, lng: 134.06,
    kab: ['Fakfak', 'Kaimana', 'Manokwari', 'Manokwari Selatan', 'Pegunungan Arfak', 'Teluk Bintuni', 'Teluk Wondama'],
    kota: [],
  },
  {
    name: 'Papua Selatan', capital: 'Merauke', lat: -8.49, lng: 140.4,
    kab: ['Asmat', 'Boven Digoel', 'Mappi', 'Merauke'],
    kota: [],
  },
  {
    name: 'Papua Tengah', capital: 'Nabire', lat: -3.37, lng: 135.5,
    kab: ['Deiyai', 'Dogiyai', 'Intan Jaya', 'Mimika', 'Nabire', 'Paniai', 'Puncak', 'Puncak Jaya'],
    kota: [],
  },
  {
    name: 'Papua Pegunungan', capital: 'Wamena', lat: -4.1, lng: 138.94,
    kab: ['Jayawijaya', 'Lanny Jaya', 'Mamberamo Tengah', 'Nduga', 'Pegunungan Bintang', 'Tolikara', 'Yahukimo', 'Yalimo'],
    kota: [],
  },
  {
    name: 'Papua Barat Daya', capital: 'Sorong', lat: -0.88, lng: 131.26,
    kab: ['Maybrat', 'Raja Ampat', 'Sorong', 'Sorong Selatan', 'Tambrauw'],
    kota: ['Sorong'],
  },
];

/** Daftar datar 514 kabupaten/kota. `label` dipakai untuk tampilan & simpan. */
const REGENCIES = PROVINCES.flatMap((p) => [
  ...p.kab.map((name) => ({ name, type: 'Kabupaten', label: `Kabupaten ${name}`, province: p.name, lat: p.lat, lng: p.lng })),
  ...p.kota.map((name) => ({ name, type: 'Kota', label: `Kota ${name}`, province: p.name, lat: p.lat, lng: p.lng })),
]);

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/^(kabupaten|kab\.?|kota)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function listProvinces() {
  return PROVINCES.map((p) => ({
    name: p.name,
    capital: p.capital,
    lat: p.lat,
    lng: p.lng,
    regencyCount: p.kab.length,
    cityCount: p.kota.length,
  }));
}

/** Cari kabupaten/kota. q kosong + province => semua wilayah provinsi tsb. */
function searchRegions({ q = '', province = '', limit = 30 } = {}) {
  const needle = normalize(q);
  const prov = String(province || '').trim().toLowerCase();
  const max = Math.max(1, Math.min(600, parseInt(limit, 10) || 30));
  const rows = REGENCIES.filter((r) => {
    if (prov && r.province.toLowerCase() !== prov) return false;
    if (!needle) return true;
    return normalize(r.name).includes(needle) || r.label.toLowerCase().includes(needle);
  });
  // Yang diawali kata kunci tampil lebih dulu.
  if (needle) {
    rows.sort((a, b) => {
      const aw = normalize(a.name).startsWith(needle) ? 0 : 1;
      const bw = normalize(b.name).startsWith(needle) ? 0 : 1;
      return aw - bw || a.label.localeCompare(b.label, 'id');
    });
  }
  return rows.slice(0, max);
}

function findProvince(name) {
  const key = String(name || '').trim().toLowerCase();
  return PROVINCES.find((p) => p.name.toLowerCase() === key) || null;
}

/** Cocokkan teks kota bebas (mis. "Kota Bandung", "bandung") ke wilayah resmi. */
function findRegion(label, province = '') {
  const key = String(label || '').trim().toLowerCase();
  if (!key) return null;
  const pool = province ? REGENCIES.filter((r) => r.province.toLowerCase() === String(province).toLowerCase()) : REGENCIES;
  return pool.find((r) => r.label.toLowerCase() === key)
    || pool.find((r) => normalize(r.name) === normalize(key))
    || null;
}

module.exports = {
  PROVINCES,
  REGENCIES,
  listProvinces,
  searchRegions,
  findProvince,
  findRegion,
  TOTALS: {
    provinces: PROVINCES.length,
    regencies: PROVINCES.reduce((s, p) => s + p.kab.length, 0),
    cities: PROVINCES.reduce((s, p) => s + p.kota.length, 0),
    all: REGENCIES.length,
  },
};
