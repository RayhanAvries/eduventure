import React, { useState } from 'react';
import api from '../../api/client.js';
import '../../styles/facilitator.css';

const MODES = [
  { value: 'online', label: 'Online', hint: 'Materi dan soal dikerjakan di website' },
  { value: 'offline', label: 'Offline', hint: 'Datang langsung ke tempat pelatihan' },
  { value: 'both', label: 'Online & offline', hint: 'Fasilitator memilih sendiri' },
];

/** Pengaturan pelatihan satu wisata: biaya, cara belajar, tempat, dan masa berlaku sertifikat. */
export default function VenueTrainingSettings({ adminKey, course, onChanged }) {
  const [form, setForm] = useState({
    trainingFee: course.trainingFee ?? '',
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

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api.adminUpdateVenueTraining(adminKey, course.venueId, form);
      setNotice(res.message);
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card vm-form" onSubmit={save}>
      <h2 className="card-title">Biaya, kelas, dan masa berlaku</h2>
      <p className="card-desc">Berlaku untuk semua program di {course.venueName}.</p>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}

      <div className="vm-form-grid" style={{ marginTop: 12 }}>
        <label className="field">
          <span className="label">Biaya pelatihan (Rp)</span>
          <input className="input" type="number" min="0" step="1000" value={form.trainingFee} onChange={set('trainingFee')} />
        </label>
        <label className="field">
          <span className="label">Sertifikat berlaku (bulan, 0 = tanpa batas)</span>
          <input className="input" type="number" min="0" max="120" value={form.certValidMonths} onChange={set('certValidMonths')} />
        </label>
      </div>

      <div className="field" style={{ marginTop: 10 }}>
        <span className="label">Cara pelatihan</span>
        <div className="tr-modes">
          {MODES.map((m) => (
            <label key={m.value} className={`tr-mode ${form.trainingMode === m.value ? 'is-on' : ''}`}>
              <input type="radio" name="trainingMode" value={m.value} checked={form.trainingMode === m.value} onChange={set('trainingMode')} />
              <span><strong>{m.label}</strong><small>{m.hint}</small></span>
            </label>
          ))}
        </div>
      </div>

      {offline ? (
        <div className="vm-form-grid" style={{ marginTop: 10 }}>
          <label className="field">
            <span className="label">Tempat pelatihan offline *</span>
            <input className="input" required maxLength={200} value={form.trainingLocation} placeholder="Misal: Aula BPBD, Jl. ..." onChange={set('trainingLocation')} />
          </label>
          <label className="field">
            <span className="label">Jadwal</span>
            <input className="input" maxLength={200} value={form.trainingSchedule} placeholder="Misal: Setiap Sabtu 09.00" onChange={set('trainingSchedule')} />
          </label>
        </div>
      ) : null}

      <div className="vm-form-actions" style={{ marginTop: 12 }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan pengaturan'}</button>
      </div>
    </form>
  );
}
