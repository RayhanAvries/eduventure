import React, { useState } from 'react';
import ProofImageUpload, { ProofSubmitButton } from '../common/ProofImageUpload.jsx';
import api from '../../api/client.js';
import { rupiah } from './TicketMapSection.jsx';

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * TicketPaymentCard - pembayaran tiket: rekening tujuan (Kidversa atau
 * pengelola wisata), total sesuai harga jenis tiket, dan formulir bukti
 * transfer. onDone(ticket, message) dipanggil setelah berhasil.
 */
/**
 * Daftar transfer yang harus dilakukan. Bila tiket dan add-on masuk ke
 * rekening yang sama (wisata Dikelola Kidversa) cukup satu transfer.
 */
export function transfersFor(t) {
  const ticketDue = t.ticketNeedsPay ?? t.canPay;
  const addons = t.addons && t.addons.needsPayment ? t.addons : null;
  const list = [];
  if (ticketDue && addons && t.sameAccount) {
    list.push({ label: 'Tiket dan add-on', target: t.paymentTarget, amount: t.total + addons.totalAmount });
    return list;
  }
  if (ticketDue) list.push({ label: 'Tiket Eduventure', to: t.payeeLabel, target: t.paymentTarget, amount: t.total });
  if (addons) list.push({ label: 'Add-on Toko Kidversa', to: 'Rekening Kidversa', target: addons.paymentTarget, amount: addons.totalAmount });
  return list;
}

export function TransferList({ transfers, note }) {
  const [copiedIdx, setCopiedIdx] = useState(null);
  const sum = transfers.reduce((a, b) => a + (b.amount || 0), 0);
  async function copyText(idx, text) {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(null), 1800);
    } catch (e) { /* abaikan */ }
  }
  return (
    <div className="tk-payee">
      {transfers.map((tr, i) => (
        <div className="edu-transfer" key={tr.label}>
          <span className="edu-transfer-label">{transfers.length > 1 ? `Transfer ${i + 1}: ` : 'Transfer: '}{tr.label}</span>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="tk-account">{tr.target || 'Rekening belum tersedia'}</div>
            {tr.target ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(i, tr.target)}>
                {copiedIdx === i ? 'Tersalin!' : 'Salin Rekening'}
              </button>
            ) : null}
          </div>
          <strong>{rupiah(tr.amount)}</strong>
        </div>
      ))}
      {transfers.length > 1 ? (
        <div className="tk-total"><span>Total dibayar</span><strong>{rupiah(sum)}</strong></div>
      ) : null}
      {note ? <p>{note}</p> : null}
    </div>
  );
}

export default function TicketPaymentCard({ ticket, onDone, onCancelled, title = 'Selesaikan pembayaran' }) {
  const [proof, setProof] = useState({
    senderName: ticket?.senderName || ticket?.buyerName || '',
    proofReference: '',
    transferDate: todayIso(),
    proofNote: '',
    proofImage: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const t = ticket;

  async function submit(event) {
    event.preventDefault();
    if (!proof.proofImage) { setError('Unggah foto bukti transfer.'); return; }
    setBusy(true);
    setError(null);
    try {
      const data = await api.ticketSubmitProof(t.ticketCode, proof);
      onDone(data.ticket, data.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm('Batalkan tiket ini?')) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.ticketCancel(t.ticketCode);
      if (onCancelled) onCancelled(data.ticket, data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Ringkasan per jenis tiket.
  const groups = [];
  (t.participants || []).forEach((p) => {
    const g = groups.find((x) => x.name === p.ticketTypeName);
    if (g) g.qty += 1; else groups.push({ name: p.ticketTypeName, price: p.price, qty: 1 });
  });

  const addons = t.addons && t.addons.needsPayment ? t.addons : null;
  const ticketDue = t.ticketNeedsPay ?? t.canPay;

  return (
    <section className="card tk-pay">
      <h2 className="card-title">{title}</h2>
      {t.status === 'rejected' ? (
        <div className="alert alert-error">Bukti sebelumnya ditolak: {t.rejectionReason}. Silakan kirim ulang.</div>
      ) : null}
      {addons && addons.status === 'rejected' ? (
        <div className="alert alert-error">Bukti pembayaran add-on ditolak{addons.rejectionReason ? `: ${addons.rejectionReason}` : ''}. Silakan kirim ulang.</div>
      ) : null}
      {groups.length && ticketDue ? (
        <dl className="tk-dl">
          {groups.map((g) => (
            <div key={g.name}><dt>{g.qty} x {g.name} ({rupiah(g.price)})</dt><dd>{rupiah(g.qty * g.price)}</dd></div>
          ))}
        </dl>
      ) : null}
      {addons ? (
        <dl className="tk-dl">
          {addons.items.map((it) => (
            <div key={it.name}><dt>{it.qty} x {it.name} (add-on)</dt><dd>{rupiah(it.lineSubtotal)}</dd></div>
          ))}
          {addons.discountAmount ? <div><dt>Diskon member</dt><dd>-{rupiah(addons.discountAmount)}</dd></div> : null}
          {addons.adminFee ? <div><dt>Biaya admin</dt><dd>{rupiah(addons.adminFee)}</dd></div> : null}
        </dl>
      ) : null}
      <TransferList
        transfers={transfersFor(t)}
        note={`Diperiksa oleh ${addons && !ticketDue ? 'Admin Kidversa' : t.verifierLabel}. E-tiket setiap peserta aktif setelah pembayaran disetujui.`}
      />
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      <form className="tk-proof" onSubmit={submit}>
        <ProofImageUpload
          value={proof.proofImage}
          onChange={(img) => setProof((p) => ({ ...p, proofImage: img || '' }))}
          disabled={busy}
        />
        <ProofSubmitButton hasImage={Boolean(proof.proofImage)} busy={busy} label="Kirim bukti transfer" />
        {t.canCancel ? (
          <div className="tk-row-actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={cancel}>Batalkan tiket</button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
