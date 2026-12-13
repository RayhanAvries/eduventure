import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import SipCard from './SipCard.jsx';
import SipCard3D from './SipCard3D.jsx';
import useLiveRefresh, { keepIfSame } from '../../hooks/useLiveRefresh.js';

/**
 * SipCardCollection - koleksi kartu Surat Izin Petualang (SIP) milik anak.
 *
 * Menggantikan Adventure Card. Setiap wisata menghasilkan satu kartu per anak
 * dengan desain khas wisatanya (dikelola Admin Kidversa). Kartu hanya memuat
 * nama, nomor surat izin, dan hari-tanggal-bulan-tahun kunjungan.
 *
 * Kartu bisa diputar 360 derajat. Kartu wisata yang semua badgenya sudah
 * didapat berubah menjadi kartu hologram berkilau.
 */

/** Ubah data Eduventure Journey (lembar) menjadi daftar kartu SIP (depan & belakang). */
export function sipCardsFromBook(book) {
  const cards = [];
  // Hanya wisata. School Visit tidak mendapat Surat Izin Petualang.
  const places = (book && book.venues) || [];
  places.forEach((v) => {
    // Satu anak = satu kartu per wisata, berapa kali pun ia berkunjung.
    const byHolder = new Map();
    // Kartu SIP terbit setelah anak tercatat hadir di tempat wisata.
    (v.entries || []).filter((e) => e.capStamped).forEach((e) => {
      const holder = String(e.holderName || (book.holder && book.holder.name) || '').trim().toLowerCase();
      if (!byHolder.has(holder)) byHolder.set(holder, []);
      byHolder.get(holder).push(e);
    });
    byHolder.forEach((list) => {
      const sorted = [...list].sort((a, b) => String(a.visitDate || '').localeCompare(String(b.visitDate || '')));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      // Gabungkan misi seluruh kunjungan; hitung berapa kali tiap misi diikuti.
      const merged = new Map();
      sorted.forEach((e) => (e.missions || []).forEach((m) => {
        const id = Number(m.id);
        const cur = merged.get(id) || { ...m, done: false, doneCount: 0, inProgram: false };
        if (m.done) {
          cur.done = true;
          cur.doneCount += 1;
          if (!cur.stampedAt || String(m.stampedAt || '') > String(cur.stampedAt || '')) cur.stampedAt = m.stampedAt;
        }
        if (m.inProgram) cur.inProgram = true;
        merged.set(id, cur);
      }));
      // Kartu hanya muat 8 badge: yang sudah didapat tidak boleh terpotong.
      const missions = [...merged.values()].sort((a, b) => Number(b.done) - Number(a.done) || Number(b.inProgram) - Number(a.inProgram));
      // Selesai hanya bila semua badge di kartu sudah didapat.
      const missionsTotal = missions.length;
      const missionsDone = missions.filter((m) => m.done).length;
      const complete = missionsTotal > 0 && missionsDone === missionsTotal;
      const stamped = sorted.filter((e) => e.capStamped).length;
      cards.push({
        key: `${v.key}:${String(first.holderName || '').toLowerCase()}`,
        venueKey: v.key,
        venueName: last.venueName || v.name,
        // Gambar wisata di kop; cap digital terpisah (kartu terbit setelah berkunjung).
        logoUrl: v.coverUrl || null,
        capUrl: v.stampUrl || null,
        design: v.sipCard || null,
        holderName: first.holderName || (book.holder && book.holder.name) || '',
        sipNo: first.sipNo || '',
        visitDate: last.visitDate || '',
        missions,
        badgeName: last.badgeName || '',
        badgeColor: last.badgeColor || last.stampColor || '#4e1d69',
        badgeEarned: complete,
        badgeAt: complete ? missions.map((m) => String(m.stampedAt || '')).sort().pop() || last.visitDate : '',
        missionsDone,
        missionsTotal,
        visitCount: stamped || sorted.length,
        allBadges: complete,
      });
    });
  });
  return cards.sort((a, b) => String(b.visitDate || '').localeCompare(String(a.visitDate || '')));
}

export default function SipCardCollection({ auth, childName = '', title, action = null }) {
  const [book, setBook] = useState(null);
  const [error, setError] = useState(null);
  const [defaultSide, setDefaultSide] = useState('front');

  useEffect(() => {
    if (!auth) return undefined;
    const ctrl = new AbortController();
    setBook(null);
    setError(null);
    api.parentPassport(auth, ctrl.signal)
      .then((res) => setBook(res && res.lembar ? res.lembar : { venues: [] }))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [auth]);

  useLiveRefresh(
    (signal) => api.parentPassport(auth, signal),
    (res) => { setError(null); setBook((prev) => keepIfSame(prev, res && res.lembar ? res.lembar : { venues: [] })); },
    [auth],
    Boolean(auth),
  );

  const cards = useMemo(() => sipCardsFromBook(book), [book]);
  const venueCount = useMemo(() => new Set(cards.map((c) => c.venueKey)).size, [cards]);
  const holoCount = useMemo(() => cards.filter((c) => c.allBadges).length, [cards]);
  const firstName = String(childName || (book && book.holder && book.holder.firstName) || 'Anak').split(' ')[0];

  return (
    <section className="card" aria-labelledby="sipcol-title">
      <div className="sipcol-head">
        <div>
          <h2 id="sipcol-title" className="card-title">{title || `Koleksi Surat Izin Petualang ${firstName}`}</h2>
          <p className="card-desc">Geser untuk melihat badge.</p>
        </div>
        {cards.length ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="sipcol-count">
              <span>{cards.length} kartu</span>
              <span>{venueCount} tempat</span>
              <span className={holoCount ? 'is-holo' : ''}>{holoCount} berkilau</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const next = defaultSide === 'front' ? 'back' : 'front';
                setDefaultSide(next);
              }}
            >
              {defaultSide === 'front' ? 'Balik semua ke sisi badge' : 'Balik semua ke sisi depan'}
            </button>
          </div>
        ) : null}
        {cards.length ? action : null}
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {!book && !error ? (
        <div className="sipcol-grid">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ aspectRatio: '85.6 / 53.98', borderRadius: 14 }} />)}
        </div>
      ) : null}

      {book && cards.length ? (
        <div className="sipcol-grid" role="list">
          {cards.map((c) => {
            const common = {
              design: c.design,
              venueName: c.venueName,
              logoUrl: c.logoUrl,
              capUrl: c.capUrl,
              holderName: c.holderName,
              sipNo: c.sipNo,
              visitDate: c.visitDate,
              missions: c.missions,
              badgeName: c.badgeName,
              badgeColor: c.badgeColor,
              badgeEarned: c.badgeEarned,
              badgeAt: c.badgeAt,
              missionsDone: c.missionsDone,
              missionsTotal: c.missionsTotal,
              visitCount: c.visitCount,
            };
            return (
              <div role="listitem" key={c.key} className="sipcol-item">
                {c.allBadges ? <span className="sip3d-ribbon">Semua badge didapat</span> : null}
                <SipCard3D
                  side={defaultSide}
                  holo={c.allBadges}
                  label={`Kartu Surat Izin Petualang ${c.venueName}`}
                  front={<SipCard {...common} side="front" />}
                  back={<SipCard {...common} side="back" />}
                />
                {!c.allBadges && c.missionsTotal ? (
                  <p className="sip3d-hint">{c.missionsDone}/{c.missionsTotal} badge. Kumpulkan semua agar kartu berkilau.</p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {book && !cards.length ? (
        <div className="sipcol-empty">
          <SipCard holderName={book.holder ? book.holder.name : firstName} sipNo="SIP/----/----" visitDate="" venueName="Wisata Eduventure" />
          <strong>Belum ada Surat Izin Petualang</strong>
          <p>Terbit saat anak tercatat hadir.</p>
          {action}
        </div>
      ) : null}
    </section>
  );
}
