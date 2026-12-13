import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import api from '../../api/client.js';
import JourneyVenuePage, { paginateVenue, dateRange, photoSrc } from './JourneyVenuePage.jsx';
import JourneyPhoneBook from './JourneyPhoneBook.jsx';
import { CoverPage, BackCoverPage } from './JourneyCover.jsx';
import { VenueMarkIcon, MiniBadge, DigitalFinishStamp, formatLong } from './JourneyParts.jsx';
import '../../styles/journey.css';

/**
 * JourneyBook - Eduventure Journey Digital, buku A4 portrait (210 x 297 mm).
 *
 * Urutan halaman:
 *   1. Cover depan       : ungu Kidversa, judul, nama pemilik.
 *   2. Pemilik           : identitas penjelajah & ringkasan progres.
 *   3. Destinasi Wisata  : gambar, nama, dan cap tiap wisata, 16 per halaman.
 *   -  School Visit      : daftar School Visit (badge dan foto), tepat setelah destinasi.
 *   4. Halaman wisata    : per wisata, otomatis lanjut ke halaman berikutnya bila
 *                          badge / photobooth tidak muat (lihat paginateVenue).
 *   5. Cover belakang    : ungu Kidversa dengan Eduventure QR.
 *
 * Semua tampilan memakai halaman A4 yang sama: buku dua halaman di layar lebar,
 * satu halaman geser di HP (JourneyPhoneBook), dan PDF.
 */

const DIR_COLS = 4;
const DIR_ROWS = 4;
const DIR_PER_PAGE = DIR_COLS * DIR_ROWS;
const SPREAD_MIN_WIDTH = 900;

function initials(name) {
  return String(name || 'P')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');
}

export function schoolVisitToVenue(v) {
  const list = v.missionList || [];
  const doneCount = list.filter((m) => m.stars > 0).length;
  const maxStars = v.maxStars || list.length * 5;
  const earned = list.length > 0 && doneCount === list.length;
  return {
    key: v.key,
    name: v.title || 'Kidversa School Visit',
    city: v.schoolName || 'Di Sekolah',
    kind: 'School Visit',
    color: v.stampColor || '#4E1D69',
    stampUrl: null,
    coverUrl: null,
    isSchoolVisit: true,
    stars: v.stars || 0,
    maxStars,
    visited: true,
    visitDates: v.visitDate ? [v.visitDate] : [],
    photos: (v.photos || []).map((ph, i) => ({
      id: ph.id || `sv-${v.key}-${i}`,
      url: ph.url,
    })),
    entries: [{
      key: v.key,
      sipNo: `SIP/SV/${String(v.key || '').replace(/\D/g, '').padStart(4, '0')}`,
      programId: v.programCode || v.key,
      programName: v.title || 'Kidversa School Visit',
      visitDate: v.visitDate,
      stampColor: v.stampColor || '#4E1D69',
      badgeColor: v.stampColor || '#4E1D69',
      badgeName: v.bestBadges && v.bestBadges.length ? v.bestBadges[0] : 'Bintang School Visit',
      badgeEarned: earned,
      capStamped: true,
      capAt: v.visitDate,
      capBy: v.guideName || 'Guru Pemandu Kidversa',
      missionsTotal: list.length,
      missionsDone: doneCount,
      missions: list.map((m, i) => ({
        id: m.id || i,
        name: m.name,
        badgeName: m.badgeName || m.name,
        stage: m.stars ? `${m.stars}/5 bintang · ${m.starLabel || ''}` : 'Belum dinilai',
        description: m.note || '',
        color: m.color || v.stampColor || '#4E1D69',
        badgeUrl: m.badgeUrl || null,
        inProgram: true,
        done: Boolean(m.stars > 0),
      })),
    }],
  };
}

function exploreToVenue(v) {
  return {
    key: v.key,
    venueCode: v.venueCode || '',
    name: v.venueName || v.name || 'Wisata Eduventure',
    city: v.city || '',
    kind: v.kind || 'Wisata Edukasi',
    color: v.color || '#4E1D69',
    stampUrl: v.stampUrl || null,
    coverUrl: v.coverUrl || null,
    isExplore: true,
    visited: false,
    visitDates: [],
    photos: [],
    programs: v.programs || [],
    missions: v.missions || [],
    entries: [],
  };
}

function previewVenue() {
  return {
    key: 'preview',
    name: 'Kidversa Eduventure',
    city: 'Menunggu Kunjungan Pertama',
    kind: 'Wisata Edukasi',
    color: '#4e1d69',
    stampUrl: null,
    coverUrl: null,
    isPreview: true,
    visited: false,
    visitDates: [],
    photos: [],
    entries: [],
  };
}

function bookParts(book) {
  const visited = book.venues || [];
  const schoolVisits = (book.schoolVisits || []).map(schoolVisitToVenue);
  const explore = (book.explore || []).map(exploreToVenue);
  const destinations = [...visited, ...explore];
  const venues = destinations.length || schoolVisits.length ? destinations : [previewVenue()];
  const logos = destinations.map((v) => ({
    key: v.key,
    name: v.name || v.venueName || 'Wisata',
    color: v.color || '#4e1d69',
    logoRaw: v.coverUrl || null,
    capRaw: v.visited ? v.stampUrl || null : null,
  }));
  return { schoolVisits, venues, logos };
}

/** Kunci yang boleh dipakai tautan untuk membuka halaman wisata. */
const venueKeys = (v) => [v.key, ...(v.entries || []).map((e) => e.key)];

/** Bagi daftar School Visit ke halaman A4 menurut tinggi tiap baris (satuan mm). */
function chunkSchoolVisits(list) {
  const pages = [];
  let current = [];
  let used = 0;
  list.forEach((v) => {
    const height = 26 + Math.ceil(v.entries[0].missions.length / 5) * 30;
    if (current.length && used + height > 230) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(v);
    used += height;
  });
  if (current.length) pages.push(current);
  return pages;
}

/** Foto School Visit di halaman sendiri: 9 foto per halaman, dikelompokkan per kunjungan. */
function chunkSchoolVisitPhotos(list) {
  const pages = [];
  let current = [];
  let used = 0;
  list.filter((v) => v.photos.length).forEach((v) => {
    for (let i = 0; i < v.photos.length; i += 9) {
      const photos = v.photos.slice(i, i + 9);
      const height = 14 + Math.ceil(photos.length / 3) * 44;
      if (current.length && used + height > 230) {
        pages.push(current);
        current = [];
        used = 0;
      }
      current.push({ key: `${v.key}-${i}`, name: v.name, photos });
      used += height;
    }
  });
  if (current.length) pages.push(current);
  return pages;
}

function buildPages(book) {
  const holder = book.holder || {};
  const { schoolVisits, venues: venuesForPages, logos } = bookParts(book);

  const interior = [{ type: 'identity', key: 'identity', label: 'Pemilik' }];

  const dirChunks = [];
  for (let i = 0; i < logos.length; i += DIR_PER_PAGE) dirChunks.push(logos.slice(i, i + DIR_PER_PAGE));
  if (!dirChunks.length) dirChunks.push([]);
  dirChunks.forEach((items, idx) => {
    interior.push({
      type: 'directory',
      key: `directory-${idx}`,
      label: dirChunks.length > 1 ? `Destinasi Wisata ${idx + 1}` : 'Destinasi Wisata',
      items,
      cont: idx > 0,
    });
  });

  chunkSchoolVisits(schoolVisits).forEach((visits, idx) => {
    interior.push({
      type: 'schoolvisit',
      key: `schoolvisit-${idx}`,
      label: 'School Visit',
      visits,
      keys: visits.flatMap(venueKeys),
      cont: idx > 0,
    });
  });

  chunkSchoolVisitPhotos(schoolVisits).forEach((groups, idx) => {
    interior.push({ type: 'svphotos', key: `svphotos-${idx}`, label: 'Foto School Visit', groups, cont: idx > 0 });
  });

  venuesForPages.forEach((v) => {
    paginateVenue(v, holder).forEach((page) => {
      interior.push({
        type: 'venue',
        key: `${v.key}-p${page.part}`,
        venueKey: v.key,
        label: page.parts > 1 ? `${v.name || 'Wisata'} (${page.part}/${page.parts})` : (v.name || 'Wisata'),
        venue: v,
        page,
      });
    });
  });

  interior.forEach((p, i) => { p.pageNo = i + 1; });

  // Buku fisik: jumlah halaman harus genap agar cover belakang jatuh di sisi luar.
  // Halaman kosong (sisi dalam cover belakang) hanya untuk tampilan layar, tidak dicetak.
  if (interior.length % 2 === 1) {
    interior.push({ type: 'blank', key: 'blank', label: 'Sisi dalam cover belakang', isFiller: true });
  }

  return [
    { type: 'cover', key: 'cover', label: 'Cover' },
    ...interior,
    { type: 'back', key: 'back', label: 'Cover Belakang' },
  ];
}

/* ------------------------------------------------------------------ halaman */

function PaperPage({ pageNo, children }) {
  return (
    <div className="jb-page jb-paper">
      <div className="jb-content">{children}</div>
      <div className="jb-folio">
        <span>Kidversa Eduventure Journey Digital</span>
        <b>{pageNo}</b>
      </div>
    </div>
  );
}

function IdentityPage({ holder, stats, pageNo }) {
  return (
    <PaperPage pageNo={pageNo}>
      <span className="jb-kicker">Pemilik Eduventure Journey</span>
      <h2 className="jb-title">Identitas Penjelajah</h2>

      <div className="jb-id">
        <div className="jb-id-photo">
          {holder.photo
            ? <img src={holder.photo} alt={`Foto ${holder.firstName || holder.name || 'penjelajah'}`} draggable={false} />
            : <span>{initials(holder.name)}</span>}
        </div>
        <dl className="jb-id-fields">
          <div className="is-wide"><dt>Nama Pemilik</dt><dd>{holder.name || '-'}</dd></div>
          <div><dt>Peringkat</dt><dd>{holder.rank || 'Calon Penjelajah'}</dd></div>
          <div><dt>Usia</dt><dd>{holder.ageLabel || '-'}</dd></div>
          <div className="is-wide"><dt>Sekolah / Keterangan</dt><dd>{holder.schoolName || holder.subtitle || 'Peserta Eduventure Kidversa'}</dd></div>
          <div><dt>No. Journey</dt><dd className="is-mono">{holder.journeyNo || '-'}</dd></div>
          <div><dt>Berlaku Sejak</dt><dd>{formatLong(holder.issuedAt)}</dd></div>
        </dl>
      </div>

      <dl className="jb-stats">
        <div><dd>{stats.visitedVenues || 0}</dd><dt>Wisata Dikunjungi</dt></div>
        <div><dd>{stats.caps || 0}</dd><dt>Total Kunjungan</dt></div>
        <div><dd>{stats.missionBadges || 0}</dd><dt>Badge Wahana</dt></div>
        <div><dd>{stats.programBadges || 0}</dd><dt>Badge Wisata</dt></div>
      </dl>

      <section className="jb-guide">
        <h4>Isi Buku Ini</h4>
        <ol>
          <li><b>Destinasi Wisata</b> memuat logo setiap wisata Eduventure.</li>
          <li><b>Halaman wisata</b> memuat tanggal kunjungan, badge misi, dan dokumentasi photobooth.</li>
          <li><b>Eduventure QR</b> di cover belakang membuka versi digital buku ini.</li>
        </ol>
      </section>

      {holder.nextRank ? (
        <p className="jb-next-rank">
          Kumpulkan <b>{holder.nextRank.badgesNeeded} badge</b> lagi untuk mencapai peringkat <b>{holder.nextRank.label}</b>.
        </p>
      ) : null}
    </PaperPage>
  );
}

function DirLogo({ item }) {
  const [broken, setBroken] = useState(false);
  const src = item.logoRaw && !broken ? api.publicAssetUrl(item.logoRaw) : '';
  return (
    <li className="jb-dir-tile" data-venue={item.key}>
      <span className={`jb-dir-art ${item.capRaw ? 'is-stamped' : ''}`}>
        {src
          ? <img src={src} alt={`Gambar ${item.name}`} onError={() => setBroken(true)} draggable={false} />
          : <VenueMarkIcon color={item.color} />}
        {item.capRaw ? (
          <span className="jb-dir-cap">
            <img src={api.publicAssetUrl(item.capRaw)} alt={`Cap ${item.name}`} onError={(e) => { e.currentTarget.parentElement.hidden = true; }} draggable={false} />
          </span>
        ) : null}
      </span>
      <b>{item.name}</b>
    </li>
  );
}

function DirectoryPage({ page }) {
  return (
    <PaperPage pageNo={page.pageNo}>
      <span className="jb-kicker">Eduventure Kidversa</span>
      <h2 className="jb-title">Destinasi Wisata{page.cont ? <span> (lanjutan)</span> : null}</h2>
      {page.items.length ? (
        <ul className="jb-dir">
          {page.items.map((item) => <DirLogo key={item.key} item={item} />)}
        </ul>
      ) : (
        <p className="jb-muted">Belum ada wisata Eduventure yang terdaftar.</p>
      )}
    </PaperPage>
  );
}

function SchoolVisitListPage({ page }) {
  return (
    <PaperPage pageNo={page.pageNo}>
      <span className="jb-kicker">Eduventure Kidversa</span>
      <h2 className="jb-title">School Visit{page.cont ? <span> (lanjutan)</span> : null}</h2>
      <ul className="jb-sv">
        {page.visits.map((v) => {
          const entry = v.entries[0];
          return (
            <li key={v.key}>
              <div className="jb-sv-head">
                <div>
                  <strong>{v.name}</strong>
                  <span>{[dateRange(v.visitDates), v.city].filter(Boolean).join(' · ')}</span>
                </div>
                {entry.badgeEarned
                  ? <DigitalFinishStamp date={entry.visitDate} />
                  : <b>{entry.missionsDone}/{entry.missionsTotal}</b>}
              </div>
              <ul className="jb-sv-badges">
                {entry.missions.map((m, i) => (
                  <li key={m.id || i}>
                    <MiniBadge mission={m} index={i} done={m.done} />
                    <span>{m.badgeName || m.name}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </PaperPage>
  );
}

function SchoolVisitPhotoPage({ page }) {
  return (
    <PaperPage pageNo={page.pageNo}>
      <span className="jb-kicker">Dokumentasi Photobooth</span>
      <h2 className="jb-title">School Visit{page.cont ? <span> (lanjutan)</span> : null}</h2>
      {page.groups.map((g) => (
        <section key={g.key} className="jb-sv-group">
          <h4>{g.name}</h4>
          <div className="jb-sv-photos">
            {g.photos.map((ph, i) => <img key={ph.id || i} src={photoSrc(ph)} alt={`Foto ${i + 1} ${g.name}`} draggable={false} />)}
          </div>
        </section>
      ))}
    </PaperPage>
  );
}

function PageContent({ page, book, shareUrl }) {
  const holder = book.holder || {};
  if (page.type === 'cover') return <CoverPage holder={holder} />;
  if (page.type === 'identity') return <IdentityPage holder={holder} stats={book.stats || {}} pageNo={page.pageNo} />;
  if (page.type === 'directory') return <DirectoryPage page={page} />;
  if (page.type === 'schoolvisit') return <SchoolVisitListPage page={page} />;
  if (page.type === 'svphotos') return <SchoolVisitPhotoPage page={page} />;
  if (page.type === 'venue') {
    return (
      <PaperPage pageNo={page.pageNo}>
        <JourneyVenuePage venue={page.venue} holder={holder} page={page.page} />
      </PaperPage>
    );
  }
  if (page.type === 'back') return <BackCoverPage holder={holder} shareUrl={shareUrl} />;
  if (page.type === 'blank') return <div className="jb-page jb-paper" />;
  return null;
}

/** Bingkai A4: container query, jadi 1 mm = lebar bingkai / 210 di layar maupun cetak. */
function A4Sheet({ page, book, shareUrl, className = '' }) {
  return (
    <div className={`jb-frame ${className}`} aria-label={page.label}>
      <PageContent page={page} book={book} shareUrl={shareUrl} />
    </div>
  );
}

function waitForImages(root, timeout = 6000) {
  if (!root) return Promise.resolve();
  const imgs = [...root.querySelectorAll('img')].filter((img) => !img.complete);
  if (!imgs.length) return Promise.resolve();
  return Promise.race([
    Promise.all(imgs.map((img) => new Promise((res) => {
      img.addEventListener('load', res, { once: true });
      img.addEventListener('error', res, { once: true });
    }))),
    new Promise((res) => window.setTimeout(res, timeout)),
  ]);
}

/* ------------------------------------------------------------------ buku 3D */

const FLIP_MS = 1000;

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduce(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return reduce;
}

/**
 * Satu sisi bentangan (kiri / kanan). Lapisan bayangan (lipatan tengah,
 * bayangan lembar yang sedang dibalik) hanya untuk layar dan tidak bisa diklik.
 */
function BookHalf({ side, page, role = '', book, shareUrl }) {
  if (!page) return null;
  const isPaper = page.type !== 'cover' && page.type !== 'back';
  return (
    <div className={`jb-half is-${side} ${role}`}>
      <A4Sheet page={page} book={book} shareUrl={shareUrl} />
      {isPaper ? <i className="jb-gutter" aria-hidden="true" /> : null}
      {role ? <i className="jb-cast" aria-hidden="true" /> : null}
    </div>
  );
}

/** Lembar yang sedang dibalik: sisi depan & sisi belakang. */
function TurningLeaf({ front, back, dir, book, shareUrl, onDone }) {
  const handleEnd = (e) => {
    if (e.target === e.currentTarget) onDone();
  };
  return (
    <div className={`jb-leaf is-${dir}`} onAnimationEnd={handleEnd} aria-hidden="true">
      <div className="jb-leaf-face is-front">
        {front ? <A4Sheet page={front} book={book} shareUrl={shareUrl} /> : null}
        <i className="jb-shade" />
      </div>
      <div className="jb-leaf-face is-back">
        {back ? <A4Sheet page={back} book={book} shareUrl={shareUrl} /> : null}
        <i className="jb-shade" />
      </div>
    </div>
  );
}

export default function JourneyBook({ book, shareUrl = '', canBuy = false, startKey = null }) {
  const pages = useMemo(() => buildPages(book), [book]);
  const N = pages.length; // selalu genap
  const lastSpread = N / 2;
  const singleList = useMemo(() => pages.map((_, i) => i).filter((i) => !pages[i].isFiller), [pages]);
  const printable = singleList.length;

  const wrapRef = useRef(null);
  const printRef = useRef(null);
  const pendingRef = useRef(null);
  const reduceMotion = usePrefersReducedMotion();
  const [isSpread, setIsSpread] = useState(() => typeof window === 'undefined' || window.innerWidth >= SPREAD_MIN_WIDTH);
  const [pageIdx, setPageIdx] = useState(0);
  const [anim, setAnim] = useState(null); // { from, to, dir, spread }
  const [printMode, setPrintMode] = useState(null); // null | 'button' | 'shortcut'

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => setIsSpread(el.clientWidth >= SPREAD_MIN_WIDTH);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* posisi: indeks bentangan (layar lebar) atau indeks halaman (layar sempit) */
  const posOf = useCallback((p) => {
    if (isSpread) return Math.ceil(p / 2);
    const i = singleList.findIndex((x) => x >= p);
    return i < 0 ? singleList.length - 1 : i;
  }, [isSpread, singleList]);
  const anchorOf = useCallback((pos) => {
    if (isSpread) return pos === 0 ? 0 : Math.min(N - 1, pos * 2 - 1);
    return singleList[pos];
  }, [isSpread, singleList, N]);
  const maxPos = isSpread ? lastSpread : singleList.length - 1;
  const cur = posOf(pageIdx);

  // Ref diperbarui seketika agar klik beruntun (sebelum render ulang) tetap terhitung.
  const curRef = useRef(cur);
  const animRef = useRef(anim);
  curRef.current = cur;
  animRef.current = anim;

  const navigateTo = useCallback((target) => {
    const t = Math.max(0, Math.min(maxPos, target));
    if (animRef.current) { pendingRef.current = t; return; }
    const from = curRef.current;
    if (t === from) return;
    const next = reduceMotion ? null : { from, to: t, dir: t > from ? 'fwd' : 'back', spread: isSpread };
    animRef.current = next;
    curRef.current = t;
    setAnim(next);
    setPageIdx(anchorOf(t));
  }, [anchorOf, isSpread, maxPos, reduceMotion]);

  const finishAnim = useCallback(() => { animRef.current = null; setAnim(null); }, []);

  // Cadangan bila animationend tidak terpicu (tab tersembunyi, dsb.).
  useEffect(() => {
    if (!anim) return undefined;
    const t = window.setTimeout(finishAnim, FLIP_MS + 400);
    return () => window.clearTimeout(t);
  }, [anim, finishAnim]);

  // Jalankan navigasi yang diminta saat lembar masih berbalik.
  useEffect(() => {
    if (anim || pendingRef.current == null) return;
    const t = pendingRef.current;
    pendingRef.current = null;
    navigateTo(t);
  }, [anim, navigateTo]);

  // Ganti mode layar: hentikan animasi yang sedang berjalan.
  useEffect(() => { setAnim(null); pendingRef.current = null; }, [isSpread]);

  // Data diperbarui otomatis (badge baru): tetap di halaman yang sedang dibuka.
  const pagesRef = useRef(pages);
  useEffect(() => {
    const before = pagesRef.current;
    pagesRef.current = pages;
    if (before === pages) return;
    setPageIdx((i) => {
      const idx = before[i] ? pages.findIndex((p) => p.key === before[i].key) : -1;
      return idx >= 0 ? idx : Math.min(i, pages.length - 1);
    });
  }, [pages]);

  // Kembali ke sampul / lembar yang diminta hanya saat pemilik atau tujuan berganti.
  const owner = (book.holder && (book.holder.journeyNo || book.holder.name)) || '';
  useEffect(() => {
    setAnim(null);
    pendingRef.current = null;
    if (!startKey) { setPageIdx(0); return; }
    const idx = pagesRef.current.findIndex((p) => p.key === startKey
      || p.venueKey === startKey
      || (p.keys || []).includes(startKey)
      || (p.venue && (p.venue.entries || []).some((e) => e.key === startKey)));
    setPageIdx(idx >= 0 ? idx : 0);
  }, [startKey, owner]);

  const stepPrev = useCallback(() => navigateTo((pendingRef.current ?? curRef.current) - 1), [navigateTo]);
  const stepNext = useCallback(() => navigateTo((pendingRef.current ?? curRef.current) + 1), [navigateTo]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = e.target && e.target.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target && e.target.isContentEditable)) return;
      if (e.key === 'ArrowRight') stepNext();
      if (e.key === 'ArrowLeft') stepPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepNext, stepPrev]);

  /* ---------- cetak: semua halaman dirender ke body hanya saat mencetak ---------- */

  const printBook = useCallback(() => {
    if (document.body.classList.contains('jb-printing')) return;
    setPrintMode('button');
  }, []);

  useEffect(() => {
    const before = () => {
      if (document.body.classList.contains('jb-printing')) return;
      document.body.classList.add('jb-printing');
      flushSync(() => setPrintMode('shortcut'));
    };
    window.addEventListener('beforeprint', before);
    return () => window.removeEventListener('beforeprint', before);
  }, []);

  useEffect(() => {
    if (!printMode) return undefined;
    document.body.classList.add('jb-printing');
    const title = document.title;
    const holderName = String((book.holder && book.holder.name) || 'Anak').replace(/[^\p{L}\p{N}]+/gu, '-');
    document.title = `Eduventure-Journey-${holderName}`;
    let alive = true;
    let fallback = 0;
    const finish = () => { if (alive) setPrintMode(null); };
    window.addEventListener('afterprint', finish);
    if (printMode === 'button') {
      const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
      Promise.all([fonts, waitForImages(printRef.current)]).then(() => {
        if (!alive) return;
        window.print();
        fallback = window.setTimeout(finish, 1000);
      });
    }
    return () => {
      alive = false;
      window.clearTimeout(fallback);
      window.removeEventListener('afterprint', finish);
      document.body.classList.remove('jb-printing');
      document.title = title;
    };
  }, [printMode]);

  /* ---------- isi bentangan ---------- */

  const leftOf = (s) => (s > 0 ? pages[2 * s - 1] : null);
  const rightOf = (s) => (2 * s < N ? pages[2 * s] : null);
  const visible = (p) => (p && !p.isFiller ? p : null);

  let stageContent = null;
  const sheetProps = { book, shareUrl };
  if (isSpread) {
    const a = anim && anim.spread ? anim : null;
    let left;
    let right;
    let leaf = null;
    if (!a) {
      left = <BookHalf side="left" page={leftOf(cur)} {...sheetProps} />;
      right = <BookHalf side="right" page={rightOf(cur)} {...sheetProps} />;
    } else if (a.dir === 'fwd') {
      left = <BookHalf side="left" page={leftOf(a.from)} role="is-land is-fwd" {...sheetProps} />;
      right = <BookHalf side="right" page={rightOf(a.to)} role="is-under is-fwd" {...sheetProps} />;
      leaf = <TurningLeaf dir="fwd" front={rightOf(a.from)} back={leftOf(a.to)} onDone={finishAnim} {...sheetProps} />;
    } else {
      left = <BookHalf side="left" page={leftOf(a.to)} role="is-under is-back" {...sheetProps} />;
      right = <BookHalf side="right" page={rightOf(a.from)} role="is-land is-back" {...sheetProps} />;
      leaf = <TurningLeaf dir="back" front={rightOf(a.to)} back={leftOf(a.from)} onDone={finishAnim} {...sheetProps} />;
    }
    const closedFront = cur === 0;
    const closedBack = cur === lastSpread;
    const stackL = Math.min(12, cur * 1.2);
    const stackR = Math.min(12, (lastSpread - cur) * 1.2);
    stageContent = (
      <div className="jb-book-shell">
        <div
          className={`jb-book ${closedFront ? 'is-closed-front' : ''} ${closedBack ? 'is-closed-back' : ''} ${a ? 'is-turning' : ''}`}
          style={{
            '--shift': closedFront ? '-25%' : closedBack ? '25%' : '0%',
            '--stack-l': `${closedFront ? 0 : stackL}px`,
            '--stack-r': `${closedBack ? 0 : stackR}px`,
            '--flip-ms': `${FLIP_MS}ms`,
          }}
        >
          {left}
          {right}
          {leaf}
        </div>
      </div>
    );
  }

  /* ---------- toolbar ---------- */

  const shown = isSpread
    ? [leftOf(cur), rightOf(cur)].map(visible).filter(Boolean)
    : [pages[singleList[cur]]];
  const numOf = (p) => singleList.indexOf(pages.indexOf(p)) + 1;
  const indicator = shown.length > 1
    ? `Halaman ${numOf(shown[0])}-${numOf(shown[1])} dari ${printable}`
    : `Halaman ${numOf(shown[0])} dari ${printable}`;
  const atStart = cur <= 0;
  const atEnd = cur >= maxPos;
  const nextLabel = isSpread && cur === 0 ? 'Buka Buku' : 'Berikutnya';
  const prevLabel = isSpread && cur === 1 ? 'Tutup Buku' : 'Sebelumnya';

  const jumpOptions = useMemo(() => {
    const seen = new Set();
    return pages
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => {
        if (p.isFiller) return false;
        const k = p.type === 'venue' ? `v:${p.venueKey}` : (['directory', 'schoolvisit', 'svphotos'].includes(p.type) ? p.type : p.key);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map(({ p, i }) => ({
        value: i,
        label: p.type === 'venue' ? (p.venue.name || 'Wisata') : (p.type === 'directory' ? 'Destinasi Wisata' : p.label),
        group: p.type === 'venue' ? 'Wisata' : 'Buku',
      }));
  }, [pages]);
  const firstShown = shown[0] ? pages.indexOf(shown[0]) : 0;
  const currentJump = jumpOptions.reduce((acc, o) => (o.value <= firstShown ? o.value : acc), 0);

  return (
    <div ref={wrapRef} className={`jb-wrap ${isSpread ? 'is-spread' : 'is-single'}`}>
      {!isSpread ? (
        <JourneyPhoneBook
          pages={pages.filter((p) => !p.isFiller)}
          renderPage={(p) => <A4Sheet page={p} book={book} shareUrl={shareUrl} />}
          startKey={startKey}
          owner={owner}
          canBuy={canBuy}
          onPrint={printBook}
          printing={Boolean(printMode)}
        />
      ) : (
      <>
      <div className="jb-toolbar">
        <div className="jb-toolbar-nav">
          <button type="button" className="btn btn-ghost btn-sm" onClick={stepPrev} disabled={atStart} aria-label="Halaman sebelumnya">
            {prevLabel}
          </button>
          <button type="button" className={`btn btn-sm ${isSpread && cur === 0 ? 'btn-primary' : 'btn-ghost'}`} onClick={stepNext} disabled={atEnd} aria-label="Halaman berikutnya">
            {nextLabel}
          </button>
          <span className="jb-indicator" aria-live="polite">{indicator}</span>
        </div>

        <label className="jb-jump">
          <span>Buka</span>
          <select value={currentJump} onChange={(e) => navigateTo(posOf(Number(e.target.value)))}>
            <optgroup label="Buku">
              {jumpOptions.filter((o) => o.group === 'Buku' && o.label !== 'Cover Belakang').map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </optgroup>
            {jumpOptions.some((o) => o.group === 'Wisata') ? (
              <optgroup label="Halaman Wisata">
                {jumpOptions.filter((o) => o.group === 'Wisata').map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Penutup">
              <option value={N - 1}>Cover Belakang</option>
            </optgroup>
          </select>
        </label>

        <div className="jb-toolbar-actions">
          {canBuy ? <a className="btn btn-primary btn-sm" href="/tiket/beli">Pesan Eduventure</a> : null}
          <button type="button" className="btn btn-primary btn-sm" onClick={printBook} disabled={Boolean(printMode)}>
            {printMode ? 'Menyiapkan...' : 'Unduh PDF'}
          </button>
        </div>
      </div>

      <div className="jb-stage">{stageContent}</div>
      </>
      )}

      {printMode && typeof document !== 'undefined'
        ? createPortal(
          <div className="jb-print-root" ref={printRef} aria-hidden="true">
            {/* Ditaruh di akhir body agar menang atas @page bermargin milik cetak rapot. */}
            <style>{'@page { size: A4 portrait; margin: 0; }'}</style>
            {pages.filter((p) => !p.isFiller).map((p) => (
              <A4Sheet key={`pr-${p.key}`} page={p} book={book} shareUrl={shareUrl} className="jb-print-sheet" />
            ))}
          </div>,
          document.body,
        )
        : null}
    </div>
  );
}
