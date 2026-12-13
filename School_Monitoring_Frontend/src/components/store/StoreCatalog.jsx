import React, { useMemo, useState } from 'react';
import { rupiah, storeLink } from './storeShared.js';

function ProductImage({ item, large = false }) {
  if (item.imageUrl) {
    return <img className={`shop-img ${large ? 'is-large' : ''}`} src={item.imageUrl} alt={item.name} loading="lazy" />;
  }
  return (
    <div className={`shop-img is-empty ${large ? 'is-large' : ''}`} aria-hidden="true">
      <span>{(item.name || 'K').trim()[0]}</span>
    </div>
  );
}

export { ProductImage };

function PriceTag({ item }) {
  if (item.discountPct > 0) {
    return (
      <div className="shop-price">
        <strong>{rupiah(item.memberPrice)}</strong>
        <s>{rupiah(item.price)}</s>
        <span className="chip chip-ok">Hemat {item.discountPct}%</span>
      </div>
    );
  }
  return <div className="shop-price"><strong>{rupiah(item.price)}</strong></div>;
}

export { PriceTag };

/**
 * StoreCatalog - halaman katalog: cari, filter kategori, tambah ke keranjang.
 */
export default function StoreCatalog({ items, cart, onAdd }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [justAdded, setJustAdded] = useState(null);

  const categories = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean))], [items]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => (!category || i.category === category)
      && (!q || `${i.name} ${i.description} ${i.category}`.toLowerCase().includes(q)));
  }, [items, search, category]);

  function add(item) {
    onAdd(item.id, 1, item.stock);
    setJustAdded(item.id);
    window.setTimeout(() => setJustAdded((cur) => (cur === item.id ? null : cur)), 1600);
  }

  return (
    <div className="shop-stack">
      <section className="shop-hero">
        <div>
          <span className="shop-eyebrow">Toko resmi Kidversa</span>
          <h1>Perlengkapan belajar dan petualangan anak</h1>
          <p>Pilih produk, lalu checkout.</p>
        </div>
      </section>

      <section className="shop-toolbar">
        <input
          className="input shop-search"
          type="search"
          placeholder="Cari produk, misal: kaos, buku, kartu"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Cari produk"
        />
        <div className="shop-filters" role="tablist" aria-label="Kategori">
          <button type="button" className={`shop-filter ${!category ? 'is-active' : ''}`} onClick={() => setCategory('')}>Semua</button>
          {categories.map((c) => (
            <button key={c} type="button" className={`shop-filter ${category === c ? 'is-active' : ''}`} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
      </section>

      {visible.length === 0 ? (
        <div className="shop-empty">
          <strong>Produk tidak ditemukan</strong>
          <span>Coba kata kunci lain atau pilih kategori Semua.</span>
        </div>
      ) : (
        <div className="shop-grid">
          {visible.map((item) => {
            const inCart = Number(cart[item.id]) || 0;
            const soldOut = item.stock <= 0;
            return (
              <article className="shop-card" key={item.id}>
                <a className="shop-card-media" {...storeLink(`/toko/produk/${item.id}`)}>
                  <ProductImage item={item} />
                  {item.badge ? <span className="shop-badge">{item.badge}</span> : null}
                </a>
                <div className="shop-card-body">
                  <span className="shop-cat">{item.category}</span>
                  <a className="shop-name" {...storeLink(`/toko/produk/${item.id}`)}>{item.name}</a>
                  <PriceTag item={item} />
                  <span className={`shop-stock ${item.stock <= 5 ? 'is-low' : ''}`}>
                    {soldOut ? 'Stok habis' : item.stock <= 5 ? `Sisa ${item.stock}` : 'Stok tersedia'}
                  </span>
                </div>
                <div className="shop-card-foot">
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    disabled={soldOut || inCart >= item.stock}
                    onClick={() => add(item)}
                  >
                    {justAdded === item.id ? 'Masuk keranjang' : inCart ? `Tambah lagi (${inCart} di keranjang)` : 'Tambah ke keranjang'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
