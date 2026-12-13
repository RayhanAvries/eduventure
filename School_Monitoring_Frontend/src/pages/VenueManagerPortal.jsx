import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import { useRolePath, SignInRedirect } from '../utils/rolePaths.js';
import VenueDashboardPanel from '../components/venue/VenueDashboardPanel.jsx';
import VenueGroupVisitsPanel from '../components/venue/VenueGroupVisitsPanel.jsx';
import VenueReportsPanel from '../components/venue/VenueReportsPanel.jsx';
import VenueProfilePanel from '../components/venue/VenueProfilePanel.jsx';
import VenueRequestsPanel from '../components/venue/VenueRequestsPanel.jsx';
import VenuePayoutReport from '../components/venue/VenuePayoutReport.jsx';
import AddressFields, { EMPTY_ADDRESS, addressError } from '../components/common/AddressFields.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import { venueGroups } from '../components/layout/roleMenus.js';

/**
 * VenueManagerPortal - portal pengelola wisata (/pengelola-wisata).
 *
 * Peran ini dulu berada di aplikasi EduVisit. Sekarang menyatu dengan School
 * Monitoring: pemilik wisata mengelola profil, paket, jadwal, kunjungan
 * sekolah, dan guru pendamping. Desain mengikuti portal (tanpa emoji).
 */

const AUTH_EMPTY = {
  email: '',
  password: '',
};
const REGISTER_EMPTY = {
  venueName: '',
  kind: 'Eduwisata',
  city: '',
  province: '',
  address: '',
  address_parts: EMPTY_ADDRESS,
  description: '',
  whatsapp: '',
  ownerName: '',
  email: '',
  phone: '',
  password: '',
};

function roleLabel(role) {
  return role === 'owner' ? 'Pemilik Wisata' : 'Pendamping Wisata';
}

export default function VenueManagerPortal({ brand }) {
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);
  // Belum masuk -> /masuk (terpadu); sudah masuk -> /pengelola-wisata.
  useRolePath('pengelolaWisata', Boolean(session), !booting);
  // Masuk lewat /masuk (terpadu); halaman ini hanya menampung pendaftaran wisata.
  const [authMode] = useState('register');
  const [authForm, setAuthForm] = useState(AUTH_EMPTY);
  const [registerForm, setRegisterForm] = useState(REGISTER_EMPTY);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  // Tautan WhatsApp Admin Kidversa: /pengelola-wisata?kunjungan=KODE langsung membuka kunjungan itu.
  const [visitFocus, setVisitFocus] = useState(() => new URLSearchParams(window.location.search).get('kunjungan'));
  // ?tab= dari menu di halaman lain (Toko, Scan). ?kunjungan= langsung ke Kunjungan.
  const [tab, setTabState] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('kunjungan')) return 'bookings';
    if (q.get('permintaan')) return 'requests';
    const t = q.get('tab');
    // Menu lama "Tiket" dan "Rekap Penilaian" sudah digabung / dihapus.
    if (t === 'tickets' || t === 'stamp') return 'bookings';
    return t || 'dashboard';
  });
  const setTab = useCallback((next) => {
    setTabState(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    if (next !== 'bookings') url.searchParams.delete('kunjungan');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }, []);
  const [dashboard, setDashboard] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const isOwner = Boolean(session && session.manager.role === 'owner');

  const notify = useCallback((message) => {
    setNotice({ message, type: 'ok' });
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await api.venueMe();
        if (active && data && data.authenticated !== false) setSession(data);
      } catch (err) {
        if (active && err.status !== 401) setError(err.message);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await api.venueDashboard();
      setDashboard(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session) loadDashboard();
  }, [session, loadDashboard]);

  async function login(event) {
    event.preventDefault();
    setAuthBusy(true);
    setError(null);
    try {
      const data = await api.venueLogin(authForm);
      setSession(data);
      setAuthForm(AUTH_EMPTY);
    } catch (err) {
      setError(err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function register(event) {
    event.preventDefault();
    const addrProblem = addressError(registerForm.address_parts);
    if (addrProblem) {
      setError(`Alamat wisata belum lengkap: ${addrProblem}`);
      return;
    }
    setAuthBusy(true);
    setError(null);
    try {
      const data = await api.venueRegister(registerForm);
      setSession(data);
      setRegisterForm(REGISTER_EMPTY);
      notify('Wisata terdaftar. Lengkapi program dan jadwal.');
    } catch (err) {
      setError(err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function logout() {
    try { await api.venueLogout(); } catch (err) { /* tetap keluar di layar */ }
    // Langsung ke halaman masuk terpadu (tanpa ?next=).
    window.location.assign('/masuk');
  }

  if (booting) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <div className="login-head">
            <div className="kicker">{brand ? brand.productName : 'School Monitoring'}</div>
            <h1 className="app-title" style={{ fontSize: '1.35rem' }}>Portal Pengelola Wisata</h1>
            <p className="app-sub">Menyiapkan sesi...</p>
          </div>
          <div className="login-body">
            <div className="skeleton" style={{ width: '60%', height: 16 }} />
            <div className="skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (!session && !window.location.pathname.startsWith('/daftar/wisata')) {
    return <SignInRedirect />;
  }

  if (!session) {
    return (
      <div className="vm-auth-shell">
        <div className="vm-auth-card">
          <aside className="vm-auth-intro">
            <div className="kicker">{brand ? brand.productName : 'School Monitoring'}</div>
            <h1>Daftarkan wisata Anda</h1>
            <p>Daftar gratis, lalu atur program dan jadwal.</p>
            <a className="btn btn-ghost btn-sm" href="/">Kembali</a>
          </aside>

          <section className="vm-auth-form">
            <div className="vm-auth-headline">
              <h2>Buat akun pengelola wisata</h2>
              <p>Isi yang bertanda * saja. Sisanya boleh dilewati. Sudah punya akun? <a href="/masuk">Masuk di sini</a></p>
            </div>

            {error ? <div className="alert alert-error">{error}</div> : null}

            {authMode === 'login' ? (
              <form onSubmit={login} className="vm-form">
                <label className="field">
                  <span className="label">Email pengelola</span>
                  <input
                    className="input"
                    type="email"
                    required
                    value={authForm.email}
                    onChange={(event) => setAuthForm({ ...authForm, email: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="label">Kata sandi</span>
                  <input
                    className="input"
                    type="password"
                    required
                    value={authForm.password}
                    onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })}
                  />
                </label>
                <button type="submit" className="btn btn-primary btn-block" disabled={authBusy}>
                  {authBusy ? 'Memeriksa...' : 'Masuk ke Portal Wisata'}
                </button>
              </form>
            ) : (
              <form onSubmit={register} className="vm-form">
                <div className="auth-section-label">1. Tentang wisata Anda</div>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Nama wisata *</span>
                    <input
                      className="input"
                      required
                      value={registerForm.venueName}
                      onChange={(event) => setRegisterForm({ ...registerForm, venueName: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Jenis wisata (boleh kosong)</span>
                    <input
                      className="input"
                      placeholder="Mis. Kebun, Museum, Peternakan"
                      value={registerForm.kind}
                      onChange={(event) => setRegisterForm({ ...registerForm, kind: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">WhatsApp wisata (boleh kosong)</span>
                    <input
                      className="input"
                      inputMode="tel"
                      placeholder="08xxxxxxxxxx"
                      value={registerForm.whatsapp}
                      onChange={(event) => setRegisterForm({ ...registerForm, whatsapp: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Nama penanggung jawab *</span>
                    <input
                      className="input"
                      required
                      value={registerForm.ownerName}
                      onChange={(event) => setRegisterForm({ ...registerForm, ownerName: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Telepon penanggung jawab (boleh kosong)</span>
                    <input
                      className="input"
                      inputMode="tel"
                      placeholder="08xxxxxxxxxx"
                      value={registerForm.phone}
                      onChange={(event) => setRegisterForm({ ...registerForm, phone: event.target.value })}
                    />
                  </label>
                  <div className="auth-section-label" style={{ gridColumn: '1 / -1' }}>2. Untuk masuk nanti</div>
                  <label className="field">
                    <span className="label">Email *</span>
                    <input
                      className="input"
                      type="email"
                      required
                      value={registerForm.email}
                      onChange={(event) => setRegisterForm({ ...registerForm, email: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="label">Kata sandi * (minimal 6 huruf atau angka)</span>
                    <input
                      className="input"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={registerForm.password}
                      onChange={(event) => setRegisterForm({ ...registerForm, password: event.target.value })}
                    />
                  </label>
                </div>
                <fieldset className="auth-fieldset">
                  <legend className="label">3. Lokasi wisata</legend>
                  <AddressFields
                    idPrefix="vr-addr"
                    required
                    streetLabel="Jalan dan nomor lokasi wisata"
                    value={registerForm.address_parts}
                    onChange={(parts, fullText) => setRegisterForm((prev) => ({
                      ...prev,
                      address_parts: parts,
                      city: parts.city,
                      province: parts.province,
                      address: fullText,
                    }))}
                  />
                </fieldset>
                <label className="field">
                  <span className="label">Ceritakan singkat tentang wisata Anda (boleh kosong)</span>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={registerForm.description}
                    onChange={(event) => setRegisterForm({ ...registerForm, description: event.target.value })}
                  />
                </label>
                <button type="submit" className="btn btn-primary btn-block" disabled={authBusy}>
                  {authBusy ? 'Sebentar...' : 'Daftarkan wisata'}
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
    );
  }

  const shellGroups = venueGroups({ isOwner, requests: dashboard && dashboard.counts ? dashboard.counts.pendingRequests : 0 });
  // Pengaturan wisata (jadwal, program, tiket, peta, tim) kini dikelola Admin Kidversa.
  const known = ['dashboard', 'requests', 'bookings', 'reports', 'payouts', 'venueProfile', 'profile'];
  const view = known.includes(tab) ? tab : 'dashboard';

  return (
    <AppShell
      brand={brand}
      roleLabel={isOwner ? 'Pengelola Wisata' : 'Pendamping Wisata'}
      user={{ name: session.manager.name, subtitle: `${session.venue.name} (${session.venue.code})` }}
      groups={shellGroups}
      activeKey={view}
      onSelect={(key) => setTab(key)}
      onLogout={logout}
    >
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-header-row">
            <div>
              <h1 className="app-title">{session.venue.name}</h1>
              <p className="app-sub">{session.manager.name} · {roleLabel(session.manager.role)}</p>
            </div>
            <div className="header-actions">
              <span className="chip">{session.venue.code}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="page page-workspace">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {notice ? <div className="alert alert-ok">{notice.message}</div> : null}


        {view === 'dashboard' ? (
          <VenueDashboardPanel
            data={dashboard}
            loading={dashboardLoading}
            isOwner={isOwner}
            onNavigate={(nextTab) => setTab(nextTab)}
          />
        ) : null}

        {view === 'bookings' ? (
          <div className="vm-stack">
            <VenueGroupVisitsPanel
              focusCode={visitFocus}
              onFocusChange={setVisitFocus}
              notify={notify}
              onChanged={loadDashboard}
            />
          </div>
        ) : null}
        {view === 'requests' ? <VenueRequestsPanel notify={notify} onChanged={loadDashboard} /> : null}
        {view === 'reports' ? <VenueReportsPanel /> : null}
        {view === 'payouts' ? <VenuePayoutReport load={api.venuePayouts} /> : null}
        {view === 'venueProfile' && isOwner ? <VenueProfilePanel mode="admin" notify={notify} onChanged={loadDashboard} /> : null}
        {view === 'profile' ? <VenueProfilePanel mode="account" notify={notify} onChanged={loadDashboard} /> : null}
      </main>
    </AppShell>
  );
}
