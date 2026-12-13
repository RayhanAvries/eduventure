import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import VenueAddonsPanel from './VenueAddonsPanel.jsx';
import '../../styles/venue-simple.css';

/**
 * VenuePackagesPanel - Program Wisata (hanya pemilik).
 *
 * Program wisata khusus rombongan sekolah (tidak untuk keluarga). Satu program
 * berisi daftar wahana yang diikuti siswa, harga per siswa, dan jumlah siswa.
 * Pengaturan tambahan (hari tersedia, Badge Wisata, aturan SIP, yang didapatkan)
 * disimpan di bagian "Pengaturan lain" agar formulir utama tetap ringkas.
 * Daftar wahana kosong di server berarti program mencakup semua wahana.
 */

const CAP_COLORS = ['#5B2A86', '#0F766E', '#B45309', '#1D4ED8', '#BE185D', '#15803D', '#7C3AED', '#C2410C'];

const DAY_CHOICES = [
  { key: 1, label: 'Sen' },
  { key: 2, label: 'Sel' },
  { key: 3, label: 'Rab' },
  { key: 4, label: 'Kam' },
  { key: 5, label: 'Jum' },
  { key: 6, label: 'Sab' },
  { key: 0, label: 'Min' },
];

const EMPTY = {
  id: null,
  name: '',
  code: '',
  duration: 120,
  price: 0,
  minStudents: 10,
  maxStudents: 200,
  description: '',
  posts: [],
  benefits: [],
  status: 'active',
  minLeadDays: 3,
  adultPrice: 0,
  missionIds: [],
  stampColor: '',
  badgeName: '',
  badgeColor: '',
  sipRules: [],
  availableDays: [],
};

function formatRupiah(value) {
  return `Rp${Number(value || 0).toLocaleString('id-ID')}`;
}

/** Daftar teks sederhana (aturan SIP, yang didapatkan). */
function TextList({ rows, onChange, placeholder, addLabel }) {
  return (
    <div className="vs-slots">
      {rows.map((text, i) => (
        <div key={i} className="vs-slot">
          <input className="input vs-grow" value={text} placeholder={placeholder}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? e.target.value : r)))} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(rows.filter((_, j) => j !== i))}>Hapus</button>
        </div>
      ))}
      <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...rows, ''])}>{addLabel}</button></div>
    </div>
  );
}

export default function VenuePackagesPanel({ notify, onChanged }) {
  const [packages, setPackages] = useState([]);
  const [rides, setRides] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, missionData] = await Promise.all([
        api.venuePackages(),
        api.venueRaportIndicators().catch(() => ({ indicators: [] })),
      ]);
      setPackages(data.packages || []);
      setRides((missionData.indicators || []).filter((m) => m.status !== 'inactive'));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /** Wahana yang tercakup program; daftar kosong = semua wahana. */
  function ridesOf(pkg) {
    const ids = (pkg.missionIds || []).map(Number);
    return ids.length ? rides.filter((r) => ids.includes(Number(r.id))) : rides;
  }

  function openNew() {
    setError(null);
    setForm({ ...EMPTY, missionIds: rides.map((r) => Number(r.id)) });
  }

  function openEdit(pkg) {
    setError(null);
    setForm({
      id: pkg.id,
      name: pkg.name,
      code: pkg.code,
      duration: pkg.durationMinutes,
      price: pkg.price,
      minStudents: pkg.minStudents,
      maxStudents: pkg.maxStudents,
      description: pkg.description || '',
      posts: (pkg.posts || []).map((p) => ({ code: p.code, title: p.title, description: p.description || '' })),
      benefits: (pkg.benefits || []).map((b) => b.title),
      status: pkg.status,
      minLeadDays: pkg.minLeadDays ?? 3,
      adultPrice: pkg.adultPrice || 0,
      missionIds: ridesOf(pkg).map((r) => Number(r.id)),
      stampColor: pkg.stampColor || '',
      badgeName: pkg.badgeName || '',
      badgeColor: pkg.badgeColor || '',
      sipRules: pkg.sipRules || [],
      availableDays: Array.isArray(pkg.availableDays) ? pkg.availableDays.map(Number) : [],
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleRide(id) {
    const n = Number(id);
    const next = form.missionIds.includes(n) ? form.missionIds.filter((x) => x !== n) : [...form.missionIds, n];
    setForm({ ...form, missionIds: rides.map((r) => Number(r.id)).filter((x) => next.includes(x)) });
  }

  function toggleDay(key) {
    const cur = form.availableDays.length ? form.availableDays : DAY_CHOICES.map((d) => d.key);
    const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key];
    const clean = DAY_CHOICES.map((d) => d.key).filter((k) => next.includes(k));
    setForm({ ...form, availableDays: clean.length === 7 ? [] : clean });
  }

  async function submit(event) {
    event.preventDefault();
    if (!form) return;
    setError(null);
    if (rides.length && !form.missionIds.length) {
      setError('Pilih minimal satu wahana untuk program ini.');
      return;
    }
    if (Number(form.minStudents) > Number(form.maxStudents)) {
      setError('Jumlah siswa minimal tidak boleh lebih dari jumlah maksimal.');
      return;
    }
    const allRides = rides.length > 0 && form.missionIds.length === rides.length;
    const payload = {
      name: form.name,
      code: form.code,
      duration_minutes: Number(form.duration),
      price: Number(form.price),
      min_students: Number(form.minStudents),
      max_students: Number(form.maxStudents),
      description: form.description,
      posts: form.posts.filter((p) => p.title && p.title.trim()),
      benefits: form.benefits.map((t) => t.trim()).filter(Boolean).map((title) => ({ title, description: '' })),
      ticket_items: [],
      status: form.status,
      audience: 'sekolah',
      min_lead_days: Number(form.minLeadDays) || 0,
      adult_price: Number(form.adultPrice) || 0,
      mission_ids: allRides ? [] : form.missionIds,
      stamp_color: form.stampColor || null,
      badge_name: form.badgeName.trim(),
      badge_color: form.badgeColor || null,
      sip_rules: form.sipRules.map((r) => r.trim()).filter(Boolean),
      available_days: form.availableDays,
    };
    setBusy(true);
    try {
      if (form.id) await api.venueUpdatePackage(form.id, payload);
      else await api.venueCreatePackage(payload);
      notify('Program tersimpan.');
      setForm(null);
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(pkg) {
    if (!window.confirm(`Hapus program "${pkg.name}"?`)) return;
    setBusy(true);
    try {
      await api.venueDeletePackage(pkg.id);
      notify('Program dihapus.');
      await load();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const chosen = form ? rides.filter((r) => form.missionIds.includes(Number(r.id))) : [];

  return (
    <div className="vs-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Program Wisata</h2>
            <p className="card-desc">
              Program untuk rombongan sekolah.         </p>
          </div>
          {!form ? <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>Tambah Program</button> : null}
        </div>

        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}

        {form ? (
          <form className="vm-form" onSubmit={submit}>
            <div className="vs-step">
              <div className="vs-step-no">1</div>
              <div className="vs-step-body">
                <h3>Nama program</h3>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Nama program</span>
                    <input className="input" value={form.name} required minLength={3} placeholder="Contoh: Program Siaga Bencana"
                      onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Status</span>
                    <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                      <option value="active">Aktif, bisa dipesan sekolah</option>
                      <option value="inactive">Nonaktif</option>
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span className="label">Deskripsi singkat (opsional)</span>
                  <textarea className="textarea" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </label>
              </div>
            </div>

            <div className="vs-step">
              <div className="vs-step-no">2</div>
              <div className="vs-step-body">
                <h3>Wahana dalam program ini</h3>
                {rides.length === 0 ? (
                  <div className="alert alert-info">Belum ada wahana. Tambahkan wahana di menu Wahana &amp; Misi, lalu kembali ke sini.</div>
                ) : (
                  <>
                    <div className="vs-toolbar">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...form, missionIds: rides.map((r) => Number(r.id)) })}>Pilih semua</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...form, missionIds: [] })}>Kosongkan</button>
                    </div>
                    <div className="vs-rides">
                      {rides.map((r) => {
                        const on = form.missionIds.includes(Number(r.id));
                        return (
                          <button key={r.id} type="button" className={`vs-ride ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggleRide(r.id)}>
                            <span className="vs-ride-mark" aria-hidden="true">{on ? '✓' : ''}</span>
                            <span>
                              <strong>{r.name}</strong>
                              {r.description ? <small>{r.description}</small> : <small>Badge: {r.badgeName || r.name}</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="vs-ride-summary">
                      {chosen.length
                        ? `${chosen.length} dari ${rides.length} wahana dipilih: ${chosen.map((r) => r.name).join(', ')}`
                        : 'Belum ada wahana dipilih.'}
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="vs-step">
              <div className="vs-step-no">3</div>
              <div className="vs-step-body">
                <h3>Harga dan peserta</h3>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Harga per siswa (Rp)</span>
                    <input className="input" type="number" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Minimal siswa</span>
                    <input className="input" type="number" min="1" value={form.minStudents} onChange={(e) => setForm({ ...form, minStudents: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Maksimal siswa</span>
                    <input className="input" type="number" min="1" value={form.maxStudents} onChange={(e) => setForm({ ...form, maxStudents: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Lama program (menit)</span>
                    <input className="input" type="number" min="15" value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="label">Pesan paling lambat</span>
                    <div className="input-affix">
                      <span>H-</span>
                      <input className="input" type="number" min="0" max="90" value={form.minLeadDays} onChange={(e) => setForm({ ...form, minLeadDays: e.target.value })} />
                      <span>hari</span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            <details className="vs-more" style={{ marginTop: 6 }}>
              <summary className="btn btn-ghost btn-sm">Pengaturan lain (opsional)</summary>
              <div style={{ display: 'grid', gap: 14, marginTop: 12 }}>
                <div className="field">
                  <span className="label">Hari program tersedia</span>
                  <div className="vs-days">
                    <button type="button" className={`vs-day ${!form.availableDays.length ? 'is-on' : ''}`} onClick={() => setForm({ ...form, availableDays: [] })}>Semua hari</button>
                    {DAY_CHOICES.map((d) => {
                      const on = form.availableDays.length > 0 && form.availableDays.includes(d.key);
                      return (
                        <button key={d.key} type="button" className={`vs-day ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggleDay(d.key)}>{d.label}</button>
                      );
                    })}
                  </div>
                </div>
                <div className="vm-form-grid">
                  <label className="field">
                    <span className="label">Nama Badge Wisata</span>
                    <input className="input" value={form.badgeName} maxLength={60}
                      placeholder={`Badge Wisata · ${String(form.name || 'program').replace(/^(paket|program)\s+/i, '')}`}
                      onChange={(e) => setForm({ ...form, badgeName: e.target.value })} />
                  </label>
                  <div className="field">
                    <span className="label">Warna cap dan badge</span>
                    <div className="pk-colors" role="radiogroup" aria-label="Warna cap program">
                      <button type="button" className={`pk-color is-auto ${!form.stampColor ? 'is-on' : ''}`} onClick={() => setForm({ ...form, stampColor: '', badgeColor: '' })}>Otomatis</button>
                      {CAP_COLORS.map((c) => (
                        <button key={c} type="button" className={`pk-color ${form.stampColor === c ? 'is-on' : ''}`} style={{ background: c }}
                          onClick={() => setForm({ ...form, stampColor: c, badgeColor: c })} aria-pressed={form.stampColor === c} aria-label={`Warna ${c}`} />
                      ))}
                    </div>
                  </div>
                </div>
                <div className="field">
                  <span className="label">Yang didapatkan siswa</span>
                  <TextList rows={form.benefits} onChange={(benefits) => setForm({ ...form, benefits })} placeholder="Contoh: sertifikat, makan siang" addLabel="Tambah" />
                </div>
                <div className="field">
                  <span className="label">Aturan petualangan di SIP</span>
                  <TextList rows={form.sipRules} onChange={(sipRules) => setForm({ ...form, sipRules: sipRules.slice(0, 8) })} placeholder="Contoh: pakai sepatu tertutup" addLabel="Tambah aturan" />
                </div>
              </div>
            </details>

            <div className="vm-form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => { setForm(null); setError(null); }}>Batal</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Menyimpan...' : form.id ? 'Simpan perubahan' : 'Simpan program'}
              </button>
            </div>
          </form>
        ) : null}

        {!form ? (
          loading ? (
            <div className="vm-empty">Memuat program...</div>
          ) : packages.length === 0 ? (
            <div className="vm-empty">Belum ada program. Tekan Tambah Program untuk membuat yang pertama.</div>
          ) : (
            <div className="vm-package-grid">
              {packages.map((pkg) => {
                const list = ridesOf(pkg);
                return (
                  <article className="vm-package-card" key={pkg.id}>
                    <div className="vm-package-head">
                      <div>
                        <span className="vm-muted">{pkg.code}</span>
                        <h3>{pkg.name}</h3>
                      </div>
                      <span className={`chip ${pkg.status === 'active' ? 'chip-ok' : 'chip-muted'}`}>
                        {pkg.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <span className="label" style={{ display: 'block', marginTop: 6 }}>
                      Wahana ({list.length}{rides.length ? ` dari ${rides.length}` : ''})
                    </span>
                    <div className="vs-ride-tags">
                      {list.length
                        ? list.map((r) => <span key={r.id} className="vs-ride-tag">{r.name}</span>)
                        : <span className="vs-ride-tag is-empty">Belum ada wahana</span>}
                    </div>
                    <p className="vm-package-meta">
                      {formatRupiah(pkg.price)} per siswa · {pkg.minStudents} sampai {pkg.maxStudents} siswa · {pkg.durationMinutes} menit
                      {pkg.minLeadDays > 0 ? ` · pesan paling lambat H-${pkg.minLeadDays}` : ''}
                    </p>
                    {pkg.description ? <p className="card-desc">{pkg.description}</p> : null}
                    <div className="vm-package-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(pkg)}>Ubah</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(pkg)} disabled={busy}>Hapus</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : null}
      </section>

      <VenueAddonsPanel notify={notify} />
    </div>
  );
}
