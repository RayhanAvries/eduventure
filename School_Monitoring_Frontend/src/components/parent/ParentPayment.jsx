import React, { useState } from 'react';
import { formatRupiah } from '../common/AudienceChoice.jsx';
import ProofImageUpload, { ProofSubmitButton } from '../common/ProofImageUpload.jsx';

export function orderTone(status) {
  if (status === 'paid' || status === 'completed') return 'chip-ok';
  if (status === 'waiting_verification' || status === 'reserved') return 'chip-warn';
  if (status === 'rejected' || status === 'cancelled') return 'chip-danger';
  return 'chip-muted';
}

function today() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}

/** Pilihan cara bayar: transfer ke rekening wisata/Kidversa atau bayar di lokasi. */
export function PaymentMethodChoice({ payment, value, onChange }) {
  const transfer = payment && payment.transfer && payment.transfer.available;
  const onsite = payment && payment.onsite && payment.onsite.available;
  if (!transfer && !onsite) {
    return <div className="alert alert-warn">Pengelola belum menyiapkan cara pembayaran. Hubungi pengelola wisata.</div>;
  }
  return (
    <div className="choice-grid is-two">
      {transfer ? (
        <button type="button" className={`choice-card ${value === 'transfer' ? 'is-active' : ''}`} onClick={() => onChange('transfer')}>
          <strong>Transfer bank</strong>
          <span>{payment.transfer.label}</span>
        </button>
      ) : null}
      {onsite ? (
        <button type="button" className={`choice-card ${value === 'onsite' ? 'is-active' : ''}`} onClick={() => onChange('onsite')}>
          <strong>Bayar di lokasi</strong>
          <span>Tunjukkan kode pesanan di loket saat datang.</span>
        </button>
      ) : null}
    </div>
  );
}

/** Form kirim bukti transfer: cukup satu foto bukti. */
export function ProofForm({ order, onSubmit, busy }) {
  const [image, setImage] = useState(null);
  return (
    <form
      className="proof-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!image) return;
        onSubmit({ senderName: order.parentName || '', transferDate: today(), proofImage: image });
      }}
    >
      <div className="pay-target">
        <span>Transfer {formatRupiah(order.total)} ke</span>
        <strong>{order.paymentTarget}</strong>
        <button type="button" className="link-btn" onClick={() => {
          const digits = String(order.paymentTarget).match(/\d{6,}/);
          if (digits && navigator.clipboard) navigator.clipboard.writeText(digits[0]).catch(() => {});
        }}>Salin nomor rekening</button>
      </div>
      <ProofImageUpload value={image} onChange={setImage} disabled={busy} />
      <ProofSubmitButton hasImage={Boolean(image)} busy={busy} label="Kirim bukti transfer" />
    </form>
  );
}
