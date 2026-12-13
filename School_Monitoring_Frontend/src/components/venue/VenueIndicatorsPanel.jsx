import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

const STAGES = [
  { value: 'Experience', label: 'Stage 1 - Experience' },
  { value: 'Engage', label: 'Stage 2 - Engage' },
  { value: 'Conceptualize', label: 'Stage 3 - Conceptualize' },
  { value: 'Apply', label: 'Stage 4 - Apply' },
];

const EMPTY = {
  id: null,
  code: '',
  name: '',
  description: '',
  stages: ['Apply'],
  category: 'Kesiapsiagaan',
  sortOrder: 99,
  badgeName: '',
  badgeIcon: '',
  badgeColor: '#4E1D69',
  status: 'active',
};

const STAGE_KEYS = STAGES.map((s) => s.value);

function itemStages(item) {
  return item.stages && item.stages.length ? item.stages : [item.stage];
}

function toggleStage(list, value) {
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return STAGE_KEYS.filter((k) => next.includes(k));
}

/**
 * VenueIndicatorsPanel - CRUD empat misi stage dan badge milik satu wisata.
 */
export default function VenueIndicatorsPanel({ notify }) {
  const [indicators, setIndicators] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [badgeFile, setBadgeFile] = useState(null);
  const [badgePreview, setBadgePreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueRaportIndicators();
      setIndicators(data.indicators || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function openNew() {
    setError(null);
    setBadgeFile(null);
    setBadgePreview('');
    setForm({ ...EMPTY });
  }

  function openEdit(item) {
    setError(null);
    setBadgeFile(null);
    setBadgePreview('');
    setForm({
      id: item.id,
      code: item.code,
      name: item.name,
      description: item.description || '',
      stages: item.stages && item.stages.length ? item.stages : [item.stage],
      category: item.category || 'Kesiapsiagaan',
      sortOrder: item.sortOrder,
      badgeName: item.badgeName || '',
      badgeIcon: item.badgeIcon || '',
      badgeColor: item.badgeColor || '#4E1D69',
      badgeImage: item.badgeImage || null,
      updatedAt: item.updatedAt,
      status: item.status,
    });
  }

  function chooseBadge(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError('Badge harus PNG/JPG maksimal 2 MB.');
      return;
    }
    setError(null);
    setBadgeFile(file);
    setBadgePreview(URL.createObjectURL(file));
  }

  async function submit(event) {
    event.preventDefault();
    if (!form) return;
    if (!form.stages.length) {
      setError('Pilih minimal satu stage.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        description: form.description,
        stages: form.stages,
        category: form.category,
        sort_order: Number(form.sortOrder) || 99,
        badgeName: form.badgeName,
        badgeIcon: form.badgeIcon,
        badgeColor: form.badgeColor,
        status: form.status,
      };
      const saved = form.id
        ? await api.venueUpdateRaportIndicator(form.id, payload)
        : await api.venueCreateRaportIndicator(payload);
      const savedId = saved && saved.indicator ? saved.indicator.id : form.id;
      if (badgeFile && savedId) {
        const data = new FormData();
        data.append('badge', badgeFile);
        await api.venueUploadRaportBadge(savedId, data);
      }
      notify(badgeFile ? 'Misi dan badge tersimpan.' : 'Misi tersimpan.');
      setForm(null);
      setBadgeFile(null);
      setBadgePreview('');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeBadge(item) {
    if (!window.confirm(`Hapus badge misi "${item.name}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.venueDeleteRaportBadge(item.id);
      // Kosongkan juga badge di form yang sedang dibuka agar tidak tampil lagi.
      if (form && form.id === item.id) {
        setForm({ ...form, badgeImage: null, badgeName: '', badgeIcon: '', badgeColor: '#4E1D69' });
      }
      setBadgeFile(null);
      setBadgePreview('');
      notify('Badge misi dihapus.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item) {
    if (!window.confirm(`Hapus misi "${item.name}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.venueDeleteRaportIndicator(item.id);
      notify('Misi dihapus.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const grouped = STAGES.map((stage) => ({
    ...stage,
    items: indicators.filter((item) => itemStages(item).includes(stage.value)),
  }));

  return (
    <div className="vm-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Wahana &amp; Misi</h2>
            <p className="card-desc">
              Misi dikelompokkan per tahap.
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
            Tambah Misi
          </button>
        </div>

        {error ? <div className="alert alert-error">{error}</div> : null}

        {form ? (
          <form className="vm-form" onSubmit={submit}>
            <div className="vm-form-grid">
              <label className="field">
                <span className="label">Kode</span>
                <input
                  className="input"
                  value={form.code}
                  placeholder="Otomatis bila kosong"
                  onChange={(event) => setForm({ ...form, code: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="label">Nama misi</span>
                <input
                  className="input"
                  value={form.name}
                  required
                  placeholder="Mengenali situasi berbahaya"
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </label>
              <div className="field vm-stage-field">
                <span className="label">Stage (boleh lebih dari satu)</span>
                <div className="vm-stage-picks">
                  {STAGES.map((stage) => {
                    const on = form.stages.includes(stage.value);
                    return (
                      <label key={stage.value} className={`vm-stage-pick ${on ? 'is-on' : ''}`}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setForm({ ...form, stages: toggleStage(form.stages, stage.value) })}
                        />
                        <span>{stage.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <label className="field">
                <span className="label">Kategori</span>
                <input
                  className="input"
                  value={form.category}
                  onChange={(event) => setForm({ ...form, category: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="label">Urutan</span>
                <input
                  className="input"
                  type="number"
                  min="0"
                  value={form.sortOrder}
                  onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="label">Status</span>
                <select
                  className="select"
                  value={form.status}
                  onChange={(event) => setForm({ ...form, status: event.target.value })}
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </label>
              <label className="field">
                <span className="label">Nama badge</span>
                <input
                  className="input"
                  value={form.badgeName}
                  placeholder="Mis. Penjelajah Gempa"
                  onChange={(event) => setForm({ ...form, badgeName: event.target.value })}
                />
              </label>
              <label className="field" style={{ gridColumn: 'span 2' }}>
                <span className="label">Gambar badge (PNG/JPG, maks. 2 MB)</span>
                <input
                  className="input"
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={chooseBadge}
                />
              </label>
            </div>
            {(badgePreview || (form.id && form.badgeImage)) ? (
              <div className="vm-badge-manage">
                <img src={badgePreview || api.venueRaportBadgeUrl(form.id, form.updatedAt)} alt="Badge misi" />
                <div>
                  <strong>Badge saat ini</strong>
                  <p>Gambar akan tampil pada kartu digital dan PDF.</p>
                  {form.id && (form.badgeImage || form.badgeName) ? (
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeBadge(form)} disabled={busy}>
                      Hapus Badge
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            <label className="field">
              <span className="label">Deskripsi</span>
              <textarea
                className="textarea"
                rows={2}
                value={form.description}
                placeholder="Perilaku yang diamati guru pendamping."
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </label>
            <div className="vm-form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Batal</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {form.id ? 'Simpan Perubahan' : 'Simpan Misi'}
              </button>
            </div>
          </form>
        ) : null}

        {loading ? (
          <div className="vm-empty">Memuat misi...</div>
        ) : indicators.length === 0 ? (
          <div className="vm-empty">Belum ada misi. Tambahkan misi pertama.</div>
        ) : (
          <div className="vm-stage-groups">
            {grouped.map((group) => (
              <div className="vm-stage-group" key={group.value}>
                <div className="vm-stage-group-head">
                  <h3>{group.label}</h3>
                  <span className="chip chip-muted">{group.items.length} misi</span>
                </div>
                {group.items.length === 0 ? (
                  <div className="vm-empty">Belum ada misi pada tahap ini.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="data vm-table">
                      <thead>
                        <tr><th>Kode</th><th>Misi</th><th>Badge</th><th>Deskripsi</th><th>Status</th><th /></tr>
                      </thead>
                      <tbody>
                        {group.items.map((item) => (
                          <tr key={item.id}>
                            <td><span className="vm-code">{item.code}</span></td>
                            <td>
                              <strong>{item.name}</strong>
                              {itemStages(item).length > 1 ? (
                                <span className="vm-stage-also">
                                  Stage {itemStages(item).map((k) => STAGE_KEYS.indexOf(k) + 1).join(' & ')}
                                </span>
                              ) : null}
                            </td>
                            <td>
                              <div className="vm-badge-cell">
                                {item.badgeImage ? (
                                  <img className="vm-badge-img" src={api.venueRaportBadgeUrl(item.id, item.updatedAt)} alt={item.badgeName || 'Badge misi'} />
                                ) : item.badgeName || item.badgeIcon ? (
                                  <span className="vm-badge-dot" style={{ backgroundColor: item.badgeColor || '#4E1D69' }}>{item.badgeIcon || item.stage.charAt(0)}</span>
                                ) : null}
                                <span>{item.badgeName || (item.badgeImage ? '-' : 'Tanpa badge')}</span>
                              </div>
                            </td>
                            <td>{item.description || '-'}</td>
                            <td>
                              <span className={`chip ${item.status === 'active' ? 'chip-ok' : 'chip-muted'}`}>
                                {item.status === 'active' ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </td>
                            <td className="actions">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(item)}>Ubah</button>
                              {item.badgeImage || item.badgeName || item.badgeIcon ? (
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeBadge(item)} disabled={busy}>Hapus Badge</button>
                              ) : null}
                              <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(item)} disabled={busy}>
                                Hapus
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
