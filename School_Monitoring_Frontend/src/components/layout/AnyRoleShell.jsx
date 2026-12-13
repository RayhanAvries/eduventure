import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import AppShell from './AppShell.jsx';
import PageBoundary from '../common/PageBoundary.jsx';
import { headmasterGroups } from './HeadmasterShell.jsx';
import { teacherGroups, venueGroups, parentLinkGroups } from './roleMenus.js';

/**
 * AnyRoleShell - sidebar untuk halaman bersama (mis. Toko Kidversa) yang bisa
 * dibuka semua peran. Peran dikenali dari sesi yang aktif, urutannya sama
 * dengan Toko: Guru, Kepala Sekolah, Pengelola Wisata, Orang Tua.
 * Tamu (belum masuk) melihat halaman tanpa sidebar.
 */
async function detectRole() {
  try {
    const me = await api.me();
    if (me && me.teacher) return { role: 'guru', data: me.teacher };
  } catch (err) { /* bukan guru */ }
  try {
    const hm = await api.headmasterMe();
    if (hm && hm.headmaster) return { role: 'kepsek', data: hm };
  } catch (err) { /* bukan kepala sekolah */ }
  try {
    const v = await api.venueMe();
    if (v && v.authenticated !== false && v.venue) return { role: 'wisata', data: v };
  } catch (err) { /* bukan pengelola wisata */ }
  try {
    const pm = await api.parentMe();
    if (pm && pm.parent) return { role: 'ortu', data: pm };
  } catch (err) { /* bukan orang tua */ }
  return { role: 'tamu' };
}

export default function AnyRoleShell({ brand, children }) {
  const [who, setWho] = useState(null);

  useEffect(() => {
    let alive = true;
    detectRole().then((found) => { if (alive) setWho(found); });
    return () => { alive = false; };
  }, []);

  const page = <PageBoundary>{children}</PageBoundary>;
  if (!who || who.role === 'tamu') return page;

  const toSignIn = () => window.location.assign('/masuk');

  if (who.role === 'guru') {
    const t = who.data;
    return (
      <AppShell
        brand={brand}
        roleLabel={t.hasSchool ? 'Guru' : 'Akun Pribadi'}
        user={{ name: t.name, subtitle: t.schoolName || 'Anggota Kidversa' }}
        groups={teacherGroups(t)}
        onLogout={async () => { try { await api.logout(); } catch (err) { /* abaikan */ } toSignIn(); }}
      >
        {page}
      </AppShell>
    );
  }

  if (who.role === 'kepsek') {
    const { headmaster, school = {} } = who.data;
    return (
      <AppShell
        brand={brand}
        roleLabel="Kepala Sekolah"
        user={{ name: headmaster.name || 'Kepala Sekolah', subtitle: school.schoolName || '' }}
        groups={headmasterGroups({ asLinks: true })}
        onLogout={async () => { try { await api.headmasterLogout(); } catch (err) { /* abaikan */ } toSignIn(); }}
      >
        {page}
      </AppShell>
    );
  }

  if (who.role === 'wisata') {
    const v = who.data;
    const isOwner = Boolean(v.manager && v.manager.role === 'owner');
    return (
      <AppShell
        brand={brand}
        roleLabel={isOwner ? 'Pengelola Wisata' : 'Pendamping Wisata'}
        user={{ name: v.manager ? v.manager.name : 'Pengelola', subtitle: v.venue.name }}
        groups={venueGroups({ isOwner, asLinks: true })}
        onLogout={async () => { try { await api.venueLogout(); } catch (err) { /* abaikan */ } toSignIn(); }}
      >
        {page}
      </AppShell>
    );
  }

  const parent = who.data.parent || {};
  return (
    <AppShell
      brand={brand}
      roleLabel="Orang Tua"
      user={{ name: parent.name || 'Orang Tua', subtitle: `${(who.data.children || []).length} anak tertaut` }}
      groups={parentLinkGroups()}
      onLogout={async () => { try { await api.parentLogout(); } catch (err) { /* abaikan */ } toSignIn(); }}
    >
      {page}
    </AppShell>
  );
}
