import api from '../../api/client.js';

export const FROM_GURU_KEY = 'kidversa.kepsek.dariGuru';

/** Akun guru yang juga kepala sekolah: buka dashboard kepala sekolah tanpa masuk ulang. */
async function openHeadmasterDashboard() {
  try {
    await api.openHeadmaster();
    try { sessionStorage.setItem(FROM_GURU_KEY, '1'); } catch (err) { /* abaikan */ }
    window.location.assign('/kepala-sekolah');
  } catch (err) {
    window.alert(err.message || 'Dashboard Kepala Sekolah belum bisa dibuka.');
  }
}

/**
 * Menu sidebar tiap peran, di satu tempat.
 *
 * Aturan: label jelas dan pendek (satu baris), dikelompokkan sesuai alur kerja,
 * tidak ada menu yang disembunyikan di balik "lainnya". Menu sekolah hanya
 * muncul bila akun sudah terhubung ke sekolah.
 */

function here() {
  return {
    p: window.location.pathname,
    q: new URLSearchParams(window.location.search),
  };
}

/** Menu akun User (guru). Satu akun bisa juga fasilitator, kepala sekolah, petugas scan. */
export function teacherGroups(teacher) {
  const { p, q } = here();
  const tab = q.get('tab') || '';
  const hasSchool = Boolean(teacher && teacher.hasSchool);
  const scanCount = teacher && Array.isArray(teacher.scanVenues) ? teacher.scanVenues.length : 0;
  const item = (key, label, icon, href, match, extra = {}) => ({ key, label, icon, href, active: match(p, tab), ...extra });

  const roles = [
    item('fasilitator', 'Menu Fasilitator', 'badge', '/fasilitator', () => false, {
      highlight: true,
      bottom: true,
      short: 'Fasilitator',
      badge: teacher && teacher.isCertifiedFacilitator ? (teacher.certifiedFacilitatorCount || 'Resmi') : null,
    }),
    teacher && teacher.isHeadmaster ? item('kepsek', 'Kepala Sekolah', 'briefcase', '/kepala-sekolah', () => false, { onClick: openHeadmasterDashboard }) : null,
    scanCount ? item('scan', 'Scan Tiket', 'scan', '/scan', (x) => x.startsWith('/scan'), { badge: scanCount > 1 ? scanCount : null }) : null,
  ].filter(Boolean);

  const groups = [
    { label: '', items: [item('home', hasSchool ? 'Beranda Guru' : 'Beranda', 'home', '/', (x, t) => x === '/' && t !== 'children', { bottom: true, short: 'Beranda' })] },
    { label: 'Peran saya', icon: 'badge', items: roles },
    {
      label: 'Kelas saya',
      icon: 'class',
      items: [
        hasSchool ? item('anak', 'Data Anak', 'users', '/anak', (x, t) => x.startsWith('/anak') || (x === '/' && t === 'children')) : null,
      ].filter(Boolean),
    },
    {
      label: 'Eduventure',
      icon: 'map',
      items: [
        item('beli-tiket', 'Pilih Wisata', 'map', '/tiket/beli', (x) => x.startsWith('/tiket/beli') || x.startsWith('/tiket/wisata'), { bottom: true, short: 'Wisata' }),
        item('tiket', 'Tiket Saya', 'ticket', '/tiket', (x) => x === '/tiket' || (/^\/tiket\/[^/]+(\/e-tiket|\/bayar)?$/.test(x) && !x.startsWith('/tiket/beli') && !x.startsWith('/tiket/lembar') && !x.startsWith('/tiket/wisata')), { bottom: true, short: 'Tiket' }),
        item('school-visit', 'School Visit', 'bus', '/school-visit', (x) => x.startsWith('/school-visit')),
      ],
    },
    {
      label: 'Layanan',
      icon: 'package',
      items: [
        item('member', 'Member Kidversa', 'medal', '/member', (x) => x.startsWith('/member')),
        item('toko', 'Toko Kidversa', 'store', '/toko', (x) => x.startsWith('/toko')),
      ].filter(Boolean),
    },
    { label: 'Akun', items: [item('profil', 'Profil & Sekolah', 'user', '/profil', (x) => x.startsWith('/profil'))] },
  ];
  return groups.filter((g) => g.items.length);
}

/** Sidebar Portal Fasilitator (terpisah dari menu guru). */
export function facilitatorGroups() {
  const { p } = here();
  const link = (key, label, icon, href, active, extra = {}) => ({ key, label, icon, href, active, ...extra });
  return [
    {
      label: '',
      items: [
        link('fas-beranda', 'Tugas Saya', 'home', '/fasilitator', p === '/fasilitator' || p === '/fasilitator/' || p.startsWith('/fasilitator/panggilan'), { bottom: true, short: 'Tugas' }),
      ],
    },
    {
      label: 'Saat kunjungan',
      icon: 'badge',
      items: [
        link('fas-nilai-wisata', 'Nilai di Wisata', 'badge', '/fasilitator/penilaian/wisata', p.startsWith('/fasilitator/penilaian/wisata') || p === '/fasilitator/penilaian' || p === '/fasilitator/penilaian/', { bottom: true, short: 'Nilai' }),
        link('fas-nilai-sv', 'Nilai School Visit', 'star', '/fasilitator/penilaian/school-visit', p.startsWith('/fasilitator/penilaian/school-visit')),
        link('fas-photobooth', 'Photobooth', 'camera', '/fasilitator/photobooth', p.startsWith('/fasilitator/photobooth')),
        link('fas-peta', 'Peta Wisata', 'map', '/fasilitator/peta', p.startsWith('/fasilitator/peta'), { bottom: true, short: 'Peta' }),
      ],
    },
    {
      label: 'Persiapan & arsip',
      icon: 'book',
      items: [
        link('fas-program', 'Pelatihan per Wisata', 'book', '/fasilitator/program', p.startsWith('/fasilitator/program') || p.startsWith('/fasilitator/pelatihan') || p.startsWith('/pelatihan'), { bottom: true, short: 'Pelatihan' }),
        link('fas-riwayat', 'Riwayat Tugas', 'history', '/fasilitator/riwayat', p.startsWith('/fasilitator/riwayat') || p.startsWith('/fasilitator/bap')),
      ],
    },
    {
      label: 'Akun',
      icon: 'user',
      items: [
        link('fas-rekening', 'Honor & Rekening', 'money', '/fasilitator/rekening', p.startsWith('/fasilitator/rekening')),
        link('fas-kembali', 'Kembali ke Menu Guru', 'back', '/', false),
      ],
    },
  ];
}

/**
 * Menu Pengelola Wisata. Tempat wisata tidak menilai dan tidak memberi badge,
 * jadi tidak ada menu penilaian. "Kunjungan" adalah satu-satunya daftar
 * pemesanan (tidak ada lagi menu Tiket terpisah yang isinya sama).
 * asLinks: dipakai di luar /pengelola-wisata (mis. Toko).
 */
export function venueGroups({ isOwner = false, asLinks = false, requests = 0 } = {}) {
  const tab = (key, label, icon, extra = {}) => (asLinks
    ? { key, label, icon, href: `/pengelola-wisata?tab=${key}`, active: false, ...extra }
    : { key, label, icon, ...extra });
  const { p } = here();
  const groups = [
    {
      label: '',
      items: [
        tab('dashboard', 'Ringkasan', 'chart', { bottom: true }),
        tab('requests', 'Permintaan', 'letter', { bottom: true, ...(requests ? { badge: requests } : {}) }),
      ],
    },
    {
      label: 'Hari kunjungan',
      icon: 'calendar',
      items: [
        { key: 'scan', label: 'Scan Tiket', icon: 'scan', href: '/scan', active: p.startsWith('/scan'), bottom: true, short: 'Scan' },
        tab('bookings', 'Kunjungan', 'calendar', { bottom: true }),
      ],
    },
    {
      label: 'Laporan',
      icon: 'report',
      items: [
        tab('reports', 'Laporan Kunjungan', 'report'),
        isOwner ? tab('payouts', 'Uang & Setoran', 'money') : null,
      ].filter(Boolean),
    },
    {
      label: 'Wisata saya',
      icon: 'map',
      items: [
        isOwner ? tab('venueProfile', 'Profil Wisata', 'map') : null,
        tab('profile', 'Akun & Sandi', 'settings'),
      ].filter(Boolean),
    },
    { label: '', items: [{ key: 'toko', label: 'Toko Kidversa', icon: 'store', href: '/toko', active: p.startsWith('/toko') }] },
  ];
  return groups.filter((g) => g.items.length);
}

/** Menu Orang Tua untuk halaman di luar /orang-tua (mis. Toko). */
export function parentLinkGroups() {
  const { p } = here();
  return [
    { label: '', items: [{ key: 'laporan', label: 'Ringkasan Anak', icon: 'chart', href: '/orang-tua#laporan', active: false }] },
    {
      label: 'Kegiatan anak',
      icon: 'star',
      items: [
        { key: 'eduventure-journey', label: 'Eduventure Journey', icon: 'book', href: '/orang-tua#eduventure-journey', active: false },
        { key: 'school-visit', label: 'School Visit', icon: 'star', href: '/orang-tua#school-visit', active: false },
        { key: 'kegiatan', label: 'Kegiatan', icon: 'bus', href: '/orang-tua#kegiatan', active: false },
        { key: 'surat-izin', label: 'Surat Izin Petualang', icon: 'letter', href: '/orang-tua#surat-izin', active: false },
      ],
    },
    {
      label: 'Belanja',
      icon: 'store',
      items: [
        { key: 'pesanan', label: 'Pesanan Saya', icon: 'history', href: '/orang-tua#pesanan', active: false },
        { key: 'toko', label: 'Toko Kidversa', icon: 'store', href: '/toko', active: p.startsWith('/toko') },
      ],
    },
    { label: 'Akun', items: [{ key: 'akun', label: 'Akun & Anak', icon: 'user', href: '/orang-tua#akun', active: false }] },
  ];
}
