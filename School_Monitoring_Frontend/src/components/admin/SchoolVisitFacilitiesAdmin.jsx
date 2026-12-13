import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * SchoolVisitFacilitiesAdmin - daftar ruang & fasilitas yang diminta tim
 * Kidversa dari sekolah. Guru mencentang yang tersedia saat mengajukan
 * School Visit. Admin bisa menambah, mengubah, menonaktifkan, dan menghapus.
 */
export default function SchoolVisitFacilitiesAdmin({ adminKey }) {
  const [items, setItems] = useState(null);
  const [newLabel, setNewLabel] = useState('');
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    api.adminSchoolVisitFacilities(adminKey)
      .then((d) => setItems(d.facilities || []))
      .catch((err) => setStatus({ tone: 'error', text: err.message }));
  }, [adminKey]);

  function change(next) {
    setItems(next);
    setDirty(true);
    setStatus(null);
  }

  function add(event) {
    event.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    change([...items, { code: '', label, note: '', active: true }]);
    setNewLabel('');
  }

  function patch(idx, field, value) {
    change(items.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  }

  function remove(idx) {
    if (!window.confirm(`Hapus "${items[idx].label}" dari daftar?`)) return;
    change(items.filter((_, i) => i !== idx));
  }

  async function save() {
    setBusy(true);
    try {
      const res = await api.adminSaveSchoolVisitFacilities(adminKey, items);
      setItems(res.facilities || []);
      setDirty(false);
      setStatus({ tone: 'ok', text: res.message || 'Tersimpan.' });
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card svs" id="sv-fasilitas">
      <div className="svs-head">
        <div>
          <h2 className="card-title">Ruang &amp; Fasilitas yang Diminta</h2>
          <p className="card-desc">Daftar ini muncul sebagai kotak centang saat guru mengajukan School Visit.</p>
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>

      {!items ? (
        status ? null : <div className="skeleton" style={{ height: 120 }} />
      ) : (
        <>
          <div className="svf-list">
            {items.length === 0 ? <div className="empty">Belum ada ruang/fasilitas. Tambahkan di bawah.</div> : null}
            {items.map((it, idx) => (
              <div key={it.code || `baru-${idx}`} className={`svf-row ${it.active ? '' : 'is-off'}`}>
                <input className="input" value={it.label} maxLength={60} aria-label="Nama ruang/fasilitas" onChange={(e) => patch(idx, 'label', e.target.value)} />
                <input className="input" value={it.note || ''} maxLength={120} placeholder="Keterangan (opsional)" aria-label="Keterangan" onChange={(e) => patch(idx, 'note', e.target.value)} />
                <label className="svf-toggle">
                  <input type="checkbox" checked={it.active} onChange={(e) => patch(idx, 'active', e.target.checked)} />
                  Tampil
                </label>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(idx)}>Hapus</button>
              </div>
            ))}
          </div>

          <form className="svf-add" onSubmit={add}>
            <input className="input" value={newLabel} maxLength={60} placeholder="Mis. Ruang kelas kosong untuk pos misi" onChange={(e) => setNewLabel(e.target.value)} aria-label="Ruang/fasilitas baru" />
            <button type="submit" className="btn btn-ghost btn-sm">Tambah</button>
          </form>

          <div className="svf-actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || !dirty} onClick={save}>
              {busy ? 'Menyimpan...' : dirty ? 'Simpan perubahan' : 'Tersimpan'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
