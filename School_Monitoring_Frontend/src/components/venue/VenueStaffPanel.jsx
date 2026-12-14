import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * VenueStaffPanel - Guru Pendamping yang ditempatkan di wisata ini.
 *
 * Guru pendamping adalah guru yang sudah lulus Pelatihan Guru Pemandu dan
 * ditempatkan oleh Admin Kidversa. Mereka masuk ke portal ini memakai email
 * dan kata sandi akun gurunya. Pemilik wisata dapat menonaktifkan atau
 * mengaktifkan kembali aksesnya, tetapi tidak membuat akun baru.
 */
/**
 * Petugas Scan untuk halaman /scan:
 *   - fasilitator bersertifikat aktif di wisata ini otomatis boleh scan;
 *   - akun User lain bisa ditambahkan pemilik lewat email.
 * Petugas scan hanya mencatat kehadiran, tidak menilai dan tidak memberi badge.
 */
function ScanOfficersCard({ notify }) {
  const [officers, setOfficers] = useState([]);
  const [facilitators, setFacilitators] = useState([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.venueScanOfficers()
      .then((d) => { setOfficers(d.officers || []); setFacilitators(d.facilitators || []); })
      .catch((err) => setError(err.message));
  }, []);

  async function add(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api.venueAddScanOfficer(email.trim());
      setOfficers(d.officers || []);
      setEmail('');
      notify(d.message || 'Petugas scan ditambahkan.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item) {
    if (!window.confirm(`Hapus ${item.name} dari petugas scan? Akunnya tetap ada, hanya tidak bisa scan di wisata ini.`)) return;
    setBusy(true);
    setError(null);
    try {
      const d = await api.venueRemoveScanOfficer(item.id);
      setOfficers(d.officers || []);
      notify(d.message || 'Petugas scan dihapus.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">Petugas Scan</h2>
      <p className="card-desc">
        Fasilitator yang sudah tersertifikasi di wisata ini otomatis bisa scan QR tiket lewat menu{' '}
        <strong>Scan Tiket</strong> di akunnya. Anda tidak perlu mendaftarkan emailnya.
      </p>
      <h3 className="so-subtitle">Fasilitator bersertifikat</h3>
      {facilitators.length === 0 ? (
        <div className="vm-empty">Belum ada fasilitator dengan sertifikat aktif di wisata ini.</div>
      ) : (
        <ul className="so-list">
          {facilitators.map((f) => (
            <li key={`f-${f.teacherId}`}>
              <span className="so-avatar" aria-hidden="true">{String(f.name || '?').trim()[0]}</span>
              <span className="so-text"><strong>{f.name}</strong><small>{f.email}</small></span>
              <span className="so-tag">Otomatis</span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="so-subtitle">Petugas tambahan</h3>
      <p className="card-desc">Untuk orang lain di luar fasilitator, tambahkan email akun User-nya.</p>
      <form className="so-add" onSubmit={add}>
        <label className="label" htmlFor="so-email">Email akun petugas</label>
        <div className="so-add-row">
          <input id="so-email" type="email" className="input" placeholder="nama@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <button type="submit" className="btn btn-primary" disabled={busy || !email.includes('@')}>Tambahkan</button>
        </div>
      </form>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {officers.length === 0 ? (
        <div className="vm-empty">Belum ada petugas tambahan.</div>
      ) : (
        <ul className="so-list">
          {officers.map((o) => (
            <li key={o.id}>
              <span className="so-avatar" aria-hidden="true">{String(o.name || '?').trim()[0]}</span>
              <span className="so-text"><strong>{o.name}</strong><small>{o.email}</small></span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(o)}>Hapus</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function VenueStaffPanel({ notify, currentManagerId }) {
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueStaff();
      setStaff(data.staff || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function toggleStatus(item) {
    const next = item.status === 'active' ? 'inactive' : 'active';
    const verb = next === 'active' ? 'Aktifkan kembali' : 'Nonaktifkan';
    if (!window.confirm(`${verb} akses guru pendamping "${item.name}" di portal wisata ini?`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.venueUpdateStaff(item.id, { status: next });
      notify(next === 'active' ? 'Akses guru pendamping diaktifkan.' : 'Akses guru pendamping dinonaktifkan.');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vm-stack">
      <ScanOfficersCard notify={notify} />
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Pendamping dari Kidversa</h2>
            <p className="card-desc">
              Guru pemandu yang ditempatkan di wisata ini.
            </p>
          </div>
        </div>

        <div className="alert alert-info" style={{ marginTop: 12 }}>
          Butuh tambahan? Hubungi Admin.
        </div>

        {error ? <div className="alert alert-error">{error}</div> : null}

        {loading ? (
          <div className="vm-empty">Memuat guru pendamping...</div>
        ) : staff.length === 0 ? (
          <div className="vm-empty">Belum ada guru pendamping.</div>
        ) : (
          <div className="table-wrap">
            <table className="data vm-table">
              <thead>
                <tr><th>Nama</th><th>Email</th><th>Telepon</th><th>Peran</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {staff.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}{Number(item.id) === Number(currentManagerId) ? ' (Anda)' : ''}</td>
                    <td>{item.email}</td>
                    <td>{item.phone || '-'}</td>
                    <td>{item.role === 'owner' ? 'Pemilik' : 'Pendamping'}</td>
                    <td>
                      <span className={`chip ${item.status === 'active' ? 'chip-ok' : 'chip-muted'}`}>
                        {item.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="actions">
                      {item.role !== 'owner' && Number(item.id) !== Number(currentManagerId) ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleStatus(item)} disabled={busy}>
                          {item.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      ) : (
                        <span className="vm-muted">{Number(item.id) === Number(currentManagerId) ? 'Akun Anda' : '-'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
