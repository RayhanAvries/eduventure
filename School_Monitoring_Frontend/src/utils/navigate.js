/**
 * Pindah halaman tanpa memuat ulang seluruh aplikasi.
 *
 * Hanya untuk area User/Guru/Fasilitator yang berbagi satu sesi. Portal lain
 * (admin, kepala sekolah, pengelola wisata, orang tua, toko, halaman publik)
 * tetap memuat halaman seperti biasa.
 */
const APP_PREFIXES = [
  '/tiket', '/anak', '/school-visit',
  '/profil', '/member', '/fasilitator', '/pelatihan',
];

export const NAV_EVENT = 'kv-navigate';

function inApp(pathname) {
  return pathname === '/' || APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

let enabled = false;

/** App menyalakan ini hanya saat akun User sudah masuk. */
export function setClientNavigation(value) {
  enabled = Boolean(value);
}

function targetOf(href) {
  const url = new URL(href, window.location.href);
  if (!enabled || url.origin !== window.location.origin || url.hash) return null;
  if (!inApp(url.pathname) || !inApp(window.location.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

export function navigate(href) {
  const target = targetOf(href);
  if (!target) {
    window.location.assign(href);
    return;
  }
  window.history.pushState({}, '', target);
  window.dispatchEvent(new Event(NAV_EVENT));
}

/** Klik tautan biasa di dalam aplikasi dialihkan ke navigate(). */
export function handleLinkClick(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest && event.target.closest('a[href]');
  if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
  const href = link.getAttribute('href');
  if (!href || href.startsWith('#') || !targetOf(href)) return;
  event.preventDefault();
  navigate(href);
}
