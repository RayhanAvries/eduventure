# DESIGN.md — Nino & Nina Eduventure

Panduan tunggal (Single Source of Truth) untuk tampilan. Kalau kode berbeda dengan dokumen ini, dokumen ini yang diikuti. Mau mengubah gaya? Ubah dokumen ini dulu, baru kodenya.

---

## 1. Konsep: Ramah, Jelas, Menyenangkan

Dipakai oleh orang berumur **4 sampai 60 tahun**: anak, orang tua, guru, fasilitator, dan pengelola wisata, kebanyakan lewat HP.

> **Besar, jelas, tidak kaku, dan ringan.**

### Lima prinsip

1. **Sekali lihat langsung paham.** Satu layar punya satu tujuan dan satu tombol utama.
2. **Besar lebih baik.** Huruf, tombol, dan jarak dibuat lega.
3. **Lembut.** Sudut membulat, bentuk pil, warna hangat. Tidak ada sudut tajam.
4. **Kata dan gambar berpasangan.** Ikon tidak berdiri sendiri; selalu ada tulisannya.
5. **Ringan di HP murah.** Tanpa pustaka animasi, tanpa efek berat.

### Untuk anak usia 4–7 tahun

Anak kecil belum lancar membaca, jadi layar yang dilihat anak (Eduventure Journey Digital, badge, photobooth) mengandalkan gambar, warna badge, foto, dan sasaran sentuh sangat besar (minimal 64px). Urusan yang perlu membaca (pesan, bayar, isi data) dikerjakan orang dewasa.

### Suara tulisan

- Kalimat pendek, kata sehari-hari, hangat.
- Tombol memakai kata kerja: "Pesan tiket", "Beri badge".
- Hindari singkatan dan istilah teknis.
- Sebutan umum pengguna: "User".
- Tanpa emoji.
- Tiap peran hanya melihat menu miliknya.

---

## 2. Huruf

Satu keluarga saja: **Montserrat** (tanpa kaki, ketebalan 400 sampai 800), dipilih pemilik produk. Huruf besar dan terbuka sehingga mudah dibaca orang tua. Cadangan bila gagal dimuat: Segoe UI, lalu Arial.

```html
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
```

Token: `--font-text` di `src/styles/design.css`. Montserrat lebar, terutama pada ketebalan 800, jadi cek judul panjang di layar 320px.

| Dipakai untuk | Ukuran | Tebal | Line-height |
|---|---|---|---|
| Judul besar halaman muka | `clamp(2.25rem, 6vw, 4rem)` | 800 | 1.1 |
| Judul halaman | `clamp(1.625rem, 4vw, 2.25rem)` | 800 | 1.2 |
| Judul bagian | `1.375rem` | 800 | 1.3 |
| Isi | `0.9375rem` (15px) | 400 / 600 | 1.55 |
| Tombol | 15px (kecil 14px) | 800 | 1.3 |
| Menu sidebar | 14px | 600 | 1.3 |
| Keterangan kecil | 13-14px | 600 | 1.5 |
| Paling kecil | 12px | 700 | 1.4 |

- Ukuran huruf umum, tidak dibesarkan, supaya tata letak tidak saling tindih. Teks tidak di bawah 12px.
- Ukuran dasar diatur di `src/styles/readable.css`, dimuat setelah design.css.
- Label menu, sel tabel, dan tombol tetap satu baris. Label menu harus muat di sidebar 280px; kalau tidak, pendekkan labelnya. Tabel yang lebih lebar dari layar digeser ke samping.
- Input minimal 16px agar HP tidak memperbesar layar sendiri.
- Panjang baris maksimal 68 karakter.
- Rata kiri; huruf kapital semua hanya untuk label pendek.

---

## 3. Warna

Latar hangat, teks gelap, **ungu Nino & Nina** sebagai warna utama, dan **kuning matahari** sebagai sapaan kecil.

| Token | Hex | Peran |
|---|---|---|
| `--paper` | `#FBF8F4` | Latar halaman |
| `--surface` | `#FFFFFF` | Kartu, formulir, dialog |
| `--ink` | `#221A2B` | Teks utama |
| `--ink-3` | `#5C5366` | Keterangan |
| `--purple` | `#55207A` | Tombol utama, menu aktif, tautan |
| `--purple-strong` | `#3B1456` | Tepi bawah tombol |
| `--purple-soft` | `#F3EBFA` | Latar pilihan |
| `--purple-line` | `#E0D2EE` | Garis dan tepi kontrol |
| `--sun` | `#F6C453` | Fokus, sorotan peran, hadiah |
| `--ok` | `#1F6B45` | Berhasil |
| `--warn` | `#855300` | Menunggu |
| `--danger` | `#A32A1D` | Gagal, hapus |

- Kuning tidak dipakai untuk teks di latar terang.
- Status selalu disertai kata, tidak hanya warna.
- **Dilarang:** gradasi ungu-biru, neon, glow, glassmorphism, dan gumpalan warna kabur.

---

## 4. Komponen

### Bentuk

| Bagian | Radius |
|---|---|
| Tombol, menu, chip | Pil (`999px`) |
| Input | `14px` |
| Kartu, dialog | `18px` |

Garis 1–2px berwarna lembut. Bayangan sangat tipis (`--shadow`), kecuali dialog dan menu melayang (`--shadow-float`).

### Tombol

- Tinggi minimal **48px** (44px untuk tombol kecil).
- Tombol punya "tepi bawah" 3px yang turun saat ditekan, sehingga terasa bisa dipencet.
- Utama: isi ungu. Satu per layar.
- Kedua: putih bertepi ungu muda.
- Bahaya: bertepi merah, selalu minta konfirmasi.

### Formulir

- Label tebal di atas input, selalu terlihat.
- Satu kolom di HP.
- Pesan salah ditulis di dekat input, lengkap dengan cara memperbaikinya.

### Menu

- Tiap menu berbentuk pil setinggi minimal 44px, ikon 20px dan tulisan 14px, selalu satu baris.
- Pilihan di dalam satu halaman (misalnya saringan status Tiket) dijadikan sub menu di sidebar, bukan deretan tab di halaman. Sub menu muncul di bawah induknya saat induk dibuka, dengan garis tipis di kiri. Sub menu aktif berwarna ungu penuh; induknya cukup ungu muda.
- Menu sorotan (Fasilitator) ada paling atas, dan tampil sebagai tombol melayang kanan bawah saat sidebar tertutup atau diciutkan.
- Menu aktif: isi ungu penuh agar langsung terlihat, juga saat sidebar diciutkan jadi ikon.
- Peran tambahan (Fasilitator): latar kuning muda dengan garis kuning.
- Kerangka sidebar ada di `src/styles/shell.css`; tampilan akhirnya hanya di `src/styles/sidebar.css` (dimuat paling akhir).

Urutan sidebar untuk semua peran:

1. Beranda di paling atas, tanpa judul kelompok.
2. Pekerjaan harian peran itu.
3. Kunjungan dan Eduventure.
4. Layanan (paket, toko).
5. Peran lain (Fasilitator), lalu Akun di paling bawah.

Judul kelompok ditulis biasa (bukan huruf kapital semua), 13px, abu-abu. Maksimal 4 menu per kelompok bila bisa.

Di HP: bilah atas berisi tombol "Menu" (ikon dan tulisan), lalu judul halaman. Laci menu tertutup dengan Esc, ketuk latar, atau tombol tutup, lalu fokus kembali ke tombol Menu.

### Tata letak

- Di HP satu kolom, tanpa geser ke samping, tepi layar 16–20px.
- Daftar panjang ditampilkan berbaris, satu hal per baris.
- Hindari tiga kartu kembar berjejer yang isinya hanya hiasan.

### Ikon dan gambar

- Ikon garis, seragam, selalu ditemani tulisan.
- Hindari ikon bertumpuk dalam lingkaran berwarna hanya sebagai hiasan.
- Utamakan foto kegiatan asli.
- `loading="lazy"`, satu foto maksimal 200 KB.

### Kosong, memuat, gagal

- Kosong: satu kalimat dan satu tombol.
- Memuat: tanda memuat sederhana.
- Gagal: jelaskan dan beri tombol coba lagi. Tidak boleh layar putih.

---

## 5. Gerak dan Interaksi

Gerak hanya sebagai tanda "tombol ini merespons".

```css
transition:
  background-color 0.25s cubic-bezier(0.25, 1, 0.5, 1),
  box-shadow 0.12s cubic-bezier(0.25, 1, 0.5, 1),
  transform 0.12s cubic-bezier(0.25, 1, 0.5, 1);
```

- CSS murni. Tanpa Framer Motion, GSAP, atau Lottie.
- Jangan `transition: all`.
- Pindah halaman seketika; isi tidak boleh disembunyikan menunggu animasi.
- Hormati `prefers-reduced-motion`.

---

## 6. Keterjangkauan untuk Semua Umur

- Kontras teks minimal 4.5:1.
- Sasaran sentuh minimal 48 × 48px (64px untuk layar anak), berjarak minimal 8px.
- Fokus keyboard terlihat (garis kuning 3px).
- Tetap rapi di lebar 360px dan saat teks diperbesar.

---

## 7. Penerapan di Kode

- Token dan komponen dasar: `School_Monitoring_Frontend/src/styles/design.css`.
- Aturan khusus HP: `src/styles/mobile.css`, diimpor paling akhir di `src/main.jsx`.
- Pakai token, jangan menulis warna hex baru di komponen.

### Belum tersentuh

Aplikasi photobooth (`photobooth v2`) punya gaya sendiri dan belum mengikuti dokumen ini.

---

## 8. Daftar Periksa

- [ ] Tujuan layar jelas dalam sekali lihat.
- [ ] Hanya satu tombol utama.
- [ ] Semua tombol minimal 48px dan berbentuk lembut.
- [ ] Ikon ditemani tulisan.
- [ ] Tidak ada teks di bawah 12px, dan label menu tidak terpotong.
- [ ] Nyaman di layar 360px, tanpa geser ke samping.
- [ ] Ada kondisi kosong, memuat, dan gagal.
- [ ] `npx vite build` lolos.
