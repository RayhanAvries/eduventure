import React, { Fragment, lazy, startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import api from './api/client.js';
import LoginPage from './pages/LoginPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import AppShell from './components/layout/AppShell.jsx';
import HeadmasterShell from './components/layout/HeadmasterShell.jsx';
import PageBoundary from './components/common/PageBoundary.jsx';
import { isFocusPop } from './components/common/FocusPage.jsx';
import { NAV_EVENT, handleLinkClick, setClientNavigation } from './utils/navigate.js';
import { applyRoleTheme } from './utils/role.js';
import { teacherGroups, facilitatorGroups } from './components/layout/roleMenus.js';
import AnyRoleShell from './components/layout/AnyRoleShell.jsx';
import { preloadPages } from './utils/preloadPages.js';

// Halaman diambil saat dibuka saja, supaya ponsel tidak memuat semuanya sekaligus.
const TeacherHome = lazy(() => import('./pages/TeacherHome.jsx'));
const ParentHome = lazy(() => import('./pages/ParentHome.jsx'));
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'));
const TeacherMemberPage = lazy(() => import('./pages/TeacherMemberPage.jsx'));
const KepalaSekolahPage = lazy(() => import('./pages/KepalaSekolahPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const VenueManagerPortal = lazy(() => import('./pages/VenueManagerPortal.jsx'));
const SchoolVisitPage = lazy(() => import('./pages/SchoolVisitPage.jsx'));
const InvoicePublicPage = lazy(() => import('./pages/InvoicePublicPage.jsx'));
const StorePage = lazy(() => import('./pages/StorePage.jsx'));
const MemberCardProfilePage = lazy(() => import('./pages/MemberCardProfilePage.jsx'));
const ScanPage = lazy(() => import('./pages/ScanPage.jsx'));
const TeacherTrainingPage = lazy(() => import('./pages/TeacherTrainingPage.jsx'));
const TeacherVisitTasksPage = lazy(() => import('./pages/TeacherVisitTasksPage.jsx'));
const FacilitatorAssessPage = lazy(() => import('./pages/FacilitatorAssessPage.jsx'));
const FacilitatorBoothPage = lazy(() => import('./pages/FacilitatorBoothPage.jsx'));
const FacilitatorMapPage = lazy(() => import('./pages/FacilitatorMapPage.jsx'));
const PassportPublicPage = lazy(() => import('./pages/PassportPublicPage.jsx'));
const TicketBuyPage = lazy(() => import('./pages/TicketBuyPage.jsx'));
const TicketPayPage = lazy(() => import('./pages/TicketPayPage.jsx'));
const TicketMapPage = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.TicketMapPage })));
const MyTicketsList = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.MyTicketsList })));
const TicketDetail = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.TicketDetail })));
const MyJourneyPage = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.MyJourneyPage })));
const PublicJourneyPage = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.PublicJourneyPage })));
const VerifyJourneyPage = lazy(() => import('./pages/MyTicketsPage.jsx').then((m) => ({ default: m.VerifyJourneyPage })));
const MyETicketsPage = lazy(() => import('./pages/ETicketsPage.jsx').then((m) => ({ default: m.MyETicketsPage })));
const RetiredChildQrPage = lazy(() => import('./pages/ETicketsPage.jsx').then((m) => ({ default: m.RetiredChildQrPage })));
import SignInPage from './pages/SignInPage.jsx';

/**
 * Portal Nino & Nina Adventure.
 *
 * Permukaan aplikasi:
 *   /                      -> Portal User (halaman utama setelah masuk)
 *   /tiket/beli            -> Peta Eduventure (pemesanan tiket wisata edukasi)
 *   /tiket/wisata/:code    -> Pesan Eduventure: 3 langkah (jadwal & peserta, add-ons, pembayaran)
 *   /tiket, /tiket/:code   -> Tiket saya & detail (bayar, peserta, photobooth)
 *   /member                -> Program Member pengikut Kidversa (Silver, Gold, Platinum)
 *   /pelatihan             -> Pelatihan & Penempatan Guru Pemandu
 *
 * Masuk TERPADU (lihat pages/SignInPage.jsx & utils/rolePaths.js):
 *   /masuk  satu halaman untuk semua peran, tanpa memilih peran. Email +
 *           kata sandi atau kode akses; server mengenali jenis akunnya lalu
 *           mengarahkan ke /, /kepala-sekolah, /pengelola-wisata,
 *           /orang-tua, atau /admin. Alamat lama /masuk/<peran> tetap
 *           membuka halaman ini.
 * Daftar:
 *   /daftar, /daftar/user (akun pribadi), /daftar/sekolah,
 *   /daftar/wisata (pengelola wisata), /daftar/orang-tua
 *
 * Identitas produk (nama, venue, dimensi) dibaca dari /api/v1/meta sehingga
 * mengganti venue tidak memerlukan build ulang.
 */
/** Rute halaman tiket & profil: /tiket, /profil, /member */
function pageRoute() {
  const { pathname, search } = window.location;
  if (pathname === '/tiket/beli' || pathname === '/tiket/beli/') {
    return { view: 'ticketMap' };
  }
  if (pathname === '/tiket/lembar' || pathname === '/tiket/lembar/') {
    return { view: 'journey' };
  }
  const eticket = pathname.match(/^\/tiket\/([A-Za-z0-9_-]+)\/e-tiket\/?$/);
  if (eticket) {
    return { view: 'etickets', code: eticket[1] };
  }
  const buy = pathname.match(/^\/tiket\/wisata\/([A-Za-z0-9_-]+)/);
  if (buy) {
    return { view: 'ticketBuy', venueCode: buy[1] };
  }
  const pay = pathname.match(/^\/tiket\/([A-Za-z0-9_-]+)\/bayar\/?$/);
  if (pay) {
    return { view: 'ticketPay', code: pay[1] };
  }
  const ticket = pathname.match(/^\/tiket\/([A-Za-z0-9_-]+)/);
  if (ticket) {
    return { view: 'ticketDetail', code: ticket[1] };
  }
  if (pathname === '/tiket' || pathname === '/tiket/') {
    return { view: 'tickets' };
  }
  if (pathname.startsWith('/profil')) {
    return { view: 'profile' };
  }
  if (pathname.startsWith('/member')) {
    return { view: 'member' };
  }
  if (pathname.startsWith('/fasilitator/program') || pathname.startsWith('/fasilitator/pelatihan') || pathname.startsWith('/pelatihan')) {
    return { view: 'training' };
  }
  if (pathname.startsWith('/fasilitator/penilaian')) {
    return { view: 'facilitatorAssess' };
  }
  if (pathname.startsWith('/fasilitator/photobooth')) {
    return { view: 'facilitatorBooth' };
  }
  if (pathname.startsWith('/fasilitator/peta')) {
    return { view: 'facilitatorMap' };
  }
  if (pathname.startsWith('/fasilitator')) {
    return { view: 'facilitator' };
  }
  return null;
}

/** Cocokkan awalan alamat per segmen (/admin cocok, /administrasi tidak). */
function onPath(...prefixes) {
  const { pathname } = window.location;
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function isParentView() {
  return onPath('/orang-tua', '/daftar/orang-tua');
}

/** Rute area guru yang dikenali; selain ini diarahkan ke dashboard. */
function isKnownTeacherPath() {
  const { pathname } = window.location;
  if (pathname === '/' || pathname === '') return true;
  return Boolean(
    pageRoute()
    || pathname.startsWith('/anak')
    || pathname.startsWith('/school-visit')
  );
}

export default function App() {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [teacher, setTeacher] = useState(null);
  const [familyAccount, setFamilyAccount] = useState(null);
  const [booting, setBooting] = useState(true);
  const [parentView] = useState(isParentView);
  // Bertambah tiap pindah halaman: halaman dipasang ulang, bingkai menu tetap.
  const [navCount, setNavCount] = useState(0);
  const signedIn = Boolean(teacher);

  useEffect(() => {
    setClientNavigation(signedIn);
    if (!signedIn) return undefined;
    const onNavigate = () => {
      applyRoleTheme();
      window.scrollTo(0, 0);
      // Transisi: halaman lama tetap tampil sampai halaman baru siap (tanpa layar kosong).
      startTransition(() => setNavCount((n) => n + 1));
      // Perbarui data akun di latar (sekolah, member, sertifikat).
      api.me().then((me) => {
        const next = me.teacher || null;
        setTeacher((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      }).catch((err) => { if (err.status === 401) setTeacher(null); });
    };
    const onPop = () => { if (!isFocusPop()) startTransition(() => setNavCount((n) => n + 1)); };
    document.addEventListener('click', handleLinkClick);
    window.addEventListener(NAV_EVENT, onNavigate);
    window.addEventListener('popstate', onPop, true);
    return () => {
      document.removeEventListener('click', handleLinkClick);
      window.removeEventListener(NAV_EVENT, onNavigate);
      window.removeEventListener('popstate', onPop, true);
    };
  }, [signedIn]);

  useEffect(() => {
    const controller = new AbortController();
    const independentSurface = onPath(
      '/pengelola-wisata', '/daftar/wisata',
      '/admin',
      '/kepala-sekolah',
      '/orang-tua', '/daftar/orang-tua',
      '/masuk',
      '/scan',
    )
      || window.location.pathname.startsWith('/toko')
      || /^\/m\/[^/]+/.test(window.location.pathname)
      || /^\/(?:paspor|eduventure-journey)\/[^/]+/.test(window.location.pathname);
    (async () => {
      try {
        const data = await api.meta(controller.signal);
        setMeta(data);
      } catch (err) {
        if (err.name !== 'AbortError') setMetaError(err.message);
      }

      if (!independentSurface) {
        let foundTeacher = null;
        try {
          const me = await api.me(controller.signal);
          foundTeacher = me.teacher || null;
          setTeacher(foundTeacher);
        } catch (err) {
          // 401 = belum masuk, bukan galat.
          if (err.status !== 401 && err.name !== 'AbortError') setMetaError(err.message);
        }
        if (!foundTeacher) {
          try {
            const pMe = await api.parentMe(controller.signal);
            if (pMe && pMe.parent) setFamilyAccount(pMe);
          } catch (err) { /* bukan akun keluarga */ }
        }
      }
      // Pemuatan yang dibatalkan (StrictMode / pindah halaman) tidak boleh
      // menandai selesai: sesaat akan terlihat "belum masuk" padahal sudah.
      if (!controller.signal.aborted) {
        setBooting(false);
        // Setelah halaman pertama tampil, berkas halaman lain diambil diam-diam
        // agar perpindahan berikutnya langsung terbuka.
        preloadPages();
      }
    })();
    return () => controller.abort();
  }, []);

  const handleLoggedIn = useCallback((loggedTeacher) => {
    setTeacher(loggedTeacher);
    // Datang dari peta tiket (?next=/tiket/...): langsung ke halaman tiket, bukan dashboard.
    const next = new URLSearchParams(window.location.search).get('next') || '';
    if (/^\/(tiket|school-visit)(\/|$|\?|#)/.test(next)) {
      window.history.replaceState({}, '', next);
      return;
    }
    // Pertahankan halaman tujuan (data anak, kunjungan, member, profil)
    // bila guru masuk dari tautan langsung.
    if (!isKnownTeacherPath()) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  // Stabil antar-render: halaman anak memakai ini sebagai dependensi pemuat data.
  // Fungsi inline baru tiap render memicu muat ulang tanpa henti.
  const syncTeacher = useCallback((updated) => {
    if (updated) setTeacher(updated);
  }, []);

  const handleLogout = useCallback(async () => {
    try { await api.logout(); } catch (err) { /* tetap keluar di klien */ }
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setTeacher(null);
  }, []);

  const brand = useMemo(() => (meta && meta.brand) || {
    name: 'Nino & Nina Adventure',
    tagline: 'Petualangan Siaga, Karakter Kuat',
    productName: 'School Monitoring',
  }, [meta]);

  if (booting) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <div className="login-head">
            <div className="kicker">{brand.productName}</div>
            <h1 className="app-title" style={{ fontSize: '1.35rem' }}>{brand.name}</h1>
            <p className="app-sub">{brand.tagline}</p>
          </div>
          <div className="login-body">
            <div className="skeleton" style={{ width: '60%', height: 16 }} />
            <div className="skeleton" />
            <div className="skeleton" style={{ width: '80%' }} />
          </div>
        </div>
      </div>
    );
  }

  if (metaError && !meta) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <div className="login-head">
            <div className="kicker">Portal</div>
            <h1 className="app-title" style={{ fontSize: '1.35rem' }}>{brand.name}</h1>
          </div>
          <div className="login-body">
            <div className="alert alert-error">{metaError}</div>
            <p className="card-desc">
              Aplikasi tidak bisa dihubungi. Periksa internet, lalu muat ulang.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // QR per anak (/e-tiket/<kode>) sudah dihapus: tampilkan pemberitahuan saja.
  if (/^\/e-tiket\//.test(window.location.pathname)) {
    return <RetiredChildQrPage />;
  }

  // Lembar Eduventure Journey Digital publik dari QR e-tiket peserta (/lembar/<kode>).
  const journeyMatch = window.location.pathname.match(/^\/lembar\/([A-Za-z0-9]+)/);
  if (journeyMatch) {
    return <PublicJourneyPage token={journeyMatch[1]} />;
  }

  // Verifikasi keaslian Eduventure Journey Digital dari QR (/verifikasi/<hash>).
  const verifyMatch = window.location.pathname.match(/^\/verifikasi\/([0-9a-fA-F]{16,128})/);
  if (verifyMatch) {
    return <VerifyJourneyPage hash={verifyMatch[1]} />;
  }

  // Halaman publik Eduventure Journey Digital dari QR tautan Eduventure Journey (/eduventure-journey/<token> atau tautan lama /paspor/<token>).
  const passportMatch = window.location.pathname.match(/^\/(?:paspor|eduventure-journey)\/([A-Za-z0-9_-]+)/);
  if (passportMatch) {
    return <PassportPublicPage brand={brand} token={passportMatch[1]} />;
  }

  // Halaman publik verifikasi kartu member dari QR (/m/<token>).
  const memberCardMatch = window.location.pathname.match(/^\/m\/([A-Za-z0-9_-]+)/);
  if (memberCardMatch) {
    return <MemberCardProfilePage brand={brand} token={memberCardMatch[1]} />;
  }

  // Halaman masuk terpadu untuk semua peran (/masuk dan alamat lama /masuk/<peran>).
  if (onPath('/masuk')) {
    return <SignInPage brand={brand} />;
  }

  // Dashboard kepala sekolah punya sesi sendiri (kode akses).
  if (onPath('/kepala-sekolah')) {
    return <KepalaSekolahPage brand={brand} />;
  }

  // Panel superadmin Kidversa (kunci admin).
  if (onPath('/admin')) {
    return <AdminPage brand={brand} />;
  }

  // Portal pengelola wisata (sesi sendiri).
  if (onPath('/pengelola-wisata', '/daftar/wisata')) {
    return <VenueManagerPortal brand={brand} />;
  }

  // Halaman publik Kidversa School Visit.
  // Invoice dari tautan WhatsApp (token acak), tanpa login.
  if (window.location.pathname.startsWith('/invoice/')) {
    return <InvoicePublicPage />;
  }
  // Pengajuan kunjungan kelas sudah dihapus: alamat lama diarahkan ke Eduventure.
  if (/^\/kunjungan(\/|$)/.test(window.location.pathname)) window.history.replaceState({}, '', '/tiket/beli');
  if (/^\/riwayat(\/|$)/.test(window.location.pathname)) window.history.replaceState({}, '', '/tiket');
  // Menu Tugas School Visit sudah dihapus: alamat lama diarahkan ke School Visit.
  if (window.location.pathname.startsWith('/tugas-visit')) {
    window.history.replaceState({}, '', '/school-visit');
  }
  // School Visit: tamu & kepala sekolah di sini, akun guru lewat withNav di bawah.
  if (window.location.pathname.startsWith('/school-visit') && !teacher && !familyAccount) {
    return (
      <HeadmasterShell brand={brand}>
        <PageBoundary><SchoolVisitPage brand={brand} /></PageBoundary>
      </HeadmasterShell>
    );
  }

  // Toko Resmi Admin Kidversa (terbuka untuk seluruh role: Guru,
  // Kepala Sekolah, Pengelola Wisata, Orang Tua, & Umum).
  // Sidebar mengikuti peran yang sedang masuk (Guru, Kepala Sekolah, Wisata, Orang Tua).
  if (window.location.pathname.startsWith('/toko')) {
    return (
      <AnyRoleShell brand={brand}>
        <StorePage brand={brand} />
      </AnyRoleShell>
    );
  }

  // Scan Tiket: halaman sendiri untuk pengelola wisata & petugas scan yang dipercaya.
  if (onPath('/scan')) {
    return <PageBoundary><ScanPage /></PageBoundary>;
  }

  if (parentView) {
    return <ParentHome meta={meta} brand={brand} />;
  }

  if (!teacher && familyAccount) {
    const familyPage = pageRoute();
    const p = window.location.pathname;
    if (familyPage && familyPage.view === 'etickets') {
      return <MyETicketsPage code={familyPage.code} allowJourney />;
    }
    const familyGroups = [
      {
        label: '',
        items: [
          { key: 'portal', label: 'Beranda', icon: 'home', href: '/orang-tua', active: false },
        ],
      },
      {
        label: 'Anak saya',
        items: [
          { key: 'lembar', label: 'Eduventure Journey', icon: 'book', href: '/tiket/lembar', active: p.startsWith('/tiket/lembar') },
          { key: 'pesanan', label: 'Pesanan & Kegiatan', icon: 'history', href: '/orang-tua#pesanan', active: false },
        ],
      },
      {
        label: 'Akun',
        items: [
          { key: 'akun', label: `Akun & Anak (${familyAccount.children.length})`, icon: 'user', href: '/orang-tua#akun', active: false },
        ],
      },
    ];
    const withFamilyNav = (node) => (
      <AppShell
        brand={brand}
        roleLabel="Keluarga"
        user={{
          name: familyAccount.parent.name,
          subtitle: `${familyAccount.children.length} anak tertaut`,
        }}
        groups={familyGroups}
        onLogout={async () => {
          try { await api.parentLogout(); } catch (e) { /* abaikan */ }
          window.location.assign('/masuk');
        }}
      >
        <PageBoundary>{node}</PageBoundary>
      </AppShell>
    );
    if (familyPage && ['ticketMap', 'ticketBuy', 'tickets', 'ticketDetail', 'ticketPay'].includes(familyPage.view)) {
      return withFamilyNav(
        <main className="page page-narrow" style={{ maxWidth: 640 }}>
          <section className="card">
            <span className="chip chip-warn">Bukan lewat akun orang tua</span>
            <h2 className="card-title" style={{ marginTop: 10 }}>Tiket Eduventure dipesan oleh guru atau User</h2>
            <p className="card-desc">
              Kegiatan dan pembayaran anak ada di Portal Orang Tua.
            </p>
            <div style={{ marginTop: 14 }}>
              <a className="btn btn-primary" href="/orang-tua">Kembali ke Portal Orang Tua</a>
            </div>
          </section>
        </main>
      );
    }
    if (familyPage && familyPage.view === 'journey') return withFamilyNav(<MyJourneyPage />);
    if (p.startsWith('/school-visit')) return withFamilyNav(<SchoolVisitPage brand={brand} parentViewer />);
    window.location.replace('/orang-tua');
    return null;
  }

  if (!teacher) {
    // Halaman publik: landing page di "/", pendaftaran di "/daftar/...".
    if (window.location.pathname === '/' || window.location.pathname === '') {
      return <LandingPage brand={brand} />;
    }
    if (!onPath('/daftar')) {
      const { pathname, search, hash } = window.location;
      window.history.replaceState({}, '', `/masuk?next=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
      return <SignInPage brand={brand} />;
    }
    return (
      <LoginPage
        meta={meta}
        brand={brand}
        onLoggedIn={handleLoggedIn}
      />
    );
  }

  // Alamat yang tidak dikenali (mis. /masuk saat sudah masuk) -> dashboard.
  if (!isKnownTeacherPath()) {
    window.history.replaceState({}, '', '/');
  }

  // Navigasi konsisten untuk seluruh halaman area Guru.
  const membership = teacher.membership || {};
  const withNav = (node) => (
    <AppShell
      brand={brand}
      roleLabel={teacher.hasSchool ? 'Guru' : 'Akun Pribadi'}
      user={{
        name: teacher.name,
        subtitle: teacher.schoolName
          ? `${teacher.schoolName}${(teacher.schools || []).length > 1 ? ` (+${teacher.schools.length - 1} sekolah)` : ''}`
          : (teacher.hasSchool ? 'Guru Kidversa' : 'Anggota Kidversa'),
        badge: membership.isMemberActive ? membership.tierLabel : 'Belum member',
        badgeTone: membership.isMemberActive ? membership.tier : '',
      }}
      groups={teacherGroups(teacher)}
      onLogout={handleLogout}
    >
      <PageBoundary key={navCount}>{node}</PageBoundary>
    </AppShell>
  );

  // Navigasi terpisah khusus Portal Fasilitator (/fasilitator & /fasilitator/pelatihan).
  const withFacilitatorNav = (node) => (
    <AppShell
      brand={brand}
      roleLabel="Fasilitator"
      user={{
        name: teacher.name,
        subtitle: teacher.isCertifiedFacilitator
          ? `${teacher.certifiedFacilitatorCount || 1} program bersertifikat`
          : 'Fasilitator Kidversa',
        badge: membership.isMemberActive ? membership.tierLabel : (teacher.isCertifiedFacilitator ? 'Bersertifikat' : null),
        badgeTone: membership.isMemberActive ? membership.tier : '',
      }}
      groups={facilitatorGroups()}
      onLogout={handleLogout}
    >
      <PageBoundary key={navCount}>{node}</PageBoundary>
    </AppShell>
  );

  const schoolOnlyView = window.location.pathname.startsWith('/anak');

  if (schoolOnlyView && !teacher.hasSchool) {
    return withNav(
      <>
        <header className="app-header">
          <div className="app-header-inner">
            <div className="app-header-row">
              <div>
                <div className="kicker">Akses terkunci</div>
                <h1 className="app-title">Fitur khusus guru sekolah</h1>
                <p className="app-sub">{teacher.name} &middot; Kode Guru: {teacher.teacherCode || '-'}</p>
              </div>
            </div>
          </div>
        </header>
        <main className="page page-narrow" style={{ maxWidth: 640 }}>
          <section className="card">
            <span className="chip chip-warn">Belum terhubung ke sekolah</span>
            <h2 className="card-title" style={{ marginTop: 12 }}>
              Hubungkan akun Anda ke sekolah
            </h2>
            <p className="card-desc">
              Data anak hanya tersedia untuk guru yang sudah terhubung ke sekolah. Minta kode sekolah (<code>SC-XXXXX</code>)
              kepada kepala sekolah, lalu masukkan di halaman Profil.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 18 }}>
              <a className="btn btn-primary" href="/profil">Masukkan kode sekolah</a>
              <a className="btn btn-ghost" href="/member">Lihat program member</a>
            </div>
          </section>
        </main>
      </>
    );
  }

  if (window.location.pathname.startsWith('/school-visit')) {
    return withNav(<SchoolVisitPage brand={brand} />);
  }

  const page = pageRoute();
  // E-tiket tampil layar penuh (untuk ponsel), tanpa menu samping.
  if (page && page.view === 'etickets') {
    return <Fragment key={navCount}><MyETicketsPage code={page.code} allowJourney={false} /></Fragment>;
  }
  if (page) {
    if (page.view === 'ticketMap') {
      return withNav(<TicketMapPage />);
    }
    if (page.view === 'ticketBuy') {
      return withNav(<TicketBuyPage venueCode={page.venueCode} teacher={teacher} />);
    }
    if (page.view === 'tickets') {
      return withNav(<MyTicketsList />);
    }
    if (page.view === 'journey') {
      return withNav(
        <main className="page page-narrow" style={{ maxWidth: 640 }}>
          <section className="card">
            <span className="chip chip-warn">Khusus Akun Keluarga / Orang Tua</span>
            <h2 className="card-title" style={{ marginTop: 10 }}>Eduventure Journey Digital tidak tersedia untuk akun Guru</h2>
            <p className="card-desc">
              Hanya untuk akun Orang Tua.
            </p>
            <div style={{ marginTop: 14 }}>
              <a className="btn btn-primary" href="/tiket">Kembali ke Tiket Saya</a>
            </div>
          </section>
        </main>
      );
    }
    if (page.view === 'ticketPay') {
      return withNav(<TicketPayPage code={page.code} />);
    }
    if (page.view === 'ticketDetail') {
      return withNav(<TicketDetail code={page.code} allowJourney={false} />);
    }
    if (page.view === 'profile') {
      return withNav(
        <ProfilePage
          teacher={teacher}
          brand={brand}
          onUpdated={syncTeacher}
        />
      );
    }
    if (page.view === 'member') {
      return withNav(
        <TeacherMemberPage
          mode="memberHub"
          teacher={teacher}
          brand={brand}
          onTeacherSync={syncTeacher}
        />
      );
    }
    if (page.view === 'training') {
      return withFacilitatorNav(<TeacherTrainingPage teacher={teacher} brand={brand} />);
    }
    if (page.view === 'facilitatorBooth') {
      return withFacilitatorNav(<FacilitatorBoothPage />);
    }
    if (page.view === 'facilitatorMap') {
      return withFacilitatorNav(<FacilitatorMapPage />);
    }
    if (page.view === 'facilitatorAssess') {
      return withFacilitatorNav(<FacilitatorAssessPage teacher={teacher} />);
    }
    if (page.view === 'facilitator') {
      return withFacilitatorNav(<TeacherVisitTasksPage teacher={teacher} brand={brand} onTeacherSync={syncTeacher} />);
    }
  }

  return withNav(
    <TeacherHome
      teacher={teacher}
      meta={meta}
      brand={brand}
      onLogout={handleLogout}
      onTeacherSync={syncTeacher}
    />
  );
}
