const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const config = require('../config');

/**
 * VisitLetterService - Surat Kunjungan dari sekolah/komunitas kepada pengelola wisata.
 * Surat dikirim otomatis oleh sistem langsung ke pengelola wisata.
 *   Halaman 1 : kop pemohon, nomor, perihal, tujuan, rincian kunjungan
 *               (pemohon, waktu, sesi, program, jumlah peserta), penutup, dan
 *               tanda tangan Kepala Sekolah / Ketua Komunitas (pemohon).
 *   Lampiran  : tabel peserta (No, Nama Lengkap, Jenis Kelamin, Umur).
 *
 * Tampilan formal: seluruh teks dan garis HITAM di atas putih. Hanya logo yang berwarna.
 */

const BLACK = '#000000';
const LOGO = path.join(__dirname, '..', 'assets', 'kidversa_ungu.png');
// Logo 1920x1080 dengan ruang kosong; area gambar logo sebenarnya:
const LOGO_BOX = { x: 140, y: 295, w: 1640, h: 485 };

const COMPANY = {
  name: 'PT KIDVERSA EDUKASI NUSANTARA',
  line: 'Penyelenggara Program Eduventure dan School Visit',
};

const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function parseDay(value) {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateId(value) {
  const date = parseDay(value);
  if (!date) return '-';
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function dayName(value) {
  const date = parseDay(value);
  return date ? ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][date.getUTCDay()] : '';
}

function clock(value) {
  return value ? String(value).slice(0, 5).replace(':', '.') : '';
}

function genderLabel(gender) {
  const value = String(gender || '').toUpperCase();
  if (value === 'L' || value === 'LAKI-LAKI' || value === 'M') return 'Laki-laki';
  if (value === 'P' || value === 'PEREMPUAN' || value === 'F') return 'Perempuan';
  return '-';
}

/** Nomor: 007/KV-SK/XII/2026 (urut dari id pemesanan, bulan & tahun pemesanan). */
function letterNumber(ticket) {
  const created = ticket && ticket.created_at ? new Date(ticket.created_at) : new Date();
  const ok = !Number.isNaN(created.getTime());
  const month = ok ? created.getMonth() : new Date().getMonth();
  const year = ok ? created.getFullYear() : new Date().getFullYear();
  return `${String((ticket && ticket.id) || 0).padStart(3, '0')}/SK-KUNJ/${ROMAN[month]}/${year}`;
}

function decodeSignature(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  try { return Buffer.from(match[2], 'base64'); } catch (err) { return null; }
}

function signatureImage(source) {
  if (!source) return null;
  if (Buffer.isBuffer(source)) return source;
  if (typeof source === 'string' && source.startsWith('data:')) return decodeSignature(source);
  if (typeof source === 'string' && fs.existsSync(source)) return source;
  return null;
}

/* ----------------------------------------------------------------------- */
/* Bagian-bagian surat                                                      */
/* ----------------------------------------------------------------------- */

function drawApplicantHead(doc, left, right, applicant = {}) {
  const width = right - left;
  const top = doc.page.margins.top - 8;
  doc.font('Times-Bold').fontSize(16).fillColor(BLACK)
    .text(String(applicant.name || 'Rombongan Pemohon').toUpperCase(), left, top, { width, align: 'center' });
  const sub = [applicant.address, applicant.city].filter(Boolean).join(', ');
  if (sub) doc.font('Times-Roman').fontSize(10.5).text(sub, left, doc.y + 2, { width, align: 'center' });
  const lineY = doc.y + 8;
  doc.moveTo(left, lineY).lineTo(right, lineY).lineWidth(2).stroke(BLACK);
  doc.moveTo(left, lineY + 3.5).lineTo(right, lineY + 3.5).lineWidth(0.6).stroke(BLACK);
  doc.y = lineY + 18;
}

/** Kop Kidversa untuk dokumen Kidversa lain (BAP fasilitator, laporan wisata). */
function drawLetterhead(doc, left, right) {
  const width = right - left;
  const top = doc.page.margins.top - 8;
  const logoW = 104;
  const scale = logoW / LOGO_BOX.w;
  const logoH = LOGO_BOX.h * scale;
  let logoOk = false;
  if (fs.existsSync(LOGO)) {
    try {
      doc.save();
      doc.rect(left, top, logoW, logoH).clip();
      doc.image(LOGO, left - LOGO_BOX.x * scale, top - LOGO_BOX.y * scale, { width: 1920 * scale });
      doc.restore();
      logoOk = true;
    } catch (err) {
      logoOk = false;
    }
  }
  if (!logoOk) {
    doc.font('Helvetica-Bold').fontSize(18).fillColor(BLACK).text('KIDVERSA', left, top + 6, { width: logoW });
  }

  const textX = left + logoW + 14;
  const textW = width - logoW - 14;
  doc.font('Times-Bold').fontSize(15).fillColor(BLACK)
    .text(COMPANY.name, textX, top + 2, { width: textW, align: 'center' });
  doc.font('Times-Roman').fontSize(10.5)
    .text(COMPANY.line, textX, doc.y + 1, { width: textW, align: 'center' });
  doc.font('Times-Roman').fontSize(9.5)
    .text(`Layanan ${config.brand.name}`, textX, doc.y + 1, { width: textW, align: 'center' });

  const lineY = Math.max(top + logoH, doc.y) + 8;
  doc.moveTo(left, lineY).lineTo(right, lineY).lineWidth(2).stroke(BLACK);
  doc.moveTo(left, lineY + 3.5).lineTo(right, lineY + 3.5).lineWidth(0.6).stroke(BLACK);
  doc.y = lineY + 18;
}

/** Baris "Label : isi" yang rapi (titik dua sejajar). */
function labelLine(doc, left, label, value, { labelW = 70, width, bold = false } = {}) {
  const y = doc.y;
  doc.font('Times-Roman').fontSize(11.5).fillColor(BLACK).text(label, left, y, { width: labelW });
  doc.text(':', left + labelW, y, { width: 10 });
  doc.font(bold ? 'Times-Bold' : 'Times-Roman')
    .text(value, left + labelW + 12, y, { width: width - labelW - 12 });
  doc.y = Math.max(doc.y, y + 14);
}

function drawTableRow(doc, { x, y, widths, cells, height = 20, bold = false, aligns = [] }) {
  const total = widths.reduce((s, w) => s + w, 0);
  doc.rect(x, y, total, height).lineWidth(0.7).stroke(BLACK);
  let cursor = x;
  cells.forEach((cell, i) => {
    if (i > 0) doc.moveTo(cursor, y).lineTo(cursor, y + height).lineWidth(0.7).stroke(BLACK);
    doc.font(bold ? 'Times-Bold' : 'Times-Roman').fontSize(10.5).fillColor(BLACK)
      .text(String(cell == null ? '' : cell), cursor + 6, y + (height - 10.5) / 2 + 1, {
        width: widths[i] - 12,
        align: aligns[i] || 'left',
        lineBreak: false,
        ellipsis: true,
      });
    cursor += widths[i];
  });
  return y + height;
}

function drawSignature(doc, { x, y, width, heading, role, name, idLine, image }) {
  doc.font('Times-Roman').fontSize(11.5).fillColor(BLACK);
  doc.text(heading, x, y, { width, align: 'center' });
  doc.text(role, x, doc.y, { width, align: 'center' });
  const imgTop = doc.y + 4;
  const img = signatureImage(image);
  if (img) {
    try {
      const boxW = Math.min(200, width - 10);
      doc.image(img, x + (width - boxW) / 2, imgTop, { fit: [boxW, 84], align: 'center', valign: 'center' });
    } catch (err) { /* ruang tanda tangan dibiarkan kosong */ }
  }
  doc.y = imgTop + 90;
  const cleanName = String(name || '').trim();
  doc.font('Times-Bold').fontSize(11.5)
    .text(cleanName ? cleanName : '(.......................................)', x, doc.y, {
      width, align: 'center', underline: Boolean(cleanName),
    });
  if (idLine) {
    doc.font('Times-Roman').fontSize(10.5).text(idLine, x, doc.y + 1, { width, align: 'center' });
  }
  return doc.y;
}

/* ----------------------------------------------------------------------- */
/* Dokumen                                                                  */
/* ----------------------------------------------------------------------- */

/**
 * data = {
 *   ticket,                       // baris portal_tickets
 *   venue: { name, city, address },
 *   sessionTitle, programName,
 *   applicant: { type: 'school'|'community'|'other', name, address, leaderRole,
 *                leaderName, leaderId, signature },
 *   city,                         // kota pemohon untuk tanggal surat
 *   participants: [{ fullName, gender, age }],
 * }
 */
function createDocument(data) {
  const { ticket, venue = {}, applicant = {}, participants = [] } = data;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 50, bottom: 50, left: 64, right: 64 },
    bufferPages: true,
    info: { Title: `Surat Kunjungan ${ticket.ticket_code || ''}`.trim(), Author: config.brand.name },
  });
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const number = letterNumber(ticket);
  const venueName = venue.name || 'Wisata';
  const applicantName = applicant.name || ticket.institution_name || ticket.buyer_name || 'Pemohon';
  const isSchool = applicant.type === 'school';
  const kindWord = isSchool ? 'sekolah' : 'komunitas';
  const children = participants.filter((p) => Number(p.age) < 18);
  const adults = participants.filter((p) => !(Number(p.age) < 18));
  const letterCity = data.city || venue.city || '';

  drawApplicantHead(doc, left, right, { name: applicantName, address: applicant.address, city: data.city });

  // ------------------------------------------------------ nomor & tanggal
  const topY = doc.y;
  doc.font('Times-Roman').fontSize(11.5).fillColor(BLACK)
    .text(`${letterCity ? `${letterCity}, ` : ''}${formatDateId(new Date().toISOString())}`, left, topY, { width, align: 'right' });
  doc.y = topY;
  labelLine(doc, left, 'Nomor', number, { width: width - 170 });
  labelLine(doc, left, 'Lampiran', participants.length ? '1 (satu) berkas' : '-', { width: width - 170 });
  labelLine(doc, left, 'Perihal', `Kunjungan Edukasi Rombongan ${applicantName}`, { width, bold: true });
  doc.moveDown(1.1);

  // ------------------------------------------------------ tujuan
  doc.font('Times-Roman').fontSize(11.5).text('Kepada Yth.', left, doc.y, { width });
  doc.font('Times-Bold').text(`Pimpinan / Pengelola ${venueName}`, left, doc.y, { width });
  doc.font('Times-Roman');
  if (venue.address) doc.text(venue.address, left, doc.y, { width });
  const addressHasCity = venue.address && venue.city
    && String(venue.address).toLowerCase().includes(String(venue.city).toLowerCase());
  if (venue.city && !addressHasCity) doc.text(venue.city, left, doc.y, { width });
  doc.text('di Tempat', left, doc.y, { width });
  doc.moveDown(1);

  // ------------------------------------------------------ pembuka
  doc.text('Dengan hormat,', left, doc.y, { width });
  doc.moveDown(0.5);
  doc.text(
    `Bersama surat ini, kami dari ${applicantName} bermaksud membawa rombongan ${kindWord} kami untuk `
    + `melaksanakan kunjungan edukasi di ${venueName}, dengan rincian sebagai berikut:`,
    left, doc.y, { width, align: 'justify', lineGap: 2 }
  );
  doc.moveDown(0.6);

  // ------------------------------------------------------ rincian
  const timeText = [clock(ticket.start_time), clock(ticket.end_time)].filter(Boolean).join(' - ');
  const countText = [
    `${children.length} anak`,
    adults.length ? `${adults.length} pendamping` : null,
  ].filter(Boolean).join(', ') + ` (jumlah ${participants.length || ticket.participant_count || 0} orang)`;
  const details = [
    ['Pemohon', `${applicantName}${isSchool ? '' : ' (Komunitas)'}`],
    ['Hari / Tanggal', `${dayName(ticket.visit_date)}${dayName(ticket.visit_date) ? ', ' : ''}${formatDateId(ticket.visit_date)}`],
    ['Waktu', timeText ? `Pukul ${timeText} WIB` : '-'],
    ['Sesi', data.sessionTitle || '-'],
    ['Program', data.programName || ticket.title || '-'],
    ['Jumlah Peserta', countText],
    ['Penanggung Jawab', `${ticket.buyer_name || '-'}${ticket.buyer_phone ? `, ${ticket.buyer_phone}` : ''}`],
    ['Kode Pemesanan', ticket.ticket_code || '-'],
  ];
  const indent = left + 22;
  details.forEach(([label, value]) => {
    labelLine(doc, indent, label, value, { labelW: 112, width: width - 22 });
    doc.y += 1;
  });
  doc.moveDown(0.6);

  // ------------------------------------------------------ penutup
  doc.font('Times-Roman').fontSize(11.5).text(
    'Daftar nama peserta kami sampaikan pada lampiran surat ini. Kami mohon Bapak/Ibu berkenan '
    + 'menerima rombongan dan memberikan pendampingan selama kegiatan berlangsung. Demikian surat ini '
    + 'kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.',
    left, doc.y, { width, align: 'justify', lineGap: 2 }
  );
  doc.moveDown(1.4);

  // ------------------------------------------------------ tanda tangan
  const colW = (width - 30) / 2;
  if (doc.y > doc.page.height - doc.page.margins.bottom - 190) doc.addPage();
  drawSignature(doc, {
    x: right - colW,
    y: doc.y,
    width: colW,
    heading: 'Hormat kami,',
    role: applicant.leaderRole || (isSchool ? 'Kepala Sekolah' : 'Ketua Komunitas'),
    name: applicant.leaderName,
    // NIP opsional: hanya dicetak bila diisi.
    idLine: applicant.leaderId ? `NIP. ${applicant.leaderId}` : applicantName,
    image: applicant.signature,
  });
  doc.font('Times-Italic').fontSize(9).fillColor(BLACK)
    .text(`Surat ini dikirim otomatis melalui sistem ${config.brand.name} kepada pengelola ${venueName}.`,
      left, doc.page.height - doc.page.margins.bottom - 14, { width, align: 'center', lineBreak: false });

  // ===================================================== LAMPIRAN
  if (participants.length) {
    doc.addPage();
    doc.font('Times-Bold').fontSize(13).fillColor(BLACK)
      .text('LAMPIRAN', left, doc.page.margins.top, { width, align: 'center', underline: true });
    doc.moveDown(0.4);
    doc.font('Times-Roman').fontSize(11.5);
    labelLine(doc, left, 'Nomor', number, { labelW: 70, width });
    labelLine(doc, left, 'Perihal', `Daftar Peserta Kunjungan ${applicantName}`, { labelW: 70, width });
    labelLine(doc, left, 'Tujuan', `${venueName}, ${formatDateId(ticket.visit_date)}`, { labelW: 70, width });
    doc.moveDown(0.8);

    const widths = [36, width - 36 - 110 - 70, 110, 70];
    const aligns = ['center', 'left', 'left', 'center'];
    const header = ['No', 'Nama Lengkap', 'Jenis Kelamin', 'Umur'];
    const bottomLimit = doc.page.height - doc.page.margins.bottom - 30;

    const drawGroup = (title, list) => {
      if (!list.length) return;
      if (doc.y > bottomLimit - 60) doc.addPage();
      doc.font('Times-Bold').fontSize(11.5).text(title, left, doc.y, { width });
      doc.moveDown(0.3);
      let y = drawTableRow(doc, { x: left, y: doc.y, widths, cells: header, height: 22, bold: true, aligns: ['center', 'center', 'center', 'center'] });
      list.forEach((p, idx) => {
        if (y > bottomLimit) {
          doc.addPage();
          y = drawTableRow(doc, { x: left, y: doc.page.margins.top, widths, cells: header, height: 22, bold: true, aligns: ['center', 'center', 'center', 'center'] });
        }
        y = drawTableRow(doc, {
          x: left, y, widths, aligns,
          cells: [idx + 1, p.fullName, genderLabel(p.gender), `${p.age} tahun`],
        });
      });
      doc.y = y + 6;
      const boys = list.filter((p) => String(p.gender).toUpperCase() === 'L').length;
      doc.font('Times-Roman').fontSize(10.5)
        .text(`Jumlah: ${list.length} orang (${boys} laki-laki, ${list.length - boys} perempuan).`, left, doc.y, { width });
      doc.moveDown(1);
    };

    if (adults.length) {
      drawGroup('A. Peserta Anak', children);
      drawGroup('B. Pendamping', adults);
    } else {
      drawGroup('Daftar Anak', children);
    }
  }

  // ------------------------------------------------------ nomor halaman
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Times-Italic').fontSize(8.5).fillColor(BLACK)
      .text(`Surat Kunjungan ${number}  |  Halaman ${i + 1} dari ${range.count}`,
        left, doc.page.height - 34, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }

  return doc;
}

function streamLetter(res, data) {
  const doc = createDocument(data);
  doc.pipe(res);
  doc.end();
  return doc;
}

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

module.exports = { streamLetter, buildLetterBuffer, createDocument, letterNumber, drawLetterhead, COMPANY };
