import React, { useEffect, useRef, useState } from 'react';
import { shrinkSignature } from '../../utils/signature.js';

/**
 * SignatureField - satu kolom tanda tangan yang dipakai di semua tempat.
 *   value    : data URL gambar (atau null bila kosong)
 *   onChange : (dataUrl | null) => void
 * Bisa menggambar langsung di layar (jari / mouse) atau mengunggah PNG/JPG.
 * Hasil gambar dipangkas ke area coretan dan dikecilkan agar ringan.
 */
export default function SignatureField({ value, onChange, disabled = false, emptyText = 'Belum ada tanda tangan' }) {
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState('');
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const state = useRef({ down: false, drawn: false });

  useEffect(() => {
    if (!drawing || !canvasRef.current) return;
    const c = canvasRef.current;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111111';
    state.current = { down: false, drawn: false };
  }, [drawing]);

  function point(e) {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e) {
    e.preventDefault();
    canvasRef.current.setPointerCapture(e.pointerId);
    const ctx = canvasRef.current.getContext('2d');
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
    state.current.down = true;
    state.current.drawn = true;
  }
  function move(e) {
    if (!state.current.down) return;
    const ctx = canvasRef.current.getContext('2d');
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function up() { state.current.down = false; }

  function clearPad() {
    const c = canvasRef.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    state.current.drawn = false;
  }

  /** Pangkas ke area coretan lalu kecilkan ke lebar maksimal 480 px. */
  function exportPad() {
    const c = canvasRef.current;
    const ctx = c.getContext('2d');
    const { width, height } = c;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width; let minY = height; let maxX = -1; let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const pad = 8;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(width - 1, maxX + pad); maxY = Math.min(height - 1, maxY + pad);
    const w = maxX - minX + 1; const h = maxY - minY + 1;
    const scale = Math.min(1, 700 / w);
    const out = document.createElement('canvas');
    out.width = Math.round(w * scale);
    out.height = Math.round(h * scale);
    out.getContext('2d').drawImage(c, minX, minY, w, h, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }

  function usePad() {
    if (!state.current.drawn) { setError('Gambar tanda tangan dulu di kotak.'); return; }
    const url = exportPad();
    if (!url) { setError('Gambar tanda tangan dulu di kotak.'); return; }
    onChange(url);
    setDrawing(false);
    setError('');
  }

  async function upload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg)$/i.test(file.type)) { setError('Tanda tangan harus berupa gambar PNG atau JPG.'); return; }
    if (file.size > 3 * 1024 * 1024) { setError('Ukuran gambar maksimal 3 MB.'); return; }
    try {
      onChange(await shrinkSignature(file));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  if (drawing) {
    return (
      <div className="sf">
        <canvas
          ref={canvasRef}
          className="sf-pad"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          aria-label="Kotak tanda tangan"
        />
        <small className="sf-hint">Tanda tangani di dalam kotak dengan jari atau mouse.</small>
        {error ? <small className="sf-error">{error}</small> : null}
        <div className="sf-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={usePad}>Pakai tanda tangan ini</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearPad}>Ulangi</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setDrawing(false); setError(''); }}>Batal</button>
        </div>
      </div>
    );
  }

  return (
    <div className="sf">
      <div className={`sf-preview ${value ? 'has-image' : ''}`}>
        {value ? <img src={value} alt="Tanda tangan" /> : <span>{emptyText}</span>}
      </div>
      {error ? <small className="sf-error">{error}</small> : null}
      {!disabled ? (
        <div className="sf-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setDrawing(true); setError(''); }}>
            {value ? 'Gambar ulang' : 'Gambar tanda tangan'}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={upload} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current && fileRef.current.click()}>
            {value ? 'Ganti dengan gambar' : 'Unggah gambar'}
          </button>
          {value ? <button type="button" className="btn btn-ghost btn-sm sf-remove" onClick={() => onChange(null)}>Hapus tanda tangan</button> : null}
        </div>
      ) : null}
    </div>
  );
}
