import React, { useRef, useState } from 'react';
import api from '../../api/client.js';

/**
 * PhotoboothFrameEditor - pemilik wisata mengunggah frame photobooth.
 * Frame berupa PNG 16:9 dengan bagian tengah transparan; tampil di depan
 * kamera pengunjung dan ikut tercetak di foto (1280 x 720).
 */

const W = 1280;
const H = 720;

/** Sesuaikan PNG ke 1280x720 (mempertahankan transparansi). */
function toFramePng(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/png$/i.test(file.type)) { reject(new Error('Gunakan gambar PNG dengan bagian tengah transparan.')); return; }
    if (file.size > 8 * 1024 * 1024) { reject(new Error('Ukuran berkas terlalu besar (maks. 8 MB).')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      c.getContext('2d').drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: c.toDataURL('image/png'), ratioOk: Math.abs(img.width / img.height - 16 / 9) < 0.03 });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca.')); };
    img.src = url;
  });
}

export default function PhotoboothFrameEditor({ frameUrl, onChanged }) {
  const [url, setUrl] = useState(frameUrl || null);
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
      const { dataUrl, ratioOk } = await toFramePng(file);
      const res = await api.venueSavePhotoboothFrame(dataUrl);
      setUrl((res.venue && res.venue.photoboothFrameUrl) || dataUrl);
      setStatus({ tone: 'ok', text: ratioOk ? 'Frame tersimpan dan dipakai di photobooth wisata ini.' : 'Frame tersimpan dan disesuaikan ke 16:9. Periksa pratinjau agar tidak terpotong.' });
      if (onChanged) onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Hapus frame photobooth? Foto akan memakai bingkai bawaan Kidversa.')) return;
    setBusy(true);
    setStatus(null);
    try {
      await api.venueDeletePhotoboothFrame();
      setUrl(null);
      setStatus({ tone: 'ok', text: 'Frame dihapus. Photobooth memakai bingkai bawaan.' });
      if (onChanged) onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pbf">
      <div className="pbf-preview" aria-label="Pratinjau frame photobooth">
        <div className="pbf-sample" aria-hidden="true"><span>Area foto pengunjung</span></div>
        {url ? <img src={url} alt="Frame photobooth" /> : <div className="pbf-empty">Belum ada frame. Foto memakai bingkai bawaan.</div>}
      </div>
      <div className="pbf-side">
        <strong>Frame photobooth</strong>
        <p>PNG 1280 x 720 px, bagian tengah transparan.</p>
        <div className="pbf-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
            {busy ? 'Menyimpan...' : url ? 'Ganti frame' : 'Unggah frame'}
          </button>
          {url ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={remove}>Hapus</button> : null}
          <input ref={fileRef} type="file" accept="image/png" hidden onChange={pick} />
        </div>
        {status ? <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span> : null}
      </div>
    </div>
  );
}
