/**
 * build-regions-frontend.js
 *
 * Menyalin master wilayah (src/data/indonesia-regions.js) ke frontend sebagai
 * modul ES agar formulir dapat mencari kota tanpa memanggil API.
 * Jalankan ulang bila data wilayah backend berubah:
 *   node scripts/build-regions-frontend.js
 */
const fs = require('fs');
const path = require('path');
const { PROVINCES, TOTALS } = require('../src/data/indonesia-regions');

const target = path.resolve(__dirname, '..', '..', 'School_Monitoring_Frontend', 'src', 'data', 'indonesia-regions.js');
fs.mkdirSync(path.dirname(target), { recursive: true });

const compact = PROVINCES.map((p) => ({
  name: p.name,
  capital: p.capital,
  lat: p.lat,
  lng: p.lng,
  kab: p.kab,
  kota: p.kota,
}));

const body = `/**
 * Master wilayah Indonesia (${TOTALS.provinces} provinsi, ${TOTALS.regencies} kabupaten, ${TOTALS.cities} kota = ${TOTALS.all}).
 * BERKAS INI DIBUAT OTOMATIS dari School_Monitoring_Backend/src/data/indonesia-regions.js
 * oleh scripts/build-regions-frontend.js. Jangan diedit manual.
 */
export const PROVINCES = ${JSON.stringify(compact)};

export const REGENCIES = PROVINCES.flatMap((p) => [
  ...p.kab.map((name) => ({ name, type: 'Kabupaten', label: 'Kabupaten ' + name, province: p.name, lat: p.lat, lng: p.lng })),
  ...p.kota.map((name) => ({ name, type: 'Kota', label: 'Kota ' + name, province: p.name, lat: p.lat, lng: p.lng })),
]);

export const TOTALS = ${JSON.stringify(TOTALS)};

function normalize(text) {
  return String(text || '').toLowerCase().replace(/^(kabupaten|kab\\.?|kota)\\s+/, '').replace(/\\s+/g, ' ').trim();
}

/** Cari kabupaten/kota; hasil yang diawali kata kunci tampil lebih dulu. */
export function searchRegions(q = '', province = '', limit = 12) {
  const needle = normalize(q);
  const prov = String(province || '').toLowerCase();
  const rows = REGENCIES.filter((r) => (!prov || r.province.toLowerCase() === prov)
    && (!needle || normalize(r.name).includes(needle) || r.label.toLowerCase().includes(needle)));
  if (needle) {
    rows.sort((a, b) => (normalize(a.name).startsWith(needle) ? 0 : 1) - (normalize(b.name).startsWith(needle) ? 0 : 1)
      || a.label.localeCompare(b.label, 'id'));
  }
  return rows.slice(0, limit);
}

export function findProvince(name) {
  const key = String(name || '').toLowerCase();
  return PROVINCES.find((p) => p.name.toLowerCase() === key) || null;
}

/** Cocokkan teks kota bebas ("bandung", "Kota Bandung") ke wilayah resmi. */
export function findRegion(label, province = '') {
  const key = String(label || '').trim().toLowerCase();
  if (!key) return null;
  const pool = province ? REGENCIES.filter((r) => r.province.toLowerCase() === String(province).toLowerCase()) : REGENCIES;
  return pool.find((r) => r.label.toLowerCase() === key) || pool.find((r) => normalize(r.name) === normalize(key)) || null;
}

/** Titik tengah peta untuk sebuah kota/provinsi (ibu kota provinsi). */
export function regionCenter(cityLabel = '', province = '') {
  const region = findRegion(cityLabel, province);
  const prov = findProvince(province || (region ? region.province : ''));
  if (prov) return { lat: prov.lat, lng: prov.lng, zoom: region ? 10 : 8 };
  return { lat: -2.5, lng: 118, zoom: 5 };
}
`;

fs.writeFileSync(target, body);
console.log(`Ditulis: ${target} (${TOTALS.all} wilayah)`);
