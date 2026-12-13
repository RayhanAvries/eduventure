import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import InteractiveVenueMap from '../map/InteractiveVenueMap.jsx';
import { regionCenter, searchRegions } from '../../data/indonesia-regions.js';
import { CoordinateBox, CoordinateInput } from '../map/Coordinates.jsx';

/**
 * VenueMapEditor - tab "Peta Lokasi" untuk pemilik wisata (/pengelola-wisata).
 * Hanya satu titik: lokasi wisata. Klik peta atau geser pin, lalu simpan.
 */
function round6(n) {
  return Math.round(Number(n) * 1e6) / 1e6;
}

export default function VenueMapEditor({ notify, accent = '#0F766E' }) {
  const [venue, setVenue] = useState(null);
  const [main, setMain] = useState(null);
  const [zoom, setZoom] = useState(15);
  const [focus, setFocus] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchNote, setSearchNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api.venueProfile();
      const v = data.venue;
      setVenue(v);
      setZoom(v.mapZoom || 15);
      if (v.latitude != null && v.longitude != null) {
        setMain({ lat: v.latitude, lng: v.longitude });
      } else {
        setMain(null);
        const c = regionCenter(v.city || '', v.province || '');
        setFocus({ lat: c.lat, lng: c.lng, zoom: c.zoom, key: Date.now() });
      }
      setQuery(v.city || '');
      setDirty(false);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function setPoint(point) {
    setMain({ lat: round6(point.lat), lng: round6(point.lng) });
    setDirty(true);
  }

  async function search(event) {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchNote('');
    setResults([]);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&accept-language=id&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('search failed');
      const data = await res.json();
      const list = (Array.isArray(data) ? data : []).map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
      if (list.length === 0) throw new Error('empty');
      setResults(list);
    } catch (err) {
      const local = searchRegions(q, '', 5).map((r) => ({ label: `${r.label}, ${r.province} (perkiraan)`, lat: r.lat, lng: r.lng, approx: true }));
      setResults(local);
      setSearchNote(local.length ? 'Menampilkan perkiraan lokasi kota. Geser pin ke titik yang tepat.' : 'Lokasi tidak ditemukan.');
    } finally {
      setSearching(false);
    }
  }

  function pickResult(r) {
    setFocus({ lat: r.lat, lng: r.lng, zoom: r.approx ? 12 : 16, key: Date.now() });
    if (!r.approx) setPoint(r);
    setResults([]);
  }

  async function save() {
    if (!main) {
      setError('Tandai lokasi wisata di peta dulu.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const data = await api.venueUpdateMap({ latitude: main.lat, longitude: main.lng, mapZoom: zoom });
      setVenue(data.venue);
      setDirty(false);
      if (notify) notify(data.message || 'Lokasi tersimpan.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!venue) {
    return <section className="card">{error ? <div className="alert alert-error">{error}</div> : <div className="skeleton" style={{ height: 300 }} />}</section>;
  }

  return (
    <section className="card vme">
      <div className="card-head">
        <div>
          <h2 className="card-title">Peta Lokasi</h2>
          <p className="card-desc">Tandai lokasi wisata. Klik peta atau geser pin.</p>
        </div>
        <div className="vme-save">
          {dirty ? <span className="chip chip-warn">Belum disimpan</span> : <span className="chip chip-ok">Tersimpan</span>}
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </div>
      </div>

      {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

      <form className="vme-search" onSubmit={search}>
        <label className="sr-only" htmlFor="vme-q">Cari kota atau alamat</label>
        <input id="vme-q" className="input" placeholder="Cari kota atau alamat" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="btn btn-ghost" disabled={searching}>{searching ? 'Mencari...' : 'Cari'}</button>
      </form>
      {searchNote ? <p className="hint">{searchNote}</p> : null}
      {results.length > 0 ? (
        <ul className="vme-results">
          {results.map((r, i) => (
            <li key={i}><button type="button" onClick={() => pickResult(r)}>{r.label}</button></li>
          ))}
        </ul>
      ) : null}

      <div className="vme-grid">
        <InteractiveVenueMap
          mode="edit"
          mainPoint={main}
          zoom={zoom}
          pins={[]}
          center={main ? { ...main, zoom } : null}
          focus={focus}
          accent={accent}
          height={460}
          onMapClick={setPoint}
          onMainPointChange={setPoint}
          ariaLabel="Peta lokasi wisata"
        />

        <div className="vme-side">
          <div className="vme-main">
            <strong>Lokasi wisata</strong>
            <CoordinateBox lat={main ? main.lat : null} lng={main ? main.lng : null} label="Koordinat" compact />
            <CoordinateInput
              idPrefix="vme-main"
              onApply={(p) => {
                setPoint(p);
                setFocus({ ...p, zoom: 17, key: Date.now() });
              }}
            />
            {main ? (
              <>
                <div className="vme-main-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFocus({ ...main, zoom: 17, key: Date.now() })}>Lihat di peta</button>
                </div>
                <label className="field" style={{ marginTop: 8 }}>
                  <span className="label">Zoom awal</span>
                  <input type="range" min={12} max={18} value={zoom} onChange={(e) => { setZoom(Number(e.target.value)); setDirty(true); }} />
                </label>
              </>
            ) : <span className="hint">Belum ditandai.</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
