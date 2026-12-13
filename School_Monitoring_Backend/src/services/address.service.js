const fs = require('fs');
const path = require('path');

/**
 * AddressService - alamat bertingkat Indonesia:
 *   Negara > Provinsi > Kota/Kabupaten > Kecamatan > Kelurahan/Desa > Kode pos.
 *
 * Data kecamatan, kelurahan, dan kode pos berasal dari dataset terbuka
 * sooluh/kodepos (Apache-2.0), diringkas oleh scripts/build-postal-data.js ke
 * src/data/postal/kodepos-id.json (sekitar 83 ribu desa/kelurahan).
 * Berkas dimuat sekali saat pertama dipakai, lalu disimpan di memori.
 *
 * Catatan: dataset menggabungkan Kota dan Kabupaten yang namanya sama
 * (mis. Kota Bandung dan Kabupaten Bandung tercatat sebagai "Bandung"),
 * sehingga daftar kecamatan untuk keduanya digabung. Kode pos tetap tepat
 * karena ditentukan per kelurahan/desa.
 */

const DATA_FILE = path.join(__dirname, '..', 'data', 'postal', 'kodepos-id.json');

const PROVINCE_ALIASES = {
  'daerah istimewa yogyakarta': 'DI Yogyakarta',
  'di yogyakarta': 'DI Yogyakarta',
  yogyakarta: 'DI Yogyakarta',
  jakarta: 'DKI Jakarta',
  'dki jakarta': 'DKI Jakarta',
};

/** Ejaan berbeda antara dataset kode pos dan master wilayah. */
const REGENCY_ALIASES = {
  pahuwato: 'pohuwato',
};

function canonicalProvince(name) {
  const clean = String(name || '').trim();
  return PROVINCE_ALIASES[clean.toLowerCase()] || clean;
}

/** Kunci kab/kota: "Kota Bandung", "Kabupaten Bandung", "Bandung" -> "bandung". */
function postalKey(name) {
  let text = String(name || '').toLowerCase().trim();
  // buang awalan jenis wilayah (boleh berulang, mis. "Kota Administrasi ...")
  for (let i = 0; i < 3; i += 1) {
    text = text.replace(/^(kabupaten|kab\.?|kota|administrasi|adm\.?)\s+/, '');
  }
  text = text.replace(/\bdan\b/g, ' ').replace(/[^a-z0-9]/g, '');
  return REGENCY_ALIASES[text] || text;
}

let cache = null;

function load() {
  if (cache) return cache;
  if (!fs.existsSync(DATA_FILE)) {
    cache = { available: false, provinces: {}, byCode: new Map() };
    return cache;
  }
  const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const byCode = new Map();
  for (const [province, regencies] of Object.entries(raw.provinces || {})) {
    for (const [key, reg] of Object.entries(regencies)) {
      for (const [district, villages] of Object.entries(reg.districts)) {
        for (const [village, code] of villages) {
          const list = byCode.get(code) || [];
          list.push({ province, regencyKey: key, regency: reg.name, district, village, postalCode: code });
          byCode.set(code, list);
        }
      }
    }
  }
  cache = { available: true, source: raw.source, total: raw.total, provinces: raw.provinces || {}, byCode };
  return cache;
}

function isAvailable() {
  return load().available;
}

function findRegency(province, city) {
  const data = load();
  const prov = data.provinces[canonicalProvince(province)];
  if (!prov) return null;
  return prov[postalKey(city)] || null;
}

/** Daftar kecamatan untuk satu kota/kabupaten. */
function listDistricts(province, city) {
  const reg = findRegency(province, city);
  if (!reg) return [];
  return Object.keys(reg.districts).sort((a, b) => a.localeCompare(b, 'id'));
}

/** Daftar kelurahan/desa beserta kode posnya untuk satu kecamatan. */
function listVillages(province, city, district) {
  const reg = findRegency(province, city);
  if (!reg || !reg.districts[district]) return [];
  return reg.districts[district].map(([name, postalCode]) => ({ name, postalCode }));
}

/** Cari wilayah dari kode pos (5 digit). */
function lookupPostalCode(code) {
  const clean = String(code || '').trim();
  if (!/^\d{5}$/.test(clean)) return [];
  return (load().byCode.get(clean) || []).slice(0, 60);
}

/**
 * Validasi ringan untuk alamat Indonesia yang dikirim formulir.
 * Mengembalikan pesan galat (string) atau null bila valid / data tidak tersedia.
 */
function validateIndonesianAddress({ province, city, district, village, postalCode } = {}) {
  if (postalCode && !/^\d{5}$/.test(String(postalCode))) {
    return 'Kode pos harus 5 digit angka.';
  }
  if (!isAvailable() || !district || !village || !postalCode) return null;
  const match = listVillages(province, city, district).find((v) => v.name === village);
  if (match && match.postalCode !== String(postalCode)) {
    return `Kode pos ${postalCode} tidak sesuai untuk ${village}, ${district}. Kode pos yang benar: ${match.postalCode}.`;
  }
  return null;
}

/** Gabungkan bagian alamat menjadi satu baris yang rapi. */
function formatAddress({ street, village, district, city, province, postalCode, country } = {}) {
  const parts = [
    street,
    village ? `Kel./Desa ${village}` : '',
    district ? `Kec. ${district}` : '',
    city,
    [province, postalCode].filter(Boolean).join(' '),
    country && country !== 'Indonesia' ? country : '',
  ].map((p) => String(p || '').trim()).filter(Boolean);
  return parts.join(', ');
}

module.exports = {
  canonicalProvince,
  postalKey,
  isAvailable,
  listDistricts,
  listVillages,
  lookupPostalCode,
  validateIndonesianAddress,
  formatAddress,
};
