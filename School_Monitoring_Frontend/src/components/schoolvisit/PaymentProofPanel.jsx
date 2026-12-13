import React, { useState } from 'react';
import api from '../../api/client.js';
import ProofImageUpload, { ProofSubmitButton } from '../common/ProofImageUpload.jsx';

/**
 * PaymentProofPanel - unggah bukti pembayaran School Visit dengan form yang
 * dibedakan:
 *   Skema DP : [1] Bukti DP 50%  ->  [2] Bukti pelunasan sisa (terbuka setelah DP diverifikasi)
 *              (di tahap DP bisa memilih "Lunasi sekaligus")
 *   Skema lunas : satu form Bukti lunas 100%
 */

function money(v) {
  return `Rp ${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
}

function ProofForm({ request, stage, amount, payIntent = null, submitLabel, onUpdated }) {
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!image) { setError('Unggah foto bukti transfer.'); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await api.schoolVisitConfirmPayment(request.requestCode, {
        proof_image: image,
        paid_amount_reported: amount,
        stage,
        pay_intent: payIntent,
      });
      onUpdated(res.request, res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pp-form" onSubmit={submit}>
      <p className="pp-note">Transfer {money(amount)}, lalu unggah foto bukti transfernya.</p>
      <ProofImageUpload value={image} onChange={setImage} disabled={busy} />
      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
      <ProofSubmitButton hasImage={Boolean(image)} busy={busy} label={submitLabel} />
    </form>
  );
}

function Step({ no, title, amount, state, children }) {
  const label = { active: 'Perlu dibayar', waiting: 'Menunggu verifikasi', done: 'Terverifikasi', locked: 'Belum bisa' }[state];
  return (
    <article className={`pp-step is-${state}`}>
      <header>
        <span className="pp-step-no">{state === 'done' ? (
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        ) : no}</span>
        <div>
          <strong>{title}</strong>
          <small>{money(amount)}</small>
        </div>
        <span className="pp-step-state">{label}</span>
      </header>
      {children}
    </article>
  );
}

export default function PaymentProofPanel({ request, onUpdated }) {
  const [payAll, setPayAll] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!request) return null;

  // Alur baru: Admin Kidversa menyetujui dulu, baru sekolah membayar.
  if (request.status === 'submitted' && !['waiting_verification', 'paid', 'waived', 'dp_paid'].includes(request.paymentStatus)) {
    return (
      <div className="pp-wait">
        <strong>Menunggu persetujuan Admin Kidversa</strong>
        <span>Setelah disetujui, Anda menerima WhatsApp berisi jumlah dan tautan pembayaran. Form bukti bayar terbuka di sini.</span>
      </div>
    );
  }
  if (['rejected', 'cancelled'].includes(request.status)) {
    return (
      <div className="pp-wait">
        <strong>School Visit tidak dilanjutkan</strong>
        <span>{request.adminNotes || 'Silakan ajukan tanggal lain. Belum ada biaya yang ditagihkan.'}</span>
      </div>
    );
  }

  const status = request.paymentStatus;
  const stage = request.paymentStage;
  const waiting = status === 'waiting_verification';
  const done = status === 'paid' || status === 'waived';
  const total = Number(request.price) || 0;
  const dp = Number(request.dpAmount) || Math.round(total * 0.5);
  const handle = (req, message) => { setMsg(message); setPayAll(false); onUpdated(req); };

  if (request.payer === 'orang_tua') {
    return <div className="alert alert-ok">Dibayar orang tua lewat Portal Orang Tua.</div>;
  }

  return (
    <div className="pp">
      <div className="pp-target">
        <span>{request.paymentIsQris ? 'Bayar dengan QRIS' : 'Transfer ke'}</span>
        <strong>{request.paymentChannelLabel || '-'}</strong>
        {request.paymentIsQris && request.qrisImageUrl ? (
          <img className="pp-qris" src={request.qrisImageUrl} alt={`QRIS ${request.paymentChannelLabel || 'Kidversa'}`} />
        ) : request.paymentTarget ? <code>{request.paymentTarget}</code> : null}
        <small>Invoice {request.invoiceNumber}</small>
      </div>
      {msg ? <div className="alert alert-ok" role="status">{msg}</div> : null}

      {done ? (
        <Step no="1" title="Lunas" amount={total} state="done"><p className="pp-note">Sudah diverifikasi. Terima kasih.</p></Step>
      ) : request.paymentScheme === 'dp' ? (
        <>
          <Step no="1" title="DP 50%" amount={dp} state={stage === 'dp' ? (waiting ? 'waiting' : 'active') : 'done'}>
            {stage === 'dp' && !waiting ? (
              <>
                <div className="pp-switch">
                  <button type="button" className={!payAll ? 'is-on' : ''} onClick={() => setPayAll(false)}>Bayar DP {money(dp)}</button>
                  <button type="button" className={payAll ? 'is-on' : ''} onClick={() => setPayAll(true)}>Lunasi sekaligus {money(total)}</button>
                </div>
                {payAll ? (
                  <ProofForm key="all" request={request} stage="full" payIntent="full" amount={total} submitLabel="Kirim bukti transfer" onUpdated={handle} />
                ) : (
                  <ProofForm key="dp" request={request} stage="dp" amount={dp} submitLabel="Kirim bukti transfer" onUpdated={handle} />
                )}
              </>
            ) : stage === 'dp' ? <p className="pp-note">Sedang diperiksa Admin.</p> : <p className="pp-note">DP sudah diverifikasi.</p>}
          </Step>
          <Step no="2" title="Pelunasan" amount={Math.max(0, total - dp)} state={stage === 'dp' ? 'locked' : (waiting ? 'waiting' : 'active')}>
            {stage === 'dp' ? (
              <p className="pp-note">Terbuka setelah DP diverifikasi. Paling lambat H-3.</p>
            ) : waiting ? (
              <p className="pp-note">Sedang diperiksa Admin.</p>
            ) : (
              <ProofForm key="settle" request={request} stage="settlement" amount={Number(request.remainingAmount) || total - dp} submitLabel="Kirim bukti transfer" onUpdated={handle} />
            )}
          </Step>
        </>
      ) : (
        <Step no="1" title="Bukti pembayaran" amount={total} state={waiting ? 'waiting' : 'active'}>
          {waiting ? <p className="pp-note">Sedang diperiksa Admin.</p> : (
            <ProofForm key="full" request={request} stage="full" amount={total} submitLabel="Kirim bukti transfer" onUpdated={handle} />
          )}
        </Step>
      )}
    </div>
  );
}
