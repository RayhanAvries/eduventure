import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import '../../styles/facilitator.css';

/**
 * FacilitatorCodesAdmin - Kode untuk peserta pelatihan offline.
 * Fasilitator memasukkan kode di kelas online: bila wisata punya materi/soal,
 * dikerjakan dulu; setelah tuntas sertifikat terbit sendiri dan fasilitator
 * langsung ditempatkan di wisata itu, tanpa persetujuan Admin.
 */

const EMPTY = { label: '', code: '', scope: '', maxUses: 1, expiresAt: '' };

const STATE_LABEL = {
  active: { label: 'Aktif', cls: 'chip-ok' },
  inactive: { label: 'Nonaktif', cls: 'chip-muted' },
  expired: { label: 'Kedaluwarsa', cls: 'chip-warn' },
  used_up: { label: 'Kuota habis', cls: 'chip-warn' },
};

/** scope: null = semua kode; 'sv' = School Visit; angka = satu wisata (dipakai halaman Pelatihan per Wisata). */
export default function FacilitatorCodesAdmin({ adminKey, scope = null, title = 'Kode Pelatihan Offline' }) {
  const fixed = scope !== null && scope !== undefined ? String(scope) : null;
  const empty = { ...EMPTY, scope: fixed || '' };
  const [allCodes, setCodes] = useState([]);
  const codes = fixed
    ? allCodes.filter((c) => (fixed === 'sv' ? c.courseType === 'school_visit' : Number(c.venueId) === Number(fixed)))
    : allCodes;
  const [courses, setCourses] = useState([]);
  const [svCourse, setSvCourse] = useState(null);
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');

  const load = useCallback(async (signal) => {
    setLoading(true);
    try {
      const res = await api.adminFacilitatorCodes(adminKey, signal);
      setCodes(res.codes || []);
      setCourses(res.courses || []);
      setSvCourse(res.svCourse || null);
      setError('');
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const scopeOptions = useMemo(() => {
    const list = [{ value: '', label: 'Semua pelatihan' }, { value: 'sv', label: 'School Visit' }];
    for (const v of courses) list.push({ value: String(v.venueId), label: v.venueName });
    return list;
  }, [courses]);
  const chosen = form.scope === 'sv' && svCourse
    ? { ...svCourse, venueName: 'School Visit' }
    : courses.find((v) => String(v.venueId) === String(form.scope));

  async function run(key, fn) {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const res = await fn();
      if (res && res.codes) setCodes(res.codes);
      if (res && res.message) setNotice(res.message);
      return res;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy('');
    }
  }

  async function create(event) {
    event.preventDefault();
    const res = await run('create', () => api.adminCreateFacilitatorCode(adminKey, {
      label: form.label,
      code: form.code,
      venueId: form.scope === 'sv' ? null : (form.scope || null),
      courseType: form.scope === 'sv' ? 'school_visit' : null,
      maxUses: Number(form.maxUses) || 0,
      expiresAt: form.expiresAt || null,
    }));
    if (res && res.code) {
      setForm(empty);
      copy(res.code.code);
    }
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(''), 2500);
    } catch (err) { /* salin manual */ }
  }

  const toggle = (c) => run(`t-${c.id}`, () => api.adminUpdateFacilitatorCode(adminKey, c.id, { status: c.status === 'active' ? 'inactive' : 'active' }));
  const remove = (c) => {
    if (!window.confirm(c.usedCount ? `Kode ${c.code} sudah dipakai, jadi akan dinonaktifkan. Lanjut?` : `Hapus kode ${c.code}?`)) return null;
    return run(`d-${c.id}`, () => api.adminDeleteFacilitatorCode(adminKey, c.id));
  };

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{title}</h2>
          <p className="card-desc">Bagikan ke peserta pelatihan offline{fixed ? ' wisata ini' : ''}. Materi tetap dikerjakan, tanpa bayar.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => load()} disabled={loading}>Muat ulang</button>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}

      <form className="vm-form" onSubmit={create} style={{ marginBottom: 18 }}>
        <div className="vm-form-grid">
          <label className="field">
            <span className="label">Keterangan</span>
            <input className="input" value={form.label} maxLength={80} placeholder="Misal: Relawan BPBD 2026" onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
          </label>
          <label className="field">
            <span className="label">Kode (kosongkan agar dibuat otomatis)</span>
            <input className="input" value={form.code} maxLength={40} placeholder="KV-XXXX-XXXX" style={{ textTransform: 'uppercase' }} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
          </label>
          {fixed ? null : <label className="field">
            <span className="label">Berlaku untuk</span>
            <select className="input" value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))}>
              {scopeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>}
          <label className="field">
            <span className="label">Kuota pemakaian (0 = tanpa batas)</span>
            <input className="input" type="number" min={0} max={10000} value={form.maxUses} onChange={(e) => setForm((f) => ({ ...f, maxUses: e.target.value }))} />
          </label>
          <label className="field">
            <span className="label">Berlaku sampai (opsional)</span>
            <input className="input" type="date" value={form.expiresAt} onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))} />
          </label>
        </div>
        {chosen ? (
          <div className="alert alert-info" style={{ marginTop: 10 }}>
            {chosen.moduleCount
              ? `Penerima kode mengerjakan ${chosen.moduleCount} materi dan ${chosen.quizCount} soal ${chosen.venueName} sebelum sertifikat terbit.`
              : `${chosen.venueName} belum punya materi, jadi sertifikat langsung terbit saat kode dimasukkan.`}
            {fixed ? '' : ' Materi dan soal diatur di menu Pelatihan per wisata.'}
          </div>
        ) : null}
        <div className="vm-form-actions" style={{ marginTop: 12 }}>
          <button type="submit" className="btn btn-primary" disabled={busy === 'create'}>{busy === 'create' ? 'Membuat...' : 'Buat kode'}</button>
        </div>
      </form>

      {loading && !codes.length ? <div className="skeleton" /> : null}
      {!loading && !codes.length ? <div className="fx-empty"><strong>Belum ada kode</strong>{fixed ? 'Buat kode pertama untuk wisata ini di atas.' : 'Buat kode pertama di atas.'}</div> : null}

      {codes.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Kode</th>
                {fixed ? null : <th>Berlaku untuk</th>}
                <th>Pemakaian</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((c) => {
                const st = STATE_LABEL[c.state] || STATE_LABEL.active;
                return (
                  <tr key={c.id}>
                    <td>
                      <strong style={{ fontFamily: 'ui-monospace, Menlo, monospace', letterSpacing: '0.05em' }}>{c.code}</strong>
                      {c.label ? <div className="muted" style={{ fontSize: 12 }}>{c.label}</div> : null}
                    </td>
                    {fixed ? null : <td style={{ fontSize: 13 }}>{c.scopeLabel}</td>}
                    <td style={{ fontSize: 13 }}>
                      {c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ' (tanpa batas)'}
                      {c.expiresAt ? <div className="muted" style={{ fontSize: 12 }}>s.d. {c.expiresAt}</div> : null}
                      {c.uses && c.uses.length ? (
                        <div className="muted" style={{ fontSize: 12 }}>{c.uses.slice(0, 3).map((u) => u.teacherName).join(', ')}{c.uses.length > 3 ? ', ...' : ''}</div>
                      ) : null}
                    </td>
                    <td><span className={`chip ${st.cls}`}>{st.label}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => copy(c.code)}>{copied === c.code ? 'Tersalin' : 'Salin'}</button>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busy === `t-${c.id}`} onClick={() => toggle(c)}>
                          {c.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" disabled={busy === `d-${c.id}`} onClick={() => remove(c)}>Hapus</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
