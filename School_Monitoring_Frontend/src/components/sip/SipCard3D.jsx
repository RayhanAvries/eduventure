import React, { useEffect, useRef, useState } from 'react';

/**
 * SipCard3D - membungkus sisi depan & belakang kartu SIP menjadi kartu 3D
 * yang bisa diputar 360 derajat (geser dengan jari/mouse, tombol, atau
 * panah kiri-kanan). Bila `holo` aktif (semua badge di wisata itu sudah
 * didapat), kartu memancarkan kilau hologram yang ikut bergerak saat
 * kartu diputar atau disentuh.
 */

/** Sudut terdekat dari `angle` yang menampilkan sisi tertentu (0 = depan, 180 = belakang). */
function nearestFace(angle, side) {
  const base = side === 'back' ? 180 : 0;
  return Math.round((angle - base) / 360) * 360 + base;
}

function snap(angle) {
  return Math.round(angle / 180) * 180;
}

export default function SipCard3D({ front, back, side = 'front', holo = false, label = 'Kartu' }) {
  const [angle, setAngle] = useState(() => (side === 'back' ? 180 : 0));
  const [tilt, setTilt] = useState({ x: 0, mx: 50, my: 50 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);
  const stageRef = useRef(null);

  // Ikuti tombol "lihat semua sisi" milik koleksi.
  useEffect(() => {
    setAngle((a) => nearestFace(a, side));
  }, [side]);

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    drag.current = { x: e.clientX, start: angle, moved: false, id: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* abaikan */ }
  }

  function onPointerMove(e) {
    const rect = stageRef.current ? stageRef.current.getBoundingClientRect() : null;
    if (rect && rect.width) {
      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      setTilt({ x: (0.5 - py) * 14, mx: px * 100, my: py * 100 });
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 4) return;
    d.moved = true;
    if (!dragging) setDragging(true);
    // Satu lebar kartu = setengah putaran.
    const width = rect ? rect.width : 300;
    setAngle(d.start + (dx / width) * 180);
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && d.moved) setAngle((a) => snap(a));
  }

  function onPointerLeave() {
    if (!drag.current) setTilt({ x: 0, mx: 50, my: 50 });
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setAngle((a) => snap(a) - 180); }
    if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAngle((a) => snap(a) + 180); }
  }

  const norm = ((angle % 360) + 360) % 360;
  const showingBack = norm > 90 && norm < 270;

  return (
    <div
      className={`sip3d ${holo ? 'is-holo' : ''} ${dragging ? 'is-dragging' : ''}`}
      style={{
        '--ry': `${angle}deg`,
        '--rx': `${dragging ? 0 : tilt.x}deg`,
        '--shine': (norm / 360).toFixed(3),
        '--mx': `${tilt.mx}%`,
        '--my': `${tilt.my}%`,
      }}
    >
      <div
        ref={stageRef}
        className="sip3d-stage"
        role="button"
        tabIndex={0}
        aria-label={`${label}. Sedang menampilkan sisi ${showingBack ? 'belakang' : 'depan'}. Geser atau tekan panah untuk memutar kartu.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
      >
        <div className="sip3d-card">
          <div className="sip3d-face sip3d-front" aria-hidden={showingBack}>
            {front}
            {holo ? <><i className="sip3d-holo" aria-hidden="true" /><i className="sip3d-sparkle" aria-hidden="true" /></> : null}
            <i className="sip3d-glare" aria-hidden="true" />
          </div>
          <div className="sip3d-face sip3d-back" aria-hidden={!showingBack}>
            {back}
            {holo ? <><i className="sip3d-holo" aria-hidden="true" /><i className="sip3d-sparkle" aria-hidden="true" /></> : null}
            <i className="sip3d-glare" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="sip3d-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAngle((a) => snap(a) - 180)} aria-label="Putar ke kiri">
          Putar kiri
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAngle((a) => snap(a) + 360)}>
          Putar 360°
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAngle((a) => snap(a) + 180)} aria-label="Putar ke kanan">
          Putar kanan
        </button>
      </div>
    </div>
  );
}
