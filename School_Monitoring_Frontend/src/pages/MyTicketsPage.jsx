import React, { useCallback, useEffect, useState } from 'react';
import api from '../api/client.js';
import useLiveRefresh, { keepIfSame } from '../hooks/useLiveRefresh.js';
import TicketMapSection, { rupiah } from '../components/ticket/TicketMapSection.jsx';
import ParticipantsEditor, { participantProblems, fillInOrder } from '../components/ticket/ParticipantsEditor.jsx';
import '../styles/ticket-pay.css';
import JourneyBook from '../components/journey/JourneyBook.jsx';
import QrCode from '../components/passport/QrCode.jsx';
import LetterSignerCard from '../components/ticket/LetterSignerCard.jsx';

/**
 * Tiket wisata akun User.
 *   /tiket/beli     peta besar untuk membeli tiket
 *   /tiket          daftar Tiket Saya
 *   /tiket/:code    detail tiket: pembayaran, peserta, SIP & badge, photobooth
 *   /tiket/lembar   Eduventure Journey Digital per peserta
 */

export function ticketTone(status) {
  if (status === 'paid' || status === 'visited') return 'chip-ok';
  if (status === 'waiting_verification' || status === 'pending_payment') return 'chip-warn';
  if (status === 'rejected' || status === 'cancelled') return 'chip-danger';
  return 'chip-muted';
}

function longDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function hhmm(value) {
  return String(value || '').slice(0, 5);
}

function PageHead({ kicker, title, sub, actions }) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="app-header-row">
          <div>
            <div className="kicker">{kicker}</div>
            <h1 className="app-title">{title}</h1>
            {sub ? <p className="app-sub">{sub}</p> : null}
          </div>
          {actions ? <div className="header-actions">{actions}</div> : null}
        </div>
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ peta
export function TicketMapPage() {
  return (
    <>
      <PageHead
        kicker="Eduventure"
        title="Pesan Eduventure"
        sub="Pilih wisata dari peta, lalu pesan dalam tiga langkah: jadwal dan peserta, add-ons, pembayaran."
        actions={<a className="btn btn-ghost" href="/tiket">Tiket saya</a>}
      />
      <main className="page page-workspace">
        <TicketMapSection signedIn mapHeight={520} />
      </main>
    </>
  );
}

// Saringan status dipilih dari sub menu Tiket di sidebar (/tiket?status=...).
const TICKET_FILTERS = [
  { key: 'all', slug: '', label: 'Semua tiket', empty: 'Belum ada tiket.' },
  { key: 'pending_payment', slug: 'bayar', label: 'Menunggu bayar', empty: 'Tidak ada tiket yang menunggu pembayaran.' },
  { key: 'waiting_verification', slug: 'verifikasi', label: 'Sedang diverifikasi', empty: 'Tidak ada pembayaran yang sedang diperiksa.' },
  { key: 'paid', slug: 'aktif', label: 'Tiket aktif', empty: 'Belum ada tiket aktif.' },
  { key: 'visited', slug: 'selesai', label: 'Kunjungan selesai', empty: 'Belum ada kunjungan yang selesai.' },
  { key: 'cancelled', slug: 'batal', label: 'Dibatalkan', empty: 'Tidak ada tiket yang dibatalkan.' },
];

function filterFromUrl() {
  const slug = new URLSearchParams(window.location.search).get('status') || '';
  return TICKET_FILTERS.find((f) => f.slug === slug) || TICKET_FILTERS[0];
}

// ------------------------------------------------------------------ daftar
export function MyTicketsList() {
  const [tickets, setTickets] = useState(null);
  const current = filterFromUrl();
  const filter = current.key;
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api.myTickets(controller.signal)
      .then((data) => setTickets(data.tickets || []))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, []);

  const list = tickets || [];
  const q = search.trim().toLowerCase();
  const filtered = list.filter((t) => {
    if (filter !== 'all') {
      if (filter === 'pending_payment' && !['pending_payment', 'rejected'].includes(t.status)) return false;
      if (filter !== 'pending_payment' && t.status !== filter) return false;
    }
    if (!q) return true;
    const hay = `${t.ticketCode} ${t.venue?.name || ''} ${t.title} ${t.institutionName || ''} ${t.buyerName || ''}`.toLowerCase();
    return hay.includes(q);
  });

  return (
    <>
      <PageHead
        kicker="Tiket rombongan"
        title={current.key === 'all' ? 'Semua tiket' : current.label}
        sub={tickets ? `${filtered.length} tiket${q ? ' cocok dengan pencarian' : ''}` : 'Memuat tiket...'}
        actions={<a className="btn btn-primary" href="/tiket/beli">+ Pesan rombongan</a>}
      />
      <main className="page">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {!tickets ? <div className="skeleton" style={{ height: 120 }} /> : null}

        {tickets && tickets.length > 0 ? (
          <input
            type="search"
            className="input tk-search"
            placeholder="Cari wisata atau kode tiket"
            aria-label="Cari tiket"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        ) : null}

        {tickets && tickets.length === 0 ? (
          <section className="card tk-empty-card">
            <h2 className="card-title">Belum ada tiket</h2>
            <p className="card-desc">Pesan tiket dulu di peta Eduventure.</p>
            <a className="btn btn-primary" href="/tiket/beli">Pesan tiket</a>
          </section>
        ) : null}

        {tickets && tickets.length > 0 && filtered.length === 0 ? (
          <div className="tk-empty">{q ? 'Tidak ada tiket yang cocok dengan pencarian.' : current.empty}</div>
        ) : null}

        <div className="tk-list">
          {filtered.map((t) => (
            <a
              key={t.ticketCode}
              className="tk-item"
              href={['paid', 'visited'].includes(t.status)
                ? `/tiket/${encodeURIComponent(t.ticketCode)}/e-tiket`
                : `/tiket/${encodeURIComponent(t.ticketCode)}`}
            >
              <span className="tk-thumb">
                {t.venue && t.venue.coverUrl ? <img src={t.venue.coverUrl} alt="" /> : <span>{(t.venue ? t.venue.name : 'W').slice(0, 1)}</span>}
              </span>
              <span className="tk-item-text">
                <strong>{t.venue ? t.venue.name : t.title}</strong>
                <small>{longDate(t.visitDate)} · {hhmm(t.startTime)}{t.endTime ? ` - ${hhmm(t.endTime)}` : ''} WIB</small>
                <small>
                  Rombongan: <strong>{t.institutionName || t.buyerName}</strong> ({t.participantCount} peserta) · PIC {t.buyerName}
                </small>
                <small className="tk-code">{t.ticketCode}</small>
                {t.statusGuide?.nextAction ? <small className="tk-next">{t.statusGuide.nextAction}</small> : null}
              </span>
              <span className="tk-item-side">
                <span className={`chip ${ticketTone(t.status)}`}>{t.statusLabel}</span>
                <strong>{rupiah(t.grandTotal ?? t.total)}</strong>
              </span>
            </a>
          ))}
        </div>
      </main>
    </>
  );
}

// ------------------------------------------------------------------ detail
/** Siapa sudah mengerjakan apa pada kunjungan ini. */
function CrewStatus({ ticket: t }) {
  const crew = t.crew;
  const arrived = t.checkedInCount || 0;
  const linked = (t.participants || []).filter((p) => p.childId).length;
  const rows = [
    ['Admin Kidversa', true, 'Pembayaran sudah diverifikasi.'],
    ['Fasilitator', crew.facilitatorReady, crew.facilitatorName ? `${crew.facilitatorName} · ${crew.facilitatorReady ? 'siap hadir' : 'menunggu konfirmasi'}` : 'Belum ditentukan.'],
    ['Pintu masuk wisata', arrived > 0, arrived > 0 ? `${arrived} dari ${t.participantCount} peserta sudah hadir.` : 'Menunggu QR PIC dipindai.'],
    ['Badge dari fasilitator', crew.badgeCount > 0, crew.badgeCount > 0 ? `${crew.badgeCount} badge sudah diberikan.` : 'Belum ada badge.'],
    ['Kartu SIP di akun orang tua', crew.sipCount > 0, crew.sipCount > 0 ? `${crew.sipCount} kartu sudah terbit.` : (linked ? 'Terbit saat anak tercatat hadir.' : 'Hanya untuk peserta dari data siswa.')],
  ];
  return (
    <section className="card">
      <h2 className="card-title">Perkembangan kunjungan</h2>
      <ul className="tp-crew">
        {rows.map(([who, done, text]) => (
          <li key={who} className={done ? 'is-done' : ''}>
            <i aria-hidden="true" />
            <div><strong>{who}</strong><span>{text}</span></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TicketDetail({ code, allowJourney = false }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [people, setPeople] = useState([]);
  const [editPeople, setEditPeople] = useState(false);
  const [rosterQuery, setRosterQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [signed, setSigned] = useState(false);
  const [venueWaLink, setVenueWaLink] = useState('');

  async function sendLetter() {
    setBusy(true);
    setError(null);
    try {
      const data = await api.ticketRequestApproval(code);
      apply(data.ticket);
      setVenueWaLink(data.wa && !data.wa.sent && data.wa.link ? data.wa.link : '');
      setNotice(data.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const apply = useCallback((t) => {
    setTicket(t);
    setPeople((t.participants || []).map((p) => ({
      childId: p.childId || null,
      ticketTypeId: p.ticketTypeId,
      ticketTypeName: p.ticketTypeName,
      inPackage: p.inPackage,
      fullName: p.fullName,
      gender: p.gender,
      age: p.age !== undefined && p.age !== null ? String(p.age) : '',
    })));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api.ticketDetail(code, controller.signal)
      .then((data) => apply(data.ticket))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, [code, apply]);

  // Menunggu konfirmasi pembayaran: periksa berkala. Begitu dikonfirmasi lunas,
  // pemesan langsung diarahkan ke e-tiket masing-masing pengunjung.
  const waitingStatus = ticket ? ticket.status : '';
  const waitingApproval = Boolean(ticket && ticket.approvalStatus === 'pending');
  useEffect(() => {
    if (!waitingApproval) return undefined;
    const timer = window.setInterval(async () => {
      try { apply((await api.ticketDetail(code)).ticket); } catch (err) { /* coba lagi */ }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [waitingApproval, code, apply]);
  useEffect(() => {
    if (waitingStatus !== 'waiting_verification') return undefined;
    const timer = window.setInterval(async () => {
      try {
        const data = await api.ticketDetail(code);
        if (['paid', 'visited'].includes(data.ticket.status)) {
          window.location.href = `/tiket/${encodeURIComponent(code)}/e-tiket`;
        } else {
          apply(data.ticket);
        }
      } catch (err) { /* coba lagi nanti */ }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [waitingStatus, code, apply]);

  // Tiket aktif: kehadiran, badge, dan fasilitator diperbarui otomatis.
  useEffect(() => {
    if (!['paid', 'visited'].includes(waitingStatus) || editPeople) return undefined;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      api.ticketDetail(code).then((data) => apply(data.ticket)).catch(() => { /* coba lagi nanti */ });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [waitingStatus, editPeople, code, apply]);

  async function run(fn) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await fn();
      if (data && data.ticket) apply(data.ticket);
      if (data && data.message) setNotice(data.message);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveParticipants() {
    const problems = participantProblems(people);
    if (problems.length) { setError(problems.slice(0, 3).join(' ')); return; }
    const ok = await run(() => api.ticketUpdateParticipants(code, people.map((p) => ({
      ...p,
      age: p.age !== '' && p.age !== null && p.age !== undefined ? Number(p.age) : undefined,
    }))));
    if (ok) setEditPeople(false);
  }

  if (error && !ticket) {
    return (
      <main className="page page-narrow" style={{ maxWidth: 720 }}>
        <div className="alert alert-error">{error}</div>
        <a className="btn btn-ghost" href="/tiket">Kembali ke tiket saya</a>
      </main>
    );
  }
  if (!ticket) return <main className="page"><div className="skeleton" style={{ height: 200 }} /></main>;

  const t = ticket;
  const journeys = t.journeys || [];
  const timeline = t.timeline || [];
  const filteredRoster = (t.participants || []).filter((p) => {
    const q = rosterQuery.trim().toLowerCase();
    if (!q) return true;
    return `${p.fullName || ''} ${p.ticketTypeName || ''}`.toLowerCase().includes(q);
  });
  const checkedCount = (t.participants || []).filter((p) => Boolean(p.checkedInAt)).length;

  return (
    <>
      <PageHead
        kicker={`Tiket ${t.ticketCode}`}
        title={t.venue ? t.venue.name : t.title}
        sub={`${longDate(t.visitDate)} · Sesi ${hhmm(t.startTime)}${t.endTime ? ` - ${hhmm(t.endTime)}` : ''}`}
        actions={<span className={`chip ${ticketTone(t.status)}`}>{t.statusLabel}</span>}
      />
      <main className="page tk-detail">
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="alert alert-ok">{notice}</div> : null}

        <div className="tk-detail-grid">
          <div className="tk-detail-main">
            {/* Penjelasan Status & Timeline Progres 6 Tahap */}
            <section className="card">
              <div className="card-head">
                <div>
                  <span className={`chip ${ticketTone(t.status)}`}>{t.statusLabel}</span>
                  <h2 className="card-title" style={{ marginTop: 6 }}>{t.statusGuide?.title || t.statusLabel}</h2>
                  <p className="card-desc">{t.statusGuide?.description}</p>
                </div>
                {['paid', 'visited'].includes(t.status) ? (
                  <a className="btn btn-primary btn-sm" href={`/tiket/${encodeURIComponent(t.ticketCode)}/e-tiket`}>Buka E-Tiket PIC</a>
                ) : null}
              </div>

              {timeline.length > 0 && t.status !== 'cancelled' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: 6, marginTop: 12 }}>
                  {timeline.map((step) => (
                    <div
                      key={step.key}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: step.current ? '2px solid var(--purple)' : '1px solid var(--line)',
                        background: step.done ? '#f0fdf4' : step.current ? '#faf5ff' : '#f8fafc',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ fontWeight: 700, color: step.done ? '#15803d' : step.current ? '#4e1d69' : 'var(--muted)' }}>
                        {step.done ? '✓ ' : `${step.step}. `}{step.label}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            {t.canRequestApproval || t.approvalStatus === 'pending' ? (
              <section className="card tk-approval">
                <div className="tk-approval-step">Langkah {t.approvalStatus === 'pending' ? 2 : 1} dari 4</div>
                <h2 className="card-title">
                  {t.approvalStatus === 'pending' ? 'Surat sudah dikirim ke pengelola' : 'Kirim surat ke pengelola wisata'}
                </h2>
                {t.approvalStatus === 'pending' ? (
                  <p className="card-desc">
                    Pengelola {t.venue ? t.venue.name : 'wisata'} sedang memeriksa surat Anda. Setelah disetujui, Anda menerima WhatsApp berisi jumlah dan tautan pembayaran.
                  </p>
                ) : null}
                {t.approvalStatus === 'pending' && venueWaLink ? (
                  <div className="tk-row-actions">
                    <a className="btn btn-primary btn-sm" href={venueWaLink} target="_blank" rel="noreferrer">Kabari pengelola lewat WhatsApp</a>
                  </div>
                ) : null}
                {t.approvalStatus === 'pending' ? null : (
                  <>
                    <ol className="tk-approval-list">
                      <li className={signed ? 'is-done' : ''}>Pastikan surat sudah bertanda tangan (lihat kartu Penanda tangan surat di bawah).</li>
                      <li>Periksa surat, lalu tekan Kirim ke pengelola. Sistem mengirimnya langsung ke pengelola wisata.</li>
                    </ol>
                    <div className="tk-row-actions">
                      <a className="btn btn-ghost btn-sm" href={api.ticketLetterUrl(t.ticketCode)} target="_blank" rel="noreferrer">Lihat surat</a>
                      <button type="button" className="btn btn-primary" disabled={busy || !signed} onClick={sendLetter}>
                        {busy ? 'Mengirim...' : 'Kirim ke pengelola'}
                      </button>
                    </div>
                    {!signed ? <small className="tk-approval-hint">Tombol aktif setelah tanda tangan disimpan.</small> : null}
                  </>
                )}
              </section>
            ) : null}

            {t.canPay ? (
              <section className="card">
                <h2 className="card-title">Selesaikan pembayaran</h2>
                {t.status === 'rejected' ? <div className="alert alert-error">Bukti sebelumnya ditolak: {t.rejectionReason}</div> : null}
                <p className="card-desc">Pengelola wisata sudah menyetujui. Transfer ke rekening Kidversa, lalu unggah foto bukti transfer. Tiket yang sudah dibayar tidak dapat direfund.</p>
                <a className="btn btn-primary" href={`/tiket/${encodeURIComponent(t.ticketCode)}/bayar`}>Bayar sekarang</a>
              </section>
            ) : null}

            {t.crew && ['paid', 'visited'].includes(t.status) ? <CrewStatus ticket={t} /> : null}

            {t.status === 'waiting_verification' ? (
              <section className="card">
                <h2 className="card-title">Menunggu Admin</h2>
                <p className="card-desc">
                  Bukti sedang diperiksa Admin.</p>
              </section>
            ) : null}

            {['paid', 'visited'].includes(t.status) ? (
              <section className="card tk-pass">
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', flex: '1 1 320px' }}>
                  <div style={{ background: '#fff', padding: 8, borderRadius: 12, border: '1px solid var(--purple-line)', flexShrink: 0, lineHeight: 0 }}>
                    <QrCode
                      value={`${window.location.origin}/tiket/${encodeURIComponent(t.ticketCode)}`}
                      size={126}
                      dark="#000000"
                      title={`QR Tiket PIC ${t.ticketCode}`}
                    />
                  </div>
                  <div style={{ flex: '1 1 220px' }}>
                    <div className="kicker">{t.status === 'visited' ? 'Sudah berkunjung · Tiket PIC' : 'Pembayaran dikonfirmasi · Tiket dipegang PIC'}</div>
                    <h2 className="card-title" style={{ margin: '4px 0' }}>E-Tiket PIC ({t.participantCount} peserta)</h2>
                    <p className="card-desc">
                      {t.status === 'visited'
                        ? 'Kunjungan sudah tercatat.'
                        : 'Tunjukkan 1 QR ini di pintu masuk. Semua anak langsung tercatat hadir.'}
                    </p>
                    <div className="et-mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--purple)' }}>Kode PIC: {t.ticketCode}</div>
                  </div>
                </div>
                <div className="tk-row-actions" style={{ marginTop: 0 }}>
                  <a className="btn btn-primary" href={`/tiket/${encodeURIComponent(t.ticketCode)}/e-tiket`}>Buka E-Tiket Guru PIC</a>
                </div>
              </section>
            ) : null}

            {t.status !== 'cancelled' ? (
              <LetterSignerCard code={t.ticketCode} onChange={setSigned} locked={t.approvalStatus === 'pending'} />
            ) : null}

            <section className="card">
              <div className="tk-card-head">
                <div>
                  <h2 className="card-title">Peserta ({t.participantCount})</h2>
                  <p className="card-desc">
                    {checkedCount > 0 ? `${checkedCount} dari ${t.participantCount} sudah hadir.` : 'Masuk cukup dengan satu E-Tiket PIC.'}
                  </p>
                </div>
                <div className="no-print" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => api.ticketExportParticipantsCsv(t.ticketCode)}>
                    Unduh CSV
                  </button>
                  {t.status !== 'cancelled' ? (
                    <a className="btn btn-ghost btn-sm" href={api.ticketLetterUrl(t.ticketCode)} target="_blank" rel="noreferrer">
                      Surat Kunjungan
                    </a>
                  ) : null}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>
                    Cetak Daftar
                  </button>
                  {t.canEditParticipants && !editPeople ? (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditPeople(true)}>
                      {t.canChangeCount ? 'Ubah / Tambah Peserta' : 'Ubah Data Peserta'}
                    </button>
                  ) : null}
                </div>
              </div>
              {editPeople ? (
                <>
                  <ParticipantsEditor
                    value={people}
                    onChange={setPeople}
                    onImport={(rows) => { const r = fillInOrder(people, rows); setPeople(r.rows); return r.message; }}
                    venueCode={t.venue ? t.venue.code : ''}
                    disabled={busy}
                    showStudentPicker={false}
                    onAddManualRow={t.canChangeCount ? ((customRow) => {
                      const def = t.participants?.[0] || {};
                      setPeople((prev) => [...prev, customRow || {
                        ticketTypeId: def.ticketTypeId,
                        ticketTypeName: def.ticketTypeName || 'Tiket',
                        inPackage: false,
                        fullName: '',
                        gender: '',
                        age: '',
                      }]);
                    }) : null}
                    onRemoveRow={t.canChangeCount ? ((idx) => setPeople((prev) => prev.filter((_, i) => i !== idx))) : null}
                  />
                  <div className="tk-row-actions">
                    <button type="button" className="btn btn-primary" onClick={saveParticipants} disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Daftar Peserta'}</button>
                    <button type="button" className="btn btn-ghost" onClick={() => { setEditPeople(false); apply(t); }} disabled={busy}>Batal</button>
                  </div>
                  <p className="hint">
                    {t.canChangeCount
                      ? 'Peserta bisa diubah selama belum dibayar.'
                      : 'Hanya nama peserta yang bisa diubah.'}
                  </p>
                </>
              ) : (
                <>
                  {(t.participants || []).length > 5 ? (
                    <div className="no-print" style={{ margin: '8px 0' }}>
                      <input
                        type="search"
                        className="input"
                        style={{ maxWidth: 280 }}
                        placeholder="Cari nama peserta..."
                        value={rosterQuery}
                        onChange={(e) => setRosterQuery(e.target.value)}
                      />
                    </div>
                  ) : null}
                  <div className="table-wrap">
                    <table className="data tk-roster-table">
                      <thead>
                        <tr><th>No</th><th>Jenis tiket</th><th>Nama lengkap</th><th>Status Kehadiran</th></tr>
                      </thead>
                      <tbody>
                        {filteredRoster.map((p, i) => (
                          <tr key={p.id}>
                            <td data-label="No">{i + 1}</td>
                            <td data-label="Jenis tiket">{p.ticketTypeName}</td>
                            <td data-label="Nama lengkap">
                              <strong>{p.fullName}</strong>
                              <div className="vm-muted" style={{ fontSize: 11 }}>{p.genderLabel}{p.age ? ` · ${p.age} tahun` : ''}</div>
                            </td>
                            <td data-label="Status">
                              <span className={`chip ${p.checkedInAt ? 'chip-ok' : 'chip-muted'}`}>
                                {p.checkedInAt ? 'Sudah check-in' : 'Belum check-in'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>

            {t.venue && t.venue.hasPhotobooth ? (
              <section className="card">
                <div className="tk-card-head">
                  <h2 className="card-title">Photobooth</h2>
                </div>
                <p className="card-desc">
                  {['paid', 'visited'].includes(t.status)
                    ? 'Foto diambil fasilitator di photobooth dan muncul di sini.'
                    : 'Aktif setelah lunas.'}
                </p>
                {t.photos.length ? (
                  <div className="tk-photos">
                    {t.photos.map((ph) => (
                      <figure key={ph.id}>
                        <img src={ph.url} alt="Foto photobooth" loading="lazy" />
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => { if (window.confirm('Hapus foto ini?')) run(() => api.ticketDeletePhoto(code, ph.id)); }}
                        >
                          Hapus
                        </button>
                      </figure>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>

          <aside className="tk-detail-side">
            <section className="card">
              <h2 className="card-title">Rincian Rombongan</h2>
              <dl className="tk-dl">
                <div><dt>Kategori</dt><dd>{t.groupCategoryLabel || 'Sekolah'}</dd></div>
                {t.institutionName ? <div><dt>Instansi / Rombongan</dt><dd>{t.institutionName}</dd></div> : null}
                <div><dt>PIC Utama</dt><dd>{t.buyerName} ({t.buyerPhone})</dd></div>
                {t.backupPicName ? <div><dt>PIC Cadangan</dt><dd>{t.backupPicName}{t.backupPicPhone ? ` (${t.backupPicPhone})` : ''}</dd></div> : null}
                <div><dt>Tiket</dt><dd>{t.title}</dd></div>
                <div><dt>Tanggal</dt><dd>{longDate(t.visitDate)}</dd></div>
                <div><dt>Sesi</dt><dd>{hhmm(t.startTime)}{t.endTime ? ` - ${hhmm(t.endTime)}` : ''} WIB</dd></div>
                <div><dt>Peserta</dt><dd>{t.participantCount} orang ({checkedCount} hadir)</dd></div>
                {t.addons ? (
                  <>
                    <div><dt>Tiket</dt><dd>{rupiah(t.total)}</dd></div>
                    <div><dt>Add-ons</dt><dd>{rupiah(t.addons.totalAmount)}</dd></div>
                  </>
                ) : null}
                <div><dt>Total</dt><dd><strong>{rupiah(t.grandTotal ?? t.total)}</strong></dd></div>
                <div><dt>Dibayar ke</dt><dd>{t.payeeLabel}</dd></div>
              </dl>
            </section>
            {t.addons ? (
              <section className="card">
                <h2 className="card-title">Add-ons Toko Kidversa</h2>
                <p className="card-desc">Diserahkan di lokasi saat kunjungan. Pesanan {t.addons.orderNumber}.</p>
                <dl className="tk-dl">
                  {t.addons.items.map((it) => (
                    <div key={it.name}><dt>{it.qty} x {it.name}</dt><dd>{rupiah(it.lineSubtotal)}</dd></div>
                  ))}
                </dl>
                <span className={`chip ${t.addons.status === 'paid' || t.addons.status === 'completed' ? 'chip-ok' : t.addons.status === 'cancelled' || t.addons.status === 'rejected' ? 'chip-danger' : 'chip-warn'}`}>
                  {t.addons.statusLabel}
                </span>
              </section>
            ) : null}
            {allowJourney && journeys.length ? (
              <section className="card">
                <h2 className="card-title">Eduventure Journey Digital</h2>
                <p className="card-desc">
                  Badge diberikan fasilitator di tiap pos.
                </p>
                <ul className="tk-journeys">
                  {journeys.map((j) => (
                    <li key={j.key}>
                      <a href={`/tiket/lembar?pemegang=${encodeURIComponent(j.holderName)}&sip=${encodeURIComponent(j.key)}`}>
                        <span className="tk-journey-dot" style={{ background: j.stampColor }} aria-hidden="true" />
                        <span className="tk-journey-text">
                          <strong>{j.holderName}</strong>
                          <small>{j.venueName} · {j.capStamped ? 'sudah hadir di wisata' : 'menunggu kedatangan'}</small>
                          {(j.missions || []).length ? (
                            <span className="tk-journey-bar"><i style={{ width: `${j.progress}%`, background: j.stampColor }} /></span>
                          ) : null}
                        </span>
                        <span className="tk-journey-count">
                          {j.badgeEarned ? 'Tuntas' : (j.missions || []).length ? `${j.missions.filter((m) => m.done).length}/${j.missions.length}` : 'SIP'}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                <a className="btn btn-ghost btn-sm" href="/tiket/lembar">Buka Eduventure Journey Digital</a>
              </section>
            ) : null}
            <a className="btn btn-ghost btn-block" href="/tiket">Kembali ke tiket saya</a>
          </aside>
        </div>
      </main>

    </>
  );
}

// ------------------------------------------------------------------ lembar
/**
 * MyJourneyPage - Eduventure Journey Digital akun User.
 * Satu lembar per kunjungan berisi tanggal kunjungan, badge, dan photobooth.
 * ?pemegang=<nama> memilih peserta, ?sip=<kunci> membuka lembar kunjungannya.
 */
export function MyJourneyPage() {
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get('pemegang') || '';
  const startKey = params.get('sip') || null;
  const toKey = (name) => String(name || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, '-');
  const [holder, setHolder] = useState(toKey(wanted));
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api.myJourney(holder, controller.signal)
      .then((d) => { setData(d); setError(null); })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [holder]);
  useLiveRefresh(
    (signal) => api.myJourney(holder, signal),
    (d) => { setError(null); setData((prev) => keepIfSame(prev, d)); },
    [holder],
  );

  const book = data ? data.book : null;
  const shareUrl = data && data.shareToken ? `${window.location.origin}/lembar/${data.shareToken}` : '';
  return (
    <>
      <PageHead
        kicker="Eduventure"
        title="Eduventure Journey Digital"
        sub="Lembar perjalanan digital setiap peserta: tanggal kunjungan, badge, dan foto photobooth dari semua wisata."
        actions={<a className="btn btn-primary" href="/tiket/beli">Pesan program</a>}
      />
      <main className="page page-workspace">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {data && data.holders.length > 1 ? (
          <section className="card">
            <h2 className="card-title">Pilih peserta</h2>
            <div className="lj-holder-list" role="radiogroup" aria-label="Pemegang lembar">
              {data.holders.map((h) => (
                <button
                  key={h.key}
                  type="button"
                  role="radio"
                  aria-checked={data.activeHolder === h.key}
                  className={`lj-holder ${data.activeHolder === h.key ? 'is-on' : ''}`}
                  onClick={() => setHolder(h.key)}
                >
                  {h.name}
                  <small>{h.sip} SIP</small>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        {loading && !data ? <div className="skeleton" style={{ height: 420 }} /> : null}
        {data && !data.holders.length ? (
          <section className="card tk-empty-card">
            <h2 className="card-title">Lembar masih kosong</h2>
            <p className="card-desc">
              Pesan Eduventure untuk mendapat SIP.
            </p>
            <a className="btn btn-primary" href="/tiket/beli">Buka peta Eduventure</a>
          </section>
        ) : null}
        {book && data.holders.length ? (
          <section className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Eduventure Journey Digital · {book.holder.name}</h2>
                <p className="card-desc">
                  {book.stats.venues} wisata · {book.stats.sip} SIP · {book.stats.caps} cap program ·{' '}
                  {book.stats.missionBadges} badge misi · {book.stats.programBadges} badge wisata
                </p>
              </div>
              {shareUrl ? <a className="btn btn-ghost btn-sm" href={shareUrl} target="_blank" rel="noreferrer">Tautan publik</a> : null}
            </div>
            <JourneyBook book={book} shareUrl={shareUrl} canBuy startKey={startKey} />
          </section>
        ) : null}
      </main>
    </>
  );
}

// ------------------------------------------------------------------ publik
/** Eduventure Journey Digital publik dari QR e-tiket (/lembar/:token), tanpa login. */
export function PublicJourneyPage({ token }) {
  const [book, setBook] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    api.publicJourney(token, controller.signal)
      .then((d) => setBook(d.book))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, [token]);
  useLiveRefresh(
    (signal) => api.publicJourney(token, signal),
    (d) => setBook((prev) => keepIfSame(prev, d.book)),
    [token],
  );
  useEffect(() => {
    if (book) document.title = `Eduventure Journey Digital ${book.holder.firstName}`;
  }, [book]);
  return (
    <div className="pp-public">
      <header className="pp-public-head">
        <strong>Kidversa Eduventure</strong>
        <span>Eduventure Journey Digital</span>
      </header>
      <main className="pp-public-main">
        {error ? <div className="alert alert-error">{error}</div> : null}
        {!book && !error ? <div className="card"><div className="skeleton" style={{ height: 360 }} /></div> : null}
        {book ? (
          <>
            <div className="pp-public-title">
              <h1>{book.holder.name}</h1>
              <p>{book.stats.venues} wisata · {book.stats.missionBadges} badge misi · {book.stats.programBadges} badge wisata</p>
            </div>
            <section className="card">
              <JourneyBook book={book} shareUrl={window.location.href} />
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}

/** Verifikasi keaslian Eduventure Journey Digital dari QR (/verifikasi/:hash), tanpa login. */
export function VerifyJourneyPage({ hash }) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    const controller = new AbortController();
    api.verifyJourney(hash, controller.signal)
      .then((data) => setState({ loading: false, data, error: null }))
      .catch((err) => { if (err.name !== 'AbortError') setState({ loading: false, data: null, error: err.message }); });
    return () => controller.abort();
  }, [hash]);
  const d = state.data;
  const doc = d && d.document;
  const date = (v) => (v ? new Date(v).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '-');
  return (
    <div className="pp-public">
      <header className="pp-public-head">
        <strong>Kidversa Eduventure</strong>
        <span>Verifikasi Eduventure Journey Digital</span>
      </header>
      <main className="pp-public-main">
        {state.loading ? <div className="card"><div className="skeleton" style={{ height: 160 }} /></div> : null}
        {state.error ? <div className="alert alert-error">{state.error}</div> : null}
        {d && !d.valid ? (
          <section className="card lj-verify is-bad" role="alert">
            <h1>Dokumen tidak terverifikasi</h1>
            <p>QR tidak terdaftar atau rusak.</p>
          </section>
        ) : null}
        {d && d.valid ? (
          <section className={`card lj-verify ${d.current ? 'is-ok' : 'is-old'}`} role="status">
            <span className="lj-verify-mark" aria-hidden="true">{d.current ? '✓' : '!'}</span>
            <h1>{d.current ? 'Dokumen asli' : 'Dokumen asli, versi lama'}</h1>
            <p>
              {d.current
                ? 'Lembar ini sesuai data terbaru.'
                : 'Ada pembaruan setelah lembar ini terbit. Buka lembar terbaru dari akun pemilik.'}
            </p>
            <dl>
              <div><dt>Petualang</dt><dd>{doc.holderFirstName}</dd></div>
              <div><dt>Wisata</dt><dd>{doc.venueName}</dd></div>
              <div><dt>Tanggal kunjungan</dt><dd>{doc.visitDates.length ? doc.visitDates.map(date).join(', ') : '-'}</dd></div>
              <div><dt>Misi tuntas</dt><dd>{doc.missionsDone} dari {doc.missionsTotal}</dd></div>
              <div><dt>Badge wisata</dt><dd>{doc.programBadges}</dd></div>
              <div><dt>Diterbitkan</dt><dd>{date(doc.issuedAt)}</dd></div>
              <div><dt>No. lembar</dt><dd className="is-mono">{doc.journeyNoMasked || '-'}</dd></div>
            </dl>
          </section>
        ) : null}
      </main>
    </div>
  );
}
