import React, { useEffect, useState } from 'react';
import api from '../api/client.js';
import logoPutih from '../assets/brand/kidversa_putih.png';

/**
 * InvoicePublicPage - halaman invoice Kidversa School Visit dari tautan
 * WhatsApp (/invoice/:token). Tanpa login; token acak 32 karakter.
 * Hanya menampilkan data tagihan seperlunya (tanpa kontak & data anak).
 */

function money(v) {
  return `Rp ${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
}

function longDate(value) {
  if (!value) return '-';
  const d = new Date(String(value).length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

const STATUS = {
  paid: { label: 'Lunas', tone: 'ok' },
  waived: { label: 'Dibebaskan', tone: 'ok' },
  dp_paid: { label: 'DP 50% diterima', tone: 'info' },
  waiting_verification: { label: 'Menunggu verifikasi', tone: 'warn' },
  rejected: { label: 'Bukti ditolak', tone: 'error' },
  parent_collect: { label: 'Iuran orang tua', tone: 'info' },
  unpaid: { label: 'Menunggu pembayaran', tone: 'warn' },
};

export default function InvoicePublicPage() {
  const token = (window.location.pathname.match(/^\/invoice\/([A-Za-z0-9_-]{32})\/?$/) || [])[1] || '';
  const [inv, setInv] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    document.title = 'Invoice Kidversa School Visit';
    if (!token) { setError('Tautan invoice tidak valid.'); return () => meta.remove(); }
    api.schoolVisitInvoiceByToken(token).then((d) => setInv(d.invoice)).catch((err) => setError(err.message));
    return () => meta.remove();
  }, [token]);

  async function copy(key, text) {
    try { await navigator.clipboard.writeText(String(text)); setCopied(key); window.setTimeout(() => setCopied(''), 1800); } catch (err) { /* abaikan */ }
  }

  if (error) {
    return (
      <main className="ivp">
        <section className="ivp-card ivp-empty">
          <strong>Invoice tidak dapat dibuka</strong>
          <p>{error}</p>
          <p>Minta tautan baru di halaman School Visit.</p>
        </section>
      </main>
    );
  }
  if (!inv) {
    return <main className="ivp"><section className="ivp-card"><div className="skeleton" style={{ height: 260 }} /></section></main>;
  }

  const st = STATUS[inv.paymentStatus] || STATUS.unpaid;
  const done = inv.paymentStatus === 'paid' || inv.paymentStatus === 'waived';
  const pdfView = api.schoolVisitInvoiceTokenPdfUrl(token);
  const pdfDownload = `${pdfView}?unduh=1`;

  return (
    <main className="ivp">
      <section className="ivp-card">
        <header className="sv-inv-band" style={{ marginTop: 0 }}>
          <img src={logoPutih} alt="Kidversa" className="sv-inv-logo" />
          <div className="sv-inv-band-right">
            <strong>INVOICE PEMBAYARAN</strong>
            <span>{inv.invoiceNumber}</span>
            {inv.letterNumber ? <small>No. surat {inv.letterNumber}</small> : null}
          </div>
        </header>
        <div className="ivp-meta">
          <small>Diterbitkan {longDate(inv.issuedAt)}</small>
          <span className={`ivp-status is-${st.tone}`}>{st.label}</span>
        </div>

        <div className="ivp-grid">
          <div>
            <span className="ivp-label">Ditagihkan kepada</span>
            <strong>{inv.billedTo}</strong>
            <small>{[inv.picName, inv.billedCity].filter(Boolean).join(' · ')}</small>
          </div>
          <div>
            <span className="ivp-label">Diselenggarakan oleh</span>
            <strong>Kidversa</strong>
            <small>PT Kidversa Edukasi Nusantara</small>
          </div>
        </div>

        <table className="ivp-table">
          <tbody>
            <tr><th>Topik</th><td>{inv.programTitle}</td></tr>
            <tr><th>Jadwal</th><td>{longDate(inv.date)}{inv.time ? `, ${inv.time} WIB` : ''}</td></tr>
            <tr><th>Peserta</th><td>{inv.participants} x {money(inv.unitPrice)}</td></tr>
            <tr><th>Subtotal</th><td>{money(inv.subtotal)}</td></tr>
            <tr><th>Biaya admin</th><td>{inv.adminFee ? money(inv.adminFee) : 'Gratis'}</td></tr>
            <tr className="ivp-total"><th>Total</th><td>{money(inv.total)}</td></tr>
            {inv.paymentScheme === 'dp' ? (
              <tr><th>Skema</th><td>DP 50% ({money(inv.dpAmount)}) + pelunasan {money(Math.max(0, inv.total - inv.dpAmount))}</td></tr>
            ) : <tr><th>Skema</th><td>Lunas 100%</td></tr>}
            <tr><th>Sudah dibayar</th><td>{money(inv.paidAmount)}</td></tr>
          </tbody>
        </table>

        {!done && inv.payer !== 'orang_tua' ? (
          <div className="ivp-pay">
            <div>
              <span className="ivp-label">Bayar sekarang</span>
              <strong>{money(inv.dueNowAmount)}</strong>
            </div>
            {inv.paymentIsQris && inv.qrisImageUrl ? (
              <img className="pp-qris" src={inv.qrisImageUrl} alt={`QRIS ${inv.paymentChannelLabel || 'Kidversa'}`} />
            ) : null}
            <div className="ivp-pay-row">
              <span>{inv.paymentChannelLabel}</span>
              {inv.paymentTarget && !inv.paymentIsQris ? (
                <button type="button" onClick={() => copy('target', inv.paymentTarget)}>
                  <code>{inv.paymentTarget}</code> {copied === 'target' ? 'Tersalin' : 'Salin'}
                </button>
              ) : null}
              <button type="button" onClick={() => copy('amount', inv.dueNowAmount)}>{copied === 'amount' ? 'Nominal tersalin' : 'Salin nominal'}</button>
            </div>
            <p>Setelah membayar, unggah bukti di portal: School Visit &gt; Tagihan.</p>
          </div>
        ) : null}

        <div className="ivp-actions">
          <a className="btn btn-primary" href={pdfDownload} rel="noreferrer">Unduh PDF</a>
          <a className="btn btn-ghost" href={pdfView} target="_blank" rel="noreferrer">Lihat PDF</a>
          <a className="btn btn-ghost" href="/school-visit?tab=invoice">Buka portal</a>
        </div>
        <p className="ivp-note">Tautan ini khusus untuk penanggung jawab pemesanan. Mohon tidak dibagikan ke pihak lain.</p>
      </section>
    </main>
  );
}
