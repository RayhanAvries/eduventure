import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PROVINCES, findRegion, searchRegions } from '../../data/indonesia-regions.js';

/**
 * RegionAutocomplete - pilih Kota/Kabupaten se-Indonesia dengan ketik cepat.
 *
 * Props:
 *   value         label kota tersimpan, mis. "Kota Bandung" (atau teks lama bebas)
 *   province      provinsi terpilih (opsional)
 *   onChange      ({ city, province, region }) dipanggil saat memilih / mengosongkan
 *   withProvince  tampilkan pilihan provinsi di atas kolom kota
 *   label, id, required, placeholder, hint, disabled
 *
 * Data wilayah dimuat lokal (514 kab/kota), jadi tidak butuh login atau internet.
 * Aksesibel: pola combobox ARIA, navigasi panah atas/bawah, Enter, Escape.
 */
export default function RegionAutocomplete({
  value = '',
  province = '',
  onChange,
  withProvince = false,
  label = 'Kota / Kabupaten',
  provinceLabel = 'Provinsi',
  id,
  required = false,
  placeholder = 'Ketik nama kota, mis. Bandung',
  hint = '',
  disabled = false,
}) {
  const autoId = useId();
  const inputId = id || `region-${autoId}`;
  const listId = `${inputId}-list`;
  const [text, setText] = useState(value || '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);

  useEffect(() => { setText(value || ''); }, [value]);

  useEffect(() => {
    function onDocClick(event) {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const results = useMemo(() => searchRegions(text, province, 12), [text, province]);
  const matched = findRegion(value, province);

  function choose(region) {
    setText(region.label);
    setOpen(false);
    if (onChange) onChange({ city: region.label, province: region.province, region });
  }

  function handleKey(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter' && open && results[active]) {
      event.preventDefault();
      choose(results[active]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  function handleBlur() {
    // Bila teks persis cocok dengan wilayah, simpan otomatis.
    window.setTimeout(() => {
      const exact = findRegion(text, province);
      if (exact && exact.label !== value) choose(exact);
      if (!text.trim() && value && onChange) onChange({ city: '', province, region: null });
    }, 120);
  }

  return (
    <div className="region-field" ref={wrapRef}>
      {withProvince ? (
        <div className="field">
          <label className="label" htmlFor={`${inputId}-prov`}>{provinceLabel}</label>
          <select
            id={`${inputId}-prov`}
            className="select"
            value={province || ''}
            disabled={disabled}
            onChange={(e) => {
              const nextProv = e.target.value;
              const keep = findRegion(value, nextProv);
              if (onChange) onChange({ city: keep ? keep.label : '', province: nextProv, region: keep || null });
              if (!keep) setText('');
            }}
          >
            <option value="">Semua provinsi</option>
            {PROVINCES.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </div>
      ) : null}

      <div className="field region-combo">
        <label className="label" htmlFor={inputId}>
          {label}{required ? ' *' : ''}
        </label>
        <input
          id={inputId}
          className="input"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKey}
          onBlur={handleBlur}
        />
        {open && results.length > 0 ? (
          <ul className="region-list" id={listId} role="listbox">
            {results.map((r, i) => (
              <li
                key={`${r.province}-${r.label}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`region-option ${i === active ? 'is-active' : ''}`}
                onMouseDown={(e) => { e.preventDefault(); choose(r); }}
                onMouseEnter={() => setActive(i)}
              >
                <strong>{r.label}</strong>
                <span>{r.province}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {open && text.trim() && results.length === 0 ? (
          <div className="region-empty" role="status">Wilayah tidak ditemukan. Coba ketik nama lain.</div>
        ) : null}
        {hint ? <div className="hint">{hint}</div> : null}
        {value && !matched ? (
          <div className="hint">Data lama: &ldquo;{value}&rdquo;. Pilih dari daftar agar wilayah tercatat rapi.</div>
        ) : null}
      </div>
    </div>
  );
}
