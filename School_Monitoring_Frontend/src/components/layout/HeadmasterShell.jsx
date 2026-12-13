import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import AppShell from './AppShell.jsx';

/**
 * Sidebar Kepala Sekolah untuk halaman di luar dashboard (mis. School Visit).
 * Pengunjung yang belum masuk melihat halaman tanpa sidebar.
 */
/**
 * Menu Kepala Sekolah, dipakai di dashboard (tab) dan halaman lain (tautan).
 * asLinks: true bila dipakai di luar /kepala-sekolah.
 */
function fromGuru() {
  try { return sessionStorage.getItem('kidversa.kepsek.dariGuru') === '1'; } catch (err) { return false; }
}

export function headmasterGroups({ classCount = null, teacherCount = null, asLinks = false } = {}) {
  const tab = (key, label, icon, extra = {}) => (asLinks
    ? { key, label, icon, href: `/kepala-sekolah?tab=${key}`, active: false, ...extra }
    : { key, label, icon, ...extra });
  return [
    { label: '', items: [tab('monitoring', 'Beranda', 'home', { bottom: true })] },
    {
      label: 'Sekolah', icon: 'school',
      items: [
        tab('classes', 'Kelas', 'class', { badge: classCount, bottom: true }),
        tab('teachers', 'Guru', 'users', { badge: teacherCount, bottom: true }),
        { key: 'sv', label: 'School Visit', icon: 'bus', href: '/school-visit', active: asLinks, bottom: true, short: 'Visit' },
      ],
    },
    {
      label: 'Akun', icon: 'user',
      items: [
        tab('profile', 'Profil & TTD', 'letter'),
        { key: 'toko', label: 'Toko Kidversa', icon: 'store', href: '/toko', active: false },
        // Dibuka dari akun guru yang sama: tombol kembali ke menu guru.
        fromGuru() ? { key: 'guru', label: 'Kembali ke Menu Guru', icon: 'back', href: '/', active: false } : null,
      ].filter(Boolean),
    },
  ];
}

export default function HeadmasterShell({ brand, children }) {
  const [session, setSession] = useState(null);

  useEffect(() => {
    let alive = true;
    api.headmasterMe()
      .then((data) => { if (alive) setSession(data); })
      .catch(() => { /* bukan kepala sekolah */ });
    return () => { alive = false; };
  }, []);

  if (!session || !session.headmaster) return children;

  const { headmaster, school = {} } = session;
  const groups = headmasterGroups({ asLinks: true });

  return (
    <AppShell
      brand={brand}
      roleLabel="Kepala Sekolah"
      user={{ name: headmaster.name || 'Kepala Sekolah', subtitle: school.schoolName || headmaster.code || '' }}
      groups={groups}
      onLogout={async () => {
        try { await api.headmasterLogout(); } catch (err) { /* abaikan */ }
        window.location.assign('/masuk');
      }}
    >
      {children}
    </AppShell>
  );
}
