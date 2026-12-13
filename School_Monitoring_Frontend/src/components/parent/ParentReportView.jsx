import React from 'react';
import ParentFeatureProgress, { useJourney } from './ParentFeatureProgress.jsx';

/**
 * ParentReportView - ringkasan petualangan anak dari fitur Kidversa:
 *   - Eduventure Journey Digital: cap kunjungan wisata
 *   - Badge misi yang diberikan fasilitator di setiap pos
 *   - Koleksi kartu Surat Izin Petualang
 *
 * Koleksi Surat Izin Petualang ada di halaman sendiri (ParentSipView).
 */
export default function ParentReportView({ auth, child, onGo }) {
  const journey = useJourney(auth);
  const firstName = String((child && child.name) || 'Anak').split(' ')[0];

  return (
    <main className="page parent-page">
      <section className="parent-hero">
        <div className="parent-hero-text">
          <span className="parent-hero-eyebrow">Ringkasan</span>
          <h1>{child ? child.name : 'Anak'}</h1>
          <p>{child && child.className ? `Kelas ${child.className}` : ''}{child && child.schoolName ? ` · ${child.schoolName}` : ''}</p>
        </div>
      </section>
      <ParentFeatureProgress book={journey.book} error={journey.error} firstName={firstName} onGo={onGo} />
    </main>
  );
}
