import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * WaInvoiceStatus - status kiriman invoice ke WhatsApp + tombol kirim ulang.
 * Invoice dikirim otomatis saat pesanan dibuat dan saat pembayaran
 * diverifikasi. send(): fungsi kirim ulang (pengguna atau admin).
 */

function when(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function maskPhone(p) {
  const s = String(p || '');
  if (s.length < 8) return s;
  return `${s.slice(0, 5)}****${s.slice(-3)}`;
}

export default function WaInvoiceStatus({ request, send, onUpdated, compact = false }) {
  const [wa, setWa] = useState(request ? request.whatsapp : null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => { setWa(request ? request.whatsapp : null); }, [request]);

  // Baru dibuat: invoice dikirim di latar belakang, cek lagi sebentar kemudian.
  useEffect(() => {
    if (!request || (wa && wa.status)) return undefined;
    const t = window.setTimeout(async () => {
      try {
        const s = await api.schoolVisitSession();
        const found = (s.requests || []).find((r) => r.id === request.id);
        if (found && found.whatsapp) setWa(found.whatsapp);
      } catch (err) { /* abaikan */ }
    }, 5000);
    return () => window.clearTimeout(t);
  }, [request, wa]);

  if (!request) return null;

  async function resend() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await send();
      const req = res && res.request;
      if (req) { setWa(req.whatsapp); if (onUpdated) onUpdated(req); }
      setMsg({ tone: 'ok', text: res.message || 'Invoice dikirim ke WhatsApp.' });
    } catch (err) {
      setMsg({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  const state = !wa || !wa.status ? 'pending' : wa.status === 'sent' ? 'sent' : 'failed';
  const label = state === 'pending'
    ? 'Invoice sedang dikirim otomatis ke WhatsApp...'
    : state === 'sent'
      ? `Invoice ${wa.withPdf ? 'PDF ' : ''}terkirim ke WhatsApp ${maskPhone(wa.target)} · ${when(wa.sentAt)}`
      : `Invoice belum terkirim ke WhatsApp${wa.note ? `: ${wa.note}` : ''}`;

  return (
    <div className={`wa-st is-${state} ${compact ? 'is-compact' : ''}`}>
      <span className="wa-st-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.2-.4.2-.4.7-1.3a.4.4 0 000-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.7 11.8 11.8 0 004.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 001.8-1.2 2.2 2.2 0 00.1-1.2c0-.1-.2-.2-.4-.3z" /></svg>
      </span>
      <div className="wa-st-text">
        <strong>{label}</strong>
        {state === 'sent' && !wa.withPdf ? <small>Dikirim dengan tautan unduh PDF (paket WhatsApp belum mendukung lampiran file).</small> : null}
        {msg ? <small className={`sv-inline-status is-${msg.tone}`}>{msg.text}</small> : null}
      </div>
      {state === 'pending' ? null : (
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={resend}>
          {busy ? 'Mengirim...' : state === 'sent' ? 'Kirim ulang' : 'Coba kirim lagi'}
        </button>
      )}
    </div>
  );
}
