import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api/client.js';
import { useToasts } from '../components/facilitator/FxParts.jsx';
import { Stars, fmtStars } from '../components/erapor/EraporCard.jsx';
import '../styles/facilitator.css';

/**
 * Penilaian Anak (/fasilitator/penilaian) - dibuat ringkas untuk ponsel.
 *
 *   /fasilitator/penilaian/wisata             Daftar kunjungan wisata
 *   /fasilitator/penilaian/wisata/:id         Satu kunjungan wisata: ketuk "Beri badge"
 *   /fasilitator/penilaian/school-visit       Daftar School Visit
 *   /fasilitator/penilaian/school-visit/:id   Satu School Visit: beri bintang 1-5
 *
 * Wisata: satu pos satu badge, diberi atau tidak.
 * School Visit: tiap misi dinilai 1-5 bintang; badge didapat anak bila
 * bintangnya mencapai batas yang diatur Admin. Pos bisa pindah kapan saja.
 * Badge bisa diberikan kapan saja, tanpa menunggu tanggal kunjungan atau scan hadir.
 * Data dibaca ulang tiap beberapa detik.
 */

const POLL_MS = 4000;
const SLUG = { wisata: 'ticket_visit', 'school-visit': 'school_visit' };
const SLUG_OF = { ticket_visit: 'wisata', school_visit: 'school-visit' };

function parseRoute(pathname = window.location.pathname) {
  const m = pathname.match(/^\/fasilitator\/penilaian\/(wisata|school-visit)(?:\/(\d+))?/);
  if (!m) return { type: 'ticket_visit', id: null };
  return { type: SLUG[m[1]], id: m[2] ? Number(m[2]) : null };
}

function dateLabel(iso) {
  if (!iso) return '';
  try {
    return new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
  } catch (err) {
    return iso;
  }
}

export default function FacilitatorAssessPage({ teacher }) {
  const [route, setRoute] = useState(parseRoute);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function go(path) {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
    window.scrollTo({ top: 0 });
  }

  const listPath = `/fasilitator/penilaian/${SLUG_OF[route.type]}`;
  return route.id
    ? <AssessSession key={`${route.type}-${route.id}`} type={route.type} id={route.id} teacher={teacher} onBack={() => go(listPath)} />
    : <AssessList key={route.type} type={route.type} onOpen={(s) => go(`/fasilitator/penilaian/${SLUG_OF[s.sourceType]}/${s.sourceId}`)} />;
}

// ===================================================================== daftar
function AssessList({ type, onOpen }) {
  const isSv = type === 'school_visit';
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    const load = () => api.facilitatorAssessList(ctrl.signal)
      .then((d) => { setSessions(d.sessions || []); setError(''); })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 15000);
    return () => { ctrl.abort(); window.clearInterval(timer); };
  }, []);

  const list = sessions ? sessions.filter((s) => s.sourceType === type) : null;

  return (
    <main className="fx-page fb-page">
      <h1 className="fb-title">{isSv ? 'Nilai School Visit' : 'Nilai di Wisata'}</h1>
      <p className="fx-muted">{isSv
        ? 'Beri 1 sampai 5 bintang untuk misi di pos Anda. Badge muncul di rapor anak bila bintangnya cukup.'
        : 'Ketuk "Beri badge" untuk anak yang menyelesaikan wahana di pos Anda.'}</p>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {sessions === null && !error ? <section className="fx-card"><div className="skeleton" /><div className="skeleton" style={{ width: '60%' }} /></section> : null}

      {list && list.length === 0 ? (
        <div className="fx-empty">
          <strong>{isSv ? 'Belum ada School Visit' : 'Belum ada kunjungan wisata'}</strong>
          Terima panggilan di Beranda dulu.
          <a className="btn btn-primary" href="/fasilitator" style={{ marginTop: 10 }}>Ke Beranda</a>
        </div>
      ) : null}

      {list && list.length ? (
        <div className="fb-sessions">
          {list.map((s) => (
            <button
              key={`${s.sourceType}-${s.sourceId}`}
              type="button"
              className={`fb-session ${s.isToday ? 'is-today' : ''}`}
              onClick={() => onOpen(s)}
            >
              <span className="fb-session-top">
                <span className={`fx-tag ${s.sourceType === 'school_visit' ? 'is-sv' : ''}`}>{s.kind}</span>
                {s.isToday ? <span className="fa-today">Hari ini</span> : null}
              </span>
              <strong>{s.title}</strong>
              <span className="fx-muted">{s.place}</span>
              <span className="fx-muted">{dateLabel(s.visitDate)}{s.visitTime ? ` · ${s.visitTime}` : ''}</span>
              <span className="fb-session-foot">
                {s.childCount} anak
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </main>
  );
}

// ===================================================================== satu sesi
function AssessSession({ type, id, teacher, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [changing, setChanging] = useState(false);
  const [search, setSearch] = useState('');
  const [online, setOnline] = useState(true);
  const pending = useRef(new Map()); // "childKey:indicatorId" -> nilai (objek) yang belum dikonfirmasi server, null = dihapus
  const version = useRef(0); // naik setiap ada perubahan, agar hasil baca lama diabaikan
  const { push: pushToast, node: toastNode } = useToasts();

  const applyData = useCallback((next) => {
    // Jaga nilai yang sedang disimpan agar tidak tertimpa hasil baca berkala.
    if (pending.current.size) {
      const ratings = { ...next.ratings };
      pending.current.forEach((entry, k) => {
        const [ck, ind] = k.split(':');
        ratings[ck] = { ...(ratings[ck] || {}) };
        if (entry) ratings[ck][ind] = { ...(ratings[ck][ind] || {}), ...entry };
        else delete ratings[ck][ind];
      });
      next = { ...next, ratings };
    }
    setData(next);
    setOnline(true);
  }, [teacher]);

  const load = useCallback(async (signal) => {
    const startedAt = version.current;
    try {
      const next = await api.facilitatorAssessSession(type, id, signal);
      if (startedAt !== version.current) return;
      applyData(next);
      setError('');
    } catch (err) {
      if (err.name === 'AbortError') return;
      setError(err.message);
      setOnline(false);
    }
  }, [type, id, applyData]);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { ctrl.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, id]);

  /**
   * Simpan penilaian satu anak di pos saya.
   * Tiket: stars 5 = beri badge, 0 = cabut. School Visit: level rubrik 0..N, null = hapus.
   */
  async function rate(child, indicatorId, stars, level) {
    const k = `${child.key}:${indicatorId}`;
    if (pending.current.has(k)) return; // ketukan ganda
    const isLevel = level !== undefined;
    const by = (teacher && teacher.name) || '';
    const max = isLevel ? ((data.wahana || []).find((w) => w.id === indicatorId) || {}).rubricMax || 1 : 0;
    const entry = isLevel
      ? (level === null ? null : { level, max, rated: true, stars: Math.round((level / max) * 10) / 2, by })
      : (stars ? { stars, by } : null);
    version.current += 1;
    pending.current.set(k, entry);
    setData((prev) => {
      if (!prev) return prev;
      const mine = { ...(prev.ratings[child.key] || {}) };
      if (entry) mine[indicatorId] = { ...entry, at: new Date().toISOString() };
      else delete mine[indicatorId];
      return { ...prev, ratings: { ...prev.ratings, [child.key]: mine } };
    });
    try {
      const payload = isLevel
        ? { child_key: child.key, indicator_id: indicatorId, level }
        : { child_key: child.key, indicator_id: indicatorId, stars };
      const next = await api.facilitatorAssessRate(type, id, payload);
      pending.current.delete(k);
      version.current += 1;
      applyData(next);
    } catch (err) {
      pending.current.delete(k);
      pushToast(err.message, 'error');
      load();
    }
  }

  async function choosePost(indicatorId) {
    version.current += 1;
    try {
      const next = await api.facilitatorAssessPost(type, id, indicatorId);
      version.current += 1;
      applyData(next);
      setChanging(false);
      window.scrollTo({ top: 0 });
    } catch (err) {
      pushToast(err.message, 'error');
      load();
    }
  }

  if (error && !data) {
    return (
      <main className="fx-page fb-page">
        <button type="button" className="fb-back" onClick={onBack}>&larr; Kembali</button>
        <div className="alert alert-error">{error}</div>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="fx-page fb-page">
        <section className="fx-card"><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></section>
      </main>
    );
  }

  const wahana = data.wahana || [];
  const all = (data.children || []).slice().sort((a, b) => (a.no || 0) - (b.no || 0));
  const post = wahana.find((w) => w.id === data.myWahanaId) || null;
  const isSv = type === 'school_visit';
  const ratingOf = (child) => (data.ratings[child.key] || {})[post ? post.id : 0] || null;
  const starsOf = (child) => Number((ratingOf(child) || {}).stars) || 0;
  const has = (child) => Boolean(post && (starsOf(child) || (ratingOf(child) || {}).rated));
  const done = all.filter(has).length;
  const needle = search.trim().toLowerCase();
  const shown = all.filter((c) => !needle || c.name.toLowerCase().includes(needle));
  const where = [data.place, data.group && data.group !== data.place ? data.group : ''].filter(Boolean).join(' · ');
  const picking = Boolean(wahana.length) && (!post || changing);
  const holder = (w) => (data.team || []).find((m) => m.wahanaId === w.id && Number(m.teacherId) !== Number(teacher && teacher.id));

  return (
    <>
      <main className="fx-page fb-page">
        <header className="fb-head">
          <button type="button" className="fb-back" onClick={changing ? () => setChanging(false) : onBack}>&larr; Kembali</button>
          <h1>{picking ? 'Pilih pos Anda' : data.title}</h1>
          <p className="fx-muted">{picking ? data.title : where}</p>
          {!online ? <p className="fx-muted"><i className="fb-dot is-off" aria-hidden="true" />Koneksi terputus, mencoba lagi...</p> : null}
        </header>

        {!wahana.length ? (
          <div className="fx-empty"><strong>Belum ada pos</strong>Hubungi Admin.</div>
        ) : picking ? (
          <div className="fk-posts">
            {wahana.map((w, i) => {
              const other = holder(w);
              return (
                <button key={w.id} type="button" className={`fk-post ${post && post.id === w.id ? 'is-mine' : ''}`} style={{ '--w': w.color }} disabled={Boolean(other)} onClick={() => choosePost(w.id)}>
                  <i aria-hidden="true">{i + 1}</i>
                  <span>
                    <strong>{w.name}</strong>
                    <small>{other ? `Diisi ${other.name}` : post && post.id === w.id ? 'Pos Anda' : isSv ? `Badge mulai ${w.badgeMinStars || 3} bintang` : `Badge ${w.badgeName}`}</small>
                  </span>
                </button>
              );
            })}
            {wahana.every(holder) ? <p className="fx-muted">Semua pos sudah terisi.</p> : null}
            {post ? <button type="button" className="btn btn-ghost fk-leave" onClick={() => choosePost(null)}>Kosongkan pos saya</button> : null}
          </div>
        ) : (
          <>
            <div className="fk-mine" style={{ '--w': post.color }}>
              <span>
                <small>Pos Anda</small>
                <strong>{post.name}</strong>
                <small>{isSv ? `${done}/${all.length} anak sudah dinilai · badge mulai ${post.badgeMinStars || 3} bintang` : `${done}/${all.length} badge diberikan`}</small>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChanging(true)}>Pindah pos</button>
            </div>
            {isSv && (post.rubric || []).length ? (
              <details className="fk-rubric">
                <summary>Rubrik {post.name} (0 sampai {post.rubricMax})</summary>
                <ol start={0}>
                  {post.rubric.map((item) => <li key={item.level}><b>{item.level}</b> {item.description}</li>)}
                </ol>
              </details>
            ) : null}
            {all.length > 8 ? (
              <input type="search" className="input fk-search" placeholder="Cari nama" value={search} onChange={(e) => setSearch(e.target.value)} />
            ) : null}
            <ol className="fk-list">
              {shown.map((c) => {
                const on = has(c);
                if (isSv) {
                  const r = ratingOf(c);
                  const lv = r && r.level !== undefined && r.level !== null ? Number(r.level) : null;
                  const v = starsOf(c);
                  const rubric = post.rubric || [];
                  const desc = lv !== null ? ((rubric[lv] || {}).description || '') : '';
                  return (
                    <li key={c.key} className={`fk-child is-sv ${on ? 'is-done' : ''}`}>
                      <div className="fk-who">
                        <span className="fk-no">{c.no}</span>
                        <span className="fk-name">
                          <strong>{c.name}</strong>
                          <small>
                            {on
                              ? `${fmtStars(v)} bintang${v >= (post.badgeMinStars || 3) ? ' · dapat badge' : ''}`
                              : (c.info || 'Belum dinilai')}
                          </small>
                        </span>
                        {on ? <Stars value={v} /> : null}
                      </div>
                      <div className="fk-levels" role="radiogroup" aria-label={`Tingkat ${post.name} untuk ${c.name}`}>
                        {rubric.map((item) => (
                          <button
                            key={item.level}
                            type="button"
                            role="radio"
                            aria-checked={lv === item.level}
                            title={item.description}
                            className={lv === item.level ? 'is-on' : ''}
                            onClick={() => rate(c, post.id, undefined, lv === item.level ? null : item.level)}
                          >
                            {item.level}
                          </button>
                        ))}
                      </div>
                      {desc ? <p className="fk-level-desc">{desc}</p> : null}
                    </li>
                  );
                }
                return (
                  <li key={c.key} className={`fk-child ${on ? 'is-done' : ''}`}>
                    <div className="fk-who">
                      <span className="fk-no">{c.no}</span>
                      <span className="fk-name">
                        <strong>{c.name}</strong>
                        {c.info ? <small>{c.info}</small> : null}
                      </span>
                      <button type="button" className={`btn ${on ? 'btn-ghost' : 'btn-primary'} fk-give`} aria-pressed={on} aria-label={`Badge ${post.badgeName} untuk ${c.name}`} onClick={() => rate(c, post.id, on ? 0 : 5)}>
                        {on ? 'Diberikan' : 'Beri badge'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {!shown.length ? <div className="fx-empty"><strong>{all.length ? 'Tidak ada anak' : 'Belum ada anak'}</strong></div> : null}
          </>
        )}

      </main>
      {toastNode}
    </>
  );
}
