import React from 'react';

/**
 * PassportStamp - cap utama kunjungan. Isi hanya tempat dan tanggal:
 *   lengkung atas  : nama destinasi
 *   tengah         : tanggal kunjungan
 *   lengkung bawah : kota
 * Bentuk bingkai (lingkaran / segi delapan) dan warna mengikuti destinasi,
 * jadi tiap tempat punya cap khas.
 */
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];

function parts(value) {
  if (!value) return null;
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return { day: String(d.getDate()).padStart(2, '0'), month: MONTHS[d.getMonth()], year: String(d.getFullYear()) };
}

export function stampDate(value) {
  const p = parts(value);
  return p ? `${p.day} ${p.month} ${p.year}` : '-';
}

function hash(text) {
  return String(text || '').split('').reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 100000, 7);
}

function octagon(r) {
  const pts = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (Math.PI / 4) * i + Math.PI / 8;
    pts.push(`${(100 + Math.cos(a) * r).toFixed(2)},${(100 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

function star(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const len = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + Math.cos(a) * len).toFixed(2)},${(cy + Math.sin(a) * len).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

function fitSize(text, arc, max) {
  const n = Math.max(String(text).length, 1);
  return Math.max(7, Math.min(max, (arc / n - 1.3) / 0.68));
}

export default function PassportStamp({
  uid,
  title,
  place = '',
  date,
  color = '#5B2A86',
  shape = null,
  rotate = 0,
  empty = false,
  className = '',
}) {
  if (empty) {
    return (
      <svg className={`pp-stamp is-empty ${className}`} viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="7 8" />
        <text x="100" y="96" textAnchor="middle" fontSize="14" fontWeight="800" fill="currentColor" letterSpacing="2">CAP</text>
        <text x="100" y="116" textAnchor="middle" fontSize="14" fontWeight="800" fill="currentColor" letterSpacing="2">BERIKUTNYA</text>
      </svg>
    );
  }

  const top = `pp-t-${uid}`;
  const bottom = `pp-b-${uid}`;
  const rough = `pp-r-${uid}`;
  const name = String(title || 'DESTINASI').toUpperCase();
  const shownName = name.length > 34 ? `${name.slice(0, 33)}.` : name;
  const city = String(place || 'INDONESIA').toUpperCase().slice(0, 26);
  const d = parts(date);
  const frame = shape || (hash(name) % 2 === 0 ? 'circle' : 'octagon');

  return (
    <svg
      className={`pp-stamp ${className}`}
      viewBox="0 0 200 200"
      style={{ color, transform: `rotate(${rotate}deg)` }}
      role="img"
      aria-label={`Cap ${title}, ${place}, ${stampDate(date)}`}
    >
      <defs>
        <path id={top} d="M 32,100 a 68,68 0 1,1 136,0" />
        <path id={bottom} d="M 29,100 a 71,71 0 0,0 142,0" />
        <filter id={rough} x="-6%" y="-6%" width="112%" height="112%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={hash(uid) % 50} result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" />
          <feComponentTransfer><feFuncA type="table" tableValues="0 0.85 1" /></feComponentTransfer>
        </filter>
      </defs>
      <g filter={`url(#${rough})`} fill="currentColor" stroke="currentColor">
        {frame === 'circle' ? (
          <>
            <circle cx="100" cy="100" r="95" fill="none" strokeWidth="5" />
            <circle cx="100" cy="100" r="86" fill="none" strokeWidth="1.4" />
            <circle cx="100" cy="100" r="54" fill="none" strokeWidth="1.6" />
          </>
        ) : (
          <>
            <path d={octagon(97)} fill="none" strokeWidth="5" strokeLinejoin="round" />
            <path d={octagon(88)} fill="none" strokeWidth="1.4" strokeLinejoin="round" />
            <circle cx="100" cy="100" r="54" fill="none" strokeWidth="1.6" strokeDasharray="4 3" />
          </>
        )}
        <text fontSize={fitSize(shownName, 200, 14).toFixed(2)} fontWeight="900" letterSpacing="1.3" stroke="none">
          <textPath href={`#${top}`} startOffset="50%" textAnchor="middle">{shownName}</textPath>
        </text>
        <text fontSize={fitSize(city, 170, 11.5).toFixed(2)} fontWeight="800" letterSpacing="2.2" stroke="none">
          <textPath href={`#${bottom}`} startOffset="50%" textAnchor="middle" dominantBaseline="hanging">{city}</textPath>
        </text>
        {d ? (
          <g stroke="none" textAnchor="middle">
            <text x="100" y="99" fontSize="34" fontWeight="900" letterSpacing="-0.5">{d.day}</text>
            <text x="100" y="118" fontSize="13" fontWeight="900" letterSpacing="3">{d.month}</text>
            <text x="100" y="133" fontSize="11" fontWeight="800" letterSpacing="2.5">{d.year}</text>
          </g>
        ) : null}
        <path d={star(26, 100, 5)} stroke="none" />
        <path d={star(174, 100, 5)} stroke="none" />
      </g>
    </svg>
  );
}
