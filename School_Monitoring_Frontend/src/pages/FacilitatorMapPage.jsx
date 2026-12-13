import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../api/client.js';
import { distanceKm } from '../components/facilitator/ProgramLocations.jsx';
import '../styles/facilitator.css';
import '../styles/facilitator-map.css';

/**
 * Peta lokasi fasilitator: tempat wisata & sekolah School Visit, posisi saat ini,
 * lingkaran radius, jarak, dan petunjuk arah lewat Google Maps.
 */

const RADII = [5, 10, 25, 50, 0];
const TYPES = [
  { key: 'all', label: 'Semua' },
  { key: 'visit', label: 'School Visit' },
  { key: 'venue', label: 'Wisata' },
];
const COLORS = { venue: '#5B2A86', visit: '#C2410C' };

const hasPoint = (p) => p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined;

function pinIcon(color, active, approx) {
  const size = active ? 40 : 30;
  return L.divIcon({
    className: 'fm-pin',
    html: `<svg width="${size}" height="${Math.round(size * 1.3)}" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 41 16 41s15-14 15-25.2C31 7.6 24.3 1 16 1z" fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>`,
    iconSize: [size, Math.round(size * 1.3)],
    // Titik perkiraan digeser sedikit agar tidak menutupi tempat wisata di kota yang sama.
    iconAnchor: [approx ? size : size / 2, Math.round(size * 1.3)],
  });
}

const meIcon = L.divIcon({ className: 'fm-me', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] });

function directionsUrl(p) {
  // Titik perkiraan (pusat kota) tidak dipakai sebagai tujuan; Google Maps mencari alamatnya.
  const destination = hasPoint(p) && !p.approx ? `${p.lat},${p.lng}` : p.address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

function searchUrl(p) {
  const query = hasPoint(p) && !p.approx ? `${p.lat},${p.lng}` : p.address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function dateLabel(value) {
  return value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
}

export default function FacilitatorMapPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [me, setMe] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [picking, setPicking] = useState(false);
  const [radius, setRadius] = useState(25);
  const [type, setType] = useState('all');
  const [selected, setSelected] = useState(null);
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const pickingRef = useRef(false);
  pickingRef.current = picking;

  useEffect(() => {
    const controller = new AbortController();
    api.facilitatorMap(controller.signal)
      .then(setData)
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, []);

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('Perangkat ini tidak mendukung lokasi. Tandai posisi Anda di peta.');
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPicking(false);
        setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, manual: false });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === 1
          ? 'Izin lokasi belum diberikan. Izinkan lokasi di browser, atau tandai posisi Anda di peta.'
          : 'Lokasi belum terbaca. Coba lagi, atau tandai posisi Anda di peta.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }, []);

  useEffect(() => { locate(); }, [locate]);

  const places = useMemo(() => ((data && data.places) || [])
    .filter((p) => type === 'all' || p.type === type)
    .map((p) => ({ ...p, km: me && hasPoint(p) ? distanceKm(me, { lat: p.lat, lng: p.lng }) : null }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)), [data, type, me]);

  const shown = useMemo(
    () => (me && radius ? places.filter((p) => p.km !== null && p.km <= radius) : places),
    [places, me, radius]
  );
  const outside = places.length - shown.length;

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return undefined;
    const map = L.map(boxRef.current, { center: [-6.92, 107.62], zoom: 9, scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; kontributor OpenStreetMap',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e) => {
      if (!pickingRef.current) return;
      setMe({ lat: e.latlng.lat, lng: e.latlng.lng, manual: true });
      setPicking(false);
      setGeoError('');
    });
    mapRef.current = map;
    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Penanda & radius.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds = [];
    if (me) {
      if (radius) {
        const circle = L.circle([me.lat, me.lng], { radius: radius * 1000, color: '#5B2A86', weight: 2, fillOpacity: 0.07, interactive: false }).addTo(layer);
        const edge = circle.getBounds();
        bounds.push(edge.getSouthWest(), edge.getNorthEast());
      } else {
        bounds.push([me.lat, me.lng]);
      }
      L.marker([me.lat, me.lng], { icon: meIcon, title: 'Posisi Anda', zIndexOffset: 1000 }).addTo(layer);
    }
    shown.filter(hasPoint).forEach((p) => {
      L.marker([p.lat, p.lng], { icon: pinIcon(COLORS[p.type], p.key === selected, p.approx), title: p.name, keyboard: true })
        .on('click', () => {
          setSelected(p.key);
          const card = document.getElementById(`fm-${p.key}`);
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        })
        .addTo(layer);
      if (!me || !radius) bounds.push([p.lat, p.lng]);
    });
    if (bounds.length > 1) map.fitBounds(bounds, { padding: [32, 32], maxZoom: 14, animate: false });
    else if (bounds.length === 1) map.setView(bounds[0], 13, { animate: false });
    // Pilihan penanda tidak menggeser ulang batas peta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, me, radius]);

  useEffect(() => {
    const map = mapRef.current;
    const p = shown.find((x) => x.key === selected);
    if (map && p && hasPoint(p)) map.panTo([p.lat, p.lng]);
  }, [selected, shown]);

  return (
    <main className="fx-page fm-page">
      <div className="cl-head">
        <h1>Peta lokasi</h1>
        <p>Tempat wisata dan sekolah School Visit di sekitar Anda.</p>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}

      <section className="fm-controls">
        <div className="fm-seg" role="group" aria-label="Jenis lokasi">
          {TYPES.map((t) => (
            <button key={t.key} type="button" aria-pressed={type === t.key} onClick={() => setType(t.key)}>{t.label}</button>
          ))}
        </div>
        <div className="fm-radius" role="group" aria-label="Radius dari posisi Anda">
          <span>Radius</span>
          {RADII.map((r) => (
            <button key={r} type="button" disabled={!me} aria-pressed={Boolean(me) && radius === r} onClick={() => setRadius(r)}>
              {r ? `${r} km` : 'Semua'}
            </button>
          ))}
        </div>
      </section>

      <section className="fm-mapbox">
        <div ref={boxRef} className={`fm-map ${picking ? 'is-picking' : ''}`} role="region" aria-label="Peta lokasi fasilitator" />
        <div className="fm-mapbar">
          <button type="button" className="btn btn-primary btn-sm" onClick={locate} disabled={locating}>
            {locating ? 'Mencari lokasi...' : 'Lokasi saya'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" aria-pressed={picking} onClick={() => setPicking((v) => !v)}>
            {picking ? 'Batal' : 'Tandai di peta'}
          </button>
          <span className="fm-legend"><i style={{ background: COLORS.venue }} />Wisata<i style={{ background: COLORS.visit }} />School Visit</span>
        </div>
      </section>

      {picking ? <div className="alert alert-info">Ketuk peta pada posisi Anda sekarang.</div> : null}
      {geoError && !me ? <div className="alert alert-warn">{geoError}</div> : null}
      {me && !me.manual && me.accuracy > 500 ? <p className="fx-muted">Akurasi lokasi sekitar {(me.accuracy / 1000).toFixed(1)} km.</p> : null}
      {data && !data.schoolVisitCertified ? (
        <div className="alert alert-info">
          Nama dan alamat sekolah terbuka setelah Anda punya sertifikat School Visit.{' '}
          <a href="/fasilitator/program?kategori=schoolvisit">Ikuti programnya</a>
        </div>
      ) : null}

      <section className="fm-list" aria-live="polite">
        <h2 className="cl-title">
          {me && radius ? `Dalam ${radius} km` : 'Semua lokasi'} <span className="fx-count">{shown.length}</span>
        </h2>
        {!data && !error ? <div className="skeleton" /> : null}
        {data && !shown.length ? (
          <div className="fx-empty">
            <strong>Tidak ada lokasi di radius ini</strong>
            {outside ? <button type="button" className="fx-link" onClick={() => setRadius(0)}>Tampilkan {outside} lokasi lainnya</button> : 'Belum ada lokasi untuk pilihan ini.'}
          </div>
        ) : null}
        {shown.map((p) => (
          <article key={p.key} id={`fm-${p.key}`} className={`fm-item is-${p.type} ${selected === p.key ? 'is-selected' : ''}`}>
            <button type="button" className="fm-item-main" onClick={() => setSelected(p.key)}>
              <span className="fm-item-top">
                <span className={`fx-tag ${p.mine ? 'is-ok' : 'is-auto'}`}>{p.tag}</span>
                <b>{p.km === null ? '-' : `${p.approx ? '± ' : ''}${p.km < 10 ? p.km.toFixed(1).replace('.', ',') : Math.round(p.km)} km`}</b>
              </span>
              <strong>{p.name}</strong>
              <small>{[dateLabel(p.date), p.time, p.detail].filter(Boolean).join(' · ')}</small>
              <small>{p.address}{p.approx ? ' (titik perkiraan)' : ''}</small>
            </button>
            <div className="fm-item-actions">
              <a className="btn btn-primary btn-sm" href={directionsUrl(p)} target="_blank" rel="noopener noreferrer">Petunjuk arah</a>
              <a className="btn btn-ghost btn-sm" href={searchUrl(p)} target="_blank" rel="noopener noreferrer">Google Maps</a>
            </div>
          </article>
        ))}
        {data && shown.length && outside ? (
          <button type="button" className="fx-link" onClick={() => setRadius(0)}>Tampilkan {outside} lokasi di luar radius</button>
        ) : null}
      </section>
    </main>
  );
}
