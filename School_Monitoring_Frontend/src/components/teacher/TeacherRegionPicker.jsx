import React, { useEffect, useState } from 'react';
import api from '../../api/client.js';
import RegionAutocomplete from '../common/RegionAutocomplete.jsx';

/**
 * TeacherRegionPicker - guru memilih wilayah kerja, wisata edukasi
 * di wilayahnya, dan topik keahlian. Dipakai saat daftar dan di dashboard.
 *
 * value: { province, city, preferredVenueId, selectedTopics: [code] }
 * onChange(nextValue)
 *
 * Data wisata & topik berasal dari endpoint publik, jadi aman dipakai
 * di halaman mana pun.
 */
export default function TeacherRegionPicker({ value, onChange, idPrefix = 'frp' }) {
  const v = value || {};
  const topicsSelected = Array.isArray(v.selectedTopics) ? v.selectedTopics : [];
  const [venues, setVenues] = useState([]);
  const [showNearby, setShowNearby] = useState(false);
  const [topics, setTopics] = useState([]);
  const [loadingVenues, setLoadingVenues] = useState(false);

  const set = (patch) => onChange({ ...v, ...patch });

  useEffect(() => {
    const controller = new AbortController();
    setLoadingVenues(true);
    api.publicVenues(showNearby || !v.province ? {} : { province: v.province }, controller.signal)
      .then((d) => setVenues(d.venues || []))
      .catch(() => setVenues([]))
      .finally(() => setLoadingVenues(false));
    return () => controller.abort();
  }, [v.province, showNearby]);

  useEffect(() => {
    const controller = new AbortController();
    api.educationTopics(v.province || '', controller.signal)
      .then((d) => setTopics(d.topics || []))
      .catch(() => setTopics([]));
    return () => controller.abort();
  }, [v.province]);

  function toggleTopic(code) {
    set({ selectedTopics: topicsSelected.includes(code) ? topicsSelected.filter((c) => c !== code) : [...topicsSelected, code] });
  }

  return (
    <div className="frp">
      <div className="frp-block">
        <div className="frp-title"><span>1</span> Wilayah kerja</div>
        <RegionAutocomplete
          id={`${idPrefix}-city`}
          withProvince
          value={v.city || ''}
          province={v.province || ''}
          label="Kota / kabupaten tempat Anda bisa ditempatkan"
          onChange={({ city, province }) => set({ city, province, preferredVenueId: province !== v.province ? null : v.preferredVenueId })}
        />
      </div>

      <div className="frp-block">
        <div className="frp-title"><span>2</span> Wisata edukasi pilihan</div>
        <p className="hint" style={{ marginTop: 0 }}>
          {v.province && !showNearby ? `Wisata mitra di ${v.province}.` : 'Semua wisata mitra Kidversa.'} Pilih satu yang paling dekat atau paling Anda minati.
        </p>
        {loadingVenues ? <div className="frp-empty">Memuat daftar wisata...</div> : null}
        {!loadingVenues && venues.length === 0 ? (
          <div className="frp-empty">
            Belum ada wisata mitra di wilayah ini.
            {!showNearby ? <button type="button" className="auth-link" onClick={() => setShowNearby(true)} style={{ marginLeft: 6 }}>Lihat wilayah lain</button> : null}
          </div>
        ) : null}
        <div className="frp-venues" role="radiogroup" aria-label="Wisata pilihan">
          {venues.map((venue) => {
            const on = Number(v.preferredVenueId) === Number(venue.id);
            return (
              <button
                key={venue.code}
                type="button"
                role="radio"
                aria-checked={on}
                className={`frp-venue ${on ? 'is-on' : ''}`}
                onClick={() => set({ preferredVenueId: on ? null : venue.id })}
              >
                <span className={`mbr-radio ${on ? 'is-on' : ''}`} aria-hidden="true" />
                <span className="frp-venue-text">
                  <strong>{venue.name}</strong>
                  <small>{[venue.kind, venue.city].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            );
          })}
        </div>
        {v.province && venues.length > 0 ? (
          <button type="button" className="auth-link" onClick={() => setShowNearby((x) => !x)}>
            {showNearby ? `Tampilkan hanya wisata di ${v.province}` : 'Lihat juga wilayah sekitar'}
          </button>
        ) : null}
      </div>

      <div className="frp-block">
        <div className="frp-title"><span>3</span> Topik yang Anda kuasai</div>
        <p className="hint" style={{ marginTop: 0 }}>Centang satu atau lebih. &ldquo;Disarankan&rdquo; berarti cocok untuk wilayah Anda.</p>
        <div className="frp-topics">
          {topics.map((t) => {
            const on = topicsSelected.includes(t.code);
            return (
              <button
                key={t.code}
                type="button"
                className={`frp-topic ${on ? 'is-on' : ''}`}
                aria-pressed={on}
                onClick={() => toggleTopic(t.code)}
              >
                <span className="frp-check" aria-hidden="true">
                  {on ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg> : null}
                </span>
                <span className="frp-topic-text">
                  <strong>{t.name}{t.regionSpecific && t.recommended && v.province ? <em className="frp-rec">Disarankan</em> : null}</strong>
                  <small>{t.description}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
