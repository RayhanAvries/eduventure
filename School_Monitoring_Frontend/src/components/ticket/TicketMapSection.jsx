import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import TicketVenueMap from './TicketVenueMap.jsx';
import { PROVINCES } from '../../data/indonesia-regions.js';

/**
 * TicketMapSection - pembelian tiket wisata dari peta besar.
 *
 *   - Kiri : peta besar, kotak gambar wisata bisa diklik.
 *   - Kanan: daftar wisata, atau ringkasan wisata terpilih + tombol beli tiket.
 *     Panel berdiri di samping peta (tidak menimpa peta maupun navigasi).
 *   - Filter provinsi memusatkan peta ke provinsi tersebut.
 *   - Belum punya akun -> daftar dulu, lalu langsung ke halaman tiket.
 */

export function rupiah(value) {
  return `Rp${Number(value || 0).toLocaleString('id-ID')}`;
}

export function ticketBuyPath(code) {
  return `/tiket/wisata/${encodeURIComponent(code)}`;
}

function initials(name) {
  return String(name || 'W').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function VenueThumb({ venue, className = '' }) {
  return (
    <span className={`tk-thumb ${className}`}>
      {venue.coverUrl ? <img src={venue.coverUrl} alt="" loading="lazy" /> : <span>{initials(venue.name)}</span>}
    </span>
  );
}

export default function TicketMapSection({ signedIn = false, mapHeight = 560, headingLevel = 'h2', onSelectVenue = null }) {
  const [venues, setVenues] = useState([]);
  const [state, setState] = useState('loading');
  const [province, setProvince] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [resetCount, setResetCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.publicVenues({}, controller.signal)
      .then((data) => { setVenues(data.venues || []); setState('ready'); })
      .catch((err) => { if (err.name !== 'AbortError') setState('error'); });
    return () => controller.abort();
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return venues
      .filter((v) => !province || v.province === province)
      .filter((v) => !q || [v.name, v.city, v.kind].join(' ').toLowerCase().includes(q));
  }, [venues, province, query]);

  const provinces = useMemo(() => PROVINCES.filter((p) => venues.some((v) => v.province === p.name)), [venues]);
  const current = venues.find((v) => v.code === selected) || null;
  const mapped = shown.filter((v) => v.latitude != null && v.longitude != null);

  // Fokus peta: provinsi terpilih (berpusat di provinsi, wisatanya ikut terlihat)
  // atau seluruh wisata. Kunci berubah -> peta dipusatkan ulang.
  const focus = useMemo(() => {
    const points = mapped.map((v) => [v.latitude, v.longitude]);
    if (province) {
      const prov = PROVINCES.find((p) => p.name === province);
      if (points.length) {
        return { key: `prov-${province}-${points.length}-${resetCount}`, bounds: prov ? [[prov.lat, prov.lng], ...points] : points, maxZoom: 10 };
      }
      if (prov) return { key: `prov-${province}-0-${resetCount}`, lat: prov.lat, lng: prov.lng, zoom: 8 };
    }
    if (points.length) return { key: `all-${points.length}-${resetCount}`, bounds: points, maxZoom: 12 };
    return { key: `id-${resetCount}`, lat: -2.5, lng: 118, zoom: 5 };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [province, mapped.length, resetCount]);

  function buyHref(code) {
    const target = ticketBuyPath(code);
    return signedIn ? target : `/masuk?next=${encodeURIComponent(target)}`;
  }
  function loginHref(code) {
    return `/masuk?next=${encodeURIComponent(ticketBuyPath(code))}`;
  }
  function closeDetail() {
    setSelected('');
    setResetCount((n) => n + 1);
  }

  const Heading = headingLevel;

  return (
    <div className="tk-section">
      <div className="tk-toolbar">
        <div className="tk-toolbar-title">
          <Heading className="tk-title">Eduventure: wisata edukasi</Heading>
          <p className="tk-sub">Pilih wisata di peta.</p>
        </div>
        <div className="tk-filters">
          <label className="sr-only" htmlFor="tk-q">Cari wisata</label>
          <input
            id="tk-q"
            className="input"
            placeholder="Cari nama wisata atau kota"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="sr-only" htmlFor="tk-prov">Provinsi</label>
          <select
            id="tk-prov"
            className="select"
            value={province}
            onChange={(e) => { setProvince(e.target.value); setSelected(''); }}
          >
            <option value="">Seluruh Indonesia</option>
            {(provinces.length ? provinces : PROVINCES).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </div>
      </div>

      <div className="tk-map-layout">
        <div className="tk-map-wrap">
          <TicketVenueMap
            venues={shown}
            selectedCode={selected}
            onSelect={(v) => setSelected(v.code)}
            focus={focus}
            height={mapHeight}
          />
          <span className="tk-map-count">{mapped.length} wisata di peta{province ? ` · ${province}` : ''}</span>
        </div>

        <aside className="tk-side" aria-live="polite" style={{ maxHeight: mapHeight }}>
          {current ? (
            <div className="tk-pop">
              <button type="button" className="tk-side-back" onClick={closeDetail}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                Kembali ke daftar wisata
              </button>
              <div className="tk-pop-cover">
                {current.coverUrl ? <img src={current.coverUrl} alt={`Foto ${current.name}`} /> : <span>{initials(current.name)}</span>}
              </div>
              <div className="tk-pop-body">
                <div className="tk-pop-tags">
                  {current.hasPhotobooth ? <span className="chip">Ada photobooth</span> : null}
                </div>
                <h3>{current.name}</h3>
                <p className="tk-pop-meta">{[current.kind, current.city].filter(Boolean).join(' · ')}</p>
                {current.description ? <p className="tk-pop-desc">{current.description}</p> : null}
                {onSelectVenue ? (
                  <button type="button" className="btn btn-primary btn-block" onClick={() => onSelectVenue(current.code)}>
                    Pesan Eduventure
                  </button>
                ) : (
                  <a className="btn btn-primary btn-block" href={buyHref(current.code)}>Pesan Eduventure</a>
                )}
                {!signedIn ? (
                  <p className="tk-pop-note">
                    Tiket dipesan oleh guru atau User. Belum punya akun?{' '}
                    <a href={`/daftar/user?next=${encodeURIComponent(ticketBuyPath(current.code))}`}>Daftar Akun Pribadi</a>
                    {' · '}
                    <a href={loginHref(current.code)}>Masuk</a>
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="tk-side-list">
              <div className="tk-side-head">
                <strong>{shown.length} wisata</strong>
                <small>Pilih wisata di peta atau dari daftar ini.</small>
              </div>
              {state === 'loading' ? <div className="skeleton" style={{ height: 64 }} /> : null}
              {state === 'error' ? <p className="tk-note">Daftar wisata belum dapat dimuat. Coba muat ulang halaman.</p> : null}
              {state === 'ready' && shown.length === 0 ? (
                <p className="tk-note">{venues.length ? 'Belum ada wisata di wilayah ini.' : 'Belum ada wisata yang membuka penjualan tiket.'}</p>
              ) : null}
              {shown.map((v) => (
                <button key={v.code} type="button" className="tk-card" onClick={() => setSelected(v.code)}>
                  <VenueThumb venue={v} />
                  <span className="tk-card-text">
                    <strong>{v.name}</strong>
                    <small>{[v.kind, v.city].filter(Boolean).join(' · ') || 'Wisata edukasi'}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
