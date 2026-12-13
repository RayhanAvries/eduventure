import { qrMatrix, drawQrToCanvas } from './qrcode.js';

/**
 * E-Tiket PIC sebagai satu gambar PNG ukuran ponsel.
 * Satu rombongan, satu QR. Tidak ada QR per anak.
 */

const PURPLE = '#4e1d69';
const PURPLE_600 = '#6d28a8';
const PURPLE_SOFT = '#f4eefb';
const INK = '#1e1b2e';
const MUTED = '#6b6480';

function longDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function hhmm(value) {
  return String(value || '').slice(0, 5);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Potong teks agar muat satu baris. */
function fit(ctx, text, maxWidth) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxWidth) return t;
  while (t.length > 1 && ctx.measureText(`${t}...`).width > maxWidth) t = t.slice(0, -1);
  return `${t}...`;
}

function slug(text) {
  return String(text || 'peserta').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'peserta';
}

function canvasBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gambar tiket gagal dibuat.'))), 'image/png');
  });
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ======================================================================
 * E-Tiket PIC (satu tiket untuk satu pemesan), satu halaman ukuran ponsel.
 * 1080 x 1920 (9:16): pas dibuka penuh di layar HP dan tajam saat dipindai.
 * ==================================================================== */
const PW = 1080;
const PH = 1920;

export function picTicketFileName(ticket) {
  return `E-Tiket-${slug(ticket.institutionName || ticket.buyerName)}-${ticket.ticketCode}.png`;
}

/** Gambar E-Tiket PIC ke canvas baru. */
export function renderPicTicketCanvas(ticket, qrValue) {
  const canvas = document.createElement('canvas');
  canvas.width = PW;
  canvas.height = PH;
  const ctx = canvas.getContext('2d');
  const font = (weight, size) => `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif`;
  const M = 48;          // tepi kartu
  const P = 96;          // tepi teks
  const TW = PW - P * 2; // lebar teks
  const venue = ticket.venue || {};

  // Latar & kartu.
  ctx.fillStyle = PURPLE_SOFT;
  ctx.fillRect(0, 0, PW, PH);
  roundRect(ctx, M, M, PW - M * 2, PH - M * 2, 40);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Kepala ungu.
  const headH = 330;
  ctx.save();
  roundRect(ctx, M, M, PW - M * 2, headH, 40);
  ctx.clip();
  const grad = ctx.createLinearGradient(M, M, PW - M, M + headH);
  grad.addColorStop(0, PURPLE);
  grad.addColorStop(1, PURPLE_600);
  ctx.fillStyle = grad;
  ctx.fillRect(M, M, PW - M * 2, headH);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = font(800, 28);
  ctx.fillText('E-TIKET ROMBONGAN · KIDVERSA', P, 150);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 60);
  ctx.fillText(fit(ctx, venue.name || ticket.title, TW), P, 236);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = font(600, 32);
  ctx.fillText(fit(ctx, [venue.city, ticket.institutionName].filter(Boolean).join(' · '), TW), P, 300);

  // PIC.
  let y = 470;
  ctx.fillStyle = MUTED;
  ctx.font = font(700, 28);
  ctx.fillText('PIC / PENANGGUNG JAWAB ROMBONGAN', P, y);
  ctx.fillStyle = INK;
  ctx.font = font(800, 58);
  ctx.fillText(fit(ctx, ticket.buyerName, TW), P, y + 70);
  ctx.fillStyle = MUTED;
  ctx.font = font(600, 32);
  ctx.fillText(fit(ctx, `WA ${ticket.buyerPhone || '-'} · ${ticket.participantCount || 0} peserta`, TW), P, y + 122);

  // Rincian dua kolom.
  const time = `${hhmm(ticket.startTime)}${ticket.endTime ? ` - ${hhmm(ticket.endTime)}` : ''} WIB`;
  const cells = [
    ['TANGGAL', longDate(ticket.visitDate)],
    ['SESI', [ticket.sessionTitle, time].filter(Boolean).join(' · ')],
    ['PROGRAM', ticket.programName || ticket.title || '-'],
    ['KODE PEMESANAN', ticket.ticketCode],
  ];
  y = 690;
  cells.forEach(([label, value], i) => {
    const cy = y + i * 92;
    ctx.fillStyle = MUTED;
    ctx.font = font(700, 25);
    ctx.fillText(label, P, cy);
    ctx.fillStyle = INK;
    ctx.font = font(700, 36);
    ctx.fillText(fit(ctx, value, TW), P, cy + 44);
  });

  // Garis sobek.
  const perfY = 1080;
  ctx.fillStyle = PURPLE_SOFT;
  ctx.beginPath(); ctx.arc(M, perfY, 34, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(PW - M, perfY, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e4d7f2';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 14]);
  ctx.beginPath(); ctx.moveTo(M + 60, perfY); ctx.lineTo(PW - M - 60, perfY); ctx.stroke();
  ctx.setLineDash([]);

  // QR besar.
  const qrSize = 520;
  const qx = (PW - qrSize) / 2;
  const qy = 1130;
  drawQrToCanvas(ctx, qrMatrix(String(qrValue), 'M'), qx, qy, qrSize, { dark: INK, quiet: 3 });

  ctx.textAlign = 'center';
  ctx.fillStyle = PURPLE;
  ctx.font = font(800, 48);
  ctx.fillText(String(ticket.ticketCode || ''), PW / 2, qy + qrSize + 72);
  ctx.fillStyle = MUTED;
  ctx.font = font(600, 28);
  ctx.fillText('Tunjukkan QR ini di loket masuk wisata.', PW / 2, PH - 132);
  ctx.fillText('Satu E-Tiket untuk seluruh rombongan.', PW / 2, PH - 92);
  ctx.textAlign = 'left';
  return canvas;
}

/** Unduh E-Tiket PIC sebagai satu PNG ukuran ponsel. */
export async function downloadPicTicketPng(ticket, qrValue) {
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch (err) { /* lanjut dengan font cadangan */ }
  }
  const blob = await canvasBlob(renderPicTicketCanvas(ticket, qrValue));
  saveBlob(blob, picTicketFileName(ticket));
}
