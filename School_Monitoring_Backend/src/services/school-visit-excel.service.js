const ExcelJS = require('exceljs');

/**
 * Template Excel peserta Kidversa School Visit (ekspor & impor).
 *   mode 'school' : data anak sekolah (Nama, L/P, Kelas, NISN, Orang Tua, HP, Ikut)
 *   mode 'user'   : peserta komunitas/umum (Nama, L/P, Umur)
 */

const COLUMNS = {
  school: [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Nama Lengkap', key: 'name', width: 34 },
    { header: 'Jenis Kelamin', key: 'gender', width: 16 },
    { header: 'Kelas', key: 'className', width: 12 },
    { header: 'NISN', key: 'nisn', width: 16 },
    { header: 'Nama Orang Tua', key: 'parentName', width: 26 },
    { header: 'No HP Orang Tua', key: 'parentPhone', width: 18 },
    { header: 'Ikut School Visit', key: 'join', width: 18 },
  ],
  user: [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Nama Lengkap', key: 'name', width: 36 },
    { header: 'Jenis Kelamin', key: 'gender', width: 16 },
    { header: 'Umur', key: 'age', width: 10 },
  ],
};

const HELP = {
  school: [
    'Cara mengisi data anak Kidversa School Visit',
    '1. Satu baris untuk satu anak di lembar "Data Anak", mulai baris 2.',
    '2. Jenis Kelamin: Laki-laki / Perempuan (boleh L / P).',
    '3. Kelas: harus sama dengan nama kelas di sekolah (contoh 5A).',
    '4. Ikut School Visit: Ya untuk anak yang ikut, Tidak untuk yang tidak ikut.',
    '5. Anak yang belum terdaftar akan ditambahkan otomatis ke kelasnya saat diunggah.',
    '6. Hapus baris contoh sebelum mengunggah.',
  ],
  user: [
    'Cara mengisi data peserta Kidversa School Visit',
    '1. Satu baris untuk satu peserta di lembar "Peserta", mulai baris 2.',
    '2. Jenis Kelamin: Laki-laki / Perempuan (boleh L / P).',
    '3. Umur: angka dalam tahun, misalnya 8.',
    '4. Hapus baris contoh sebelum mengunggah. Data masih bisa diubah setelah diunggah.',
  ],
};

function genderText(g) {
  if (g === 'L') return 'Laki-laki';
  if (g === 'P') return 'Perempuan';
  return '';
}

function normGender(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (!t) return '';
  if (t === 'l' || t.startsWith('laki') || t === 'pria' || t === 'male') return 'L';
  if (t === 'p' || t.startsWith('perem') || t === 'wanita' || t === 'female') return 'P';
  return '';
}

function cellText(cell) {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text);
    if (v.result !== undefined) return String(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
  }
  return String(v);
}

/** Buat berkas xlsx. rows kosong = template dengan baris contoh. */
async function buildWorkbook(mode, rows = [], classNames = []) {
  const m = mode === 'school' ? 'school' : 'user';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Kidversa';
  const ws = wb.addWorksheet(m === 'school' ? 'Data Anak' : 'Peserta');
  ws.columns = COLUMNS[m];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4E1D69' } };
  head.height = 22;
  head.alignment = { vertical: 'middle' };

  if (rows.length) {
    rows.forEach((r, i) => ws.addRow({
      no: i + 1,
      name: r.name || r.fullName || '',
      gender: genderText(r.gender),
      className: r.className || '',
      nisn: r.nisn || '',
      parentName: r.parentName || '',
      parentPhone: r.parentPhone || '',
      join: r.join === false ? 'Tidak' : 'Ya',
      age: r.age === '' || r.age === null || r.age === undefined ? '' : Number(r.age),
    }));
  } else if (m === 'school') {
    ws.addRow({ no: 1, name: 'Contoh: Aisyah Putri', gender: 'Perempuan', className: classNames[0] || '5A', nisn: '', parentName: 'Ibu Siti', parentPhone: '081200000000', join: 'Ya' });
  } else {
    ws.addRow({ no: 1, name: 'Contoh: Aisyah Putri', gender: 'Perempuan', age: 8 });
  }

  const last = Math.max(200, rows.length + 50);
  for (let r = 2; r <= last; r += 1) {
    ws.getCell(`C${r}`).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Laki-laki,Perempuan"'],
      showErrorMessage: true, errorTitle: 'Jenis kelamin', error: 'Pilih Laki-laki atau Perempuan.',
    };
    if (m === 'school') {
      const list = classNames.map((c) => String(c).replace(/[",]/g, ' ')).join(',');
      if (list && list.length < 250) {
        ws.getCell(`D${r}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`"${list}"`],
          showErrorMessage: true, errorTitle: 'Kelas', error: 'Pilih kelas yang ada di sekolah.',
        };
      }
      ws.getCell(`H${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Ya,Tidak"'] };
    } else {
      ws.getCell(`D${r}`).dataValidation = {
        type: 'whole', operator: 'between', allowBlank: true, formulae: [0, 120],
        showErrorMessage: true, errorTitle: 'Umur', error: 'Umur berupa angka 0 sampai 120.',
      };
    }
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const help = wb.addWorksheet('Petunjuk');
  help.columns = [{ width: 92 }];
  HELP[m].forEach((line, i) => {
    const row = help.addRow([line]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Baca xlsx -> baris peserta. Mengembalikan { rows, problems }. */
async function parseWorkbook(buffer, mode) {
  const m = mode === 'school' ? 'school' : 'user';
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet(m === 'school' ? 'Data Anak' : 'Peserta') || wb.worksheets[0];
  if (!ws) throw new Error('Berkas tidak berisi lembar data.');
  const cols = {};
  let headerRow = 0;
  for (let r = 1; r <= Math.min(ws.rowCount, 10) && !headerRow; r += 1) {
    ws.getRow(r).eachCell((cell, col) => {
      const t = cellText(cell).toLowerCase().trim();
      if (!cols.parentName && t.includes('orang tua') && t.includes('nama')) cols.parentName = col;
      else if (!cols.parentPhone && (t.includes('hp') || t.includes('whatsapp') || t.includes('telepon'))) cols.parentPhone = col;
      else if (!cols.name && t.includes('nama')) cols.name = col;
      else if (!cols.gender && (t.includes('kelamin') || t === 'jk' || t === 'l/p')) cols.gender = col;
      else if (!cols.className && t.includes('kelas')) cols.className = col;
      else if (!cols.nisn && t.includes('nisn')) cols.nisn = col;
      else if (!cols.age && (t.includes('umur') || t.includes('usia'))) cols.age = col;
      else if (!cols.join && t.includes('ikut')) cols.join = col;
    });
    if (cols.name) headerRow = r;
  }
  if (!headerRow || !cols.gender) {
    throw new Error('Kolom Nama Lengkap dan Jenis Kelamin tidak ditemukan. Gunakan template Excel dari halaman ini.');
  }
  const rows = [];
  const problems = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const get = (k) => (cols[k] ? cellText(row.getCell(cols[k])).replace(/\s+/g, ' ').trim() : '');
    const name = get('name');
    if (!name || /^contoh\s*:/i.test(name)) continue;
    const gender = normGender(get('gender'));
    if (name.length < 2) { problems.push(`Baris ${r}: nama terlalu pendek.`); continue; }
    if (!gender) problems.push(`Baris ${r} (${name}): jenis kelamin belum diisi.`);
    const ageRaw = get('age');
    const age = ageRaw === '' ? '' : Number(ageRaw.replace(',', '.'));
    rows.push({
      name: name.slice(0, 100),
      gender,
      className: get('className'),
      nisn: get('nisn'),
      parentName: get('parentName'),
      parentPhone: get('parentPhone'),
      join: !/^(tidak|t|no|n|0)$/i.test(get('join')),
      age: Number.isFinite(age) ? Math.round(age) : '',
    });
  }
  return { rows, problems };
}

module.exports = { buildWorkbook, parseWorkbook, normGender };
