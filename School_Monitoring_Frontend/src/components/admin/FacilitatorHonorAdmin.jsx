import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

/**
 * FacilitatorHonorAdmin
 *  mode="directory" : Daftar fasilitator bersertifikat. Otomatis masuk begitu sertifikatnya
 *                     terbit; tiap orang menampilkan tempat sertifikasi dan masa berlakunya.
 *  mode="honor"     : Honor bulanan dalam bentuk BAP (Berita Acara Pembayaran).
 *                     Alur: tugas selesai terhitung -> Admin setujui -> transfer -> tandai dibayar.
 */

const money = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function shortDate(iso) {
  if (!iso) return '-';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function thisMonth() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7); }
function shiftMonth(period, step) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + step, 1));
  return d.toISOString().slice(0, 7);
}

function Directory({ adminKey }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api.adminFacilitators(adminKey, ctrl.signal).then(setData).catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [adminKey]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="skeleton" style={{ height: 180 }} />;
  const kw = search.trim().toLowerCase();
  const list = data.facilitators.filter((f) => {
    if (kind && !f.certs.some((c) => c.active && c.kind === kind)) return false;
    if (!kw) return true;
    return `${f.name} ${f.code} ${f.city} ${f.certs.map((c) => c.place).join(' ')}`.toLowerCase().includes(kw);
  });
  const s = data.summary;

  return (
    <div className="fh-wrap">
      <section className="fh-head">
        <div>
          <h2>Fasilitator Bersertifikat</h2>
          <p>Guru otomatis masuk ke daftar ini begitu sertifikat pelatihannya terbit. Jadwalkan mereka di menu Plotting Kunjungan.</p>
        </div>
      </section>
      <div className="fh-stats">
        <article><span>Total</span><strong>{s.total}</strong></article>
        <article><span>Sertifikat berlaku</span><strong>{s.active}</strong></article>
        <article><span>Wisata</span><strong>{s.wisata}</strong></article>
        <article><span>School Visit</span><strong>{s.schoolVisit}</strong></article>
      </div>
      <div className="fh-tools">
        <input className="input" type="search" placeholder="Cari nama, kode, kota, atau wisata" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Jenis sertifikat">
          <option value="">Semua sertifikat</option>
          <option value="wisata">Sertifikat wisata</option>
          <option value="school_visit">Sertifikat School Visit</option>
        </select>
      </div>
      {!list.length ? <p className="fh-empty">Belum ada fasilitator yang cocok.</p> : null}
      <ul className="fh-list">
        {list.map((f) => (
          <li key={f.id} className={`fh-person${f.active ? '' : ' is-off'}`}>
            <button type="button" className="fh-person-top" onClick={() => setOpen(open === f.id ? null : f.id)} aria-expanded={open === f.id}>
              <span className="fh-avatar" aria-hidden="true">{(f.name || '?').slice(0, 1).toUpperCase()}</span>
              <span className="fh-person-main">
                <strong>{f.name}</strong>
                <small>{[f.code, f.city].filter(Boolean).join(' · ') || 'Fasilitator'}</small>
              </span>
              <span className="fh-person-side">
                <span className={`chip ${f.active ? 'chip-ok' : 'chip-warn'}`}>{f.active ? 'Siap dijadwalkan' : 'Sertifikat habis'}</span>
                <small>{f.upcoming} jadwal · {f.doneThisMonth} selesai bulan ini</small>
              </span>
            </button>
            <div className="fh-certs">
              {f.certs.map((c) => (
                <div key={c.id} className={`fh-cert${c.active ? '' : ' is-off'}`}>
                  <strong>{c.place}{c.city ? `, ${c.city}` : ''}</strong>
                  <span>{c.program}{c.placement && c.placement !== c.place ? ` · Ditempatkan di ${c.placement}` : ''}</span>
                  <small>
                    {c.number ? `No. ${c.number} · ` : ''}Terbit {shortDate(c.certifiedAt)} · {c.expiresAt ? `${c.active ? 'Berlaku sampai' : 'Habis'} ${shortDate(c.expiresAt)}` : 'Tanpa batas waktu'}
                  </small>
                </div>
              ))}
            </div>
            {open === f.id ? (
              <div className="fh-contact">
                {f.phone ? <a className="btn btn-ghost" href={`https://wa.me/${f.phone.replace(/\D/g, '').replace(/^0/, '62')}`} target="_blank" rel="noreferrer">WhatsApp {f.phone}</a> : null}
                {f.email ? <span>{f.email}</span> : null}
                <span>Total tugas selesai: {f.doneTotal}</span>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RatesCard({ adminKey, rates, onSaved }) {
  const [form, setForm] = useState(rates);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setForm(rates); }, [rates]);
  const field = (k, label) => (
    <label className="field"><span className="label">{label}</span>
      <input className="input" inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value.replace(/\D/g, '') })} />
    </label>
  );
  async function save() {
    setBusy(true); setMsg('');
    try {
      const res = await api.adminFacilitatorHonorRates(adminKey, form);
      setMsg(res.message);
      onSaved();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  return (
    <details className="fh-rates">
      <summary>Tarif honor per tugas</summary>
      <div className="fh-rates-grid">
        {field('ticketLead', 'Wisata, fasilitator utama')}
        {field('ticketTeam', 'Wisata, tim pos')}
        {field('svLead', 'School Visit, utama')}
        {field('svTeam', 'School Visit, tim pos')}
      </div>
      <div className="fh-row-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan...' : 'Simpan tarif'}</button>
        {msg ? <span className="fh-note">{msg}</span> : null}
      </div>
    </details>
  );
}

function Honor({ adminKey }) {
  const [period, setPeriod] = useState(thisMonth());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(null);
  const [adj, setAdj] = useState({});
  const [ref, setRef] = useState({});

  const load = useCallback(async () => {
    try {
      setData(await api.adminFacilitatorHonor(adminKey, period));
      setError('');
    } catch (err) { setError(err.message); }
  }, [adminKey, period]);
  useEffect(() => { load(); }, [load]);

  async function act(row, action, payload) {
    setBusy(`${row.teacherId}-${action}`); setError(''); setNotice('');
    try {
      const res = await api.adminFacilitatorHonorAction(adminKey, row.teacherId, action, { period, ...payload });
      setNotice(res.message);
      await load();
    } catch (err) { setError(err.message); } finally { setBusy(''); }
  }
  async function pdf(row) {
    setBusy(`${row.teacherId}-pdf`); setError('');
    try { await api.adminFacilitatorBapPdf(adminKey, row.teacherId, period); } catch (err) { setError(err.message); } finally { setBusy(''); }
  }

  const t = data ? data.totals : null;
  return (
    <div className="fh-wrap">
      <section className="fh-head">
        <div>
          <h2>Honor Fasilitator (BAP)</h2>
          <p>BAP = <strong>Berita Acara Pembayaran</strong>: surat resmi bahwa honor fasilitator untuk satu bulan sudah disetujui dan dibayarkan. Honor dihitung dari tugas yang kunjungannya sudah selesai.</p>
        </div>
      </section>
      <ol className="fh-steps">
        <li><strong>1. Periksa</strong> rincian tugas tiap fasilitator.</li>
        <li><strong>2. Setujui BAP</strong>, tambahkan bonus atau potongan bila perlu.</li>
        <li><strong>3. Transfer</strong> ke rekening fasilitator, lalu <strong>tandai dibayar</strong>.</li>
      </ol>
      <div className="rp-nav">
        <button type="button" className="btn btn-ghost" onClick={() => setPeriod(shiftMonth(period, -1))} aria-label="Bulan sebelumnya">&larr;<span className="rp-nav-text"> Sebelumnya</span></button>
        <strong className="rp-title">{data ? data.periodLabel : '...'}</strong>
        <button type="button" className="btn btn-ghost" disabled={period >= thisMonth()} onClick={() => setPeriod(shiftMonth(period, 1))} aria-label="Bulan berikutnya"><span className="rp-nav-text">Berikutnya </span>&rarr;</button>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {!data ? <div className="skeleton" style={{ height: 160 }} /> : (
        <>
          <div className="fh-stats">
            <article><span>Fasilitator</span><strong>{t.facilitators}</strong></article>
            <article><span>Tugas selesai</span><strong>{t.tasks}</strong></article>
            <article><span>Total honor</span><strong>{money(t.net)}</strong></article>
            <article><span>Belum dibayar</span><strong>{money(t.unpaid)}</strong></article>
          </div>
          <RatesCard adminKey={adminKey} rates={data.rates} onSaved={load} />
          {!data.rows.length ? <p className="fh-empty">Belum ada tugas fasilitator yang selesai pada {data.periodLabel}.</p> : null}
          <ul className="fh-list">
            {data.rows.map((r) => {
              const isOpen = open === r.teacherId;
              return (
                <li key={r.teacherId} className="fh-person">
                  <button type="button" className="fh-person-top" onClick={() => setOpen(isOpen ? null : r.teacherId)} aria-expanded={isOpen}>
                    <span className="fh-avatar" aria-hidden="true">{r.name.slice(0, 1).toUpperCase()}</span>
                    <span className="fh-person-main">
                      <strong>{r.name}</strong>
                      <small>{r.tasks} tugas · {r.bapNumber}</small>
                    </span>
                    <span className="fh-person-side">
                      <strong className="fh-amount">{money(r.net)}</strong>
                      <span className={`chip ${r.status === 'paid' ? 'chip-ok' : r.status === 'approved' ? 'chip-info' : 'chip-warn'}`}>{r.statusLabel}</span>
                    </span>
                  </button>
                  {isOpen ? (
                    <div className="fh-detail">
                      <ul className="fh-items">
                        {r.items.map((it) => (
                          <li key={it.key}>
                            <span><strong>{shortDate(it.date)}</strong> · {it.kind}: {it.activity}<br /><small>{it.place} · {it.role} · {it.participants} peserta</small></span>
                            <span className="fh-amount">{money(it.amount)}</span>
                          </li>
                        ))}
                      </ul>
                      {r.adjustment ? <p className="fh-note">Penyesuaian: {r.adjustment > 0 ? '+' : '-'} {money(Math.abs(r.adjustment))} ({r.adjustmentNote})</p> : null}
                      <p className="fh-note">Rekening: {r.bank && r.bank.number ? `${r.bank.bank} ${r.bank.number} a.n. ${r.bank.holder}` : 'belum diisi fasilitator (menu Honor & Rekening)'}</p>
                      {r.status === 'draft' ? (
                        <div className="fh-adj">
                          <label className="field"><span className="label">Bonus / potongan (boleh kosong)</span>
                            <input className="input" inputMode="numeric" placeholder="contoh 50000 atau -25000" value={(adj[r.teacherId] || {}).amount || ''}
                              onChange={(e) => setAdj({ ...adj, [r.teacherId]: { ...(adj[r.teacherId] || {}), amount: e.target.value.replace(/[^\d-]/g, '') } })} />
                          </label>
                          <label className="field"><span className="label">Keterangan</span>
                            <input className="input" placeholder="contoh: bonus akhir tahun" value={(adj[r.teacherId] || {}).note || ''}
                              onChange={(e) => setAdj({ ...adj, [r.teacherId]: { ...(adj[r.teacherId] || {}), note: e.target.value } })} />
                          </label>
                        </div>
                      ) : null}
                      {r.status === 'approved' ? (
                        <label className="field"><span className="label">Nomor referensi transfer (boleh kosong)</span>
                          <input className="input" value={ref[r.teacherId] || ''} onChange={(e) => setRef({ ...ref, [r.teacherId]: e.target.value })} />
                        </label>
                      ) : null}
                      <div className="fh-row-actions">
                        {r.status === 'draft' ? (
                          <button type="button" className="btn btn-primary" disabled={busy === `${r.teacherId}-approve`}
                            onClick={() => act(r, 'approve', { adjustment: Number((adj[r.teacherId] || {}).amount) || 0, adjustmentNote: (adj[r.teacherId] || {}).note || '' })}>
                            Setujui BAP
                          </button>
                        ) : null}
                        {r.status === 'approved' ? (
                          <>
                            <button type="button" className="btn btn-primary" disabled={busy === `${r.teacherId}-paid`} onClick={() => act(r, 'paid', { transferRef: ref[r.teacherId] || '' })}>Tandai sudah dibayar</button>
                            <button type="button" className="btn btn-ghost" disabled={busy === `${r.teacherId}-reopen`} onClick={() => { if (window.confirm('Batalkan persetujuan BAP ini dan hitung ulang?')) act(r, 'reopen', {}); }}>Batalkan persetujuan</button>
                          </>
                        ) : null}
                        <button type="button" className="btn btn-ghost" disabled={busy === `${r.teacherId}-pdf`} onClick={() => pdf(r)}>
                          {r.status === 'draft' ? 'Lihat draf PDF' : 'Unduh BAP (PDF)'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

export default function FacilitatorHonorAdmin({ adminKey, mode = 'honor' }) {
  return mode === 'directory' ? <Directory adminKey={adminKey} /> : <Honor adminKey={adminKey} />;
}
