import React, { useCallback, useEffect, useState } from 'react';
import api, { setAdminVenueContext } from '../../api/client.js';
import { moneyIdr } from '../../utils/proof.js';
import VenuePackagesPanel from '../venue/VenuePackagesPanel.jsx';
import VenueSessionsPanel from '../venue/VenueSessionsPanel.jsx';
import VenueStaffPanel from '../venue/VenueStaffPanel.jsx';
import VenueIndicatorsPanel from '../venue/VenueIndicatorsPanel.jsx';
import VenueMapEditor from '../venue/VenueMapEditor.jsx';
import VenueTicketTypesPanel from '../venue/VenueTicketTypesPanel.jsx';
import VenuePayoutReport from '../venue/VenuePayoutReport.jsx';
import VenueReportsPanel from '../venue/VenueReportsPanel.jsx';

const STORE = 'nn.admin.venue';

/** Judul & penjelasan singkat tiap sub menu Wisata di panel admin. */
export const VENUE_SECTIONS = {
  venueList: { title: 'Daftar Wisata', desc: 'Tambah, atur, atau hapus wisata dan akun pengelolanya.' },
  venueSessions: { title: 'Jadwal', desc: 'Jam buka dan sesi kunjungan.' },
  venuePackages: { title: 'Program', desc: 'Program kunjungan yang bisa dipilih User.' },
  venueIndicators: { title: 'Wahana & Misi', desc: 'Pos, misi, dan badge. Penilaian tetap oleh fasilitator.' },
  venueTicketTypes: { title: 'Jenis Tiket', desc: 'Harga per jenis tiket.' },
  venueMap: { title: 'Peta', desc: 'Lokasi wisata di peta.' },
  venueStaff: { title: 'Petugas Scan', desc: 'Akun yang boleh scan tiket di pintu masuk.' },
  venueReports: { title: 'Laporan Kunjungan', desc: 'Laporan mingguan, bulanan, dan tahunan. Bisa diunduh sebagai PDF resmi.' },
  venuePayouts: { title: 'Setoran ke Wisata', desc: 'Uang tiket masuk ke Kidversa, lalu bagian wisata disetor ke pengelola.' },
};

/** Form tambah wisata baru beserta akun pengelola pertamanya. */
function AddVenueForm({ adminKey, onCancel, onDone }) {
  const [form, setForm] = useState({ venueName: '', city: '', ownerName: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.adminCreateVenue(adminKey, form);
      await onDone(res && res.venue);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card vm-form avw-form" onSubmit={submit}>
      <h2 className="card-title">Tambah wisata</h2>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <div className="avw-form-grid">
        <label className="field"><span className="label">Nama wisata</span><input className="input" required minLength={3} value={form.venueName} onChange={set('venueName')} /></label>
        <label className="field"><span className="label">Kota</span><input className="input" required minLength={3} value={form.city} onChange={set('city')} /></label>
      </div>
      <h3 className="avw-form-sub">Akun pengelola</h3>
      <div className="avw-form-grid">
        <label className="field"><span className="label">Nama</span><input className="input" required minLength={3} value={form.ownerName} onChange={set('ownerName')} /></label>
        <label className="field"><span className="label">Email</span><input className="input" type="email" required value={form.email} onChange={set('email')} autoComplete="off" /></label>
        <label className="field"><span className="label">Kata sandi</span><input className="input" type="text" required minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" placeholder="Minimal 6 karakter" /></label>
      </div>
      <div className="vm-form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Batal</button>
      </div>
    </form>
  );
}

/** Akun pengelola satu wisata: bisa lebih dari satu, semua masuk lewat /mitra. */
function VenueAccounts({ adminKey, venue, notify }) {
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    api.adminVenueAccounts(adminKey, venue.id).then((d) => setList(d.accounts || [])).catch((err) => setError(err.message));
  }, [adminKey, venue.id]);

  async function act(fn, okMessage) {
    setBusy(true);
    setError('');
    try {
      const d = await fn();
      setList(d.accounts || []);
      notify(okMessage);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event) {
    event.preventDefault();
    const ok = await act(() => api.adminCreateVenueAccount(adminKey, venue.id, form), 'Akun ditambahkan.');
    if (ok) setForm({ name: '', email: '', password: '' });
  }

  function resetPassword(a) {
    const pw = window.prompt(`Kata sandi baru untuk ${a.email} (minimal 6 karakter):`);
    if (!pw) return;
    act(() => api.adminUpdateVenueAccount(adminKey, venue.id, a.id, { password: pw }), 'Kata sandi diganti.');
  }

  function toggle(a) {
    const next = a.status === 'active' ? 'inactive' : 'active';
    act(() => api.adminUpdateVenueAccount(adminKey, venue.id, a.id, { status: next }), next === 'active' ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.');
  }

  function remove(a) {
    if (!window.confirm(`Hapus akun ${a.email}?`)) return;
    act(() => api.adminDeleteVenueAccount(adminKey, venue.id, a.id), 'Akun dihapus.');
  }

  return (
    <div className="avw-accounts">
      <strong className="avw-accounts-title">Akun {venue.name}</strong>
      <small className="avw-accounts-hint">Setiap akun masuk lewat halaman Masuk dengan email dan kata sandinya sendiri.</small>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {!list ? <div className="skeleton" /> : (
        <ul className="avw-acc-list">
          {list.map((a) => (
            <li key={a.id} className={a.status === 'active' ? '' : 'is-off'}>
              <span className="avw-acc-text"><strong>{a.name}</strong><small>{a.email}{a.status === 'active' ? '' : ' · nonaktif'}</small></span>
              <span className="avw-acc-actions">
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => resetPassword(a)}>Ganti sandi</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => toggle(a)}>{a.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}</button>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy || list.length <= 1} onClick={() => remove(a)}>Hapus</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form className="avw-acc-add" onSubmit={add}>
        <input className="input" placeholder="Nama" required minLength={3} value={form.name} onChange={set('name')} aria-label="Nama" />
        <input className="input" type="email" placeholder="Email" required value={form.email} onChange={set('email')} aria-label="Email" autoComplete="off" />
        <input className="input" type="text" placeholder="Kata sandi" required minLength={6} value={form.password} onChange={set('password')} aria-label="Kata sandi" autoComplete="new-password" />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>Tambah akun</button>
      </form>
    </div>
  );
}

function readStored() {
  try { return Number(window.sessionStorage.getItem(STORE)) || null; } catch (err) { return null; }
}

/**
 * Admin Kidversa mengelola wisata sepenuhnya. Panel pengaturan memakai
 * komponen portal wisata; permintaan /venue/... dikirim dengan kunci admin.
 */
export default function AdminVenueWorkspace({ adminKey, section, onSection }) {
  const [venues, setVenues] = useState(null);
  const [error, setError] = useState('');
  const [venueId, setVenueId] = useState(readStored);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(false);
  const [openAccounts, setOpenAccounts] = useState(null);

  const loadVenues = useCallback(async () => {
    try {
      const res = await api.adminVenuePayoutOverview(adminKey);
      setVenues(res.venues || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [adminKey]);

  useEffect(() => { loadVenues(); }, [loadVenues]);

  // Pilih wisata pertama bila belum ada pilihan.
  useEffect(() => {
    if (venues && venues.length && !venues.some((v) => v.id === venueId)) setVenueId(venues[0].id);
  }, [venues, venueId]);

  useEffect(() => {
    try { if (venueId) window.sessionStorage.setItem(STORE, String(venueId)); } catch (err) { /* abaikan */ }
  }, [venueId]);

  // Ditetapkan saat render agar panel anak sudah memakai konteks admin pada efek pertamanya.
  const currentVenue = (venues || []).find((v) => v.id === venueId);
  setAdminVenueContext(venueId ? { key: adminKey, venueId, venueCode: currentVenue ? currentVenue.code : '' } : null);
  useEffect(() => () => setAdminVenueContext(null), []);

  const notify = useCallback((message, kind) => {
    setNotice({ message, kind: kind === 'error' ? 'error' : 'ok' });
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  const meta = VENUE_SECTIONS[section] || VENUE_SECTIONS.venueList;
  const venue = venues ? venues.find((v) => v.id === venueId) : null;

  if (error && !venues) return <section className="card"><div className="alert alert-error">{error}</div></section>;
  if (!venues) {
    return <section className="card"><div className="skeleton" style={{ width: '40%', height: 16 }} /><div className="skeleton" /></section>;
  }

  const header = (
    <header className="avw-head">
      <div>
        <h1>{meta.title}</h1>
        <p>{meta.desc}</p>
      </div>
      {section !== 'venueList' && venues.length ? (
        <label className="avw-pick">
          <span>Wisata</span>
          <select className="input" value={venueId || ''} onChange={(e) => setVenueId(Number(e.target.value))}>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
      ) : null}
    </header>
  );

  if (section === 'venueList') {
    async function removeVenue(v) {
      const typed = window.prompt(`Hapus ${v.name}? Semua program, jadwal, tiket, dan akunnya ikut terhapus dan tidak bisa dikembalikan.\n\nKetik HAPUS untuk melanjutkan.`);
      if (typed === null) return;
      if (typed.trim().toUpperCase() !== 'HAPUS') { notify('Wisata tidak dihapus. Ketik HAPUS untuk menghapus.', 'error'); return; }
      try {
        await api.adminDeleteVenue(adminKey, v.id);
        if (openAccounts === v.id) setOpenAccounts(null);
        notify(`${v.name} dihapus.`);
        await loadVenues();
      } catch (err) {
        notify(err.message, 'error');
      }
    }
    return (
      <div className="vm-stack">
        {header}
        {notice ? <div className={`alert ${notice.kind === 'error' ? 'alert-error' : 'alert-ok'}`}>{notice.message}</div> : null}
        {adding ? (
          <AddVenueForm
            adminKey={adminKey}
            onCancel={() => setAdding(false)}
            onDone={async (created) => {
              setAdding(false);
              notify('Wisata ditambahkan.');
              await loadVenues();
              if (created && created.id) setVenueId(created.id);
            }}
          />
        ) : (
          <div className="avw-add-row">
            <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Tambah wisata</button>
          </div>
        )}
        {venues.length ? (
          <ul className="avw-list">
            {venues.map((v) => (
              <li key={v.id} className={v.id === venueId ? 'is-on' : ''}>
                <div className="avw-list-main">
                  <strong>{v.name}</strong>
                  <small>{[v.city, v.code].filter(Boolean).join(' · ')}</small>
                </div>
                <div className="avw-list-money">
                  <small>Belum disetor</small>
                  <strong>{moneyIdr(v.totals.balance)}</strong>
                </div>
                <div className="avw-list-actions">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => { setVenueId(v.id); onSection('venueSessions'); }}>Atur</button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={openAccounts === v.id} onClick={() => setOpenAccounts((cur) => (cur === v.id ? null : v.id))}>Akun</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setVenueId(v.id); onSection('venuePayouts'); }}>Setoran</button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => removeVenue(v)}>Hapus</button>
                </div>
                {openAccounts === v.id ? <VenueAccounts adminKey={adminKey} venue={v} notify={notify} /> : null}
              </li>
            ))}
          </ul>
        ) : <section className="card"><p className="po-empty">Belum ada wisata. Tekan Tambah wisata untuk membuat yang pertama.</p></section>}
      </div>
    );
  }

  if (!venue) return <div className="vm-stack">{header}<section className="card"><p className="po-empty">Pilih wisata dulu.</p></section></div>;

  const k = `${section}-${venue.id}`;
  return (
    <div className="vm-stack">
      {header}
      {notice ? <div className={`alert ${notice.kind === 'error' ? 'alert-error' : 'alert-ok'}`}>{notice.message}</div> : null}
      {section === 'venueSessions' ? <VenueSessionsPanel key={k} notify={notify} onChanged={() => {}} /> : null}
      {section === 'venuePackages' ? <VenuePackagesPanel key={k} notify={notify} onChanged={() => {}} /> : null}
      {section === 'venueIndicators' ? <VenueIndicatorsPanel key={k} notify={notify} /> : null}
      {section === 'venueTicketTypes' ? <VenueTicketTypesPanel key={k} notify={notify} /> : null}
      {section === 'venueMap' ? <VenueMapEditor key={k} notify={notify} /> : null}
      {section === 'venueReports' ? <VenueReportsPanel key={k} showTitle={false} /> : null}
      {section === 'venueStaff' ? <VenueStaffPanel key={k} notify={notify} currentManagerId={0} /> : null}
      {section === 'venuePayouts' ? (
        <VenuePayoutReport
          key={k}
          notify={notify}
          load={(from, to) => api.adminVenuePayouts(adminKey, venue.id, from, to)}
          admin={{
            saveSettings: async (payload) => { await api.adminSaveVenuePayoutSettings(adminKey, venue.id, payload); loadVenues(); },
            createPayout: async (payload) => { await api.adminCreateVenuePayout(adminKey, venue.id, payload); loadVenues(); },
            deletePayout: async (id) => { await api.adminDeleteVenuePayout(adminKey, id); loadVenues(); },
          }}
        />
      ) : null}
    </div>
  );
}
