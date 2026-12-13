const PDFDocument = require('pdfkit');
const { getDatabase } = require('../models/database');
const venueModel = require('../models/venue.model');
const { drawLetterhead } = require('./visit-letter.service');

/**
 * Laporan Kunjungan Wisata (mingguan, bulanan, tahunan, atau rentang bebas).
 *
 * Sumber data: pemesanan Eduventure (portal_tickets) milik satu wisata.
 *   - Kunjungan terkonfirmasi = status 'paid' (tiket aktif) atau 'visited' (sudah datang).
 *   - Peserta dihitung dari daftar peserta; hadir = sudah tercatat masuk (scan).
 *   - Nilai tiket = total tiket terkonfirmasi; bagian wisata = nilai x persen bagi hasil.
 * PDF berformat resmi: kop Kidversa, nomor laporan, ringkasan, rincian, daftar
 * kunjungan, dan kolom tanda tangan.
 */

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const PERIOD_LABEL = { week: 'Mingguan', month: 'Bulanan', year: 'Tahunan', custom: 'Periode' };
const CATEGORY_LABEL = { school: 'Sekolah / Lembaga Pendidikan', community: 'Komunitas / Organisasi', other: 'Rombongan lainnya' };
const STATUS_LABEL = {
  pending_payment: 'Belum bayar',
  waiting_verification: 'Cek pembayaran',
  paid: 'Terkonfirmasi',
  rejected: 'Bukti ditolak',
  cancelled: 'Batal',
  visited: 'Selesai',
};
const AGE_GROUPS = [
  { key: 'tk', label: 'Usia TK (s.d. 6 th)', test: (a) => a <= 6 },
  { key: 'sd', label: 'Usia SD (7-12 th)', test: (a) => a >= 7 && a <= 12 },
  { key: 'smp', label: 'Usia SMP (13-15 th)', test: (a) => a >= 13 && a <= 15 },
  { key: 'sma', label: 'Usia SMA (16-17 th)', test: (a) => a >= 16 && a <= 17 },
  { key: 'dewasa', label: 'Dewasa / pendamping (18+ th)', test: (a) => a >= 18 },
];

const iso = (d) => d.toISOString().slice(0, 10);
const utc = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
function todayJakarta() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
function longDate(s) {
  const d = utc(s);
  return Number.isNaN(d.getTime()) ? '-' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function shortDate(s) {
  const d = utc(s);
  return Number.isNaN(d.getTime()) ? '-' : `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function money(n) { return `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`; }
function num(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
function pct(a, b) { return b ? `${Math.round((a / b) * 100)}%` : '-'; }
function clock(v) { return v ? String(v).slice(0, 5) : ''; }

/** ISO week number (Senin awal minggu). */
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return { year: t.getUTCFullYear(), week: Math.ceil(((t - yearStart) / 86400000 + 1) / 7) };
}

/** Rentang tanggal dari jenis periode + tanggal acuan. */
function resolvePeriod({ period = 'month', date = '', from = '', to = '' } = {}) {
  const kind = PERIOD_LABEL[period] ? period : 'month';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(date) ? utc(date) : utc(todayJakarta());
  let start;
  let end;
  let title;
  let tag;
  if (kind === 'custom') {
    const f = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : iso(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1)));
    const t = /^\d{4}-\d{2}-\d{2}$/.test(to) && to >= f ? to : todayJakarta();
    start = utc(f); end = utc(t);
    title = `${longDate(f)} s.d. ${longDate(t)}`;
    tag = `P/${ROMAN[end.getUTCMonth()]}/${end.getUTCFullYear()}`;
  } else if (kind === 'week') {
    const dow = anchor.getUTCDay() || 7;
    start = new Date(anchor); start.setUTCDate(anchor.getUTCDate() - (dow - 1));
    end = new Date(start); end.setUTCDate(start.getUTCDate() + 6);
    const w = isoWeek(start);
    title = `Minggu ke-${w.week} ${w.year} (${shortDate(iso(start))} - ${shortDate(iso(end))})`;
    tag = `W${String(w.week).padStart(2, '0')}/${w.year}`;
  } else if (kind === 'year') {
    start = new Date(Date.UTC(anchor.getUTCFullYear(), 0, 1));
    end = new Date(Date.UTC(anchor.getUTCFullYear(), 11, 31));
    title = `Tahun ${anchor.getUTCFullYear()}`;
    tag = `${anchor.getUTCFullYear()}`;
  } else {
    start = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    end = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
    title = `${MONTHS[start.getUTCMonth()]} ${start.getUTCFullYear()}`;
    tag = `${ROMAN[start.getUTCMonth()]}/${start.getUTCFullYear()}`;
  }
  // Periode sebelumnya, untuk perbandingan.
  const span = Math.round((end - start) / 86400000) + 1;
  const prevEnd = new Date(start); prevEnd.setUTCDate(start.getUTCDate() - 1);
  let prevStart = new Date(prevEnd); prevStart.setUTCDate(prevEnd.getUTCDate() - span + 1);
  if (kind === 'month') prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
  if (kind === 'year') prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), 0, 1));
  return { kind, label: PERIOD_LABEL[kind], from: iso(start), to: iso(end), title, tag, prev: { from: iso(prevStart), to: iso(prevEnd) } };
}

function confirmedTotals(db, venueId, from, to) {
  const row = db.prepare(`
    SELECT COUNT(*) AS visits, COALESCE(SUM(participant_count), 0) AS people, COALESCE(SUM(total), 0) AS gross
    FROM portal_tickets WHERE venue_id = ? AND visit_date BETWEEN ? AND ? AND status IN ('paid', 'visited')
  `).get(venueId, from, to) || {};
  return { visits: Number(row.visits) || 0, people: Number(row.people) || 0, gross: Number(row.gross) || 0 };
}

/** Data laporan lengkap (dipakai tampilan dan PDF). */
function build(venueId, query = {}) {
  const db = getDatabase();
  const venue = venueModel.findVenueById(venueId);
  if (!venue) {
    const err = new Error('Wisata tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }
  const p = resolvePeriod(query);
  const sharePct = Number(venue.share_pct == null ? 100 : venue.share_pct);
  const rows = db.prepare(`
    SELECT * FROM portal_tickets WHERE venue_id = ? AND visit_date BETWEEN ? AND ?
    ORDER BY visit_date ASC, start_time ASC, id ASC
  `).all(venueId, p.from, p.to);
  const confirmed = rows.filter((r) => ['paid', 'visited'].includes(r.status));
  const ids = confirmed.map((r) => r.id);
  const people = ids.length
    ? db.prepare(`SELECT ticket_id, gender, age, checked_in_at FROM portal_ticket_participants WHERE ticket_id IN (${ids.map(() => '?').join(',')})`).all(...ids)
    : [];
  const byTicket = {};
  people.forEach((x) => { (byTicket[x.ticket_id] = byTicket[x.ticket_id] || []).push(x); });

  const sessionTitle = (r) => {
    const s = r.session_id ? venueModel.findSession(r.session_id, r.venue_id) : null;
    return (s && s.title) || '';
  };
  const programName = (r) => {
    const pk = r.package_id ? venueModel.findPackage(r.package_id, r.venue_id) : null;
    return (pk && pk.name) || r.package_name || r.title || 'Tanpa program';
  };

  // Ringkasan
  const participants = people.length || confirmed.reduce((n, r) => n + (Number(r.participant_count) || 0), 0);
  const present = people.filter((x) => x.checked_in_at).length;
  const kids = people.filter((x) => Number(x.age) < 18).length;
  const gross = confirmed.reduce((n, r) => n + (Number(r.total) || 0), 0);
  const prev = confirmedTotals(db, venueId, p.prev.from, p.prev.to);
  const summary = {
    requests: rows.length,
    confirmed: confirmed.length,
    completed: confirmed.filter((r) => r.status === 'visited').length,
    upcoming: confirmed.filter((r) => r.status === 'paid').length,
    pending: rows.filter((r) => ['pending_payment', 'waiting_verification', 'rejected'].includes(r.status)).length,
    cancelled: rows.filter((r) => r.status === 'cancelled').length,
    declined: rows.filter((r) => r.approval_status === 'declined').length,
    participants,
    kids,
    adults: Math.max(0, people.length - kids),
    male: people.filter((x) => x.gender === 'L').length,
    female: people.filter((x) => x.gender === 'P').length,
    present,
    attendanceRate: pct(present, people.length),
    gross,
    sharePct,
    venueShare: Math.round((gross * sharePct) / 100),
    avgGroup: confirmed.length ? Math.round(participants / confirmed.length) : 0,
    prev,
    growthVisits: prev.visits ? Math.round(((confirmed.length - prev.visits) / prev.visits) * 100) : null,
  };

  // Rincian waktu: per hari (minggu/bulan/custom <= 62 hari) atau per bulan (tahun / rentang panjang)
  const days = Math.round((utc(p.to) - utc(p.from)) / 86400000) + 1;
  const perMonth = p.kind === 'year' || days > 62;
  const timeline = [];
  if (perMonth) {
    const s = utc(p.from);
    const e = utc(p.to);
    for (let d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1)); d <= e; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
      const key = iso(d).slice(0, 7);
      const list = confirmed.filter((r) => String(r.visit_date).startsWith(key));
      timeline.push({
        key, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, visits: list.length,
        participants: list.reduce((n, r) => n + (byTicket[r.id] ? byTicket[r.id].length : Number(r.participant_count) || 0), 0),
        gross: list.reduce((n, r) => n + (Number(r.total) || 0), 0),
      });
    }
  } else {
    for (let d = utc(p.from); d <= utc(p.to); d = new Date(d.getTime() + 86400000)) {
      const key = iso(d);
      const list = confirmed.filter((r) => String(r.visit_date).slice(0, 10) === key);
      if (p.kind !== 'week' && !list.length) continue;
      timeline.push({
        key, label: `${DAYS[d.getUTCDay()]}, ${shortDate(key)}`, visits: list.length,
        participants: list.reduce((n, r) => n + (byTicket[r.id] ? byTicket[r.id].length : Number(r.participant_count) || 0), 0),
        gross: list.reduce((n, r) => n + (Number(r.total) || 0), 0),
      });
    }
  }

  const group = (keyFn) => {
    const map = {};
    confirmed.forEach((r) => {
      const k = keyFn(r);
      map[k] = map[k] || { name: k, visits: 0, participants: 0, gross: 0 };
      map[k].visits += 1;
      map[k].participants += byTicket[r.id] ? byTicket[r.id].length : Number(r.participant_count) || 0;
      map[k].gross += Number(r.total) || 0;
    });
    return Object.values(map).sort((a, b) => b.participants - a.participants);
  };

  const ages = AGE_GROUPS.map((g) => ({ name: g.label, count: people.filter((x) => g.test(Number(x.age))).length }));

  const visits = rows.map((r, i) => ({
    no: i + 1,
    code: r.ticket_code,
    date: r.visit_date,
    dateLabel: shortDate(r.visit_date),
    time: [clock(r.start_time), clock(r.end_time)].filter(Boolean).join('-'),
    session: sessionTitle(r),
    group: r.institution_name || r.buyer_name || 'Rombongan',
    category: CATEGORY_LABEL[r.group_category] || CATEGORY_LABEL.school,
    program: programName(r),
    participants: byTicket[r.id] ? byTicket[r.id].length : Number(r.participant_count) || 0,
    present: byTicket[r.id] ? byTicket[r.id].filter((x) => x.checked_in_at).length : 0,
    total: Number(r.total) || 0,
    status: r.status,
    statusLabel: r.approval_status === 'declined' ? 'Ditolak pengelola' : (STATUS_LABEL[r.status] || r.status),
    confirmed: ['paid', 'visited'].includes(r.status),
  }));

  const number = `LK-${p.kind === 'week' ? 'W' : p.kind === 'year' ? 'T' : p.kind === 'month' ? 'B' : 'P'}/${venue.code}/${p.tag}`;
  return {
    number,
    generatedAt: new Date().toISOString(),
    venue: { id: venue.id, code: venue.code, name: venue.name, city: venue.city || '', address: venue.address || '' },
    period: p,
    summary,
    timeline,
    timelineUnit: perMonth ? 'bulan' : 'hari',
    byProgram: group(programName),
    byCategory: group((r) => CATEGORY_LABEL[r.group_category] || CATEGORY_LABEL.school),
    bySession: group((r) => [clock(r.start_time), clock(r.end_time)].filter(Boolean).join(' - ') || 'Tanpa jam'),
    topGroups: group((r) => r.institution_name || r.buyer_name || 'Rombongan').slice(0, 10),
    ages,
    visits,
  };
}

// ======================================================================== PDF
const BLACK = '#000000';
const GREY = '#555555';
const HEAD_FILL = '#EDEDED';

function ensureSpace(doc, need) {
  const bottom = doc.page.height - doc.page.margins.bottom - 24;
  if (doc.y + need > bottom) doc.addPage();
}

function heading(doc, left, width, text) {
  ensureSpace(doc, 50);
  doc.moveDown(0.6);
  doc.font('Times-Bold').fontSize(12).fillColor(BLACK).text(text, left, doc.y, { width });
  doc.moveDown(0.3);
}

/**
 * Tabel sederhana: kolom { label, width (proporsi), align }.
 * Teks panjang membungkus; baris tidak terpotong antarhalaman.
 */
function table(doc, left, width, columns, rows, { fontSize = 9, totalRow = null } = {}) {
  const sum = columns.reduce((n, c) => n + c.width, 0);
  const widths = columns.map((c) => (c.width / sum) * width);
  const pad = 4;
  const drawRow = (cells, { head = false, bold = false } = {}) => {
    doc.font(head || bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    const heights = cells.map((c, i) => doc.heightOfString(String(c == null ? '' : c), { width: widths[i] - pad * 2 }));
    const h = Math.max(...heights) + pad * 2;
    ensureSpace(doc, h);
    if (head && doc._kvTableHead !== doc.page) doc._kvTableHead = doc.page;
    const y = doc.y;
    let x = left;
    if (head) doc.rect(left, y, width, h).fill(HEAD_FILL);
    cells.forEach((c, i) => {
      doc.fillColor(BLACK).font(head || bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize)
        .text(String(c == null ? '' : c), x + pad, y + pad, { width: widths[i] - pad * 2, align: columns[i].align || 'left' });
      x += widths[i];
    });
    doc.lineWidth(0.5).strokeColor(BLACK);
    doc.rect(left, y, width, h).stroke();
    x = left;
    widths.slice(0, -1).forEach((w) => { x += w; doc.moveTo(x, y).lineTo(x, y + h).stroke(); });
    doc.y = y + h;
    return h;
  };
  drawRow(columns.map((c) => c.label), { head: true });
  rows.forEach((r) => {
    const bottom = doc.page.height - doc.page.margins.bottom - 24;
    doc.font('Helvetica').fontSize(fontSize);
    const h = Math.max(...r.map((c, i) => doc.heightOfString(String(c == null ? '' : c), { width: widths[i] - 8 }))) + 8;
    if (doc.y + h > bottom) {
      doc.addPage();
      drawRow(columns.map((c) => c.label), { head: true });
    }
    drawRow(r);
  });
  if (totalRow) drawRow(totalRow, { bold: true });
  doc.x = left;
}

function keyValues(doc, left, width, pairs) {
  // Dua kolom "Label : Nilai" seperti lampiran resmi.
  const colW = width / 2;
  for (let i = 0; i < pairs.length; i += 2) {
    ensureSpace(doc, 18);
    const y = doc.y;
    let maxY = y;
    [pairs[i], pairs[i + 1]].forEach((pair, j) => {
      if (!pair) return;
      const x = left + j * colW;
      doc.font('Helvetica').fontSize(9.5).fillColor(GREY).text(pair[0], x, y, { width: colW * 0.55 });
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BLACK).text(String(pair[1]), x + colW * 0.55, y, { width: colW * 0.45 - 8 });
      maxY = Math.max(maxY, doc.y);
    });
    doc.y = maxY + 3;
  }
  doc.x = left;
}

function createPdf(report, { preparedBy = '' } = {}) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 48, left: 50, right: 50 }, bufferPages: true, info: {
    Title: `Laporan Kunjungan ${report.period.label} - ${report.venue.name}`,
    Author: 'Kidversa',
    Subject: report.period.title,
  } });
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const s = report.summary;
  const p = report.period;

  drawLetterhead(doc, left, right);

  doc.font('Times-Bold').fontSize(14).fillColor(BLACK)
    .text(`LAPORAN KUNJUNGAN ${p.label.toUpperCase()}`, left, doc.y, { width, align: 'center' });
  doc.font('Times-Roman').fontSize(11).text(report.venue.name.toUpperCase(), { width, align: 'center' });
  doc.fontSize(10).text(`Nomor: ${report.number}`, { width, align: 'center' });
  doc.moveDown(0.8);

  keyValues(doc, left, width, [
    ['Nama wisata', report.venue.name],
    ['Kode wisata', report.venue.code],
    ['Periode laporan', p.title],
    ['Rentang tanggal', `${longDate(p.from)} - ${longDate(p.to)}`],
    ['Tanggal dibuat', longDate(todayJakarta())],
    ['Jenis laporan', `Laporan ${p.label}`],
  ]);
  doc.font('Helvetica').fontSize(9.5).fillColor(GREY).text('Lokasi', left, doc.y, { width: width * 0.275, continued: false });
  doc.moveUp();
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BLACK)
    .text(report.venue.address || report.venue.city || '-', left + width * 0.275, doc.y, { width: width * 0.725 });
  doc.x = left;

  heading(doc, left, width, 'A. Ringkasan');
  table(doc, left, width, [
    { label: 'Uraian', width: 5 },
    { label: 'Jumlah', width: 2, align: 'right' },
    { label: 'Keterangan', width: 4 },
  ], [
    ['Permintaan kunjungan masuk', num(s.requests), 'Semua pesanan pada periode ini'],
    ['Kunjungan terkonfirmasi', num(s.confirmed), `Lunas dan diverifikasi Admin Kidversa${s.growthVisits == null ? '' : `; ${s.growthVisits >= 0 ? 'naik' : 'turun'} ${Math.abs(s.growthVisits)}% dari periode sebelumnya`}`],
    ['Kunjungan selesai', num(s.completed), 'Rombongan sudah datang (tiket dipindai)'],
    ['Kunjungan akan datang', num(s.upcoming), 'Tiket aktif, belum datang'],
    ['Belum selesai bayar', num(s.pending), 'Menunggu pembayaran / verifikasi'],
    ['Batal / ditolak', num(s.cancelled), s.declined ? `${num(s.declined)} ditolak pengelola` : '-'],
    ['Total peserta', num(s.participants), `${num(s.kids)} anak, ${num(s.adults)} dewasa`],
    ['Jenis kelamin', `${num(s.male)} / ${num(s.female)}`, 'Laki-laki / Perempuan'],
    ['Peserta hadir', num(s.present), `Tingkat kehadiran ${s.attendanceRate}`],
    ['Rata-rata per rombongan', num(s.avgGroup), 'Peserta per kunjungan terkonfirmasi'],
    ['Nilai tiket terkonfirmasi', money(s.gross), 'Dibayar ke rekening Kidversa'],
    ['Bagian wisata', money(s.venueShare), `Bagi hasil ${s.sharePct}% (lihat menu Uang & Setoran)`],
  ]);

  heading(doc, left, width, `B. Rincian per ${report.timelineUnit}`);
  if (report.timeline.length) {
    table(doc, left, width, [
      { label: report.timelineUnit === 'bulan' ? 'Bulan' : 'Hari / Tanggal', width: 4 },
      { label: 'Kunjungan', width: 2, align: 'right' },
      { label: 'Peserta', width: 2, align: 'right' },
      { label: 'Nilai tiket', width: 3, align: 'right' },
    ], report.timeline.map((t) => [t.label, num(t.visits), num(t.participants), money(t.gross)]), {
      totalRow: ['Jumlah', num(s.confirmed), num(report.timeline.reduce((n, t) => n + t.participants, 0)), money(s.gross)],
    });
  } else {
    doc.font('Helvetica').fontSize(10).text('Tidak ada kunjungan terkonfirmasi pada periode ini.', left, doc.y, { width });
  }

  heading(doc, left, width, 'C. Program, kategori rombongan, dan jam sesi');
  const small = (list, label) => table(doc, left, width, [
    { label, width: 5 },
    { label: 'Kunjungan', width: 2, align: 'right' },
    { label: 'Peserta', width: 2, align: 'right' },
    { label: 'Nilai tiket', width: 3, align: 'right' },
  ], list.length ? list.map((x) => [x.name, num(x.visits), num(x.participants), money(x.gross)]) : [['-', '0', '0', money(0)]]);
  small(report.byProgram, 'Program');
  doc.moveDown(0.5);
  small(report.byCategory, 'Kategori rombongan');
  doc.moveDown(0.5);
  small(report.bySession, 'Jam sesi');

  heading(doc, left, width, 'D. Sebaran usia peserta');
  table(doc, left, width, [
    { label: 'Kelompok usia', width: 6 },
    { label: 'Jumlah', width: 2, align: 'right' },
    { label: 'Persentase', width: 2, align: 'right' },
  ], report.ages.map((a) => [a.name, num(a.count), pct(a.count, s.participants)]));

  heading(doc, left, width, 'E. Daftar kunjungan');
  table(doc, left, width, [
    { label: 'No', width: 0.6, align: 'center' },
    { label: 'Tanggal / Jam', width: 2.2 },
    { label: 'Rombongan', width: 3.4 },
    { label: 'Program', width: 2.6 },
    { label: 'Peserta', width: 1.2, align: 'right' },
    { label: 'Hadir', width: 1.1, align: 'right' },
    { label: 'Status', width: 1.9 },
  ], report.visits.length
    ? report.visits.map((v) => [v.no, `${v.dateLabel}\n${v.time}`, `${v.group}\n${v.code}`, v.program, num(v.participants), v.confirmed ? num(v.present) : '-', v.statusLabel])
    : [['-', '-', 'Tidak ada kunjungan', '-', '0', '-', '-']], { fontSize: 8.5 });

  heading(doc, left, width, 'F. Catatan');
  doc.font('Helvetica').fontSize(9.5).fillColor(BLACK).text([
    '1. Data diambil otomatis dari sistem Kidversa pada tanggal laporan dibuat.',
    '2. Kunjungan terkonfirmasi adalah pesanan yang sudah disetujui pengelola wisata, dibayar, dan diverifikasi Admin Kidversa.',
    '3. Peserta hadir dihitung dari pemindaian E-Tiket di pintu masuk.',
    '4. Nilai tiket dibayarkan ke rekening Kidversa; bagian wisata disetorkan sesuai catatan di menu Uang & Setoran.',
  ].join('\n'), left, doc.y, { width, lineGap: 2 });

  // Tanda tangan
  doc.moveDown(1);
  ensureSpace(doc, 112);
  const y = doc.y;
  const colW = width / 2;
  doc.font('Times-Roman').fontSize(11).fillColor(BLACK);
  doc.text(`${report.venue.city || 'Bandung'}, ${longDate(todayJakarta())}`, left + colW, y, { width: colW, align: 'center' });
  doc.text('Mengetahui,', left, y + 16, { width: colW, align: 'center' });
  doc.text('Admin Kidversa', left, y + 30, { width: colW, align: 'center' });
  doc.text('Dibuat oleh,', left + colW, y + 16, { width: colW, align: 'center' });
  doc.text(`Pengelola ${report.venue.name}`, left + colW, y + 30, { width: colW, align: 'center' });
  doc.text('(..............................)', left, y + 92, { width: colW, align: 'center' });
  doc.text(preparedBy ? `( ${preparedBy} )` : '(..............................)', left + colW, y + 92, { width: colW, align: 'center' });

  // Nomor halaman di setiap kaki halaman
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // menulis di area kaki tanpa memicu halaman baru
    const fy = doc.page.height - keep + 14;
    doc.font('Helvetica').fontSize(8).fillColor(GREY)
      .text(`${report.number} - ${report.venue.name} - Halaman ${i + 1} dari ${range.count}`, left, fy, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  return doc;
}

function fileName(report) {
  const safe = (x) => String(x).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Laporan-Kunjungan-${safe(report.period.label)}-${safe(report.venue.name)}-${report.period.from}_${report.period.to}.pdf`;
}

module.exports = { build, createPdf, fileName, resolvePeriod };
