import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import { formatDateLong } from '../../utils/format.js';
import useLiveRefresh, { keepIfSame } from '../../hooks/useLiveRefresh.js';

/**
 * ParentFeatureProgress - bagian Laporan Perkembangan yang datanya diambil
 * langsung dari fitur Kidversa: Eduventure Journey Digital (cap wisata),
 * badge misi yang diberikan fasilitator, dan koleksi kartu Surat Izin
 * Petualangan. Tidak ada angka karangan: semua dihitung dari data anak.
 */

function day(value) {
  const s = String(value || '').slice(0, 10);
  if (!s) return '';
  try { return formatDateLong(s); } catch (err) { return s; }
}

export function useJourney(auth) {
  const [book, setBook] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!auth) return undefined;
    const ctrl = new AbortController();
    setBook(null);
    setError(null);
    api.parentPassport(auth, ctrl.signal)
      .then((res) => setBook(res && res.lembar ? res.lembar : { venues: [], stats: {} }))
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => ctrl.abort();
  }, [auth]);
  useLiveRefresh(
    (signal) => api.parentPassport(auth, signal),
    (res) => { setError(null); setBook((prev) => keepIfSame(prev, res && res.lembar ? res.lembar : { venues: [], stats: {} })); },
    [auth],
    Boolean(auth),
  );
  return { book, error };
}

/** Ringkasan angka dari Eduventure Journey untuk kartu statistik laporan. */
export function journeySummary(book) {
  const places = (book && book.venues) || [];
  // School Visit punya rapor sendiri dan tidak dihitung di Eduventure Journey.
  const venues = places;
  const visited = places.filter((v) => v.visited);
  const missionsDone = venues.reduce((s, v) => s + (v.missionsCollected || 0), 0);
  const missionsTotal = venues.reduce((s, v) => s + (v.totalMissions || 0), 0);
  const sipCards = venues.reduce((n, v) => n + new Set((v.entries || []).filter((e) => e.capStamped).map((e) => String(e.holderName || '').trim().toLowerCase())).size, 0);
  const fullVenues = venues.filter((v) => v.full).length;
  const latest = venues
    .flatMap((v) => (v.mergedMissions || []).filter((m) => m.done).map((m) => ({
      key: `${v.key}-${m.id}`,
      name: m.badgeName || m.name,
      mission: m.name,
      venue: v.name,
      color: m.color || v.color || '#4e1d69',
      at: m.stampedAt || v.lastDate || '',
      by: m.stampedBy || '',
    })))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return {
    venues,
    visitedCount: visited.length,
    missionsDone,
    missionsTotal,
    sipCards,
    fullVenues,
    latest,
    rank: book && book.holder ? book.holder.rank : '',
  };
}

export default function ParentFeatureProgress({ book, error, firstName, onGo }) {
  const sum = useMemo(() => journeySummary(book), [book]);

  return (
    <section className="card pfp" aria-labelledby="pfp-title">
      <div className="card-head">
        <div>
          <h2 id="pfp-title" className="card-title">Perkembangan dari petualangan Eduventure</h2>
          <p className="card-desc">
            Kunjungan, badge, dan SIP {firstName}.
          </p>
        </div>
        {sum.rank ? <span className="chip">{sum.rank}</span> : null}
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {!book && !error ? <div className="empty">Memuat data petualangan...</div> : null}

      {book ? (
        <>
          <div className="pfp-stats">
            <div><span>Wisata dikunjungi</span><strong>{sum.visitedCount}</strong></div>
            <div><span>Badge misi</span><strong>{sum.missionsDone}{sum.missionsTotal ? <small>/{sum.missionsTotal}</small> : null}</strong></div>
            <div><span>Kartu SIP</span><strong>{sum.sipCards}</strong></div>
            <div><span>Kartu berkilau</span><strong>{sum.fullVenues}</strong></div>
          </div>

          {sum.venues.length ? (
            <ul className="pfp-venues">
              {sum.venues.map((v) => {
                const total = v.totalMissions || 0;
                const done = v.missionsCollected || 0;
                const pct = total ? Math.round((done / total) * 100) : 0;
                return (
                  <li key={v.key} className="pfp-venue">
                    <div className="pfp-venue-head">
                      <strong>{v.name}</strong>
                      {v.full ? <span className="chip chip-ok">Semua badge didapat</span> : (
                        <span className="chip chip-muted">{v.visited ? `${v.visitCount || 1}x` : 'Belum berkunjung'}</span>
                      )}
                    </div>
                    <div className="pfp-bar" role="img" aria-label={`${done} dari ${total} badge`}>
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <small>
                      {total ? `${done} dari ${total} badge misi` : 'Belum ada misi terdaftar'}
                      {v.lastDate ? ` · terakhir ${day(v.lastDate)}` : ''}
                    </small>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="empty">
              Belum ada kunjungan.
            </div>
          )}

          {sum.latest.length ? (
            <div className="pfp-latest">
              <h3>Badge terbaru dari fasilitator</h3>
              <ul>
                {sum.latest.slice(0, 6).map((b) => (
                  <li key={b.key}>
                    <i style={{ background: b.color }} aria-hidden="true" />
                    <span>
                      <strong>{b.name}</strong>
                      <small>{b.venue}{b.at ? ` · ${day(b.at)}` : ''}{b.by ? ` · oleh ${b.by}` : ''}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {onGo ? (
            <div className="pfp-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onGo('surat-izin')}>Lihat kartu SIP</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onGo('eduventure-journey')}>Buka Eduventure Journey Digital</button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
