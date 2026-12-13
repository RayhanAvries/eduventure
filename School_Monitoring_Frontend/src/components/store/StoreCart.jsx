import React from 'react';
import { ProductImage } from './StoreCatalog.jsx';
import { cartLines, rupiah, storeLink } from './storeShared.js';

export function CartSummary({ lines, discountPct = 0, adminFee = 0, children, title = 'Ringkasan belanja' }) {
  const subtotal = lines.reduce((s, l) => s + l.item.price * l.qty, 0);
  const discount = Math.round((subtotal * discountPct) / 100);
  const total = Math.max(0, subtotal - discount + adminFee);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  return (
    <aside className="shop-summary">
      <h2>{title}</h2>
      <div className="shop-summary-lines">
        <div><span>Harga barang ({count} item)</span><strong>{rupiah(subtotal)}</strong></div>
        {discount > 0 ? <div className="is-save"><span>Diskon member {discountPct}%</span><strong>- {rupiah(discount)}</strong></div> : null}
        {adminFee > 0 ? <div><span>Biaya admin bank</span><strong>{rupiah(adminFee)}</strong></div> : null}
        <div className="is-total"><span>Total</span><strong>{rupiah(total)}</strong></div>
      </div>
      {children}
    </aside>
  );
}

/** StoreCart - halaman keranjang: ubah jumlah, hapus, lanjut ke checkout. */
export default function StoreCart({ items, cart, setQty, discountPct }) {
  const lines = cartLines(cart, items);
  const missing = Object.keys(cart).length - lines.length;

  if (lines.length === 0) {
    return (
      <div className="shop-empty is-page">
        <strong>Keranjang masih kosong</strong>
        <span>Yuk pilih perlengkapan belajar dan merchandise Kidversa.</span>
        <a className="btn btn-primary" {...storeLink('/toko')}>Mulai belanja</a>
      </div>
    );
  }

  return (
    <div className="shop-stack">
      <div className="shop-page-head">
        <h1>Keranjang</h1>
        <a className="shop-back" {...storeLink('/toko')}>Lanjut belanja</a>
      </div>
      {missing > 0 ? <div className="alert alert-info">{missing} produk di keranjang sudah tidak dijual dan otomatis dilewati.</div> : null}

      <div className="shop-columns">
        <section className="shop-panel">
          <ul className="cart-list">
            {lines.map(({ item, qty }) => (
              <li className="cart-row" key={item.id}>
                <a className="cart-thumb" {...storeLink(`/toko/produk/${item.id}`)}><ProductImage item={item} /></a>
                <div className="cart-info">
                  <a className="shop-name" {...storeLink(`/toko/produk/${item.id}`)}>{item.name}</a>
                  <span className="shop-cat">{item.category}</span>
                  <span className="cart-unit">{rupiah(item.price)} / item{item.stock <= 5 ? ` · sisa ${item.stock}` : ''}</span>
                </div>
                <div className="cart-qty">
                  <div className="qty-stepper">
                    <button type="button" aria-label={`Kurangi ${item.name}`} onClick={() => setQty(item.id, qty - 1, item.stock)}>-</button>
                    <input type="number" min="1" max={item.stock} value={qty} aria-label={`Jumlah ${item.name}`}
                      onChange={(e) => setQty(item.id, Math.max(1, Number(e.target.value) || 1), item.stock)} />
                    <button type="button" aria-label={`Tambah ${item.name}`} disabled={qty >= item.stock} onClick={() => setQty(item.id, qty + 1, item.stock)}>+</button>
                  </div>
                  <button type="button" className="link-btn cart-remove" onClick={() => setQty(item.id, 0)}>Hapus</button>
                </div>
                <strong className="cart-line-total">{rupiah(item.price * qty)}</strong>
              </li>
            ))}
          </ul>
        </section>

        <CartSummary lines={lines} discountPct={discountPct}>
          <p className="hint">Biaya admin bank (bila ada) dihitung di halaman checkout.</p>
          <a className="btn btn-primary btn-block shop-cta" {...storeLink('/toko/checkout')}>Lanjut ke checkout</a>
        </CartSummary>
      </div>
    </div>
  );
}
