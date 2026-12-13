import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import api from '../../api/client.js';
import { PROVINCES, REGENCIES } from '../../data/indonesia-regions.js';
import '../../styles/address.css';

/**
 * AddressFields - alamat bertingkat yang konsisten di seluruh aplikasi.
 *
 *   Negara > Provinsi > Kota/Kabupaten > Kecamatan > Kelurahan/Desa > Kode pos
 *
 * - Indonesia: provinsi & kota dari data lokal; kecamatan dan kelurahan dimuat
 *   dari API; KODE POS TERISI OTOMATIS saat kelurahan/desa dipilih.
 * - Bisa juga dibalik: ketik kode pos 5 digit, wilayah terisi otomatis.
 * - Negara lain: isian bebas (provinsi/negara bagian, kota, kode pos).
 *
 * Props:
 *   value     { country, province, city, district, village, postalCode, street }
 *   onChange  (nextValue, fullAddressText) => void
 *   required  wajibkan provinsi, kota, kecamatan, kelurahan, kode pos, jalan
 *   streetLabel / streetPlaceholder  label untuk baris jalan
 *   idPrefix  awalan id agar label terhubung ke input (aksesibel)
 */

export const EMPTY_ADDRESS = {
  country: 'Indonesia',
  province: '',
  city: '',
  district: '',
  village: '',
  postalCode: '',
  street: '',
};

const COUNTRY_CODES = (
  'ID MY SG BN TH PH VN KH LA MM TL AU NZ JP KR CN TW HK IN PK BD LK NP SA AE QA KW OM BH JO EG TR '
  + 'GB IE NL DE FR BE LU CH AT IT ES PT DK NO SE FI PL CZ RU UA US CA MX BR AR CL CO PE ZA NG KE MA'
).split(' ');

function countryOptions() {
  let names = null;
  try { names = new Intl.DisplayNames(['id'], { type: 'region' }); } catch (err) { names = null; }
  const list = COUNTRY_CODES.map((code) => ({ code, name: names ? names.of(code) : code }))
    .filter((c) => c.name && c.name !== c.code);
  const indo = list.find((c) => c.code === 'ID') || { code: 'ID', name: 'Indonesia' };
  const rest = list.filter((c) => c.code !== 'ID').sort((a, b) => a.name.localeCompare(b.name, 'id'));
  return [indo, ...rest];
}

/** Kunci kota sama seperti backend (address.service.js postalKey). */
function postalKey(name) {
  let text = String(name || '').toLowerCase().trim();
  for (let i = 0; i < 3; i += 1) text = text.replace(/^(kabupaten|kab\.?|kota|administrasi|adm\.?)\s+/, '');
  text = text.replace(/\bdan\b/g, ' ').replace(/[^a-z0-9]/g, '');
  return text === 'pahuwato' ? 'pohuwato' : text;
}

const PROVINCE_FROM_DATASET = { 'Daerah Istimewa Yogyakarta': 'DI Yogyakarta' };

export function formatAddressText(addr = {}) {
  const isIndo = !addr.country || addr.country === 'Indonesia';
  return [
    addr.street,
    isIndo && addr.village ? `Kel./Desa ${addr.village}` : addr.village,
    isIndo && addr.district ? `Kec. ${addr.district}` : addr.district,
    addr.city,
    [addr.province, addr.postalCode].filter(Boolean).join(' '),
    !isIndo ? addr.country : '',
  ].map((p) => String(p || '').trim()).filter(Boolean).join(', ');
}

/** Pesan galat pertama bila alamat wajib belum lengkap, atau null. */
export function addressError(addr = {}) {
  const isIndo = !addr.country || addr.country === 'Indonesia';
  if (!addr.country) return 'Pilih negara.';
  if (!addr.province) return isIndo ? 'Pilih provinsi.' : 'Isi provinsi / negara bagian.';
  if (!addr.city) return isIndo ? 'Pilih kota/kabupaten.' : 'Isi kota.';
  if (isIndo && !addr.district) return 'Pilih kecamatan.';
  if (isIndo && !addr.village) return 'Pilih kelurahan/desa.';
  if (isIndo && !/^\d{5}$/.test(addr.postalCode || '')) return 'Kode pos harus 5 digit angka.';
  if (!String(addr.street || '').trim()) return 'Isi nama jalan dan nomor bangunan.';
  return null;
}

export default function AddressFields({
  value,
  onChange,
  required = false,
  idPrefix,
  streetLabel = 'Jalan, nomor, RT/RW',
  streetPlaceholder = 'Contoh: Jl. Merdeka No. 10, RT 02/RW 05',
  compact = false,
}) {
  const autoId = useId();
  const pid = idPrefix || `addr-${autoId}`;
  const addr = { ...EMPTY_ADDRESS, ...(value || {}) };
  const isIndo = addr.country === 'Indonesia';
  const countries = useMemo(countryOptions, []);

  const [districts, setDistricts] = useState([]);
  const [villages, setVillages] = useState([]);
  const [loading, setLoading] = useState('');
  const [hint, setHint] = useState(null);
  const [postalChoices, setPostalChoices] = useState([]);
  const [cityChoices, setCityChoices] = useState([]);
  const lastLookup = useRef('');

  function emit(patch) {
    const next = { ...addr, ...patch };
    if (onChange) onChange(next, formatAddressText(next));
  }

  const cities = useMemo(
    () => REGENCIES.filter((r) => r.province === addr.province)
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'id') : a.type === 'Kota' ? -1 : 1)),
    [addr.province]
  );

  // Muat kecamatan saat kota berubah.
  useEffect(() => {
    setDistricts([]);
    if (!isIndo || !addr.province || !addr.city) return undefined;
    const ctrl = new AbortController();
    setLoading('district');
    api.addressDistricts(addr.province, addr.city, ctrl.signal)
      .then((res) => {
        setDistricts(res.districts || []);
        setHint((h) => (h && h.tone === 'error' ? null : h));
      })
      .catch((err) => { if (err.name !== 'AbortError') setHint({ tone: 'error', text: err.message }); })
      .finally(() => setLoading(''));
    return () => ctrl.abort();
  }, [isIndo, addr.province, addr.city]);

  // Muat kelurahan/desa saat kecamatan berubah.
  useEffect(() => {
    setVillages([]);
    if (!isIndo || !addr.district) return undefined;
    const ctrl = new AbortController();
    setLoading('village');
    api.addressVillages(addr.province, addr.city, addr.district, ctrl.signal)
      .then((res) => { setVillages(res.villages || []); })
      .catch((err) => { if (err.name !== 'AbortError') setHint({ tone: 'error', text: err.message }); })
      .finally(() => setLoading(''));
    return () => ctrl.abort();
  }, [isIndo, addr.province, addr.city, addr.district]);

  function applyMatch(match) {
    const province = PROVINCE_FROM_DATASET[match.province] || match.province;
    const key = match.regencyKey || postalKey(match.regency);
    const candidates = REGENCIES.filter((r) => r.province === province && postalKey(r.name) === key);
    // Nama kembar (mis. Kota Bandung & Kabupaten Bandung): sumber data kode pos
    // tidak membedakannya, jadi pengguna diminta memastikan, bukan ditebak diam-diam.
    const keep = candidates.find((c) => c.label === addr.city);
    const city = keep ? keep.label : (candidates.length ? candidates[0].label : addr.city);
    emit({ province, city, district: match.district, village: match.village, postalCode: match.postalCode });
    setPostalChoices([]);
    setCityChoices(candidates.length > 1 ? candidates.map((c) => c.label) : []);
    setHint({
      tone: candidates.length > 1 ? 'info' : 'ok',
      text: candidates.length > 1
        ? `Wilayah terisi dari kode pos ${match.postalCode}. Nama ${candidates[0].name} dipakai oleh kota dan kabupaten; pastikan pilihannya di bawah.`
        : `Wilayah terisi otomatis dari kode pos ${match.postalCode}.`,
    });
  }

  // Kode pos diketik lebih dulu -> isi wilayah otomatis.
  async function lookupPostal(code) {
    if (!isIndo || !/^\d{5}$/.test(code) || lastLookup.current === code) return;
    if (addr.village && villages.some((v) => v.name === addr.village && v.postalCode === code)) return;
    lastLookup.current = code;
    setLoading('postal');
    try {
      const res = await api.addressByPostalCode(code);
      const matches = res.matches || [];
      if (matches.length === 1) applyMatch(matches[0]);
      else {
        setPostalChoices(matches);
        setHint({ tone: 'info', text: `Kode pos ${code} dipakai ${matches.length} kelurahan/desa. Pilih salah satu di bawah.` });
      }
    } catch (err) {
      setHint({ tone: 'error', text: err.message });
    } finally {
      setLoading('');
    }
  }

  const req = required ? ' *' : '';
  const currentCity = REGENCIES.find((r) => r.label === addr.city && r.province === addr.province);
  const hasTwin = Boolean(currentCity) && REGENCIES.some(
    (r) => r.province === addr.province && r.name === currentCity.name && r.label !== currentCity.label
  );
  const full = formatAddressText(addr);

  return (
    <div className={`addr ${compact ? 'is-compact' : ''}`}>
      <div className="addr-grid">
        <div className="field">
          <label className="label" htmlFor={`${pid}-country`}>Negara{req}</label>
          <select
            id={`${pid}-country`}
            className="input"
            value={addr.country}
            onChange={(e) => {
              setHint(null);
              setPostalChoices([]);
              emit({ country: e.target.value, province: '', city: '', district: '', village: '', postalCode: '' });
            }}
          >
            {countries.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}
          </select>
        </div>

        {isIndo ? (
          <>
            <div className="field">
              <label className="label" htmlFor={`${pid}-province`}>Provinsi{req}</label>
              <select
                id={`${pid}-province`}
                className="input"
                value={addr.province}
                required={required}
                onChange={(e) => {
                  setCityChoices([]);
                  emit({ province: e.target.value, city: '', district: '', village: '', postalCode: '' });
                }}
              >
                <option value="">Pilih provinsi</option>
                {PROVINCES.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-city`}>Kota / Kabupaten{req}</label>
              <select
                id={`${pid}-city`}
                className="input"
                value={addr.city}
                required={required}
                disabled={!addr.province}
                onChange={(e) => {
                  setCityChoices([]);
                  emit({ city: e.target.value, district: '', village: '', postalCode: '' });
                }}
              >
                <option value="">{addr.province ? 'Pilih kota/kabupaten' : 'Pilih provinsi dulu'}</option>
                {cities.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-district`}>Kecamatan{req}</label>
              <select
                id={`${pid}-district`}
                className="input"
                value={addr.district}
                required={required}
                disabled={!addr.city || loading === 'district'}
                onChange={(e) => emit({ district: e.target.value, village: '', postalCode: '' })}
              >
                <option value="">
                  {loading === 'district' ? 'Memuat kecamatan...' : addr.city ? 'Pilih kecamatan' : 'Pilih kota/kabupaten dulu'}
                </option>
                {addr.district && !districts.includes(addr.district) ? <option value={addr.district}>{addr.district}</option> : null}
                {districts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-village`}>Kelurahan / Desa{req}</label>
              <select
                id={`${pid}-village`}
                className="input"
                value={addr.village}
                required={required}
                disabled={!addr.district || loading === 'village'}
                onChange={(e) => {
                  const picked = villages.find((v) => v.name === e.target.value);
                  lastLookup.current = picked ? picked.postalCode : '';
                  setHint(picked ? { tone: 'ok', text: `Kode pos ${picked.postalCode} terisi otomatis.` } : null);
                  emit({ village: e.target.value, postalCode: picked ? picked.postalCode : '' });
                }}
              >
                <option value="">
                  {loading === 'village' ? 'Memuat kelurahan/desa...' : addr.district ? 'Pilih kelurahan/desa' : 'Pilih kecamatan dulu'}
                </option>
                {addr.village && !villages.some((v) => v.name === addr.village) ? <option value={addr.village}>{addr.village}</option> : null}
                {villages.map((v) => <option key={`${v.name}-${v.postalCode}`} value={v.name}>{v.name} ({v.postalCode})</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-postal`}>Kode pos{req}</label>
              <input
                id={`${pid}-postal`}
                className={`input addr-postal ${addr.village && addr.postalCode ? 'is-auto' : ''}`}
                inputMode="numeric"
                maxLength={5}
                placeholder="Otomatis, atau ketik 5 digit"
                value={addr.postalCode}
                required={required}
                onChange={(e) => {
                  const code = e.target.value.replace(/\D/g, '').slice(0, 5);
                  emit({ postalCode: code });
                  if (code.length === 5) lookupPostal(code);
                }}
              />
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label className="label" htmlFor={`${pid}-province`}>Provinsi / Negara bagian{req}</label>
              <input id={`${pid}-province`} className="input" value={addr.province} required={required} onChange={(e) => emit({ province: e.target.value })} />
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-city`}>Kota{req}</label>
              <input id={`${pid}-city`} className="input" value={addr.city} required={required} onChange={(e) => emit({ city: e.target.value })} />
            </div>
            <div className="field">
              <label className="label" htmlFor={`${pid}-postal`}>Kode pos</label>
              <input id={`${pid}-postal`} className="input" value={addr.postalCode} onChange={(e) => emit({ postalCode: e.target.value.slice(0, 12) })} />
            </div>
          </>
        )}
      </div>

      {postalChoices.length ? (
        <div className="addr-choices" role="list" aria-label="Pilihan wilayah untuk kode pos">
          {postalChoices.map((m) => (
            <button key={`${m.district}-${m.village}`} type="button" className="addr-choice" onClick={() => applyMatch(m)}>
              <strong>{m.village}</strong>
              <span>Kec. {m.district}, {m.regency}, {PROVINCE_FROM_DATASET[m.province] || m.province}</span>
            </button>
          ))}
        </div>
      ) : null}

      {isIndo && hasTwin && districts.length ? (
        <p className="addr-hint">
          Kecamatan Kota dan Kabupaten {currentCity.name} digabung.
        </p>
      ) : null}

      {cityChoices.length > 1 ? (
        <div className="addr-citypick" role="radiogroup" aria-label="Pastikan kota atau kabupaten">
          {cityChoices.map((label) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={addr.city === label}
              className={`addr-citybtn ${addr.city === label ? 'is-active' : ''}`}
              onClick={() => emit({ city: label })}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {loading === 'postal' ? <p className="addr-hint">Mencari wilayah dari kode pos...</p> : null}
      {hint ? <p className={`addr-hint is-${hint.tone}`} role={hint.tone === 'error' ? 'alert' : 'status'}>{hint.text}</p> : null}

      <div className="field">
        <label className="label" htmlFor={`${pid}-street`}>{streetLabel}{req}</label>
        <input
          id={`${pid}-street`}
          className="input"
          placeholder={streetPlaceholder}
          value={addr.street}
          required={required}
          onChange={(e) => emit({ street: e.target.value })}
        />
      </div>

      {full ? (
        <div className="addr-preview">
          <span>Alamat lengkap</span>
          <p>{full}</p>
        </div>
      ) : null}
    </div>
  );
}
