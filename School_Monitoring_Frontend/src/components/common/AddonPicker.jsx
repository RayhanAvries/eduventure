import React from 'react';
import { formatRupiah } from './AudienceChoice.jsx';

/**
 * AddonPicker - pilih add-on wisata (dipakai guru dan orang tua).
 *
 * value  : { [addonId]: qty }  (add-on per orang: qty diabaikan, dikali `people`)
 * people : jumlah peserta untuk add-on "per orang"
 */
export function addonLines(addons, value, people) {
  return (addons || [])
    .filter((a) => value[a.id])
    .map((a) => {
      const qty = a.unit === 'per_orang' ? Math.max(1, Number(people) || 1) : Math.max(1, Number(value[a.id]) || 1);
      return { ...a, qty, total: (Number(a.price) || 0) * qty };
    });
}

export function addonPayload(addons, value) {
  return (addons || []).filter((a) => value[a.id]).map((a) => ({ id: a.id, qty: Number(value[a.id]) || 1 }));
}

export default function AddonPicker({ addons, value, onChange, people = 1, peopleLabel = 'peserta' }) {
  if (!addons || addons.length === 0) {
    return <div className="empty" style={{ padding: 16 }}>Wisata ini belum menyediakan add-on.</div>;
  }

  function toggle(addon) {
    const next = { ...value };
    if (next[addon.id]) delete next[addon.id];
    else next[addon.id] = 1;
    onChange(next);
  }

  function setQty(addon, qty) {
    onChange({ ...value, [addon.id]: Math.max(1, Math.min(500, Number(qty) || 1)) });
  }

  return (
    <div className="addon-list">
      {addons.map((addon) => {
        const checked = Boolean(value[addon.id]);
        const qty = addon.unit === 'per_orang' ? Math.max(1, Number(people) || 1) : (value[addon.id] || 1);
        return (
          <div key={addon.id} className={`addon-item ${checked ? 'is-active' : ''}`}>
            <label className="addon-main">
              <input type="checkbox" checked={checked} onChange={() => toggle(addon)} />
              <span className="addon-text">
                <strong>{addon.name}</strong>
                <span>
                  {formatRupiah(addon.price)} {addon.unitLabel}
                  {addon.description ? ` · ${addon.description}` : ''}
                </span>
              </span>
            </label>
            {checked ? (
              <div className="addon-qty">
                {addon.unit === 'per_orang' ? (
                  <span>x {qty} {peopleLabel}</span>
                ) : (
                  <span className="qty-stepper">
                    <button type="button" onClick={() => setQty(addon, qty - 1)} aria-label="Kurangi">-</button>
                    <input type="number" min="1" value={qty} onChange={(e) => setQty(addon, e.target.value)} />
                    <button type="button" onClick={() => setQty(addon, qty + 1)} aria-label="Tambah">+</button>
                  </span>
                )}
                <strong>{formatRupiah((Number(addon.price) || 0) * qty)}</strong>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
