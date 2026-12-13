import { useCallback, useEffect, useState } from 'react';

/**
 * Utilitas bersama Toko Kidversa: keranjang (localStorage), navigasi antar
 * halaman toko tanpa memuat ulang, label status, dan format rupiah.
 */
const CART_KEY = 'kidversa.store.cart.v2';
const LEGACY_CART_KEY = 'kidversa.store.cart.v1';
// Keranjang disimpan per akun (cartScope dari server), bukan per perangkat.
let activeScope = null;

function cartStorageKey() {
  return activeScope ? `${CART_KEY}:${activeScope}` : null;
}

export const STATUS_LABEL = {
  pending: 'Menunggu pembayaran',
  waiting_verification: 'Pembayaran diperiksa',
  paid: 'Lunas, sedang disiapkan',
  shipped: 'Sedang dikirim',
  completed: 'Selesai',
  rejected: 'Bukti ditolak',
  cancelled: 'Dibatalkan',
};

export const STATUS_STEPS = [
  { key: 'pending', label: 'Pesanan dibuat' },
  { key: 'waiting_verification', label: 'Bukti dikirim' },
  { key: 'paid', label: 'Pembayaran diterima' },
  { key: 'shipped', label: 'Dikirim / diserahkan' },
  { key: 'completed', label: 'Selesai' },
];

export function statusTone(status) {
  if (['paid', 'shipped', 'completed'].includes(status)) return 'chip-ok';
  if (status === 'waiting_verification') return 'chip-warn';
  if (['rejected', 'cancelled'].includes(status)) return 'chip-danger';
  return 'chip-muted';
}

export function rupiah(value) {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
}

function readCart() {
  const key = cartStorageKey();
  if (!key) return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function writeCart(cart) {
  const key = cartStorageKey();
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(cart));
  } catch (err) { /* penyimpanan tidak tersedia */ }
  window.dispatchEvent(new Event('kidversa-cart'));
}

/** Keranjang tersimpan di perangkat ({ itemId: qty }) dan tersinkron antar halaman. */
export function useCart(scope = null) {
  const [cart, setCart] = useState({});

  useEffect(() => {
    activeScope = scope || null;
    // Keranjang lama milik perangkat (bukan akun) dibuang agar tidak terbawa ke akun lain.
    try { window.localStorage.removeItem(LEGACY_CART_KEY); } catch (err) { /* abaikan */ }
    setCart(readCart());
  }, [scope]);

  useEffect(() => {
    const sync = () => setCart(readCart());
    window.addEventListener('kidversa-cart', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('kidversa-cart', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setQty = useCallback((itemId, qty, max = 999) => {
    const next = { ...readCart() };
    const value = Math.max(0, Math.min(max, Number(qty) || 0));
    if (value === 0) delete next[itemId];
    else next[itemId] = value;
    writeCart(next);
  }, []);

  const add = useCallback((itemId, qty = 1, max = 999) => {
    const current = Number(readCart()[itemId]) || 0;
    setQty(itemId, current + qty, max);
  }, [setQty]);

  const clear = useCallback(() => writeCart({}), []);

  const count = Object.values(cart).reduce((sum, q) => sum + (Number(q) || 0), 0);
  return { cart, setQty, add, clear, count };
}

/** Gabungkan isi keranjang dengan data katalog terbaru (harga, stok, item nonaktif). */
export function cartLines(cart, items) {
  return Object.entries(cart)
    .map(([id, qty]) => {
      const item = items.find((i) => String(i.id) === String(id));
      return item ? { item, qty: Math.min(Number(qty) || 0, item.stock) } : null;
    })
    .filter((line) => line && line.qty > 0);
}

/** Pindah halaman di dalam toko tanpa memuat ulang aplikasi. */
export function storeGo(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Link toko: klik biasa diproses di dalam aplikasi, klik tengah/Ctrl tetap buka tab baru. */
export function storeLink(path) {
  return {
    href: path,
    onClick: (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      storeGo(path);
    },
  };
}
