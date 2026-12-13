import React, { useMemo, useState } from 'react';
import InteractiveVenueMap from './InteractiveVenueMap.jsx';
import { CoordinateBox, CoordinateInput, round6 } from './Coordinates.jsx';
import { regionCenter } from '../../data/indonesia-regions.js';

/**
 * SchoolLocationPicker - tandai titik koordinat sekolah di peta
 * (klik peta, geser pin, isi manual, atau pakai lokasi perangkat).
 *
 * value     { lat, lng } | null
 * onChange  ({ lat, lng }) => void
 * city      kota sekolah untuk titik awal peta bila belum ditandai
 * readOnly  tampilkan saja (untuk invoice / admin)
 */
export default function SchoolLocationPicker({ value, onChange, city = '', province = '', readOnly = false, height = 320, label = 'Titik koordinat sekolah' }) {
  const [focus, setFocus] = useState(null);
  const has = value && Number.isFinite(Number(value.lat)) && Number.isFinite(Number(value.lng));
  const start = useMemo(() => {
    if (has) return { lat: Number(value.lat), lng: Number(value.lng), zoom: 17 };
    const c = regionCenter(city || '', province || '');
    return { lat: c.lat, lng: c.lng, zoom: c.zoom || 12 };
  }, [has, value, city, province]);

  function set(point) {
    if (readOnly || !onChange) return;
    const p = { lat: round6(point.lat), lng: round6(point.lng) };
    onChange(p);
    setFocus({ ...p, zoom: 17, key: Date.now() });
  }

  return (
    <div className="school-loc">
      <InteractiveVenueMap
        mode={readOnly ? 'detail' : 'edit'}
        mainPoint={has ? { lat: Number(value.lat), lng: Number(value.lng) } : null}
        zoom={17}
        center={start}
        focus={focus}
        height={height}
        onMapClick={readOnly ? undefined : set}
        onMainPointChange={readOnly ? undefined : set}
        ariaLabel="Peta lokasi sekolah"
      />
      {!readOnly ? (
        <p className="hint" style={{ margin: '6px 0 0' }}>
          {has ? 'Geser pin atau klik peta untuk memperbaiki titik.' : 'Klik peta tepat di gerbang sekolah, atau isi koordinat di bawah.'}
        </p>
      ) : null}
      <div style={{ marginTop: 8 }}>
        <CoordinateBox lat={has ? value.lat : null} lng={has ? value.lng : null} label={label} compact={readOnly} />
      </div>
      {!readOnly ? <div style={{ marginTop: 8 }}><CoordinateInput idPrefix="school-loc" onApply={set} /></div> : null}
    </div>
  );
}
