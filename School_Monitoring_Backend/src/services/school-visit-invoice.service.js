const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const config = require('../config');

/**
 * SchoolVisitInvoiceService - PDF invoice Kidversa School Visit.
 *
 * Isi mengikuti format invoice resmi Kidversa:
 *   kop (logo putih + nomor invoice) -> ditagihkan kepada & detail invoice ->
 *   kegiatan (sesi per kelas) -> rincian biaya + terbilang -> tahap pembayaran
 *   -> rekening & QRIS -> tanda tangan.
 * Tampilan dibuat sederhana: satu warna ungu, garis tipis, tanpa blok tebal.
 * Setiap teks ditulis di dalam kotak berukuran tetap dan tinggi baris dihitung
 * dari isinya, sehingga tidak ada teks yang saling menimpa.
 */

const PAGE = { width: 595.28, height: 841.89, margin: 44 };
const CONTENT_BOTTOM = PAGE.height - 46; // batas isi sebelum catatan kaki
const PURPLE = '#4E1D69';
const PURPLE_SOFT = '#F5F0FA';
const INK = '#1E1B2E';
const MUTED = '#6B7280';
const LINE = '#E4DDEC';
const GREEN = '#0D7A3E';
const AMBER = '#B45309';
const RED = '#B91C1C';

const LOGO_PUTIH = path.join(__dirname, '..', 'assets', 'kidversa_putih.png');
const SESSION_GAP_MINUTES = 15;

/* ----------------------------------------------------------------------- */
/* Format                                                                   */
/* ----------------------------------------------------------------------- */

function money(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

function toDate(value) {
  if (!value) return null;
  const date = new Date(String(value).length <= 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value, withDay = false) {
  const date = toDate(value);
  if (!date) return '-';
  return date.toLocaleDateString('id-ID', {
    ...(withDay ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function addDays(value, days) {
  const date = toDate(value);
  if (!date) return null;
  date.setDate(date.getDate() + days);
  return date;
}

/** "09:15" + 60 menit -> { start: 555, end: 615 } dalam menit. */
function parseClock(text) {
  const m = String(text || '').match(/(\d{1,2})[:.](\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function clock(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];

function terbilangRaw(n) {
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${terbilangRaw(n - 10)} belas`;
  if (n < 100) return `${terbilangRaw(Math.floor(n / 10))} puluh ${terbilangRaw(n % 10)}`;
  if (n < 200) return `seratus ${terbilangRaw(n - 100)}`;
  if (n < 1000) return `${terbilangRaw(Math.floor(n / 100))} ratus ${terbilangRaw(n % 100)}`;
  if (n < 2000) return `seribu ${terbilangRaw(n - 1000)}`;
  if (n < 1e6) return `${terbilangRaw(Math.floor(n / 1000))} ribu ${terbilangRaw(n % 1000)}`;
  if (n < 1e9) return `${terbilangRaw(Math.floor(n / 1e6))} juta ${terbilangRaw(n % 1e6)}`;
  if (n < 1e12) return `${terbilangRaw(Math.floor(n / 1e9))} miliar ${terbilangRaw(n % 1e9)}`;
  return `${terbilangRaw(Math.floor(n / 1e12))} triliun ${terbilangRaw(n % 1e12)}`;
}

/** 2500000 -> "Dua juta lima ratus ribu rupiah" */
function terbilang(value) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  if (n === 0) return 'Nol rupiah';
  const text = `${terbilangRaw(n)} rupiah`.replace(/\s+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function statusMeta(request) {
  if (request.paymentStatus === 'paid') return { label: 'LUNAS', color: GREEN };
  if (request.paymentStatus === 'waived') return { label: 'DIBEBASKAN', color: GREEN };
  if (request.paymentStatus === 'dp_paid') return { label: 'DP DITERIMA', color: '#0369A1' };
  if (request.paymentStatus === 'waiting_verification') return { label: 'MENUNGGU VERIFIKASI', color: AMBER };
  if (request.paymentStatus === 'rejected') return { label: 'BUKTI DITOLAK', color: RED };
  return { label: 'BELUM DIBAYAR', color: AMBER };
}

/* ----------------------------------------------------------------------- */
/* Data pendukung (rekening, QRIS, tanda tangan)                            */
/* ----------------------------------------------------------------------- */

function safeUpload(relPath, folder) {
  if (!relPath) return null;
  const target = path.resolve(config.uploadsDir, relPath);
  const root = path.resolve(config.uploadsDir, folder);
  return target.startsWith(root) && fs.existsSync(target) ? target : null;
}

function loadPaymentInfo(request) {
  const info = { bank: null, qris: null };
  try {
    const { schoolVisitPaymentMethods } = require('../models/school-visit.model');
    const methods = schoolVisitPaymentMethods();
    const chosen = methods.find((m) => m.code === request.paymentMethod) || null;
    info.bank = chosen && !chosen.isQris ? chosen : (methods.find((m) => !m.isQris) || null);
    const qris = chosen && chosen.isQris ? chosen : (methods.find((m) => m.isQris) || null);
    if (qris) info.qris = { ...qris, imagePath: safeUpload(qris.image, 'sv-qris') };
  } catch (err) { /* tanpa info pembayaran */ }
  return info;
}

function loadSignature() {
  try {
    const schoolVisitModel = require('../models/school-visit.model');
    const sig = schoolVisitModel.getInvoiceSignature();
    return { ...sig, imagePath: safeUpload(sig.image, 'sv-signature') };
  } catch (err) {
    return { name: '', title: 'Kidversa', city: 'Bandung', imagePath: null };
  }
}

/** Sesi per kelas: Kelas 1 -> Sesi 1, Kelas 4 -> Sesi 2, dst. */
function buildSessions(request) {
  const duration = Number(request.program && request.program.durationMinutes) || 60;
  const start = parseClock(request.scheduledTime || request.preferredTime);
  const groups = [];
  (request.children || []).forEach((child) => {
    const name = String(child.className || '').trim() || 'Peserta';
    const found = groups.find((g) => g.className === name);
    if (found) found.count += 1;
    else groups.push({ className: name, count: 1 });
  });
  if (groups.length === 0) {
    groups.push({ className: request.classLevel || 'Peserta', count: Number(request.participants) || 0 });
  }
  return groups.map((g, i) => {
    let time = '-';
    if (start !== null) {
      const s = start + i * (duration + SESSION_GAP_MINUTES);
      time = `${clock(s)} - ${clock(s + duration)} WIB`;
    }
    const label = /^\d/.test(g.className) ? `Kelas ${g.className}` : g.className;
    return { session: `Sesi ${i + 1}`, classLabel: label, time, count: g.count };
  });
}

/* ----------------------------------------------------------------------- */
/* Penggambar                                                               */
/* ----------------------------------------------------------------------- */

function createWriter(doc) {
  const M = PAGE.margin;
  const W = PAGE.width - M * 2;
  const state = { y: M };

  function ensure(height) {
    if (state.y + height > CONTENT_BOTTOM) {
      doc.addPage();
      state.y = M;
    }
  }

  function textHeight(text, width, font, size) {
    doc.font(font).fontSize(size);
    return doc.heightOfString(String(text || ''), { width, lineGap: 1.5 });
  }

  function section(title) {
    ensure(40);
    state.y += 12;
    doc.rect(M, state.y, 3, 14).fill(PURPLE);
    doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(11)
      .text(title, M + 10, state.y + 2, { width: W - 10, lineBreak: false });
    state.y += 20;
  }

  /**
   * Tabel sederhana. columns: [{ label, width, align }]
   * rows: [{ cells: [...], bold?: [idx], sub?: { idx: 'teks kecil' } }]
   */
  function table(columns, rows, opts = {}) {
    const padX = 7;
    const padY = 5;
    const headH = 20;
    const drawHead = () => {
      let x = M;
      doc.rect(M, state.y, W, headH).fill(PURPLE);
      columns.forEach((c) => {
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5)
          .text(c.label, x + padX, state.y + 6, { width: c.width - padX * 2, align: c.align || 'left', lineBreak: false });
        x += c.width;
      });
      state.y += headH;
    };
    ensure(headH + 26);
    drawHead();

    rows.forEach((row, rIdx) => {
      // Tinggi baris = sel tertinggi.
      const heights = columns.map((c, i) => {
        const bold = (row.bold || []).includes(i);
        let h = textHeight(row.cells[i], c.width - padX * 2, bold ? 'Helvetica-Bold' : 'Helvetica', 9);
        if (row.sub && row.sub[i]) h += 2 + textHeight(row.sub[i], c.width - padX * 2, 'Helvetica', 7.8);
        return h;
      });
      const rowH = Math.max(...heights) + padY * 2;
      if (state.y + rowH > CONTENT_BOTTOM) {
        doc.addPage();
        state.y = M;
        drawHead();
      }
      if (rIdx % 2 === 1) doc.rect(M, state.y, W, rowH).fill(PURPLE_SOFT);
      let x = M;
      columns.forEach((c, i) => {
        const bold = (row.bold || []).includes(i);
        const color = (row.colors && row.colors[i]) || INK;
        const hasSub = row.sub && row.sub[i];
        const ownH = heights[i];
        const top = hasSub || c.valign === 'top' ? state.y + padY : state.y + (rowH - ownH) / 2;
        doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
          .text(String(row.cells[i] ?? ''), x + padX, top, { width: c.width - padX * 2, align: c.align || 'left', lineGap: 1.5 });
        if (hasSub) {
          doc.fillColor(MUTED).font('Helvetica').fontSize(7.8)
            .text(row.sub[i], x + padX, doc.y + 2, { width: c.width - padX * 2, align: c.align || 'left', lineGap: 1.5 });
        }
        x += c.width;
      });
      doc.rect(M, state.y + rowH - 0.6, W, 0.6).fill(LINE);
      state.y += rowH;
    });
    if (opts.after !== false) state.y += 2;
  }

  return { M, W, state, ensure, section, table, textHeight };
}

/* ----------------------------------------------------------------------- */
/* Invoice                                                                  */
/* ----------------------------------------------------------------------- */

function streamInvoicePdf(res, request) {
  const invoiceNo = request.invoiceNumber || request.paymentCode || `INV-${request.requestCode}`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${invoiceNo}.pdf"`);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: { Title: `Invoice ${invoiceNo} - Kidversa School Visit`, Author: 'Kidversa' },
  });
  doc.pipe(res);

  const wr = createWriter(doc);
  const { M, W, state } = wr;
  const right = M + W;
  const status = statusMeta(request);
  const programTitle = request.program ? request.program.title : 'School Visit';
  const visitDate = request.scheduledDate || request.preferredDate;
  const city = request.city || '';
  const isDp = request.paymentScheme === 'dp';
  const settled = ['paid', 'waived'].includes(request.paymentStatus);
  const deadlineDays = 3;
  const settleBy = addDays(visitDate, -deadlineDays);

  /* --- Kop --------------------------------------------------------------- */
  const bandH = 70;
  doc.rect(M, M, W, bandH).fill(PURPLE);
  let logoOk = false;
  if (fs.existsSync(LOGO_PUTIH)) {
    try {
      doc.image(LOGO_PUTIH, M + 6, M + 6, { fit: [150, bandH - 12], align: 'left', valign: 'center' });
      logoOk = true;
    } catch (err) { logoOk = false; }
  }
  if (!logoOk) {
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(20)
      .text('KIDVERSA', M + 16, M + 28, { width: 200, lineBreak: false });
  }
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(26)
    .text('INVOICE', right - 230, M + 12, { width: 214, align: 'right', lineBreak: false });
  doc.fillColor('#E9D8F5').font('Helvetica-Bold').fontSize(9)
    .text(invoiceNo, right - 230, M + 44, { width: 214, align: 'right', lineBreak: false });
  state.y = M + bandH;

  // Baris subjudul
  const subtitle = `Kidversa Goes To School  |  ${programTitle}`;
  const subH = wr.textHeight(subtitle, W - 20, 'Helvetica-Bold', 9.5) + 10;
  doc.rect(M, state.y, W, subH).fill(PURPLE_SOFT);
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(9.5)
    .text(subtitle, M + 10, state.y + 5, { width: W - 20, lineGap: 1.5 });
  state.y += subH + 12;

  /* --- Ditagihkan kepada & detail invoice ------------------------------- */
  const colW = (W - 14) / 2;
  const leftX = M;
  const rightX = M + colW + 14;
  const top = state.y;

  const billLines = [
    { text: request.picName || request.schoolName || '-', bold: true, size: 10.5 },
    { text: request.picName ? (request.schoolName || '') : '', size: 9.5 },
    { text: city || request.schoolAddress || '', size: 9.5 },
  ].filter((l) => l.text);
  const detailLines = [
    ['No. Invoice', invoiceNo],
    ['No. Surat', request.letterNumber || '-'],
    ['Tanggal terbit', formatDate(request.createdAt)],
    [isDp ? 'Pelunasan paling lambat' : 'Bayar paling lambat',
      formatDate(isDp ? settleBy : (request.expiresAt || settleBy))],
    ['Status', status.label],
  ];

  function boxHeader(x, label) {
    doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(8.5)
      .text(label, x, top, { width: colW, characterSpacing: 0.4, lineBreak: false });
    doc.rect(x, top + 13, colW, 0.8).fill(PURPLE);
  }
  boxHeader(leftX, 'DITAGIHKAN KEPADA');
  boxHeader(rightX, 'DETAIL INVOICE');

  let ly = top + 20;
  billLines.forEach((l) => {
    doc.fillColor(l.bold ? INK : MUTED).font(l.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(l.size)
      .text(l.text, leftX, ly, { width: colW, lineGap: 1.5 });
    ly = doc.y + 2;
  });

  let ry = top + 20;
  const labelW = 118;
  detailLines.forEach(([label, value]) => {
    const isStatus = label === 'Status';
    doc.fillColor(MUTED).font('Helvetica').fontSize(9)
      .text(label, rightX, ry, { width: labelW, lineBreak: false });
    doc.fillColor(isStatus ? status.color : INK).font('Helvetica-Bold').fontSize(9)
      .text(value, rightX + labelW, ry, { width: colW - labelW, lineGap: 1.5 });
    ry = Math.max(doc.y, ry + 11) + 3;
  });
  state.y = Math.max(ly, ry) + 4;

  /* --- Kegiatan ----------------------------------------------------------- */
  wr.section('Kegiatan');
  const where = [request.schoolName, city].filter(Boolean).join(', ');
  const whenText = `${formatDate(visitDate, true)}  |  ${where || '-'}`;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5)
    .text(whenText, M, state.y, { width: W, lineGap: 1.5 });
  state.y = doc.y + 6;

  const sessions = buildSessions(request);
  wr.table(
    [
      { label: 'Sesi', width: 80 },
      { label: 'Kelas', width: 150 },
      { label: 'Waktu', width: 170 },
      { label: 'Jumlah anak', width: W - 400, align: 'center' },
    ],
    sessions.map((s) => ({ cells: [s.session, s.classLabel, s.time, `${s.count} anak`], bold: [0] })),
  );

  /* --- Rincian biaya ------------------------------------------------------ */
  wr.section('Rincian Biaya');
  const unitPrice = Number(request.unitPrice || request.pricePerChild) || 0;
  const benefits = (request.program && request.program.benefits) || [];
  const isi = benefits.length ? `Isi: ${benefits.join(', ')}` : '';
  const costRows = sessions.map((s, i) => ({
    cells: [String(i + 1), `${programTitle}${sessions.length > 1 || s.classLabel !== 'Peserta' ? `: ${s.classLabel}` : ''}`,
      `${s.count} anak`, money(unitPrice * s.count)],
    bold: [1, 3],
    sub: isi ? { 1: isi } : undefined,
    colors: { 1: PURPLE },
  }));
  // Jumlah per kelas harus sama dengan subtotal tersimpan; bila beda (data lama), pakai satu baris.
  const rowsSum = sessions.reduce((acc, s) => acc + unitPrice * s.count, 0);
  const subtotal = Number(request.subtotal) || rowsSum;
  if (rowsSum !== subtotal) {
    costRows.splice(0, costRows.length, {
      cells: ['1', programTitle, `${request.participants || 0} anak`, money(subtotal)],
      bold: [1, 3],
      sub: isi ? { 1: isi } : undefined,
      colors: { 1: PURPLE },
    });
  }
  if (Number(request.adminFee) > 0) {
    costRows.push({
      cells: [String(costRows.length + 1), `Biaya admin (${request.paymentChannelLabel || 'transfer'})`, '1', money(request.adminFee)],
      bold: [3],
    });
  }
  const descW = W - 30 - 64 - 92;
  wr.table(
    [
      { label: 'No', width: 30, align: 'center' },
      { label: 'Deskripsi', width: descW },
      { label: 'Jumlah', width: 64, align: 'center' },
      { label: 'Subtotal', width: 92, align: 'right' },
    ],
    costRows,
    { after: false },
  );

  // Total
  const total = Number(request.price) || subtotal + (Number(request.adminFee) || 0);
  wr.ensure(48);
  doc.rect(M, state.y, W, 26).fill(PURPLE_SOFT);
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(11)
    .text('TOTAL', M, state.y + 8, { width: W - 92 - 14, align: 'right', lineBreak: false });
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(11.5)
    .text(money(total), right - 92, state.y + 7.5, { width: 85, align: 'right', lineBreak: false });
  state.y += 32;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text('Terbilang: ', M, state.y, { continued: true })
    .font('Helvetica').text(terbilang(total), { width: W, lineGap: 1.5 });
  state.y = doc.y + 2;

  /* --- Pembayaran --------------------------------------------------------- */
  wr.section('Pembayaran');
  const dpAmount = Number(request.dpAmount) || Math.round(total / 2);
  const dpDone = request.paymentStatus === 'dp_paid' || Boolean(request.dpPaidAt) || settled;
  const payRows = isDp
    ? [
      { cells: [`DP ${request.dpPercent || 50}%`, money(dpAmount), dpDone ? 'Sudah dibayar' : 'Dibayar setelah invoice diterima'], bold: [0, 1] },
      { cells: [`Pelunasan ${100 - (request.dpPercent || 50)}%`, money(total - dpAmount), settled ? 'Sudah dibayar' : `Paling lambat ${formatDate(settleBy)} (H-${deadlineDays})`], bold: [0, 1] },
    ]
    : [
      { cells: ['Lunas 100%', money(total), settled ? 'Sudah dibayar' : `Paling lambat ${formatDate(request.expiresAt || settleBy)}`], bold: [0, 1] },
    ];
  wr.table(
    [
      { label: 'Tahap', width: 130 },
      { label: 'Jumlah', width: 110, align: 'right' },
      { label: 'Keterangan', width: W - 240 },
    ],
    payRows,
  );

  /* --- Rekening & QRIS (kiri) + tanda tangan (kanan), satu baris ---------- */
  const sig = loadSignature();
  const sigW = 170;
  const boxW = W - sigW - 18;
  const lines = [];
  let qrisPath = null;
  if (!settled) {
    const pay = loadPaymentInfo(request);
    qrisPath = pay.qris && pay.qris.imagePath ? pay.qris.imagePath : null;
    if (pay.bank) {
      lines.push({ t: 'Transfer bank', f: 'Helvetica-Bold', s: 10, c: PURPLE });
      lines.push({ t: pay.bank.bankName || pay.bank.label, f: 'Helvetica', s: 9, c: INK });
      lines.push({ k: 'No. rekening: ', t: pay.bank.accountNumber || '-' });
      lines.push({ k: 'Atas nama: ', t: pay.bank.accountHolder || '-' });
    }
    if (pay.qris) {
      const merchant = pay.qris.merchantName || pay.qris.label;
      lines.push({ gap: 5 });
      lines.push({
        t: `${pay.bank ? 'Atau scan' : 'Scan'} QRIS${qrisPath ? ' di samping' : ''}. Nama merchant yang tampil saat scan: ${merchant}.`,
        f: 'Helvetica', s: 8.3, c: MUTED,
      });
    }
    lines.push({ gap: 4 });
    lines.push({ t: 'Mohon kirim bukti pembayaran.', f: 'Helvetica-Bold', s: 8.3, c: INK });
  } else {
    lines.push({ t: 'Pembayaran diterima', f: 'Helvetica-Bold', s: 10, c: GREEN });
    lines.push({ t: `${request.paidAt ? `Lunas pada ${formatDate(request.paidAt)}. ` : ''}Terima kasih.`, f: 'Helvetica', s: 9, c: INK });
  }

  const qrSize = 96;
  const textW = qrisPath ? boxW - qrSize - 36 : boxW - 24;
  const measure = () => lines.reduce((h, l) => {
    if (l.gap) return h + l.gap;
    if (l.k) return h + wr.textHeight(`${l.k}${l.t}`, textW, 'Helvetica', 9) + 2;
    return h + wr.textHeight(l.t, textW, l.f, l.s) + 2;
  }, 0);
  const boxH = Math.max(qrisPath ? qrSize + 18 : 0, measure() + 20);
  const sigH = 134;
  const rowH = Math.max(boxH, sigH);
  wr.ensure(rowH + 12);
  state.y += 12;
  const rowTop = state.y;

  doc.roundedRect(M, rowTop, boxW, boxH, 6).lineWidth(0.8).strokeColor(LINE).stroke();
  let ty = rowTop + 10;
  lines.forEach((l) => {
    if (l.gap) { ty += l.gap; return; }
    if (l.k) {
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(l.k, M + 12, ty, { width: textW, continued: true })
        .font('Helvetica').text(l.t, { lineGap: 1.5 });
    } else {
      doc.fillColor(l.c).font(l.f).fontSize(l.s).text(l.t, M + 12, ty, { width: textW, lineGap: 1.5 });
    }
    ty = doc.y + 2;
  });
  if (qrisPath) {
    const qx = M + boxW - qrSize - 10;
    doc.rect(qx - 8, rowTop, 0.8, boxH).fill(LINE);
    try {
      doc.image(qrisPath, qx, rowTop + (boxH - qrSize) / 2, { fit: [qrSize, qrSize], align: 'center', valign: 'center' });
    } catch (err) { /* gambar rusak: lewati */ }
  }

  // Tanda tangan
  const sx = right - sigW;
  let sy = rowTop;
  doc.fillColor(INK).font('Helvetica').fontSize(9.5)
    .text(`${sig.city || 'Bandung'}, ${formatDate(request.createdAt)}`, sx, sy, { width: sigW, align: 'center', lineBreak: false });
  sy += 13;
  doc.text('Hormat kami,', sx, sy, { width: sigW, align: 'center', lineBreak: false });
  sy += 13;
  if (sig.imagePath) {
    try {
      doc.image(sig.imagePath, sx + 8, sy, { fit: [sigW - 16, 76], align: 'center', valign: 'center' });
    } catch (err) { /* lewati */ }
  }
  sy += 81;
  doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(10)
    .text(sig.name || '(.................................)', sx, sy, { width: sigW, align: 'center', lineBreak: false });
  sy += 13;
  doc.fillColor(INK).font('Helvetica').fontSize(9.5)
    .text(sig.title || 'Kidversa', sx, sy, { width: sigW, align: 'center', lineBreak: false });
  state.y = rowTop + rowH;
  /* --- Catatan kaki di setiap halaman ------------------------------------ */
  const year = (toDate(request.createdAt) || new Date()).getFullYear();
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.rect(M, PAGE.height - 36, W, 0.6).fill(PURPLE);
    doc.fillColor(PURPLE).font('Helvetica').fontSize(8)
      .text(`© Kidversa ${year}  |  www.kidversa.fun`, M, PAGE.height - 27, { width: W, align: 'center', lineBreak: false });
  }

  doc.end();
}

/** Invoice sebagai Buffer PDF (dipakai untuk lampiran WhatsApp). */
function renderInvoicePdfBuffer(request) {
  const { PassThrough } = require('stream');
  return new Promise((resolve, reject) => {
    const sink = new PassThrough();
    sink.setHeader = () => {};
    const chunks = [];
    sink.on('data', (c) => chunks.push(c));
    sink.on('end', () => resolve(Buffer.concat(chunks)));
    sink.on('error', reject);
    try {
      streamInvoicePdf(sink, request);
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { streamInvoicePdf, renderInvoicePdfBuffer, terbilang };
