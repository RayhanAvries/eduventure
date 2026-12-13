import React, { useEffect, useState } from 'react';
import api from '../api/client.js';
import { navigate } from '../utils/navigate.js';
import ProofImageUpload, { ProofSubmitButton } from '../components/common/ProofImageUpload.jsx';
import { transfersFor, TransferList } from '../components/ticket/TicketPaymentCard.jsx';
import { rupiah } from '../components/ticket/TicketMapSection.jsx';
import '../styles/ticket-pay.css';

/**
 * Halaman Pembayaran Program Wisata (/tiket/:code/bayar).
 *
 * Langkah terakhir setelah pesanan dibuat: transfer ke rekening resmi
 * Kidversa, lalu unggah foto bukti. Admin Kidversa yang memeriksa.
 */

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function longDate(iso) {
  if (!iso) return '-';
  return new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export default function TicketPayPage({ code }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const detailHref = `/tiket/${encodeURIComponent(code)}`;

  useEffect(() => {
    const ctrl = new AbortController();
    api.ticketDetail(code, ctrl.signal)
      .then((d) => setTicket(d.ticket))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [code]);

  async function copy(key, value) {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(key);
      window.setTimeout(() => setCopied(''), 1800);
    } catch (err) { /* clipboard tidak tersedia */ }
  }

  async function submit(event) {
    event.preventDefault();
    if (!image) { setError('Unggah foto bukti transfer.'); return; }
    setBusy(true);
    setError('');
    try {
      await api.ticketSubmitProof(ticket.ticketCode, {
        senderName: ticket.senderName || ticket.buyerName || '',
        proofReference: '',
        transferDate: todayIso(),
        proofNote: '',
        proofImage: image,
      });
      navigate(detailHref);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm('Batalkan tiket ini?')) return;
    setBusy(true);
    try {
      await api.ticketCancel(ticket.ticketCode);
      navigate('/tiket');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (!ticket) {
    return (
      <main className="page page-narrow tp-page">
        {error ? (
          <>
            <div className="alert alert-error">{error}</div>
            <a className="btn btn-ghost" href="/tiket">Kembali ke tiket saya</a>
          </>
        ) : <div className="skeleton" style={{ height: 220 }} />}
      </main>
    );
  }

  const t = ticket;
  const transfers = t.canPay ? transfersFor(t) : [];
  const total = transfers.reduce((n, x) => n + (x.amount || 0), 0);
  const account = t.paymentAccount || null;
  // Satu rekening untuk semua tagihan: tampilkan besar dengan tombol salin.
  const single = Boolean(account) && transfers.every((x) => x.target === account.label);

  return (
    <main className="page page-narrow tp-page">
      <a className="tp-back" href={detailHref}>&larr; Detail tiket</a>
      <header>
        <h1>Pembayaran</h1>
        <p>{t.venue ? t.venue.name : t.title} · {longDate(t.visitDate)} · {t.participantCount} peserta</p>
      </header>

      {!t.canPay ? (
        <section className="card tp-done">
          <h2 className="card-title">{t.approvalStatus && t.approvalStatus !== 'approved' ? t.approvalLabel : t.statusLabel}</h2>
          <p className="card-desc">
            {t.approvalStatus === 'draft' || t.approvalStatus === 'pending'
              ? 'Pembayaran dibuka setelah pengelola wisata menyetujui surat permohonan Anda.'
              : 'Tidak ada tagihan yang perlu dibayar saat ini.'}
          </p>
          <a className="btn btn-primary" href={detailHref}>Lihat status tiket</a>
        </section>
      ) : (
        <>
          {t.status === 'rejected' ? (
            <div className="alert alert-error">Bukti sebelumnya ditolak: {t.rejectionReason}. Silakan kirim ulang.</div>
          ) : null}

          <section className="tp-amount">
            <span>Total transfer</span>
            <strong>{rupiah(total)}</strong>
            <button type="button" onClick={() => copy('amount', total)}>{copied === 'amount' ? 'Tersalin' : 'Salin nominal'}</button>
            <small className="tp-norefund">Tiket yang sudah dibayar tidak dapat direfund.</small>
          </section>

          <section className="card">
            <div className="tk-step"><span>1</span><h2 className="card-title">Transfer ke rekening Kidversa</h2></div>
            {single ? (
              <div className="tp-account">
                <span className="tp-bank">{account.bankName}</span>
                <strong className="tp-number">{account.accountNumber}</strong>
                <span>a.n. {account.accountHolder}</span>
                <button type="button" className="btn btn-primary" onClick={() => copy('account', account.accountNumber)}>
                  {copied === 'account' ? 'Tersalin' : 'Salin nomor rekening'}
                </button>
              </div>
            ) : <TransferList transfers={transfers} />}
          </section>

          <form className="card" onSubmit={submit}>
            <div className="tk-step"><span>2</span><h2 className="card-title">Unggah bukti transfer</h2></div>
            <ProofImageUpload value={image} onChange={(img) => setImage(img || '')} disabled={busy} />
            {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
            <ProofSubmitButton hasImage={Boolean(image)} busy={busy} label="Kirim bukti transfer" />
            <p className="tp-note">Admin Kidversa memeriksa pembayaran. E-Tiket PIC aktif setelah disetujui.</p>
          </form>

          <div className="tp-foot">
            <a className="btn btn-ghost" href={detailHref}>Bayar nanti</a>
            {t.canCancel ? <button type="button" className="btn btn-ghost" onClick={cancel} disabled={busy}>Batalkan tiket</button> : null}
          </div>
        </>
      )}
    </main>
  );
}
