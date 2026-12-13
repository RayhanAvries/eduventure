import React, { useState } from 'react';
import api from '../../api/client.js';

const RELATIONS = ['Ibu', 'Ayah', 'Wali'];
const EMPTY_CHILD = { name: '', birthDate: '', gender: 'L', schoolName: '', className: '' };

/**
 * LinkChildCard - menambahkan anak ke akun orang tua, dua cara:
 *
 *   1. "Punya kode akses": ketik kode -> nama, kelas, dan sekolah muncul ->
 *      "Ya, ini anak saya" -> tertaut. Dipakai untuk anak yang sudah
 *      didaftarkan sekolah, atau oleh ayah/ibu lainnya.
 *   2. "Daftarkan anak": orang tua mengisi data anak sendiri. Eduventure Journey Digital dibuat
 *      dan KODE AKSES orang tua langsung terbit otomatis, untuk dibagikan ke
 *      pasangan atau diberikan ke wali kelas saat anak masuk sekolah.
 *
 * Satu anak = satu Eduventure Journey Digital. Bila nama + tanggal lahir sudah terdaftar, sistem
 * meminta kode akses agar tidak dibuat dua kali.
 */
export default function LinkChildCard({ onLinked, onCancel, title = 'Tambah anak', compact = false }) {
  const [mode, setMode] = useState('code');
  const [code, setCode] = useState('');
  const [relation, setRelation] = useState('Ibu');
  const [preview, setPreview] = useState(null);
  const [child, setChild] = useState(EMPTY_CHILD);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  function switchMode(next) {
    setMode(next);
    setError(null);
    setPreview(null);
  }

  async function check(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const data = await api.parentPreviewChild(code.trim().toLowerCase());
      setPreview(data.child);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function link() {
    setBusy(true);
    setError(null);
    try {
      const data = await api.parentLinkChild(code.trim().toLowerCase(), relation);
      setCode('');
      setPreview(null);
      onLinked(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function register(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api.parentRegisterChild({ ...child, relation });
      setChild(EMPTY_CHILD);
      setCreated(data);
    } catch (err) {
      if (err.code === 'CHILD_ALREADY_EXISTS') {
        setMode('code');
        setError(err.message);
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  // Eduventure Journey Digital baru dibuat: tampilkan kode akses dulu sebelum lanjut.
  if (created) {
    const c = created.child;
    return (
      <section className={`card link-child ${compact ? 'is-compact' : ''}`}>
        <h2 className="card-title">Eduventure Journey Digital {c.firstName} siap</h2>
        <p className="card-desc">
          Bagikan ke orang tua lain dan wali kelas {c.firstName}.
        </p>
        <div className="access-code-box">
          <span>Kode akses</span>
          <strong>{c.accessCode}</strong>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => { if (navigator.clipboard) navigator.clipboard.writeText(c.accessCode).catch(() => null); }}
          >
            Salin kode
          </button>
        </div>
        <div className="child-preview-buttons" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary" onClick={() => { const data = created; setCreated(null); onLinked(data); }}>
            Lanjut ke Eduventure Journey Digital {c.firstName}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={`card link-child ${compact ? 'is-compact' : ''}`}>
      <h2 className="card-title">{title}</h2>
      <div className="seg-toggle" role="tablist" aria-label="Cara menambah anak">
        <button type="button" role="tab" aria-selected={mode === 'code'} className={mode === 'code' ? 'is-on' : ''} onClick={() => switchMode('code')}>
          Punya kode akses
        </button>
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'is-on' : ''} onClick={() => switchMode('new')}>
          Daftarkan anak
        </button>
      </div>
      <p className="card-desc">
        {mode === 'code'
          ? <>Kode dari wali kelas atau ayah/ibu lain (contoh <strong>bakiro</strong>). Nama anak muncul otomatis.</>
          : 'Belum punya kode? Isi data anak, kode dan lembarnya dibuat otomatis.'}
      </p>

      {error ? <div className="alert alert-error" style={{ marginTop: 12 }}>{error}</div> : null}

      {mode === 'new' ? (
        <form className="link-child-register" onSubmit={register}>
          <label className="field">
            <span className="label">Nama lengkap anak</span>
            <input className="input" value={child.name} autoComplete="off" onChange={(e) => setChild({ ...child, name: e.target.value })} />
          </label>
          <div className="field-row">
            <label className="field">
              <span className="label">Tanggal lahir</span>
              <input className="input" type="date" value={child.birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setChild({ ...child, birthDate: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Jenis kelamin</span>
              <select className="select" value={child.gender} onChange={(e) => setChild({ ...child, gender: e.target.value })}>
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span className="label">Sekolah (opsional)</span>
              <input className="input" value={child.schoolName} placeholder="Contoh: SDN 1 Bandung" onChange={(e) => setChild({ ...child, schoolName: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Kelas (opsional)</span>
              <input className="input" value={child.className} placeholder="Contoh: 3A" onChange={(e) => setChild({ ...child, className: e.target.value })} />
            </label>
          </div>
          <div className="field-row">
            <label className="field">
              <span className="label">Saya adalah</span>
              <select className="select" value={relation} onChange={(e) => setRelation(e.target.value)}>
                {RELATIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          </div>
          <div className="child-preview-buttons">
            {onCancel ? <button type="button" className="btn btn-ghost" onClick={onCancel}>Batal</button> : null}
            <button type="submit" className="btn btn-primary" disabled={busy || child.name.trim().length < 2 || !child.birthDate}>
              {busy ? 'Membuat lembar...' : 'Buat Lembar Eduventure & kode akses'}
            </button>
          </div>
        </form>
      ) : !preview ? (
        <form className="link-child-form" onSubmit={check}>
          <input
            className="input auth-code-input"
            placeholder="bakiro"
            value={code}
            autoComplete="off"
            onChange={(e) => setCode(e.target.value.toLowerCase())}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || code.trim().length < 4}>
            {busy ? 'Mencari...' : 'Cari anak'}
          </button>
          {onCancel ? <button type="button" className="btn btn-ghost" onClick={onCancel}>Batal</button> : null}
        </form>
      ) : (
        <div className="child-preview">
          <span className="child-avatar" aria-hidden="true">{preview.firstName[0]}</span>
          <div className="child-preview-text">
            <strong>{preview.name}</strong>
            <span>
              {preview.className ? `Kelas ${preview.className}` : 'Kelas belum diisi'}
              {preview.schoolName ? ` · ${preview.schoolName}` : ''}
            </span>
            {preview.teacherName ? <small>Wali kelas: {preview.teacherName}</small> : null}
            {preview.familyOwned ? <small>Didaftarkan oleh orang tua</small> : null}
          </div>
          <div className="child-preview-actions">
            <label className="field" style={{ margin: 0 }}>
              <span className="label">Saya adalah</span>
              <select className="select" value={relation} onChange={(e) => setRelation(e.target.value)}>
                {RELATIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <div className="child-preview-buttons">
              <button type="button" className="btn btn-ghost" onClick={() => setPreview(null)}>Bukan, ganti kode</button>
              <button type="button" className="btn btn-primary" onClick={link} disabled={busy}>
                {busy ? 'Menautkan...' : 'Ya, ini anak saya'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
