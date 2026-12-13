/**
 * seed-eduventure-wisata.js - wisata contoh untuk Lembar Eduventure Journey.
 *
 * HANYA MENAMBAH data (tidak menghapus apa pun). Wisata yang namanya sudah
 * ada dilewati, jadi aman dijalankan ulang. Setiap wisata contoh mendapat:
 *   - 4 misi dengan badge berbeda (satu per stage)
 *   - jenis tiket Anak & Dewasa
 *   - 3 program (paket): dua program sebagian misi + satu Program Lengkap,
 *     masing-masing dengan warna cap, badge program, dan aturan SIP sendiri
 *   - jadwal sesi 21 hari ke depan (09.00 & 13.00)
 *
 * Akun pemilik wisata contoh (hanya untuk uji lokal):
 *   email    : lihat DEMO_VENUES[].email
 *   password : DEMO_PASSWORD di bawah
 *
 * Jalankan: node scripts/seed-eduventure-wisata.js
 */

const { getDatabase, closeDatabase } = require('../src/models/database');
const venueModel = require('../src/models/venue.model');
const ticketModel = require('../src/models/ticket.model');

const DEMO_PASSWORD = 'eduventure-demo-2026';

const DEMO_VENUES = [
  {
    venueName: 'Taman Sains Cilik',
    kind: 'Eduwisata Sains',
    city: 'Kota Bandung',
    province: 'Jawa Barat',
    address: 'Jl. Contoh Sains No. 1, Bandung',
    lat: -6.9025, lng: 107.6186,
    email: 'demo.tamansains@kidversa.local',
    ownerName: 'Pengelola Taman Sains',
    description: 'Laboratorium bermain: listrik, cahaya, dan magnet untuk anak.',
    missions: [
      ['Mengamati Cahaya', 'Pengamat Cahaya', '#F59E0B'],
      ['Merangkai Listrik', 'Perakit Listrik', '#1D4ED8'],
      ['Menguji Magnet', 'Penjinak Magnet', '#BE185D'],
      ['Eksperimen Mandiri', 'Ilmuwan Cilik', '#15803D'],
    ],
    programs: [
      { code: 'PRG-CAHAYA', name: 'Program Cahaya & Warna', missions: [0, 1], color: '#B45309', badge: 'Sahabat Cahaya' },
      { code: 'PRG-MAGNET', name: 'Program Magnet Ajaib', missions: [2, 3], color: '#BE185D', badge: 'Master Magnet' },
      { code: 'PRG-LENGKAP', name: 'Program Lengkap Ilmuwan Cilik', missions: [], color: '#5B2A86', badge: 'Ilmuwan Cilik Sejati' },
    ],
  },
  {
    venueName: 'Kebun Edukasi Lembang',
    kind: 'Eduwisata Alam',
    city: 'Kabupaten Bandung Barat',
    province: 'Jawa Barat',
    address: 'Jl. Contoh Kebun No. 8, Lembang',
    lat: -6.8117, lng: 107.6175,
    email: 'demo.kebunlembang@kidversa.local',
    ownerName: 'Pengelola Kebun Edukasi',
    description: 'Belajar menanam, memberi makan hewan, dan memetik sayur.',
    missions: [
      ['Mengenal Benih', 'Penjaga Benih', '#15803D'],
      ['Merawat Hewan', 'Sahabat Hewan', '#C2410C'],
      ['Menanam Bibit', 'Petani Muda', '#0F766E'],
      ['Panen & Berbagi', 'Pahlawan Panen', '#7C3AED'],
    ],
    programs: [
      { code: 'PRG-TANAM', name: 'Program Petani Muda', missions: [0, 2], color: '#15803D', badge: 'Petani Muda' },
      { code: 'PRG-HEWAN', name: 'Program Sahabat Hewan', missions: [1, 3], color: '#C2410C', badge: 'Sahabat Satwa' },
      { code: 'PRG-LENGKAP', name: 'Program Lengkap Kebun', missions: [], color: '#5B2A86', badge: 'Penjelajah Kebun' },
    ],
  },
  {
    venueName: 'Museum Mini Bumi dan Antariksa',
    kind: 'Museum Edukasi',
    city: 'Kota Bandung',
    province: 'Jawa Barat',
    address: 'Jl. Contoh Antariksa No. 3, Bandung',
    lat: -6.9147, lng: 107.6098,
    email: 'demo.museumantariksa@kidversa.local',
    ownerName: 'Pengelola Museum Mini',
    description: 'Jelajah batuan, gunung api, dan tata surya lewat diorama interaktif.',
    missions: [
      ['Mengenal Batuan', 'Pemburu Batuan', '#B45309'],
      ['Simulasi Gunung Api', 'Penjaga Gunung', '#BE185D'],
      ['Peta Tata Surya', 'Navigator Antariksa', '#1D4ED8'],
      ['Misi Astronot', 'Astronot Cilik', '#5B2A86'],
    ],
    programs: [
      { code: 'PRG-BUMI', name: 'Program Bumi Kita', missions: [0, 1], color: '#B45309', badge: 'Penjelajah Bumi' },
      { code: 'PRG-ANTARIKSA', name: 'Program Antariksa', missions: [2, 3], color: '#1D4ED8', badge: 'Kadet Antariksa' },
      { code: 'PRG-LENGKAP', name: 'Program Lengkap Bumi & Antariksa', missions: [], color: '#5B2A86', badge: 'Penjelajah Semesta' },
    ],
  },
];

const RULES = [
  'Datang 15 menit sebelum sesi dan tunjukkan e-tiket.',
  'Ikuti arahan fasilitator di setiap pos misi.',
  'Selesaikan misi untuk mendapat badge di Lembar Eduventure.',
  'Jaga keselamatan, kebersihan, dan saling membantu.',
];

function isoDay(offset) {
  const d = new Date(`${venueModel.todayJakarta()}T00:00:00`);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function main() {
  const db = getDatabase();
  let added = 0;
  DEMO_VENUES.forEach((v) => {
    const exists = db.prepare('SELECT id FROM portal_venues WHERE name = ?').get(v.venueName);
    if (exists) {
      console.log(`Lewati (sudah ada): ${v.venueName}`);
      return;
    }
    const created = venueModel.createVenueWithOwner({
      venueName: v.venueName,
      kind: v.kind,
      city: v.city,
      province: v.province,
      address: v.address,
      description: v.description,
      whatsapp: '081200000000',
      email: v.email,
      password: DEMO_PASSWORD,
      ownerName: v.ownerName,
      phone: '081200000000',
    });
    const venueId = created && (created.venue ? created.venue.id : created.id);
    const venue = db.prepare('SELECT * FROM portal_venues WHERE id = ?').get(venueId)
      || db.prepare('SELECT * FROM portal_venues WHERE name = ?').get(v.venueName);
    const ts = new Date().toISOString();
    // Rekening contoh (bukan rekening sungguhan) agar tiket berbayar bisa diuji.
    db.prepare(`UPDATE portal_venues SET latitude = ?, longitude = ?, has_photobooth = 1,
      bank_name = 'Bank Contoh', bank_account_number = '0000000000', bank_account_holder = ?, updated_at = ? WHERE id = ?`)
      .run(v.lat, v.lng, `${v.venueName} (contoh)`, ts, venue.id);

    // Misi bawaan (satu per stage) -> nama & badge khas wisata ini.
    const missions = db.prepare("SELECT id FROM portal_raport_indicators WHERE venue_id = ? ORDER BY sort_order, id").all(venue.id);
    missions.forEach((m, i) => {
      const def = v.missions[i];
      if (!def) return;
      db.prepare('UPDATE portal_raport_indicators SET name = ?, badge_name = ?, badge_color = ?, category = ?, updated_at = ? WHERE id = ?')
        .run(def[0], def[1], def[2], v.kind, ts, m.id);
    });
    const missionIds = missions.map((m) => m.id);

    const anak = ticketModel.createType(venue.id, { name: 'Anak', price: 35000, description: 'Usia 3-12 tahun', sortOrder: 1 });
    const dewasa = ticketModel.createType(venue.id, { name: 'Dewasa', price: 25000, description: 'Pendamping', sortOrder: 2 });

    // Paket bawaan dihapus agar program contoh rapi (paket ini baru dibuat di atas).
    db.prepare("DELETE FROM portal_venue_packages WHERE venue_id = ? AND code = 'PKT-UMUM'").run(venue.id);
    const programIds = v.programs.map((p, i) => {
      const full = !p.missions.length;
      const pkg = venueModel.createPackage(venue.id, {
        code: p.code,
        name: p.name,
        description: full
          ? 'Semua misi wisata. Halaman wisata di Lembar Eduventure terisi penuh.'
          : 'Program tematik dengan misi pilihan.',
        durationMinutes: full ? 180 : 90,
        price: full ? 60000 : 40000,
        status: 'active',
        audience: 'semua',
        minLeadDays: 0,
        posts: (full ? missionIds.map((_, k) => k) : p.missions).map((k, n) => ({ code: `POS-${String(n + 1).padStart(2, '0')}`, title: v.missions[k][0] })),
        ticketItems: [
          { ticketTypeId: anak.id, qty: 1, price: full ? 55000 : 30000 },
          { ticketTypeId: dewasa.id, qty: 1, price: full ? 20000 : 20000 },
        ],
        benefits: [{ title: 'Surat Izin Petualangan digital', description: 'Untuk setiap peserta' }],
        missionIds: full ? [] : p.missions.map((k) => missionIds[k]).filter(Boolean),
        stampColor: p.color,
        badgeName: p.badge,
        badgeColor: p.color,
        sipRules: RULES,
      });
      return { id: pkg.id, i };
    });

    for (let day = 1; day <= 21; day += 1) {
      const date = isoDay(day);
      venueModel.createSession(venue.id, { title: 'Sesi Pagi', visitDate: date, startTime: '09:00', endTime: '11:00', quota: 40, audience: 'semua' });
      // Sesi siang khusus Program Lengkap (tiket satuan pun ikut program ini).
      venueModel.createSession(venue.id, {
        title: 'Sesi Siang Program Lengkap', visitDate: date, startTime: '13:00', endTime: '16:00', quota: 30, audience: 'semua',
        packageId: programIds[programIds.length - 1].id,
      });
    }
    added += 1;
    console.log(`Ditambahkan: ${v.venueName} (${venue.code}) - ${v.programs.length} program, ${missionIds.length} misi.`);
  });
  console.log(added ? `${added} wisata contoh ditambahkan.` : 'Tidak ada wisata baru.');
  closeDatabase();
}

main();
