import React from 'react';
import SipCardCollection from '../sip/SipCardCollection.jsx';

/**
 * ParentSipView - halaman "Surat Izin Petualang" di portal orang tua.
 * Halaman sendiri, terpisah dari Laporan Perkembangan: berisi koleksi kartu
 * SIP anak, satu kartu untuk setiap wisata (kunjungan ulang tidak menambah kartu).
 */
export default function ParentSipView({ auth, child, onGo }) {
  const firstName = String((child && child.name) || 'Anak').split(' ')[0];
  return (
    <main className="page parent-page">
      <section className="parent-hero is-slim">
        <div className="parent-hero-text">
          <span className="parent-hero-eyebrow">Surat Izin Petualang</span>
          <h1>Koleksi kartu {firstName}</h1>
          <p>Satu wisata satu kartu. Kunjungan ulang menambah angka x2, x3 di badge.</p>
        </div>
      </section>

      <SipCardCollection
        auth={auth}
        childName={child ? child.name : ''}
        title="Kartu yang sudah didapat"
        action={onGo ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onGo('eduventure-journey')}>Buka Eduventure Journey Digital</button>
        ) : null}
      />
    </main>
  );
}
