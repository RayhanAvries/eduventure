import React, { useState } from 'react';
import { formatDateTimeId } from '../../utils/proof.js';
import { STATUS_LABEL, rupiah, statusTone, storeGo, storeLink } from './storeShared.js';

/** StoreOrders - riwayat pesanan pembeli + lacak pesanan dengan nomor. */
export default function StoreOrders({ orders, buyer }) {
  const [code, setCode] = useState('');
  const active = orders.filter((o) => ['pending', 'waiting_verification', 'rejected', 'paid', 'shipped'].includes(o.status));
  const done = orders.filter((o) => ['completed', 'cancelled'].includes(o.status));

  function Row({ o }) {
    const count = (o.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
    return (
      <a className="order-row" {...storeLink(`/toko/pesanan/${encodeURIComponent(o.orderNumber)}`)}>
        <div className="order-row-main">
          <strong>{o.orderNumber}</strong>
          <span>{(o.items || []).map((i) => i.name).slice(0, 2).join(', ')}{(o.items || []).length > 2 ? ', dan lainnya' : ''}</span>
          <small>{count} item · {formatDateTimeId(o.createdAt)}{o.context ? ` · add-on ${o.context.typeLabel}` : ''}</small>
        </div>
        <div className="order-row-side">
          <span className={`chip ${statusTone(o.status)}`}>{STATUS_LABEL[o.status] || o.status}</span>
          <strong>{rupiah(o.totalAmount)}</strong>
        </div>
      </a>
    );
  }

  return (
    <div className="shop-stack">
      <div className="shop-page-head">
        <h1>Pesanan saya</h1>
        <a className="shop-back" {...storeLink('/toko')}>Kembali belanja</a>
      </div>

      <section className="shop-panel">
        <h2 className="shop-panel-title">Lacak pesanan</h2>
        <form className="shop-track" onSubmit={(e) => { e.preventDefault(); if (code.trim()) storeGo(`/toko/pesanan/${encodeURIComponent(code.trim().toUpperCase())}`); }}>
          <input className="input" placeholder="Nomor pesanan, misal MRC-XXXXX" value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" className="btn btn-ghost" disabled={!code.trim()}>Lacak</button>
        </form>
        {!buyer.isAuthenticated ? (
          <p className="hint">Simpan nomor pesanan untuk melacak.</p>
        ) : null}
      </section>

      {orders.length === 0 ? (
        <div className="shop-empty">
          <strong>Belum ada pesanan</strong>
          <span>Pesanan yang Anda buat akan muncul di sini.</span>
          <a className="btn btn-primary" {...storeLink('/toko')}>Mulai belanja</a>
        </div>
      ) : null}

      {active.length ? (
        <section className="shop-panel">
          <h2 className="shop-panel-title">Sedang berjalan</h2>
          <div className="order-rows">{active.map((o) => <Row key={o.id} o={o} />)}</div>
        </section>
      ) : null}
      {done.length ? (
        <section className="shop-panel">
          <h2 className="shop-panel-title">Riwayat</h2>
          <div className="order-rows">{done.map((o) => <Row key={o.id} o={o} />)}</div>
        </section>
      ) : null}
    </div>
  );
}
