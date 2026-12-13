import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import api from '../api/client.js';
import PassportStamp from '../components/passport/PassportStamp.jsx';
import '../styles/landing.css';

// Peta tiket cukup berat: dimuat terpisah dan baru dipasang saat mendekati layar.
const TicketMapSection = lazy(() => import('../components/ticket/TicketMapSection.jsx'));

/**
 * LandingPage - beranda publik "Nino Nina Eduventure". Putih penuh, tanpa animasi.
 *
 * Ringkas: judul merek -> 4 fitur utama -> wisata -> journey -> cara kerja ->
 * untuk siapa -> toko & member -> ajakan. Kalimat pendek dan sopan.
 * Hanya endpoint publik:
 *   GET /public/venues  wisata & peta
 *   GET /store/catalog  etalase toko
 *
 * Animasi ringan: hanya transform/opacity (dipercepat GPU), satu
 * IntersectionObserver untuk efek muncul, tanpa listener scroll, dan
 * semuanya berhenti bila pengguna memilih "kurangi gerakan".
 */

const NAME = 'Nino Nina Eduventure';

function Icon({ name, size = 22 }) {
  const p = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
  };
  switch (name) {
    case 'map': return <svg {...p}><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14M15 6v14" /></svg>;
    case 'ticket': return <svg {...p}><path d="M3 8a2 2 0 002-2h14a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H5a2 2 0 00-2-2v-2a2 2 0 000-4V8z" /><path d="M14 6v12" strokeDasharray="2 2.5" /></svg>;
    case 'book': return <svg {...p}><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5z" /><path d="M4 19a2 2 0 012-2h13" /><path d="M10 7h5" /></svg>;
    case 'star': return <svg {...p}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z" /></svg>;
    case 'camera': return <svg {...p}><path d="M3 8h4l2-3h6l2 3h4v11H3V8z" /><circle cx="12" cy="13" r="3.5" /></svg>;
    case 'school': return <svg {...p}><path d="M4 21V9l8-5 8 5v12" /><path d="M9 21v-6h6v6" /><path d="M2 21h20" /></svg>;
    case 'heart': return <svg {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" /></svg>;
    case 'compass': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" /></svg>;
    case 'user': return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;
    case 'bag': return <svg {...p}><path d="M5 8h14l-1 13H6L5 8z" /><path d="M9 8V6a3 3 0 016 0v2" /></svg>;
    case 'key': return <svg {...p}><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3M15 8l2 2" /></svg>;
    case 'lock': return <svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>;
    case 'arrow': return <svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case 'check': return <svg {...p} strokeWidth={2.4}><path d="M5 12l5 5L20 7" /></svg>;
    default: return null;
  }
}

function Logo({ light = false }) {
  return (
    <a className={`nn-brand ${light ? 'is-light' : ''}`} href="/" aria-label={`${NAME} - beranda`}>
      <span className="nn-brand-mark" aria-hidden="true">
        <img src="/ninonina-96.jpeg" alt="" width="40" height="40" />
      </span>
      <span className="nn-brand-text">
        <strong>Nino Nina</strong>
        <span>Eduventure</span>
      </span>
    </a>
  );
}

function rupiah(value) {
  return `Rp${Number(value || 0).toLocaleString('id-ID')}`;
}

const FALLBACK_ITEMS = [
  { code: 'MRC-TAS-KIT', name: 'Tas Siaga Bencana Mini', category: 'Media Pembelajaran', price: 185000 },
  { code: 'MRC-KARTU', name: 'Set Kartu & Poster Simulasi', category: 'Media Pembelajaran', price: 95000 },
  { code: 'MRC-LANYARD', name: 'Lanyard & Pin Duta Siaga', category: 'Aksesoris', price: 65000 },
  { code: 'MRC-ROMPI', name: 'Rompi Edukasi Siaga', category: 'Atribut', price: 150000 },
];

const FEATURES = [
  { key: 'wisata', icon: 'map', title: 'Wisata edukasi', text: 'Pilih wisata dan pesan tiket untuk rombongan.', href: '#wisata', cta: 'Lihat wisata' },
  { key: 'journey', icon: 'book', title: 'Eduventure Journey', text: 'Cap, badge, dan foto anak tersimpan rapi.', href: '/orang-tua', cta: 'Buka journey' },
  { key: 'visit', icon: 'school', title: 'School Visit', text: 'Pemandu kami datang ke sekolah Anda.', href: '/school-visit', cta: 'Lihat program' },
  { key: 'toko', icon: 'bag', title: 'Toko & member', text: 'Perlengkapan belajar dengan harga hemat.', href: '/toko', cta: 'Buka toko' },
];

const STEPS = [
  { icon: 'ticket', title: 'Pesan tiket', text: 'Pilih wisata dan tanggalnya.' },
  { icon: 'compass', title: 'Bertualang', text: 'Anak menjalankan misi yang seru.' },
  { icon: 'book', title: 'Tersimpan', text: 'Cap dan foto masuk ke journey anak.' },
];

const ROLES = [
  { key: 'ortu', icon: 'heart', title: 'Orang tua', text: 'Lihat petualangan anak kapan saja.', href: '/orang-tua', cta: 'Masuk' },
  { key: 'sekolah', icon: 'school', title: 'Sekolah', text: 'Daftarkan sekolah dan kelas Anda.', href: '/daftar/sekolah', cta: 'Daftar' },
  { key: 'wisata', icon: 'map', title: 'Pengelola wisata', text: 'Kelola tiket dan kunjungan.', href: '/pengelola-wisata', cta: 'Masuk' },
  { key: 'pengajar', icon: 'user', title: 'Guru', text: 'Pesan tiket untuk kelas Anda.', href: '/masuk', cta: 'Masuk' },
];

const TIERS = [
  { code: 'silver', name: 'Silver', price: 100000, months: 3, perks: ['Diskon toko 10%', 'Diskon pelatihan 15%'] },
  { code: 'gold', name: 'Gold', price: 200000, months: 6, perks: ['Diskon toko 20%', 'Diskon pelatihan 30%'], featured: true },
  { code: 'platinum', name: 'Platinum', price: 350000, months: 12, perks: ['Diskon toko 30%', 'Diskon pelatihan 50%'] },
];

/** Efek muncul saat masuk layar: satu observer untuk seluruh halaman. */
function useReveal(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const nodes = root.querySelectorAll('.nn-reveal:not(.is-in)');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) {
      nodes.forEach((n) => n.classList.add('is-in'));
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  });
}

/** true sekali saat elemen mendekati layar (untuk memuat peta belakangan). */
function useNear(ref, margin = '400px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    if (!('IntersectionObserver' in window)) { setNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: margin });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near, ref, margin]);
  return near;
}

function SectionHead({ kicker, title, sub, center = false, id, light = false }) {
  return (
    <div className={`nn-head nn-reveal ${center ? 'is-center' : ''} ${light ? 'is-light' : ''}`}>
      <span className="nn-kicker">{kicker}</span>
      <h2 className="nn-h2" id={id}>{title}</h2>
      {sub ? <p className="nn-sub">{sub}</p> : null}
    </div>
  );
}

export default function LandingPage() {
  const rootRef = useRef(null);
  const mapRef = useRef(null);
  const sentinelRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [venues, setVenues] = useState(null);
  const [items, setItems] = useState(FALLBACK_ITEMS);
  const mapNear = useNear(mapRef);
  useReveal(rootRef);

  useEffect(() => {
    document.title = `${NAME} - Petualangan belajar anak`;
    const controller = new AbortController();
    api.publicVenues({}, controller.signal)
      .then((data) => setVenues(Array.isArray(data.venues) ? data.venues : []))
      .catch(() => setVenues([]));
    api.storeCatalog(controller.signal)
      .then((data) => { if (Array.isArray(data.items) && data.items.length) setItems(data.items); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Navigasi berubah solid setelah hero lewat (tanpa listener scroll).
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const featured = (venues || []).slice(0, 3);

  return (
    <div className="nn" ref={rootRef}>
      <a href="#konten" className="nn-skip">Lewati ke konten utama</a>

      <header className={`nn-nav ${scrolled ? 'is-solid' : ''} ${menuOpen ? 'is-open' : ''}`}>
        <div className="nn-wrap nn-nav-inner">
          <Logo />
          <nav className="nn-nav-links" aria-label="Navigasi beranda" onClick={() => setMenuOpen(false)}>
            <a href="#fitur">Fitur</a>
            <a href="#wisata">Wisata</a>
            <a href="#eduventure-journey">Journey</a>
            <a href="/school-visit">School Visit</a>
            <a href="#toko">Toko</a>
            <span className="nn-nav-mobile-cta">
              <a className="nn-btn is-ghost" href="/masuk">Masuk</a>
              <a className="nn-btn is-primary" href="/daftar/user">Daftar</a>
            </span>
          </nav>
          <div className="nn-nav-cta">
            <a className="nn-btn is-ghost" href="/masuk">Masuk</a>
            <a className="nn-btn is-primary" href="/daftar/user">Daftar</a>
          </div>
          <button type="button" className="nn-burger" aria-label="Buka menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <span /><span />
          </button>
        </div>
      </header>

      <main id="konten">
        {/* ------------------------------------------------------------ HERO */}
        <section className="nn-hero">
          <div className="nn-wrap nn-hero-grid">
            <div className="nn-hero-copy">
              <span className="nn-eyebrow">
                <i /> Wisata edukasi untuk anak
              </span>
              <h1 className="nn-h1">
                Nino Nina <em>Eduventure</em>
              </h1>
              <p className="nn-lead">
                Belajar sambil bertualang, dengan cara yang seru dan aman.
              </p>
              <div className="nn-hero-cta">
                <a className="nn-btn is-primary is-lg" href="#wisata">Cari wisata <Icon name="arrow" size={18} /></a>
                <a className="nn-btn is-soft is-lg" href="#fitur">Lihat fitur</a>
              </div>
            </div>
          </div>
          <div ref={sentinelRef} className="nn-sentinel" aria-hidden="true" />
        </section>

        {/* ----------------------------------------------------------- FITUR */}
        <section className="nn-section nn-features-sec" id="fitur" aria-labelledby="judul-fitur">
          <div className="nn-wrap">
            <SectionHead id="judul-fitur" kicker="Fitur" title="Semua dalam satu tempat" center />
            <div className="nn-features">
              {FEATURES.map((f, i) => (
                <a key={f.key} href={f.href} className={`nn-feature is-${f.key} nn-reveal`} style={{ '--d': `${i * 80}ms` }}>
                  <span className="nn-feature-icon"><Icon name={f.icon} size={24} /></span>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                  <span className="nn-feature-cta">{f.cta} <Icon name="arrow" size={16} /></span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- WISATA */}
        <section className="nn-section nn-soft" id="wisata" aria-labelledby="judul-wisata">
          <div className="nn-wrap">
            <SectionHead id="judul-wisata" kicker="Wisata" title="Pilih wisata di dekat Anda" />

            {featured.length >= 3 ? (
              <div className="nn-venues">
                {featured.map((v, i) => (
                  <a key={v.code} className="nn-venue nn-reveal" style={{ '--d': `${i * 90}ms` }} href={`/tiket/wisata/${encodeURIComponent(v.code)}`}>
                    <span className="nn-venue-img">
                      {v.coverUrl ? <img src={v.coverUrl} alt="" loading="lazy" decoding="async" /> : <span className="nn-venue-ph"><Icon name="map" size={34} /></span>}
                      {v.hasPhotobooth ? <span className="nn-venue-tag"><Icon name="camera" size={13} /> Photobooth</span> : null}
                    </span>
                    <span className="nn-venue-body">
                      <small>{v.kind || 'Wisata edukasi'}</small>
                      <strong>{v.name}</strong>
                      <span className="nn-venue-meta">
                        <span>{[v.city, v.province].filter(Boolean).join(', ') || 'Lokasi segera diisi'}</span>
                        {v.minPrice ? <b>Mulai {rupiah(v.minPrice)}</b> : null}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            ) : null}

            <div className="nn-map nn-reveal" ref={mapRef}>
              {mapNear ? (
                <Suspense fallback={<div className="nn-map-wait">Memuat peta...</div>}>
                  <TicketMapSection mapHeight={520} />
                </Suspense>
              ) : <div className="nn-map-wait">Memuat peta...</div>}
            </div>
          </div>
        </section>

        {/* ----------------------------------------- EDUVENTURE JOURNEY DIGITAL */}
        <section className="nn-section nn-passport" id="eduventure-journey" aria-labelledby="judul-eduventure-journey">
          <div className="nn-wrap nn-split">
            <div>
              <SectionHead
                id="judul-eduventure-journey"
                kicker="Eduventure Journey"
                title="Kenangan belajar anak, tersimpan rapi"
              />
              <ul className="nn-points">
                {[
                  ['lock', 'Cap terbuka saat berkunjung', 'Abu-abu dulu, berwarna setelah datang.'],
                  ['star', 'Badge di setiap misi', 'Didapat setiap kali misi selesai.'],
                  ['key', 'Satu kode untuk keluarga', 'Orang tua dan wali kelas bisa ikut melihat.'],
                ].map(([icon, t, d], i) => (
                  <li key={t} className="nn-reveal" style={{ '--d': `${i * 70}ms` }}>
                    <span className="nn-point-icon"><Icon name={icon} size={18} /></span>
                    <span><strong>{t}</strong><small>{d}</small></span>
                  </li>
                ))}
              </ul>
              <a className="nn-btn is-primary nn-reveal" href="/orang-tua">Daftarkan anak <Icon name="arrow" size={18} /></a>
            </div>

            <div className="nn-unlock nn-reveal" aria-label="Contoh cap terkunci dan terbuka">
              <div className="nn-unlock-card is-locked">
                <span className="nn-unlock-tag"><Icon name="lock" size={12} /> Terkunci</span>
                <div className="nn-unlock-stamp"><PassportStamp uid="lockA" title="Taman Sains" place="Jakarta" date="2026-12-12" color="#a99bbd" /></div>
                <small>Sebelum berkunjung</small>
              </div>
              <div className="nn-unlock-arrow"><Icon name="arrow" size={22} /></div>
              <div className="nn-unlock-card is-open">
                <span className="nn-unlock-tag is-ok"><Icon name="check" size={12} /> Didapat</span>
                <div className="nn-unlock-stamp"><PassportStamp uid="lockB" title="Taman Sains" place="Jakarta" date="2026-12-12" color="#1D4ED8" rotate={-8} /></div>
                <div className="nn-unlock-missions">
                  {['#0F766E', '#B45309', '#BE185D', '#4E1D69'].map((c, i) => (
                    <span key={c} style={{ '--c': c, '--d': `${600 + i * 120}ms` }} />
                  ))}
                </div>
                <small>Sesudah berkunjung</small>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- CARA KERJA */}
        <section className="nn-section nn-soft" aria-labelledby="judul-cara">
          <div className="nn-wrap">
            <SectionHead id="judul-cara" kicker="Cara kerja" title="Tiga langkah mudah" center />
            <ol className="nn-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="nn-step nn-reveal" style={{ '--d': `${i * 120}ms` }}>
                  <span className="nn-step-num">0{i + 1}</span>
                  <span className="nn-step-icon"><Icon name={s.icon} size={22} /></span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ------------------------------------------------------- UNTUK SIAPA */}
        <section className="nn-section" id="untuk" aria-labelledby="judul-untuk">
          <div className="nn-wrap">
            <SectionHead id="judul-untuk" kicker="Untuk siapa" title="Untuk keluarga, sekolah, dan wisata" />
            <div className="nn-roles">
              {ROLES.map((r, i) => (
                <a key={r.key} href={r.href} className={`nn-role is-${r.key} nn-reveal`} style={{ '--d': `${i * 80}ms` }}>
                  <span className="nn-role-icon"><Icon name={r.icon} size={22} /></span>
                  <h3>{r.title}</h3>
                  <p>{r.text}</p>
                  <span className="nn-role-cta">{r.cta} <Icon name="arrow" size={16} /></span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------- TOKO & MEMBER */}
        <section className="nn-section nn-soft" id="toko" aria-labelledby="judul-toko">
          <div className="nn-wrap">
            <div className="nn-row-head">
              <SectionHead id="judul-toko" kicker="Toko & member" title="Perlengkapan belajar, lebih hemat" />
              <a className="nn-btn is-ghost nn-reveal" href="/toko">Buka toko <Icon name="arrow" size={16} /></a>
            </div>
            <div className="nn-products">
              {items.slice(0, 4).map((item, i) => (
                <a key={item.code || item.id} className="nn-product nn-reveal" style={{ '--d': `${i * 70}ms` }} href="/toko">
                  <span className="nn-product-img">
                    {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" /> : <Icon name="bag" size={34} />}
                  </span>
                  <small>{item.category}</small>
                  <strong>{item.name}</strong>
                  <b>{rupiah(item.price)}</b>
                </a>
              ))}
            </div>
            <div className="nn-tiers">
              {TIERS.map((t, i) => (
                <article key={t.code} className={`nn-tier is-${t.code} ${t.featured ? 'is-featured' : ''} nn-reveal`} style={{ '--d': `${i * 90}ms` }}>
                  <header>
                    <h3>{t.name}</h3>
                    {t.featured ? <span>Favorit</span> : null}
                  </header>
                  <div className="nn-tier-price">{rupiah(t.price)}<small> / {t.months} bulan</small></div>
                  <ul>
                    {t.perks.map((p) => <li key={p}><Icon name="check" size={16} /> {p}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------------- CTA */}
        <section className="nn-section nn-final">
          <div className="nn-wrap">
            <div className="nn-cta nn-reveal">
              <div>
                <h2>Siap memulai petualangan?</h2>
                <p>Daftar gratis, lalu pilih wisata pertama.</p>
              </div>
              <div className="nn-cta-actions">
                <a className="nn-btn is-primary is-lg" href="/orang-tua">Daftarkan anak</a>
                <a className="nn-btn is-ghost is-lg" href="/daftar/sekolah">Daftarkan sekolah</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="nn-footer">
        <div className="nn-wrap">
          <div className="nn-footer-grid">
            <div className="nn-footer-brand">
              <Logo />
              <p>Belajar sambil bertualang untuk anak Indonesia.</p>
            </div>
            <div>
              <h4>Jelajah</h4>
              <ul>
                <li><a href="#wisata">Wisata edukasi</a></li>
                <li><a href="/school-visit">School Visit</a></li>
                <li><a href="/toko">Toko</a></li>
              </ul>
            </div>
            <div>
              <h4>Masuk</h4>
              <ul>
                <li><a href="/orang-tua">Orang tua</a></li>
                <li><a href="/kepala-sekolah">Kepala sekolah</a></li>
                <li><a href="/pengelola-wisata">Pengelola wisata</a></li>
                <li><a href="/masuk">Masuk</a></li>
              </ul>
            </div>
            <div>
              <h4>Mulai</h4>
              <ul>
                <li><a href="/daftar/user">Daftar akun</a></li>
                <li><a href="/daftar/sekolah">Daftar sekolah</a></li>
              </ul>
            </div>
          </div>
          <div className="nn-footer-copy">
            <span>&copy; {new Date().getFullYear()} {NAME}</span>
            <a href="/admin">Admin</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
