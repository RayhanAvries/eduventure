import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

/** Batas fasilitator: jeda, program yang boleh, dan jumlah tugas per bulan. */
export default function FacilitatorLimitsAdmin({ adminKey }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.adminFacilitatorLimits(adminKey);
      setList(data.facilitators || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [adminKey]);

  useEffect(() => { load(); }, [load]);

  async function save(person, payload) {
    setBusy(person.id);
    try {
      const data = await api.adminSaveFacilitatorLimit(adminKey, person.id, payload);
      setList(data.facilitators || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(0);
    }
  }

  const toggleProgram = (person, program) => {
    const blocked = person.programs.filter((p) => !p.allowed).map((p) => p.key);
    save(person, { blocked: program.allowed ? [...blocked, program.key] : blocked.filter((k) => k !== program.key) });
  };

  const shown = (list || []).filter((p) => `${p.name} ${p.code}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Batas fasilitator</h2>
          <p className="card-desc">Berlaku untuk tugas baru. Tugas yang sudah dipegang dicabut lewat Plotting.</p>
        </div>
        <input className="input fl-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama" aria-label="Cari fasilitator" />
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {!list && !error ? <div className="vm-empty">Memuat...</div> : null}
      {list && !shown.length ? <div className="vm-empty">Belum ada fasilitator.</div> : null}
      <div className="fl-list">
        {shown.map((person) => (
          <article key={person.id} className={`fl-item ${person.paused ? 'is-paused' : ''}`}>
            <div className="fl-head">
              <div>
                <strong>{person.name}</strong>
                <small>{person.code} · {person.usedThisMonth} tugas bulan ini</small>
              </div>
              <button type="button" className={`btn btn-sm ${person.paused ? 'btn-ghost' : 'btn-primary'}`} disabled={busy === person.id} aria-pressed={!person.paused} onClick={() => save(person, { paused: !person.paused })}>
                {person.paused ? 'Dijeda' : 'Aktif'}
              </button>
            </div>
            <div className="fl-programs">
              {person.programs.map((program) => (
                <button key={program.key} type="button" className={`fl-chip ${program.allowed ? 'is-on' : ''}`} disabled={busy === person.id} aria-pressed={program.allowed} onClick={() => toggleProgram(person, program)}>
                  {program.name}
                </button>
              ))}
            </div>
            <label className="fl-max">
              <span>Maksimal tugas per bulan</span>
              <select className="select" value={person.maxPerMonth || ''} disabled={busy === person.id} onChange={(e) => save(person, { maxPerMonth: e.target.value })}>
                <option value="">Tanpa batas</option>
                {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, person.maxPerMonth].filter(Boolean))].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </article>
        ))}
      </div>
    </section>
  );
}
