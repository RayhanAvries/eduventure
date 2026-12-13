/**
 * build-postal-data.js
 *
 * Mengubah dataset kode pos terbuka (sooluh/kodepos, lisensi Apache-2.0,
 * https://github.com/sooluh/kodepos, berkas data/kodepos.json) menjadi berkas
 * ringkas src/data/postal/kodepos-id.json yang dipakai API alamat.
 *
 * Pemakaian:
 *   node scripts/build-postal-data.js <jalur/ke/kodepos.json>
 *
 * Struktur hasil:
 *   { source, generatedAt, provinces: { "<Provinsi>": { "<kunci kab/kota>": {
 *       name, districts: { "<Kecamatan>": [["<Kelurahan/Desa>", "40115"], ...] } } } } }
 * Kunci kab/kota = nama dinormalisasi (lihat postalKey di address.service.js),
 * sehingga cocok dengan master wilayah src/data/indonesia-regions.js.
 */
const fs = require('fs');
const path = require('path');
const { postalKey, canonicalProvince } = require('../src/services/address.service');

const input = process.argv[2];
if (!input || !fs.existsSync(input)) {
  console.error('Berikan jalur kodepos.json. Contoh: node scripts/build-postal-data.js ./kodepos.json');
  process.exit(1);
}

const rows = JSON.parse(fs.readFileSync(input, 'utf8'));
const provinces = {};
let count = 0;
for (const row of rows) {
  const code = String(row.code || '').padStart(5, '0');
  if (!/^\d{5}$/.test(code) || !row.village || !row.district || !row.regency || !row.province) continue;
  const prov = canonicalProvince(row.province);
  const key = postalKey(row.regency);
  provinces[prov] = provinces[prov] || {};
  const reg = provinces[prov][key] || (provinces[prov][key] = { name: row.regency, districts: {} });
  const list = reg.districts[row.district] || (reg.districts[row.district] = []);
  list.push([row.village, code]);
  count += 1;
}

for (const prov of Object.values(provinces)) {
  for (const reg of Object.values(prov)) {
    for (const list of Object.values(reg.districts)) list.sort((a, b) => a[0].localeCompare(b[0], 'id'));
  }
}

const out = path.join(__dirname, '..', 'src', 'data', 'postal', 'kodepos-id.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({
  source: 'sooluh/kodepos (Apache-2.0) https://github.com/sooluh/kodepos',
  generatedAt: new Date().toISOString(),
  total: count,
  provinces,
}));
console.log(`Selesai: ${count} desa/kelurahan -> ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
