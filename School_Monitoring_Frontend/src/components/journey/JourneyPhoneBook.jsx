import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusPage } from '../common/FocusPage.jsx';

/**
 * Buku Eduventure Journey di HP: halaman A4 yang sama persis dengan PDF,
 * digeser dengan jari. Ketuk halaman untuk memperbesar.
 */
export default function JourneyPhoneBook({ pages, renderPage, startKey, owner, canBuy, onPrint, printing }) {
  const trackRef = useRef(null);
  const [index, setIndex] = useState(0);
  const [zoomed, openZoom, closeZoom] = useFocusPage();
  const keyRef = useRef(pages[0].key);

  const indexOfKey = (key) => pages.findIndex((p) => p.key === key
    || p.venueKey === key
    || (p.keys || []).includes(key)
    || (p.venue && (p.venue.entries || []).some((e) => e.key === key)));

  function go(i, smooth = true) {
    const track = trackRef.current;
    if (!track) return;
    const next = Math.max(0, Math.min(pages.length - 1, i));
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({ left: next * track.clientWidth, behavior: smooth && !reduce ? 'smooth' : 'auto' });
    keyRef.current = pages[next].key;
    setIndex(next);
  }

  function onScroll() {
    const track = trackRef.current;
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (i !== index && pages[i]) {
      keyRef.current = pages[i].key;
      setIndex(i);
    }
  }

  // Ketuk gambar wisata membuka halamannya; ketuk bagian lain memperbesar halaman.
  function onTap(event, i) {
    const tile = event.target.closest('[data-venue]');
    const target = tile ? indexOfKey(tile.getAttribute('data-venue')) : -1;
    if (target >= 0) go(target);
    else openZoom(i);
  }

  // Buka sampul, atau halaman yang diminta dari tautan.
  useLayoutEffect(() => {
    go(startKey ? Math.max(0, indexOfKey(startKey)) : 0, false);
  }, [startKey, owner]);

  // Data diperbarui (badge baru): tetap di halaman yang sedang dibuka.
  useLayoutEffect(() => {
    const i = indexOfKey(keyRef.current);
    go(i >= 0 ? i : index, false);
  }, [pages.length]);

  // Layar diputar: posisi halaman dipertahankan.
  useEffect(() => {
    const onResize = () => {
      const track = trackRef.current;
      const i = indexOfKey(keyRef.current);
      if (track && i >= 0) track.scrollTo({ left: i * track.clientWidth });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pages]);

  return (
    <div className="jbm">
      <div className="jbm-track" ref={trackRef} onScroll={onScroll}>
        {pages.map((p, i) => (
          <section key={p.key} className="jbm-slide" aria-label={p.label} onClick={(e) => onTap(e, i)}>
            <div className="jbm-leaf">{renderPage(p)}</div>
          </section>
        ))}
      </div>

      <div className="jbm-nav">
        <button type="button" className="jbm-arrow" onClick={() => go(index - 1)} disabled={index <= 0} aria-label="Halaman sebelumnya">&lsaquo;</button>
        <label className="jbm-jump">
          <select value={index} onChange={(e) => go(Number(e.target.value), false)} aria-label="Pilih halaman">
            {pages.map((p, i) => <option key={p.key} value={i}>{p.label}</option>)}
          </select>
          <small>{index + 1} / {pages.length}</small>
        </label>
        <button type="button" className="jbm-arrow" onClick={() => go(index + 1)} disabled={index >= pages.length - 1} aria-label="Halaman berikutnya">&rsaquo;</button>
      </div>

      <div className="jbm-actions">
        <button type="button" className="btn btn-ghost" onClick={() => openZoom(index)}>Perbesar</button>
        <button type="button" className="btn btn-primary" onClick={onPrint} disabled={printing}>{printing ? 'Menyiapkan...' : 'Unduh PDF'}</button>
        {canBuy ? <a className="btn btn-ghost" href="/tiket/beli">Pesan Eduventure</a> : null}
      </div>

      {zoomed !== null && pages[zoomed] ? createPortal(
        <div className="jbm-zoom" role="dialog" aria-modal="true" aria-label={pages[zoomed].label}>
          <button type="button" className="jbm-zoom-close" onClick={closeZoom}>Tutup</button>
          <div className="jbm-zoom-page">{renderPage(pages[zoomed])}</div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
