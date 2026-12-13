/**
 * Modul pelatihan wajib guru pemandu Kidversa.
 * Admin dapat menambah, mengubah, atau menonaktifkan modul melalui /admin.
 */
const DEFAULT_TRAINING_MODULES = [
  {
    code: 'TRN-01',
    title: 'Pengenalan Kidversa School Visit',
    description: 'Alur kunjungan sekolah, peran guru pemandu, dan pengalaman yang diterima anak.',
    durationMinutes: 20,
    orderNum: 1,
    required: true,
    content: `Kidversa School Visit adalah program kunjungan edukasi sekolah ke wisata kesiapsiagaan. Guru pemandu adalah wajah program di lapangan.

Tugas guru pemandu:
1. Menyambut sekolah dengan ramah dan memastikan rombongan sesuai jadwal.
2. Memandu peserta melalui rangkaian pos dan paket yang dipilih.
3. Menjaga keselamatan, ketertiban, dan kenyamanan anak.
4. Mengisi penilaian misi sesuai pengamatan nyata.
5. Membuat E-Raport melalui menu Raport setelah misi selesai.

Alur kunjungan:
Guru mengajukan kunjungan melalui portal sekolah, pengelola wisata menyetujui, guru pemandu menyambut kedatangan, memandu kegiatan, menandai check-in, menilai misi, lalu menyelesaikan kunjungan.

Prinsip layanan:
Ramah anak, tepat waktu, komunikatif dengan guru, dan tidak memberikan penilaian yang tidak didukung pengamatan.`,
  },
  {
    code: 'TRN-02',
    title: 'Keselamatan dan Pendampingan Anak',
    description: 'Prosedur keselamatan, etika, dan cara mendampingi anak selama kunjungan.',
    durationMinutes: 25,
    orderNum: 2,
    required: true,
    content: `Keselamatan adalah prioritas utama.

Sebelum kegiatan:
1. Periksa area, alat, dan jalur evakuasi.
2. Pastikan jumlah peserta sesuai daftar dan cocokkan dengan guru pendamping.
3. Jelaskan aturan singkat dengan bahasa yang ramah anak.

Saat kegiatan:
1. Berada di posisi yang dapat melihat seluruh peserta.
2. Gunakan instruksi singkat, jelas, dan positif.
3. Jangan memaksa anak mencoba aktivitas yang membuatnya takut.
4. Hentikan kegiatan jika ada risiko cuaca, alat, atau kerumunan.
5. Catat kejadian penting dan laporkan kepada pengelola serta guru.

Etika guru pemandu:
1. Menghormati anak, guru, dan sesama petugas.
2. Tidak membagikan foto atau data anak ke media sosial.
3. Tidak memberi hukuman fisik atau kata yang merendahkan.
4. Menjaga komunikasi dengan guru ketika anak membutuhkan perhatian khusus.`,
  },
  {
    code: 'TRN-03',
    title: 'Penilaian Misi dan Raport Digital',
    description: 'Cara mengisi empat misi stage, badge, dan membuat kartu raport digital.',
    durationMinutes: 20,
    orderNum: 3,
    required: true,
    content: `Setiap wisata memiliki misi yang dibuat pengelola. Misi adalah target perilaku yang diamati selama kunjungan.

Langkah penilaian:
1. Buka menu Raport, pilih kunjungan dan anak.
2. Pilih capaian setiap misi: Belum Mampu, Mulai Berkembang, Berkembang Sesuai Harapan, atau Berkembang Sangat Baik.
3. Tulis catatan pengamatan singkat dan konkret.
4. Centang Selesai jika anak benar-benar menuntaskan misi.
5. Simpan penilaian, lalu tekan Buat Kartu Digital.

Prinsip penilaian:
1. Nilailah perilaku yang terlihat, bukan dugaan.
2. Gunakan bahasa apresiatif dan hindari kata merendahkan.
3. Bintang hanya diberikan untuk misi yang benar-benar selesai.
4. Raport kunjungan disusun dari empat misi stage yang dinilai. Periksa catatan sebelum menyimpan.

Kartu digital memuat nama wisata, identitas anak, empat misi stage beserta badge, capaian, catatan, dan bintang untuk misi yang selesai.`,
  },
  {
    code: 'TRN-04',
    title: 'Komunikasi dengan Sekolah dan Orang Tua',
    description: 'Menyampaikan hasil kunjungan dengan bahasa yang mudah dipahami.',
    durationMinutes: 15,
    orderNum: 4,
    required: true,
    content: `Guru pemandu berkomunikasi dengan guru, siswa, dan kadang orang tua.

Saat menyambut:
1. Konfirmasi nama sekolah, jumlah peserta, dan penanggung jawab.
2. Sampaikan jadwal, aturan, dan titik kumpul.
3. Tanyakan kebutuhan khusus peserta.

Saat menutup:
1. Sampaikan ringkasan singkat kegiatan.
2. Ingatkan guru untuk mengunduh E-Raport.
3. Catat masukan guru untuk perbaikan.

Saat berbicara tentang anak:
1. Mulai dari kekuatan dan kemajuan.
2. Sampaikan area latihan sebagai saran, bukan label.
3. Hindari membandingkan anak dengan saudara atau teman.
4. Jaga kerahasiaan data anak.`,
  },
];

module.exports = { DEFAULT_TRAINING_MODULES };
