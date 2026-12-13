import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import AudienceChoice, { audienceLabel, audienceTone, formatRupiah } from '../common/AudienceChoice.jsx';
import { rupiah } from '../store/storeShared.js';

const EMPTY = {
  id: null,
  name: '',
  description: '',
  price: 0,
  unit: 'per_orang',
  audience: 'semua',
  status: 'active',
};

/**
 * VenueAddonsPanel - add-on yang bisa dibeli guru dan orang tua
 * (makan siang, suvenir, foto, kaos, dll.).
 */
export default function VenueAddonsPanel({ notify }) {
  const [addons, setAddons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Produk Kidversa otomatis menjadi add-on di semua wisata (diatur Admin Kidversa).
  const [kidversaItems, setKidversaItems] = useState([]);

  useEffect(() => {
    const ctrl = new AbortController();
    api.storeAddons('wisata', ctrl.signal)
      .then((d) => setKidversaItems(d.items || []))
      .catch(() => setKidversaItems([]));
    return () => ctrl.abort();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueAddons();
      setAddons(data.addons || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const payload = {
      name: form.name,
      description: form.description,
      price: Number(form.price) || 0,
      unit: form.unit,
      audience: form.audience,
      status: form.status,
    };
    try {
      if (form.id) await api.venueUpdateAddon(form.id, payload);
      else await api.venueCreateAddon(payload);
      notify(form.id ? 'Add-on diperbarui.' : 'Add-on ditambahkan.');
      setForm(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(addon) {
    if (!window.confirm(`Hapus add-on "${addon.name}"? Pesanan lama tetap menyimpan rinciannya.`)) return;
    setBusy(true);
    try {
      await api.venueDeleteAddon(addon.id);
      notify('Add-on dihapus.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(addon) {
    try {
      await api.venueUpdateAddon(addon.id, { status: addon.status === 'active' ? 'inactive' : 'active' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Add-on</h2>
          <p className="card-desc">
            Harga "per orang" dikali jumlah peserta.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setError(null); setForm({ ...EMPTY }); }}>
          Tambah Add-on
        </button>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {form ? (
        <form className="vm-form" onSubmit={submit}>
          <div className="vm-form-grid">
            <label className="field">
              <span className="label">Nama add-on</span>
              <input className="input" required value={form.name} placeholder="Makan siang"
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Harga</span>
              <input className="input" type="number" min="0" value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Dihitung</span>
              <select className="select" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                <option value="per_orang">Per orang (otomatis x jumlah peserta)</option>
                <option value="per_item">Per item (pembeli memilih jumlah)</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span className="label">Keterangan (opsional)</span>
            <input className="input" value={form.description} placeholder="Nasi box, air mineral, dan buah"
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="field">
            <span className="label">Bisa dibeli oleh</span>
            <AudienceChoice compact value={form.audience} onChange={(audience) => setForm({ ...form, audience })} />
          </div>
          <div className="vm-form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Menyimpan...' : 'Simpan Add-on'}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="vm-empty">Memuat add-on...</div>
      ) : addons.length === 0 ? (
        <div className="vm-empty">Belum ada add-on. Tambahkan pilihan seperti makan siang atau suvenir.</div>
      ) : (
        <div className="vm-list">
          {addons.map((addon) => (
            <div className="vm-list-item" key={addon.id}>
              <div className="vm-list-main">
                <strong>{addon.name}</strong>
                <span>{formatRupiah(addon.price)} {addon.unitLabel}{addon.description ? ` · ${addon.description}` : ''}</span>
                <div className="chips" style={{ marginTop: 4 }}>
                  <span className={`chip ${audienceTone(addon.audience)}`}>{audienceLabel(addon.audience)}</span>
                  {addon.status !== 'active' ? <span className="chip chip-muted">Disembunyikan</span> : null}
                </div>
              </div>
              <div className="vm-list-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggle(addon)}>
                  {addon.status === 'active' ? 'Sembunyikan' : 'Tampilkan'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setError(null); setForm({ ...EMPTY, ...addon }); }}>Ubah</button>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => remove(addon)}>Hapus</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {kidversaItems.length ? (
        <div className="kv-auto-addons">
          <div className="kv-auto-head">
            <strong>Add-ons Kidversa</strong>
            <span className="chip chip-info">Otomatis di semua wisata</span>
          </div>
          <p className="hint">Diatur Admin Kidversa. Dibayar ke Kidversa dan diserahkan saat kunjungan.</p>
          <div className="vm-list">
            {kidversaItems.map((item) => (
              <div className="vm-list-item" key={`kv-${item.id}`}>
                <div className="vm-list-main">
                  <strong>{item.name}</strong>
                  <span>{rupiah(item.price)} / item · stok {item.stock}</span>
                  {item.addonNote ? <small>{item.addonNote}</small> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
