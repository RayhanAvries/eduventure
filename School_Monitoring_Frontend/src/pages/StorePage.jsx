import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';
import StoreCatalog from '../components/store/StoreCatalog.jsx';
import StoreProduct from '../components/store/StoreProduct.jsx';
import StoreCart from '../components/store/StoreCart.jsx';
import StoreCheckout from '../components/store/StoreCheckout.jsx';
import StoreOrders from '../components/store/StoreOrders.jsx';
import StoreOrderDetail from '../components/store/StoreOrderDetail.jsx';
import { storeLink, useCart } from '../components/store/storeShared.js';

/**
 * StorePage - Toko Resmi Kidversa (/toko) dengan halaman terpisah:
 *
 *   /toko                  katalog
 *   /toko/produk/:id       detail produk
 *   /toko/keranjang        keranjang
 *   /toko/checkout         penerima, alamat, rekening
 *   /toko/pesanan          riwayat & lacak pesanan
 *   /toko/pesanan/:nomor   status & pembayaran satu pesanan
 *
 * Identitas pembeli selalu dibaca ulang dari server (cookie sesi aktif),
 * jadi setelah logout dari portal mana pun toko kembali sebagai tamu.
 */
const ORIGINS = [
  { prefix: '/kepala-sekolah', label: 'Dashboard Kepala Sekolah' },
  { prefix: '/pengelola-wisata', label: 'Portal Wisata' },
  { prefix: '/admin', label: 'Panel Admin' },
  { prefix: '/orang-tua', label: 'Portal Orang Tua' },
  { prefix: '/school-visit', label: 'School Visit' },
  { prefix: '/member', label: 'Program Member' },
  { prefix: '/profil', label: 'Profil' },
  { prefix: '/tiket', label: 'Tiket' },
  { prefix: '/masuk', label: 'Halaman Masuk' },
];
const ORIGIN_KEY = 'kidversa.store.from';

function resolveOrigin() {
  let path = '';
  const fromParam = new URLSearchParams(window.location.search).get('dari');
  if (fromParam && fromParam.startsWith('/') && !fromParam.startsWith('//') && !fromParam.startsWith('/toko')) {
    path = fromParam;
  } else {
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      if (ref && ref.origin === window.location.origin && !ref.pathname.startsWith('/toko')) path = `${ref.pathname}${ref.search}`;
    } catch (err) { /* abaikan */ }
  }
  try {
    if (path) sessionStorage.setItem(ORIGIN_KEY, path);
    else path = sessionStorage.getItem(ORIGIN_KEY) || '';
  } catch (err) { /* abaikan */ }
  if (!path || path === '/') return { href: '/', label: 'Beranda' };
  const match = ORIGINS.find((o) => path.startsWith(o.prefix));
  return { href: path, label: match ? match.label : 'Dashboard Guru' };
}

function parseRoute(pathname) {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean).slice(1);
  if (parts[0] === 'produk' && parts[1]) return { view: 'product', id: decodeURIComponent(parts[1]) };
  if (parts[0] === 'keranjang') return { view: 'cart' };
  if (parts[0] === 'checkout') return { view: 'checkout' };
  if (parts[0] === 'pesanan' && parts[1]) return { view: 'order', number: decodeURIComponent(parts[1]) };
  if (parts[0] === 'pesanan') return { view: 'orders' };
  return { view: 'catalog' };
}

const TITLES = {
  catalog: 'Katalog', product: 'Produk', cart: 'Keranjang', checkout: 'Checkout', orders: 'Pesanan saya', order: 'Detail pesanan',
};

export default function StorePage({ brand }) {
  const origin = useMemo(resolveOrigin, []);
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [flash, setFlash] = useState(null);
  const [cartScope, setCartScope] = useState(null);
  const { cart, setQty, add, clear, count } = useCart(cartScope);

  const load = useCallback(async () => {
    try {
      const catalog = await api.storeCatalog();
      setData(catalog);
      setCartScope((catalog.buyer && catalog.buyer.cartScope) || 'tamu');
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    function onPop() {
      setRoute(parseRoute(window.location.pathname));
      setFlash((f) => (window.location.pathname.startsWith('/toko/pesanan/') ? f : null));
    }
    window.addEventListener('popstate', onPop);
    // Kembali ke tab ini setelah logout/login di tab lain: segarkan identitas.
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  useEffect(() => {
    document.title = `${TITLES[route.view] || 'Toko'} - Toko Kidversa`;
  }, [route.view]);

  async function forgetGuest() {
    await api.storeEndSession().catch(() => {});
    try { window.sessionStorage.removeItem('nn.parent.code'); } catch (err) { /* abaikan */ }
    await load();
  }

  const items = data ? data.items || [] : [];
  const buyer = data ? data.buyer : { role: 'umum', roleLabel: 'Umum', isAuthenticated: false, discountPct: 0 };
  const orders = data ? data.orders || [] : [];
  const bankAccounts = data ? data.bankAccounts || [] : [];
  const nav = [
    { key: 'catalog', label: 'Katalog', href: '/toko', active: ['catalog', 'product'].includes(route.view) },
    { key: 'cart', label: 'Keranjang', href: '/toko/keranjang', active: ['cart', 'checkout'].includes(route.view), count },
    { key: 'orders', label: 'Pesanan saya', href: '/toko/pesanan', active: ['orders', 'order'].includes(route.view), count: orders.filter((o) => ['pending', 'rejected'].includes(o.status)).length || null },
  ];

  let body = null;
  if (!data && !error) {
    body = <div className="shop-empty is-page"><span>Memuat toko...</span></div>;
  } else if (route.view === 'product') {
    body = <StoreProduct item={items.find((i) => String(i.id) === String(route.id))} cart={cart} onAdd={add} />;
  } else if (route.view === 'cart') {
    body = <StoreCart items={items} cart={cart} setQty={setQty} discountPct={buyer.discountPct || 0} />;
  } else if (route.view === 'checkout') {
    body = (
      <StoreCheckout
        items={items}
        cart={cart}
        buyer={buyer}
        bankAccounts={bankAccounts}
        onOrdered={(res) => { clear(); setFlash(res.message); load(); }}
      />
    );
  } else if (route.view === 'orders') {
    body = <StoreOrders orders={orders} buyer={buyer} />;
  } else if (route.view === 'order') {
    body = <StoreOrderDetail key={route.number} orderNumber={route.number} bankAccounts={bankAccounts} flash={flash} onChanged={load} />;
  } else {
    body = <StoreCatalog items={items} cart={cart} onAdd={add} />;
  }

  return (
    <div className="shop-shell">
      <header className="shop-top">
        <div className="shop-top-inner">
          <a className="shop-brand" {...storeLink('/toko')}>
            <span className="rnav-logo" aria-hidden="true">{(brand?.name || 'K').trim()[0]}</span>
            <span>
              <strong>Toko Kidversa</strong>
              <small>Penjual resmi Admin Kidversa</small>
            </span>
          </a>
          <nav className="shop-nav" aria-label="Menu toko">
            {nav.map((n) => (
              <a key={n.key} className={`shop-nav-link ${n.active ? 'is-active' : ''}`} aria-current={n.active ? 'page' : undefined} {...storeLink(n.href)}>
                {n.label}
                {n.count ? <span className="shop-nav-count">{n.count}</span> : null}
              </a>
            ))}
          </nav>
          <a className="btn btn-ghost btn-sm shop-origin" href={origin.href}>Kembali ke {origin.label}</a>
        </div>
      </header>

      <div className="shop-identity">
        <div className="shop-identity-inner">
          {buyer.isAuthenticated ? (
            <span>
              Belanja sebagai <strong>{buyer.roleLabel}</strong>{buyer.name ? ` · ${buyer.name}` : ''}
              {buyer.childName ? ` · untuk ${buyer.childName}` : ''}
              {buyer.discountPct ? <span className="chip chip-ok" style={{ marginLeft: 8 }}>Diskon member {buyer.discountPct}%</span> : null}
            </span>
          ) : (
            <span>
              Belanja sebagai <strong>tamu</strong>.{' '}
              <a href="/masuk?next=%2Ftoko">Masuk</a> untuk memakai diskon member dan riwayat pesanan.
            </span>
          )}
          {!buyer.isAuthenticated && orders.length ? (
            <button type="button" className="link-btn" onClick={forgetGuest}>Bukan Anda? Hapus data tamu</button>
          ) : null}
        </div>
      </div>

      <main className="shop-main">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {body}
      </main>
    </div>
  );
}
