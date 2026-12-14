import React, { useState } from 'react';
import api from '../../api/client.js';
import '../../styles/facilitator.css';

const MODES = [
  { value: 'online', label: 'Online' },
  { value: 'offline', label: 'Offline' },
  { value: 'both', label: 'Keduanya' },
];

/** Harga pelatihan satu program. Kosong = belum diatur. */
function ProgramPrice({ adminKey, venueId, program, onSaved }) {
  const initial = program.feeSet ? String(program.trainingFee ?? '') : '';
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const changed = value !== initial;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api.adminUpdateCourseFee(adminKey, venueId, program.packageId, value === '' ? null : Number(value));
      setMsg({ ok: true, text: 'Tersimpan' });
      if (onSaved) await onSaved();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="ts-row">
      <span className="ts-name">{program.name}</span>
      <span className="ts-input">
        <span aria-hidden="true">Rp</span>
        <input
          className="input"
          type="number"
          min="0"
          step="1000"
          inputMode="numeric"
          placeholder="0"
          aria-label={`Harga pelatihan ${program.name}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </span>
      <button type="button" className="btn btn-primary btn-sm" disabled={busy || !changed} onClick={save}>{busy ? '...' : 'Simpan'}</button>
      {msg ? <small className={msg.ok ? 'ts-ok' : 'ts-err'}>{msg.text}</small> : null}
    </li>
  );
}

/** Harga per program + cara pelatihan + masa berlaku sertifikat (wisata atau School Visit). */
export default function VenueTrainingSettings({ adminKey, course, onChanged }) {
  const [form, setForm] = useState({
    trainingMode: course.trainingMode || 'online',
    trainingLocation: course.trainingLocation || '',
    trainingSchedule: course.trainingSchedule || '',
    certValidMonths: course.certValidMonths ?? 12,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const offline = form.trainingMode !== 'online';
  const programs = course.programs || [];

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.adminUpdateVenueTraining(adminKey, course.venueId, form);
      setNotice('Tersimpan.');
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vm-stack">
      <section className="card">
        <h2 className="card-title">Harga per program</h2>
        {programs.length ? (
          <ul className="ts-list">
            {programs.map((p) => (
              <ProgramPrice key={p.packageId} adminKey={adminKey} venueId={course.venueId} program={p} onSaved={onChanged} />
            ))}
          </ul>
        ) : (
          <p className="card-desc">Belum ada program. Tambahkan program dulu{course.venueId === 'sv' ? ' di School Visit.' : ' di menu Wisata, Program.'}</p>
        )}
      </section>

      <form className="card vm-form" onSubmit={save}>
        <h2 className="card-title">Kelas</h2>
        {error ? <div className="alert alert-error">{error}</div> : null}
        {notice ? <div className="alert alert-ok">{notice}</div> : null}

        <div className="ts-modes" role="radiogroup" aria-label="Cara pelatihan">
          {MODES.map((m) => (
            <label key={m.value} className={`ts-mode ${form.trainingMode === m.value ? 'is-on' : ''}`}>
              <input type="radio" name="trainingMode" value={m.value} checked={form.trainingMode === m.value} onChange={set('trainingMode')} />
              {m.label}
            </label>
          ))}
        </div>

        <div className="vm-form-grid" style={{ marginTop: 10 }}>
          {offline ? (
            <>
              <label className="field">
                <span className="label">Tempat offline</span>
                <input className="input" required maxLength={200} value={form.trainingLocation} onChange={set('trainingLocation')} />
              </label>
              <label className="field">
                <span className="label">Jadwal offline</span>
                <input className="input" maxLength={200} value={form.trainingSchedule} placeholder="Setiap Sabtu 09.00" onChange={set('trainingSchedule')} />
              </label>
            </>
          ) : null}
          <label className="field">
            <span className="label">Sertifikat berlaku (bulan)</span>
            <input className="input" type="number" min="0" max="120" value={form.certValidMonths} onChange={set('certValidMonths')} />
            <small className="ts-hint">0 = seterusnya</small>
          </label>
        </div>

        <div className="vm-form-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </div>
  );
}
