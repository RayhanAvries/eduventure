import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import { formatDateLong } from '../../utils/format.js';
import { formatRupiah } from '../common/AudienceChoice.jsx';
import { ProofForm, orderTone } from './ParentPayment.jsx';
import FocusPage, { useFocusPage } from '../common/FocusPage.jsx';

function nextStep(o) {
  if (o.status === 'pending_payment') return 'Transfer, lalu kirim bukti.';
  if (o.status === 'rejected') return `Bukti ditolak: ${o.rejectionReason || 'cek lagi'}. Kirim ulang.`;
  if (o.status === 'waiting_verification') return `${o.verifierLabel} sedang memeriksa.`;
  if (o.status === 'reserved') return 'Tunjukkan kode ini dan bayar di lokasi.';
  if (o.status === 'paid') return 'Lunas. Tunjukkan kode saat datang.';
  if (o.status === 'completed') return 'Selesai.';
  return 'Pesanan dibatalkan.';
}

/**
 * ParentOrdersView - semua pesanan orang tua untuk anak yang dipilih:
 * status, instruksi bayar, kirim bukti, dan batalkan.
 */
export default function ParentOrdersView({ auth, highlight, flash, storeOrder, hasAccount = false, childrenList = [] }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(flash || null);
  const [busy, setBusy] = useState(null);
  const [openProof, openPay, closePay] = useFocusPage();

  const load = useCallback(async () => {
    try {
      const shopData = await api.parentShopOrders(auth);
      setOrders(shopData.orders || []);
    } catch (err) {
      setError(err.message);
    }
  }, [auth]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setNotice(flash || null); }, [flash]);

  async function sendProof(order, form) {
    setBusy(order.orderCode);
    setError(null);
    try {
      const data = await api.parentShopSubmitProof(auth, order.orderCode, form);
      setNotice(data.message);
      closePay();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function cancel(order) {
    if (!window.confirm(`Batalkan pesanan ${order.orderCode}?`)) return;
    setBusy(order.orderCode);
    try {
      const data = await api.parentShopCancel(auth, order.orderCode);
      setNotice(data.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const active = (orders || []).filter((o) => !['completed', 'cancelled'].includes(o.status));
  const past = (orders || []).filter((o) => ['completed', 'cancelled'].includes(o.status));

  function renderOrder(o) {
    return (
      <article className={`order-card ${highlight === o.orderCode ? 'is-highlight' : ''}`} key={o.id}>
        <div className="order-card-head">
          <div>
            <span className="order-code">{o.orderCode}</span>
            <h3>{o.title}</h3>
            <p className="order-meta">
              {o.kindLabel} · {o.visitDate ? formatDateLong(o.visitDate) : '-'}{o.startTime ? ` · ${o.startTime}` : ''}
            </p>
          </div>
          <span className={`chip ${orderTone(o.status)}`}>{o.statusLabel}</span>
        </div>

        <div className="cost-summary is-compact">
          {o.kind === 'school_visit' ? <div><span>Iuran</span><strong>{formatRupiah(o.subtotal)}</strong></div> : null}
          {o.addons.map((a) => (
            <div key={a.id}><span>{a.name} x{a.qty}</span><strong>{formatRupiah(a.total)}</strong></div>
          ))}
          <div className="is-total"><span>Total · {o.paymentMethodLabel}</span><strong>{formatRupiah(o.total)}</strong></div>
        </div>

        <p className={`order-next ${o.status === 'rejected' ? 'is-danger' : ''}`}>{nextStep(o)}</p>

        <div className="order-actions">
          {o.canPay ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openPay(o.orderCode)}>
              {o.status === 'rejected' ? 'Kirim ulang bukti' : 'Bayar'}
            </button>
          ) : null}
          {o.canCancel ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy === o.orderCode} onClick={() => cancel(o)}>Batalkan</button>
          ) : null}
        </div>
      </article>
    );
  }

  const paying = (orders || []).find((o) => o.orderCode === openProof && o.canPay);
  if (paying) {
    return (
      <FocusPage title="Pembayaran" onBack={closePay}>
        <p className="order-meta">{paying.title} · {paying.orderCode}</p>
        {error ? <div className="alert alert-error">{error}</div> : null}
        <ProofForm order={paying} busy={busy === paying.orderCode} onSubmit={(form) => sendProof(paying, form)} />
      </FocusPage>
    );
  }

  return (
    <main className="page parent-page">
      <section className="parent-hero is-slim">
        <div className="parent-hero-text">
          <h1>Pesanan</h1>
        </div>
      </section>
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {storeOrder ? (
        <div className="kv-addon">
          <div className="kv-addon-head">
            <div>
              <h3>Add-ons: {storeOrder}</h3>
              <p>Dibayar terpisah, diambil saat kunjungan.</p>
            </div>
            <a className="btn btn-primary btn-sm" href={`/toko/pesanan/${encodeURIComponent(storeOrder)}?dari=/orang-tua`}>Bayar produk</a>
          </div>
        </div>
      ) : null}
      {error ? <div className="alert alert-error">{error}</div> : null}

      {orders === null ? (
        <section className="card"><div className="empty">Memuat...</div></section>
      ) : orders.length === 0 ? (
        <section className="card"><div className="empty">Belum ada pesanan.</div></section>
      ) : orders.length === 0 ? null : (
        <>
          {active.length ? (
            <section className="card">
              <h2 className="card-title">Sedang berjalan</h2>
              <div className="order-list">{active.map(renderOrder)}</div>
            </section>
          ) : null}
          {past.length ? (
            <section className="card">
              <h2 className="card-title">Riwayat</h2>
              <div className="order-list">{past.map(renderOrder)}</div>
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}
