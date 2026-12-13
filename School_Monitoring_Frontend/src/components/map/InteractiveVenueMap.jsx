import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * InteractiveVenueMap - peta OpenStreetMap (Leaflet) untuk wisata edukasi.
 *
 * Tiga mode:
 *   overview : banyak wisata (landing page, /kunjungan) + popup ringkas
 *   detail   : satu wisata + titik pos
 *   edit     : pemilik wisata (/pengelola-wisata) memindah pin utama & titik pos,
 *              klik peta untuk menaruh titik baru
 *
 * Penanda dibuat dari SVG (divIcon), jadi tidak butuh berkas gambar Leaflet.
 */

export const PIN_CATEGORIES = [
  { code: 'gerbang', label: 'Gerbang masuk', color: '#0F766E' },
  { code: 'parkir', label: 'Parkir bus sekolah', color: '#1D4ED8' },
  { code: 'basecamp', label: 'Basecamp / registrasi', color: '#5B2A86' },
  { code: 'pos', label: 'Pos misi', color: '#B45309' },
  { code: 'evakuasi', label: 'Titik kumpul evakuasi', color: '#15803D' },
  { code: 'ibadah', label: 'Tempat ibadah', color: '#475569' },
  { code: 'kantin', label: 'Kantin', color: '#C2410C' },
  { code: 'toilet', label: 'Toilet', color: '#0369A1' },
  { code: 'lainnya', label: 'Lainnya', color: '#6B7280' },
];

export function pinMeta(category) {
  return PIN_CATEGORIES.find((c) => c.code === category) || PIN_CATEGORIES[PIN_CATEGORIES.length - 1];
}

const INDONESIA = { lat: -2.5, lng: 118, zoom: 5 };

function escapeHtml(text) {
  return String(text || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function markerIcon(color, { size = 34, label = '' } = {}) {
  const safe = /^#[0-9a-f]{6}$/i.test(color) ? color : '#5B2A86';
  const text = label ? `<text x="16" y="19" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="Arial">${escapeHtml(label).slice(0, 2)}</text>` : '<circle cx="16" cy="15" r="5" fill="#fff"/>';
  return L.divIcon({
    className: 'kv-map-marker',
    html: `<svg width="${size}" height="${Math.round(size * 1.3)}" viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 41 16 41s15-14 15-25.2C31 7.6 24.3 1 16 1z" fill="${safe}" stroke="#fff" stroke-width="2"/>${text}</svg>`,
    iconSize: [size, Math.round(size * 1.3)],
    iconAnchor: [size / 2, Math.round(size * 1.3)],
    popupAnchor: [0, -Math.round(size * 1.15)],
  });
}

export default function InteractiveVenueMap({
  mode = 'overview',
  venues = [],
  mainPoint = null,
  zoom = 14,
  pins = [],
  center = null,
  height = 420,
  selectedPinId = null,
  accent = '#5B2A86',
  focus = null,
  venueHref = (v) => `/tiket/wisata/${encodeURIComponent(v.code)}`,
  onMainPointChange,
  onMapClick,
  onPinMove,
  onSelectPin,
  ariaLabel = 'Peta lokasi wisata edukasi',
}) {
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const handlers = useRef({});
  handlers.current = { onMainPointChange, onMapClick, onPinMove, onSelectPin };

  // Inisialisasi peta sekali.
  useEffect(() => {
    if (!boxRef.current || mapRef.current) return undefined;
    const start = center || (mainPoint && mainPoint.lat != null ? { ...mainPoint, zoom } : INDONESIA);
    const map = L.map(boxRef.current, {
      center: [start.lat, start.lng],
      zoom: start.zoom || zoom,
      // Roda mouse tidak memperbesar peta agar halaman tetap mudah di-scroll; pakai tombol +/-.
      scrollWheelZoom: false,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; kontributor OpenStreetMap',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (event) => {
      if (handlers.current.onMapClick) handlers.current.onMapClick({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    mapRef.current = map;
    // Ukuran kontainer kadang berubah setelah render (tab, drawer).
    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gambar ulang penanda setiap data berubah.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds = [];

    if (mode === 'overview') {
      venues.filter((v) => v.latitude != null && v.longitude != null).forEach((v) => {
        const marker = L.marker([v.latitude, v.longitude], { icon: markerIcon(accent), title: v.name, keyboard: true });
        const price = v.minPrice ? `<div class="kv-pop-meta">Mulai Rp${Number(v.minPrice).toLocaleString('id-ID')} per anak</div>` : '';
        marker.bindPopup(
          `<div class="kv-pop"><strong>${escapeHtml(v.name)}</strong>`
          + `<div class="kv-pop-meta">${escapeHtml([v.kind, v.city].filter(Boolean).join(' · '))}</div>${price}`
          + (venueHref ? `<a class="kv-pop-link" href="${escapeHtml(venueHref(v))}">Lihat wisata</a>` : '')
          + '</div>'
        );
        marker.addTo(layer);
        bounds.push([v.latitude, v.longitude]);
      });
      if (bounds.length === 1) map.setView(bounds[0], 11);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
      return;
    }

    if (mainPoint && mainPoint.lat != null && mainPoint.lng != null) {
      const main = L.marker([mainPoint.lat, mainPoint.lng], {
        icon: markerIcon(accent, { size: 42 }),
        draggable: mode === 'edit',
        title: 'Lokasi utama wisata',
        keyboard: true,
        zIndexOffset: 500,
      });
      main.bindTooltip('Lokasi utama', { direction: 'top', offset: [0, -48] });
      if (mode === 'edit') {
        main.on('dragend', () => {
          const p = main.getLatLng();
          if (handlers.current.onMainPointChange) handlers.current.onMainPointChange({ lat: p.lat, lng: p.lng });
        });
      }
      main.addTo(layer);
      bounds.push([mainPoint.lat, mainPoint.lng]);
    }

    pins.forEach((pin, index) => {
      const meta = pinMeta(pin.category);
      const marker = L.marker([pin.lat, pin.lng], {
        icon: markerIcon(pin.color || meta.color, { size: pin.id === selectedPinId ? 38 : 30, label: String(index + 1) }),
        draggable: mode === 'edit',
        title: pin.name,
        keyboard: true,
      });
      marker.bindPopup(
        `<div class="kv-pop"><strong>${escapeHtml(pin.name)}</strong><div class="kv-pop-meta">${escapeHtml(meta.label)}</div>`
        + (pin.description ? `<div class="kv-pop-desc">${escapeHtml(pin.description)}</div>` : '')
        + `<a class="kv-pop-link" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}">Buka di Google Maps</a></div>`
      );
      marker.on('click', () => { if (handlers.current.onSelectPin) handlers.current.onSelectPin(pin.id); });
      if (mode === 'edit') {
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          if (handlers.current.onPinMove) handlers.current.onPinMove(pin.id, { lat: p.lat, lng: p.lng });
        });
      }
      marker.addTo(layer);
      bounds.push([pin.lat, pin.lng]);
    });

    if (mode === 'detail' && bounds.length > 1) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
    }
  }, [mode, venues, mainPoint, pins, selectedPinId, accent, venueHref]);

  // Arahkan peta ke titik tertentu (klik daftar pos, hasil pencarian).
  useEffect(() => {
    if (!mapRef.current || !focus || focus.lat == null) return;
    mapRef.current.flyTo([focus.lat, focus.lng], focus.zoom || mapRef.current.getZoom(), { duration: 0.6 });
  }, [focus]);

  return (
    <div
      ref={boxRef}
      className={`kv-map kv-map-${mode}`}
      style={{ height }}
      role="region"
      aria-label={ariaLabel}
    />
  );
}
