# Proses Bisnis Nino & Nina Eduventure

Dokumen ini menjelaskan proses bisnis lengkap Nino & Nina Eduventure, dari
User mendaftarkan wisata sampai laporan kunjungan diterima. Prosesnya berlaku
untuk **semua tema wisata**, tidak hanya siaga bencana.

Semua pihak yang memakai sistem disebut **User**. Supaya jelas siapa
mengerjakan apa, User dibedakan menurut perannya:

| Peran | Siapa | Tempat kerja di sistem |
|---|---|---|
| User Mitra | pengelola wisata swasta, instansi pemerintah (BPBD, dinas, museum) | Portal Pengelola Wisata `/mitra` |
| User Sekolah | guru, kepala sekolah | Portal Nino & Nina `/` |
| User Fasilitator | fasilitator lapangan (dari mitra atau dari Kidversa) | akun fasilitator di `/mitra` |
| User Orang Tua | orang tua / wali anak | tautan persetujuan dan kode akses orang tua |
| Kidversa | superadmin, tim kurasi, tim fasilitator bersertifikat | `/admin` |
| Sistem | otomatisasi: surat, SIP, badge, Lembar Jejak, laporan | berjalan sendiri |

---

## 1. Tema petualangan

Format tetap sama untuk semua tema: **90 menit, 3 pos, 3 badge, metode
4-Stage Learning Cycle**. Yang berubah hanya isi misinya. User Mitra memilih
tema utama wisatanya, lalu menamai misi dan badge sendiri.

| Tema | Cocok untuk | Contoh 3 badge (Pos 1 / Pos 2 / Pos 3) |
|---|---|---|
| Siaga Bencana | BPBD, damkar, taman edukasi bencana | Agen Waspada / Agen Cerdas Siaga / Agen Pahlawan Tangguh |
| Sains & Teknologi | taman sains, planetarium, science center | Pengamat Cilik / Perakit Cerdas / Ilmuwan Cilik |
| Alam & Pertanian | kebun edukasi, peternakan, agrowisata | Sahabat Benih / Penjaga Kebun / Petani Cilik |
| Budaya & Sejarah | museum, cagar budaya, sanggar | Penjelajah Waktu / Pencerita Budaya / Penjaga Warisan |
| Lingkungan & Daur Ulang | bank sampah, taman kota, konservasi | Pemilah Sampah / Kreator Daur Ulang / Pahlawan Bumi |
| Satwa & Konservasi | kebun binatang, penangkaran, akuarium | Pengamat Satwa / Sahabat Satwa / Penjaga Habitat |
| Kesehatan & Gizi | puskesmas, dapur edukasi, PMI | Pejuang Bersih / Koki Sehat / Penolong Cilik |
| Keselamatan Lalu Lintas | taman lalu lintas, kepolisian, dishub | Pejalan Tertib / Pembaca Rambu / Pelopor Tertib |
| Profesi & Karakter | wahana profesi, kantor dinas, pabrik | Pengamat Profesi / Pencoba Profesi / Pemimpin Cilik |

Isi tiap pos mengikuti 4-Stage Learning Cycle:

| Pos | Stage | Durasi | Isi (berlaku untuk semua tema) |
|---|---|---|---|
| Pos 1 | Experience | 25 menit | cerita/dongeng tema dengan alat peraga |
| Pos 2 | Engage | 30 menit | Interactive Digital Storytelling (IDS) Nino & Nina sesuai tema |
| Pos 3 | Conceptualize & Apply | 25 menit | materi konsep dasar + praktik langsung |
| Penutupan | - | 10 menit | apresiasi dan validasi tiga misi |

---

## 2. Opsi kemitraan

| | Opsi A: Kolaborasi Instansi | Opsi B: Wisata Mandiri | Opsi C: Layanan Penuh |
|---|---|---|---|
| Lokasi | User Mitra | User Mitra | User Mitra |
| Aplikasi, SIP, badge, laporan | Kidversa | Kidversa | Kidversa |
| Administrasi & jadwal | Kidversa membantu | User Mitra | Kidversa |
| Fasilitator | dari User Mitra | dari User Mitra | fasilitator bersertifikat Kidversa |
| Materi pos | paket tema Kidversa | paket tema Kidversa atau buatan sendiri | paket tema Kidversa |
| Model pendapatan (usulan) | biaya sistem per kunjungan | langganan software + biaya tiket digital per anak | bagi hasil per tiket |

User Mitra boleh pindah opsi kapan saja untuk jadwal berikutnya. Jadwal yang
sudah disetujui tetap memakai opsi lama.

---

## 3. Alur lengkap (8 tahap)

### Tahap 1 - Pendaftaran & onboarding User Mitra

1. User Mitra mendaftar di `/mitra`: data pengelola, lokasi, kontak.
2. User Mitra memilih **tema utama** dan **opsi kemitraan** (A/B/C).
3. Kidversa memverifikasi: kelengkapan data, kelayakan dan keamanan lokasi,
   kapasitas. Hasil: **disetujui** / **perlu dilengkapi** / **ditolak**.
4. User Mitra dan Kidversa menyetujui perjanjian kerja sama digital.

### Tahap 2 - Penyiapan wisata (katalog)

1. User Mitra mengisi profil wisata, foto, alamat, peta.
2. User Mitra menyusun **3 pos** (nama misi + nama badge) sesuai tema.
3. User Mitra membuat **paket** (harga, durasi, pos yang termasuk) dan
   **jenis tiket** (anak, pendamping).
4. User Mitra membuka **jadwal sesi** dan **kuota** per sesi.
5. Fasilitator:
   - Opsi A dan B: User Mitra membuat akun fasilitator; fasilitator
     mengikuti modul pelatihan tema di sistem.
   - Opsi C: Kidversa menugaskan fasilitator bersertifikat untuk tiap sesi.
6. Wisata **tayang** di katalog setelah pemeriksaan akhir Kidversa.

### Tahap 3 - Pemesanan oleh User Sekolah

1. Guru mencari wisata (filter: tema, kota, usia anak, tanggal).
2. Guru memilih paket, jadwal, dan peserta per kelas.
3. Sistem membuat **surat permohonan** otomatis dengan tanda tangan kepala
   sekolah dari profil.
4. Pengajuan terkirim, status `PENDING`. User Mitra mendapat notifikasi.

### Tahap 4 - Konfirmasi & pembayaran

1. User Mitra meninjau: **setujui** / **minta perbaikan** / **tolak**.
2. Bila disetujui, sistem menerbitkan tagihan sesuai paket dan opsi.
3. Sekolah membayar (lunas atau uang muka, sesuai aturan User Mitra).
4. Setelah pembayaran diterima, jadwal **terkunci** dan kuota terpotong.

### Tahap 5 - Persetujuan orang tua & SIP

1. Sistem mengirim tautan persetujuan ke orang tua tiap anak.
2. Orang tua menyetujui dan mengisi data penting: alergi, kondisi kesehatan,
   kontak darurat.
3. Setelah sekolah dan orang tua setuju, sistem menerbitkan **SIP (Surat Izin
   Petualang Digital)** per anak, lengkap dengan kode QR.
4. Anak tanpa persetujuan orang tua tidak mendapat SIP dan tidak ikut kegiatan.

### Tahap 6 - Persiapan hari H

1. H-3: pengingat ke guru, orang tua, dan fasilitator.
2. Fasilitator melihat daftar peserta, catatan kesehatan, dan susunan pos.
3. User Mitra memastikan lokasi, alat peraga, dan perangkat IDS siap.
4. Bila ada gangguan (cuaca buruk, kondisi darurat), User Mitra bisa
   **menjadwalkan ulang** dari sistem (lihat bagian 4).

### Tahap 7 - Pelaksanaan petualangan (90 menit)

1. **Check-in**: fasilitator memindai QR SIP. Kehadiran tercatat otomatis.
2. Rombongan dibagi ke 3 pos secara bergilir.
3. Tiap pos selesai, fasilitator memvalidasi misi, sistem membuka badge.
4. **Penutupan**: apresiasi dan validasi tiga misi.
5. Kejadian penting (anak sakit, cedera ringan) dicatat di sistem.

### Tahap 8 - Pelaporan & penutupan transaksi

1. Sistem menerbitkan **Lembar Jejak Petualang Digital** per anak untuk
   sekolah dan orang tua.
2. Dashboard User Mitra menerima rekap kunjungan, kehadiran, capaian badge,
   dan analitik operasional (okupansi, tema terlaris, pendapatan).
3. Sekolah dan orang tua mengisi survei kepuasan singkat.
4. Sistem menghitung pembagian pendapatan sesuai opsi kemitraan, lalu
   Kidversa mencairkan bagian User Mitra.
5. Sekolah dapat langsung memesan kunjungan berikutnya dengan tema lain.

---

## 4. Kondisi khusus

| Kondisi | Penanganan |
|---|---|
| Pengajuan perlu perbaikan | guru memakai "Perbaiki & Ajukan Ulang"; pengajuan lama tetap tersimpan |
| Pengajuan ditolak | kuota tidak terpotong; guru dapat memilih jadwal atau wisata lain |
| Sekolah membatalkan | mengikuti aturan pembatalan paket (batas hari dan persentase pengembalian) |
| User Mitra menjadwalkan ulang (cuaca, darurat) | sekolah memilih jadwal baru tanpa biaya tambahan |
| Anak tidak hadir | SIP berstatus tidak hadir; tidak ada badge dan Lembar Jejak |
| Misi tidak selesai | badge pos itu berstatus "tertunda"; Lembar Jejak mencatat misi yang selesai saja |
| Fasilitator berhalangan | Opsi A/B: User Mitra mengganti dari daftar fasilitatornya; Opsi C: Kidversa menugaskan pengganti |
| Insiden | dicatat fasilitator, pemberitahuan otomatis ke guru dan orang tua |

---

## 5. Status data utama

| Data | Urutan status |
|---|---|
| Wisata (mitra) | `DRAFT` -> `REVIEW` -> `ACTIVE` (atau `SUSPENDED`) |
| Pengajuan kunjungan | `PENDING` -> `APPROVED` / `REVISION_REQUIRED` / `REJECTED` -> `PAID` -> `CHECKED_IN` -> `COMPLETED` (atau `CANCELLED`) |
| SIP per anak | `WAITING_CONSENT` -> `ISSUED` -> `CHECKED_IN` -> `COMPLETED` / `ABSENT` |
| Badge per anak | `LOCKED` -> `UNLOCKED` (atau `PENDING`) |

Catatan untuk pengembangan: kode saat ini sudah memiliki status pengajuan
`PENDING`, `APPROVED`, `REVISION_REQUIRED`, `REJECTED`, `CANCELLED`, dan
`FAILED`. Status pembayaran, status SIP per anak, dan status badge di atas
adalah rancangan dan belum semuanya ada di kode. Data wisata contoh di kode
juga memakai **4 misi** (satu per stage), sedangkan dokumen ini memakai
**3 pos** (Conceptualize & Apply digabung di Pos 3).

---

## 6. Manfaat untuk User

- **Jadwal tertib**: kuota dan sesi terkunci otomatis, tidak ada jadwal bentrok.
- **Bebas beban administrasi**: surat, SIP, persetujuan orang tua, dan Lembar
  Jejak dibuat sistem.
- **Kebebasan penuh bagi pengelola wisata**: memilih tema, opsi kemitraan,
  harga, jadwal, dan fasilitator sendiri.
- **Capaian terukur**: badge dan Lembar Jejak menunjukkan apa yang dipelajari anak.
