import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * VenueTicketTypesPanel - pengelola wisata mengatur jenis tiket untuk pengunjung
 * umum (mis. Anak, Dewasa, Lansia) beserta harganya. Pembeli memilih jumlah
 * per jenis tiket; kolom data pemegang tiket mengikuti pilihan itu.
 */

const EMPTY = { name: '', price: '', description: '' };

function rupiah(value) {
  return `Rp${Number(value || 0).toLocaleString('id-ID')}`;
}

export default function VenueTicketTypesPanel({ notify }) {
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [leadDays, setLeadDays] = useState('0');
  const [leadSaved, setLeadSaved] = useState('0');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, prof] = await Promise.all([api.venueTicketTypes(), api.venueProfile()]);
      setTypes(data.ticketTypes || []);
      const lead = String((prof && prof.venue && prof.venue.ticketLeadDays) || 0);
      setLeadDays(lead);
      setLeadSaved(lead);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function run(fn) {
    setBusy(true);
    setError(null);
    try {
      const data = await fn();
      if (data && data.message) notify(data.message);
      await load();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const payload = { ...form, price: String(form.price).replace(/[^0-9]/g, '') };
    const ok = await run(() => (editing
      ? api.venueUpdateTicketType(editing, payload)
      : api.venueCreateTicketType({ ...payload, sortOrder: types.length })));
    if (ok) { setForm(EMPTY); setEditing(null); }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Jenis Tiket</h2>
          <p className="card-desc">
            Contoh: Anak, Dewasa, Lansia.
          </p>
        </div>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}

      <form
        className="tk-lead"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.venueUpdateProfile({ ticket_lead_days: Number(leadDays) || 0 });
            setLeadSaved(String(Number(leadDays) || 0));
            return { message: 'Batas pembelian tiket satuan disimpan.' };
          });
        }}
      >
        <div>
          <strong>Batas pembelian tiket satuan</strong>
          <small>
            {Number(leadSaved) > 0
              ? `Tiket satuan bisa dibeli paling lambat ${leadSaved} hari sebelum tanggal kunjungan.`
              : 'Tiket satuan bisa dibeli sampai sebelum sesi dimulai pada hari kunjungan.'}
            {' '}Program wisata sekolah punya batas sendiri di menu Program Wisata.
          </small>
        </div>
        <div className="input-affix" style={{ maxWidth: 170 }}>
          <span>H-</span>
          <input className="input" type="number" min="0" max="90" value={leadDays} onChange={(e) => setLeadDays(e.target.value)} aria-label="Batas hari pembelian tiket satuan" />
          <span>hari</span>
        </div>
        <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || leadDays === leadSaved}>Simpan batas</button>
      </form>

      <form className="tk-type-form" onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="tt-name">Nama jenis tiket</label>
          <input id="tt-name" className="input" required placeholder="Mis. Anak" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="field">
          <label className="label" htmlFor="tt-price">Harga (Rp)</label>
          <input id="tt-price" className="input" required inputMode="numeric" placeholder="25000" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
        </div>
        <div className="field tk-type-form-wide">
          <label className="label" htmlFor="tt-desc">Keterangan (opsional)</label>
          <input id="tt-desc" className="input" placeholder="Mis. usia 3 sampai 12 tahun" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="tk-row-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{editing ? 'Simpan perubahan' : 'Tambah jenis tiket'}</button>
          {editing ? <button type="button" className="btn btn-ghost" onClick={() => { setEditing(null); setForm(EMPTY); }}>Batal</button> : null}
        </div>
      </form>

      {loading ? <div className="skeleton" style={{ height: 80 }} /> : null}
      {!loading && types.length === 0 ? (
        <div className="tk-empty">Tambah minimal satu jenis tiket.</div>
      ) : null}
      {types.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data">
            <thead><tr><th>Jenis tiket</th><th>Harga</th><th>Keterangan</th><th>Status</th><th aria-label="Aksi" /></tr></thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.name}</strong></td>
                  <td className="num">{t.price ? rupiah(t.price) : 'Gratis'}</td>
                  <td>{t.description || '-'}</td>
                  <td><span className={`chip ${t.status === 'active' ? 'chip-ok' : 'chip-muted'}`}>{t.status === 'active' ? 'Dijual' : 'Disembunyikan'}</span></td>
                  <td className="actions">
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setEditing(t.id); setForm({ name: t.name, price: String(t.price), description: t.description }); }}>Ubah</button>{' '}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => run(() => api.venueUpdateTicketType(t.id, { status: t.status === 'active' ? 'inactive' : 'active' }))}
                    >
                      {t.status === 'active' ? 'Sembunyikan' : 'Jual lagi'}
                    </button>{' '}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => { if (window.confirm(`Hapus jenis tiket ${t.name}? Tiket yang sudah terjual tetap tersimpan.`)) run(() => api.venueDeleteTicketType(t.id)); }}
                    >
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
