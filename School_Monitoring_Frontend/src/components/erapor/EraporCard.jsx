import React from 'react';
import api from '../../api/client.js';
import '../../styles/rapor-sv.css';

/**
 * Rapor Petualangan School Visit di layar: susunannya sama dengan PDF A4
 * yang diunduh. Bintang 0-5 (bisa setengah) dihitung dari tingkat rubrik
 * yang dipilih fasilitator; badge didapat bila bintang mencapai batas Admin.
 */

function longDate(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

function initials(text) {
  return String(text || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

const STAR_PATH = 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z';

export function fmtStars(n) {
  return String(Math.round((Number(n) || 0) * 2) / 2).replace('.', ',');
}

/** Bintang 0-5 dengan setengah bintang. */
export function Stars({ value }) {
  const v = Math.max(0, Math.min(5, Math.round((Number(value) || 0) * 2) / 2));
  return (
    <span className="rsv-stars" role="img" aria-label={`${fmtStars(v)} dari 5 bintang`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className="rsv-star">
          <svg viewBox="0 0 24 24" aria-hidden="true" className={i <= v ? 'is-on' : ''}><path d={STAR_PATH} /></svg>
          {i - 0.5 === v ? (
            <svg viewBox="0 0 24 24" aria-hidden="true" className="is-on rsv-half"><path d={STAR_PATH} /></svg>
          ) : null}
        </span>
      ))}
    </span>
  );
}

function closingLine(report) {
  const name = String(report.child.name || '').trim().split(/\s+/)[0] || 'Petualang';
  const total = report.missions.length;
  const got = report.badgesEarned || 0;
  if (!total) return `Terima kasih sudah ikut School Visit, ${name}.`;
  if (got === total) return `Semua ${total} badge sudah kamu kumpulkan, ${name}. Ceritakan petualanganmu di rumah, ya!`;
  if (got > 0) return `Kamu sudah mengumpulkan ${got} dari ${total} badge. Badge berikutnya menunggumu di petualangan selanjutnya!`;
  return `Kamu sudah berani mencoba semua misi, ${name}. Badge pertamamu menunggu di petualangan berikutnya!`;
}

export default function EraporCard({ report }) {
  if (!report) return null;
  const missions = report.missions || [];
  return (
    <article className="rsv" aria-label={`Rapor Petualangan ${report.child.name}`}>
      <header className="rsv-top">
        <span className="rsv-doc">Rapor Petualangan</span>
        <span>Kidversa School Visit · {longDate(report.date)}</span>
      </header>

      <section className="rsv-hero">
        <div className="rsv-hero-text">
          <span className="rsv-hello">Selamat,</span>
          <strong>{report.child.name}!</strong>
          <p>{report.programTitle}</p>
          <small>{[report.schoolName, report.child.className ? `Kelas ${report.child.className}` : ''].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="rsv-medal" aria-label={`${report.totalStars} dari ${report.maxStars} bintang`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" /></svg>
          <b>{fmtStars(report.totalStars)}</b>
          <span>dari {report.maxStars} bintang</span>
        </div>
      </section>

      <h3 className="rsv-title">Bintang tiap misi</h3>
      <ul className="rsv-missions">
        {missions.map((m) => (
          <li key={m.id}>
            <div>
              <strong>{m.name}</strong>
              {m.assessed || m.stars ? <small>{m.criteria || m.label}</small> : null}
            </div>
            <Stars value={m.stars} />
          </li>
        ))}
      </ul>

      <h3 className="rsv-title">
        Badge yang kamu kumpulkan <span>{report.badgesEarned || 0} dari {missions.length}</span>
      </h3>
      <ul className="rsv-badges">
        {missions.map((m) => (
          <li key={m.id} className={m.badgeEarned ? 'is-earned' : ''}>
            <span className="rsv-badge" style={{ '--badge': m.badgeColor || '#4e1d69' }}>
              {m.badgeUrl
                ? <img src={api.schoolVisitPhotoUrl(m.badgeUrl)} alt="" />
                : <i>{initials(m.badgeName || m.name)}</i>}
            </span>
            <strong>{m.badgeName || m.name}</strong>
            <small>{m.badgeEarned ? 'Didapat' : `Butuh ${m.badgeMinStars || 3} bintang`}</small>
          </li>
        ))}
      </ul>

      <p className="rsv-closing">{closingLine(report)}</p>

      <footer className="rsv-foot">
        <span>Bintang 0 sampai 5 (bisa setengah) dihitung dari rubrik tiap misi.</span>
        <span>Fasilitator: {report.guideName || '-'}</span>
      </footer>
    </article>
  );
}
