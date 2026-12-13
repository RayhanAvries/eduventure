import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import SignatureField from '../common/SignatureField.jsx';

/**
 * LetterSignerCard - penanda tangan pemohon pada Surat Kunjungan.
 * Sekolah yang terhubung dengan akun Kepala Sekolah: otomatis ditandatangani
 * Kepala Sekolah (tidak bisa diganti). Selain itu pemesan mengisi sendiri.
 * NIP opsional. Tanda tangan bisa digambar langsung atau diunggah (PNG/JPG).
 */
export default function LetterSignerCard({ code, onChange, locked = false }) {
  const [signer, setSigner] = useState(null);
  const [form, setForm] = useState({ name: '', role: '', nip: '' });
  const [sig, setSig] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState(null);

  function apply(s) {
    setSigner(s);
    if (onChange) onChange(Boolean(s && s.name && s.signature));
    setForm({ name: s.name || '', role: s.role || s.defaultRole || '', nip: s.nip || '' });
    setSig(s.signature || null);
  }

  useEffect(() => {
    let alive = true;
    api.ticketLetterSigner(code)
      .then((d) => { if (alive) apply(d.signer); })
      .catch((err) => { if (alive) setStatus({ tone: 'error', text: err.message }); });
    return () => { alive = false; };
  }, [code]);

  async function save(e) {
    e.preventDefault();
    setBusy('save');
    setStatus(null);
    try {
      const d = await api.saveTicketLetterSigner(code, { name: form.name, role: form.role, nip: form.nip, signature: sig || '' });
      apply(d.signer);
      setOpen(false);
      setStatus({ tone: 'ok', text: d.message || 'Penanda tangan surat tersimpan.' });
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    if (!window.confirm('Hapus penanda tangan surat ini? Nama, jabatan, NIP, dan tanda tangannya akan dikosongkan.')) return;
    setBusy('delete');
    setStatus(null);
    try {
      const d = await api.deleteTicketLetterSigner(code);
      apply(d.signer);
      setOpen(false);
      setStatus({ tone: 'ok', text: d.message || 'Penanda tangan surat dihapus.' });
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  if (!signer) {
    return status ? <section className="card"><div className="alert alert-error">{status.text}</div></section> : null;
  }

  const isSchool = signer.type === 'school';
  const own = signer.source === 'ticket';
  const filled = Boolean(signer.name || signer.signature);
  const byHead = Boolean(signer.locked);

  return (
    <section className="card ls-card">
      <div className="tk-card-head">
        <div>
          <h2 className="card-title">Penanda tangan surat</h2>
          <p className="card-desc">
            {byHead
              ? 'Ditandatangani Kepala Sekolah yang terhubung dengan sekolah Anda.'
              : `Ditandatangani ${isSchool ? 'Kepala Sekolah' : 'Ketua Rombongan'}. NIP opsional.`}
          </p>
        </div>
        {!open && !locked && !byHead ? (
          <div className="ls-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { setOpen(true); setStatus(null); }}>
              {filled ? 'Ubah' : 'Tambah penanda tangan'}
            </button>
            {own ? (
              <button type="button" className="btn btn-ghost btn-sm sf-remove" disabled={Boolean(busy)} onClick={remove}>
                {busy === 'delete' ? 'Menghapus...' : 'Hapus'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {status ? <div className={`alert ${status.tone === 'ok' ? 'alert-ok' : 'alert-error'}`} role="status">{status.text}</div> : null}

      {!open ? (
        filled ? (
          <div className="ls-view">
            <div className="ls-sig">{signer.signature ? <img src={signer.signature} alt="Tanda tangan pemohon" /> : <span>Belum ada tanda tangan</span>}</div>
            <div className="ls-who">
              <small>{signer.role}</small>
              <strong>{signer.name || 'Nama belum diisi'}</strong>
              {signer.nip ? <small>NIP. {signer.nip}</small> : null}
              {byHead && !signer.signature ? <small className="ls-note">Kepala Sekolah belum menyimpan tanda tangan. Minta beliau mengisinya di menu Profil akun Kepala Sekolah.</small> : null}
              {!byHead && signer.source === 'headmaster' ? <small className="ls-note">Diambil dari data kepala sekolah. Tekan Ubah untuk mengganti khusus surat ini.</small> : null}
            </div>
          </div>
        ) : (
          <div className="vm-empty">{byHead ? 'Kepala Sekolah belum mengisi nama dan tanda tangan di akunnya.' : 'Belum ada penanda tangan. Tanpa penanda tangan, kolom pemohon di surat tercetak kosong.'}</div>
        )
      ) : (
        <form className="ls-form" onSubmit={save}>
          <label className="field">
            <span className="label">Jabatan</span>
            <input className="input" maxLength={60} value={form.role} placeholder={signer.defaultRole} onChange={(e) => setForm({ ...form, role: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Nama lengkap</span>
            <input className="input" maxLength={100} value={form.name} required minLength={3} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">NIP (opsional)</span>
            <input className="input" maxLength={30} inputMode="numeric" value={form.nip} placeholder="Kosongkan bila tidak ada" onChange={(e) => setForm({ ...form, nip: e.target.value })} />
          </label>
          <div className="field ls-wide">
            <span className="label">Tanda tangan</span>
            <SignatureField value={sig} onChange={setSig} />
          </div>
          <div className="ls-actions ls-wide">
            <button type="submit" className="btn btn-primary btn-sm" disabled={Boolean(busy)}>{busy === 'save' ? 'Menyimpan...' : 'Simpan'}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => { apply(signer); setOpen(false); }}>Batal</button>
          </div>
        </form>
      )}
    </section>
  );
}
