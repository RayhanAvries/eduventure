import React, { useState } from 'react';
import { ProductImage, PriceTag } from './StoreCatalog.jsx';
import { storeGo, storeLink } from './storeShared.js';

/** StoreProduct - halaman detail satu produk. */
export default function StoreProduct({ item, cart, onAdd }) {
  const [qty, setQty] = useState(1);
  if (!item) {
    return (
      <div className="shop-empty">
        <strong>Produk tidak ditemukan</strong>
        <span>Produk mungkin sudah tidak dijual.</span>
        <a className="btn btn-primary" {...storeLink('/toko')}>Kembali ke katalog</a>
      </div>
    );
  }
  const inCart = Number(cart[item.id]) || 0;
  const maxAdd = Math.max(0, item.stock - inCart);

  return (
    <div className="shop-stack">
      <a className="shop-back" {...storeLink('/toko')}>Kembali ke katalog</a>
      <section className="shop-detail">
        <div className="shop-detail-media"><ProductImage item={item} large /></div>
        <div className="shop-detail-info">
          <span className="shop-cat">{item.category}</span>
          <h1>{item.name}</h1>
          <PriceTag item={item} />
          {item.description ? <p className="shop-desc">{item.description}</p> : null}
          <dl className="shop-facts">
            <div><dt>Penjual</dt><dd>{item.sellerName}</dd></div>
            <div><dt>Stok</dt><dd>{item.stock > 0 ? `${item.stock} tersedia` : 'Habis'}</dd></div>
            {inCart ? <div><dt>Di keranjang</dt><dd>{inCart}</dd></div> : null}
            {(item.addonContextLabels || []).length ? (
              <div><dt>Bisa jadi add-on</dt><dd>{item.addonContextLabels.join(', ')}</dd></div>
            ) : null}
          </dl>

          {maxAdd > 0 ? (
            <div className="shop-buy">
              <div className="qty-stepper is-large">
                <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} disabled={qty <= 1} aria-label="Kurangi">-</button>
                <input type="number" min="1" max={maxAdd} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(maxAdd, Number(e.target.value) || 1)))} />
                <button type="button" onClick={() => setQty(Math.min(maxAdd, qty + 1))} disabled={qty >= maxAdd} aria-label="Tambah">+</button>
              </div>
              <button type="button" className="btn btn-ghost" onClick={() => { onAdd(item.id, qty, item.stock); setQty(1); }}>
                Tambah ke keranjang
              </button>
              <button type="button" className="btn btn-primary" onClick={() => { onAdd(item.id, qty, item.stock); storeGo('/toko/keranjang'); }}>
                Beli sekarang
              </button>
            </div>
          ) : (
            <div className="alert alert-info">
              {item.stock <= 0 ? 'Stok sedang habis.' : 'Semua stok sudah ada di keranjang Anda.'}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
