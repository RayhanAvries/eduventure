/**
 * BehaviorService - Lima dimensi SIKAP & PERILAKU anak.
 *
 * Ini BUKAN instrumen kesiapsiagaan bencana. Ini pengamatan perilaku harian
 * yang diisi guru: tingkah laku, sifat, kebiasaan, dan sikap anak di kelas.
 *
 * Skala inti tetap 0-3 agar sederhana bagi guru:
 *   0 = Belum Berkembang
 *   1 = Mulai Berkembang
 *   2 = Berkembang Sesuai Harapan
 *   3 = Berkembang Sangat Baik
 *
 * Tampilan menyesuaikan jenjang:
 *   PAUD      -> label perkembangan
 *   SD/SMP/SMA -> angka 0-100 + predikat A/B/C/D
 */

const DIMENSIONS = [
  {
    code: 'S1',
    name: 'Kedisiplinan',
    shortName: 'Disiplin',
    icon: 'clock',
    hint: 'Tepat waktu dan taat aturan',
    indicators: ['Tepat waktu', 'Taat aturan', 'Rapi barang'],
  },
  {
    code: 'S2',
    name: 'Kesantunan',
    shortName: 'Santun',
    icon: 'heart-hand',
    hint: 'Sopan kepada guru dan teman',
    indicators: ['Menyapa', 'Terima kasih dan maaf', 'Minta izin'],
  },
  {
    code: 'S3',
    name: 'Keberanian',
    shortName: 'Berani',
    icon: 'spark',
    hint: 'Mau mencoba dan percaya diri',
    indicators: ['Mau mencoba', 'Berani bertanya', 'Tampil di depan'],
  },
  {
    code: 'S4',
    name: 'Kepedulian',
    shortName: 'Peduli',
    icon: 'hands',
    hint: 'Peduli dan berbagi dengan teman',
    indicators: ['Menolong teman', 'Berbagi', 'Menghibur teman'],
  },
  {
    code: 'S5',
    name: 'Tanggung Jawab',
    shortName: 'Tanggung Jawab',
    icon: 'shield',
    hint: 'Menyelesaikan tugas dan mandiri',
    indicators: ['Selesai tugas', 'Bereskan alat', 'Mengakui salah'],
  },
];

/**
 * Pilihan jawaban 0-3. Satu set yang sama untuk semua dimensi agar guru
 * cukup melihat angka dan satu kata kunci — tanpa membaca paragraf panjang.
 */
const SCALE_OPTIONS = [
  { skor: 0, label: 'Belum', note: 'Belum berkembang' },
  { skor: 1, label: 'Mulai', note: 'Mulai berkembang' },
  { skor: 2, label: 'Sesuai', note: 'Sesuai harapan' },
  { skor: 3, label: 'Baik', note: 'Sangat baik' },
];

// Setiap dimensi memakai set pilihan yang sama (0-3).
for (const dimension of DIMENSIONS) {
  dimension.options = SCALE_OPTIONS.map((option) => ({ ...option }));
}

const DIMENSION_BY_CODE = DIMENSIONS.reduce((acc, dim) => {
  acc[dim.code] = dim;
  return acc;
}, {});

const PAUD_LABELS = [
  'Belum Berkembang',
  'Mulai Berkembang',
  'Berkembang Sesuai Harapan',
  'Berkembang Sangat Baik',
];

const PREDICATES = [
  { min: 85, grade: 'A', label: 'Sangat Baik' },
  { min: 70, grade: 'B', label: 'Baik' },
  { min: 55, grade: 'C', label: 'Cukup' },
  { min: 0, grade: 'D', label: 'Perlu Bimbingan' },
];

const JENJANG_NARRATIVE = {
  PAUD: {
    tone: 'hangat, sederhana, penuh apresiasi, kalimat pendek',
    focus: 'kebiasaan baik, keberanian mencoba, dan kepedulian kepada teman',
  },
  SD: {
    tone: 'ramah dan membangun, kalimat sederhana namun informatif',
    focus: 'kedisiplinan, kesantunan, dan kemandirian sehari-hari',
  },
  SMP: {
    tone: 'lugas, apresiatif, mendorong refleksi diri',
    focus: 'tanggung jawab, kepercayaan diri, dan kerja sama',
  },
  SMA: {
    tone: 'profesional dan analitis, mendorong kepemimpinan',
    focus: 'kemandirian, integritas, dan kepedulian sosial',
  },
};

function normalizeJenjang(value) {
  const text = String(value || '').toLowerCase();
  if (/paud|tk|kb/.test(text)) return 'PAUD';
  if (/smp|mts/.test(text)) return 'SMP';
  if (/sma|smk|ma\b/.test(text)) return 'SMA';
  return 'SD';
}

function clampScore(value) {
  const number = parseInt(value, 10);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(3, number));
}

function toNumeric(score) {
  return Math.round((clampScore(score) / 3) * 100);
}

function toPredicate(angka) {
  return PREDICATES.find((item) => angka >= item.min) || PREDICATES[PREDICATES.length - 1];
}

/** Label capaian sesuai jenjang (dipakai UI dan narasi). */
function describeScore(score, jenjang) {
  const safe = clampScore(score);
  const angka = toNumeric(safe);

  if (normalizeJenjang(jenjang) === 'PAUD') {
    return {
      skor: safe,
      angka,
      label: PAUD_LABELS[safe],
      singkatan: null,
      predikat: null,
      predikatLabel: null,
      mode: 'paud_label',
    };
  }

  const predicate = toPredicate(angka);
  return {
    skor: safe,
    angka,
    label: `${angka} — ${predicate.label}`,
    singkatan: predicate.grade,
    predikat: predicate.grade,
    predikatLabel: predicate.label,
    mode: 'numeric_predicate',
  };
}

/** Legenda skala untuk header tabel/legenda form. */
function scaleLegend(jenjang) {
  if (normalizeJenjang(jenjang) === 'PAUD') {
    return PAUD_LABELS.map((label, index) => ({
      skor: index,
      angka: toNumeric(index),
      label,
      singkatan: null,
    }));
  }
  return [0, 1, 2, 3].map((skor) => {
    const display = describeScore(skor, jenjang);
    return {
      skor,
      angka: display.angka,
      label: display.label,
      singkatan: display.singkatan,
    };
  });
}

/**
 * Ringkasan 5 dimensi dari sekumpulan log harian.
 *
 * @param {Array} logs - [{ log_date, scores: [{ dimension_code, score, observation }] }]
 * @param {string} jenjang
 */
function summarize(logs, jenjang) {
  const buckets = DIMENSIONS.reduce((acc, dim) => {
    acc[dim.code] = [];
    return acc;
  }, {});

  for (const log of logs || []) {
    for (const score of log.scores || []) {
      if (buckets[score.dimension_code]) {
        buckets[score.dimension_code].push(clampScore(score.score));
      }
    }
  }

  const items = DIMENSIONS.map((dim) => {
    const scores = buckets[dim.code];
    const average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const rounded = scores.length ? Math.round(average) : 0;
    return {
      kode: dim.code,
      nama: dim.name,
      namaSingkat: dim.shortName,
      ikon: dim.icon,
      hint: dim.hint,
      indikator: dim.indicators,
      skor: rounded,
      skorRataRata: Number(average.toFixed(2)),
      angka: toNumeric(rounded),
      jumlahObservasi: scores.length,
      capaian: describeScore(rounded, jenjang),
    };
  });

  const measured = items.filter((item) => item.jumlahObservasi > 0);
  const average = measured.length
    ? measured.reduce((sum, item) => sum + item.skorRataRata, 0) / measured.length
    : 0;

  return {
    items,
    average: Number(average.toFixed(2)),
    measured: measured.length,
    total: items.length,
    strongest: measured.slice().sort((a, b) => b.skorRataRata - a.skorRataRata)[0] || null,
    weakest: measured.slice().sort((a, b) => a.skorRataRata - b.skorRataRata)[0] || null,
  };
}

/** Tren mingguan (pekan ISO) dari log harian. */
function buildTrend(logs, jenjang) {
  const weeks = new Map();
  const sorted = (logs || []).slice().sort(
    (a, b) => String(a.log_date).localeCompare(String(b.log_date))
  );

  for (const log of sorted) {
    const date = new Date(`${log.log_date}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) continue;

    const week = isoWeek(date);
    const key = `${date.getUTCFullYear()}-${week}`;

    if (!weeks.has(key)) {
      weeks.set(key, { key, label: `Pekan ${week}`, total: 0, count: 0, date: log.log_date });
    }
    const entry = weeks.get(key);
    for (const score of log.scores || []) {
      entry.total += clampScore(score.score);
      entry.count += 1;
    }
  }

  return Array.from(weeks.values())
    .filter((entry) => entry.count > 0)
    .map((entry) => {
      const average = entry.total / entry.count;
      const rounded = Math.round(average);
      return {
        label: entry.label,
        date: entry.date,
        rataRata: Number(average.toFixed(2)),
        skor: rounded,
        angka: toNumeric(rounded),
        capaian: describeScore(rounded, jenjang),
        jumlahObservasi: entry.count,
      };
    });
}

function isoWeek(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
}

/** Ringkasan satu hari (untuk kartu "hari ini"). */
function summarizeDay(log, jenjang) {
  if (!log) return null;
  const scores = (log.scores || []).map((item) => clampScore(item.score));
  if (scores.length === 0) return null;
  const average = scores.reduce((a, b) => a + b, 0) / scores.length;
  const rounded = Math.round(average);
  return {
    skor: rounded,
    rataRata: Number(average.toFixed(2)),
    angka: toNumeric(rounded),
    capaian: describeScore(rounded, jenjang),
  };
}

const DIMENSION_GUIDES = {
  S1: {
    artiTinggi: 'Sudah tertib mengikuti aturan kelas, tepat waktu, dan merapikan perlengkapan secara mandiri.',
    artiSedang: 'Mulai terbiasa mengikuti rutinitas harian, sesekali masih perlu diingatkan dengan tenang.',
    artiRendah: 'Sedang berlatih mengenali urutan kegiatan dan aturan sederhana kelas secara bertahap.',
    guruTinggi: 'Pertahankan rutinitas positif dengan memberi kepercayaan menjadi pengingat jadwal kelas.',
    guruFokus: 'Berikan isyarat visual atau hitungan mundur ramah saat pergantian kegiatan di kelas.',
    ortuTinggi: 'Apresiasi ketertiban anak di rumah dan jaga jam tidur serta waktu belajar tetap teratur.',
    ortuFokus: 'Buat jadwal bergambar atau daftar cek 3 langkah sederhana sebelum berangkat sekolah.',
  },
  S2: {
    artiTinggi: 'Berbicara santun kepada guru dan teman serta terbiasa mengucap maaf, tolong, dan terima kasih.',
    artiSedang: 'Sudah mau menyapa dan bersikap sopan saat diberi contoh atau diingatkan secara lembut.',
    artiRendah: 'Masih perlu dibimbing mencontoh cara meminta izin dan berbicara dengan nada yang ramah.',
    guruTinggi: 'Jadikan anak teladan dalam budaya sapa pagi dan menghargai teman yang sedang berbicara.',
    guruFokus: 'Contohkan langsung kalimat santun singkat saat anak ingin meminjam barang atau bertanya.',
    ortuTinggi: 'Terus biasakan komunikasi dua arah yang hangat agar sikap santun terbawa ke mana saja.',
    ortuFokus: 'Latih 4 kata baik (tolong, maaf, terima kasih, permisi) lewat obrolan santai bersama keluarga.',
  },
  S3: {
    artiTinggi: 'Percaya diri mencoba hal baru, berani bertanya, dan nyaman mengungkapkan pendapat di kelas.',
    artiSedang: 'Mau mencoba aktivitas baru bila ditemani atau diberi dorongan awal yang menenangkan.',
    artiRendah: 'Cenderung masih pemalu atau ragu mencoba sehingga perlu suasana yang hangat tanpa paksaan.',
    guruTinggi: 'Berikan tantangan positif seperti memandu doa, membaca cerita, atau memimpin kelompok kecil.',
    guruFokus: 'Mulai dari kegiatan berpasangan (2 anak) sebelum meminta anak berbicara di depan banyak teman.',
    ortuTinggi: 'Dukung rasa ingin tahu anak dengan mendengarkan ide dan cerita pengalamannya setiap hari.',
    ortuFokus: 'Puji keberanian anak saat mau mencoba hal baru, bukan hanya saat hasilnya sudah benar.',
  },
  S4: {
    artiTinggi: 'Peka melihat kebutuhan teman, ringan tangan membantu, serta mau berbagi alat belajar atau bermain.',
    artiSedang: 'Mau membantu dan berbagi ketika melihat contoh langsung atau diarahkan secara halus.',
    artiRendah: 'Sedang belajar menunggu giliran, memahami perasaan teman, dan berbagi secara perlahan.',
    guruTinggi: 'Libatkan dalam kegiatan kerja sama kelompok agar kepeduliannya menular ke teman sebaya.',
    guruFokus: 'Beri tugas kecil berpasangan agar anak merasakan langsung senangnya saling menolong.',
    ortuTinggi: 'Ceritakan dampak baik dari sikap menolong agar empati anak semakin matang.',
    ortuFokus: 'Ajak anak berbagi peran ringan di rumah seperti membantu menyiapkan meja makan atau merapikan bersama.',
  },
  S5: {
    artiTinggi: 'Menyelesaikan tugas sampai tuntas, menjaga barang pribadi, dan jujur saat berbuat keliru.',
    artiSedang: 'Dapat menuntaskan tugas harian bila diberi langkah yang jelas dan dipantau secara berkala.',
    artiRendah: 'Masih memerlukan pendampingan langkah demi langkah agar tugas selesai dan barang tidak tertinggal.',
    guruTinggi: 'Berikan tanggung jawab mandiri kecil di kelas untuk melatih kepemimpinan dan kemandiriannya.',
    guruFokus: 'Pecah tugas menjadi 2-3 langkah pendek yang mudah diselesaikan dan dicentang anak.',
    ortuTinggi: 'Percayakan tugas harian tetap di rumah (misal menyiapkan tas sekolah sendiri) secara konsisten.',
    ortuFokus: 'Biasakan aturan sederhana: bereskan satu aktivitas selama 3 menit sebelum berpindah bermain.',
  },
};

/**
 * Menyusun Rapot Perilaku Lengkap dalam bahasa sehari-hari untuk guru & orang tua.
 */
function buildRapotPerilaku(childName, logs, jenjang) {
  const safeJenjang = normalizeJenjang(jenjang);
  const firstName = String(childName || 'Ananda').trim().split(/\s+/)[0] || 'Ananda';
  const sortedLogs = (logs || []).slice().sort((a, b) => String(a.log_date).localeCompare(String(b.log_date)));
  const summary = summarize(sortedLogs, safeJenjang);

  // Observasi terakhir per dimensi & daftar catatan guru/suasana
  const latestObs = {};
  const moodCounts = {};
  const notes = [];
  for (const log of sortedLogs) {
    if (log.mood) {
      moodCounts[log.mood] = (moodCounts[log.mood] || 0) + 1;
    }
    if (log.general_note && String(log.general_note).trim()) {
      notes.push({
        tanggal: log.log_date,
        suasana: log.mood || null,
        catatan: String(log.general_note).trim(),
      });
    }
    for (const s of log.scores || []) {
      if (s.observation && String(s.observation).trim()) {
        latestObs[s.dimension_code] = {
          tanggal: log.log_date,
          teks: String(s.observation).trim(),
        };
      }
    }
  }

  const dominantMood = Object.entries(moodCounts)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  // Hitung arah tren antara paruh awal & paruh akhir observasi
  let arahTren = 'baru';
  let labelTren = sortedLogs.length <= 1 ? 'Baru dimulai' : 'Konsisten stabil';
  if (sortedLogs.length >= 2) {
    const mid = Math.floor(sortedLogs.length / 2);
    const earlyAvg = summarize(sortedLogs.slice(0, mid), safeJenjang).average;
    const lateAvg = summarize(sortedLogs.slice(mid), safeJenjang).average;
    const diff = Number((lateAvg - earlyAvg).toFixed(2));
    if (diff >= 0.25) {
      arahTren = 'meningkat';
      labelTren = `Meningkat (+${diff.toFixed(2)})`;
    } else if (diff <= -0.25) {
      arahTren = 'menurun';
      labelTren = 'Perlu perhatian lebih';
    } else {
      arahTren = 'stabil';
      labelTren = 'Stabil terjaga';
    }
  }

  const rincianDimensi = summary.items.map((dim) => {
    const guide = DIMENSION_GUIDES[dim.kode] || DIMENSION_GUIDES.S1;
    const avg = dim.skorRataRata || 0;
    const band = dim.jumlahObservasi === 0
      ? 'baru'
      : avg >= 2.2
        ? 'tinggi'
        : avg >= 1.3
          ? 'sedang'
          : 'rendah';

    return {
      kode: dim.kode,
      nama: dim.nama,
      namaSingkat: dim.namaSingkat,
      hint: dim.hint,
      skorRataRata: dim.skorRataRata,
      persen: Math.round((avg / 3) * 100),
      jumlahObservasi: dim.jumlahObservasi,
      capaian: dim.capaian,
      levelBadge: band === 'baru'
        ? 'Belum Dinilai'
        : band === 'tinggi'
          ? 'Sudah Sangat Baik'
          : band === 'sedang'
            ? 'Terus Berkembang'
            : 'Perlu Latihan Rutin',
      artiUntukAnak: band === 'baru'
        ? `Belum ada catatan untuk aspek ${dim.nama}.`
        : band === 'tinggi'
          ? `${firstName} ${guide.artiTinggi.charAt(0).toLowerCase()}${guide.artiTinggi.slice(1)}`
          : band === 'sedang'
            ? `${firstName} ${guide.artiSedang.charAt(0).toLowerCase()}${guide.artiSedang.slice(1)}`
            : `${firstName} ${guide.artiRendah.charAt(0).toLowerCase()}${guide.artiRendah.slice(1)}`,
      langkahGuru: band === 'tinggi' ? guide.guruTinggi : guide.guruFokus,
      langkahOrangTua: band === 'tinggi' ? guide.ortuTinggi : guide.ortuFokus,
      observasiTerakhir: latestObs[dim.kode] || null,
    };
  });

  const avgAll = summary.average || 0;
  const roundedAll = Math.round(avgAll);
  const overallCap = describeScore(roundedAll, safeJenjang);
  const statusLabel = sortedLogs.length === 0
    ? 'Belum Ada Observasi'
    : avgAll >= 2.5
      ? 'Sangat Membanggakan'
      : avgAll >= 1.75
        ? 'Berkembang Baik'
        : avgAll >= 1.0
          ? 'Sedang Bertumbuh'
          : 'Perlu Pendampingan Hangat';

  const explanationParts = [];
  if (sortedLogs.length === 0) {
    explanationParts.push(`Belum ada catatan perilaku harian untuk ${firstName}.`);
  } else {
    explanationParts.push(
      `Dari ${sortedLogs.length} hari pengamatan di kelas (${safeJenjang}), sikap ${firstName} secara umum berada pada tahap ${overallCap.label}.`
    );
    if (summary.strongest) {
      explanationParts.push(`Kekuatan paling menonjol terlihat pada ${summary.strongest.nama}.`);
    }
    if (summary.weakest && (!summary.strongest || summary.weakest.kode !== summary.strongest.kode)) {
      explanationParts.push(`Aspek yang paling baik terus dilatih bersama adalah ${summary.weakest.nama}.`);
    }
  }

  return {
    kesimpulanSingkat: {
      statusLabel,
      penjelasanSederhana: explanationParts.join(' '),
      skorRataRata: summary.average,
      persen: Math.round((avgAll / 3) * 100),
      capaianUmum: overallCap.label,
      arahTren,
      labelTren,
      totalHariObservasi: sortedLogs.length,
      terkuat: summary.strongest ? summary.strongest.nama : null,
      fokusLatihan: summary.weakest ? summary.weakest.nama : null,
    },
    rincianDimensi,
    suasanaDanCatatan: {
      moodTerbanyak: dominantMood,
      catatanTerbaru: notes.slice(-4).reverse(),
    },
  };
}

module.exports = {
  DIMENSIONS,
  SCALE_OPTIONS,
  DIMENSION_BY_CODE,
  DIMENSION_GUIDES,
  PAUD_LABELS,
  PREDICATES,
  JENJANG_NARRATIVE,
  normalizeJenjang,
  clampScore,
  toNumeric,
  toPredicate,
  describeScore,
  scaleLegend,
  summarize,
  summarizeDay,
  buildTrend,
  buildRapotPerilaku,
  isoWeek,
};
