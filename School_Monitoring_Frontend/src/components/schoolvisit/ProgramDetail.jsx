import React from 'react';
import StarRating from '../common/StarRating.jsx';

/**
 * ProgramDetail - halaman detail satu topik Kidversa School Visit.
 * Ringkas: inti topik, harga, kegiatan, yang didapat peserta, dan misi
 * berbintang. Satu tombol utama: Pilih topik ini.
 */

export default function ProgramDetail({ program, onBack, onChoose, chooseLabel = 'Pilih topik ini', chooseHref = null }) {
  if (!program) return null;
  const activities = program.activities || [];
  const missions = program.missions || [];
  const benefits = program.benefits || [];

  const ChooseButton = ({ block = false }) => (chooseHref ? (
    <a className={`btn btn-primary ${block ? 'btn-block' : ''}`} href={chooseHref}>{chooseLabel}</a>
  ) : (
    <button type="button" className={`btn btn-primary ${block ? 'btn-block' : ''}`} onClick={() => onChoose(program)}>{chooseLabel}</button>
  ));

  return (
    <div className="pd" style={{ '--topic': program.categoryColor || 'var(--purple)' }}>
      <button type="button" className="pd-back" onClick={onBack}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Semua topik
      </button>

      <section className="pd-hero">
        <div className="pd-hero-main">
          <span className="pd-cat">{program.categoryLabel || 'Topik Kidversa'}</span>
          <h2>{program.title}</h2>
          <p>{program.description}</p>
          <ul className="pd-facts">
            <li><strong>{program.durationMinutes} menit</strong><span>Durasi</span></li>
            <li><strong>{program.audience || 'Siswa'}</strong><span>Sasaran</span></li>
            <li><strong>Maks. {program.maxParticipants}</strong><span>Peserta</span></li>
            <li><strong>{missions.length} misi</strong><span>Dinilai bintang</span></li>
          </ul>
        </div>
        <aside className="pd-price">
          <span>Tim Kidversa datang ke lokasi Anda</span>
          <small>Total biaya dihitung setelah jadwal dan peserta diisi.</small>
          <ChooseButton block />
        </aside>
      </section>

      <div className="pd-grid">
        <section className="pd-card">
          <h3>Susunan kegiatan</h3>
          <ol className="pd-steps">
            {activities.map((a, i) => (
              <li key={`${a.no || i}-${a.activity}`}>
                <span className="pd-step-time">{a.durationMinutes || parseInt(a.duration, 10) || 15}'</span>
                <div>
                  <strong>{a.activity}</strong>
                  {a.detail && a.detail !== '-' ? <small>{a.detail}</small> : null}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="pd-side">
          {benefits.length ? (
            <section className="pd-card">
              <h3>Yang didapat peserta</h3>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>No</th><th>Benefit Peserta</th></tr>
                  </thead>
                  <tbody>
                    {benefits.map((b, idx) => (
                      <tr key={b}>
                        <td>{idx + 1}</td>
                        <td>{b}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {missions.length ? (
            <section className="pd-card">
              <h3>Misi berbintang</h3>
              <p className="pd-sub">Dinilai 1-5 bintang per misi.</p>
              <ul className="pd-missions">
                {missions.map((m) => (
                  <li key={m.id}>
                    <span>{m.name}</span>
                    <StarRating value={5} size={12} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      <div className="pd-bar">
        <div>
          <strong>{program.durationMinutes} menit</strong>
          <span>di lokasi Anda</span>
        </div>
        <ChooseButton />
      </div>
    </div>
  );
}
