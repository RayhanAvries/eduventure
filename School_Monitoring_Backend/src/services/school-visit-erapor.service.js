const PDFDocument = require('pdfkit');
const archiver = require('archiver');

const fs = require('fs');
const path = require('path');
const config = require('../config');

/**
 * Rapor Petualangan School Visit: satu lembar A4 per anak.
 * Isi: nama anak, kegiatan, bintang tiap misi (dari angka 1-5 yang diisi
 * fasilitator), dan badge misi. Badge didapat bila bintang mencapai batas
 * yang diatur Admin; yang belum didapat digambar abu-abu.
 */

const A4 = [595.28, 841.89];
const M = 40;
const PURPLE = '#4E1D69';
const PURPLE_SOFT = '#F4EEFB';
const PURPLE_LINE = '#E4D7F2';
const INK = '#1E1B2E';
const MUTED = '#6B6880';
const SUN = '#F6C453';
const SUN_SOFT = '#FEF3D6';
const STAR_EMPTY = '#E7DFF1';
const GREY = '#C9C5D3';
const LOGO = path.join(__dirname, '..', 'assets', 'kidversa_ungu.png');

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function longDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

function safeName(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'anak';
}

function fileNameFor(report) {
  return `Rapor-School-Visit_${safeName(report.child.name)}_${String(report.date || '').slice(0, 10)}.pdf`;
}

function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || 'Petualang';
}

function initials(text) {
  return String(text || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

function drawStar(doc, cx, cy, r, fill) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const rad = i % 2 === 0 ? r : r * 0.46;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  doc.save();
  doc.polygon(...pts).fillColor(fill).fill();
  doc.restore();
}

/** Bintang 0-5 dengan setengah bintang (misal 3,5 = tiga penuh + satu setengah). */
function drawStars(doc, x, cy, value, r, gap) {
  const v = Math.max(0, Math.min(5, Math.round((Number(value) || 0) * 2) / 2));
  for (let i = 1; i <= 5; i += 1) {
    const cx = x + (i - 1) * gap + r;
    if (i <= v) {
      drawStar(doc, cx, cy, r, SUN);
    } else if (i - 0.5 === v) {
      drawStar(doc, cx, cy, r, STAR_EMPTY);
      doc.save();
      doc.rect(cx - r - 1, cy - r - 1, r + 1, r * 2 + 2).clip();
      drawStar(doc, cx, cy, r, SUN);
      doc.restore();
    } else {
      drawStar(doc, cx, cy, r, STAR_EMPTY);
    }
  }
}

function fmtStars(n) {
  return String(Math.round((Number(n) || 0) * 2) / 2).replace('.', ',');
}

function badgeFilePath(file) {
  if (!file) return null;
  const root = path.resolve(config.uploadsDir, 'sv-badges');
  const target = path.resolve(config.uploadsDir, file);
  if (!target.startsWith(root) || !fs.existsSync(target)) return null;
  return target;
}

/** Satu badge: gambar Admin bila ada, selain itu lingkaran warna + inisial. */
function drawBadge(doc, m, cx, cy, size) {
  const r = size / 2;
  const file = badgeFilePath(m.badgeFile);
  doc.save();
  doc.circle(cx, cy, r + 3).fillColor(m.badgeEarned ? SUN : '#EEECF2').fill();
  doc.restore();
  let drawn = false;
  if (file) {
    try {
      doc.save();
      doc.circle(cx, cy, r).clip();
      if (!m.badgeEarned) doc.opacity(0.28);
      doc.image(file, cx - r, cy - r, { width: size, height: size });
      doc.restore();
      drawn = true;
    } catch (err) {
      doc.restore();
    }
  }
  if (!drawn) {
    doc.save();
    doc.circle(cx, cy, r).fillColor(m.badgeEarned ? (m.badgeColor || PURPLE) : GREY).fill();
    doc.restore();
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(size * 0.3)
      .text(initials(m.badgeName || m.name), cx - r, cy - size * 0.17, { width: size, align: 'center', lineBreak: false });
  }
}

function closingLine(report) {
  const name = firstName(report.child.name);
  const total = report.missions.length;
  const got = report.badgesEarned || 0;
  if (!total) return `Terima kasih sudah ikut School Visit, ${name}.`;
  if (got === total) return `Semua ${total} badge sudah kamu kumpulkan, ${name}. Ceritakan petualanganmu di rumah, ya!`;
  if (got > 0) return `Kamu sudah mengumpulkan ${got} dari ${total} badge. Badge berikutnya menunggumu di petualangan selanjutnya!`;
  return `Kamu sudah berani mencoba semua misi, ${name}. Badge pertamamu menunggu di petualangan berikutnya!`;
}

/** Menggambar satu rapor pada halaman A4 aktif. */
function drawPage(doc, report) {
  const [W, H] = A4;
  const inner = W - M * 2;
  const missions = report.missions.slice(0, 8);

  // Bingkai tipis halaman
  doc.save();
  doc.roundedRect(18, 18, W - 36, H - 36, 18).lineWidth(1.5).strokeColor(PURPLE_LINE).stroke();
  doc.restore();

  // Kepala: logo + judul dokumen
  let y = M;
  try { doc.image(LOGO, M, y, { height: 30 }); } catch (err) { /* logo opsional */ }
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(9)
    .text('RAPOR PETUALANGAN', M, y + 2, { width: inner, align: 'right', characterSpacing: 1.4 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text(`Kidversa School Visit  ·  ${longDate(report.date)}`, M, y + 16, { width: inner, align: 'right' });
  y += 50;

  // Sambutan besar + total bintang
  const heroH = 112;
  doc.save();
  doc.roundedRect(M, y, inner, heroH, 16).fillColor(PURPLE).fill();
  doc.restore();
  const medal = 86;
  const mx = M + inner - medal / 2 - 18;
  const my = y + heroH / 2;
  doc.save();
  doc.circle(mx, my, medal / 2).fillColor(SUN).fill();
  doc.restore();
  drawStar(doc, mx, my - 14, 13, '#FFFFFF');
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(19)
    .text(fmtStars(report.totalStars), mx - medal / 2, my + 2, { width: medal, align: 'center', lineBreak: false });
  doc.font('Helvetica').fontSize(8)
    .text(`dari ${report.maxStars} bintang`, mx - medal / 2, my + 23, { width: medal, align: 'center', lineBreak: false });

  const textW = inner - medal - 56;
  doc.fillColor('#E9DDF6').font('Helvetica-Bold').fontSize(9)
    .text('SELAMAT,', M + 22, y + 20, { characterSpacing: 1.2 });
  // Nama panjang: kecilkan huruf sampai muat satu baris (paling kecil 16pt).
  const hello = `${report.child.name}!`;
  let nameSize = 26;
  doc.font('Helvetica-Bold');
  while (nameSize > 16 && doc.fontSize(nameSize).widthOfString(hello) > textW) nameSize -= 1;
  doc.fillColor('#FFFFFF').fontSize(nameSize)
    .text(hello, M + 22, y + 33 + (26 - nameSize) / 2, { width: textW, height: 32, ellipsis: true, lineBreak: false });
  doc.fillColor('#F1E9FA').font('Helvetica').fontSize(10.5)
    .text(report.programTitle, M + 22, y + 68, { width: textW, height: 14, ellipsis: true, lineBreak: false });
  doc.fillColor('#D9C8EC').font('Helvetica').fontSize(9.5)
    .text([report.schoolName, report.child.className ? `Kelas ${report.child.className}` : ''].filter(Boolean).join('  ·  '),
      M + 22, y + 85, { width: textW, height: 13, ellipsis: true, lineBreak: false });
  y += heroH + 24;

  // Bintang tiap misi
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Bintang tiap misi', M, y);
  y += 22;
  const rowH = missions.length > 6 ? 28 : 36;
  missions.forEach((m, i) => {
    const ry = y + i * rowH;
    doc.save();
    doc.roundedRect(M, ry, inner, rowH - 5, 10).fillColor(i % 2 ? '#FFFFFF' : PURPLE_SOFT).fill();
    doc.restore();
    const nameW = inner - 140;
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5)
      .text(m.name, M + 14, ry + (m.assessed || m.stars ? 5 : 9), { width: nameW, height: 13, ellipsis: true, lineBreak: false });
    if (m.assessed || m.stars) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
        .text(m.criteria || m.label, M + 14, ry + 18, { width: nameW, height: 11, ellipsis: true, lineBreak: false });
    }
    drawStars(doc, M + inner - 118, ry + (rowH - 5) / 2, m.stars, 9, 21);
  });
  y += missions.length * rowH + 18;

  // Badge
  const earned = report.badgesEarned || 0;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Badge yang kamu kumpulkan', M, y, { continued: true })
    .fillColor(MUTED).font('Helvetica').fontSize(10).text(`   ${earned} dari ${missions.length}`);
  y += 24;
  const perRow = missions.length > 4 ? Math.ceil(missions.length / 2) : Math.max(missions.length, 1);
  const cellW = inner / perRow;
  const badgeRows = Math.ceil(missions.length / perRow);
  // Sisa ruang sampai kotak pesan penutup menentukan besar badge.
  const room = (H - M - 40 - 62 - 8) - y;
  const cellH = Math.min(104, Math.floor(room / badgeRows));
  const size = Math.max(34, Math.min(64, cellW - 34, cellH - 40));
  missions.forEach((m, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const cx = M + cellW * col + cellW / 2;
    const cy = y + row * cellH + size / 2 + 4;
    drawBadge(doc, m, cx, cy, size);
    doc.fillColor(m.badgeEarned ? INK : MUTED).font(m.badgeEarned ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
      .text(m.badgeName || m.name, cx - cellW / 2 + 4, cy + size / 2 + 8, { width: cellW - 8, align: 'center', height: 11, ellipsis: true, lineBreak: false });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text(m.badgeEarned ? 'Didapat' : `Butuh ${m.badgeMinStars} bintang`, cx - cellW / 2 + 4, cy + size / 2 + 20,
        { width: cellW - 8, align: 'center', lineBreak: false });
  });
  y += badgeRows * cellH + 8;

  // Pesan penutup: selalu di atas kaki halaman
  const fy = H - M - 40;
  y = Math.min(y, fy - 62);
  doc.save();
  doc.roundedRect(M, y, inner, 46, 12).fillColor(SUN_SOFT).fill();
  doc.restore();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11)
    .text(closingLine(report), M + 16, y + 10, { width: inner - 32, height: 30, ellipsis: true });

  // Kaki: arti bintang + guru pemandu
  doc.save();
  doc.moveTo(M, fy).lineTo(W - M, fy).lineWidth(0.8).strokeColor(PURPLE_LINE).stroke();
  doc.restore();
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text('Bintang 0 sampai 5 (bisa setengah) dihitung dari tingkat rubrik tiap misi.', M, fy + 9, { width: inner, height: 11, ellipsis: true, lineBreak: false });
  doc.text(`Fasilitator: ${report.guideName || '-'}`, M, fy + 23, { width: inner / 2, lineBreak: false });
  doc.text(`${report.code || ''}  ·  Kidversa`, M + inner / 2, fy + 23, { width: inner / 2, align: 'right', lineBreak: false });
}

/** Satu PDF berisi satu atau beberapa rapor (satu halaman A4 per anak). */
function renderPdf(reports) {
  return new Promise((resolve, reject) => {
    const list = Array.isArray(reports) ? reports : [reports];
    const doc = new PDFDocument({ size: A4, margin: 0, autoFirstPage: false, info: { Title: 'Rapor Petualangan School Visit', Author: 'Kidversa' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    list.forEach((r) => { doc.addPage({ size: A4, margin: 0 }); drawPage(doc, r); });
    doc.end();
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * ZIP berisi PDF per anak (folder per kegiatan lalu per kelas), satu PDF
 * gabungan siap cetak, dan rekap.csv.
 */
async function streamZip(res, reports, zipName) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('error', (err) => { res.destroy(err); });
  archive.pipe(res);
  const multiVisit = new Set(reports.map((r) => r.visitId)).size > 1;
  const used = new Set();
  for (const r of reports) {
    const folder = [
      multiVisit ? `${String(r.date || '').slice(0, 10)}_${safeName(r.programTitle)}` : null,
      `Kelas-${safeName(r.child.className || 'Tanpa-Kelas')}`,
    ].filter(Boolean).join('/');
    // eslint-disable-next-line no-await-in-loop
    let name = `${folder}/${fileNameFor(r)}`;
    // Dua anak bernama sama: tambahkan nomor anak agar berkas tidak tertimpa.
    if (used.has(name)) name = name.replace(/\.pdf$/, `_${r.child.id}.pdf`);
    used.add(name);
    archive.append(await renderPdf(r), { name });
  }
  archive.append(await renderPdf(reports), { name: 'Semua-Rapor-siap-cetak.pdf' });
  const header = ['Tanggal', 'Kegiatan', 'Sekolah', 'Kelas', 'Nama Anak', 'Guru Kelas', 'Total Bintang', 'Maks Bintang', 'Rata-rata'];
  const missionNames = [...new Set(reports.flatMap((r) => r.missions.map((m) => m.name)))];
  const rows = [header.concat(missionNames).map(csvCell).join(';')];
  reports.forEach((r) => {
    const byName = Object.fromEntries(r.missions.map((m) => [m.name, m.stars || '']));
    rows.push([String(r.date || '').slice(0, 10), r.programTitle, r.schoolName, r.child.className, r.child.name, r.child.teacherName,
      r.totalStars, r.maxStars, r.average].concat(missionNames.map((n) => byName[n] ?? '')).map(csvCell).join(';'));
  });
  archive.append(`﻿${rows.join('\r\n')}`, { name: 'rekap-bintang.csv' });
  await archive.finalize();
}

module.exports = { renderPdf, streamZip, fileNameFor, safeName };
