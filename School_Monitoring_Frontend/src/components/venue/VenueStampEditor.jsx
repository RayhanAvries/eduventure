import React, { useRef, useState } from 'react';
import api from '../../api/client.js';

/**
 * VenueStampEditor - pemilik wisata mengunggah CAP WISATA berupa PNG
 * transparan. Begitu tersimpan, cap tampil di Eduventure Journey Digital semua anak
 * sebagai cap terkunci (abu-abu) beserta cap misi kecilnya, dan terbuka
 * berwarna setelah anak berkunjung.
 */

const MAX_SIDE = 600;

/** Kecilkan PNG ke sisi terpanjang 600 px dan periksa ada piksel transparan. */
export function toStampPng(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/png$/i.test(file.type)) { reject(new Error('Gunakan gambar PNG dengan latar transparan.')); return; }
    if (file.size > 6 * 1024 * 1024) { reject(new Error('Ukuran berkas terlalu besar (maks. 6 MB).')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let transparent = false;
      try {
        const px = g.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < px.length; i += 16) { if (px[i] < 250) { transparent = true; break; } }
      } catch (err) { transparent = true; }
      resolve({ dataUrl: c.toDataURL('image/png'), transparent });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca.')); };
    img.src = url;
  });
}

export default function VenueStampEditor({ stampUrl, onChanged }) {
  const [url, setUrl] = useState(stampUrl ? api.publicAssetUrl(stampUrl) : null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const fileRef = useRef(null);

  async function pick(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const { dataUrl, transparent } = await toStampPng(file);
      const res = await api.venueSaveStampImage(dataUrl);
      setUrl(res.venue && res.venue.stampImageUrl ? api.publicAssetUrl(res.venue.stampImageUrl) : dataUrl);
      setStatus({
        tone: transparent ? 'ok' : 'info',
        text: transparent
          ? 'Cap tersimpan.'
          : 'Cap tersimpan. Latar gambar belum transparan.',
      });
      if (onChanged) onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Hapus cap?')) return;
    setBusy(true);
    setStatus(null);
    try {
      await api.venueDeleteStampImage();
      setUrl(null);
      setStatus({ tone: 'ok', text: 'Cap dihapus.' });
      if (onChanged) onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vse">
      <div className="vse-preview" aria-label="Pratinjau cap wisata">
        {url ? (
          <>
            <figure className="vse-shot"><img src={url} alt="Cap wisata" /><figcaption>Sudah berkunjung</figcaption></figure>
            <figure className="vse-shot is-locked"><img src={url} alt="" aria-hidden="true" /><figcaption>Terkunci</figcaption></figure>
          </>
        ) : <div className="vse-empty">Cap bawaan</div>}
      </div>
      <div className="vse-side">
        <strong>Gambar Cap Wisata</strong>
        <p>
          PNG transparan, 600 x 600 px.
        </p>
        <div className="pbf-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
            {busy ? 'Menyimpan...' : url ? 'Ganti cap' : 'Unggah cap PNG'}
          </button>
          {url ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={remove}>Hapus</button> : null}
          <input ref={fileRef} type="file" accept="image/png" hidden onChange={pick} />
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>
    </div>
  );
}
