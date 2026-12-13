const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { STAGE_META } = require('../data/raport-indicators');

/**
 * Raport PDF - kartu digital kunjungan wisata.
 *
 * Satu halaman A4 berisi nama wisata, identitas anak, dan empat kartu misi
 * stage beserta badge. Tidak ada narasi AI.
 */

const PAGE = { width: 595.28, height: 841.89, margin: 40 };
const INK = '#241733';
const MUTED = '#6B5B78';
const PURPLE = '#4E1D69';
const PURPLE_SOFT = '#F2E8FA';
const LINE = '#E6DCEF';
const WHITE = '#FFFFFF';

const STAGE_NUMBER = { Experience: 1, Engage: 2, Conceptualize: 3, Apply: 4 };
const STAGE_LABEL = {
  Experience: 'Stage 1 - Experience',
  Engage: 'Stage 2 - Engage',
  Conceptualize: 'Stage 3 - Conceptualize',
  Apply: 'Stage 4 - Apply',
};

function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}
function truncate(value, max = 120) {
  const text = clean(value);
  return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}
function formatDate(value) {
  if (!value) return '-';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
function scoreColor(score) {
  if (Number(score) >= 3) return '#0D7A3E';
  if (Number(score) >= 2) return '#2563EB';
  if (Number(score) >= 1) return '#B45309';
  return '#B91C1C';
}
function badgeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : PURPLE;
}

function drawStar(doc, cx, cy, size) {
  const points = [];
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 === 0 ? size : size * 0.45;
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  doc.polygon(...points).fillAndStroke('#FFD166', '#B45309').lineWidth(0.7);
}

function badge(doc, x, y, size, row) {
  if (row.badge_image) {
    const target = path.resolve(config.uploadsDir, row.badge_image);
    const root = path.resolve(config.uploadsDir, 'badges');
    if (target.startsWith(root) && fs.existsSync(target)) {
      try {
        doc.image(target, x, y, { fit: [size, size] });
        return;
      } catch (err) {
        // jatuh ke badge warna
      }
    }
  }
  const color = badgeColor(row.badge_color);
  doc.circle(x + size / 2, y + size / 2, size / 2).fill(color);
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(size * 0.38)
    .text(truncate(row.badge_icon || String(STAGE_NUMBER[row.stage] || ''), 3), x, y + size * 0.27, {
      width: size, align: 'center', lineBreak: false,
    });
}

function stageText(row) {
  const list = row.stages && row.stages.length ? row.stages : [row.stage];
  if (list.length > 1) return `Stage ${list.map((s) => STAGE_NUMBER[s] || s).join(' & ')}`;
  return STAGE_LABEL[list[0]] || STAGE_META[list[0]]?.label || 'Stage';
}

function missionCard(doc, row, x, y, width, height) {
  const done = Boolean(row.completed);
  doc.roundedRect(x, y, width, height, 12).fillAndStroke('#FCFAFE', done ? '#D7C3E8' : LINE).lineWidth(0.8);
  badge(doc, x + 14, y + 14, 34, row);
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(7)
    .text(stageText(row), x + 56, y + 15, { width: width - 70 });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11)
    .text(truncate(row.nama_indikator || 'Misi', 48), x + 56, y + 27, { width: width - 70, height: 28, lineGap: 1 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.4)
    .text(truncate(row.badge_name || 'Badge Misi', 32), x + 14, y + 56, { width: width - 28 });

  doc.fillColor(scoreColor(row.skor)).font('Helvetica-Bold').fontSize(8.2)
    .text(`${row.skor}/3 - ${row.capaian || '-'}`, x + 14, y + 70, { width: width - 90 });
  if (done) drawStar(doc, x + width - 24, y + 76, 7);

  doc.fillColor(MUTED).font('Helvetica').fontSize(7.2)
    .text(truncate(row.catatan || 'Belum ada catatan pengamatan.', 150), x + 14, y + 86, {
      width: width - 28, height: height - 96, lineGap: 1.5,
    });
}

function streamRaport(res, data) {
  const {
    venue, booking, child, teacher, manager, result, average,
    completedMissions = 0, totalMissions = 0,
  } = data;
  const rows = (result.evaluasiIndikator || []).slice(0, 4);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="raport-digital-${child.id}.pdf"`);

  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Raport Digital - ${child.name}` } });
  doc.pipe(res);

  doc.rect(0, 0, PAGE.width, 132).fill(PURPLE);
  doc.fillColor('#E9D8F5').font('Helvetica-Bold').fontSize(8)
    .text('KIDVERSA - RAPORT DIGITAL KUNJUNGAN WISATA', PAGE.margin, 32, { width: PAGE.width - PAGE.margin * 2 });
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(22)
    .text(truncate(venue.name || 'Wisata', 48), PAGE.margin, 48, { width: PAGE.width - PAGE.margin * 2 });
  doc.fillColor('#E9D8F5').font('Helvetica').fontSize(9)
    .text(`${venue.city || '-'} - ${venue.code || '-'}`, PAGE.margin, 80);
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(15)
    .text(truncate(child.name || 'Ananda', 40), PAGE.margin, 100);
  doc.fillColor('#E9D8F5').font('Helvetica').fontSize(8)
    .text(`${child.class_name || '-'} - ${teacher?.school_name || 'Sekolah'}`, PAGE.margin + 250, 103, { width: 260, align: 'right' });

  const identityY = 146;
  doc.roundedRect(PAGE.margin, identityY, PAGE.width - PAGE.margin * 2, 56, 9).fillAndStroke('#FAF7FD', LINE).lineWidth(0.7);
  const identity = [
    ['TANGGAL KUNJUNGAN', formatDate(booking.visit_date)],
    ['PAKET', truncate(booking.package_name || '-', 28)],
    ['GURU PENDAMPING', truncate(manager?.name || '-', 28)],
    ['KODE KUNJUNGAN', booking.booking_code || '-'],
  ];
  identity.forEach(([label, value], index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = PAGE.margin + 14 + col * 255;
    const y = identityY + 12 + row * 22;
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.2).text(label, x, y);
    doc.fillColor(INK).font('Helvetica').fontSize(7.8).text(value, x + 82, y - 1, { width: 160 });
  });

  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(8)
    .text('STATUS KESIAPSIAGAAN', PAGE.margin, 216);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(14)
    .text(result.statusKesiapsiagaan || '-', PAGE.margin, 229);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text(`${completedMissions} dari ${totalMissions} misi selesai - rata-rata ${Number(average || 0).toFixed(2)}/3,00`, PAGE.margin, 248);

  const cardWidth = (PAGE.width - PAGE.margin * 2 - 14) / 2;
  const cardHeight = 166;
  const startY = 278;
  rows.forEach((row, index) => {
    const col = index % 2;
    const line = Math.floor(index / 2);
    missionCard(doc, row, PAGE.margin + col * (cardWidth + 14), startY + line * (cardHeight + 14), cardWidth, cardHeight);
  });

  const footerY = 690;
  doc.moveTo(PAGE.margin, footerY).lineTo(PAGE.width - PAGE.margin, footerY).strokeColor(LINE).lineWidth(0.7).stroke();
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(7)
    .text('RAPORT DIGITAL KUNJUNGAN', PAGE.margin, footerY + 10);
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8)
    .text('Disusun langsung dari empat misi stage yang dinilai guru pendamping di wisata.', PAGE.margin, footerY + 21, { width: 300, lineGap: 1 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8)
    .text(`Dibuat ${new Date().toLocaleString('id-ID')}`, PAGE.width - PAGE.margin - 160, footerY + 10, { width: 160, align: 'right' });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.6)
    .text(truncate(manager?.name || venue.name || '-', 36), PAGE.width - PAGE.margin - 160, footerY + 22, { width: 160, align: 'right' });

  doc.end();
}

module.exports = { streamRaport };
