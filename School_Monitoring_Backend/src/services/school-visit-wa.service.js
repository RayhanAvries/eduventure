const config = require('../config');
const { normalizePhone } = require('./notification.service');
const { renderInvoicePdfBuffer } = require('./school-visit-invoice.service');

/**
 * Kirim invoice Kidversa School Visit ke WhatsApp penanggung jawab (Fonnte).
 *
 * - Bila akun Fonnte mendukung lampiran (paket Super/Advanced/Ultra), invoice
 *   dikirim sebagai file PDF dengan keterangan.
 * - Bila belum (mis. paket Free), dikirim pesan invoice lengkap beserta
 *   tautan unduh PDF. Setelah paket di-upgrade, PDF otomatis terkirim.
 * - Pengiriman tidak pernah membuat proses utama gagal; hasilnya dicatat
 *   pada pesanan (wa_status, wa_sent_at, wa_error, wa_with_pdf).
 */

const FONNTE_SEND = 'https://api.fonnte.com/send';
const FONNTE_DEVICE = 'https://api.fonnte.com/device';
const CAPABILITY_TTL_MS = 10 * 60 * 1000;
let capabilityCache = { at: 0, attachment: false, connected: false, error: null };

function enabled() {
  return config.wa.provider === 'fonnte' && Boolean(config.wa.token);
}

function money(value) {
  return `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function longDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

/** Halaman invoice publik bertoken (bisa lihat & unduh PDF). */
function invoiceUrl(request) {
  return `${config.portal.baseUrl}/invoice/${encodeURIComponent(request.invoiceToken || '')}`;
}

/** Cek kemampuan akun Fonnte (lampiran & koneksi), disimpan 10 menit. */
async function capability(force = false) {
  if (!enabled()) return { attachment: false, connected: false, error: 'WhatsApp belum diatur.' };
  if (!force && Date.now() - capabilityCache.at < CAPABILITY_TTL_MS) return capabilityCache;
  try {
    const res = await fetch(FONNTE_DEVICE, { method: 'POST', headers: { Authorization: config.wa.token } });
    const body = await res.json().catch(() => ({}));
    capabilityCache = {
      at: Date.now(),
      attachment: body.attachment === true,
      connected: body.device_status === 'connect',
      package: body.package || '',
      quota: body.quota || '',
      error: body.status === false ? (body.reason || 'Token Fonnte tidak valid.') : null,
    };
  } catch (err) {
    capabilityCache = { at: Date.now(), attachment: false, connected: false, error: err.message };
  }
  return capabilityCache;
}

const HEADLINES = {
  created: 'Invoice pemesanan Kidversa School Visit',
  manual: 'Invoice Kidversa School Visit',
  dp_verified: 'DP 50% diterima - Kidversa School Visit',
  paid: 'Pembayaran LUNAS - Kidversa School Visit',
};

/** Susun pesan WhatsApp yang rapi (format tebal WhatsApp: *teks*). */
function buildMessage(request, reason, { withPdf }) {
  const lines = [];
  lines.push(`*${HEADLINES[reason] || HEADLINES.manual}*`);
  lines.push('');
  lines.push(`Halo ${request.picName || 'Bapak/Ibu'},`);
  if (reason === 'dp_verified') {
    lines.push('Terima kasih, DP 50% Anda sudah kami verifikasi.');
  } else if (reason === 'paid') {
    lines.push('Terima kasih, pembayaran School Visit Anda sudah LUNAS.');
  } else {
    lines.push('Terima kasih telah memesan Kidversa School Visit. Berikut rincian invoice Anda.');
  }
  lines.push('');
  lines.push(`- No. Invoice: *${request.invoiceNumber}*`);
  lines.push(`- Kode: ${request.requestCode}`);
  lines.push(`- Topik: ${request.program ? request.program.title : '-'}`);
  lines.push(`- Penyelenggara: ${request.schoolName}`);
  lines.push(`- Jadwal: ${longDate(request.scheduledDate || request.preferredDate)}${(request.scheduledTime || request.preferredTime) ? `, ${request.scheduledTime || request.preferredTime} WIB` : ''}`);
  lines.push(`- Peserta: ${request.participants} orang`);
  lines.push(`- Total: *${money(request.price)}*`);

  const status = request.paymentStatus;
  if (status === 'paid' || status === 'waived') {
    lines.push('Status      : *LUNAS*');
  } else if (request.payer === 'orang_tua') {
    lines.push('Pembayaran  : iuran orang tua per anak melalui Portal Orang Tua.');
  } else {
    if (request.paymentScheme === 'dp') {
      lines.push(`- Skema: DP 50% (${money(request.dpAmount)}) + pelunasan ${money(Math.max(0, (request.price || 0) - (request.dpAmount || 0)))}`);
    } else {
      lines.push('Skema       : Lunas 100%');
    }
    lines.push('');
    lines.push(`*Bayar sekarang: ${money(request.dueNowAmount)}*`);
    lines.push(`- Transfer ke: ${request.paymentChannelLabel || '-'}`);
    if (request.paymentTarget) lines.push(`- No. tujuan: ${request.paymentTarget}`);
    if (reason === 'dp_verified') lines.push('Pelunasan paling lambat H-3 sebelum kunjungan.');
    lines.push('Setelah transfer, unggah bukti di halaman School Visit > Pembayaran & invoice.');
  }
  lines.push('');
  lines.push(withPdf ? 'Invoice PDF terlampir pada pesan ini.' : 'Lihat & unduh invoice PDF:');
  lines.push(invoiceUrl(request));
  lines.push('Tautan ini khusus untuk Anda, mohon tidak dibagikan.');
  lines.push('');
  lines.push('Salam,');
  lines.push('Tim Kidversa School Visit');
  return lines.join('\n');
}

async function postFonnte(form) {
  const res = await fetch(FONNTE_SEND, { method: 'POST', headers: { Authorization: config.wa.token }, body: form });
  const body = await res.json().catch(() => ({}));
  const ok = res.ok && (body.status === true || body.Status === true);
  if (!ok) throw new Error(body.reason || body.detail || `Fonnte HTTP ${res.status}`);
  return body;
}

/**
 * Kirim invoice. reason: 'created' | 'dp_verified' | 'paid' | 'manual'.
 * @returns {Promise<{sent:boolean, withPdf:boolean, target:string, error?:string}>}
 */
async function sendInvoice(request, reason = 'manual') {
  const target = normalizePhone(request && request.picPhone);
  if (!request) return { sent: false, withPdf: false, target: '', error: 'Pesanan tidak ditemukan.' };
  if (!enabled()) return { sent: false, withPdf: false, target, error: 'WhatsApp (Fonnte) belum diatur di server.' };
  if (!target || target.length < 10) return { sent: false, withPdf: false, target, error: 'Nomor WhatsApp penanggung jawab tidak valid.' };

  const cap = await capability();
  if (cap.error) return { sent: false, withPdf: false, target, error: cap.error };
  if (!cap.connected) return { sent: false, withPdf: false, target, error: 'Perangkat WhatsApp Fonnte sedang tidak terhubung.' };

  if (cap.attachment) {
    try {
      const pdf = await renderInvoicePdfBuffer(request);
      const form = new FormData();
      form.append('target', target);
      form.append('countryCode', '62');
      form.append('message', buildMessage(request, reason, { withPdf: true }));
      form.append('filename', `${request.invoiceNumber}.pdf`);
      form.append('file', new Blob([pdf], { type: 'application/pdf' }), `${request.invoiceNumber}.pdf`);
      await postFonnte(form);
      return { sent: true, withPdf: true, target };
    } catch (err) {
      // Lampiran gagal: tetap kirim pesan dengan tautan unduh.
      try {
        const form = new FormData();
        form.append('target', target);
        form.append('countryCode', '62');
        form.append('message', buildMessage(request, reason, { withPdf: false }));
        await postFonnte(form);
        return { sent: true, withPdf: false, target, error: `PDF gagal dilampirkan: ${err.message}` };
      } catch (err2) {
        return { sent: false, withPdf: false, target, error: err2.message };
      }
    }
  }

  try {
    const form = new FormData();
    form.append('target', target);
    form.append('countryCode', '62');
    form.append('message', buildMessage(request, reason, { withPdf: false }));
    await postFonnte(form);
    return { sent: true, withPdf: false, target, error: 'Paket Fonnte belum mendukung lampiran; dikirim dengan tautan unduh PDF.' };
  } catch (err) {
    return { sent: false, withPdf: false, target, error: err.message };
  }
}

module.exports = { sendInvoice, buildMessage, capability, enabled, invoiceUrl };
