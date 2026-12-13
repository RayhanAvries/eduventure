import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api, { parentAuthHeaders } from '../api/client.js';
import { useRolePath, SignInRedirect } from '../utils/rolePaths.js';
import AppShell from '../components/layout/AppShell.jsx';
import ParentAuthScreen from '../components/parent/ParentAuthScreen.jsx';
import LinkChildCard from '../components/parent/LinkChildCard.jsx';
import ParentReportView from '../components/parent/ParentReportView.jsx';
import ParentActivitiesView from '../components/parent/ParentActivitiesView.jsx';
import ParentOrdersView from '../components/parent/ParentOrdersView.jsx';
import ParentAccountView from '../components/parent/ParentAccountView.jsx';
import ParentPassportView from '../components/parent/ParentPassportView.jsx';
import ParentSchoolVisitView from '../components/parent/ParentSchoolVisitView.jsx';
import ParentSipView from '../components/parent/ParentSipView.jsx';

/**
 * ParentHome - Portal Orang Tua (/orang-tua).
 *
 * Dua cara masuk:
 *   1. Akun orang tua (email + kata sandi). Anak ditautkan dengan kode dari
 *      wali kelas; satu akun bisa berisi beberapa anak.
 *   2. Kode akses anak saja (tanpa akun), seperti sebelumnya.
 *
 * Menu: Laporan anak, Surat Izin Petualang, Eduventure Journey, Kegiatan Sekolah, Pesanan Saya, Toko,
 * dan Akun (khusus pemilik akun). Identitas anak dikirim lewat header, tidak
 * pernah lewat URL.
 */
const CODE_KEY = 'nn.parent.code';
const CHILD_KEY = 'nn.parent.child';
const VIEWS = ['laporan', 'surat-izin', 'eduventure-journey', 'school-visit', 'kegiatan', 'pesanan', 'akun'];

function store(key, value) {
  try {
    if (value) window.sessionStorage.setItem(key, String(value));
    else window.sessionStorage.removeItem(key);
  } catch (err) { /* sessionStorage tidak tersedia */ }
}

function read(key) {
  try { return window.sessionStorage.getItem(key) || ''; } catch (err) { return ''; }
}

function codeFromUrl() {
  const code = new URLSearchParams(window.location.search).get('code');
  return code ? code.trim().toUpperCase() : '';
}

function viewFromHash() {
  const hash = window.location.hash.replace('#', '');
  if (hash === 'paspor') return 'eduventure-journey';
  if (hash === 'kartu') return 'surat-izin';
  return VIEWS.includes(hash) ? hash : 'laporan';
}

export default function ParentHome({ brand }) {
  const [booting, setBooting] = useState(true);
  const [account, setAccount] = useState(null);
  const [code, setCode] = useState('');
  // Belum masuk -> /masuk (terpadu); sudah masuk -> /orang-tua.
  useRolePath('orangTua', Boolean(account || code), !booting);
  const [childId, setChildId] = useState(null);
  const [view, setView] = useState(viewFromHash);

  const [codeError, setCodeError] = useState(null);
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeProfile, setCodeProfile] = useState(null);


  const [flash, setFlash] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const [storeOrder, setStoreOrder] = useState(null);

  const auth = useMemo(() => parentAuthHeaders({ code, childId: code ? null : childId }), [code, childId]);
  const hasIdentity = Boolean(code || (account && childId));
  const activeChild = account ? account.children.find((c) => c.id === childId) || null : null;

  // ------------------------------------------------------------------ boot
  useEffect(() => {
    let alive = true;
    (async () => {
      const urlCode = codeFromUrl();
      if (urlCode) window.history.replaceState({}, '', '/orang-tua');
      try {
        const me = await api.parentMe();
        if (!alive) return;
        if (me && me.parent && !urlCode) {
          setAccount(me);
          const remembered = Number(read(CHILD_KEY));
          const pick = me.children.find((c) => c.id === remembered) || me.children[0];
          setChildId(pick ? pick.id : null);
          setBooting(false);
          return;
        }
      } catch (err) { /* lanjut ke mode kode */ }
      const remembered = urlCode || read(CODE_KEY);
      if (remembered) await openWithCode(remembered);
      if (alive) setBooting(false);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onHash() { setView(viewFromHash()); }
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function go(next) {
    setView(next);
    window.history.replaceState({}, '', `/orang-tua#${next}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function openWithCode(raw) {
    const normalized = String(raw || '').trim().toUpperCase();
    if (!normalized) return;
    setCodeLoading(true);
    setCodeError(null);
    const headers = parentAuthHeaders({ code: normalized });
    try {
      // Cek kode lewat katalog wisata (selalu terbuka).
      const shop = await api.parentShopVenues(headers);
      setCodeProfile(shop.profile);
      setCode(normalized);
      store(CODE_KEY, normalized);
    } catch (err) {
      const invalid = [400, 401, 403, 404].includes(err.status);
      setCodeError(invalid
        ? 'Kode tidak ditemukan. Cek lagi kode dari wali kelas.'
        : err.message);
      if (invalid) store(CODE_KEY, '');
    } finally {
      setCodeLoading(false);
    }
  }

  useEffect(() => {
    if (account && childId && !code) store(CHILD_KEY, childId);
  }, [account, childId, code]);

  function handleAccount(data, linkedChild = null) {
    setAccount(data);
    setCode('');
    store(CODE_KEY, '');
    const wanted = linkedChild ? linkedChild.id : childId;
    const pick = data.children.find((c) => c.id === wanted) || data.children[0];
    setChildId(pick ? pick.id : null);
  }

  async function logout() {
    if (account) await api.parentLogout().catch(() => { });
    else await api.storeEndSession().catch(() => { });
    store(CODE_KEY, '');
    store(CHILD_KEY, '');
    // Langsung ke halaman masuk terpadu (tanpa ?next=).
    window.location.assign('/masuk');
  }

  function onOrdered(result) {
    setStoreOrder(result.storeOrder ? result.storeOrder.orderNumber : null);
    setFlash(result.storeError ? `${result.message} Add-ons belum terpesan: ${result.storeError}` : result.message);
    setHighlight(result.order && result.order.canPay ? result.order.orderCode : null);
    go('pesanan');
  }

  // ---------------------------------------------------------------- render
  if (booting) {
    return (
      <div className="auth-shell">
        <div className="card" style={{ maxWidth: 420, margin: '80px auto' }}>
          <div className="skeleton" style={{ width: '60%', height: 16 }} />
          <div className="skeleton" />
        </div>
      </div>
    );
  }

  // Belum masuk: masuk lewat /masuk; /daftar/orang-tua menampilkan pendaftaran.
  if (!account && !code && !window.location.pathname.startsWith('/daftar/orang-tua')) {
    return <SignInRedirect />;
  }

  if (!account && !code) {
    return (
      <ParentAuthScreen
        brand={brand}
        onAccount={handleAccount}
        onCode={openWithCode}
        codeError={codeError}
        codeLoading={codeLoading}
      />
    );
  }

  if (account && account.children.length === 0) {
    return (
      <div className="auth-shell">
        <div className="link-first">
          <div className="link-first-head">
            <span className="parent-hero-eyebrow">Halo, {account.parent.name.split(' ')[0]}</span>
            <h1>Tambahkan anak Anda</h1>
            <p>Pakai kode dari wali kelas, atau daftarkan sendiri.</p>
          </div>
          <LinkChildCard title="Tambah anak" onLinked={(data) => handleAccount(data, data.child)} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>Keluar</button>
        </div>
      </div>
    );
  }

  const childInfo = activeChild
    || (codeProfile ? { name: codeProfile.childName, className: codeProfile.className, schoolName: codeProfile.schoolName } : null);
  const firstName = childInfo ? String(childInfo.name || '').split(' ')[0] : 'Anak';
  const profile = account
    ? { childName: childInfo ? childInfo.name : '', parentName: account.parent.name, parentPhone: account.parent.phone, parentEmail: account.parent.email }
    : { ...(codeProfile || {}) };

  const groups = [];
  if (account && account.children.length > 1) {
    groups.push({
      label: 'Pilih anak', icon: 'child',
      items: account.children.map((c) => ({
        key: `child-${c.id}`,
        label: c.name,
        icon: 'child',
        active: c.id === childId,
        onClick: () => { setChildId(c.id); setFlash(null); },
      })),
    });
  }
  // Laporan anak dulu, lalu kegiatan sekolah, lalu belanja dan akun.
  groups.push({
    label: `Untuk ${firstName}`,
    items: [
      { key: 'laporan', label: 'Ringkasan Anak', icon: 'chart', bottom: true, short: 'Ringkasan' },
      { key: 'eduventure-journey', label: 'Eduventure Journey', icon: 'book', bottom: true, short: 'Journey' },
      { key: 'school-visit', label: 'School Visit', icon: 'star', bottom: true, short: 'Visit' },
    ],
  });
  groups.push({
    label: 'Kegiatan sekolah', icon: 'bus',
    items: [
      { key: 'kegiatan', label: 'Kegiatan', icon: 'bus' },
      { key: 'surat-izin', label: 'Surat Izin Petualang', icon: 'letter' },
    ],
  });
  groups.push({
    label: 'Belanja', icon: 'store',
    items: [
      { key: 'pesanan', label: 'Pesanan Saya', icon: 'history', bottom: true, short: 'Pesanan' },
      { key: 'toko', label: 'Toko Kidversa', icon: 'store', href: '/toko', active: false },
    ],
  });
  if (account) {
    groups.push({ label: 'Akun', icon: 'user', items: [{ key: 'akun', label: 'Akun & Anak', icon: 'user' }] });
  }

  // Item "pilih anak" memakai onClick; AppShell memanggil onSelect untuk item tanpa href,
  // jadi tangani keduanya di sini.
  function onSelect(key) {
    if (key.startsWith('child-')) {
      setChildId(Number(key.slice(6)));
      setFlash(null);
      return;
    }
    setFlash(null);
    setHighlight(null);
    go(key);
  }

  const shownView = view === 'akun' && !account ? 'laporan' : view;

  return (
    <AppShell
      brand={brand}
      roleLabel="Orang Tua"
      user={{
        name: account ? account.parent.name : `Orang tua ${firstName}`,
        subtitle: account
          ? `${account.children.length} anak tertaut`
          : (childInfo && childInfo.schoolName) || 'Masuk dengan kode',
      }}
      groups={groups}
      activeKey={shownView}
      onSelect={onSelect}
      onLogout={logout}
    >
      {!account ? (
        <div className="parent-upsell">
          <span>Masuk dengan kode. Buat akun agar tidak perlu mengetik kode lagi.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>Buat akun</button>
        </div>
      ) : null}

      {hasIdentity && shownView === 'laporan' ? (
        <ParentReportView
          key={`r-${childId || code}`}
          auth={auth}
          child={childInfo}
          onGo={go}
        />
      ) : null}
      {hasIdentity && shownView === 'surat-izin' ? (
        <ParentSipView key={`s-${childId || code}`} auth={auth} child={childInfo} onGo={go} />
      ) : null}
      {hasIdentity && shownView === 'eduventure-journey' ? (
        <ParentPassportView
          key={`pp-${childId || code}`}
          auth={auth}
          activeChildId={childId}
          hasAccount={Boolean(account)}
          onSelectChild={(id) => { setChildId(id); setFlash(null); }}
        />
      ) : null}
      {hasIdentity && shownView === 'school-visit' ? (
        <ParentSchoolVisitView key={`sv-${childId || code}`} auth={auth} />
      ) : null}
      {hasIdentity && shownView === 'kegiatan' ? (
        <ParentActivitiesView key={`k-${childId || code}`} auth={auth} profile={profile} onOrdered={onOrdered} />
      ) : null}
      {hasIdentity && shownView === 'pesanan' ? (
        <ParentOrdersView
          key={`p-${childId || code}`}
          auth={auth}
          flash={flash}
          highlight={highlight}
          storeOrder={storeOrder}
          hasAccount={Boolean(account)}
          childrenList={account ? account.children : []}
        />
      ) : null}
      {account && shownView === 'akun' ? (
        <ParentAccountView account={account} onAccountChange={handleAccount} />
      ) : null}
    </AppShell>
  );
}
