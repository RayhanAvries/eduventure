import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import SignatureField from '../common/SignatureField.jsx';

/**
 * SchoolVisitInvoiceSignatureAdmin - tanda tangan Kidversa yang tercetak di
 * PDF invoice School Visit. Admin mengunggah gambar TTD (PNG/JPG, latar
 * transparan lebih rapi) serta mengisi nama dan jabatan penanda tangan.
 * Nomor surat invoice dibuat otomatis oleh sistem.
 *
 * kind="letter": tanda tangan CEO Kidversa pada Surat Kunjungan wisata.
 */
const KINDS = {
  invoice: {
    get: 'adminInvoiceSignature',
    update: 'adminUpdateInvoiceSignature',
    upload: 'adminUploadInvoiceSignature',
    remove: 'adminDeleteInvoiceSignature',
    id: 'sv-ttd-invoice',
    title: 'Tanda Tangan Invoice',
    desc: 'Tercetak di bagian "Hormat kami, Kidversa" pada setiap PDF invoice School Visit. Nomor surat dibuat otomatis, contoh 001/KDV-SV/INV/XII/2026.',
    titleHint: 'Jabatan, mis. Admin Kidversa',
    confirm: 'Hapus gambar tanda tangan dari invoice?',
  },
  letter: {
    get: 'adminLetterSignature',
    update: 'adminUpdateLetterSignature',
    upload: 'adminUploadLetterSignature',
    remove: 'adminDeleteLetterSignature',
    id: 'ttd-surat-kunjungan',
    title: 'Tanda Tangan Surat Kunjungan (CEO Kidversa)',
    desc: 'Tercetak di bagian "Hormat kami" pada setiap Surat Kunjungan ke tempat wisata. Isi nama CEO Kidversa dan unggah tanda tangannya.',
    titleHint: 'Jabatan, mis. CEO Kidversa',
    confirm: 'Hapus gambar tanda tangan CEO dari Surat Kunjungan?',
  },
};

export default function SchoolVisitInvoiceSignatureAdmin({ adminKey, kind = 'invoice' }) {
  const K = KINDS[kind] || KINDS.invoice;
  const [sig, setSig] = useState(null);
  const [form, setForm] = useState({ name: '', title: '', city: '' });
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');

  function apply(data) {
    setSig(data.signature);
    setForm({ name: data.signature.name || '', title: data.signature.title || '', city: data.signature.city || '' });
    if (data.message) setStatus({ tone: 'ok', text: data.message });
  }

  useEffect(() => {
    api[K.get](adminKey)
      .then(apply)
      .catch((err) => setStatus({ tone: 'error', text: err.message }));
  }, [adminKey, K.get]);

  /** Tanda tangan baru (digambar atau diunggah) langsung disimpan ke server. */
  async function uploadDataUrl(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const fd = new FormData();
    fd.append('signature', new File([blob], 'tanda-tangan.png', { type: 'image/png' }));
    setBusy('upload');
    setStatus({ tone: 'warn', text: 'Menyimpan tanda tangan...' });
    try {
      apply(await api[K.upload](adminKey, fd));
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  function changeSignature(next) {
    if (next) uploadDataUrl(next);
    else removeImage();
  }

  /** Hapus seluruh data penanda tangan: gambar, nama, dan kota (jabatan kembali bawaan). */
  async function removeAll() {
    if (!window.confirm('Hapus semua data penanda tangan (gambar tanda tangan, nama, dan kota)?')) return;
    setBusy('reset');
    try {
      if (sig && sig.hasImage) await api[K.remove](adminKey);
      const data = await api[K.update](adminKey, { name: '', title: '', city: '' });
      apply({ ...data, message: 'Data penanda tangan dihapus.' });
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function removeImage() {
    if (!window.confirm(K.confirm)) return;
    setBusy('delete');
    try {
      apply(await api[K.remove](adminKey));
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function saveSigner(event) {
    event.preventDefault();
    setBusy('save');
    try {
      apply(await api[K.update](adminKey, form));
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="card svs" id={K.id}>
      <div className="svs-head">
        <div>
          <h2 className="card-title">{K.title}</h2>
          <p className="card-desc">{K.desc}</p>
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>

      {!sig ? (
        status && status.tone === 'error' ? null : <div className="skeleton" style={{ height: 120 }} />
      ) : (
        <>
          <div className="svs-row">
            <span className="svs-label">Gambar TTD</span>
            <div className="sv-sig-wrap">
              <SignatureField
                value={sig.imageDataUrl || null}
                onChange={changeSignature}
                disabled={Boolean(busy)}
                emptyText="Belum ada tanda tangan"
              />
              <small className="vm-muted">Gambar langsung atau unggah PNG/JPG. Perubahan gambar langsung tersimpan.</small>
            </div>
          </div>

          <form className="svs-row" onSubmit={saveSigner}>
            <span className="svs-label">Penanda tangan</span>
            <div className="sv-sig-fields">
              <input className="input" placeholder="Nama lengkap" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Nama penanda tangan" />
              <input className="input" placeholder={K.titleHint} maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="Jabatan penanda tangan" />
              <input className="input" placeholder="Kota, mis. Bandung" maxLength={60} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} aria-label="Kota penanda tangan" />
              <button type="submit" className="btn btn-primary btn-sm" disabled={Boolean(busy)}>{busy === 'save' ? 'Menyimpan...' : 'Simpan'}</button>
              {sig.name || sig.hasImage ? (
                <button type="button" className="btn btn-ghost btn-sm sf-remove" disabled={Boolean(busy)} onClick={removeAll}>
                  {busy === 'reset' ? 'Menghapus...' : 'Hapus penanda tangan'}
                </button>
              ) : null}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
