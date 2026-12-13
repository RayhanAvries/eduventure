# Nino Nina Eduventure

Portal Kidversa untuk sekolah, orang tua, pengelola wisata, fasilitator, dan admin.
Tugas Akhir D3 Sistem Informasi, Telkom University.

```text
eduventure/
├── School_Monitoring_Backend/    API + database (Express, SQLite, port 3100)
├── School_Monitoring_Frontend/   Antarmuka (React + Vite, port 5173)
├── photobooth v2/                Photobooth kunjungan (Express, port 3000)
├── docs/                         Proses bisnis, contoh surat, Lembar Jejak
├── DESIGN.md                     Panduan tampilan
└── start.js                      Menjalankan ketiga layanan sekaligus
```

## Fitur

- **Sekolah dan guru**: akun sekolah, kelas, data anak, kode akses orang tua,
  pengajuan kunjungan wisata dengan surat yang ditandatangani kepala sekolah.
- **Kepala sekolah** (`/kepsek`): persetujuan pengajuan dan School Visit.
- **Orang tua**: Surat Izin Petualang, Lembar Jejak, badge per pos, toko.
- **Pengelola wisata** (`/mitra`): profil wisata, paket, jadwal, tiket,
  kunjungan rombongan, misi dan badge, laporan, pencairan dana.
- **Fasilitator** (`/fasilitator`): pelatihan, peta pos, penilaian misi,
  photobooth.
- **School Visit** (`/school-visit`): tim Kidversa datang ke sekolah,
  dengan tagihan dan penjadwalan oleh admin.
- **Admin** (`/admin`): lisensi sekolah, semua akun, fasilitator, School Visit,
  pembayaran, dan modul pelatihan.

## Menjalankan

Prasyarat: Node.js 18 sampai 22 dan npm.

```powershell
cd School_Monitoring_Backend; npm install; cd ..
cd School_Monitoring_Frontend; npm install; cd ..
cd "photobooth v2"; npm install; cd ..
npm start
```

Buka `http://localhost:5173`. Backend di port 3100, photobooth di port 3000.
Ctrl+C mematikan semuanya.

Salin berkas contoh konfigurasi sebelum menjalankan pertama kali:

```powershell
copy School_Monitoring_Backend\.env.example School_Monitoring_Backend\.env
copy School_Monitoring_Frontend\.env.example School_Monitoring_Frontend\.env
```

Database `storage/portal/portal.sqlite` dibuat otomatis saat backend pertama
kali menyala. Untuk membuat satu akun contoh per peran:

```powershell
cd School_Monitoring_Backend
node scripts/seed-role-accounts.js
```

Ollama (`qwen2.5:7b-instruct`) hanya diperlukan untuk fitur bantuan PR orang tua.

## Pengujian

```powershell
cd School_Monitoring_Backend
npm test
```

## Build produksi frontend

```powershell
cd School_Monitoring_Frontend
npx vite build
```
