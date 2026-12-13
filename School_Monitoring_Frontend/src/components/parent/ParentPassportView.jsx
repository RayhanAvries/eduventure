import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import useLiveRefresh, { keepIfSame } from '../../hooks/useLiveRefresh.js';
import JourneyBook from '../journey/JourneyBook.jsx';
import QrCode from '../passport/QrCode.jsx';
import kidversaLogo from '../../assets/brand/kidversa_putih.png';

/**
 * ParentPassportView - menu "Eduventure Journey Digital" di portal orang tua.
 *   - Rak Eduventure Journey Digital keluarga (akun dengan lebih dari satu anak)
 *   - Lembar Eduventure Journey Digital anak yang dipilih (tanggal kunjungan, badge, photobooth)
 *   - Foto 3:4 (dipotong & dikecilkan di perangkat sebelum dikirim)
 *   - Tautan / QR untuk dibagikan
 */

const PHOTO_W = 360;
const PHOTO_H = 480;

function initials(name) {
  return String(name || 'P').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

/** Potong tengah ke rasio 3:4 lalu kecilkan ke 360x480 JPEG. */
function toPassportPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      reject(new Error('Pilih foto JPG, PNG, atau WEBP.'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('Foto terlalu besar (maks. 12 MB).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = PHOTO_W / PHOTO_H;
      let sw = img.width;
      let sh = img.height;
      if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
      const sx = (img.width - sw) / 2;
      const sy = (img.height - sh) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = PHOTO_W;
      canvas.height = PHOTO_H;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto tidak bisa dibaca.')); };
    img.src = url;
  });
}

function FamilyShelf({ activeChildId, onSelectChild }) {
  const [shelf, setShelf] = useState(null);
  useEffect(() => {
    const ctrl = new AbortController();
    api.parentFamilyPassports(ctrl.signal).then(setShelf).catch(() => setShelf(null));
    return () => ctrl.abort();
  }, [activeChildId]);
  if (!shelf || shelf.children.length < 2) return null;
  const t = shelf.totals;
  return (
    <section className="card">
      <h2 className="card-title">Rak Eduventure Journey Digital Keluarga</h2>
      <div className="pp-family-totals">
        <span><b>{t.children}</b> anak</span>
        <span><b>{t.trips}</b> kunjungan</span>
        <span><b>{t.destinations}</b> tempat</span>
        <span><b>{t.cities}</b> kota</span>
      </div>
      <div className="pp-shelf" role="list">
        {shelf.children.map((c) => (
          <button
            key={c.childId}
            type="button"
            role="listitem"
            className={`pp-shelf-book tone-${c.holder.coverTone} ${c.childId === activeChildId ? 'is-active' : ''}`}
            onClick={() => onSelectChild && onSelectChild(c.childId)}
            aria-pressed={c.childId === activeChildId}
          >
            <img className="pp-shelf-logo" src={kidversaLogo} alt="" />
            <span className="pp-shelf-top">EDUVENTURE JOURNEY</span>
            <span className="pp-shelf-face">
              {c.holder.photo ? <img src={c.holder.photo} alt="" /> : initials(c.holder.name)}
            </span>
            <span className="pp-shelf-name">{c.holder.firstName}</span>
            <span className="pp-shelf-stat">{c.stats.destinations} tempat · {c.stats.trips} kunjungan</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export default function ParentPassportView({ auth, activeChildId = null, hasAccount = false, onSelectChild = null }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.parentPassport(auth));
    } catch (err) {
      setError(err.message);
    }
  }, [auth]);

  useEffect(() => { load(); }, [load]);
  useLiveRefresh(
    (signal) => api.parentPassport(auth, signal),
    (next) => setData((prev) => keepIfSame(prev, next)),
    [auth],
    !busy,
  );

  const url = data ? `${window.location.origin}${data.path}` : '';

  async function run(key, fn) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fn();
      setData(res);
      if (res && res.message) setNotice(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function onPhoto(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const photo = await toPassportPhoto(file);
      await run('photo', () => api.parentPassportPhoto(auth, photo));
    } catch (err) {
      setError(err.message);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) { /* clipboard tidak tersedia */ }
  }

  if (!data) {
    return (
      <main className="page parent-page">
        {error ? <div className="alert alert-error">{error}</div> : <div className="card"><div className="skeleton" style={{ height: 320 }} /></div>}
      </main>
    );
  }

  const p = data.passport;
  const h = p.holder;
  const lembar = data.lembar;
  return (
    <main className="page parent-page">
      {hasAccount ? <FamilyShelf activeChildId={activeChildId} onSelectChild={onSelectChild} /> : null}

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Eduventure Journey Digital {h.firstName}</h2>
            <p className="card-desc">
              {lembar
                ? `${lembar.stats.venues} wisata · ${lembar.stats.sip} SIP · ${lembar.stats.missionBadges} badge misi · ${lembar.stats.programBadges} badge wisata`
                : `${p.stats.trips} kunjungan · ${p.stats.destinations} tempat`}
            </p>
          </div>
        </div>
        {error ? <div className="alert alert-error">{error}</div> : null}
        {notice ? <div className="alert alert-ok">{notice}</div> : null}
        {lembar ? <JourneyBook book={lembar} shareUrl={url} canBuy /> : null}
      </section>

      <section className="card">
        <div className="pp-photo-card">
          <div className="pp-photo-preview">
            {h.photo ? <img src={h.photo} alt={`Pas foto ${h.firstName}`} /> : initials(h.name)}
          </div>
          <div style={{ flex: '1 1 220px' }}>
            <h3 className="card-title">Foto penjelajah</h3>
            <p className="card-desc">Foto ukuran 3:4.</p>
            <div className="pp-photo-actions">
              <label className={`btn btn-primary btn-sm pp-file ${busy === 'photo' ? 'is-busy' : ''}`}>
                {busy === 'photo' ? 'Menyimpan...' : h.photo ? 'Ganti foto' : 'Unggah foto'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onPhoto} disabled={Boolean(busy)} />
              </label>
              {h.photo ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)}
                  onClick={() => window.confirm('Hapus pas foto?') && run('del', () => api.parentPassportPhotoDelete(auth))}>
                  Hapus
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="pp-share">
          <div className="pp-share-qr"><QrCode value={url} size={120} title="QR Eduventure Journey Digital" /></div>
          <div>
            <h3 className="card-title">Tautan Eduventure Journey Digital</h3>
            <p className="card-desc">Bagikan tautan atau QR ini. Nama disingkat untuk yang memindai.</p>
            <div className="pp-share-link">
              <code>{url}</code>
              <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>{copied ? 'Tersalin' : 'Salin'}</button>
              <a className="btn btn-ghost btn-sm" href={data.path} target="_blank" rel="noreferrer">Buka</a>
              <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)}
                onClick={() => window.confirm('Buat tautan baru? QR di kartu lama tidak berlaku.') && run('reset', () => api.parentPassportReset(auth))}>
                Buat tautan baru
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
