const PDFDocument = require('pdfkit');
const { drawLetterhead, COMPANY } = require('./visit-letter.service');

/**
 * BAP (Berita Acara Pembayaran) Honorarium Fasilitator - bulanan.
 *
 * Isi: kop Kidversa, judul & nomor, pembuka "Pada hari ini ...", Pihak Pertama
 * (Kidversa) dan Pihak Kedua (fasilitator), tabel rincian tugas, jumlah,
 * penyesuaian, total + terbilang, rekening tujuan, status pembayaran,
 * pernyataan penutup, dan tanda tangan kedua pihak.
 */

const BLACK = '#000000';
const GREY = '#555555';
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const UNITS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
/** Angka ke kata (bahasa Indonesia), untuk "terbilang". */
function terbilang(n) {
  const x = Math.floor(Math.abs(Number(n) || 0));
  if (x < 12) return UNITS[x];
  if (x < 20) return `${terbilang(x - 10)} belas`;
  if (x < 100) return `${terbilang(Math.floor(x / 10))} puluh ${terbilang(x % 10)}`.trim();
  if (x < 200) return `seratus ${terbilang(x - 100)}`.trim();
  if (x < 1000) return `${terbilang(Math.floor(x / 100))} ratus ${terbilang(x % 100)}`.trim();
  if (x < 2000) return `seribu ${terbilang(x - 1000)}`.trim();
  if (x < 1e6) return `${terbilang(Math.floor(x / 1000))} ribu ${terbilang(x % 1000)}`.trim();
  if (x < 1e9) return `${terbilang(Math.floor(x / 1e6))} juta ${terbilang(x % 1e6)}`.trim();
  return `${terbilang(Math.floor(x / 1e9))} miliar ${terbilang(x % 1e9)}`.trim();
}
function rupiahWords(n) {
  const w = terbilang(n).replace(/\s+/g, ' ').trim();
  const text = w ? `${w} rupiah` : 'nol rupiah';
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const money = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
function dateParts(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return { day: DAYS[d.getUTCDay()], date: d.getUTCDate(), month: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear() };
}
function longDate(iso) {
  if (!iso) return '-';
  const p = dateParts(iso);
  return `${p.date} ${p.month} ${p.year}`;
}
function todayJkt() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }

function ensureSpace(doc, need) {
  if (doc.y + need > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
}

function row(doc, left, widths, cells, { head = false, bold = false, aligns = [] } = {}) {
  const pad = 4;
  const font = head || bold ? 'Helvetica-Bold' : 'Helvetica';
  doc.font(font).fontSize(8.8);
  const h = Math.max(...cells.map((c, i) => doc.heightOfString(String(c), { width: widths[i] - pad * 2 }))) + pad * 2;
  ensureSpace(doc, h);
  const y = doc.y;
  const total = widths.reduce((a, b) => a + b, 0);
  if (head) doc.rect(left, y, total, h).fill('#EDEDED');
  let x = left;
  cells.forEach((c, i) => {
    doc.fillColor(BLACK).font(font).fontSize(8.8).text(String(c), x + pad, y + pad, { width: widths[i] - pad * 2, align: aligns[i] || 'left' });
    x += widths[i];
  });
  doc.lineWidth(0.5).strokeColor(BLACK).rect(left, y, total, h).stroke();
  x = left;
  widths.slice(0, -1).forEach((w) => { x += w; doc.moveTo(x, y).lineTo(x, y + h).stroke(); });
  doc.y = y + h;
}

function party(doc, left, width, title, lines) {
  ensureSpace(doc, 70);
  doc.font('Times-Bold').fontSize(11).fillColor(BLACK).text(title, left, doc.y, { width });
  lines.forEach(([label, value]) => {
    const y = doc.y;
    doc.font('Times-Roman').fontSize(11).text(label, left + 16, y, { width: 120 });
    doc.text(':', left + 136, y, { width: 10 });
    doc.text(value || '-', left + 148, y, { width: width - 148 });
  });
  doc.moveDown(0.4);
}

function createBap(bap) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 48, left: 56, right: 56 }, bufferPages: true, info: {
    Title: `BAP Honorarium Fasilitator ${bap.periodLabel} - ${bap.name}`,
    Author: 'Kidversa',
  } });
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  drawLetterhead(doc, left, right);

  doc.font('Times-Bold').fontSize(13.5).fillColor(BLACK)
    .text('BERITA ACARA PEMBAYARAN (BAP)', left, doc.y, { width, align: 'center' });
  doc.text('HONORARIUM FASILITATOR', { width, align: 'center' });
  doc.font('Times-Roman').fontSize(11).text(`Periode ${bap.periodLabel}`, { width, align: 'center' });
  doc.fontSize(10.5).text(`Nomor: ${bap.bapNumber}`, { width, align: 'center' });
  doc.moveDown(1);

  const baseDate = bap.paidAt ? String(bap.paidAt).slice(0, 10) : (bap.approvedAt ? String(bap.approvedAt).slice(0, 10) : todayJkt());
  const p = dateParts(baseDate);
  doc.font('Times-Roman').fontSize(11).text(
    `Pada hari ini ${p.day}, tanggal ${terbilang(p.date)} bulan ${p.month} tahun ${terbilang(p.year)} (${longDate(baseDate)}), kami yang bertanda tangan di bawah ini:`,
    left, doc.y, { width, align: 'justify', lineGap: 2 },
  );
  doc.moveDown(0.6);

  party(doc, left, width, 'I. PIHAK PERTAMA', [
    ['Nama', 'Admin Kidversa'],
    ['Jabatan', 'Bagian Keuangan / Pengelola Program'],
    ['Instansi', COMPANY.name],
  ]);
  doc.font('Times-Roman').fontSize(11).text('Selanjutnya disebut PIHAK PERTAMA.', left + 16, doc.y, { width: width - 16 });
  doc.moveDown(0.6);
  party(doc, left, width, 'II. PIHAK KEDUA', [
    ['Nama', bap.name],
    ['Kode fasilitator', bap.code || `#${bap.teacherId}`],
    ['Nomor HP', bap.phone],
    ['Jabatan', 'Fasilitator Kidversa'],
  ]);
  doc.font('Times-Roman').fontSize(11).text('Selanjutnya disebut PIHAK KEDUA.', left + 16, doc.y, { width: width - 16 });
  doc.moveDown(0.8);

  doc.text(
    `${bap.status === 'paid' ? 'PIHAK PERTAMA telah membayarkan' : 'PIHAK PERTAMA menyetujui pembayaran'} honorarium kepada PIHAK KEDUA atas pelaksanaan tugas sebagai fasilitator selama ${bap.periodLabel}, dengan rincian sebagai berikut:`,
    left, doc.y, { width, align: 'justify', lineGap: 2 },
  );
  doc.moveDown(0.5);

  const widths = [0.05, 0.14, 0.33, 0.2, 0.12, 0.16].map((r) => r * width);
  const aligns = ['center', 'left', 'left', 'left', 'left', 'right'];
  row(doc, left, widths, ['No', 'Tanggal', 'Kegiatan', 'Lokasi', 'Peran', 'Honor'], { head: true, aligns });
  bap.items.forEach((it, i) => {
    row(doc, left, widths, [i + 1, longDate(it.date), `${it.kind}: ${it.activity}${it.participants ? `\n${it.participants} peserta` : ''}`, it.place, it.role, money(it.amount)], { aligns });
  });
  const labelW = widths.slice(0, 5).reduce((a, b) => a + b, 0);
  const sumRow = (label, value, bold = false) => row(doc, left, [labelW, widths[5]], [label, value], { bold, aligns: ['right', 'right'] });
  sumRow(`Jumlah honor (${bap.items.length} tugas)`, money(bap.gross));
  if (bap.adjustment) sumRow(`Penyesuaian: ${bap.adjustmentNote || '-'}`, `${bap.adjustment > 0 ? '+' : '-'} ${money(Math.abs(bap.adjustment))}`);
  sumRow('TOTAL DIBAYARKAN', money(bap.net), true);

  doc.moveDown(0.5);
  ensureSpace(doc, 60);
  doc.font('Times-Italic').fontSize(11).fillColor(BLACK).text(`Terbilang: ${rupiahWords(bap.net)}.`, left, doc.y, { width });
  doc.moveDown(0.6);
  doc.font('Times-Roman').fontSize(11);
  const bank = bap.bank || {};
  const bankText = bank.number
    ? `rekening ${bank.bank || 'bank'} nomor ${bank.number} atas nama ${bank.holder || bap.name}`
    : (bap.status === 'paid' ? 'rekening PIHAK KEDUA' : 'rekening PIHAK KEDUA (mohon diisi di menu Honor & Rekening)');
  doc.text(
    bap.status === 'paid'
      ? `Pembayaran telah ditransfer ke ${bankText}${bap.transferRef ? ` dengan referensi ${bap.transferRef}` : ''} pada ${longDate(String(bap.paidAt).slice(0, 10))}.`
      : `Pembayaran akan ditransfer ke ${bankText}.`,
    left, doc.y, { width, align: 'justify', lineGap: 2 },
  );
  doc.moveDown(0.6);
  doc.text(
    'Dengan ditandatanganinya Berita Acara ini, PIHAK KEDUA menyatakan bahwa rincian tugas di atas benar telah dilaksanakan dan honorarium tersebut diterima sesuai ketentuan. Berita Acara ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.',
    left, doc.y, { width, align: 'justify', lineGap: 2 },
  );

  ensureSpace(doc, 130);
  doc.moveDown(1.2);
  const y = doc.y;
  const colW = width / 2;
  doc.font('Times-Roman').fontSize(11);
  doc.text(`Bandung, ${longDate(baseDate)}`, left + colW, y, { width: colW, align: 'center' });
  doc.text('PIHAK KEDUA,', left + colW, y + 16, { width: colW, align: 'center' });
  doc.text('Fasilitator', left + colW, y + 30, { width: colW, align: 'center' });
  doc.text('PIHAK PERTAMA,', left, y + 16, { width: colW, align: 'center' });
  doc.text('Admin Kidversa', left, y + 30, { width: colW, align: 'center' });
  doc.font('Times-Bold').text('(..............................)', left, y + 96, { width: colW, align: 'center' });
  doc.text(`( ${bap.name} )`, left + colW, y + 96, { width: colW, align: 'center' });

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor(GREY)
      .text(`${bap.bapNumber} - Halaman ${i + 1} dari ${range.count}`, left, doc.page.height - keep + 14, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  return doc;
}

function fileName(bap) {
  const safe = (x) => String(x).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `BAP-Honor-${safe(bap.name)}-${bap.period}.pdf`;
}

module.exports = { createBap, fileName, terbilang, rupiahWords };
