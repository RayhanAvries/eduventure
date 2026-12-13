import React, { useState } from 'react';
import api from '../../api/client.js';
import logoPutih from '../../assets/brand/kidversa_putih.png';
import logoUngu from '../../assets/brand/kidversa_ungu.png';
import { MiniBadge, MiniMedal } from '../journey/JourneyParts.jsx';
import PassportStamp from '../passport/PassportStamp.jsx';
import '../../styles/sip-card.css';

/**
 * SipCard - Kartu Surat Izin Petualang (SIP) satu kunjungan wisata.
 *
 * Ukuran kartu identitas standar 85,6 x 54 mm (landscape). Semua ukuran memakai
 * satuan --k (1 mm kartu, dari container query), jadi tampil sama di semua lebar.
 *
 * Desain (template, pola motif, warna, judul, gambar latar) dikelola Admin Kidversa
 * per wisata. Isi data pemegang kartu (nama penjelajah, nomor surat izin, dan
 * hari-tanggal-bulan-tahun kunjungan) dikelola otomatis oleh sistem dari data User / Orang Tua.
 */

export const SIP_TEMPLATES = [
  { key: 'klasik', label: 'Klasik' },
  { key: 'pita', label: 'Pita' },
  { key: 'bingkai', label: 'Bingkai' },
  { key: 'eksplorasi', label: 'Eksplorasi' },
  { key: 'kapsul', label: 'Kapsul Modern' },
  { key: 'gradasi_berlapis', label: 'Gelombang' },
  { key: 'lencana', label: 'Lencana Segel' },
  { key: 'gambar', label: 'Gambar Latar' },
];

export const SIP_PATTERNS = [
  { key: 'none', label: 'Polos' },
  { key: 'dots', label: 'Titik Halus' },
  { key: 'grid', label: 'Kisi Geometri' },
  { key: 'diagonal', label: 'Garis Diagonal' },
  { key: 'topo', label: 'Kontur Peta' },
];

export const SIP_COLOR_THEMES = [
  { label: 'Ungu Kidversa', primary: '#4e1d69', accent: '#f2c46d', textTone: 'light' },
  { label: 'Biru Penjelajah', primary: '#1e3a8a', accent: '#93c5fd', textTone: 'light' },
  { label: 'Zamrud Alam', primary: '#065f46', accent: '#a7f3d0', textTone: 'light' },
  { label: 'Emas Senja', primary: '#92400e', accent: '#fde68a', textTone: 'light' },
  { label: 'Merah Delima', primary: '#881337', accent: '#fbcfe8', textTone: 'light' },
  { label: 'Terang Elegan', primary: '#4e1d69', accent: '#8b3fc4', textTone: 'dark' },
];

export const SIP_DEFAULT_DESIGN = {
  template: 'klasik',
  pattern: 'none',
  primary: '#4e1d69',
  accent: '#f2c46d',
  textTone: 'light',
  bgOverlay: 35,
  title: 'Surat Izin Petualang',
  subtitle: '',
  footerNote: '',
  showLogo: true,
  showBrand: true,
  showSeal: true,
  backgroundUrl: null,
};

/** "Sabtu, 10 Oktober 2026" (hari, tanggal, bulan, tahun). */
export function sipVisitDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function assetUrl(url) {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return api.publicAssetUrl(url);
}

/** Cap digital (gambar unggahan Admin / pengelola) setelah anak berkunjung. */
function CapImage({ url, name, className, fallback = null }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return fallback;
  return <img className={className} src={assetUrl(url)} alt={`Cap digital ${name}`} onError={() => setBroken(true)} draggable={false} />;
}

/** Gambar wisata di kop kartu. Tanpa gambar, tampil inisial. */
function VenueLogo({ url, name = '' }) {
  const [broken, setBroken] = useState(false);
  const src = assetUrl(url);
  if (!src || broken) {
    const initials = String(name || 'Wisata').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return <span className="sipc-logo is-mark" aria-hidden="true">{initials || 'W'}</span>;
  }
  return (
    <span className="sipc-logo">
      <img src={src} alt="" onError={() => setBroken(true)} draggable={false} />
    </span>
  );
}

function TemplateArtwork({ template }) {
  if (template === 'eksplorasi') {
    return (
      <svg className="sipc-art sipc-art-svg" viewBox="0 0 856 540" preserveAspectRatio="none" aria-hidden="true">
        <path d="M-20 430 Q 190 310 380 390 T 790 240" fill="none" stroke="currentColor" strokeWidth="4" strokeDasharray="14 12" opacity="0.32" />
        <circle cx="745" cy="185" r="78" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.2" />
        <circle cx="745" cy="185" r="54" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="8 8" opacity="0.28" />
        <path d="M745 125 L756 174 L805 185 L756 196 L745 245 L734 196 L685 185 L734 174 Z" fill="currentColor" opacity="0.16" />
      </svg>
    );
  }
  if (template === 'gradasi_berlapis') {
    return (
      <svg className="sipc-art sipc-art-svg" viewBox="0 0 856 540" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 360 C 210 290, 420 440, 856 320 L856 540 L0 540 Z" fill="#000" opacity="0.14" />
        <path d="M0 415 C 260 350, 560 470, 856 385 L856 540 L0 540 Z" fill="currentColor" opacity="0.14" />
      </svg>
    );
  }
  if (template === 'lencana') {
    return (
      <svg className="sipc-art sipc-art-svg" viewBox="0 0 856 540" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,0 130,0 0,130" fill="currentColor" opacity="0.22" />
        <polygon points="856,540 710,540 856,394" fill="currentColor" opacity="0.22" />
        <rect x="18" y="18" width="820" height="504" rx="22" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.32" />
      </svg>
    );
  }
  return <i className="sipc-art" aria-hidden="true" />;
}

export default function SipCard({
  design = {},
  venueName = '',
  logoUrl = null,
  capUrl = null,
  holderName = '',
  sipNo = '',
  visitDate = '',
  showGuides = false,
  side = 'front',
  missions = [],
  badgeName = '',
  badgeColor = '',
  badgeEarned = false,
  badgeAt = '',
  missionsDone = 0,
  missionsTotal = 0,
  visitCount = 1,
  className = '',
}) {
  if (side === 'back') {
    const shownMissions = (missions || []).slice(0, 8);
    const totalCount = missionsTotal || shownMissions.length;
    const doneCount = missionsDone || shownMissions.filter((m) => m.done).length;
    const repeats = Number(visitCount) || 1;
    return (
      <article
        className={`sipc sipc-back ${className}`}
        aria-label={`Halaman belakang Surat Izin Petualang ${venueName}: ${doneCount} dari ${totalCount} badge misi`}
      >
        <div className="sipc-back-face">
          <header className="sipcb-head">
            <strong>{venueName || 'Wisata Eduventure'} · Koleksi Badge</strong>
            <small>{doneCount}/{totalCount} wahana</small>
          </header>

          <div className="sipcb-body">
            <div className="sipcb-missions">
              {shownMissions.length ? shownMissions.map((m, i) => (
                <div key={m.id || i} className={`sipcb-badge-item ${m.done ? 'is-done' : ''}`}>
                  <MiniBadge mission={{ ...m, color: m.color || '#4e1d69' }} index={i} done={Boolean(m.done)} />
                  <span>{m.badgeName || m.name}</span>
                  {m.done && Number(m.doneCount) >= 2 ? <em className="sipcb-x">x{m.doneCount}</em> : null}
                </div>
              )) : (
                <div className="sipcb-empty">Belum ada wahana/misi terdaftar di wisata ini.</div>
              )}
            </div>

            <div className={`sipcb-wisata ${badgeEarned ? 'is-earned' : ''}`}>
              <div style={{ position: 'relative' }}>
                <CapImage
                  url={capUrl}
                  name={venueName}
                  className="sipcb-cap"
                  fallback={badgeEarned || repeats >= 1 ? (
                    <span className="sipcb-cap">
                      <PassportStamp uid={`sipc-${sipNo || venueName}`} title="SUDAH DATANG" place={venueName} date={visitDate} color={badgeColor || '#4e1d69'} shape="circle" rotate={-6} />
                    </span>
                  ) : <MiniMedal color={badgeColor || '#4e1d69'} earned={false} label={venueName || 'Badge Wisata'} />}
                />
                {repeats >= 2 ? (
                  <span className="sipcb-repeat-badge">{repeats}x</span>
                ) : null}
              </div>
              {repeats >= 2 ? null : <small>Sudah Datang</small>}
              <strong>{venueName || 'Badge Wisata'}</strong>
              {badgeEarned ? <span className="sipcb-done-seal">SELESAI</span> : null}
            </div>
          </div>

          <footer className="sipcb-foot">
            <span>{holderName || 'Penjelajah'} · {sipNo || 'SIP'}</span>
            <span>{badgeEarned && badgeAt ? `Selesai ${sipVisitDate(badgeAt)}` : sipVisitDate(visitDate)}</span>
          </footer>
        </div>
      </article>
    );
  }

  const d = { ...SIP_DEFAULT_DESIGN, ...(design || {}) };
  const bgSrc = d.template === 'gambar' ? assetUrl(d.backgroundUrl) : '';
  const template = d.template === 'gambar' && !bgSrc ? 'klasik' : d.template;
  // Template "bingkai" dan "kapsul" memakai latar terang di area isi.
  const tone = template === 'bingkai' || template === 'kapsul' ? 'dark' : d.textTone;
  const subtitle = d.subtitle || venueName || 'Wisata Eduventure';
  const overlayAlpha = Math.max(0, Math.min(80, Number(d.bgOverlay) ?? 35)) / 100;

  return (
    <article
      className={`sipc is-${template} pat-${d.pattern || 'none'} tone-${tone} ${showGuides ? 'has-guides' : ''} ${className}`}
      style={{
        '--sip-primary': d.primary,
        '--sip-accent': d.accent,
        '--sip-overlay': overlayAlpha,
      }}
      aria-label={`${d.title} ${subtitle}: ${holderName}, nomor ${sipNo}, ${sipVisitDate(visitDate)}`}
    >
      <div className="sipc-face">
        {bgSrc ? <img className="sipc-bg" src={bgSrc} alt="" draggable={false} /> : null}
        {d.pattern && d.pattern !== 'none' ? <i className="sipc-pattern" aria-hidden="true" /> : null}
        <TemplateArtwork template={template} />

        <CapImage
          url={capUrl}
          name={venueName}
          className="sipc-cap"
          fallback={d.showSeal ? (
            <div className="sipc-seal" aria-hidden="true">
              <span>EDUVENTURE</span>
              <b>SAH</b>
            </div>
          ) : null}
        />

        <header className="sipc-head">
          {d.showLogo ? <VenueLogo url={logoUrl} name={venueName} /> : null}
          <div className="sipc-titles">
            <span className="sipc-title">{d.title}</span>
            <strong className="sipc-sub">{subtitle}</strong>
          </div>
        </header>

        <div className={`sipc-name ${showGuides ? 'is-locked-zone' : ''}`}>
          <span className="sipc-label">Nama Penjelajah</span>
          <strong>{holderName || '-'}</strong>
          {showGuides ? <em className="sipc-zone-tag">Terisi otomatis: User / Orang Tua</em> : null}
        </div>

        <div className="sipc-bottom">
          <dl className={`sipc-fields ${showGuides ? 'is-locked-zone' : ''}`}>
            <div>
              <dt className="sipc-label">No. Surat Izin</dt>
              <dd className="sipc-no">{sipNo || '-'}</dd>
            </div>
            <div>
              <dt className="sipc-label">Tanggal Kunjungan</dt>
              <dd>{sipVisitDate(visitDate)}</dd>
            </div>
            {showGuides ? <em className="sipc-zone-tag">Terisi otomatis: Sistem / Tiket</em> : null}
          </dl>
          {d.footerNote ? <span className="sipc-foot-note">{d.footerNote}</span> : null}
        </div>

        {d.showBrand ? (
          <img className="sipc-brand" src={tone === 'dark' ? logoUngu : logoPutih} alt="Kidversa" draggable={false} />
        ) : null}

        {showGuides ? <div className="sipc-safe-frame" aria-hidden="true" /> : null}
      </div>
    </article>
  );
}
