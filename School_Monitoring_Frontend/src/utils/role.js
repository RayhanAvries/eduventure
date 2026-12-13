/**
 * Menentukan role tampilan dari URL agar warna aksen & navigasi sesuai.
 *
 *   guru   : portal guru (/, /profil, /member, /pelatihan, /tugas-visit, ...)
 *   kepsek : /kepala-sekolah
 *   wisata : /pengelola-wisata
 *   admin  : /admin
 *   ortu   : /orang-tua
 *
 * Halaman masuk (/masuk) dan daftar (/daftar) selalu memakai warna ungu utama.
 *
 * Hanya memengaruhi tampilan (atribut body[data-role]); tidak ada logika
 * sesi atau API yang bergantung pada nilai ini.
 */
export function detectRole(location = window.location) {
  const { pathname } = location;
  const is = (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  if (is('/kepala-sekolah')) return 'kepsek';
  if (is('/admin')) return 'admin';
  if (is('/pengelola-wisata')) return 'wisata';
  if (is('/orang-tua')) return 'ortu';
  return 'guru';
}

export function applyRoleTheme(role = detectRole()) {
  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.role = role;
  }
  return role;
}
