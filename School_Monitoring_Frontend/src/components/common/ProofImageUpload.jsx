import React, { useId, useRef, useState } from 'react';
import { readProofImage } from '../../utils/proof.js';
import '../../styles/proof-upload.css';

/**
 * ProofImageUpload - satu-satunya isian bukti transfer di semua transaksi.
 * User cukup mengunggah foto/screenshot bukti transfer. Tidak ada isian lain.
 *
 * Props
 *   value     data URL gambar (atau '' / null)
 *   onChange  (dataUrl | null) => void
 *   disabled  boolean
 *   label     judul kotak unggah
 */
export default function ProofImageUpload({ value, onChange, disabled = false, label = 'Unggah foto bukti transfer' }) {
  const id = useId();
  const inputRef = useRef(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  async function take(file) {
    if (!file) return;
    setError('');
    setReading(true);
    try {
      onChange(await readProofImage(file));
    } catch (err) {
      setError(err.message);
    } finally {
      setReading(false);
    }
  }

  function onPick(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    take(file);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    take(e.dataTransfer.files && e.dataTransfer.files[0]);
  }

  const dropProps = {
    onDragOver: (e) => { e.preventDefault(); if (!disabled) setDragging(true); },
    onDragLeave: () => setDragging(false),
    onDrop,
  };

  return (
    <div className="pu">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="pu-input"
        onChange={onPick}
        disabled={disabled || reading}
      />

      {value ? (
        <div className="pu-done" {...dropProps}>
          <img src={value} alt="Pratinjau bukti transfer" className="pu-preview" />
          <div className="pu-done-body">
            <span className="pu-done-title">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Foto bukti siap dikirim
            </span>
            <span className="pu-hint">Pastikan nominal dan tanggal transfer terlihat jelas di foto.</span>
            <div className="pu-done-actions">
              <label htmlFor={id} className={`btn btn-ghost btn-sm ${disabled ? 'is-disabled' : ''}`}>Ganti foto</label>
              <button type="button" className="btn btn-ghost btn-sm pu-remove" disabled={disabled} onClick={() => onChange(null)}>Hapus</button>
            </div>
          </div>
        </div>
      ) : (
        <label htmlFor={id} className={`pu-drop ${dragging ? 'is-drag' : ''} ${disabled ? 'is-disabled' : ''}`} {...dropProps}>
          <span className="pu-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span className="pu-title">{reading ? 'Memproses foto...' : label}</span>
          <span className="pu-hint">Foto struk atau tangkapan layar m-banking. JPG, PNG, atau WEBP, maksimal 2 MB.</span>
          <span className="btn btn-primary pu-btn">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
            Pilih foto bukti
          </span>
          <span className="pu-or">atau seret foto ke kotak ini</span>
        </label>
      )}

      {error ? <div className="alert alert-error pu-error" role="alert">{error}</div> : null}
    </div>
  );
}

/** Tombol kirim yang hanya aktif setelah foto dipilih. */
export function ProofSubmitButton({ hasImage, busy, label = 'Kirim bukti transfer', block = true }) {
  return (
    <div className="pu-submit">
      <button type="submit" className={`btn btn-primary ${block ? 'btn-block' : ''} pu-submit-btn`} disabled={!hasImage || busy}>
        {busy ? 'Mengirim...' : label}
      </button>
      {!hasImage && !busy ? <span className="pu-submit-hint">Unggah foto bukti transfer dulu untuk mengirim.</span> : null}
    </div>
  );
}
