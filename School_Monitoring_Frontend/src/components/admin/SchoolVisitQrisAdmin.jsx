import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/client.js';

/**
 * SchoolVisitQrisAdmin - kelola QRIS pembayaran School Visit (tambah, ganti
 * gambar, ubah nama, aktif/nonaktif, hapus). Sekolah memilih rekening bank
 * atau QRIS aktif ini saat membayar; tidak ada virtual account.
 */
const EMPTY = { label: 'QRIS Kidversa', merchantName: '', active: true };

export default function SchoolVisitQrisAdmin({ adminKey }) {
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null); // { code?, label, merchantName, active }
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(() => {
    api.adminSchoolVisitQris(adminKey)
      .then((d) => setList(d.qris || []))
      .catch((err) => setStatus({ tone: 'error', text: err.message }));
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  function open(item = null) {
    setForm(item ? { code: item.code, label: item.label, merchantName: item.merchantName || '', active: item.active } : { ...EMPTY });
    setFile(null);
    setPreview(item && item.imageUrl ? item.imageUrl : '');
    setStatus(null);
  }

  function choose(event) {
    const f = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg)$/i.test(f.type)) { setStatus({ tone: 'error', text: 'Gambar QRIS harus PNG atau JPG.' }); return; }
    if (f.size > 2 * 1024 * 1024) { setStatus({ tone: 'error', text: 'Ukuran gambar QRIS maksimal 2 MB.' }); return; }
    setFile(f);
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result || ''));
    reader.readAsDataURL(f);
  }

  async function save(event) {
    event.preventDefault();
    if (!form.code && !file) { setStatus({ tone: 'error', text: 'Unggah gambar QRIS terlebih dahulu.' }); return; }
    const fd = new FormData();
    fd.append('label', form.label);
    fd.append('merchantName', form.merchantName);
    fd.append('active', form.active ? 'true' : 'false');
    if (file) fd.append('image', file);
    setBusy('save');
    try {
      const res = form.code
        ? await api.adminUpdateSchoolVisitQris(adminKey, form.code, fd)
        : await api.adminCreateSchoolVisitQris(adminKey, fd);
      setStatus({ tone: 'ok', text: res.message || 'Tersimpan.' });
      setForm(null);
      load();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function toggle(item) {
    const fd = new FormData();
    fd.append('active', item.active ? 'false' : 'true');
    setBusy(item.code);
    try {
      await api.adminUpdateSchoolVisitQris(adminKey, item.code, fd);
      load();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function remove(item) {
    if (!window.confirm(`Hapus ${item.label}? Gambar QRIS ikut dihapus.`)) return;
    setBusy(item.code);
    try {
      const res = await api.adminDeleteSchoolVisitQris(adminKey, item.code);
      setStatus({ tone: 'ok', text: res.message || 'QRIS dihapus.' });
      load();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="card svs" id="sv-qris">
      <div className="svs-head">
        <div>
          <h2 className="card-title">QRIS Pembayaran</h2>
          <p className="card-desc">QRIS aktif tampil sebagai pilihan bayar di School Visit, bersama rekening bank resmi.</p>
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>

      {!list ? (status ? null : <div className="skeleton" style={{ height: 100 }} />) : (
        <div className="svq-grid">
          {list.length === 0 ? <div className="empty">Belum ada QRIS.</div> : null}
          {list.map((q) => (
            <article key={q.code} className={`svq-card ${q.active ? '' : 'is-off'}`}>
              {q.imageUrl ? <img src={q.imageUrl} alt={q.label} /> : <div className="svq-noimg">Tanpa gambar</div>}
              <div className="svq-body">
                <strong>{q.label}</strong>
                <small className="vm-muted">{q.merchantName || 'Nama merchant belum diisi'}</small>
                <span className={`chip ${q.active ? 'chip-ok' : 'chip-muted'}`}>{q.active ? 'Aktif' : 'Nonaktif'}</span>
                <div className="svq-actions">
                  <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => open(q)}>Ubah</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => toggle(q)}>{q.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  <button type="button" className="btn btn-danger btn-sm" disabled={Boolean(busy)} onClick={() => remove(q)}>Hapus</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {form ? (
        <form className="svq-form" onSubmit={save}>
          <div className="svq-preview">
            {preview ? <img src={preview} alt="Pratinjau QRIS" /> : <span className="vm-muted">Belum ada gambar</span>}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={choose} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current && fileRef.current.click()}>
              {preview ? 'Ganti gambar' : 'Unggah gambar QRIS'}
            </button>
          </div>
          <div className="svq-fields">
            <label className="field"><span className="label">Nama tampilan</span>
              <input className="input" maxLength={60} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
            </label>
            <label className="field"><span className="label">Nama merchant (sesuai QRIS)</span>
              <input className="input" maxLength={80} value={form.merchantName} placeholder="Mis. KIDVERSA EDUKASI" onChange={(e) => setForm({ ...form, merchantName: e.target.value })} />
            </label>
            <label className="svf-toggle">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Aktif sebagai pilihan bayar
            </label>
            <div className="svq-actions">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'save'}>{busy === 'save' ? 'Menyimpan...' : 'Simpan QRIS'}</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>Batal</button>
            </div>
          </div>
        </form>
      ) : (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => open()}>Tambah QRIS</button>
        </div>
      )}
    </section>
  );
}
