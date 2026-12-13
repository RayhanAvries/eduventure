import React, { useEffect } from 'react';

/**
 * Alamat masuk & dashboard tiap peran.
 *
 * Masuk TERPADU: semua peran masuk lewat /masuk (email + kata sandi atau kode
 * akses; server mengenali jenis akunnya). Alamat lama /masuk/user,
 * /masuk/kepala-sekolah, /masuk/pengelola-wisata, /masuk/orang-tua, dan
 * /masuk/admin tetap membuka halaman yang sama.
 *
 *   User             -> /
 *   Kepala Sekolah   -> /kepala-sekolah
 *   Pengelola Wisata -> /pengelola-wisata
 *   Orang Tua        -> /orang-tua
 *   Admin Kidversa   -> /admin
 *
 * Pendaftaran: /daftar (akun pribadi), /daftar/sekolah, /daftar/wisata,
 * /daftar/orang-tua.
 */
export const ROLE_PATHS = {
  guru: { login: '/masuk', home: '/', label: 'User' },
  kepalaSekolah: { login: '/masuk', home: '/kepala-sekolah', label: 'Kepala Sekolah' },
  pengelolaWisata: { login: '/masuk', home: '/pengelola-wisata', label: 'Pengelola Wisata' },
  orangTua: { login: '/masuk', home: '/orang-tua', label: 'Orang Tua' },
  admin: { login: '/admin', home: '/admin', label: 'Admin Kidversa' },
};

/** Alamat lama (singkatan) yang masih bisa dibuka dari tautan/bookmark lama. */
const LEGACY_PREFIXES = [
  ['/kepsek', '/kepala-sekolah'],
  ['/mitra', '/pengelola-wisata'],
  ['/ortu', '/orang-tua'],
  ['/parent', '/orang-tua'],
  // Portal Fasilitator ada di /fasilitator; /pelatihan lama dibuka sebagai halaman Program.
  ['/facilitator', '/fasilitator'],
  ['/pelatihan', '/fasilitator/program'],
  ['/masuk/guru', '/masuk/user'],
  ['/paspor-saya', '/tiket'],
  ['/daftar/guru', '/daftar/user'],
];

function startsWithSegment(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Arahkan alamat lama ke alamat baru (tanpa memuat ulang halaman).
 * Dipanggil sekali sebelum aplikasi dirender.
 */
export function normalizeLegacyPath(loc = window.location) {
  const { pathname, search, hash } = loc;
  const params = new URLSearchParams(search);
  let nextPath = null;

  for (const [oldPrefix, newPrefix] of LEGACY_PREFIXES) {
    if (startsWithSegment(pathname, oldPrefix)) {
      nextPath = newPrefix + pathname.slice(oldPrefix.length);
      break;
    }
  }

  if (!nextPath && params.get('view') === 'parent') {
    params.delete('view');
    nextPath = ROLE_PATHS.orangTua.home;
  }

  if (!nextPath && pathname === '/masuk' && params.get('mode')) {
    const mode = params.get('mode');
    params.delete('mode');
    nextPath = {
      register: '/daftar/user',
      school: '/daftar/sekolah',
      parent: ROLE_PATHS.orangTua.login,
      login: ROLE_PATHS.guru.login,
    }[mode] || '/masuk';
  }

  if (!nextPath) return false;
  const query = params.toString();
  window.history.replaceState({}, '', `${nextPath}${query ? `?${query}` : ''}${hash || ''}`);
  return true;
}

/** Pindah ke halaman masuk terpadu, membawa alamat sekarang sebagai ?next=. */
export function goToSignIn() {
  const { pathname, search, hash } = window.location;
  const here = `${pathname}${search}${hash}`;
  const next = here && here !== '/' ? `?next=${encodeURIComponent(here)}` : '';
  window.location.replace(`/masuk${next}`);
}

/**
 * Ditampilkan portal peran saat belum masuk: langsung dialihkan ke /masuk.
 * Tidak ada lagi formulir masuk terpisah per peran.
 */
export function SignInRedirect() {
  useEffect(() => { goToSignIn(); }, []);
  return React.createElement('div', { className: 'auth-redirect', role: 'status' }, 'Mengalihkan ke halaman masuk...');
}

/**
 * Sudah masuk tetapi berada di alamat masuk/daftar -> pindah ke dashboard.
 * (Belum masuk ditangani portal masing-masing lewat SignInRedirect.)
 */
export function useRolePath(roleKey, signedIn, ready = true) {
  useEffect(() => {
    if (!ready || !signedIn) return;
    const paths = ROLE_PATHS[roleKey];
    if (!paths) return;
    const { pathname, search, hash } = window.location;
    if (startsWithSegment(pathname, '/masuk') || startsWithSegment(pathname, '/daftar')) {
      window.history.replaceState({}, '', `${paths.home}${search}${hash}`);
    }
  }, [roleKey, signedIn, ready]);
}
