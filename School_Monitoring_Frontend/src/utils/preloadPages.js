/**
 * Ambil berkas halaman lain di latar saat peramban sedang santai, satu per satu,
 * supaya pindah halaman tidak menunggu unduhan. Dilewati bila hemat data aktif
 * atau sinyal lambat (2G).
 */
const PAGES = [
  () => import('../pages/TeacherHome.jsx'),
  () => import('../pages/MyTicketsPage.jsx'),
  () => import('../pages/TicketBuyPage.jsx'),
  () => import('../pages/TicketPayPage.jsx'),
  () => import('../pages/ETicketsPage.jsx'),
  () => import('../pages/SchoolVisitPage.jsx'),
  () => import('../pages/ProfilePage.jsx'),
  () => import('../pages/TeacherMemberPage.jsx'),
  () => import('../pages/StorePage.jsx'),
  () => import('../pages/TeacherVisitTasksPage.jsx'),
  () => import('../pages/TeacherTrainingPage.jsx'),
  () => import('../pages/FacilitatorAssessPage.jsx'),
  () => import('../pages/ScanPage.jsx'),
];

const PORTAL_PAGES = {
  '/admin': [() => import('../pages/AdminPage.jsx')],
  '/pengelola-wisata': [() => import('../pages/VenueManagerPortal.jsx')],
  '/kepala-sekolah': [() => import('../pages/KepalaSekolahPage.jsx')],
};

let started = false;

function idle(fn) {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 3000 });
  else window.setTimeout(fn, 800);
}

export function preloadPages() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const conn = navigator.connection || {};
  if (conn.saveData || /2g/.test(conn.effectiveType || '')) return;
  const p = window.location.pathname;
  const portal = Object.keys(PORTAL_PAGES).find((k) => p.startsWith(k));
  const list = portal ? PORTAL_PAGES[portal] : PAGES;
  let i = 0;
  const next = () => {
    if (i >= list.length) return;
    const load = list[i];
    i += 1;
    load().catch(() => {}).finally(() => idle(next));
  };
  idle(next);
}
