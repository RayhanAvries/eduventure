const ExcelJS = require('exceljs');
const config = require('../config');
const { formatClassName, normalizeEducationLevel, parseClassParts } = require('../models/class.model');


const HEADERS = [
  { key: 'no', header: 'No', width: 6 },
  { key: 'name', header: 'Nama Anak', width: 28 },
  { key: 'className', header: 'Kelas', width: 12 },
  { key: 'gender', header: 'Jenis Kelamin (L/P)', width: 16 },
  { key: 'entryStatus', header: 'Status (Baru/Aktif/Pindahan)', width: 22 },
  { key: 'nisn', header: 'NISN', width: 16 },
  { key: 'parentName', header: 'Nama Orang Tua', width: 24 },
  { key: 'parentPhone', header: 'No WA Orang Tua', width: 18 },
  { key: 'accessCode', header: 'Kode Akses Orang Tua', width: 22 },
  { key: 'logCount', header: 'Jumlah Catatan Perilaku', width: 20 },
  { key: 'lastLogDate', header: 'Terakhir Dinilai', width: 16 },
  { key: 'visitStatus', header: 'Status Kunjungan', width: 22 },
];

const TEMPLATE_ROWS = 500;

const NAME_KEYS = ['nama anak', 'nama anak *', 'nama siswa', 'nama lengkap', 'nama', 'student_name', 'name'];
const GENDER_KEYS = ['jenis kelamin (l/p)', 'jenis kelamin', 'jk', 'gender', 'l/p'];
const GRADE_KEYS = ['tingkat (numerik / kelompok)', 'tingkat / kelompok', 'tingkat', 'level', 'jenjang', 'grade'];
const CLASS_CODE_KEYS = ['kode kelas / rombel', 'kode kelas', 'kode rombel', 'paralel', 'jurusan', 'rombel_kode'];
const CLASS_KEYS = ['kelas', 'kelas *', 'nama kelas', 'nama kelas (opsional)', 'kelas / kelompok', 'kelas', 'kelompok', 'rombel', 'class'];
const STATUS_KEYS = ['status (baru/aktif/pindahan)', 'status masuk (aktif/baru/pindahan)', 'status masuk', 'status siswa', 'status', 'entry_status'];
const NISN_KEYS = ['nisn', 'nis', 'nomor induk'];
const PARENT_KEYS = ['nama orang tua', 'orang tua', 'wali', 'parent_name'];
const PHONE_KEYS = ['no wa orang tua', 'no hp / whatsapp orang tua', 'no hp', 'whatsapp', 'no telepon', 'kontak orang tua'];
const CODE_KEYS = ['kode akses orang tua (opsional)', 'kode akses orang tua', 'kode akses', 'access_code', 'kode'];

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeStatus(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v || v.includes('baru')) return 'baru';
  if (v.includes('pindah')) return 'pindahan';
  if (v.includes('lulus') || v.includes('alumni')) return 'lulus';
  return 'aktif';
}

function pick(row, keys) {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return String(row[key]).trim();
    }
  }
  return '';
}

class ExcelService {
  styleHeader(sheet) {
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4E1D69' } };
    header.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    header.height = 30;
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: HEADERS.length },
    };
  }

  /** Workbook daftar anak + kode akses + statistik perilaku. */
  async buildChildrenWorkbook(children, meta = {}) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = config.brand.name;
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Data Anak', {
      pageSetup: { orientation: 'landscape', fitToPage: true },
    });

    sheet.columns = HEADERS.map((h) => ({ header: h.header, key: h.key, width: h.width }));

    (children || []).forEach((child, index) => {
      const clsName = child.className || child.class_name || '';
      const statusMap = { aktif: 'Aktif', baru: 'Baru', pindahan: 'Pindahan', lulus: 'Lulus' };
      sheet.addRow({
        no: index + 1,
        name: child.name || '',
        className: clsName,
        gender: child.gender || 'L',
        entryStatus: statusMap[child.entryStatus] || 'Aktif',
        nisn: child.nisn || '',
        parentName: child.parentName || child.parent_name || '',
        parentPhone: child.parentPhone || child.parent_phone || '',
        accessCode: child.accessCode || child.access_code || '',
        logCount: child.logCount || 0,
        lastLogDate: child.lastLogDate || '',
        visitStatus: child.venueReservationId ? 'Sudah mengajukan kunjungan' : 'Belum kunjungan',
      });
    });

    this.styleHeader(sheet);
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      row.alignment = { vertical: 'middle' };
      if (rowNumber % 2 === 0) {
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F2FA' } };
      }
    });

    // Lembar informasi agar guru tahu cara memakai kode akses.
    const info = workbook.addWorksheet('Petunjuk');
    info.columns = [{ width: 100 }];
    const lines = [
      `${config.brand.name} — ${config.brand.productName}`,
      '',
      `Venue: ${meta.venueName || config.venue.name}`,
      `Guru: ${meta.teacherName || '-'}    Sekolah: ${meta.schoolName || '-'}`,
      `Diekspor: ${new Date().toLocaleString(config.brand.locale)}`,
      '',
      'CARA MEMAKAI:',
      '1. Bagikan "Kode Akses Orang Tua" kepada orang tua/wali masing-masing anak.',
      '2. Orang tua membuka portal, memilih "Masuk sebagai Orang Tua", lalu memasukkan kode.',
      '3. Kode bersifat rahasia. Gunakan tombol "Cetak Ulang Kode" bila kode bocor.',
      '',
      'CARA IMPOR:',
      '1. Unduh template dari portal (tombol "Unduh Template").',
      '2. Isi kolom Nama Anak wajib; kolom lain opsional.',
      '3. Kolom "Kode Akses Orang Tua" boleh dikosongkan — sistem membuat otomatis.',
      '4. Unggah kembali berkas .xlsx melalui tombol "Impor Excel".',
    ];
    lines.forEach((line, index) => {
      const row = info.addRow([line]);
      if (index === 0) row.font = { bold: true, size: 14, color: { argb: 'FF4E1D69' } };
      if (index === 7 || index === 13) row.font = { bold: true, color: { argb: 'FF4E1D69' } };
    });

    return workbook.xlsx.writeBuffer();
  }

  /**
   * Template kosong untuk diisi guru. Kelas cukup SATU kolom ("Kelas") dan
   * dipilih dari daftar kelas sekolah (dropdown), jadi tidak perlu mengetik
   * tingkat/kode rombel terpisah.
   */
  async buildTemplateWorkbook(meta = {}) {
    const level = normalizeEducationLevel(meta.educationLevel || 'SD');
    const classNames = (meta.classNames || []).filter(Boolean);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = config.brand.name;

    const sheet = workbook.addWorksheet('Data Anak');
    sheet.columns = [
      { header: 'Nama Anak *', key: 'name', width: 30 },
      { header: 'Kelas *', key: 'className', width: 12 },
      { header: 'Jenis Kelamin (L/P)', key: 'gender', width: 18 },
      { header: 'Status (Baru/Aktif/Pindahan)', key: 'entryStatus', width: 24 },
      { header: 'NISN', key: 'nisn', width: 16 },
      { header: 'Nama Orang Tua', key: 'parentName', width: 26 },
      { header: 'No WA Orang Tua', key: 'parentPhone', width: 18 },
    ];
    this.styleHeader(sheet);
    sheet.autoFilter = undefined;
    sheet.getColumn('nisn').numFmt = '@';
    sheet.getColumn('parentPhone').numFmt = '@';

    // Lembar daftar kelas (sumber dropdown kolom Kelas).
    const list = workbook.addWorksheet('Daftar Kelas');
    list.columns = [{ header: 'Kelas yang tersedia', key: 'name', width: 24 }];
    classNames.forEach((name) => list.addRow({ name }));
    list.getRow(1).font = { bold: true, color: { argb: 'FF4E1D69' } };

    for (let r = 2; r <= TEMPLATE_ROWS + 1; r += 1) {
      if (classNames.length > 0) {
        sheet.getCell(`B${r}`).dataValidation = {
          type: 'list',
          allowBlank: classNames.length === 1,
          formulae: [`'Daftar Kelas'!$A$2:$A$${classNames.length + 1}`],
          showErrorMessage: true,
          errorStyle: 'warning',
          errorTitle: 'Kelas tidak ada di daftar',
          error: 'Pilih kelas dari daftar (klik panah di sel).',
          showInputMessage: true,
          promptTitle: 'Kelas',
          prompt: 'Klik panah lalu pilih kelas.',
        };
      }
      sheet.getCell(`C${r}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: ['"L,P"'],
        showErrorMessage: true, errorStyle: 'warning', error: 'Isi L atau P.',
      };
      sheet.getCell(`D${r}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: ['"Baru,Aktif,Pindahan"'],
        showErrorMessage: true, errorStyle: 'warning', error: 'Pilih Baru, Aktif, atau Pindahan.',
      };
    }

    const example = classNames[0] || (level === 'PAUD' ? 'TK A' : level === 'SMP' ? '7A' : level === 'SMA' ? '10A' : '1A');
    const note = workbook.addWorksheet('Petunjuk');
    note.columns = [{ width: 24 }, { width: 70 }];
    const title = note.addRow(['Cara mengisi']);
    title.font = { bold: true, size: 13, color: { argb: 'FF4E1D69' } };
    note.addRow([]);
    [
      ['Nama Anak', 'Wajib. Tulis nama lengkap anak.'],
      ['Kelas', classNames.length === 1
        ? `Boleh dikosongkan, otomatis masuk kelas ${classNames[0]}.`
        : `Wajib. Klik sel lalu pilih dari daftar, contoh ${example}. Tulisan "${example.toLowerCase()}" atau "Kelas ${example}" juga diterima.`],
      ['Jenis Kelamin', 'L atau P. Kosong = L.'],
      ['Status', 'Baru, Aktif, atau Pindahan. Kosong = Baru.'],
      ['NISN, Orang Tua, No WA', 'Boleh dikosongkan.'],
      ['Kode akses', 'Dibuat otomatis oleh sistem setelah impor.'],
    ].forEach(([a, b]) => {
      const row = note.addRow([a, b]);
      row.getCell(1).font = { bold: true };
      row.alignment = { wrapText: true, vertical: 'top' };
    });
    note.addRow([]);
    note.addRow(['Contoh baris']).font = { bold: true, color: { argb: 'FF4E1D69' } };
    note.addRow(['Ahmad Rizky Pratama', `${example} | L | Baru | 0012345678 | Ibu Fitriani | 081234567891`]);
    if (classNames.length > 0) {
      note.addRow([]);
      note.addRow(['Kelas tersedia', classNames.join(', ')]).getCell(1).font = { bold: true };
    } else {
      note.addRow([]);
      note.addRow(['Perhatian', 'Sekolah belum memiliki kelas. Minta kepala sekolah membuat kelas lebih dulu.']).getCell(1).font = { bold: true };
    }

    return workbook.xlsx.writeBuffer();
  }

  /**
   * Membaca workbook hasil unggahan guru.
   * @returns {Promise<Array>} baris ternormalisasi
   */
  async parseChildrenWorkbook(buffer, meta = {}) {
    const educationLevel = normalizeEducationLevel(meta.educationLevel || 'SD');
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer);
    } catch (err) {
      throw new Error('Berkas tidak dapat dibaca. Pastikan format .xlsx yang benar.');
    }

    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error('Berkas tidak memiliki lembar kerja.');

    const headerMap = {};
    sheet.getRow(1).eachCell((cell, colNumber) => {
      headerMap[normalizeHeader(cell.value)] = colNumber;
    });

    const rows = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;

      const raw = {};
      for (const [header, colNumber] of Object.entries(headerMap)) {
        const cell = row.getCell(colNumber);
        let value = cell.value;
        if (value && typeof value === 'object') {
          if (value.text) value = value.text;
          else if (value.result !== undefined) value = value.result;
          else if (value.richText) value = value.richText.map((t) => t.text).join('');
          else if (value instanceof Date) value = value.toISOString().slice(0, 10);
          else value = '';
        }
        raw[header] = value;
      }

      const name = pick(raw, NAME_KEYS);
      if (!name) return;

      const explicitName = pick(raw, CLASS_KEYS);
      const rawGrade = pick(raw, GRADE_KEYS);
      const rawCode = pick(raw, CLASS_CODE_KEYS);
      let resolvedClass = explicitName;
      if (!resolvedClass && rawGrade) {
        const parsedGrade = parseClassParts(rawGrade, educationLevel).gradeLevel;
        resolvedClass = parsedGrade
          ? formatClassName(parsedGrade, rawCode, educationLevel)
          : `${rawGrade}${rawCode ? ` ${rawCode}` : ''}`.trim();
      }

      const genderRaw = pick(raw, GENDER_KEYS).toUpperCase();
      rows.push({
        rowNumber,
        name,
        gender: genderRaw.startsWith('P') || genderRaw.startsWith('W') ? 'P' : 'L',
        class_name: resolvedClass,
        entry_status: normalizeStatus(pick(raw, STATUS_KEYS)),
        nisn: pick(raw, NISN_KEYS) || null,
        parent_name: pick(raw, PARENT_KEYS) || null,
        parent_phone: pick(raw, PHONE_KEYS) || null,
        access_code: pick(raw, CODE_KEYS) || null,
      });
    });

    if (rows.length === 0) {
      throw new Error('Tidak ada baris valid. Pastikan kolom "Nama Anak" terisi.');
    }

    return rows;
  }
}

module.exports = new ExcelService();
module.exports.ExcelService = ExcelService;
