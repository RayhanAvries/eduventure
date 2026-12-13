const PDFDocument = require('pdfkit');
const config = require('../config');

/**
 * LetterService - Surat Permohonan Kunjungan resmi (PDF).
 *
 * Ketentuan tampilan:
 *   - SELURUH teks dan garis berwarna HITAM (tidak ada warna lain);
 *   - halaman 1: surat resmi (kop, nomor, rincian, penutup, tanda tangan);
 *   - halaman 2: LAMPIRAN berupa TABEL anak (No, Nama, Jenis Kelamin, Kelas)
 *     dikelompokkan per kelas agar mudah dibacakan.
 *
 * Data diambil dari: profil guru/sekolah, dashboard kepala sekolah, dan
 * pengajuan kunjungan. Tidak ada pengetikan ulang.
 */

const BLACK = '#000000';

const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function formatDateId(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function dayName(value) {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][date.getUTCDay()];
}

/** Nomor resmi: dari pesanan pratinjau, atau dihitung bila belum ada. */
function letterNumber(booking) {
  if (booking && booking.letter_number) return booking.letter_number;

  const created = booking && booking.created_at ? new Date(booking.created_at) : new Date();
  const month = Number.isNaN(created.getTime()) ? new Date().getMonth() : created.getMonth();
  const year = Number.isNaN(created.getTime()) ? new Date().getFullYear() : created.getFullYear();
  if (!booking || !booking.id) return `DRAFT/SPK/${ROMAN[month]}/${year}`;
  return `${String(booking.id).padStart(3, '0')}/SPK/${ROMAN[month]}/${year}`;
}

function decodeSignature(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch (err) {
    return null;
  }
}

function genderLabel(gender) {
  const value = String(gender || '').toUpperCase();
  if (value === 'L' || value === 'LAKI-LAKI' || value === 'M') return 'Laki-laki';
  if (value === 'P' || value === 'PEREMPUAN' || value === 'F') return 'Perempuan';
  return '-';
}

/** Baris tabel dengan garis hitam tipis. */
function drawRow(doc, { x, y, widths, cells, height = 20, bold = false, fontSize = 9.5 }) {
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);

  doc.save();
  doc.rect(x, y, totalWidth, height).lineWidth(0.7).stroke(BLACK);
  doc.restore();

  let cursor = x;
  let offset = 0;
  for (let i = 0; i < cells.length; i += 1) {
    const width = widths[i];
    if (i > 0) {
      doc.moveTo(cursor, y).lineTo(cursor, y + height).lineWidth(0.7).stroke(BLACK);
    }
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(fontSize)
      .fillColor(BLACK)
      .text(String(cells[i] == null ? '' : cells[i]), cursor + 6, y + (height - fontSize) / 2, {
        width: width - 12,
        align: i === 0 ? 'center' : 'left',
        lineBreak: false,
        ellipsis: true,
      });
    cursor += width;
    offset += width;
  }
  return y + height;
}

function createDocument({ booking, teacher, children = [], venue = {} }) {
  const doc = new PDFDocument({ size: 'A4', margin: 56, bufferPages: true });

  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;

  // ------------------------------------------------------------------ kop
  doc.font('Helvetica-Bold').fontSize(15).fillColor(BLACK).text(
    String(teacher.school_name || 'SEKOLAH').toUpperCase(),
    left, doc.y, { width, align: 'center' }
  );
  doc.font('Helvetica').fontSize(9.5).fillColor(BLACK).text(
    [teacher.school_address, teacher.city].filter(Boolean).join(', ') || 'Alamat sekolah belum diisi',
    { width, align: 'center' }
  );

  doc.moveDown(0.5);
  doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(1.6).stroke(BLACK);
  doc.moveTo(left, doc.y + 3).lineTo(right, doc.y + 3).lineWidth(0.6).stroke(BLACK);
  doc.moveDown(1.1);

  // ----------------------------------------------------------------- judul
  doc.font('Helvetica-Bold').fontSize(13).fillColor(BLACK)
    .text('SURAT PERMOHONAN KUNJUNGAN', { align: 'center', underline: true });
  doc.moveDown(0.2);
  doc.font('Helvetica').fontSize(10).text(`Nomor: ${letterNumber(booking)}`, { align: 'center' });
  doc.moveDown(1.1);

  // ----------------------------------------------------------------- tujuan
  doc.font('Helvetica').fontSize(10.5).fillColor(BLACK);
  doc.text('Kepada Yth.');
  doc.font('Helvetica-Bold').text(`Pengelola ${venue.name || booking.venue_name || 'Wisata'}`);
  if (venue.city) doc.font('Helvetica').text(venue.city);
  doc.font('Helvetica').text('Di tempat');
  doc.moveDown(1);

  doc.font('Helvetica').fontSize(10.5).text('Dengan hormat,', { align: 'left' });
  doc.moveDown(0.4);

  const studentCount = booking.student_count || children.length;
  const teacherCount = booking.teacher_count || 1;
  const companionCount = booking.companion_count || 0;
  const total = studentCount + teacherCount + companionCount;

  doc.text(
    `Sehubungan dengan pelaksanaan kegiatan pembelajaran di luar kelas, kami dari `
    + `${teacher.school_name || 'sekolah kami'} bermaksud mengajukan permohonan kunjungan edukasi `
    + `ke ${venue.name || booking.venue_name || 'wisata'} dengan rincian sebagai berikut:`,
    { align: 'justify' }
  );
  doc.moveDown(0.7);

  // ----------------------------------------------------------------- rincian
  const rows = [
    ['Hari / Tanggal', `${dayName(booking.visit_date)}, ${formatDateId(booking.visit_date)}`.replace(', ,', ',')],
    ['Waktu', `${booking.start_time || '-'} - ${booking.end_time || '-'} WIB`],
    ['Tujuan', venue.name || booking.venue_name || '-'],
    ['Sesi', booking.session_title || '-'],
    ['Paket', booking.package_name || booking.package_code || '-'],
    ['Guru Pendamping', booking.teacher_names || `${teacherCount} orang`],
    ['Jumlah Peserta', `${studentCount} anak, ${teacherCount} guru pendamping, ${companionCount} pendamping lain (total ${total} orang)`],
    ['Penanggung Jawab', `${booking.pic_name || teacher.name || '-'}${booking.pic_phone ? ` — ${booking.pic_phone}` : ''}`],
  ];

  const labelWidth = 118;
  const valueWidth = width - labelWidth;
  let tableY = doc.y;

  doc.rect(left, tableY, width, 0.1).lineWidth(0.7).stroke(BLACK);

  rows.forEach(([label, value]) => {
    const height = 20;
    drawRow(doc, {
      x: left, y: tableY, widths: [labelWidth, valueWidth],
      cells: [label, value], height, bold: false, fontSize: 9.5,
    });
    tableY += height;
  });
  doc.y = tableY + 14;

  // ----------------------------------------------------------------- penutup
  doc.font('Helvetica').fontSize(10.5).fillColor(BLACK).text(
    'Demikian permohonan ini kami sampaikan. Besar harapan kami Bapak/Ibu dapat menyetujui '
    + 'pengajuan kunjungan ini. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.',
    { align: 'justify' }
  );

  // ----------------------------------------------------------------- tanda tangan
  doc.moveDown(1.3);

  const signWidth = 210;
  const signX = right - signWidth;
  const city = teacher.city || '';
  doc.font('Helvetica').fontSize(10).fillColor(BLACK)
    .text(`${city ? `${city}, ` : ''}${formatDateId(new Date().toISOString().slice(0, 10))}`, signX, doc.y, {
      width: signWidth, align: 'left',
    });
  doc.text('Kepala Sekolah,', signX, doc.y, { width: signWidth });

  const signature = decodeSignature(teacher.headmaster_signature);
  const signTop = doc.y + 6;

  if (signature) {
    try {
      doc.image(signature, signX + 4, signTop, { fit: [200, 84], align: 'center', valign: 'center' });
    } catch (err) {
      // gambar rusak: ruang tanda tangan dibiarkan kosong
    }
  }
  doc.y = signTop + 90;

  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(BLACK)
    .text(teacher.headmaster_name || teacher.name || 'Kepala Sekolah', signX, doc.y, {
      width: signWidth, underline: true,
    });
  doc.font('Helvetica').fontSize(9.5)
    .text(`NIP. ${teacher.headmaster_nip || '-'}`, signX, doc.y, { width: signWidth });

  // ----------------------------------------------------------------- footer
  // Diletakkan di dalam batas margin agar tidak memicu halaman baru.
  const footerY = doc.page.height - doc.page.margins.bottom - 22;
  doc.font('Helvetica-Oblique').fontSize(8).fillColor(BLACK)
    .text(
      `Dokumen ini dibuat otomatis oleh ${config.brand.name} — ${config.brand.productName}.`,
      left, footerY, { width, align: 'center', lineBreak: false }
    );

  // ===================================================================
  // LAMPIRAN (halaman 2): tabel anak
  // ===================================================================
  if (children.length > 0) {
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(13).fillColor(BLACK)
      .text('LAMPIRAN', { align: 'center', underline: true });
    doc.moveDown(0.2);
    doc.font('Helvetica').fontSize(10)
      .text(`Surat Nomor: ${letterNumber(booking)}`, { align: 'center' });
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(10)
      .text('Daftar Anak yang Mengikuti Kegiatan', { align: 'center' });
    doc.moveDown(0.9);

    const columns = [36, width - 36 - 104 - 84, 104, 84];
    const header = ['No', 'Nama Anak', 'Jenis Kelamin', 'Kelas'];
    let y = doc.y;
    y = drawRow(doc, { x: left, y, widths: columns, cells: header, height: 22, bold: true, fontSize: 10 });

    // Kelompokkan per kelas.
    const groups = new Map();
    for (const child of children) {
      const key = child.class_name || 'Tanpa Kelas';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(child);
    }

    let counter = 0;
    for (const [className, list] of groups.entries()) {
      // Baris judul kelompok (satu baris penuh).
      doc.save();
      doc.rect(left, y, width, 20).lineWidth(0.7).stroke(BLACK);
      doc.restore();
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BLACK)
        .text(`Kelas ${className} — ${list.length} anak`, left + 6, y + 5, { width: width - 12 });
      y += 20;

      for (const child of list) {
        counter += 1;
        y = drawRow(doc, {
          x: left,
          y,
          widths: columns,
          cells: [counter, child.name, genderLabel(child.gender), className],
          height: 19,
          fontSize: 9.5,
        });

        if (y > doc.page.height - 90) {
          doc.addPage();
          y = doc.y;
          y = drawRow(doc, { x: left, y, widths: columns, cells: header, height: 22, bold: true, fontSize: 10 });
        }
      }
    }

    doc.y = y + 10;
    doc.font('Helvetica').fontSize(9.5).fillColor(BLACK)
      .text(`Jumlah anak: ${counter} orang.`, left, doc.y, { width });
  }

  return doc;
}

/** Dokumen di-pipe langsung ke response HTTP (pratinjau/unduh). */
function streamLetter(res, data) {
  const doc = createDocument(data);
  doc.pipe(res);
  doc.end();
  return doc;
}

/** Dokumen sebagai Buffer (untuk dilampirkan otomatis ke venue). */
function buildLetterBuffer(data) {
  return new Promise((resolve, reject) => {
    try {
      const doc = createDocument(data);
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  streamLetter,
  buildLetterBuffer,
  createDocument,
  letterNumber,
  decodeSignature,
  formatDateId,
  dayName,
  genderLabel,
};
