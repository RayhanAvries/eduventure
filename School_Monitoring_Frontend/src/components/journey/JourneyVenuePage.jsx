import React, { useState } from 'react';
import api from '../../api/client.js';
import QrCode from '../passport/QrCode.jsx';
import PassportStamp from '../passport/PassportStamp.jsx';
import { MiniBadge, MiniMedal, DigitalFinishStamp, VenueMarkIcon, formatLong } from './JourneyParts.jsx';

/**
 * Halaman wisata Eduventure Journey Digital (A4 portrait, statis).
 *
 * Satu kunjungan wisata dipecah otomatis menjadi satu atau beberapa halaman A4:
 *   - Halaman pertama : kop wisata (logo, nama, QR validasi, biodata & tanggal kunjungan).
 *   - Halaman lanjutan: kop ringkas "lanjutan".
 *   - Isi             : badge & capaian misi (baris 4 badge), lalu galeri photobooth (baris 3 foto).
 *   - Penutup         : apresiasi & pengesahan, selalu di halaman terakhir wisata tersebut.
 *
 * Semua tinggi blok ditulis dalam milimeter (MM) dan dipakai sekaligus oleh
 * pagination (JS) dan tata letak (style inline), jadi hasil hitungan selalu
 * sama dengan yang tergambar, baik di layar maupun saat dicetak.
 */

/** Ukuran dalam mm di halaman A4 (210 x 297). */
export const A4 = {
  padTop: 18,
  padBottom: 20,
  padX: 18,
  get contentW() { return 210 - this.padX * 2; },
  get contentH() { return 297 - this.padTop - this.padBottom; },
};

const MM = {
  headFirst: 56,
  headCont: 18,
  section: 13,
  program: 38,
  badgeRow: 44,
  photoRow: 41,
  note: 10,
  empty: 22,
  closing: 32,
  gap: 6,
};

const BADGES_PER_ROW = 4;
const PHOTOS_PER_ROW = 3;

/** Panjang dalam mm, diskalakan mengikuti lebar halaman (lihat --u di journey.css). */
export const mm = (n) => `calc(${n} * var(--u))`;

function shortDate(value) {
  if (!value) return '';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function dateRange(dates) {
  if (!dates.length) return 'Menunggu kunjungan';
  if (dates.length === 1) return formatLong(dates[0]);
  return `${shortDate(dates[0])} - ${shortDate(dates[dates.length - 1])}`;
}

export function photoSrc(ph) {
  const url = typeof ph === 'string' ? ph : (ph && ph.url) || '';
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return api.schoolVisitPhotoUrl(url);
}

function mergedVenueMissions(v) {
  if (Array.isArray(v.mergedMissions) && v.mergedMissions.length) return v.mergedMissions;
  const doneMap = new Map();
  const entryMissions = new Map();
  (v.entries || []).forEach((e) => {
    (e.missions || []).forEach((m) => {
      const id = Number(m.id);
      if (!entryMissions.has(id)) entryMissions.set(id, m);
      if (m.done) {
        const prev = doneMap.get(id);
        const count = (prev ? prev.count : 0) + 1;
        if (!prev || String(m.stampedAt || '') > String(prev.stampedAt || '')) {
          doneMap.set(id, { stampedAt: m.stampedAt || e.visitDate || null, stampedBy: m.stampedBy || '', count });
        } else {
          prev.count = count;
        }
      }
    });
  });
  const base = (v.missions && v.missions.length) ? v.missions : [...entryMissions.values()];
  return base.map((m) => {
    const hit = doneMap.get(Number(m.id));
    return {
      ...m,
      done: Boolean(hit || m.done),
      stampedAt: hit ? hit.stampedAt : (m.stampedAt || null),
      stampedBy: hit ? hit.stampedBy : (m.stampedBy || ''),
      doneCount: hit ? hit.count : (m.done ? 1 : 0),
    };
  });
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/* ------------------------------------------------------------------ data */

/** Ringkasan satu wisata (tanpa nama paket/program) untuk seluruh halaman wisata tersebut. */
export function venueSummary(v, holder) {
  const dates = v.visitDates || [];
  const missions = v.isExplore ? (v.missions || []) : mergedVenueMissions(v);
  const totalOwn = missions.length;
  const done = missions.filter((m) => m.done).length;
  const allDone = totalOwn > 0 && done === totalOwn;
  const stampedCount = (v.entries || []).filter((e) => e.capStamped).length;
  const visitCount = Number.isFinite(v.visitCount)
    ? v.visitCount
    : (stampedCount || (v.visited ? Math.max(1, dates.length) : 0));
  const venueBadgeEarned = Boolean(!v.isExplore && !v.isPreview && allDone);
  const lastCapEntry = (v.entries || []).filter((e) => e.capStamped).slice(-1)[0] || (v.entries || [])[0] || null;
  const hash = v.seal && v.seal.hash ? v.seal.hash : '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    venueName: v.name || v.venueName || 'Kidversa Eduventure',
    dates,
    visitCount,
    missions,
    totalOwn,
    done,
    allDone,
    venueBadgeEarned,
    earnedBadges: venueBadgeEarned ? 1 : 0,
    lastCapAt: (lastCapEntry && (lastCapEntry.capAt || lastCapEntry.visitDate)) || dates[dates.length - 1] || '',
    verifyQrValue: hash ? `${origin}/verifikasi/${hash}` : '',
    hash,
    rawLogo: v.coverUrl || '', // gambar wisata untuk kop
    capUrl: v.stampUrl || '', // cap digital, hanya setelah berkunjung
    child: holder.name || 'Penjelajah',
    school: holder.schoolName || holder.subtitle || 'Umum / Keluarga',
    accent: v.color || '#4e1d69',
    isStamped: Boolean(visitCount > 0 || v.visited),
  };
}

/**
 * Susun daftar blok isi wisata (badge kedatangan wisata, badge tiap wahana/misi, lalu photobooth).
 */
function venueBlocks(v, s) {
  const blocks = [];
  const badgeMeta = v.isSchoolVisit
    ? `${v.stars || 0}/${v.maxStars || s.totalOwn * 5} bintang misi`
    : v.isExplore
      ? `${s.missions.length} misi wahana tersedia`
      : `${s.done}/${s.totalOwn} misi wahana tuntas`;

  blocks.push({ type: 'section', section: 'badge', h: MM.section, keep: true, title: 'Badge Wisata & Misi Wahana', meta: badgeMeta });

  if (!v.isPreview) {
    blocks.push({
      type: 'program',
      section: 'badge',
      h: MM.program,
      keep: true,
      key: `venue-${v.key}`,
      explore: Boolean(v.isExplore),
      hasMissions: s.missions.length > 0,
    });
    if (s.missions.length) {
      chunk(s.missions, BADGES_PER_ROW).forEach((row, i) => {
        blocks.push({
          type: 'badges',
          section: 'badge',
          h: MM.badgeRow,
          key: `m-${i}`,
          items: v.isExplore ? row.map((m) => ({ ...m, done: false })) : row,
          start: i * BADGES_PER_ROW,
          locked: Boolean(v.isExplore),
        });
      });
    } else if (!v.isExplore) {
      blocks.push({ type: 'note', section: 'badge', h: MM.note, text: 'Kunjungan tercatat resmi di tempat wisata ini.' });
    } else {
      blocks.push({ type: 'empty', section: 'badge', h: MM.empty, title: 'Wisata edukasi siap dikunjungi', text: `Badge kedatangan wisata dan badge misi wahana terbuka otomatis setelah berkunjung ke ${s.venueName}.` });
    }
  } else {
    blocks.push({ type: 'empty', section: 'badge', h: MM.empty, title: 'Belum ada kunjungan wisata', text: 'Badge kedatangan, badge misi setiap wahana, dan tanggal kunjungan terisi otomatis setelah berkunjung.' });
  }

  // Dokumentasi mulai di halaman berikutnya; hanya ada bila sudah ada foto.
  const photos = v.photos || [];
  if (!photos.length) return blocks;
  blocks.push({
    type: 'section',
    section: 'photo',
    h: MM.section,
    keep: true,
    newPage: true,
    title: 'Dokumentasi Photobooth',
    meta: `${photos.length} foto`,
  });
  chunk(photos, PHOTOS_PER_ROW).forEach((row, i) => {
    blocks.push({ type: 'photos', section: 'photo', h: MM.photoRow, key: `ph-${i}`, items: row, start: i * PHOTOS_PER_ROW });
  });
  return blocks;
}

function sectionTitle(section) {
  return section === 'photo' ? 'Dokumentasi Photobooth' : 'Badge & Capaian Misi';
}

/**
 * Pagination otomatis: bagi blok ke halaman A4. Tidak ada badge atau foto
 * yang dipotong; sisa yang tidak muat pindah ke halaman berikutnya dengan
 * judul bagian "lanjutan". Penutup (pengesahan) selalu di halaman terakhir.
 */
export function paginateVenue(v, holder = {}) {
  const s = venueSummary(v, holder);
  const blocks = venueBlocks(v, s);
  const pages = [];
  // Kapasitas isi = tinggi area konten - kop halaman - jarak kop ke isi.
  const newPage = () => ({ blocks: [], used: 0, cap: A4.contentH - (pages.length ? MM.headCont : MM.headFirst) - MM.gap });
  let cur = newPage();
  const cost = (page, h) => (page.blocks.length ? MM.gap : 0) + h;
  const push = (page, block) => { page.used += cost(page, block.h); page.blocks.push(block); };

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    // Blok "keep" (judul bagian, kepala program) harus muat bersama blok sesudahnya.
    let need = cost(cur, b.h);
    let j = i;
    while (blocks[j].keep && blocks[j + 1]) {
      j += 1;
      need += MM.gap + blocks[j].h;
    }
    if ((b.newPage || cur.used + need > cur.cap) && cur.blocks.length) {
      pages.push(cur);
      cur = newPage();
    }
    // Halaman lanjutan yang tidak diawali judul bagian diberi judul "lanjutan".
    if (!cur.blocks.length && b.type !== 'section') {
      push(cur, {
        type: 'section',
        section: b.section,
        h: MM.section,
        title: sectionTitle(b.section),
        meta: b.programName || '',
        cont: true,
      });
    }
    push(cur, b);
  }
  if (cur.used + cost(cur, MM.closing) > cur.cap) {
    pages.push(cur);
    cur = newPage();
  }
  push(cur, { type: 'closing', h: MM.closing });
  pages.push(cur);

  return pages.map((p, idx) => ({
    blocks: p.blocks,
    part: idx + 1,
    parts: pages.length,
    summary: s,
  }));
}

/* ------------------------------------------------------------------ ikon */

function TickIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

/* ------------------------------------------------------------------ bagian */

function VenueLogo({ raw, name, color }) {
  const [broken, setBroken] = useState(false);
  const src = raw && !broken ? api.publicAssetUrl(raw) : '';
  return src
    ? <img src={src} alt={`Gambar ${name}`} onError={() => setBroken(true)} draggable={false} />
    : <VenueMarkIcon color={color} />;
}

/** Cap digital unggahan Admin / pengelola; tanpa gambar memakai cap bawaan. */
function VenueCap({ url, name, fallback }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return fallback;
  return <img className="jb-cap-img" src={api.publicAssetUrl(url)} alt={`Cap digital ${name}`} onError={() => setBroken(true)} draggable={false} />;
}

function HeadFirst({ v, s, holder }) {
  return (
    <header className="jb-vh" style={{ height: mm(MM.headFirst) }}>
      <div className="jb-vh-top">
        <span className="jb-vh-logo">
          <VenueLogo raw={s.rawLogo} name={s.venueName} color={v.color || '#4e1d69'} />
        </span>
        <div className="jb-vh-titles">
          <span className="jb-kicker">{v.isSchoolVisit ? 'Kidversa School Visit' : (v.kind || 'Wisata Edukasi')}</span>
          <h3 className={s.venueName.length > 38 ? 'is-long' : ''}>{s.venueName}</h3>
          {v.city ? <p>{v.city}</p> : null}
        </div>
        {s.verifyQrValue ? (
          <div className="jb-vh-qr">
            <QrCode value={s.verifyQrValue} size={96} dark="#4e1d69" quiet={1} title="QR Validasi Eduventure Journey Digital" />
            <small>Validasi {s.hash.slice(0, 8)}</small>
          </div>
        ) : null}
      </div>
      <dl className="jb-vh-data">
        <div><dt>Nama Penjelajah</dt><dd>{s.child}</dd></div>
        <div><dt>Asal Sekolah</dt><dd>{s.school}</dd></div>
        <div><dt>Tanggal Kunjungan</dt><dd>{dateRange(s.dates)}</dd></div>
        <div><dt>No. Journey</dt><dd className="is-mono">{holder.journeyNo || '-'}</dd></div>
      </dl>
    </header>
  );
}

function HeadCont({ v, s, part, parts }) {
  return (
    <header className="jb-vc" style={{ height: mm(MM.headCont) }}>
      <span className="jb-vc-logo">
        <VenueLogo raw={s.rawLogo} name={s.venueName} color={v.color || '#4e1d69'} />
      </span>
      <div className="jb-vc-text">
        <span className="jb-kicker">Lanjutan {part}/{parts}</span>
        <strong>{s.venueName}</strong>
      </div>
      <span className="jb-vc-date">{dateRange(s.dates)}</span>
    </header>
  );
}

function SectionBlock({ b }) {
  return (
    <div className="jb-sec" style={{ height: mm(b.h) }}>
      <h4>{b.title}{b.cont ? <span> (lanjutan)</span> : null}</h4>
      {b.meta ? <span className="jb-sec-meta">{b.meta}</span> : null}
    </div>
  );
}

function ProgramBlock({ b, v, s }) {
  if (b.explore) {
    return (
      <div className="jb-prog is-attendance" style={{ height: mm(b.h) }}>
        <div className="jb-prog-awards">
          <span className="jb-medal is-big">
            <MiniMedal color={s.accent} earned={false} label={`Badge Datang ${s.venueName}`} />
          </span>
        </div>
        <div className="jb-prog-info">
          <span className="jb-visit-pill is-locked">Belum Berkunjung</span>
          <strong>{s.venueName}</strong>
          <span>Badge kedatangan &amp; badge tiap wahana terbuka saat datang ke tempat wisata</span>
        </div>
      </div>
    );
  }
  const count = Math.max(1, s.visitCount || 1);
  return (
    <div className="jb-prog is-attendance" style={{ height: mm(b.h) }}>
      <div className="jb-prog-awards">
        {/* Sudah datang: cukup stempel; kunjungan ulang ditandai "2x" di stempelnya. */}
        <span className="jb-medal is-big">
        {s.isStamped ? (
          <span className={`jb-cap ${s.capUrl ? 'has-image' : ''}`}>
            <VenueCap
              url={s.capUrl}
              name={s.venueName}
              fallback={(
                <PassportStamp
                  uid={`jb-${v.key}-${b.key}`}
                  title="SUDAH DATANG"
                  place={s.venueName}
                  date={s.lastCapAt}
                  color={s.accent}
                  shape="circle"
                  rotate={-6}
                />
              )}
            />
          </span>
        ) : (
          <MiniMedal color={s.accent} earned={false} label={`Menunggu ${s.venueName}`} />
        )}
          {s.isStamped && count >= 2 ? (
            <span className="jb-visit-count" aria-label={`${count}x`}>{count}x</span>
          ) : null}
        </span>
      </div>

      <div className="jb-prog-info">
        {/* Kunjungan ulang cukup angka 2x di medali, tanpa tulisan tambahan. */}
        {count >= 2 ? null : (
          <div className="jb-prog-tags">
            <span className={`jb-visit-pill ${s.isStamped ? 'is-on' : ''}`}>
              {s.isStamped ? 'Sudah Datang' : 'Menunggu Kedatangan'}
            </span>
          </div>
        )}
        <strong>Badge Wisata</strong>
        <span>
          {s.dates.length
            ? `Kunjungan: ${s.dates.slice(-3).map((d) => shortDate(d)).join(', ')}${s.dates.length > 3 ? ` (+${s.dates.length - 3} lainnya)` : ''}`
            : dateRange(s.dates)}
        </span>
      </div>

      {s.venueBadgeEarned ? (
        <DigitalFinishStamp date={s.lastCapAt} color="#0d7a3e" className="is-book" />
      ) : null}
    </div>
  );
}

function BadgeRow({ b, v }) {
  return (
    <ol className="jb-badges" style={{ height: mm(b.h) }} start={b.start + 1}>
      {b.items.map((m, i) => {
        const idx = b.start + i;
        const status = b.locked
          ? 'Terkunci'
          : m.done
            ? (v.isSchoolVisit && m.stage ? m.stage.split('·')[0].trim() : 'Tuntas')
            : 'Belum diraih';
        return (
          <li key={m.id || idx} className={m.done ? 'is-done' : ''}>
            <span className="jb-badge-art">
              <MiniBadge mission={{ ...m, color: m.color || v.color || '#4e1d69' }} index={idx} done={Boolean(m.done)} />
            </span>
            <b>{m.badgeName || m.name}</b>
            <span className="jb-badge-status">
              {m.done ? <TickIcon /> : null}
              {status}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PhotoRow({ b, s }) {
  return (
    <div className="jb-photos" style={{ height: mm(b.h) }}>
      {b.items.map((ph, i) => (
        <figure key={ph.id || `${b.start + i}`}>
          <img src={photoSrc(ph)} alt={`Photobooth ${b.start + i + 1} di ${s.venueName}`} draggable={false} />
        </figure>
      ))}
    </div>
  );
}

function ClosingBlock({ v, s }) {
  const { child, venueName, dates } = s;
  let text;
  if (v.isExplore) {
    text = <>Ayo berkunjung ke <b>{venueName}</b> untuk membuka badge datang, badge misi wahana, dan dokumentasi photobooth milik <b>{child}</b>.</>;
  } else if (v.isPreview) {
    text = <>Lembar Eduventure Journey Digital milik <b>{child}</b> siap mengumpulkan tanggal kunjungan, badge wahana, dan foto photobooth.</>;
  } else if (s.allDone) {
    text = <>Selamat, <b>{child}</b> telah berkunjung{s.visitCount >= 2 ? ` (${s.visitCount}x)` : ''} dan menuntaskan seluruh wahana di <b>{venueName}</b>.</>;
  } else {
    text = (
      <>
        Terima kasih <b>{child}</b> telah datang ke <b>{venueName}</b>{s.visitCount >= 2 ? ` (${s.visitCount}x)` : ''} ({dateRange(dates)})
        {s.totalOwn ? `, ${s.done} dari ${s.totalOwn} misi wahana tuntas` : ''}.
      </>
    );
  }
  return (
    <footer className="jb-close" style={{ height: mm(MM.closing) }}>
      <p className="jb-close-text">{text}</p>
      <div className="jb-close-row">
        <p className="jb-close-micro">
          Dokumen resmi Eduventure Journey Digital ({v.city || venueName}).<br />Diterbitkan otomatis oleh Sistem Kidversa.
        </p>
        {s.allDone || s.venueBadgeEarned ? (
          <DigitalFinishStamp date={dates.length ? dates[dates.length - 1] : ''} color="#0d7a3e" className="is-book" />
        ) : (
          <span className="jb-close-badge">Validasi Digital Kidversa</span>
        )}
      </div>
    </footer>
  );
}

function Block({ b, v, s }) {
  if (b.type === 'section') return <SectionBlock b={b} />;
  if (b.type === 'program') return <ProgramBlock b={b} v={v} s={s} />;
  if (b.type === 'badges') return <BadgeRow b={b} v={v} />;
  if (b.type === 'photos') return <PhotoRow b={b} s={s} />;
  if (b.type === 'note') return <p className="jb-note" style={{ height: mm(b.h) }}>{b.text}</p>;
  if (b.type === 'empty') {
    return (
      <div className="jb-empty" style={{ height: mm(b.h) }}>
        <strong>{b.title}</strong>
        <p>{b.text}</p>
      </div>
    );
  }
  if (b.type === 'closing') return <ClosingBlock v={v} s={s} />;
  return null;
}

/** Satu halaman A4 wisata (hasil paginateVenue). Isi halaman diatur oleh JourneyBook. */
export default function JourneyVenuePage({ venue: v, holder = {}, page }) {
  const s = page.summary;
  return (
    <>
      {page.part === 1
        ? <HeadFirst v={v} s={s} holder={holder} />
        : <HeadCont v={v} s={s} part={page.part} parts={page.parts} />}
      <div className="jb-flow" style={{ gap: mm(MM.gap), marginTop: mm(MM.gap) }}>
        {page.blocks.map((b, i) => <Block key={`${b.type}-${b.key || i}`} b={b} v={v} s={s} />)}
      </div>
    </>
  );
}
