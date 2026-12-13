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
  venueList: { title: 'Daftar Wisata', desc: 'Pilih wisata yang ingin diatur. Saldo menunjukkan bagian wisata yang belum disetor.' },
  venueSessions: { title: 'Jadwal', desc: 'Jam buka dan sesi kunjungan.' },
  venuePackages: { title: 'Program', desc: 'Program kunjungan yang bisa dipilih User.' },
  venueIndicators: { title: 'Wahana & Misi', desc: 'Pos, misi, dan badge. Penilaian tetap oleh fasilitator.' },
  venueTicketTypes: { title: 'Jenis Tiket', desc: 'Harga per jenis tiket.' },
  venueMap: { title: 'Peta', desc: 'Lokasi wisata di peta.' },
  venueStaff: { title: 'Petugas Scan', desc: 'Akun yang boleh scan tiket di pintu masuk.' },
  venueReports: { title: 'Laporan Kunjungan', desc: 'Laporan mingguan, bulanan, dan tahunan. Bisa diunduh sebagai PDF resmi.' },
  venuePayouts: { title: 'Setoran ke Wisata', desc: 'Uang tiket masuk ke Kidversa, lalu bagian wisata disetor ke pengelola.' },
};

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
    return (
      <div className="vm-stack">
        {header}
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
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setVenueId(v.id); onSection('venuePayouts'); }}>Setoran</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <section className="card"><p className="po-empty">Belum ada wisata terdaftar.</p></section>}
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
