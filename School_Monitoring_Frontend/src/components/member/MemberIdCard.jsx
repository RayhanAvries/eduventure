import React, { useCallback, useMemo, useRef, useState } from 'react';
import { qrMatrix, qrSvgPath, drawQrToCanvas } from '../../utils/qrcode.js';

/**
 * MemberIdCard - KARTU NAMA Member Guru Kidversa (90 x 55 mm, rasio 18:11).
 *
 * Depan    : identitas & jenis member, gaya kartu nama yang bersih.
 * Belakang : Nama, jenis member, berlaku sampai, asal sekolah, kode guru,
 *            kota, member sejak, dan QR Code ASLI yang membuka halaman
 *            profil member terbaru (/m/<token>).
 *
 * Interaksi: klik / Enter / Spasi untuk membalik, seret untuk memutar,
 * kilau halus mengikuti kursor. Tombol "Unduh PNG" menggambar ulang kedua
 * sisi ke canvas resolusi cetak (1050 x 642 px per sisi).
 */

const TIERS = {
  none: { label: 'Calon Member', accent: '#8b3fc4', soft: '#f4eefb', ink: '#4e1d69' },
  silver: { label: 'Member Silver', accent: '#8a93a6', soft: '#f1f3f7', ink: '#3b4252' },
  gold: { label: 'Member Gold', accent: '#c8962e', soft: '#fbf4e3', ink: '#6b4a0e' },
  platinum: { label: 'Member Platinum', accent: '#4e1d69', soft: '#efe8f7', ink: '#2a1240' },
};

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function formatLongDate(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function initials(name) {
  const parts = String(name || 'Guru').trim().split(/\s+/).filter(Boolean);
  return ((parts[0] || 'G')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

/** Bungkus teks agar muat di lebar tertentu pada canvas. */
function fitText(ctx, text, maxWidth) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxWidth) return t;
  while (t.length > 1 && ctx.measureText(`${t}...`).width > maxWidth) t = t.slice(0, -1);
  return `${t}...`;
}

export default function MemberIdCard({
  name,
  teacherCode,
  schoolName,
  city,
  specialty,
  tier = 'none',
  isActive = false,
  expiresAt = null,
  activatedAt = null,
  brandName = 'KIDVERSA',
  profileUrl = '',
}) {
  const tierKey = isActive && TIERS[tier] ? tier : 'none';
  const theme = TIERS[tierKey];
  const [angle, setAngle] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const wrapRef = useRef(null);
  const drag = useRef({ startX: 0, startAngle: 0, moved: false });

  const reduceMotion = typeof window !== 'undefined'
    && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const showingBack = Math.round(((((angle % 360) + 360) % 360)) / 180) % 2 === 1;

  const qr = useMemo(() => {
    try { return profileUrl ? qrMatrix(profileUrl, 'M') : null; } catch (err) { return null; }
  }, [profileUrl]);

  const details = [
    ['Nama', name || '-'],
    ['Jenis member', isActive ? theme.label : 'Belum aktif'],
    ['Berlaku sampai', isActive ? formatLongDate(expiresAt) : '-'],
    ['Asal sekolah', schoolName || 'Guru mandiri'],
    ['Kode guru', teacherCode || '-'],
    ['Kota', city || '-'],
    ['Member sejak', isActive ? formatLongDate(activatedAt) : '-'],
  ];

  const flip = useCallback(() => setAngle((a) => Math.round(a / 180) * 180 + 180), []);

  function updateShine(event) {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (event.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (event.clientY - r.top) / r.height));
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    if (!dragging && !reduceMotion) setTilt({ x: (0.5 - py) * 10, y: (px - 0.5) * 12 });
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    drag.current = { startX: event.clientX, startAngle: angle, moved: false };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function onPointerMove(event) {
    updateShine(event);
    if (!dragging) return;
    const dx = event.clientX - drag.current.startX;
    if (Math.abs(dx) > 4) drag.current.moved = true;
    setAngle(drag.current.startAngle + dx * 0.6);
  }
  function onPointerUp() {
    if (!dragging) return;
    setDragging(false);
    if (drag.current.moved) setAngle((a) => Math.round(a / 180) * 180);
    else flip();
  }
  function onKey(event) {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); flip(); }
  }

  // ------------------------------------------------------------- PNG
  const drawFront = useCallback((ctx, W, H) => {
    const font = "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    // pita kiri
    const band = W * 0.34;
    const g = ctx.createLinearGradient(0, 0, band, H);
    g.addColorStop(0, '#4e1d69');
    g.addColorStop(1, '#8b3fc4');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, band, H);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(band, 0, W * 0.012, H);
    // monogram
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(band / 2, H * 0.42, H * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(H * 0.15)}px ${font}`;
    ctx.fillText(initials(name), band / 2, H * 0.43);
    ctx.font = `800 ${Math.round(H * 0.045)}px ${font}`;
    ctx.fillText(fitText(ctx, brandName, band * 0.86), band / 2, H * 0.78);
    ctx.font = `500 ${Math.round(H * 0.032)}px ${font}`;
    ctx.fillText('Member Guru', band / 2, H * 0.85);
    // isi kanan
    const x = band + W * 0.07;
    const maxW = W - x - W * 0.06;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = theme.ink;
    ctx.font = `800 ${Math.round(H * 0.04)}px ${font}`;
    ctx.fillText((isActive ? theme.label : 'Kartu Member Guru').toUpperCase(), x, H * 0.28);
    ctx.fillStyle = '#1e1b2e';
    ctx.font = `800 ${Math.round(H * 0.1)}px ${font}`;
    ctx.fillText(fitText(ctx, name || 'Nama Guru', maxW), x, H * 0.43);
    ctx.fillStyle = '#5b5670';
    ctx.font = `500 ${Math.round(H * 0.048)}px ${font}`;
    ctx.fillText(fitText(ctx, specialty || 'Guru', maxW), x, H * 0.52);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(x, H * 0.6, W * 0.08, H * 0.008);
    ctx.fillStyle = '#1e1b2e';
    ctx.font = `700 ${Math.round(H * 0.048)}px ${font}`;
    ctx.fillText(fitText(ctx, schoolName || 'Guru mandiri', maxW), x, H * 0.72);
    ctx.fillStyle = '#5b5670';
    ctx.font = `500 ${Math.round(H * 0.042)}px ${font}`;
    ctx.fillText(fitText(ctx, [city, teacherCode].filter(Boolean).join('  |  '), maxW), x, H * 0.8);
  }, [brandName, city, isActive, name, schoolName, specialty, teacherCode, theme]);

  const drawBack = useCallback((ctx, W, H) => {
    const font = "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = theme.soft;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4e1d69';
    ctx.fillRect(0, 0, W, H * 0.11);
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${Math.round(H * 0.045)}px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(fitText(ctx, `${brandName}  |  Kartu Member Guru`, W * 0.9), W * 0.05, H * 0.055);
    // detail
    const x = W * 0.05;
    const colLabel = W * 0.2;
    const qrSize = H * 0.6;
    const maxW = W - x - colLabel - qrSize - W * 0.09;
    let y = H * 0.21;
    const step = H * 0.098;
    ctx.textBaseline = 'alphabetic';
    details.forEach(([label, value]) => {
      ctx.fillStyle = '#6b6680';
      ctx.font = `600 ${Math.round(H * 0.036)}px ${font}`;
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#1e1b2e';
      ctx.font = `700 ${Math.round(H * 0.042)}px ${font}`;
      ctx.fillText(fitText(ctx, value, maxW), x + colLabel, y);
      y += step;
    });
    // QR
    const qx = W - qrSize - W * 0.05;
    const qy = H * 0.17;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(qx - 6, qy - 6, qrSize + 12, qrSize + 12);
    if (qr) drawQrToCanvas(ctx, qr, qx, qy, qrSize, { dark: '#1e1b2e', quiet: 2 });
    ctx.fillStyle = '#5b5670';
    ctx.textAlign = 'center';
    ctx.font = `600 ${Math.round(H * 0.032)}px ${font}`;
    ctx.fillText('Pindai untuk profil terbaru', qx + qrSize / 2, qy + qrSize + H * 0.07);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8a849c';
    ctx.font = `500 ${Math.round(H * 0.03)}px ${font}`;
    ctx.fillText('Kartu pribadi, tidak dapat dipindahtangankan.', x, H * 0.95);
  }, [brandName, details, qr, theme]);

  async function downloadPng() {
    setDownloading(true);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const W = 1050;
      const H = 642;
      const gap = 40;
      const canvas = document.createElement('canvas');
      canvas.width = W + gap * 2;
      canvas.height = H * 2 + gap * 3;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f7f5fb';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(gap, gap);
      drawFront(ctx, W, H);
      ctx.restore();
      ctx.save();
      ctx.translate(gap, gap * 2 + H);
      drawBack(ctx, W, H);
      ctx.restore();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kartu-member-${String(teacherCode || name || 'guru').replace(/[^A-Za-z0-9-]+/g, '-').toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setDownloading(false);
    }
  }

  const transform = `rotateX(${tilt.x.toFixed(2)}deg) rotateY(${(angle + tilt.y).toFixed(2)}deg)`;

  return (
    <div className="bc">
      <div
        ref={wrapRef}
        className={`bc-stage tier-${tierKey} ${dragging ? 'is-dragging' : ''}`}
        style={{ '--bc-accent': theme.accent, '--bc-soft': theme.soft, '--bc-ink': theme.ink }}
        role="button"
        tabIndex={0}
        aria-label={`Kartu nama member ${name || ''}. Tekan Enter untuk membalik.`}
        aria-pressed={showingBack}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setTilt({ x: 0, y: 0 })}
        onKeyDown={onKey}
      >
        <div className="bc-card" style={{ transform }}>
          {/* ---------------- DEPAN ---------------- */}
          <div className="bc-face bc-front">
            <div className="bc-band">
              <span className="bc-mono">{initials(name)}</span>
              <strong>{brandName}</strong>
              <small>Member Guru</small>
            </div>
            <div className="bc-main">
              <span className="bc-tier">{isActive ? theme.label : 'Kartu Member Guru'}</span>
              <h3 className="bc-name">{name || 'Nama Guru'}</h3>
              <p className="bc-role">{specialty || 'Guru'}</p>
              <span className="bc-rule" />
              <p className="bc-school">{schoolName || 'Guru mandiri'}</p>
              <p className="bc-meta">{[city, teacherCode].filter(Boolean).join('  |  ')}</p>
            </div>
            <div className="bc-sheen" aria-hidden="true" />
          </div>

          {/* --------------- BELAKANG --------------- */}
          <div className="bc-face bc-back">
            <div className="bc-back-head">{brandName} &middot; Kartu Member Guru</div>
            <div className="bc-back-body">
              <dl className="bc-details">
                {details.map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <div className="bc-qr">
                {qr ? (
                  <svg viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} role="img" aria-label="QR profil member">
                    <rect x="-2" y="-2" width={qr.size + 4} height={qr.size + 4} fill="#fff" />
                    <path d={qrSvgPath(qr)} fill="#1e1b2e" shapeRendering="crispEdges" />
                  </svg>
                ) : <div className="bc-qr-empty">QR belum tersedia</div>}
                <small>Pindai untuk profil terbaru</small>
              </div>
            </div>
            <div className="bc-back-foot">Kartu pribadi, tidak dapat dipindahtangankan.</div>
            <div className="bc-sheen" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="mic-controls">
        <button type="button" className="btn btn-ghost btn-sm" onClick={flip}>
          {showingBack ? 'Sisi depan' : 'Sisi belakang'}
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={downloadPng} disabled={downloading}>
          {downloading ? 'Menyiapkan PNG...' : 'Unduh PNG'}
        </button>
        {profileUrl ? (
          <a className="btn btn-ghost btn-sm" href={profileUrl} target="_blank" rel="noreferrer">Profil QR</a>
        ) : null}
      </div>
      <span className="mic-hint">Klik kartu untuk membalik, seret untuk memutar</span>
    </div>
  );
}
