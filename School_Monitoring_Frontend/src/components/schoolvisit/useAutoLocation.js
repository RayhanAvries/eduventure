import { useEffect, useRef, useState } from 'react';
import { regionCenter } from '../../data/indonesia-regions.js';

/**
 * useAutoLocation - titik lokasi otomatis dari nama tempat/alamat + kota.
 * Mencari ke OpenStreetMap (Nominatim) setelah pengguna berhenti mengetik;
 * bila tidak ketemu, memakai perkiraan pusat kota. Tanpa peta / pin manual.
 * Mengembalikan { point, label, status } dengan status:
 *   'idle' | 'searching' | 'found' | 'approx' | 'notfound'
 */
const cache = new Map();

export default function useAutoLocation(place, city, { enabled = true } = {}) {
  const [state, setState] = useState({ point: null, label: '', status: 'idle' });
  const timer = useRef(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const placeText = String(place || '').trim();
    const cityText = String(city || '').trim();
    if (placeText.length < 4 && cityText.length < 3) {
      setState({ point: null, label: '', status: 'idle' });
      return undefined;
    }
    const query = [placeText, cityText, 'Indonesia'].filter(Boolean).join(', ');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const my = ++seq.current;
      if (cache.has(query)) { setState(cache.get(query)); return; }
      setState((prev) => ({ ...prev, status: 'searching' }));
      let result = null;
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&accept-language=id&q=${encodeURIComponent(query)}`;
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        const data = res.ok ? await res.json() : [];
        if (Array.isArray(data) && data[0]) {
          result = { point: { lat: Number(data[0].lat), lng: Number(data[0].lon) }, label: data[0].display_name, status: 'found' };
        }
      } catch (err) { /* jaringan gagal: pakai perkiraan */ }
      if (!result && cityText) {
        const c = regionCenter(cityText, '');
        if (c && c.zoom >= 8 && Number.isFinite(c.lat)) result = { point: { lat: c.lat, lng: c.lng }, label: `Perkiraan pusat ${cityText}`, status: 'approx' };
      }
      if (!result) result = { point: null, label: '', status: 'notfound' };
      cache.set(query, result);
      if (my === seq.current) setState(result);
    }, 900);
    return () => window.clearTimeout(timer.current);
  }, [place, city, enabled]);

  return state;
}
