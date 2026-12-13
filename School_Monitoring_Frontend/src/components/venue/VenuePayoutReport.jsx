import React, { useCallback, useEffect, useState } from 'react';
import { moneyIdr } from '../../utils/proof.js';
import { formatDate, monthStartIso, todayIso } from '../../utils/venue.js';

/**
 * Laporan uang tiket & setoran ke pengelola wisata.
 *
 * Semua pembayaran tiket masuk ke rekening Kidversa. Tempat wisata melihat
 * laporan ini (hanya baca). Admin Kidversa memakai komponen yang sama dengan
 * `admin` untuk mengatur bagi hasil, rekening, dan mencatat setoran.
 *
 * Props:
 *   load(from, to) -> Promise<summary>
 *   admin?: { saveSettings(payload), createPayout(payload), deletePayout(id) } -> Promise
 *   notify?(message, kind)
 */
export default function VenuePayoutReport({ load, admin = null, notify }) {
  const [from, setFrom] = useState(monthStartIso());
  const [to, setTo] = useState(todayIso());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [settings, setSettings] = useState(null);
  const [payout, setPayout] = useState({ amount: '', transferDate: todayIso(), reference: '', note: '' });
  const [showTickets, setShowTickets] = useState(false);

  const refresh = useCallback(async (start = from, end = to) => {
    setError('');
    try {
      const res = await load(start, end);
      setData(res);
      setSettings(res.settings);
    } catch (err) {
      setError(err.message);
    }
  }, [load, from, to]);

  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (msg, kind = 'success') => { if (notify) notify(msg, kind); };

  async function saveSettings(event) {
    event.preventDefault();
    setBusy('settings');
    try {
      await admin.saveSettings(settings);
      say('Pengaturan setoran disimpan.');
      await refresh();
    } catch (err) {
      say(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function addPayout(event) {
    event.preventDefault();
    setBusy('payout');
    try {
      await admin.createPayout({ ...payout, periodFrom: from, periodTo: to });
      say('Setoran dicatat.');
      setPayout({ amount: '', transferDate: todayIso(), reference: '', note: '' });
      await refresh();
    } catch (err) {
      say(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function removePayout(id) {
    if (!window.confirm('Hapus catatan setoran ini?')) return;
    setBusy(`del-${id}`);
    try {
      await admin.deletePayout(id);
      say('Setoran dihapus.');
      await refresh();
    } catch (err) {
      say(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  if (error && !data) return <section className="card"><div className="alert alert-error">{error}</div></section>;
  if (!data) {
    return (
      <section className="card">
        <div className="skeleton" style={{ width: '40%', height: 16 }} />
        <div className="skeleton" />
      </section>
    );
  }

  const t = data.totals;
  const p = data.period;
  const s = data.settings;

  return (
    <div className="vm-stack po">
      <section className="card po-hero">
        <p className="po-kicker">{admin ? data.venue.name : 'Uang tiket Anda'}</p>
        <div className="po-big">
          <span>Belum disetor</span>
          <strong>{moneyIdr(t.balance)}</strong>
        </div>
        <dl className="po-grid">
          <div><dt>Bagian wisata</dt><dd>{moneyIdr(t.venueShareAll)}</dd></div>
          <div><dt>Sudah disetor</dt><dd>{moneyIdr(t.paidOutAll)}</dd></div>
          <div><dt>Tiket lunas</dt><dd>{t.ticketsAll}</dd></div>
          <div><dt>Bagi hasil</dt><dd>{s.sharePct}%</dd></div>
        </dl>
        <p className="po-note">
          Semua pembayaran tiket masuk ke rekening Kidversa. Bagian wisata disetor Admin Kidversa ke
          {s.accountNumber ? ` ${s.bankName} ${s.accountNumber} a.n. ${s.accountHolder}.` : ' rekening wisata (belum diisi).'}
        </p>
      </section>

      {admin && settings ? (
        <section className="card">
          <h2 className="card-title">Bagi hasil & rekening wisata</h2>
          <form className="po-form" onSubmit={saveSettings}>
            <label className="field">
              <span className="label">Bagian wisata (%)</span>
              <input className="input" type="number" min="0" max="100" inputMode="numeric" value={settings.sharePct}
                onChange={(e) => setSettings({ ...settings, sharePct: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Bank</span>
              <input className="input" value={settings.bankName} placeholder="Contoh: BCA"
                onChange={(e) => setSettings({ ...settings, bankName: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Nomor rekening</span>
              <input className="input" inputMode="numeric" value={settings.accountNumber}
                onChange={(e) => setSettings({ ...settings, accountNumber: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Atas nama</span>
              <input className="input" value={settings.accountHolder}
                onChange={(e) => setSettings({ ...settings, accountHolder: e.target.value })} />
            </label>
            <button type="submit" className="btn btn-ghost" disabled={busy === 'settings'}>
              {busy === 'settings' ? 'Menyimpan...' : 'Simpan'}
            </button>
          </form>
        </section>
      ) : null}

      <section className="card">
        <h2 className="card-title">Periode</h2>
        <form className="po-range" onSubmit={(e) => { e.preventDefault(); refresh(from, to); }}>
          <label className="field"><span className="label">Dari</span><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field"><span className="label">Sampai</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="submit" className="btn btn-ghost">Tampilkan</button>
        </form>
        <dl className="po-grid">
          <div><dt>Tiket lunas</dt><dd>{p.tickets}</dd></div>
          <div><dt>Peserta</dt><dd>{p.participants}</dd></div>
          <div><dt>Uang tiket</dt><dd>{moneyIdr(p.gross)}</dd></div>
          <div><dt>Bagian wisata</dt><dd>{moneyIdr(p.venueShare)}</dd></div>
          <div><dt>Disetor periode ini</dt><dd>{moneyIdr(p.paidOut)}</dd></div>
        </dl>
        {data.tickets.length ? (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowTickets((v) => !v)}>
              {showTickets ? 'Sembunyikan rincian tiket' : `Lihat rincian ${data.tickets.length} tiket`}
            </button>
            {showTickets ? (
              <ul className="po-list">
                {data.tickets.map((tk) => (
                  <li key={tk.id}>
                    <div>
                      <strong>{tk.buyerName || tk.title}</strong>
                      <small>{formatDate(tk.visitDate)} · {tk.participants} peserta · {tk.code}</small>
                    </div>
                    <span>{moneyIdr(tk.venueShare)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : <p className="po-empty">Belum ada tiket lunas pada periode ini.</p>}
      </section>

      {admin ? (
        <section className="card">
          <h2 className="card-title">Catat setoran</h2>
          <p className="card-desc">Isi setelah Anda mentransfer bagian wisata. Periode mengikuti pilihan di atas.</p>
          <form className="po-form" onSubmit={addPayout}>
            <label className="field">
              <span className="label">Jumlah (Rp)</span>
              <input className="input" inputMode="numeric" required value={payout.amount}
                placeholder={String(Math.max(0, t.balance))}
                onChange={(e) => setPayout({ ...payout, amount: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Tanggal transfer</span>
              <input className="input" type="date" required value={payout.transferDate}
                onChange={(e) => setPayout({ ...payout, transferDate: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">No. referensi (opsional)</span>
              <input className="input" value={payout.reference}
                onChange={(e) => setPayout({ ...payout, reference: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Catatan (opsional)</span>
              <input className="input" value={payout.note}
                onChange={(e) => setPayout({ ...payout, note: e.target.value })} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy === 'payout'}>
              {busy === 'payout' ? 'Menyimpan...' : 'Simpan setoran'}
            </button>
          </form>
        </section>
      ) : null}

      <section className="card">
        <h2 className="card-title">Riwayat setoran</h2>
        {data.payouts.length ? (
          <ul className="po-list">
            {data.payouts.map((po) => (
              <li key={po.id}>
                <div>
                  <strong>{moneyIdr(po.amount)}</strong>
                  <small>
                    Ditransfer {formatDate(po.transferDate)}
                    {po.periodFrom ? ` · periode ${formatDate(po.periodFrom)} - ${formatDate(po.periodTo)}` : ''}
                    {po.reference ? ` · Ref ${po.reference}` : ''}
                  </small>
                  {po.note ? <small>{po.note}</small> : null}
                </div>
                {admin ? (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === `del-${po.id}`} onClick={() => removePayout(po.id)}>Hapus</button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <p className="po-empty">Belum ada setoran pada periode ini.</p>}
      </section>
    </div>
  );
}
