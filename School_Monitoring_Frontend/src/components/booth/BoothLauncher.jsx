import React, { useCallback, useEffect, useRef, useState } from 'react';
import '../../styles/booth.css';

/**
 * Photobooth satu kunjungan: membuat sesi di balik layar, bisa membuka
 * aplikasi Photobooth (folder "photobooth v2"), dan menampilkan anak yang
 * sudah difoto.
 */
export default function BoothLauncher({ create, onClose, inline = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const createRef = useRef(create);
  createRef.current = create;

  const load = useCallback(() => {
    createRef.current()
      .then((d) => { setData(d); setError(''); })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 10000);
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const base = (data && data.url) || `${window.location.protocol}//${window.location.hostname}:3000`;
  const children = (data && data.children) || [];
  const done = children.filter((c) => c.photoCount).length;

  const body = (
    <>
        {error ? <div className="alert alert-error">{error}</div> : null}
        {!data && !error ? <div className="skeleton" /> : null}
        {data ? (
          <>
            <p className="bl-hint">Foto diambil di komputer photobooth.</p>
            <a className="btn bl-open" href={`${base}/pilih?kode=${data.code}&balik=${encodeURIComponent(`${window.location.origin}/fasilitator/photobooth`)}`}>
              Buka di perangkat ini
            </a>
            <h3>{done} dari {children.length} anak sudah difoto</h3>
            {children.length ? (
              <ul className="bl-list">
                {children.map((c) => (
                  <li key={c.key} className={c.photoCount ? 'is-done' : ''}>
                    <span>{c.name}</span>
                    <small>{c.photoCount}/{data.maxPerChild} foto</small>
                  </li>
                ))}
              </ul>
            ) : <p className="bl-hint">Belum ada peserta di kunjungan ini.</p>}
          </>
        ) : null}
    </>
  );

  if (inline) return <section className="bl-card is-inline">{body}</section>;
  return (
    <div className="bl-backdrop" onClick={onClose}>
      <section className="bl-card" role="dialog" aria-modal="true" aria-label="Photobooth" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2 className="bl-title"><img src="/photobooth-icon.svg" alt="" width="34" height="34" />Photobooth</h2>
          <button type="button" className="bl-close" onClick={onClose} aria-label="Tutup">&times;</button>
        </header>
        {body}
      </section>
    </div>
  );
}
