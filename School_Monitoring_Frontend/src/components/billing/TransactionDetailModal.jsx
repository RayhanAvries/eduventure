import React from 'react';
import api from '../../api/client.js';

/**
 * TransactionDetailModal - Modal detail transaksi super-informatif & auditable.
 *
 * Dipakai Superadmin (/admin) untuk meninjau rincian transaksi
 * (termasuk riwayat Paket Pro lama) dan Pembayaran Kidversa School Visit:
 *   - Stepper progres 4 tahap pembayaran
 *   - Identitas lengkap pembayar, operator pembuat, dan penerima resmi
 *   - Tabel rincian biaya transparan (dasar, diskon, biaya admin, DP, sisa tagihan)
 *   - Bukti transfer & sidik jari SHA-256 (atau status auto-hapus SOP)
 *   - Timeline kronologis peristiwa & jejak audit
 */

const STATUS_LABEL = {
  pending: 'Menunggu Pembayaran',
  unpaid: 'Menunggu Pembayaran',
  waiting_verification: 'Menunggu Verifikasi Admin',
  dp_paid: 'DP 50% Lunas (Menunggu Pelunasan)',
  paid: 'Lunas',
  waived: 'Dibebaskan',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

function statusChip(status) {
  if (status === 'paid' || status === 'waived') return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (status === 'dp_paid') return 'chip-info';
  if (['rejected', 'cancelled', 'expired'].includes(status)) return 'chip-danger';
  return 'chip-muted';
}

function moneyIdr(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function fmtDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildSteps(tx) {
  const st = tx.status;
  const hasConfirm = Boolean(tx.proofReference || tx.proofHash || st === 'waiting_verification' || st === 'dp_paid' || st === 'paid' || st === 'waived');
  const isPaid = st === 'paid' || st === 'waived';
  const isDp = st === 'dp_paid';
  const isCancelled = st === 'cancelled' || st === 'expired';
  const isRejected = st === 'rejected';

  return [
    {
      num: '1',
      label: 'Tagihan Terbit',
      state: 'done',
      sub: fmtDateTime(tx.createdAt),
    },
    {
      num: '2',
      label: tx.paymentScheme === 'dp' ? 'Transfer DP / Pelunasan' : 'Transfer & Unggah Bukti',
      state: isCancelled ? 'danger' : (hasConfirm ? 'done' : 'active'),
      sub: isRejected ? 'Perlu perbaikan bukti' : (hasConfirm ? (tx.proofReference || 'Bukti terkirim') : 'Belum dikirim'),
    },
    {
      num: '3',
      label: 'Verifikasi Admin',
      state: isPaid || isDp ? 'done' : (st === 'waiting_verification' ? 'active' : (isRejected ? 'danger' : 'idle')),
      sub: isPaid ? (tx.verifiedBy || 'Disetujui') : (isDp ? 'DP disetujui' : (st === 'waiting_verification' ? 'Sedang ditinjau' : 'Menunggu')),
    },
    {
      num: '4',
      label: 'Lunas & Layanan Aktif',
      state: isPaid ? 'done' : 'idle',
      sub: isPaid ? fmtDateTime(tx.paidAt || tx.verifiedAt) : `Sisa ${moneyIdr(tx.remainingAmount)}`,
    },
  ];
}

export default function TransactionDetailModal({
  transaction,
  onClose,
  onVerifyPro,
  onRejectPro,
  busyKey = '',
}) {
  if (!transaction) return null;
  const tx = transaction;
  const steps = buildSteps(tx);
  const meta = tx.detailMeta || {};
  const isPro = tx.category === 'subscription';
  const pct = tx.totalAmount > 0 ? Math.min(100, Math.round(((tx.paidAmount || 0) / tx.totalAmount) * 100)) : 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Detail transaksi ${tx.invoiceNumber}`}>
      <div className="modal tx-modal-panel">
        <div className="card-head" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 12 }}>
          <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="vm-code">{tx.categoryLabel}</span>
              <span className={`chip ${statusChip(tx.status)}`}>{tx.statusLabel || STATUS_LABEL[tx.status] || tx.status}</span>
              {tx.paymentScheme === 'dp' ? <span className="chip">{tx.paymentSchemeLabel}</span> : null}
            </div>
            <h2 className="card-title" style={{ marginTop: 8 }}>{tx.invoiceNumber}: {tx.title}</h2>
            <p className="card-desc">{tx.schoolName} ({tx.schoolCity}) • {tx.subtitle}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Tutup</button>
        </div>

        {/* Stepper 4 Tahap */}
        <div className="tx-stepper" style={{ marginTop: 14 }}>
          {steps.map((step) => (
            <div className={`tx-step is-${step.state}`} key={step.num}>
              <span className="tx-step-num">{step.num}</span>
              <div>
                <strong>{step.label}</strong>
                <small>{step.sub}</small>
              </div>
            </div>
          ))}
        </div>

        {/* Progress Bar Pelunasan */}
        <div className="tx-progress-box" style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: 4 }}>
            <span>Progres Pembayaran ({pct}%)</span>
            <span>
              Terbayar <strong>{moneyIdr(tx.paidAmount)}</strong> dari <strong>{moneyIdr(tx.totalAmount)}</strong>
              {tx.remainingAmount > 0 ? ` • Sisa ${moneyIdr(tx.remainingAmount)}` : ''}
            </span>
          </div>
          <div className="fm-progress"><div className="fm-progress-bar" style={{ width: `${pct}%` }} /></div>
        </div>

        {/* Informasi Pihak & Kanal */}
        <div className="invoice-parties" style={{ marginTop: 14 }}>
          <div>
            <span className="inv-label">Pihak Sekolah &amp; Pembayar</span>
            <strong>{tx.schoolName}</strong>
            <p>Penanggung jawab: {tx.payerName} ({tx.payerPhone})</p>
            <p>Email: {tx.payerEmail} • Pembuat: {tx.creatorName}</p>
            <p>Dibuat: {fmtDateTime(tx.createdAt)}{tx.expiresAt ? ` • Jatuh tempo: ${fmtDateTime(tx.expiresAt)}` : ''}</p>
          </div>
          <div>
            <span className="inv-label">Penerima &amp; Kanal Resmi</span>
            <strong>{tx.merchantName || 'PT Kidversa Edukasi Nusantara'}</strong>
            <p>Kanal: {tx.paymentChannelLabel}</p>
            <p>No. Tujuan / VA: <strong>{tx.paymentTarget}</strong></p>
            {tx.merchantLegal ? <p className="vm-muted">{tx.merchantLegal}</p> : null}
          </div>
        </div>

        {/* Rincian Biaya Transparan */}
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Komponen Tagihan</th>
                <th>Keterangan</th>
                <th style={{ textAlign: 'right' }}>Nominal</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>{isPro ? tx.title : 'Biaya Peserta School Visit'}</strong></td>
                <td>
                  {isPro
                    ? `Durasi ${meta.durationMonths || 1} bulan${meta.periodStart ? ` (${String(meta.periodStart).slice(0, 10)} s/d ${String(meta.periodEnd || '').slice(0, 10)})` : ''}`
                    : `${meta.participants || 0} anak x ${moneyIdr(meta.unitPrice || 0)} (${meta.requestCode || tx.referenceCode})`}
                </td>
                <td style={{ textAlign: 'right' }}>{moneyIdr(tx.baseAmount)}</td>
              </tr>
              {tx.discountAmount > 0 ? (
                <tr>
                  <td>Potongan / Diskon Paket</td>
                  <td>Penghematan resmi paket berlangganan</td>
                  <td style={{ textAlign: 'right', color: 'var(--mint)' }}>- {moneyIdr(tx.discountAmount)}</td>
                </tr>
              ) : null}
              <tr>
                <td>Biaya Administrasi Kanal</td>
                <td>{tx.paymentChannelLabel}</td>
                <td style={{ textAlign: 'right' }}>{moneyIdr(tx.adminFee)}</td>
              </tr>
              <tr className="invoice-total-row">
                <td colSpan={2}><strong>Total Tagihan Resmi</strong></td>
                <td style={{ textAlign: 'right' }}><strong>{moneyIdr(tx.totalAmount)}</strong></td>
              </tr>
              <tr>
                <td colSpan={2}>Sudah Terbayar &amp; Diverifikasi</td>
                <td style={{ textAlign: 'right', color: 'var(--mint)', fontWeight: 700 }}>{moneyIdr(tx.paidAmount)}</td>
              </tr>
              <tr>
                <td colSpan={2}><strong>Sisa Tagihan / Kewajiban</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 700, color: tx.remainingAmount > 0 ? 'var(--red)' : 'var(--ink)' }}>
                  {moneyIdr(tx.remainingAmount)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Jejak Audit & Bukti Pembayaran */}
        <div className="invoice-proof-summary" style={{ marginTop: 14 }}>
          <div style={{ flex: 1 }}>
            <span className="inv-label">Audit Konfirmasi &amp; Keamanan Bukti</span>
            <div>Referensi transfer: <strong>{tx.proofReference || '-'}</strong></div>
            <div>Tanggal transfer: <strong>{tx.transferDate || '-'}</strong> • Nominal dilaporkan: <strong>{tx.paidAmountReported ? moneyIdr(tx.paidAmountReported) : '-'}</strong></div>
            {tx.proofNote ? <div>Catatan pengirim: {tx.proofNote}</div> : null}
            {tx.notes ? <div>Catatan invoice: {tx.notes}</div> : null}
            {tx.rejectionReason ? <div style={{ color: 'var(--red)' }}>Alasan penolakan: {tx.rejectionReason}</div> : null}
            {tx.proofClearedAt ? (
              <div className="vm-muted" style={{ marginTop: 4 }}>
                Foto bukti dihapus otomatis pada {fmtDateTime(tx.proofClearedAt)}.          </div>
            ) : null}
          </div>
          {tx.proofImage ? (
            <img src={tx.proofImage} alt={`Bukti ${tx.invoiceNumber}`} className="invoice-proof-thumb" />
          ) : null}
        </div>

        {/* Timeline Peristiwa */}
        {(tx.timeline || []).length > 0 ? (
          <div style={{ marginTop: 16 }}>
            <span className="inv-label">Timeline Riwayat Transaksi</span>
            <div className="tx-timeline" style={{ marginTop: 8 }}>
              {tx.timeline.map((evt, idx) => (
                <div className={`tx-tl-item is-${evt.tone || 'muted'}`} key={`${idx}-${evt.title}`}>
                  <span className="tx-tl-dot" />
                  <div className="tx-tl-body">
                    <div className="tx-tl-head">
                      <strong>{evt.title}</strong>
                      <span>{fmtDateTime(evt.timestamp)} • {evt.actor}</span>
                    </div>
                    <p>{evt.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {(tx.sopTerms || tx.taxNote) ? (
          <div className="vm-muted" style={{ marginTop: 12, fontSize: '0.78rem', borderTop: '1px dashed var(--line)', paddingTop: 8 }}>
            {tx.sopTerms ? <div><strong>Ketentuan Paket &amp; Layanan:</strong> {tx.sopTerms}</div> : null}
            {tx.taxNote ? <div><strong>Keterangan Administrasi:</strong> {tx.taxNote}</div> : null}
          </div>
        ) : null}

        {/* Aksi Modal */}
        <div className="vm-form-actions" style={{ marginTop: 16, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!isPro && meta.requestCode ? (
              <a
                className="btn btn-ghost btn-sm"
                href={api.schoolVisitInvoicePdfUrl(meta.requestCode, meta.invoiceToken)}
                target="_blank"
                rel="noreferrer"
              >
                Unduh PDF Invoice Resmi
              </a>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>
                Cetak Rincian
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {isPro && onVerifyPro && ['pending', 'waiting_verification', 'rejected'].includes(tx.status) ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyKey === `tx-${tx.sourceId}`}
                onClick={() => onVerifyPro(tx.rawTransaction || tx)}
              >
                Verifikasi Lunas &amp; Aktifkan Pro
              </button>
            ) : null}
            {isPro && onRejectPro && ['pending', 'waiting_verification'].includes(tx.status) ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busyKey === `tx-${tx.sourceId}`}
                onClick={() => onRejectPro(tx.rawTransaction || tx)}
              >
                Tolak Pembayaran
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Tutup</button>
          </div>
        </div>
      </div>
    </div>
  );
}
