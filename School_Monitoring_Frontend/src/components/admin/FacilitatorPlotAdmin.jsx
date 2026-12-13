import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';

/**
 * FacilitatorPlotAdmin - papan plotting fasilitator untuk Admin.
 *
 * Satu layar, tiga pertanyaan: kunjungan mana yang belum punya fasilitator,
 * siapa yang paling cocok, dan apakah sudah dikonfirmasi. Penugasan membuat
 * panggilan di beranda fasilitator; fasilitator konfirmasi "Bisa hadir".
 */

const STATE_META = {
  kosong: { label: 'Belum ada fasilitator', cls: 'is-empty' },
  menunggu: { label: 'Menunggu konfirmasi', cls: 'is-wait' },
  siap: { label: 'Siap', cls: 'is-ready' },
};

const STATUS_LABEL = { pending: 'Menunggu', hadir: 'Siap hadir', tidak_hadir: 'Berhalangan' };
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function dayTitle(iso, today) {
  if (!iso) return 'Tanpa tanggal';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const base = `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const diff = Math.round((d - new Date(`${today}T00:00:00`)) / 86400000);
  if (diff === 0) return `Hari ini · ${base}`;
  if (diff === 1) return `Besok · ${base}`;
  return base;
}

function candidateLabel(c) {
  const bits = [c.name];
  if (c.limit) bits.push(c.limit.toLowerCase());
  else if (!c.fits) bits.push('sertifikat wisata lain');
  if (c.busy) bits.push('bentrok jadwal');
  if (c.declined) bits.push('pernah menolak');
  bits.push(`${c.load} tugas`);
  return bits.join(' · ');
}

function best(job) {
  return job.candidates.find((c) => c.fits && !c.busy && !c.declined) || null;
}

export default function FacilitatorPlotAdmin({ adminKey, venueId = null, onChanged = null }) {
  // venueId: dipakai halaman "Pelatihan per Wisata" agar hanya kunjungan wisata itu yang tampil.
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('kosong');
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState({});
  const [teamOpen, setTeamOpen] = useState({});
  const [showRoster, setShowRoster] = useState(false);
  const [waLink, setWaLink] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api.adminFacilitatorPlot(adminKey);
      setBoard(data);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  function flash(message) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  }

  async function run(key, fn, okText) {
    setBusy(key);
    setError('');
    try {
      const res = await fn();
      setBoard(res);
      flash(res.message || okText);
      setWaLink(res.wa && !res.wa.sent && res.wa.link ? res.wa.link : null);
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const assign = (job, teacherId, role) => run(
    `${job.key}-${role}-${teacherId}`,
    () => api.adminFacilitatorAssign(adminKey, { sourceType: job.sourceType, sourceId: job.sourceId, teacherId, role }),
    'Penugasan tersimpan.',
  );

  const unassign = (job, person, label) => {
    if (!window.confirm(`Cabut ${person.name} dari ${label}?`)) return;
    run(
      `${job.key}-un-${person.id}`,
      () => api.adminFacilitatorUnassign(adminKey, { sourceType: job.sourceType, sourceId: job.sourceId, teacherId: person.id }),
      'Penugasan dicabut.',
    );
  };

  const allJobs = (board && board.jobs) || [];
  const jobs = venueId ? allJobs.filter((j) => Number(j.venueId) === Number(venueId)) : allJobs;
  const summary = venueId
    ? {
      total: jobs.length,
      kosong: jobs.filter((j) => j.state === 'kosong').length,
      menunggu: jobs.filter((j) => j.state === 'menunggu').length,
      siap: jobs.filter((j) => j.state === 'siap').length,
    }
    : ((board && board.summary) || { total: 0, kosong: 0, menunggu: 0, siap: 0 });

  const shown = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return jobs.filter((j) => {
      if (filter !== 'semua' && j.state !== filter) return false;
      if (kind && j.sourceType !== kind) return false;
      if (!kw) return true;
      return `${j.title} ${j.locationName} ${j.groupName} ${(j.lead && j.lead.name) || ''}`.toLowerCase().includes(kw);
    });
  }, [jobs, filter, kind, search]);

  const days = useMemo(() => {
    const map = new Map();
    shown.forEach((j) => {
      if (!map.has(j.date)) map.set(j.date, []);
      map.get(j.date).push(j);
    });
    return [...map.entries()];
  }, [shown]);

  const tiles = [
    { key: 'kosong', label: 'Belum ada fasilitator', value: summary.kosong, tone: 'is-warn' },
    { key: 'menunggu', label: 'Menunggu konfirmasi', value: summary.menunggu, tone: '' },
    { key: 'siap', label: 'Siap', value: summary.siap, tone: 'is-ok' },
    { key: 'semua', label: 'Semua kunjungan', value: summary.total, tone: '' },
  ];

  function renderJob(job) {
    const meta = STATE_META[job.state];
    const top = best(job);
    const chosen = pick[job.key] || '';
    const isBusy = (suffix) => busy.startsWith(`${job.key}-${suffix}`);
    return (
      <article className={`pl-job ${meta.cls}`} key={job.key}>
        <div className="pl-job-top">
          <div className="pl-job-time">{job.time || '-'}</div>
          <div className="pl-job-main">
            <div className="pl-tags">
              <span className="chip">{job.kind}</span>
              <span className={`chip pl-state ${meta.cls}`}>{meta.label}</span>
            </div>
            <h3>{job.title}</h3>
            <p>{[job.locationName, `${job.participants} peserta`].filter(Boolean).join(' · ')}</p>
            {job.groupName && job.groupName !== job.locationName ? <p className="pl-sub">Pemesan: {job.groupName}</p> : null}
          </div>
        </div>

        <div className="pl-lead">
          <span className="pl-label">Fasilitator utama</span>
          {job.lead ? (
            <div className="pl-person">
              <span className="pl-avatar">{job.lead.name.slice(0, 1).toUpperCase()}</span>
              <div className="pl-person-text">
                <strong>{job.lead.name}</strong>
                <small>{STATUS_LABEL[job.lead.status] || job.lead.status}{job.assignMode === 'auto' ? ' · otomatis' : job.assignMode === 'admin' ? ' · oleh Admin' : job.assignMode === 'self' ? ' · diambil sendiri' : ''}</small>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => unassign(job, job.lead, 'tugas utama')}>Cabut</button>
            </div>
          ) : (
            <div className="pl-assign">
              {top ? (
                <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => assign(job, top.id, 'lead')}>
                  {isBusy('lead') ? 'Menyimpan...' : `Tugaskan ${top.name}`}
                </button>
              ) : <span className="pl-warn">Tidak ada kandidat yang cocok dan bebas.</span>}
              {job.candidates.length ? (
                <div className="pl-pick">
                  <select className="select" value={chosen} aria-label="Pilih fasilitator" onChange={(e) => setPick({ ...pick, [job.key]: e.target.value })}>
                    <option value="">{top ? 'Pilih yang lain' : 'Pilih fasilitator'}</option>
                    {job.candidates.map((c) => <option key={c.id} value={c.id}>{candidateLabel(c)}</option>)}
                  </select>
                  <button type="button" className="btn btn-ghost" disabled={!chosen || Boolean(busy)} onClick={() => assign(job, Number(chosen), 'lead')}>Tugaskan</button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {job.lead ? (
          <div className="pl-team">
            <span className="pl-label">Tim pos</span>
            {job.team.length ? (
              <ul>
                {job.team.map((m) => (
                  <li key={m.id}>
                    <span className="pl-avatar is-small">{m.name.slice(0, 1).toUpperCase()}</span>
                    <span>{m.name}<small> · {STATUS_LABEL[m.status] || m.status}</small></span>
                    <button type="button" className="pl-x" aria-label={`Cabut ${m.name}`} disabled={Boolean(busy)} onClick={() => unassign(job, m, 'tim pos')}>x</button>
                  </li>
                ))}
              </ul>
            ) : null}
            {teamOpen[job.key] ? (
              <div className="pl-pick">
                <select className="select" value={chosen} aria-label="Pilih anggota tim" onChange={(e) => setPick({ ...pick, [job.key]: e.target.value })}>
                  <option value="">Pilih anggota tim</option>
                  {job.candidates.map((c) => <option key={c.id} value={c.id}>{candidateLabel(c)}</option>)}
                </select>
                <button type="button" className="btn btn-primary" disabled={!chosen || Boolean(busy)} onClick={() => { assign(job, Number(chosen), 'team'); setTeamOpen({ ...teamOpen, [job.key]: false }); }}>Tambah</button>
              </div>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled={!job.candidates.length} onClick={() => setTeamOpen({ ...teamOpen, [job.key]: true })}>+ Tambah tim pos</button>
            )}
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <div className="vm-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">{venueId ? 'Plotting jadwal wisata ini' : 'Plotting fasilitator'}</h2>
            <p className="card-desc">Tugaskan fasilitator ke kunjungan lunas. Mereka dapat panggilan, lalu konfirmasi.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Muat ulang</button>
        </div>

        <ol className="pl-steps" aria-label="Alur penugasan">
          <li><b>1</b> Pilih kunjungan</li>
          <li><b>2</b> Tugaskan fasilitator</li>
          <li><b>3</b> Fasilitator konfirmasi</li>
          <li><b>4</b> Masuk jadwal mereka</li>
        </ol>

        <div className="pl-tiles">
          {tiles.map((t) => (
            <button key={t.key} type="button" className={`pl-tile ${t.tone} ${filter === t.key ? 'is-active' : ''}`} onClick={() => setFilter(t.key)}>
              <strong>{t.value}</strong>
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="toolbar" style={{ marginTop: 12 }}>
          <input className="input grow" placeholder="Cari kunjungan atau fasilitator" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!venueId ? (
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Jenis kunjungan">
              <option value="">Wisata &amp; School Visit</option>
              <option value="ticket_visit">Wisata</option>
              <option value="school_visit">School Visit</option>
            </select>
          ) : null}
        </div>
      </section>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}
      {waLink ? (
        <div className="alert alert-info fh-wa">
          <span>WhatsApp otomatis belum aktif. Kirim data kunjungan ke fasilitator dengan satu tombol:</span>
          <a className="btn btn-primary" href={waLink} target="_blank" rel="noreferrer" onClick={() => setWaLink(null)}>Kirim WhatsApp</a>
        </div>
      ) : null}
      {!board && !error ? <section className="card"><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></section> : null}

      {board && days.length === 0 ? (
        <section className="card">
          <div className="empty">
            {filter === 'kosong' ? 'Semua kunjungan sudah punya fasilitator.' : 'Tidak ada kunjungan pada filter ini.'}
          </div>
        </section>
      ) : null}

      {days.map(([date, items]) => (
        <section className="pl-day" key={date}>
          <h3 className="pl-day-title">{dayTitle(date, board.today)} <span className="chip chip-muted">{items.length}</span></h3>
          <div className="pl-list">{items.map(renderJob)}</div>
        </section>
      ))}

      {board ? (
        <section className="card">
          <button type="button" className="pl-roster-toggle" onClick={() => setShowRoster(!showRoster)} aria-expanded={showRoster}>
            <strong>Beban fasilitator ({board.roster.length})</strong>
            <span>{showRoster ? '-' : '+'}</span>
          </button>
          {showRoster ? (
            board.roster.length === 0 ? <div className="empty">Belum ada fasilitator bersertifikat.</div> : (
              <ul className="pl-roster">
                {board.roster.map((r) => (
                  <li key={r.id}>
                    <span className="pl-avatar is-small">{r.name.slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong>{r.name}</strong>
                      <small>{r.load ? `${r.load} tugas · ${r.dates.join(', ')}` : 'Belum ada tugas'}</small>
                    </div>
                    <span className={`chip ${r.load ? '' : 'chip-ok'}`}>{r.load ? 'Terisi' : 'Bebas'}</span>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
