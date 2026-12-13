import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';

/**
 * VenueGroupVisitsPanel - Kunjungan rombongan (sekolah/komunitas) dari Kidversa.
 * Ini satu-satunya daftar pemesanan di portal wisata (menu "Tiket" lama yang
 * isinya sama sudah digabung ke sini). Kehadiran ditandai di halaman rinciannya.
 * Tempat wisata tidak menilai dan tidak memberi badge.
 *
 * Tiket rombongan yang pembayarannya sudah dikonfirmasi Admin Kidversa otomatis
 * masuk ke sini. Satu kunjungan = satu halaman lengkap: rincian, daftar peserta,
 * dan Surat Kunjungan (PDF) yang tinggal diklik.
 * Tautan WhatsApp dari Admin Kidversa membuka: /pengelola-wisata?kunjungan=KODE
 */

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function longDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '-';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[d.getUTCDay()]}, ${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

function clock(value) {
  return value ? String(value).slice(0, 5) : '';
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function splitPeople(list = []) {
  const kids = list.filter((p) => Number(p.age) < 18);
  const adults = list.filter((p) => !(Number(p.age) < 18));
  return { kids, adults };
}

function setVisitParam(code) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set('kunjungan', code);
  else url.searchParams.delete('kunjungan');
  window.history.replaceState({}, '', `${url.pathname}${url.search}`);
}

function PeopleTable({ title, list, canMark = false, busy = false, onMark }) {
  if (!list.length) return null;
  const boys = list.filter((p) => p.gender === 'L').length;
  return (
    <div className="vg-people">
      <div className="vg-people-head">
        <h3>{title}</h3>
        <span className="hint" style={{ margin: 0 }}>{list.length} orang · {boys} laki-laki · {list.length - boys} perempuan</span>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th style={{ width: 48 }}>No</th><th>Nama Lengkap</th><th>Jenis Kelamin</th><th>Umur</th><th>Kehadiran</th>{canMark ? <th /> : null}</tr>
          </thead>
          <tbody>
            {list.map((p, idx) => (
              <tr key={p.id}>
                <td>{idx + 1}</td>
                <td><strong>{p.fullName}</strong></td>
                <td>{p.genderLabel || (p.gender === 'L' ? 'Laki-laki' : 'Perempuan')}</td>
                <td>{p.age} tahun</td>
                <td>{p.checkedInAt ? <span className="chip chip-ok">Hadir</span> : <span className="chip chip-muted">Belum</span>}</td>
                {canMark ? (
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => onMark(p)}
                    >
                      {p.checkedInAt ? 'Batal hadir' : 'Tandai hadir'}
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function VenueGroupVisitsPanel({ focusCode = null, onFocusChange, notify, onChanged }) {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showPast, setShowPast] = useState(false);
  const [busy, setBusy] = useState(false);

  async function act(ticket, payload) {
    setBusy(true);
    setError(null);
    try {
      const data = await api.venueTicketAction(ticket.id, payload);
      setTickets((list) => list.map((t) => (t.id === ticket.id ? data.ticket : t)));
      if (notify && data.message) notify(data.message);
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueTickets();
      setTickets(data.tickets || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visits = useMemo(
    () => tickets
      .filter((t) => ['paid', 'visited'].includes(t.status))
      .sort((a, b) => String(a.visitDate).localeCompare(String(b.visitDate)) || String(a.startTime).localeCompare(String(b.startTime))),
    [tickets]
  );
  const today = todayIso();
  const upcoming = visits.filter((t) => String(t.visitDate) >= today);
  const past = visits.filter((t) => String(t.visitDate) < today).reverse();

  const open = (code) => {
    setVisitParam(code);
    if (onFocusChange) onFocusChange(code);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const focused = focusCode
    ? visits.find((t) => String(t.ticketCode).toUpperCase() === String(focusCode).toUpperCase())
    : null;

  // ------------------------------------------------- satu kunjungan lengkap
  if (focusCode) {
    if (loading && !tickets.length) return <section className="card"><div className="skeleton" style={{ height: 120 }} /></section>;
    if (!focused) {
      return (
        <section className="card">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(null)}>&larr; Semua kunjungan</button>
          <div className="vm-empty" style={{ marginTop: 12 }}>
            Kunjungan {focusCode} tidak ditemukan atau pembayarannya belum dikonfirmasi Admin Kidversa.
          </div>
        </section>
      );
    }
    const t = focused;
    const { kids, adults } = splitPeople(t.participants || []);
    const time = [clock(t.startTime), clock(t.endTime)].filter(Boolean).join(' - ');
    const isSchool = t.groupCategory === 'school';
    return (
      <div className="vm-stack">
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(null)}>&larr; Semua kunjungan</button>
        </div>

        <section className="card vg-hero">
          <div className="vg-hero-top">
            <div>
              <span className="vg-kicker">{isSchool ? 'Kunjungan Sekolah' : 'Kunjungan Komunitas'} · {t.ticketCode}</span>
              <h2 className="vg-title">{t.institutionName || t.buyerName}</h2>
              <p className="card-desc" style={{ margin: 0 }}>{longDate(t.visitDate)}{time ? ` · ${time} WIB` : ''}</p>
            </div>
            <span className={`chip ${t.status === 'visited' ? 'chip-ok' : 'chip-info'}`}>
              {t.status === 'visited' ? 'Sudah berkunjung' : 'Lunas, siap berkunjung'}
            </span>
          </div>
          <div className="vg-actions">
            <a className="btn btn-primary" href={api.venueTicketLetterUrl(t.id)} target="_blank" rel="noreferrer">
              Buka Surat Kunjungan (PDF)
            </a>
            {t.status === 'paid' ? (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act(t, { action: 'checkin' })}>
                Tandai semua hadir
              </button>
            ) : null}
            <a className="btn btn-ghost" href="/scan">Scan tiket</a>
          </div>
        </section>

        <section className="card">
          <h3 className="card-title" style={{ marginBottom: 12 }}>Rincian kunjungan</h3>
          <dl className="vg-facts">
            <div><dt>{isSchool ? 'Sekolah' : 'Komunitas'}</dt><dd>{t.institutionName || '-'}</dd></div>
            <div><dt>Hari / Tanggal</dt><dd>{longDate(t.visitDate)}</dd></div>
            <div><dt>Waktu</dt><dd>{time ? `${time} WIB` : '-'}</dd></div>
            <div><dt>Sesi</dt><dd>{t.sessionTitle || '-'}</dd></div>
            <div><dt>Program</dt><dd>{t.programName || t.title || '-'}</dd></div>
            <div><dt>Peserta</dt><dd>{kids.length} anak{adults.length ? `, ${adults.length} pendamping` : ''}</dd></div>
            <div><dt>Penanggung jawab</dt><dd>{t.buyerName}{t.buyerPhone ? ` · ${t.buyerPhone}` : ''}</dd></div>
            {t.backupPicName ? <div><dt>PIC cadangan</dt><dd>{t.backupPicName}{t.backupPicPhone ? ` · ${t.backupPicPhone}` : ''}</dd></div> : null}
            {t.groupNotes ? <div className="vg-wide"><dt>Catatan rombongan</dt><dd>{t.groupNotes}</dd></div> : null}
          </dl>
        </section>

        <section className="card">
          <h3 className="card-title" style={{ marginBottom: 4 }}>Daftar peserta</h3>
          <p className="card-desc">Sama dengan lampiran Surat Kunjungan.</p>
          {(t.participants || []).length === 0 ? (
            <div className="vm-empty">Daftar peserta belum diisi.</div>
          ) : (
            <>
              {error ? <div className="alert alert-error">{error}</div> : null}
              <PeopleTable title="Peserta anak" list={kids} canMark={['paid', 'visited'].includes(t.status)} busy={busy} onMark={(p) => act(t, { action: p.checkedInAt ? 'participant_undo_checkin' : 'participant_checkin', participantId: p.id })} />
              <PeopleTable title="Pendamping" list={adults} canMark={['paid', 'visited'].includes(t.status)} busy={busy} onMark={(p) => act(t, { action: p.checkedInAt ? 'participant_undo_checkin' : 'participant_checkin', participantId: p.id })} />
            </>
          )}
        </section>
      </div>
    );
  }

  // ------------------------------------------------- daftar kunjungan
  const renderRow = (t) => {
    const { kids, adults } = splitPeople(t.participants || []);
    return (
      <button key={t.id} type="button" className="vg-row" onClick={() => open(t.ticketCode)}>
        <span className="vg-date">
          <strong>{String(t.visitDate).slice(8, 10)}</strong>
          <small>{MONTHS[Number(String(t.visitDate).slice(5, 7)) - 1]?.slice(0, 3)}</small>
        </span>
        <span className="vg-row-body">
          <strong>{t.institutionName || t.buyerName}</strong>
          <small>
            {[t.groupCategory === 'school' ? 'Sekolah' : 'Komunitas', clock(t.startTime), t.sessionTitle, `${kids.length} anak${adults.length ? ` + ${adults.length} pendamping` : ''}`]
              .filter(Boolean).join(' · ')}
          </small>
        </span>
        <span className="vg-row-go">Buka</span>
      </button>
    );
  };

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Kunjungan</h2>
          <p className="card-desc">
            Rombongan yang sudah lunas. Buka untuk melihat peserta dan menandai kehadiran.
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>Segarkan</button>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {loading && !tickets.length ? <div className="skeleton" style={{ height: 90 }} /> : null}
      {!loading && upcoming.length === 0 ? (
        <div className="vm-empty">Belum ada rombongan yang akan datang.</div>
      ) : (
        <div className="vg-list">{upcoming.map(renderRow)}</div>
      )}
      {past.length ? (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowPast((v) => !v)}>
            {showPast ? 'Sembunyikan' : 'Lihat'} kunjungan yang sudah lewat ({past.length})
          </button>
          {showPast ? <div className="vg-list" style={{ marginTop: 10 }}>{past.map(renderRow)}</div> : null}
        </div>
      ) : null}
    </section>
  );
}
