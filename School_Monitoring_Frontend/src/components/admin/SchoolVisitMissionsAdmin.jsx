import React, { useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import StarRating from '../common/StarRating.jsx';

/**
 * SchoolVisitMissionsAdmin - Misi School Visit dinilai dengan bintang 1-5.
 *   A. Arti bintang 1-5 (berlaku untuk semua misi)
 *   B. Daftar misi per topik: tambah, ubah, aktif/nonaktif, hapus
 *   C. Kriteria tiap bintang per misi (opsional) + pratinjau seperti yang
 *      dilihat guru pemandu saat menilai.
 * Tanpa badge atau gambar cap: misi tampil sebagai bintang di mana pun.
 */

const EMPTY_FORM = {
  id: null,
  code: '',
  name: '',
  description: '',
  programId: '',
  color: '#4E1D69',
  orderNum: 0,
  active: true,
  criteria: ['', '', '', '', ''],
  rubric: ['Belum muncul', 'Mulai mencoba dengan bantuan', 'Bisa dengan sedikit bantuan', 'Bisa sendiri', 'Bisa sendiri dan membantu teman'],
  badgeName: '',
  badgeMinStars: 3,
  badgeUrl: null,
};

const COLORS = ['#4E1D69', '#6D28A8', '#1D4ED8', '#0369A1', '#0F766E', '#0D7A3E', '#B45309', '#C2410C', '#BE185D'];

const MAX_LEVELS = 11; // tingkat 0..10

/** Bintang 0-5 (kelipatan 0,5) dari tingkat rubrik. */
function levelStars(level, max) {
  return max > 0 ? Math.round((level / max) * 10) / 2 : 0;
}

function labelsMap(levels) {
  return (levels || []).reduce((acc, l) => ({ ...acc, [l.stars]: l.label }), {});
}

function InlineStatus({ status }) {
  if (!status) return null;
  return <span className={`sv-inline-status is-${status.tone}`} role="status">{status.text}</span>;
}

function StarScaleCard({ adminKey, levels, onSaved }) {
  const [draft, setDraft] = useState(levels);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(levels); }, [levels]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(levels);

  function change(i, patch) {
    setDraft((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
    setStatus(null);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.adminUpdateSchoolVisitStarScale(adminKey, draft);
      onSaved(res.levels);
      setStatus({ tone: 'ok', text: 'Arti bintang tersimpan dan langsung dipakai guru, sekolah, dan Lembar Eduventure.' });
    } catch (err) {
      setStatus({ tone: 'error', text: `Gagal menyimpan: ${err.message}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sv-scale" onSubmit={save}>
      <div className="sv-scale-head">
        <div>
          <strong>Arti bintang 1-5</strong>
          <p>Berlaku untuk semua misi.</p>
        </div>
      </div>
      <div className="sv-scale-rows">
        {draft.map((l, i) => (
          <div className="sv-scale-row" key={l.stars}>
            <StarRating value={l.stars} size={18} />
            <input className="input" value={l.label} maxLength={40} required aria-label={`Arti ${l.stars} bintang`} onChange={(e) => change(i, { label: e.target.value })} />
            <input className="input" value={l.description || ''} maxLength={160} placeholder="Penjelasan singkat (opsional)" aria-label={`Penjelasan ${l.stars} bintang`} onChange={(e) => change(i, { description: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="sv-savebar">
        <InlineStatus status={status} />
        {dirty ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(levels)}>Batalkan</button> : null}
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !dirty}>{busy ? 'Menyimpan...' : 'Simpan arti bintang'}</button>
      </div>
    </form>
  );
}

/**
 * Mode di dalam topik: `program` = objek topik -> hanya misi khas topik itu
 * dan misi umum; `program` = 'orphan' -> misi yang topiknya sudah dihapus.
 */
export default function SchoolVisitMissionsAdmin({ adminKey, programs, indicators, onChanged, program = null }) {
  const embedded = Boolean(program);
  const programKey = program && program !== 'orphan' ? String(program.id) : null;
  const [showScale, setShowScale] = useState(false);
  const [levels, setLevels] = useState([]);
  const [topic, setTopic] = useState('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(5);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [badgeFile, setBadgeFile] = useState(null);
  const [badgePreview, setBadgePreview] = useState('');

  useEffect(() => {
    api.adminSchoolVisitStarScale(adminKey).then((d) => setLevels(d.levels || [])).catch(() => setLevels([]));
  }, [adminKey]);

  const labels = labelsMap(levels);
  const programById = useMemo(() => new Map(programs.map((p) => [String(p.id), p])), [programs]);

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const known = new Set(programs.map((p) => String(p.id)));
    const filtered = indicators.filter((ind) => {
      if (program === 'orphan') return ind.programId && !known.has(String(ind.programId));
      if (programKey) return !ind.programId || String(ind.programId) === programKey;
      if (topic === 'general' && ind.programId) return false;
      if (topic !== 'all' && topic !== 'general' && String(ind.programId) !== topic) return false;
      return !needle || `${ind.name} ${ind.description || ''} ${ind.code}`.toLowerCase().includes(needle);
    });
    const map = new Map();
    filtered.forEach((ind) => {
      const key = ind.programId ? String(ind.programId) : 'general';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(ind);
    });
    const order = programKey ? [programKey, 'general'] : ['general', ...programs.map((p) => String(p.id))];
    // Misi yang topiknya sudah dihapus tetap tampil agar bisa dipindah atau dihapus.
    [...map.keys()].filter((k) => !order.includes(k)).forEach((k) => order.push(k));
    return order.filter((k) => map.has(k)).map((k) => ({
      key: k,
      title: k === 'general'
        ? (programKey ? 'Misi umum (juga dipakai topik lain)' : 'Misi umum (dipakai semua topik)')
        : (programKey ? 'Misi khas topik ini' : ((programById.get(k) || {}).title || 'Topik sudah dihapus (pindahkan atau hapus misinya)')),
      items: map.get(k).sort((a, b) => (a.orderNum - b.orderNum) || a.id - b.id),
    }));
  }, [indicators, topic, search, programs, programById, program, programKey]);

  function openForm(ind = null, programId = '') {
    setStatus(null);
    setPreview(5);
    setForm(ind ? {
      id: ind.id,
      code: ind.code,
      name: ind.name,
      description: ind.description || '',
      programId: ind.programId ? String(ind.programId) : '',
      color: ind.badgeColor || '#4E1D69',
      orderNum: ind.orderNum || 0,
      active: Boolean(ind.active),
      criteria: (ind.starCriteria && ind.starCriteria.length === 5) ? [...ind.starCriteria] : ['', '', '', '', ''],
      rubric: (ind.rubric || []).map((r) => r.description),
      badgeName: ind.badgeName && ind.badgeName !== ind.name ? ind.badgeName : '',
      badgeMinStars: ind.badgeMinStars || 3,
      badgeUrl: ind.badgeUrl || null,
    } : { ...EMPTY_FORM, programId: programId || programKey || (topic !== 'all' && topic !== 'general' ? topic : ''), criteria: ['', '', '', '', ''], rubric: [...EMPTY_FORM.rubric] });
    setBadgeFile(null);
    setBadgePreview('');
    window.setTimeout(() => document.getElementById('sv-mission-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
  }

  async function saveForm(e) {
    e.preventDefault();
    if (String(form.name).trim().length < 3) {
      setStatus({ tone: 'error', text: 'Nama misi minimal 3 karakter.' });
      return;
    }
    const emptyLevel = form.rubric.findIndex((d) => !String(d || '').trim());
    if (form.rubric.length < 2 || emptyLevel >= 0) {
      setStatus({ tone: 'error', text: form.rubric.length < 2 ? 'Rubrik minimal 2 tingkat (0 dan 1).' : `Isi deskripsi tingkat ${emptyLevel}.` });
      return;
    }
    setBusy('form');
    setStatus(null);
    const payload = {
      code: form.code,
      name: form.name,
      description: form.description,
      program_id: form.programId ? Number(form.programId) : null,
      badge_name: String(form.badgeName || '').trim() || form.name,
      badge_color: form.color,
      badge_min_stars: Number(form.badgeMinStars) || 3,
      order_num: Number(form.orderNum) || 0,
      active: form.active,
      star_criteria: form.criteria,
      rubric: form.rubric.map((d) => String(d).trim()),
    };
    try {
      let savedId = form.id;
      if (form.id) await api.adminUpdateSchoolVisitIndicator(adminKey, form.id, payload);
      else {
        const res = await api.adminCreateSchoolVisitIndicator(adminKey, payload);
        savedId = res && res.indicator ? res.indicator.id : null;
      }
      if (badgeFile && savedId) {
        const fd = new FormData();
        fd.append('badge', badgeFile);
        await api.adminUploadSchoolVisitIndicatorBadge(adminKey, savedId, fd);
      }
      setBadgeFile(null);
      setBadgePreview('');
      setForm(null);
      setStatus({ tone: 'ok', text: `Misi "${payload.name}" tersimpan.` });
      await onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: `Gagal menyimpan: ${err.message}` });
    } finally {
      setBusy('');
    }
  }

  function pickBadge(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
      setStatus({ tone: 'error', text: 'Gambar badge harus PNG atau JPG.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setStatus({ tone: 'error', text: 'Ukuran gambar badge maksimal 2 MB.' });
      return;
    }
    setStatus(null);
    setBadgeFile(file);
    const reader = new FileReader();
    reader.onload = () => setBadgePreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function removeBadgeImage() {
    if (!form || !form.id || !window.confirm('Hapus gambar badge misi ini?')) return;
    setBusy('badge-del');
    try {
      await api.adminDeleteSchoolVisitIndicatorBadge(adminKey, form.id);
      setForm({ ...form, badgeUrl: null });
      await onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function toggleActive(ind) {
    setBusy(`t-${ind.id}`);
    setStatus(null);
    try {
      await api.adminUpdateSchoolVisitIndicator(adminKey, ind.id, { active: !ind.active });
      setStatus({ tone: 'ok', text: `Misi "${ind.name}" ${ind.active ? 'dinonaktifkan' : 'diaktifkan'}.` });
      await onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  async function remove(ind) {
    if (!window.confirm(`Hapus misi "${ind.name}"? Misi yang sudah pernah dinilai tidak bisa dihapus, cukup dinonaktifkan.`)) return;
    setBusy(`d-${ind.id}`);
    setStatus(null);
    try {
      await api.adminDeleteSchoolVisitIndicator(adminKey, ind.id);
      setStatus({ tone: 'ok', text: `Misi "${ind.name}" dihapus.` });
      await onChanged();
    } catch (err) {
      setStatus({ tone: 'error', text: err.message });
    } finally {
      setBusy('');
    }
  }

  const activeCount = indicators.filter((i) => i.active).length;

  const Wrapper = embedded ? 'div' : 'section';
  return (
    <Wrapper className={embedded ? 'sv-mprog' : 'card'} id={embedded ? undefined : 'sv-misi'}>
      {embedded ? (
        <div className="sv-mprog-head">
          <div>
            <strong>{program === 'orphan' ? 'Misi tanpa topik' : `Misi bintang: ${program.title}`}</strong>
            <p>{program === 'orphan'
              ? 'Topik misi ini sudah dihapus. Pindahkan ke topik lain lewat Ubah, atau hapus.'
              : 'Guru pemandu memberi bintang 1-5 untuk setiap misi di bawah ini saat kunjungan topik ini.'}</p>
          </div>
          <div className="sv-mprog-actions">
            {program !== 'orphan' ? <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm()}>Tambah misi</button> : null}
          </div>
        </div>
      ) : (
        <div className="card-head">
          <div>
            <h2 className="card-title">Misi Bintang School Visit</h2>
            <p className="card-desc">Dinilai 1-5 bintang. Misi umum untuk semua topik.</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm()}>Tambah misi</button>
        </div>
      )}

      {levels.length && showScale ? <StarScaleCard adminKey={adminKey} levels={levels} onSaved={setLevels} /> : null}

      {form ? (
        <form className="sv-mform" id="sv-mission-form" onSubmit={saveForm} style={{ '--mission': form.color }}>
          <div className="sv-mform-head">
            <strong>{form.id ? `Ubah misi ${form.code}` : 'Misi baru'}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>Tutup</button>
          </div>
          <div className="sv-mform-grid">
            <div className="sv-mform-main">
              <label className="field"><span className="label">Nama misi *</span><input className="input" required value={form.name} placeholder="Contoh: Menyeberang dengan Aman" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="field"><span className="label">Penjelasan singkat</span><textarea className="textarea" rows={2} value={form.description} placeholder="Apa yang diamati guru pemandu?" onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
              <div className="vm-form-grid">
                <label className="field">
                  <span className="label">Topik</span>
                  <select className="select" value={form.programId} onChange={(e) => setForm({ ...form, programId: e.target.value })}>
                    <option value="">Semua topik (misi umum)</option>
                    {programs.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">Urutan</span><input className="input" type="number" min="0" value={form.orderNum} onChange={(e) => setForm({ ...form, orderNum: e.target.value })} /></label>
                <label className="field"><span className="label">Kode</span><input className="input" value={form.code} placeholder="Otomatis" onChange={(e) => setForm({ ...form, code: e.target.value })} /></label>
              </div>
              <div className="field">
                <span className="label">Warna garis misi</span>
                <div className="sv-color-row">
                  {COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Warna ${c}`} aria-pressed={form.color === c} className={form.color === c ? 'is-on' : ''} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} />
                  ))}
                </div>
              </div>
              <label className="vm-check"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /><span>Aktif (dinilai fasilitator pada kunjungan berikutnya)</span></label>

              <fieldset className="sv-badge-set">
                <legend>Badge misi</legend>
                <div className="sv-badge-row">
                  <span className="sv-badge-thumb" style={{ background: form.color }}>
                    {badgePreview || form.badgeUrl
                      ? <img src={badgePreview || api.schoolVisitPhotoUrl(form.badgeUrl)} alt="" />
                      : <i>{String(form.badgeName || form.name || '?').trim().slice(0, 2).toUpperCase()}</i>}
                  </span>
                  <div className="sv-badge-fields">
                    <label className="field">
                      <span className="label">Nama badge</span>
                      <input className="input" value={form.badgeName} maxLength={40} placeholder={form.name || 'Sama dengan nama misi'} onChange={(e) => setForm({ ...form, badgeName: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">Badge didapat mulai</span>
                      <select className="select" value={form.badgeMinStars} onChange={(e) => setForm({ ...form, badgeMinStars: Number(e.target.value) })}>
                        {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} bintang</option>)}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="sv-badge-actions">
                  <label className="btn btn-ghost btn-sm pp-file">
                    {badgePreview || form.badgeUrl ? 'Ganti gambar' : 'Unggah gambar'}
                    <input type="file" accept="image/png,image/jpeg" onChange={pickBadge} />
                  </label>
                  {form.badgeUrl && !badgePreview ? (
                    <button type="button" className="btn btn-ghost btn-sm sv-danger-text" disabled={busy === 'badge-del'} onClick={removeBadgeImage}>Hapus gambar</button>
                  ) : null}
                  <small className="hint">PNG atau JPG persegi, maks. 2 MB. Tanpa gambar, badge memakai warna misi.</small>
                </div>
              </fieldset>
            </div>

            <div className="sv-mform-criteria sv-rubric">
              <span className="label">Rubrik penilaian (0 sampai {form.rubric.length - 1})</span>
              <p className="hint">Fasilitator memilih satu tingkat. Di rapor orang tua, tingkat diubah menjadi bintang 0 sampai 5 (bisa setengah).</p>
              {form.rubric.map((d, n) => (
                <div key={n} className="sv-rubric-row">
                  <span className="sv-rubric-no" aria-hidden="true">{n}</span>
                  <input
                    className="input"
                    value={d}
                    maxLength={240}
                    required
                    aria-label={`Deskripsi tingkat ${n}`}
                    placeholder={`Deskripsi tingkat ${n}`}
                    onChange={(e) => setForm({ ...form, rubric: form.rubric.map((x, i) => (i === n ? e.target.value : x)) })}
                  />
                  <small className="sv-rubric-stars">{String(levelStars(n, form.rubric.length - 1)).replace('.', ',')} bintang</small>
                  <button
                    type="button"
                    className="sv-rubric-x"
                    aria-label={`Hapus tingkat ${n}`}
                    disabled={form.rubric.length <= 2}
                    onClick={() => setForm({ ...form, rubric: form.rubric.filter((_, i) => i !== n) })}
                  >
                    &times;
                  </button>
                </div>
              ))}
              <div className="sv-rubric-tools">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={form.rubric.length >= MAX_LEVELS}
                  onClick={() => setForm({ ...form, rubric: [...form.rubric, ''] })}
                >
                  + Tambah tingkat
                </button>
              </div>
            </div>
          </div>
          <div className="sv-savebar">
            <InlineStatus status={status} />
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy === 'form'}>{busy === 'form' ? 'Menyimpan...' : 'Simpan misi'}</button>
          </div>
        </form>
      ) : null}

      {embedded ? (!form ? <InlineStatus status={status} /> : null) : (
      <div className="sv-mfilter">
        <select className="select" value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Filter topik">
          <option value="all">Semua topik ({indicators.length} misi, {activeCount} aktif)</option>
          <option value="general">Misi umum saja</option>
          {programs.map((p) => <option key={p.id} value={String(p.id)}>{p.title}</option>)}
        </select>
        <input className="input" placeholder="Cari misi" value={search} onChange={(e) => setSearch(e.target.value)} />
        {!form ? <InlineStatus status={status} /> : null}
      </div>
      )}

      {groups.length === 0 ? <div className="empty">Tidak ada misi yang cocok.</div> : groups.map((g) => (
        <div className="sv-mgroup" key={g.key}>
          <div className="sv-mgroup-head">
            <strong>{g.title}</strong>
            <span className="chip chip-muted">{g.items.length} misi</span>
            {!embedded && (g.key === 'general' || programById.has(g.key)) ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openForm(null, g.key === 'general' ? '' : g.key)}>Tambah di sini</button>
            ) : null}
          </div>
          <div className="sv-mlist">
            {g.items.map((ind) => {
              return (
                <article key={ind.id} className={`sv-mcard ${ind.active ? '' : 'is-off'}`} style={{ '--mission': ind.badgeColor || 'var(--purple)' }}>
                  <div className="sv-mcard-main">
                    <span className="sv-mcard-code">{ind.code}</span>
                    <strong>{ind.name}</strong>
                    {ind.description ? <p>{ind.description}</p> : null}
                    <div className="sv-mcard-meta">
                      <StarRating value={5} size={14} />
                      <small>Rubrik 0 sampai {ind.rubricMax}{ind.rubricCustom ? '' : ' (bawaan)'}</small>
                      <small>Badge {ind.badgeName || ind.name} mulai {ind.badgeMinStars || 3} bintang{ind.hasBadgeImage ? '' : ' · belum ada gambar'}</small>
                    </div>
                  </div>
                  <div className="sv-mcard-actions">
                    <label className="sv-switch" title={ind.active ? 'Aktif' : 'Nonaktif'}>
                      <input type="checkbox" checked={Boolean(ind.active)} disabled={busy === `t-${ind.id}`} onChange={() => toggleActive(ind)} />
                      <span aria-hidden="true" />
                      <small>{ind.active ? 'Aktif' : 'Nonaktif'}</small>
                    </label>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openForm(ind)}>Ubah</button>
                    <button type="button" className="btn btn-ghost btn-sm sv-danger-text" disabled={busy === `d-${ind.id}`} onClick={() => remove(ind)}>Hapus</button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ))}
    </Wrapper>
  );
}
