import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * TicketVenueMap - peta besar pembelian tiket di halaman utama.
 *
 * Setiap wisata tampil sebagai KOTAK GAMBAR (foto sampul dari pengelola, atau
 * inisial bila belum ada foto). Ukuran kotak mengikuti tingkat zoom: kecil saat
 * peta diperkecil, besar saat diperbesar. Klik kotak -> onSelect(venue).
 *
 * Props tampilan:
 *   selectedCode : wisata terpilih -> peta diperbesar sampai zoom maksimum.
 *   focus        : { key, lat, lng, zoom } atau { key, bounds } untuk memusatkan
 *                  peta (mis. saat memilih provinsi).
 */

const INDONESIA = { lat: -2.5, lng: 118, zoom: 5 };
const MAX_ZOOM = 19;

function escapeHtml(text) {
  return String(text || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function initials(name) {
  return String(name || 'W').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

/** Ukuran kotak per tingkat zoom: s (kecil, tanpa nama), m, l. */
function sizeFor(zoom) {
  if (zoom <= 7) return 's';
  if (zoom <= 10) return 'm';
  return 'l';
}

// Kotak sampul 3:4 (lebar x tinggi); h = tinggi total termasuk label nama.
const SIZES = { s: { box: 24, h: 32 }, m: { box: 42, h: 78 }, l: { box: 66, h: 114 } };

function tileIcon(venue, selected, size) {
  const dim = SIZES[size];
  const img = venue.coverUrl
    ? `<img src="${escapeHtml(venue.coverUrl)}" alt="" loading="lazy" />`
    : `<span class="tk-tile-initial">${escapeHtml(initials(venue.name))}</span>`;
  const label = String(venue.name || '').length > 22 ? `${String(venue.name).slice(0, 21)}.` : venue.name;
  const width = size === 's' ? dim.box : Math.max(dim.box + 16, 96);
  return L.divIcon({
    className: 'tk-tile-marker',
    html: `<div class="tk-tile is-${size} ${selected ? 'is-selected' : ''}">`
      + `<div class="tk-tile-img">${img}</div>`
      + (size === 's' ? '' : `<div class="tk-tile-name">${escapeHtml(label)}</div>`)
      + '</div>',
    iconSize: [width, dim.h],
    iconAnchor: [width / 2, size === 's' ? dim.h / 2 : dim.h],
  });
}

export default function TicketVenueMap({ venues = [], selectedCode = '', onSelect, focus = null, height = 560 }) {
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markersRef = useRef([]);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const selectRef = useRef(onSelect);
  const stateRef = useRef({ selectedCode, size: 's' });
  selectRef.current = onSelect;
  stateRef.current.selectedCode = selectedCode;

  /** Pusatkan peta ke fokus saat ini (seluruh wisata atau provinsi). */
  function applyFocus(map, animate = true) {
    const f = focusRef.current;
    if (!map || !f) return;
    const opts = { duration: animate ? 0.9 : 0 };
    if (f.bounds && f.bounds.length > 1) {
      if (animate) map.flyToBounds(f.bounds, { padding: [50, 50], maxZoom: f.maxZoom || 11, ...opts });
      else map.fitBounds(f.bounds, { padding: [50, 50], maxZoom: f.maxZoom || 11 });
    } else if (f.bounds && f.bounds.length === 1) {
      if (animate) map.flyTo(f.bounds[0], f.zoom || 11, opts); else map.setView(f.bounds[0], f.zoom || 11);
    } else if (f.lat != null) {
      if (animate) map.flyTo([f.lat, f.lng], f.zoom || 8, opts); else map.setView([f.lat, f.lng], f.zoom || 8);
    }
  }

  function refreshIcons() {
    const map = mapRef.current;
    if (!map) return;
    const size = sizeFor(map.getZoom());
    stateRef.current.size = size;
    markersRef.current.forEach(({ marker, venue }) => {
      const selected = venue.code === stateRef.current.selectedCode;
      marker.setIcon(tileIcon(venue, selected, size));
      marker.setZIndexOffset(selected ? 1000 : 0);
    });
  }

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return undefined;
    const map = L.map(boxRef.current, {
      center: [INDONESIA.lat, INDONESIA.lng],
      zoom: INDONESIA.zoom,
      maxZoom: MAX_ZOOM,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: MAX_ZOOM,
      attribution: '&copy; kontributor OpenStreetMap',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    map.on('zoomend', () => {
      if (sizeFor(map.getZoom()) !== stateRef.current.size) refreshIcons();
    });
    // Ukuran wadah baru final setelah tata letak selesai: hitung ulang lalu sesuaikan.
    const timer = window.setTimeout(() => { map.invalidateSize(); applyFocus(map, false); }, 250);
    let observer = null;
    if (window.ResizeObserver) {
      let last = 0;
      observer = new window.ResizeObserver((entries) => {
        const w = Math.round(entries[0].contentRect.width);
        if (w && w !== last) { last = w; map.invalidateSize(); }
      });
      observer.observe(boxRef.current);
    }
    return () => {
      window.clearTimeout(timer);
      if (observer) observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Gambar ulang penanda saat daftar wisata atau pilihan berubah.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const size = sizeFor(map.getZoom());
    stateRef.current.size = size;
    const mapped = venues.filter((v) => v.latitude != null && v.longitude != null);
    markersRef.current = mapped.map((v) => {
      const selected = v.code === selectedCode;
      const marker = L.marker([v.latitude, v.longitude], {
        icon: tileIcon(v, selected, size),
        title: `${v.name} - klik untuk beli tiket`,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: selected ? 1000 : 0,
      });
      marker.on('click', () => { if (selectRef.current) selectRef.current(v); });
      marker.addTo(layer);
      return { marker, venue: v };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venues, selectedCode]);

  // Wisata dipilih: perbesar sampai zoom maksimum.
  useEffect(() => {
    const map = mapRef.current;
    const v = venues.find((x) => x.code === selectedCode);
    if (map && v && v.latitude != null) {
      map.flyTo([v.latitude, v.longitude], MAX_ZOOM, { duration: 1.1 });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode]);

  // Fokus wilayah (provinsi / seluruh wisata) berubah -> pusatkan ulang.
  useEffect(() => {
    applyFocus(mapRef.current, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus && focus.key]);

  return (
    <div
      ref={boxRef}
      className="kv-map tk-map"
      style={{ height }}
      role="region"
      aria-label="Peta wisata edukasi. Klik kotak gambar wisata untuk membeli tiket."
    />
  );
}
