import React, { useState } from 'react';

/**
 * Koordinat lokasi yang konsisten di seluruh aplikasi (wisata & School Visit).
 *
 *  - CoordinateBox   : tampilkan titik koordinat (desimal 6 angka + DMS),
 *                      tombol Salin, Google Maps, Petunjuk arah, OpenStreetMap.
 *  - CoordinateInput : isi koordinat manual (tempel dari Google Maps, format
 *                      desimal atau DMS) atau pakai lokasi perangkat (GPS).
 */

export function round6(n) {
  return Math.round(Number(n) * 1e6) / 1e6;
}

export function isValidLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function toDms(value, pos, neg) {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}°${String(min).padStart(2, '0')}'${sec.toFixed(1).padStart(4, '0')}"${value >= 0 ? pos : neg}`;
}

export function formatDms(lat, lng) {
  return `${toDms(lat, 'LU', 'LS')} ${toDms(lng, 'BT', 'BB')}`;
}

/**
 * Baca teks koordinat: "-6.9175, 107.6191", "-6.9175 107.6191",
 * "6°55'03.0"S 107°37'08.8"E", atau tautan Google Maps yang berisi "@lat,lng".
 */
export function parseCoordinates(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const at = raw.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) || raw.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (at) {
    const lat = Number(at[1]);
    const lng = Number(at[2]);
    return isValidLatLng(lat, lng) ? { lat: round6(lat), lng: round6(lng) } : null;
  }
  const dmsRe = /(\d+(?:\.\d+)?)\s*°\s*(\d+(?:\.\d+)?)?\s*['′]?\s*(\d+(?:\.\d+)?)?\s*["″]?\s*([NSEWUTB]|LU|LS|BT|BB)/gi;
  const dms = [...raw.matchAll(dmsRe)];
  if (dms.length >= 2) {
    const conv = (m) => {
      const v = Number(m[1]) + Number(m[2] || 0) / 60 + Number(m[3] || 0) / 3600;
      const h = m[4].toUpperCase();
      return ['S', 'W', 'LS', 'BB', 'B'].includes(h) ? -v : v;
    };
    const lat = conv(dms[0]);
    const lng = conv(dms[1]);
    return isValidLatLng(lat, lng) ? { lat: round6(lat), lng: round6(lng) } : null;
  }
  const nums = raw.replace(/,/g, ' ').split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
  if (nums.length === 2 && isValidLatLng(nums[0], nums[1])) return { lat: round6(nums[0]), lng: round6(nums[1]) };
  return null;
}

export function CoordinateBox({ lat, lng, label = 'Titik koordinat', compact = false }) {
  const [copied, setCopied] = useState(false);
  if (!isValidLatLng(Number(lat), Number(lng))) {
    return <div className="coord-box is-empty">{label}: belum ditandai</div>;
  }
  const la = round6(lat);
  const ln = round6(lng);
  const text = `${la.toFixed(6)}, ${ln.toFixed(6)}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (err) { /* abaikan */ }
  }
  return (
    <div className={`coord-box ${compact ? 'is-compact' : ''}`}>
      <div className="coord-text">
        <span>{label}</span>
        <strong>{text}</strong>
        <small>{formatDms(la, ln)}</small>
      </div>
      <div className="coord-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>{copied ? 'Tersalin' : 'Salin'}</button>
        <a className="btn btn-ghost btn-sm" href={`https://www.google.com/maps/search/?api=1&query=${la},${ln}`} target="_blank" rel="noopener noreferrer">Google Maps</a>
        <a className="btn btn-primary btn-sm" href={`https://www.google.com/maps/dir/?api=1&destination=${la},${ln}`} target="_blank" rel="noopener noreferrer">Petunjuk arah</a>
        {compact ? null : (
          <a className="btn btn-ghost btn-sm" href={`https://www.openstreetmap.org/?mlat=${la}&mlon=${ln}#map=18/${la}/${ln}`} target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
        )}
      </div>
    </div>
  );
}

export function CoordinateInput({ onApply, idPrefix = 'coord' }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const [locating, setLocating] = useState(false);

  function apply(event) {
    if (event) event.preventDefault();
    const point = parseCoordinates(text);
    if (!point) {
      setMsg({ tone: 'error', text: 'Format belum dikenali. Contoh: -6.917464, 107.619123 atau tempel tautan Google Maps.' });
      return;
    }
    onApply(point);
    setMsg({ tone: 'ok', text: `Titik dipindah ke ${point.lat}, ${point.lng}.` });
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setMsg({ tone: 'error', text: 'Perangkat tidak mendukung lokasi otomatis.' });
      return;
    }
    setLocating(true);
    setMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const point = { lat: round6(pos.coords.latitude), lng: round6(pos.coords.longitude) };
        onApply(point);
        setMsg({ tone: 'ok', text: `Lokasi perangkat dipakai (akurasi sekitar ${Math.round(pos.coords.accuracy)} m).` });
      },
      (err) => {
        setLocating(false);
        setMsg({ tone: 'error', text: err.code === 1 ? 'Izin lokasi ditolak. Izinkan lokasi di peramban, atau isi koordinat manual.' : 'Lokasi perangkat tidak dapat dibaca. Isi koordinat manual.' });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  return (
    // Bukan <form> agar aman dipakai di dalam formulir lain.
    <div className="coord-input">
      <label className="label" htmlFor={`${idPrefix}-text`}>Isi koordinat secara manual</label>
      <div className="coord-input-row">
        <input
          id={`${idPrefix}-text`}
          className="input"
          placeholder="-6.917464, 107.619123"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') apply(e); }}
        />
        <button type="button" className="btn btn-ghost btn-sm" onClick={apply}>Pakai</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={useMyLocation} disabled={locating}>
          {locating ? 'Mencari...' : 'Lokasi saya'}
        </button>
      </div>
      {msg ? <p className={`coord-msg is-${msg.tone}`} role={msg.tone === 'error' ? 'alert' : 'status'}>{msg.text}</p> : (
        <p className="coord-msg">Tempel koordinat dari Google Maps.</p>
      )}
    </div>
  );
}
