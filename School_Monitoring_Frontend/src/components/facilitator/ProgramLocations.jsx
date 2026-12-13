import React from 'react';
import { fullDate, parseDay } from './FxParts.jsx';

/**
 * Bagian lokasi untuk halaman Program Fasilitator.
 *   - Eduventure  : sekolah datang ke lokasi wisata mitra. Lokasi TETAP.
 *   - School Visit: tim datang ke sekolah pemesan, berkeliling dari sekolah ke sekolah.
 */

export const PROGRAM_TYPES = {
  eduventure: {
    label: 'Eduventure',
    short: 'Lokasi tetap',
    lead: 'Sekolah datang ke lokasi wisata mitra. Tempatnya tetap, jadwal mengikuti pemesanan sekolah.',
  },
  schoolvisit: {
    label: 'School Visit',
    short: 'Datang ke sekolah',
    lead: 'Tim datang langsung ke sekolah pemesan dan berkeliling dari satu sekolah ke sekolah lain.',
  },
};

/** Jarak garis lurus (km) antara dua titik. */
export function distanceKm(a, b) {
  if (!a || !b) return null;
  const nums = [a.lat, a.lng, b.lat, b.lng].map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [lat1, lng1, lat2, lng2] = nums;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function distanceLabel(km, approx) {
  if (km === null || km === undefined) return null;
  if (km < 1) return 'Kurang dari 1 km';
  const rounded = km < 20 ? Math.round(km) : Math.round(km / 5) * 5;
  return `${approx ? 'Sekitar ' : ''}${rounded.toLocaleString('id-ID')} km`;
}

function shortDate(value) {
  const d = parseDay(value);
  return d ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : null;
}

export function dateRangeLabel(from, to) {
  if (!from) return 'Tanggal belum ditentukan';
  if (!to || String(to).slice(0, 10) === String(from).slice(0, 10)) return fullDate(from);
  return `${shortDate(from)} - ${fullDate(to)}`;
}

function TypeTag({ type }) {
  return type === 'schoolvisit'
    ? <span className="fx-tag is-sv">School Visit</span>
    : <span className="fx-tag">Eduventure</span>;
}

/* ------------------------------------------------------------------ */
/* Rekomendasi lokasi terdekat                                         */
/* ------------------------------------------------------------------ */
export function NearestPrograms({ origin, items, geo, onUseMyLocation, onResetLocation, onPick }) {
  const hasOrigin = Boolean(origin);
  return (
    <section className="fx-card fx-near">
      <div className="fx-card-head">
        <div>
          <h2>Rekomendasi lokasi terdekat</h2>
          <span className="fx-muted">
            {hasOrigin
              ? <>Dihitung dari <strong>{origin.label}</strong>{origin.approx ? ' (perkiraan titik kota)' : ''}.</>
              : 'Pilih titik awal agar program terdekat bisa diurutkan.'}
          </span>
        </div>
        <div className="fx-near-actions">
          {geo.active ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onResetLocation}>Pakai wilayah tugas</button>
          ) : null}
          <button type="button" className="btn btn-primary btn-sm" disabled={geo.busy} onClick={onUseMyLocation}>
            {geo.busy ? 'Mencari lokasi...' : geo.active ? 'Perbarui lokasi saya' : 'Pakai lokasi saya'}
          </button>
        </div>
      </div>
      {geo.error ? <div className="alert alert-warn" style={{ marginBottom: 12 }}>{geo.error}</div> : null}

      {items.length === 0 ? (
        <div className="fx-empty"><strong>Belum ada lokasi program</strong>Lokasi akan muncul setelah program aktif.</div>
      ) : (
        <div className="fx-near-grid">
          {items.map((it, idx) => (
            <button
              key={it.key}
              type="button"
              className={`fx-near-item ${it.type === 'schoolvisit' ? 'is-sv' : ''}`}
              onClick={() => onPick(it)}
            >
              <span className="fx-near-rank">{idx + 1}</span>
              <span className="fx-near-body">
                <span className="fx-tags">
                  <TypeTag type={it.type} />
                  {it.type === 'schoolvisit' ? <span className="fx-tag is-sv-soft">Datang ke sekolah</span> : <span className="fx-tag is-ok">Lokasi tetap</span>}
                </span>
                <strong>{it.title}</strong>
                <span className="fx-muted">{it.subtitle}</span>
              </span>
              <span className="fx-near-dist">
                {distanceLabel(it.km, it.approx) || 'Jarak belum diketahui'}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Pilihan jenis program                                               */
/* ------------------------------------------------------------------ */
export function ProgramTypeSwitch({ value, onChange, counts }) {
  return (
    <div className="fx-type-switch" role="tablist" aria-label="Jenis program">
      {Object.entries(PROGRAM_TYPES).map(([key, t]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          className={`fx-type-opt ${value === key ? 'is-active' : ''} ${key === 'schoolvisit' ? 'is-sv' : ''}`}
          onClick={() => onChange(key)}
        >
          <span className="fx-type-top">
            <strong>{t.label}</strong>
            <span className="fx-count">{counts[key] || 0}</span>
          </span>
          <span className="fx-type-short">{t.short}</span>
          <span className="fx-type-lead">{t.lead}</span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel School Visit (datang ke sekolah)                              */
/* ------------------------------------------------------------------ */
function money(v) {
  return `Rp ${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
}

export function SchoolVisitPanel({ programs, stops }) {
  return (
    <>
      <div className="fx-sv-head">
        <h3>Program School Visit <span className="fx-count">{programs.length}</span></h3>
        <span className="fx-muted">Dilaksanakan di sekolah pemesan</span>
      </div>
      {programs.length === 0 ? (
        <div className="fx-empty"><strong>Belum ada program School Visit</strong>Admin sedang menyiapkannya.</div>
      ) : (
        <div className="fx-catalog">
          {programs.map((p) => (
            <article key={p.id} className="fx-offer is-sv">
              <span className="fx-tags">
                <span className="fx-tag is-sv">School Visit</span>
                {p.categoryLabel ? <span className="fx-tag is-sv-soft">{p.categoryLabel}</span> : null}
              </span>
              <h3>{p.title}</h3>
              {p.description ? <span className="fx-muted">{p.description}</span> : null}
              <div className="fx-offer-foot">
                <span className="fx-muted">
                  {[`${p.durationMinutes} menit`, p.maxParticipants ? `maks. ${p.maxParticipants} anak` : null].filter(Boolean).join(' · ')}
                </span>
                <a className="btn btn-ghost btn-sm" href="/fasilitator">Lihat tugas</a>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="fx-sv-head">
        <h3>Sekolah yang menunggu kunjungan</h3>
        <span className="fx-muted">Diurutkan dari yang terdekat</span>
      </div>
      <SchoolVisitStops stops={stops} />
    </>
  );
}

/** Daftar kota/sekolah yang menunggu kunjungan School Visit, urut terdekat. */
export function SchoolVisitStops({ stops }) {
  return (
    <>
      {stops.length === 0 ? (
        <div className="fx-empty"><strong>Belum ada permintaan sekolah</strong>Daftar muncul saat sekolah memesan School Visit.</div>
      ) : (
        <ol className="fx-route">
          {stops.map((s) => (
            <li key={s.city} className="fx-route-stop">
              <span className="fx-route-dot" aria-hidden="true" />
              <div className="fx-route-body">
                <div className="fx-route-top">
                  <strong>{s.city}</strong>
                  <span className={`fx-tag ${s.hasScheduled ? 'is-ok' : 'is-sv-soft'}`}>{s.hasScheduled ? 'Terjadwal' : 'Menunggu jadwal'}</span>
                </div>
                <span className="fx-muted">
                  {[s.province, `${s.requestCount} sekolah`, s.participants ? `${s.participants} anak` : null].filter(Boolean).join(' · ')}
                </span>
                {s.programTitles.length ? <span className="fx-muted">{s.programTitles.join(', ')}</span> : null}
              </div>
              <div className="fx-route-side">
                <strong>{distanceLabel(s.km, s.approx) || '-'}</strong>
                <span className="fx-muted">{dateRangeLabel(s.earliestDate, s.latestDate)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
