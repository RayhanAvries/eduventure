import React from 'react';
import PassportStamp, { stampDate } from '../passport/PassportStamp.jsx';
import api from '../../api/client.js';
import logoUngu from '../../assets/brand/kidversa_ungu.png';

/**
 * Bagian-bagian Lembar Eduventure Journey Digital.
 *
 *   ProgramCap         cap program (dicetak saat peserta datang / check-in)
 *   MissionBadge       badge misi wahana (distempel fasilitator saat misi selesai)
 *   ProgramMedal       Badge Wisata (medali besar, diraih saat semua misi program selesai)
 *   DigitalFinishStamp Cap Digital "SELESAI" saat badge misi tuntas
 *   SipSheet           halaman Surat Izin Petualang (SIP) satu program (tanpa tanda tangan)
 *   BadgeSheet         halaman belakang putih polos: badge misi semua wahana + Badge Wisata + Cap Selesai
 *
 * Semua ukuran memakai em; induknya (.lj-page) menentukan font-size dari
 * lebar halaman, jadi tampilan sama di buku, ponsel, maupun panel fasilitator.
 */

export const GHOST = '#b3a6c4';

export function formatLong(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function hhmm(value) {
  return String(value || '').slice(0, 5);
}

function shortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function LockIcon({ size = '1em' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="lj-lock">
      <path fill="currentColor" d="M12 2a5 5 0 00-5 5v3H6a2 2 0 00-2 2v8a2 2 0 002 2h12a2 2 0 002-2v-8a2 2 0 00-2-2h-1V7a5 5 0 00-5-5zm-3 8V7a3 3 0 116 0v3H9zm3 4a1.5 1.5 0 01.8 2.8V18h-1.6v-1.2A1.5 1.5 0 0112 14z" />
    </svg>
  );
}

export function CheckIcon({ size = '1em' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

function hash(text) {
  return String(text || '').split('').reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 100000, 7);
}

/** Cap kedatangan wisata: bundar, berisi penanda sudah datang ke wisata dan tanggal. */
export function ProgramCap({ entry, uid, stamped, live = false, size = '' }) {
  const rotate = stamped ? (hash(entry.key) % 18) - 9 : 0;
  if (!stamped) {
    return (
      <div className={`lj-cap is-empty ${size}`} aria-label="Cap kedatangan belum distempel">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="9 8" />
          <circle cx="100" cy="100" r="70" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 6" />
        </svg>
        <span className="lj-cap-empty-text">
          <LockIcon size="1.3em" />
          <strong>SUDAH DATANG</strong>
          <small>stempel saat tiba</small>
        </span>
      </div>
    );
  }
  return (
    <div className={`lj-cap is-stamped ${live ? 'is-live' : ''} ${size}`}>
      <span className="lj-ink" style={{ background: entry.stampColor }} aria-hidden="true" />
      <PassportStamp
        uid={`cap-${uid}`}
        title="SUDAH DATANG"
        place={entry.venueName}
        date={entry.capAt || entry.visitDate}
        color={entry.stampColor}
        shape="circle"
        rotate={rotate}
      />
    </div>
  );
}

function sealPath(r1, r2, n = 18) {
  const pts = [];
  for (let i = 0; i < n * 2; i += 1) {
    const a = (Math.PI / n) * i - Math.PI / 2;
    const r = i % 2 === 0 ? r1 : r2;
    pts.push(`${(50 + Math.cos(a) * r).toFixed(2)},${(50 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

function starPath(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const len = i % 2 === 0 ? r : r * 0.46;
    pts.push(`${(cx + Math.cos(a) * len).toFixed(2)},${(cy + Math.sin(a) * len).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** Badge bawaan: segel bergerigi berwarna, nomor misi, dan bintang. */
function DefaultBadge({ color, index, done }) {
  const c = done ? color : GHOST;
  return (
    <svg viewBox="0 0 100 100" className="lj-badge-svg" aria-hidden="true">
      <path d={sealPath(48, 43)} fill={done ? c : 'none'} stroke={c} strokeWidth={done ? 0 : 1.6} strokeDasharray={done ? '' : '3 3'} />
      <circle cx="50" cy="50" r="34" fill={done ? '#fff' : 'none'} opacity={done ? 0.95 : 1} stroke={c} strokeWidth="1.4" strokeDasharray={done ? '' : '2 3'} />
      <circle cx="50" cy="50" r="29" fill={done ? c : 'none'} opacity={done ? 0.14 : 1} />
      <path d={starPath(50, 37, 9)} fill={c} opacity={done ? 1 : 0.6} />
      <text x="50" y="66" textAnchor="middle" fontSize="17" fontWeight="900" fill={c} fontFamily="'Montserrat', sans-serif">M{index + 1}</text>
    </svg>
  );
}

/**
 * Badge misi. Klik (bila onToggle ada) = fasilitator menstempel / melepas.
 * Misi di luar program tampil samar dengan keterangan "program lain".
 */
export function MissionBadge({ mission, index, onToggle, busy = false, live = false, compact = false, preview = false }) {
  // preview: tampil berwarna (contoh badge) tanpa tanda sudah/belum didapat.
  const done = Boolean(mission.done) || preview;
  const outside = mission.inProgram === false;
  const clickable = Boolean(onToggle);
  const rot = done ? ((index * 37 + 11) % 16) - 8 : 0;
  const body = (
    <>
      <span className={`lj-badge-art ${done && live ? 'is-pressing' : ''}`} style={{ '--rot': `${rot}deg` }}>
        {mission.badgeUrl ? (
          <img src={api.publicAssetUrl(mission.badgeUrl)} alt="" loading="lazy" />
        ) : (
          <DefaultBadge color={mission.color} index={index} done />
        )}
        {!done ? <span className="lj-badge-lock"><LockIcon size="0.9em" /></span> : null}
        {done && !preview ? <span className="lj-badge-ok"><CheckIcon size="0.7em" /></span> : null}
      </span>
      <span className="lj-badge-name">{mission.badgeName || mission.name}</span>
      {done && Number(mission.doneCount) >= 2 ? <small className="lj-badge-x">x{mission.doneCount}</small> : null}
      {!compact ? <small className="lj-badge-mission">{mission.name}</small> : null}
      {done && mission.stampedAt && !compact ? <small className="lj-badge-time">{shortTime(mission.stampedAt)}</small> : null}
    </>
  );
  const cls = `lj-badge ${done ? 'is-done' : 'is-empty'} ${outside ? 'is-outside' : ''} ${clickable ? 'is-clickable' : ''} ${busy ? 'is-busy' : ''}`;
  if (clickable) {
    return (
      <button
        type="button"
        className={cls}
        onClick={(e) => { e.stopPropagation(); onToggle(mission); }}
        disabled={busy}
        aria-pressed={done}
        aria-label={`${done ? 'Lepas' : 'Stempel'} badge ${mission.badgeName || mission.name}`}
      >
        {body}
      </button>
    );
  }
  return <div className={cls} aria-label={`Badge ${mission.badgeName || mission.name}: ${done ? 'sudah' : 'belum'} didapat`}>{body}</div>;
}

/**
 * Badge misi kecil (tanpa teks) untuk halaman buku. Statis: tanpa tooltip,
 * tanpa hover, tanpa klik, karena buku Eduventure Journey bersifat baca/cetak.
 */
export function MiniBadge({ mission, index, done }) {
  const name = mission.badgeName || mission.name;
  return (
    <span className={`lj-mini-badge ${done ? 'is-done' : 'is-empty'}`} role="img" aria-label={`Badge ${name}: ${done ? 'sudah' : 'belum'} didapat`}>
      {/* Gambarnya sama; yang belum didapat dibuat abu-abu lewat CSS. */}
      {mission.badgeUrl ? (
        <img src={api.publicAssetUrl(mission.badgeUrl)} alt="" />
      ) : (
        <DefaultBadge color={mission.color} index={index} done />
      )}
    </span>
  );
}

/** Cap Digital Selesai (stempel digital saat seluruh misi program terpenuhi). */
export function DigitalFinishStamp({ date = '', color = '#0d7a3e', className = '' }) {
  return (
    <div className={`lj-done-stamp ${className}`} style={{ '--done-color': color }} aria-label="Selesai">
      <div className="lj-done-stamp-inner">
        <strong>SELESAI</strong>
        <small>{date ? formatLong(date) : 'MISI TUNTAS'}</small>
      </div>
    </div>
  );
}

/** Medali Badge Wisata kecil/utama (tanpa teks). */
export function MiniMedal({ color, earned, label = '' }) {
  const c = earned ? color : GHOST;
  return (
    <svg viewBox="0 0 120 140" className={`lj-mini-medal ${earned ? 'is-earned' : ''}`} role="img" aria-label={label}>
      <path d="M38 6 L58 58 L46 62 L34 40 L18 44 Z" fill={earned ? c : 'none'} stroke={c} strokeWidth="3" strokeDasharray={earned ? '' : '5 4'} opacity={earned ? 0.85 : 1} />
      <path d="M82 6 L62 58 L74 62 L86 40 L102 44 Z" fill={earned ? c : 'none'} stroke={c} strokeWidth="3" strokeDasharray={earned ? '' : '5 4'} opacity={earned ? 0.7 : 1} />
      <circle cx="60" cy="88" r="44" fill={earned ? c : 'none'} stroke={c} strokeWidth="3.4" strokeDasharray={earned ? '' : '6 5'} />
      <path d={starPath(60, 88, 22)} fill={earned ? '#fff' : c} opacity={earned ? 1 : 0.45} />
    </svg>
  );
}

/** Badge Wisata Besar (menandakan sudah datang ke tempat wisata + hitungan 2x/lebih + Cap Digital Selesai). */
export function ProgramMedal({ name, color, earned, visitCount = 1, sub = '', finishedDate = '', showDoneStamp = false }) {
  const c = earned ? color : GHOST;
  const repeats = Number(visitCount) || (earned ? 1 : 0);
  return (
    <div className={`lj-medal ${earned ? 'is-earned' : 'is-empty'}`}>
      <div style={{ position: 'relative', flex: 'none' }}>
        <svg viewBox="0 0 120 140" aria-hidden="true">
          <path d="M38 6 L58 58 L46 62 L34 40 L18 44 Z" fill={earned ? c : 'none'} stroke={c} strokeWidth="2" strokeDasharray={earned ? '' : '4 3'} opacity={earned ? 0.85 : 1} />
          <path d="M82 6 L62 58 L74 62 L86 40 L102 44 Z" fill={earned ? c : 'none'} stroke={c} strokeWidth="2" strokeDasharray={earned ? '' : '4 3'} opacity={earned ? 0.7 : 1} />
          <circle cx="60" cy="88" r="44" fill={earned ? c : 'none'} stroke={c} strokeWidth="2.4" strokeDasharray={earned ? '' : '5 4'} />
          <circle cx="60" cy="88" r="35" fill={earned ? '#fff' : 'none'} opacity={earned ? 0.18 : 1} stroke={earned ? '#fff' : c} strokeWidth="1.6" />
          <path d={starPath(60, 88, 20)} fill={earned ? '#fff' : c} opacity={earned ? 1 : 0.45} />
        </svg>
        {repeats >= 2 ? (
          <span className="jb-visit-count" style={{ right: '-0.3em', top: '-0.2em', fontSize: '0.85em', minWidth: '2.1em', height: '2.1em', borderWidth: '0.14em' }}>
            {repeats}x
          </span>
        ) : null}
      </div>
      <div className="lj-medal-text">
        <small>{earned ? (repeats >= 2 ? `${repeats}x` : 'Sudah Datang') : 'Badge Wisata'}</small>
        <strong>{name || 'Badge Wisata'}</strong>
        {sub ? <span>{sub}</span> : null}
      </div>
      {showDoneStamp ? <DigitalFinishStamp date={finishedDate} color="#0d7a3e" /> : null}
    </div>
  );
}

/**
 * Ikon pengganti logo wisata (tanpa teks) bila wisata belum punya logo.
 * Dipakai di halaman Destinasi Wisata dan kop halaman wisata.
 */
export function VenueMarkIcon({ color = '#4e1d69' }) {
  return (
    <svg viewBox="0 0 48 48" className="jb-venue-mark" aria-hidden="true" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 38 L18 20 L26 30 L31 24 L42 38 Z" />
      <circle cx="34" cy="13" r="4" />
      <line x1="6" y1="42" x2="42" y2="42" />
    </svg>
  );
}

/**
 * Tanda air logo Kidversa ungu. Hanya untuk panel fasilitator (lembar tunggal);
 * buku Eduventure Journey Digital tidak memakai tanda air (halaman isi putih polos).
 */
export function PaperMark() {
  return <img className="lj-watermark" src={logoUngu} alt="" aria-hidden="true" />;
}

/** Halaman Surat Izin Petualang (SIP) satu kunjungan wisata (tanpa paket/program dan tanpa tanda tangan). */
export function SipSheet({ entry, uid, live = false, onCap = null, capBusy = false }) {
  const time = entry.startTime ? `${hhmm(entry.startTime)}${entry.endTime ? ` - ${hhmm(entry.endTime)}` : ''}` : '';
  const rules = (entry.sipRules || []).slice(0, 4);
  const wahanaCount = (entry.missions || []).length;
  return (
    <div className={`lj-sheet lj-sip ${entry.capStamped ? 'is-stamped' : ''}`} style={{ '--accent': entry.stampColor }}>
      <div className="lj-sip-head">
        <div>
          <span className="lj-kicker">Surat Izin Petualang</span>
          <h3>{entry.venueName}</h3>
        </div>
        <span className="lj-sip-no">{entry.sipNo}</span>
      </div>

      <dl className="lj-sip-fields" style={{ marginTop: '0.8em' }}>
        <div className="is-wide"><dt>Pemegang izin</dt><dd>{entry.holderName}{entry.holderAge !== undefined && entry.holderAge !== null ? ` · ${entry.holderAge} th` : ''}</dd></div>
        <div><dt>Tanggal</dt><dd>{formatLong(entry.visitDate)}</dd></div>
        <div><dt>Sesi</dt><dd>{time || '-'}</dd></div>
        <div><dt>Wahana wisata</dt><dd>{wahanaCount ? `${wahanaCount} wahana` : 'Kunjungan wisata'}</dd></div>
        <div><dt>Status</dt><dd>{entry.capAt ? (entry.venueVisitCount >= 2 ? `${entry.venueVisitCount}x` : 'Sudah datang') : entry.stateLabel}</dd></div>
      </dl>

      <div className="lj-sip-body">
        <ol className="lj-sip-rules">
          {rules.map((r, i) => <li key={i}>{r}</li>)}
        </ol>
        <div className="lj-sip-capbox">
          {onCap && !entry.capStamped ? (
            <button type="button" className="lj-cap-btn" onClick={(e) => { e.stopPropagation(); onCap(entry); }} disabled={capBusy}>
              <ProgramCap entry={entry} uid={uid} stamped={false} />
              <span className="lj-cap-cta">{capBusy ? 'Menstempel...' : 'Stempel sudah datang'}</span>
            </button>
          ) : (
            <ProgramCap entry={entry} uid={uid} stamped={entry.capStamped} live={live} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Halaman belakang putih polos: badge misi setiap wahana wisata, Badge Wisata Besar (sudah datang + 2x/lebih), & Cap Digital Selesai. */
export function BadgeSheet({ entry, live = false, onToggle = null, busyId = null }) {
  const allMissions = entry.missions || [];
  const totalCount = allMissions.length;
  const doneCount = allMissions.filter((m) => m.done).length;
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;
  const visits = entry.venueVisitCount || (entry.capStamped ? 1 : 0);
  const completedAll = Boolean(entry.badgeEarned || (totalCount > 0 && doneCount === totalCount && entry.capStamped));
  return (
    <div className="lj-sheet lj-badges is-plain-white" style={{ '--accent': entry.badgeColor || entry.stampColor }}>
      <div className="lj-badges-head">
        <span className="lj-kicker">Halaman Belakang · Badge Misi Semua Wahana</span>
        <h3>{entry.venueName}</h3>
        {totalCount ? (
          <div className="lj-progress" aria-label={`${doneCount} dari ${totalCount} misi wahana`}>
            <span style={{ width: `${pct}%` }} />
            <em>{doneCount}/{totalCount} misi wahana selesai</em>
          </div>
        ) : null}
      </div>

      {allMissions.length ? (
        <div className={`lj-badge-grid n-${Math.min(allMissions.length, 6)}`}>
          {allMissions.map((m, i) => (
            <MissionBadge
              key={m.id}
              mission={m}
              index={i}
              live={live}
              onToggle={onToggle && entry.capStamped ? onToggle : null}
              busy={busyId === m.id}
            />
          ))}
        </div>
      ) : (
        <div className="lj-badge-none">
          <p>Belum ada wahana/misi terdaftar di tempat wisata ini.</p>
        </div>
      )}

      <ProgramMedal
        name={entry.venueName}
        color={entry.badgeColor || entry.stampColor}
        earned={Boolean(entry.capStamped || entry.badgeEarned)}
        visitCount={visits}
        showDoneStamp={completedAll}
        finishedDate={entry.badgeAt || entry.capAt || entry.visitDate}
        sub={completedAll
          ? `Semua misi wahana selesai · ${formatLong(entry.badgeAt || entry.visitDate)}`
          : entry.capStamped
            ? (visits >= 2 ? `${visits}x` : `Hadir pada ${formatLong(entry.visitDate)}`)
            : 'Badge terbuka saat datang ke tempat wisata'}
      />
    </div>
  );
}

export { stampDate };
