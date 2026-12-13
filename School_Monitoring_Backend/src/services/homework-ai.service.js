const PDFDocument = require('pdfkit');
const config = require('../config');
const { getDatabase } = require('../models/database');

/**
 * HomeworkAiService - rekomendasi tugas rumah untuk orang tua setelah School Visit.
 *
 * Hasil rapor (bintang per misi + deskripsi rubrik) dikirim ke Ollama (model Qwen),
 * lalu jawaban AI disimpan per anak per kunjungan dan dicetak sebagai PDF A4.
 */

const PURPLE = '#4E1D69';
const PURPLE_SOFT = '#F5EEFB';
const INK = '#1F1A24';
const MUTED = '#6B6472';

function ensureTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS portal_school_visit_homework (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id   INTEGER NOT NULL,
      child_id   INTEGER NOT NULL,
      content    TEXT NOT NULL,
      model      TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(visit_id, child_id)
    );
  `);
}

function ollamaConfig() {
  const ai = (config.ai && config.ai.ollama) || {};
  return {
    baseUrl: ai.baseUrl || 'http://localhost:11434',
    model: ai.model || 'qwen2.5:7b-instruct',
    timeoutMs: Math.max(ai.timeoutMs || 0, 240000), // model bisa butuh waktu dimuat
  };
}

function fmtStars(n) {
  return String(Math.round((Number(n) || 0) * 2) / 2).replace('.', ',');
}

function buildPrompt(report) {
  const name = String(report.child.name || 'Anak').trim();
  const lines = (report.missions || []).map((m) => (m.assessed
    ? `- ${m.name}: ${fmtStars(m.stars)} dari 5 bintang. Capaian: ${m.criteria || m.label || '-'}`
    : `- ${m.name}: belum dinilai`));
  return [
    `Data rapor School Visit anak bernama ${name}${report.child.className ? `, kelas ${report.child.className}` : ''}.`,
    `Program: ${report.programTitle || 'School Visit'}.`,
    'Hasil tiap misi:',
    ...lines,
    '',
    'Buat rekomendasi tugas rumah untuk ORANG TUA agar bisa mendampingi anak berlatih di rumah.',
    'Utamakan misi dengan bintang paling rendah. Tugas harus sederhana, aman, murah, memakai barang di rumah, dan cocok untuk anak usia sekolah dasar/TK.',
    'Gunakan bahasa Indonesia yang sopan, hangat, dan mudah dipahami orang tua. Jangan memakai emoji. Jangan menyebut nilai sebagai kegagalan.',
    'Jawab HANYA dalam JSON dengan bentuk:',
    '{"ringkasan":"2-3 kalimat tentang capaian anak","tugas":[{"judul":"...","misi":"nama misi terkait","waktu":"misal 15 menit","bahan":"barang yang dibutuhkan","langkah":["langkah 1","langkah 2","langkah 3"],"tujuan":"1 kalimat"}],"tips":["tips pendampingan 1","tips 2"]}',
    'Buat 3 sampai 4 tugas, masing-masing 3 sampai 5 langkah, dan 2 sampai 3 tips.',
  ].join('\n');
}

const clean = (v, max = 400) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

function sanitize(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const tasks = (Array.isArray(data.tugas) ? data.tugas : []).slice(0, 5).map((t) => ({
    judul: clean(t && t.judul, 90),
    misi: clean(t && t.misi, 90),
    waktu: clean(t && t.waktu, 40),
    bahan: clean(t && t.bahan, 160),
    langkah: (Array.isArray(t && t.langkah) ? t.langkah : []).map((s) => clean(s, 220)).filter(Boolean).slice(0, 6),
    tujuan: clean(t && t.tujuan, 220),
  })).filter((t) => t.judul && t.langkah.length);
  return {
    ringkasan: clean(data.ringkasan, 600),
    tugas: tasks,
    tips: (Array.isArray(data.tips) ? data.tips : []).map((s) => clean(s, 220)).filter(Boolean).slice(0, 4),
  };
}

async function askOllama(report) {
  const cfg = ollamaConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        format: 'json',
        options: { temperature: 0.4, top_p: 0.9, num_ctx: 4096, num_predict: 1600 },
        messages: [
          { role: 'system', content: 'Anda adalah pendamping belajar anak yang ramah. Anda menulis saran kegiatan rumah untuk orang tua dalam bahasa Indonesia, selalu dalam format JSON yang diminta.' },
          { role: 'user', content: buildPrompt(report) },
        ],
      }),
    });
  } catch (err) {
    const e = new Error(err.name === 'AbortError'
      ? 'AI terlalu lama menjawab. Coba lagi sebentar lagi.'
      : 'Layanan AI (Ollama) belum berjalan. Hubungi Admin.');
    e.statusCode = 503;
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const e = new Error(`Layanan AI menolak permintaan (${res.status}). Pastikan model ${cfg.model} sudah terpasang di Ollama.`);
    e.statusCode = 503;
    throw e;
  }
  const body = await res.json();
  const text = body && body.message ? body.message.content : '';
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const m = /\{[\s\S]*\}/.exec(text || '');
    if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { parsed = null; } }
  }
  const out = sanitize(parsed);
  if (!out.tugas.length) {
    const e = new Error('AI belum memberi jawaban yang lengkap. Silakan coba buat ulang.');
    e.statusCode = 502;
    throw e;
  }
  return { content: out, model: cfg.model };
}

function find(visitId, childId, db = getDatabase()) {
  ensureTable(db);
  const row = db.prepare('SELECT * FROM portal_school_visit_homework WHERE visit_id = ? AND child_id = ?').get(visitId, childId);
  if (!row) return null;
  let content = null;
  try { content = JSON.parse(row.content); } catch (err) { content = null; }
  return content ? { ...content, model: row.model, createdAt: row.created_at } : null;
}

async function generate(report, db = getDatabase()) {
  ensureTable(db);
  const { content, model } = await askOllama(report);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO portal_school_visit_homework (visit_id, child_id, content, model, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(visit_id, child_id) DO UPDATE SET content = excluded.content, model = excluded.model, created_at = excluded.created_at
  `).run(report.visitId, report.child.id, JSON.stringify(content), model, now);
  return { ...content, model, createdAt: now };
}

// ---------------------------------------------------------------- PDF A4
function longDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(value);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function renderPdf(report, rec) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 48, bottom: 56, left: 52, right: 52 },
        bufferPages: true,
        info: { Title: `Tugas Rumah ${report.child.name}`, Author: config.brand ? config.brand.name : 'Kidversa' },
      });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = doc.page.margins.left;
      const width = doc.page.width - left - doc.page.margins.right;
      const bottom = () => doc.page.height - doc.page.margins.bottom;

      // Kepala
      doc.save();
      doc.roundedRect(left, 40, width, 74, 14).fillColor(PURPLE).fill();
      doc.restore();
      doc.fillColor('#FFFFFF').font('Helvetica').fontSize(10)
        .text('Rekomendasi Tugas Rumah', left + 18, 54, { width: width - 36 });
      doc.font('Helvetica-Bold').fontSize(20).text(report.child.name || 'Anak', left + 18, 68, { width: width - 36, lineBreak: false, ellipsis: true });
      doc.font('Helvetica').fontSize(9.5)
        .text([report.programTitle, report.schoolName, longDate(report.date)].filter(Boolean).join('  ·  '), left + 18, 94, { width: width - 36, lineBreak: false, ellipsis: true });
      doc.y = 130;

      // Ringkasan capaian
      if (rec.ringkasan) {
        doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Capaian anak', left, doc.y);
        doc.moveDown(0.3);
        doc.fillColor(INK).font('Helvetica').fontSize(10.5).text(rec.ringkasan, left, doc.y, { width, lineGap: 2, align: 'justify' });
        doc.moveDown(0.8);
      }

      // Hasil misi ringkas
      const rated = (report.missions || []).filter((m) => m.assessed);
      if (rated.length) {
        doc.fillColor(MUTED).font('Helvetica').fontSize(9)
          .text(rated.map((m) => `${m.name}: ${fmtStars(m.stars)}/5`).join('   ·   '), left, doc.y, { width });
        doc.moveDown(0.9);
      }

      // Tugas
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Kegiatan di rumah', left, doc.y);
      doc.moveDown(0.4);
      rec.tugas.forEach((t, i) => {
        const steps = t.langkah.map((s, n) => `${n + 1}. ${s}`).join('\n');
        doc.font('Helvetica').fontSize(10);
        const meta = [t.misi ? `Misi: ${t.misi}` : '', t.waktu ? `Waktu: ${t.waktu}` : '', t.bahan ? `Bahan: ${t.bahan}` : ''].filter(Boolean).join('   ·   ');
        doc.font('Helvetica-Bold').fontSize(11.5);
        const titleH = doc.heightOfString(`${i + 1}. ${t.judul}`, { width: width - 28 });
        doc.font('Helvetica').fontSize(10);
        const h = 12 + titleH + 4
          + (meta ? doc.heightOfString(meta, { width: width - 28 }) + 4 : 0)
          + doc.heightOfString(steps, { width: width - 28, lineGap: 2 })
          + (t.tujuan ? doc.heightOfString(t.tujuan, { width: width - 28 }) + 4 : 0)
          + 12;
        if (doc.y + h > bottom()) doc.addPage();
        const top = doc.y;
        doc.save();
        doc.roundedRect(left, top, width, h, 12).fillColor(PURPLE_SOFT).fill();
        doc.restore();
        doc.fillColor(PURPLE).font('Helvetica-Bold').fontSize(11.5)
          .text(`${i + 1}. ${t.judul}`, left + 14, top + 12, { width: width - 28 });
        let y = doc.y + 4;
        if (meta) {
          doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(meta, left + 14, y, { width: width - 28 });
          y = doc.y + 4;
        }
        doc.fillColor(INK).font('Helvetica').fontSize(10).text(steps, left + 14, y, { width: width - 28, lineGap: 2 });
        if (t.tujuan) {
          doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9.5).text(t.tujuan, left + 14, doc.y + 4, { width: width - 28 });
        }
        doc.y = top + h + 10;
      });

      // Tips
      if (rec.tips && rec.tips.length) {
        if (doc.y + 70 > bottom()) doc.addPage();
        doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('Tips mendampingi', left, doc.y + 4);
        doc.moveDown(0.3);
        rec.tips.forEach((tip) => {
          doc.fillColor(INK).font('Helvetica').fontSize(10).text(`-  ${tip}`, left + 4, doc.y, { width: width - 4, lineGap: 2 });
          doc.moveDown(0.2);
        });
      }

      // Kaki tiap halaman
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        doc.page.margins.bottom = 0; // teks kaki tidak memicu halaman baru
        const fy = doc.page.height - 38;
        doc.fillColor(MUTED).font('Helvetica').fontSize(8)
          .text('Disusun dengan bantuan AI. Sesuaikan dengan kondisi dan minat anak.', left, fy, { width: width / 2 + 60, lineBreak: false });
        doc.text(`Halaman ${i + 1} dari ${range.count}`, left + width / 2, fy, { width: width / 2, align: 'right', lineBreak: false });
      }
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function fileNameFor(report) {
  const safe = String(report.child.name || 'anak').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Tugas-Rumah-${safe || 'anak'}-${report.code || report.visitId}.pdf`;
}

module.exports = { find, generate, renderPdf, fileNameFor, buildPrompt, sanitize };
