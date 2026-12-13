const PDFDocument = require('pdfkit');

/**
 * Paket Pre-Visit Preparation (PDF) untuk guru & kepala sekolah:
 * panduan guru, daftar peserta final, perlengkapan, informasi keselamatan,
 * dan persiapan anak. Disusun dari data manajemen kunjungan tanpa AI.
 */

const PURPLE = '#4E1D69';
const INK = '#1F1A2E';
const MUTED = '#6B6480';

// Font bawaan PDF (WinAnsi) tidak memuat semua simbol; samakan tanda baca.
function safe(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

function formatDateId(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function heading(doc, text) {
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(11.5).fillColor(PURPLE).text(safe(text));
  doc.moveDown(0.25);
  doc.font('Helvetica').fontSize(10).fillColor(INK);
}

function bullets(doc, items) {
  if (!items || !items.length) {
    doc.fillColor(MUTED).text('-').fillColor(INK);
    return;
  }
  items.forEach((item, index) => doc.text(`${index + 1}. ${safe(item)}`, { indent: 8 }));
}

function buildPreVisitBuffer(detail) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Pre-Visit Preparation ${detail.bookingCode || ''}` } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pre = detail.preVisit || {};
    doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED)
      .text('KIDVERSA SCHOOL EDUVENTURE MANAGEMENT');
    doc.font('Helvetica-Bold').fontSize(17).fillColor(PURPLE).text('Paket Pre-Visit Preparation');
    doc.font('Helvetica').fontSize(10).fillColor(MUTED)
      .text('Nino & Nina Eduventure - panduan persiapan kunjungan untuk guru dan sekolah');
    doc.moveDown(0.6);
    doc.moveTo(50, doc.y).lineTo(doc.page.width - 50, doc.y).lineWidth(1).stroke(PURPLE);
    doc.moveDown(0.6);

    doc.font('Helvetica').fontSize(10).fillColor(INK);
    [
      ['Sekolah', detail.schoolName || '-'],
      ['Destinasi wisata mitra', detail.venueName || '-'],
      ['Kode kunjungan', detail.bookingCode || '-'],
      ['Tanggal', formatDateId(detail.visitDate)],
      ['Waktu', [detail.startTime, detail.endTime].filter(Boolean).join(' - ') || '-'],
      ['Paket', detail.packageName || '-'],
      ['Pengelolaan', detail.managedLabel || '-'],
    ].forEach(([label, value]) => {
      doc.font('Helvetica-Bold').text(`${label}: `, { continued: true }).font('Helvetica').text(safe(value));
    });

    heading(doc, '1. Panduan Guru');
    doc.text(safe(pre.teacherGuide || '-'), { align: 'justify' });

    heading(doc, `2. Daftar Peserta Final (${(pre.participants || []).length} anak)`);
    bullets(doc, (pre.participants || []).map((p) => `${p.name}${p.className ? ` (${p.className})` : ''}`));

    heading(doc, '3. Perlengkapan Wajib');
    bullets(doc, pre.equipment);

    heading(doc, '4. Informasi Keselamatan');
    bullets(doc, pre.safetyInfo);

    heading(doc, '5. Persiapan Anak');
    doc.text(safe(pre.childPrep || '-'), { align: 'justify' });

    const division = (detail.eduventure && detail.eduventure.taskDivision) || null;
    if (division) {
      heading(doc, '6. Pembagian Tugas pada Eduventure Day');
      doc.font('Helvetica-Bold').text('Destinasi wisata mitra:').font('Helvetica');
      bullets(doc, division.venue);
      doc.moveDown(0.3);
      doc.font('Helvetica-Bold').text('Tim Kidversa:').font('Helvetica');
      bullets(doc, division.kidversa);
    }

    doc.moveDown(1.2);
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(
      'Kidversa tidak mengambil alih peran sekolah dalam pendidikan maupun peran destinasi wisata mitra dalam '
      + 'edukasi materi di lapangan. Dokumen ini disusun dari data kunjungan pada platform Kidversa.',
      { align: 'center' }
    );
    doc.end();
  });
}

module.exports = { buildPreVisitBuffer };
