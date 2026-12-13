import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import BankPaymentFlowCard from '../common/BankPaymentFlowCard.jsx';
import FocusPage, { useFocusPage } from '../common/FocusPage.jsx';
import { formatDateTimeId } from '../../utils/proof.js';
import { STATUS_LABEL, STATUS_STEPS, rupiah, statusTone, storeLink } from './storeShared.js';

function stepIndex(status) {
  if (status === 'rejected') return 0;
  const i = STATUS_STEPS.findIndex((s) => s.key === status);
  return i < 0 ? 0 : i;
}

function nextHint(order) {
  if (order.status === 'pending') return 'Menunggu pembayaran.';
  if (order.status === 'rejected') return `Bukti ditolak${order.rejectionReason ? `: ${order.rejectionReason}` : ''}. Kirim ulang bukti yang benar.`;
  if (order.status === 'waiting_verification') return 'Admin sedang memeriksa pembayaran.';
  if (order.status === 'paid') return order.fulfillment === 'pickup_visit' ? 'Pembayaran diterima. Produk akan diserahkan saat kunjungan.' : 'Pembayaran diterima. Pesanan sedang dikemas.';
  if (order.status === 'shipped') return order.trackingNumber ? `Pesanan dikirim dengan nomor resi ${order.trackingNumber}.` : 'Pesanan sedang dalam pengiriman.';
  if (order.status === 'completed') return 'Pesanan selesai. Terima kasih sudah berbelanja.';
  return 'Pesanan dibatalkan.';
}

/** StoreOrderDetail - halaman satu pesanan: status, rincian, dan pembayaran. */
export default function StoreOrderDetail({ orderNumber, bankAccounts, flash, onChanged }) {
  const [order, setOrder] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(flash || null);
  const [busy, setBusy] = useState(false);
  const [paying, openPay, closePay] = useFocusPage();

  const load = useCallback(async () => {
    try {
      const res = await api.storeTrackOrder(orderNumber);
      setOrder(res.order);
      setIsOwner(Boolean(res.isOwner));
    } catch (err) {
      setError(err.message);
    }
  }, [orderNumber]);

  useEffect(() => { load(); }, [load]);

  async function sendProof(proof) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.storeConfirmOrder(order.id, {
        sender_bank: proof.senderBank,
        sender_account_name: proof.senderAccountName,
        proof_reference: proof.proofReference,
        proof_note: proof.proofNote,
        proof_image: proof.proofImage,
        paid_amount_reported: proof.paidAmountReported,
        transfer_date: proof.transferDate,
      });
      setNotice(res.message);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm(`Batalkan pesanan ${order.orderNumber}? Stok akan dikembalikan.`)) return;
    try {
      const res = await api.storeCancelOrder(order.id);
      setNotice(res.message);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !order) {
    return (
      <div className="shop-empty is-page">
        <strong>Pesanan tidak bisa dibuka</strong>
        <span>{error}</span>
        <a className="btn btn-primary" {...storeLink('/toko/pesanan')}>Lihat pesanan saya</a>
      </div>
    );
  }
  if (!order) return <div className="shop-empty is-page"><span>Memuat pesanan...</span></div>;

  const payable = isOwner && ['pending', 'rejected', 'waiting_verification'].includes(order.status);
  if (paying && payable) {
    return (
      <FocusPage title="Pembayaran" onBack={closePay}>
        {notice ? <div className="alert alert-ok">{notice}</div> : null}
        {error ? <div className="alert alert-error">{error}</div> : null}
        <BankPaymentFlowCard
          title="Pembayaran"
          referenceLabel="No. pesanan"
          referenceCode={order.orderNumber}
          status={order.status}
          totalAmount={order.totalAmount}
          bankAccounts={bankAccounts}
          selectedBankCode={order.paymentMethod}
          paymentTarget={order.paymentTarget}
          paymentChannelLabel={order.paymentChannelLabel}
          bankDetails={order.bankDetails}
          instructions={order.instructions}
          defaultSenderName={order.recipientName || ''}
          initialSenderBank={order.senderBank || ''}
          initialSenderAccountName={order.senderAccountName || order.recipientName || ''}
          initialProofReference={order.proofReference || ''}
          initialTransferDate={order.transferDate || ''}
          initialProofNote={order.proofNote || ''}
          rejectionReason={order.rejectionReason || ''}
          existingProof={order}
          submitting={busy}
          submitLabel="Kirim bukti pembayaran"
          onSubmitProof={sendProof}
          onCancel={['pending', 'rejected'].includes(order.status) ? cancel : null}
          cancelLabel="Batalkan pesanan"
        />
      </FocusPage>
    );
  }

  const current = stepIndex(order.status);
  const finished = ['cancelled'].includes(order.status);

  return (
    <div className="shop-stack">
      <div className="shop-page-head">
        <div>
          <span className="shop-eyebrow">Pesanan</span>
          <h1>{order.orderNumber}</h1>
        </div>
        <a className="shop-back" {...storeLink('/toko/pesanan')}>Semua pesanan</a>
      </div>
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {error ? <div className="alert alert-error">{error}</div> : null}

      <section className="shop-panel">
        <div className="order-status-head">
          <span className={`chip ${statusTone(order.status)}`}>{STATUS_LABEL[order.status] || order.status}</span>
          <span className="hint" style={{ margin: 0 }}>Dibuat {formatDateTimeId(order.createdAt)}</span>
        </div>
        {!finished ? (
          <ol className="order-steps">
            {STATUS_STEPS.map((s, i) => (
              <li key={s.key} className={`${i < current ? 'is-done' : ''} ${i === current ? 'is-current' : ''}`}>
                <span className="order-step-dot">{i + 1}</span>
                <span>{s.key === 'shipped' && order.fulfillment === 'pickup_visit' ? 'Diserahkan saat kunjungan' : s.label}</span>
              </li>
            ))}
          </ol>
        ) : null}
        <p className={`order-next ${order.status === 'rejected' ? 'is-danger' : ''}`}>{nextHint(order)}</p>
        {payable ? (
          <button type="button" className="btn btn-primary" onClick={() => openPay()}>
            {order.status === 'waiting_verification' ? 'Lihat pembayaran' : 'Bayar sekarang'}
          </button>
        ) : null}
      </section>

      <div className="shop-columns">
        <section className="shop-panel">
          <h2 className="shop-panel-title">Rincian barang</h2>
          <ul className="shop-mini-list is-roomy">
            {(order.items || []).map((it) => (
              <li key={`${it.itemId}-${it.code}`}><span>{it.name} x{it.qty}</span><span>{rupiah(it.lineSubtotal)}</span></li>
            ))}
          </ul>
          <div className="shop-summary-lines">
            <div><span>Harga barang</span><strong>{rupiah(order.subtotalAmount)}</strong></div>
            {order.discountAmount ? <div className="is-save"><span>Diskon member {order.discountPct}%</span><strong>- {rupiah(order.discountAmount)}</strong></div> : null}
            {order.adminFee ? <div><span>Biaya admin bank</span><strong>{rupiah(order.adminFee)}</strong></div> : null}
            <div className="is-total"><span>Total</span><strong>{rupiah(order.totalAmount)}</strong></div>
          </div>
        </section>

        {isOwner ? (
          <section className="shop-panel">
            <h2 className="shop-panel-title">{order.fulfillment === 'pickup_visit' ? 'Penyerahan' : 'Pengiriman'}</h2>
            <dl className="shop-facts">
              <div><dt>Penerima</dt><dd>{order.recipientName}</dd></div>
              <div><dt>WhatsApp</dt><dd>{order.recipientPhone || '-'}</dd></div>
              {order.context ? <div><dt>Kunjungan</dt><dd>{order.context.typeLabel}: {order.context.label}{order.context.date ? `, ${order.context.date}` : ''}</dd></div> : null}
              <div><dt>{order.fulfillment === 'pickup_visit' ? 'Cara terima' : 'Alamat'}</dt><dd>{order.fulfillment === 'pickup_visit' ? 'Diserahkan langsung saat kunjungan, tanpa ongkir' : order.shippingAddress}</dd></div>
              {order.trackingNumber ? <div><dt>No. resi</dt><dd>{order.trackingNumber}</dd></div> : null}
              {order.notes ? <div><dt>Catatan</dt><dd>{order.notes}</dd></div> : null}
            </dl>
          </section>
        ) : (
          <section className="shop-panel">
            <div className="alert alert-info">
              Hanya status yang bisa dilihat.        </div>
          </section>
        )}
      </div>

    </div>
  );
}
