const raportModel = require('../models/raport.model');
const { SCALE_LABELS, STAGE_META } = require('../data/raport-indicators');

/**
 * RaportService - menyusun raport digital kunjungan wisata.
 *
 * Raport kunjungan TIDAK memakai AI. Hasil disusun langsung dari empat misi
 * stage yang dinilai guru pendamping, lalu disimpan sebagai data kartu digital.
 */

const STAGES = ['Experience', 'Engage', 'Conceptualize', 'Apply'];

function scale(score) {
  return SCALE_LABELS[Math.max(0, Math.min(3, Math.round(Number(score) || 0)))];
}

function statusFromAverage(average) {
  if (average >= 2.5) return 'Sangat Siap dan Tangkas';
  if (average >= 1.75) return 'Cukup Siap dan Tangkas';
  if (average >= 1) return 'Mulai Siap dan Tangkas';
  return 'Perlu Pendampingan';
}

function buildDigitalCard(participant) {
  const byIndicator = new Map(
    participant.assessments.map((item) => [Number(item.indicator_id), item])
  );

  const rows = participant.indicators.map((indicator) => {
    const assessed = byIndicator.get(Number(indicator.id));
    const score = assessed ? Number(assessed.score) : 0;
    return {
      indicator_id: indicator.id,
      kode_indikator: indicator.code,
      nama_indikator: indicator.name,
      deskripsi: indicator.description || '',
      stage: indicator.stage,
      stages: indicator.stages && indicator.stages.length ? indicator.stages : [indicator.stage],
      stage_label: (indicator.stages && indicator.stages.length ? indicator.stages : [indicator.stage])
        .map((s) => (STAGE_META[s] || {}).label || s).join(' & '),
      badge_name: indicator.badgeName || null,
      badge_icon: indicator.badgeIcon || null,
      badge_color: indicator.badgeColor || null,
      badge_image: indicator.badgeImage || null,
      skor: score,
      capaian: assessed ? assessed.scale : scale(score),
      catatan: assessed ? assessed.note : null,
      note: assessed ? assessed.note : null,
      completed: assessed ? Boolean(assessed.completed) : false,
    };
  });

  const average = rows.length
    ? rows.reduce((sum, row) => sum + row.skor, 0) / rows.length
    : 0;

  const stageSummaries = STAGES.map((stage, index) => {
    const stageRows = rows.filter((row) => row.stages.includes(stage));
    const stageAverage = stageRows.length
      ? stageRows.reduce((sum, row) => sum + row.skor, 0) / stageRows.length
      : 0;
    return {
      stage,
      stage_number: index + 1,
      nama: stageRows.length
        ? [...new Set(stageRows.map((row) => row.nama_indikator).filter(Boolean))].join(', ')
        : (STAGE_META[stage] || {}).label,
      jumlah_misi: stageRows.length,
      nama_wahana: (STAGE_META[stage] || {}).label || stage,
      tingkat_capaian: scale(stageAverage),
      analisis_perilaku: stageRows.map((row) => row.catatan).filter(Boolean).join(' '),
    };
  });

  const completed = rows.filter((row) => row.completed).length;
  return {
    status_kesiapsiagaan: statusFromAverage(average),
    ringkasan_capaian: `${completed} dari ${rows.length} misi selesai. Rata-rata capaian ${average.toFixed(2)} dari 3,00.`,
    stage_experience: null,
    stage_engage: null,
    stage_conceptualize: null,
    stage_apply: null,
    narasi_perkembangan: '',
    rekomendasi_orang_tua: [],
    catatan_guru: [],
    evaluasi_indikator: rows,
    evaluasi_per_wahana: stageSummaries,
    model_used: 'digital-card',
    engine: 'digital',
    fallback_used: false,
    generated_at: new Date().toISOString(),
    meta: {
      average,
      completed_missions: completed,
      total_missions: rows.length,
    },
  };
}

async function generateForParticipant({ venueId, bookingId, childId, force = false }) {
  const participant = raportModel.findParticipant(venueId, bookingId, childId);
  if (!participant) return null;
  if (participant.assessments.length === 0) {
    const error = new Error('Penilaian belum diisi. Lengkapi penilaian misi terlebih dahulu.');
    error.statusCode = 400;
    throw error;
  }

  const existing = participant.result;
  if (existing && !force) {
    return { participant, result: existing, generated: false };
  }

  const output = buildDigitalCard(participant);
  const saved = raportModel.saveResult({
    venueId,
    bookingId,
    childId,
    output,
    modelUsed: 'digital-card',
    engine: 'digital',
    fallbackUsed: false,
    evaluasiIndikator: output.evaluasi_indikator,
    evaluasiWahana: output.evaluasi_per_wahana,
  });

  return { participant, result: saved, generated: true, aiFallback: false, aiError: null };
}

module.exports = { generateForParticipant, buildDigitalCard, STAGES };
