import React, { useEffect, useState } from 'react';
import { formatDateTimeId, moneyIdr } from '../../utils/proof.js';
import ProofImageUpload, { ProofSubmitButton } from './ProofImageUpload.jsx';

const PAYMENT_STATUS_TEXT = {
  unpaid: 'Belum Dibayar',
  pending: 'Menunggu Pembayaran',
  waiting_verification: 'Menunggu Verifikasi Admin',
  paid: 'Lunas Terverifikasi',
  waived: 'Dibebaskan Admin',
  rejected: 'Perlu Diperbaiki (Ditolak)',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function toneClass(status) {
  if (['paid', 'waived', 'shipped', 'completed'].includes(status)) return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (['rejected', 'cancelled', 'expired'].includes(status)) return 'chip-danger';
  return 'chip-muted';
}

/**
 * BankPaymentFlowCard - Komponen terpadu pembayaran transfer ke Rekening Bank Resmi Admin.
 *
 * Fitur:
 *   - Hanya menampilkan Rekening Bank Resmi yang dikelola oleh Admin (bukan VA/QRIS lain)
 *   - Tombol 1-klik Salin Nomor Rekening & Salin Nominal Pas
 *   - Bukti transfer cukup berupa satu foto (tanpa isian lain)
 *   - Dipakai di halaman fokus (lihat FocusPage.jsx)
 */
export default function BankPaymentFlowCard({
  title = 'Pembayaran Transfer Bank Resmi Admin',
  referenceLabel = 'Invoice',
  referenceCode = '-',
  status = 'pending',
  totalAmount = 0,
  bankAccounts = [],
  selectedBankCode = '',
  onSelectBankCode = null,
  allowBankSwitch = false,
  paymentTarget = '',
  paymentChannelLabel = '',
  bankDetails = null,
  instructions = [],
  defaultSenderName = '',
  initialSenderBank = '',
  initialSenderAccountName = '',
  rejectionReason = '',
  existingProof = null, // { proofImage, proofClearedAt, verifiedBy, verifiedAt }
  submitting = false,
  submitLabel = 'Kirim bukti transfer',
  onSubmitProof,
  onCancel = null,
  cancelLabel = 'Batalkan Tagihan',
  extraHeaderActions = null,
}) {
  const [copied, setCopied] = useState('');
  const [proofImage, setProofImage] = useState(null);
  const [editingProof, setEditingProof] = useState(false);

  useEffect(() => {
    setEditingProof(false);
  }, [totalAmount, referenceCode]);

  const activeBank = bankAccounts.find((b) => b.code === selectedBankCode)
    || (bankDetails && { ...bankDetails, instructions })
    || bankAccounts[0]
    || null;

  const displayBankName = activeBank?.bankName || activeBank?.label || paymentChannelLabel || 'Rekening Resmi Admin';
  const displayAccountNumber = activeBank?.accountNumber || activeBank?.prefix || '';
  const displayAccountHolder = activeBank?.accountHolder || 'PT Kidversa Edukasi Nusantara';
  const displayInstructions = (activeBank?.instructions && activeBank.instructions.length > 0)
    ? activeBank.instructions
    : (instructions || []);

  const isWaiting = status === 'waiting_verification';
  const isPaid = status === 'paid' || status === 'waived' || status === 'shipped' || status === 'completed';
  const canSubmit = ['unpaid', 'pending', 'rejected'].includes(status) || (isWaiting && editingProof);

  async function copyValue(key, value) {
    try {
      await navigator.clipboard.writeText(String(value || ''));
      setCopied(key);
      window.setTimeout(() => setCopied(''), 2000);
    } catch (err) {
      /* abaikan bila clipboard tidak tersedia */
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (!onSubmitProof || !proofImage) return;
    await onSubmitProof({
      bankAccountCode: activeBank?.code || selectedBankCode || '',
      senderBank: initialSenderBank || '',
      senderAccountName: (initialSenderAccountName || defaultSenderName || '').trim(),
      proofReference: '',
      transferDate: new Date().toISOString().slice(0, 10),
      paidAmountReported: totalAmount,
      proofNote: '',
      proofImage,
    });
    setEditingProof(false);
  }

  return (
    <section className="card payflow-card" style={{ marginTop: 14 }}>
      <div className="card-head">
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`chip ${toneClass(status)}`}>{PAYMENT_STATUS_TEXT[status] || status}</span>
            {referenceCode && referenceCode !== '-' ? (
              <span className="vm-code">{referenceLabel}: {referenceCode}</span>
            ) : null}
          </div>
          <h2 className="card-title" style={{ marginTop: 6 }}>{title}</h2>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {extraHeaderActions}
          {canSubmit && onCancel ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={onCancel}>
              {cancelLabel}
            </button>
          ) : null}
        </div>
      </div>

      {status === 'rejected' && rejectionReason ? (
        <div className="alert alert-error" style={{ marginTop: 12 }}>
          <strong>Perlu diperbaiki:</strong> {rejectionReason}
        </div>
      ) : null}

      {/* Pilih Rekening Admin (jika diperbolehkan memilih sebelum kirim bukti) */}
      {allowBankSwitch && canSubmit && bankAccounts.length > 0 ? (
        <div style={{ marginTop: 14 }}>
          <div className="label" style={{ marginBottom: 6 }}>
            Pilih rekening tujuan
          </div>
          <div className="bank-picker-grid">
            {bankAccounts.map((acc) => {
              const selected = (activeBank?.code || '') === acc.code;
              return (
                <button
                  key={acc.code}
                  type="button"
                  className={`bank-account-card ${selected ? 'is-selected' : ''}`}
                  onClick={() => onSelectBankCode && onSelectBankCode(acc.code)}
                >
                  <div className="bank-account-top">
                    <strong>{acc.bankName || acc.label}</strong>
                    {selected ? <span className="chip chip-ok">Dipilih</span> : null}
                  </div>
                  <div className="bank-account-no">{acc.accountNumber}</div>
                  <div className="bank-account-holder">a.n. {acc.accountHolder}</div>
                  {acc.branch ? <small className="vm-muted">{acc.branch}</small> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Grid: Rincian Rekening Admin + Unggah Foto Bukti */}
      {canSubmit ? (
        <div className="invoice-pay-grid" style={{ marginTop: 14 }}>
          <div className="invoice-instruction-box">
            <h3 className="card-title" style={{ fontSize: '0.95rem' }}>
              1. Transfer
            </h3>
            <div className="bank-target-highlight">
              <div className="bank-target-badge">{displayBankName}</div>
              {activeBank?.branch ? <small className="vm-muted">Cabang: {activeBank.branch}</small> : null}
              <div className="bank-target-holder">Atas Nama: <strong>{displayAccountHolder}</strong></div>
            </div>

            <div className="invoice-copy-row">
              <div>
                <span>Nomor rekening</span>
                <strong>{displayAccountNumber || paymentTarget || '-'}</strong>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copyValue('acc', displayAccountNumber || paymentTarget)}
              >
                {copied === 'acc' ? 'Tersalin' : 'Salin No. Rek'}
              </button>
            </div>

            <div className="invoice-copy-row">
              <div>
                <span>Jumlah (harus pas)</span>
                <strong style={{ color: 'var(--purple)' }}>{moneyIdr(totalAmount)}</strong>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => copyValue('amt', totalAmount)}
              >
                {copied === 'amt' ? 'Tersalin' : 'Salin Nominal'}
              </button>
            </div>

            {displayInstructions.length > 0 ? (
              <details className="pay-more">
                <summary>Cara transfer</summary>
                <ol className="invoice-steps">
                  {displayInstructions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </details>
            ) : null}
          </div>

          <form className="invoice-confirm-box" onSubmit={handleFormSubmit}>
            <h3 className="card-title" style={{ fontSize: '0.95rem' }}>
              2. Kirim foto bukti
            </h3>
            <ProofImageUpload value={proofImage} onChange={setProofImage} disabled={submitting} />
            <ProofSubmitButton hasImage={Boolean(proofImage)} busy={submitting} label={submitLabel} />
          </form>
        </div>
      ) : null}

      {/* Ringkasan bukti setelah dikirim / Lunas */}
      {!canSubmit && existingProof ? (
        <div className="invoice-proof-summary" style={{ marginTop: 14 }}>
          <div>
            <span className="inv-label">Ringkasan pembayaran</span>
            <div>Tujuan Rekening Admin: <strong>{paymentTarget || displayBankName}</strong></div>
            <div>Nominal tagihan: <strong>{moneyIdr(totalAmount)}</strong></div>
            {existingProof.verifiedAt ? (
              <div className="vm-muted">
                Diverifikasi oleh <strong>{existingProof.verifiedBy || 'Admin Kidversa'}</strong> pada {formatDateTimeId(existingProof.verifiedAt)}
              </div>
            ) : null}
            {existingProof.proofClearedAt && !existingProof.proofImage ? (
              <div className="vm-muted" style={{ marginTop: 4 }}>
                Foto bukti sudah dihapus otomatis.
              </div>
            ) : null}
          </div>
          {existingProof.proofImage ? (
            <img src={existingProof.proofImage} alt="Bukti transfer" className="invoice-proof-thumb" />
          ) : null}
          {isWaiting && onSubmitProof ? (
            <div style={{ width: '100%', marginTop: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingProof(true)}>
                Ganti foto bukti transfer
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
