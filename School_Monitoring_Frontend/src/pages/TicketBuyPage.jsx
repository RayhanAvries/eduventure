import React, { useEffect, useMemo, useState } from 'react';
import api from '../api/client.js';
import { navigate } from '../utils/navigate.js';
import ParticipantsEditor, { participantProblems, fillInOrder } from '../components/ticket/ParticipantsEditor.jsx';
import KidversaAddonPicker from '../components/store/KidversaAddonPicker.jsx';
import { rupiah } from '../components/ticket/TicketMapSection.jsx';
import VisitCalendar, { summarizeDays, longDate } from '../components/common/VisitCalendar.jsx';
import { audienceLabel } from '../components/common/AudienceChoice.jsx';
import { MissionBadge } from '../components/journey/JourneyParts.jsx';
import '../styles/journey.css';

/**
 * TicketBuyPage - pemesanan Eduventure (/tiket/wisata/:venueCode).
 * Tiga langkah ringkas seperti model sebelumnya:
 *   1. Jadwal & peserta : tanggal -> program/tiket satuan -> sesi jam -> jumlah tiket -> data peserta
 *   2. Add-ons          : produk Toko Kidversa (diserahkan saat kunjungan)
 *   3. Pembayaran       : ringkasan rombongan & PIC, rekening resmi (salin), dan unggah bukti transfer
 */

const GROUP_CATEGORIES = [
  { key: 'school', label: 'Sekolah / Lembaga Pendidikan' },
  { key: 'community', label: 'Komunitas / Organisasi' },
  { key: 'other', label: 'Rombongan Lainnya' },
];

const STEPS = [
  { key: 1, label: 'Jadwal & peserta' },
  { key: 2, label: 'Add-ons' },
  { key: 3, label: 'Data PIC' },
];

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function weekdayOfIso(iso) {
  if (!iso) return null;
  return new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).getUTCDay();
}

function programAvailability(pkg, visitDate, dateSessions) {
  const days = Array.isArray(pkg.availableDays) ? pkg.availableDays : [];
  if (visitDate && days.length) {
    const wd = weekdayOfIso(visitDate);
    if (wd !== null && !days.includes(wd)) {
      return { ok: false, reason: pkg.availableDaysLabel || 'Tidak buka di hari ini', sessions: [] };
    }
  }
  const ref = dateSessions.find((s) => s.baseOpen) || dateSessions[0];
  const minLead = Math.max(pkg.minLeadDays || 0, 0);
  if (visitDate && minLead > 0 && ref && (ref.daysUntil ?? 0) < minLead) {
    return { ok: false, reason: `Pesan min. H-${minLead}`, sessions: [] };
  }
  if (visitDate) {
    const compat = dateSessions.filter((s) => s.baseOpen && (!s.packageId || Number(s.packageId) === Number(pkg.id)));
    if (!compat.length) {
      return { ok: false, reason: 'Tidak ada sesi untuk program ini di tanggal ini', sessions: [] };
    }
    return { ok: true, reason: '', sessions: compat };
  }
  return { ok: true, reason: '', sessions: [] };
}

/** Satu baris program: nama, ringkasan singkat, harga. Rincian lengkap ada di modal. */
function ProgramRow({ program, pkg = null, active, disabledReason = '', onChoose, onDetail }) {
  const wahana = program
    ? (program.complete ? 'Semua wahana' : program.missionCount ? `${program.missionCount} wahana` : 'Cap kunjungan')
    : '';
  const people = pkg ? pkg.items.map((it) => `${it.qty} ${it.name}`).join(' + ') : '';
  const meta = disabledReason || [people, wahana, pkg && pkg.minLeadDays ? `min. H-${pkg.minLeadDays}` : ''].filter(Boolean).join(' · ');
  return (
    <div className={`tk-prog ${active ? 'is-on' : ''} ${disabledReason ? 'is-off' : ''}`}>
      <button type="button" className="tk-prog-main" disabled={Boolean(disabledReason) || !onChoose} onClick={onChoose} aria-pressed={active}>
        <span className="tk-prog-radio" aria-hidden="true" />
        <span className="tk-prog-text">
          <strong>{pkg ? pkg.name : program.name}</strong>
          <small className={disabledReason ? 'is-warn' : ''}>{meta}</small>
        </span>
        {pkg ? <span className="tk-prog-price">{rupiah(pkg.total)}</span> : null}
      </button>
      {onDetail ? <button type="button" className="tk-prog-more" onClick={onDetail}>Rincian</button> : null}
    </div>
  );
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addonPrice(item) {
  return item.discountPct ? item.memberPrice : item.price;
}

function dateParts(value) {
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return {
    day: d.toLocaleDateString('id-ID', { weekday: 'short' }),
    date: d.getDate(),
    month: d.toLocaleDateString('id-ID', { month: 'short' }),
    long: d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

function hhmm(value) {
  return String(value || '').slice(0, 5);
}

function buildRows(types, pkgCounts, extra, prev) {
  const rows = [];
  types.forEach((t) => {
    const nPkg = pkgCounts[t.id] || 0;
    const nExtra = extra[t.id] || 0;
    const oldPkg = prev.filter((r) => Number(r.ticketTypeId) === Number(t.id) && r.inPackage);
    const oldExtra = prev.filter((r) => Number(r.ticketTypeId) === Number(t.id) && !r.inPackage);
    const blank = (inPackage) => ({ ticketTypeId: t.id, ticketTypeName: t.name, inPackage, fullName: '', gender: '', age: '' });
    for (let i = 0; i < nPkg; i += 1) rows.push(oldPkg[i] || blank(true));
    for (let i = 0; i < nExtra; i += 1) rows.push(oldExtra[i] || blank(false));
  });
  return rows;
}

function sessionState(s, leadDays) {
  if (!s.baseOpen) return { open: false, reason: s.baseReason || 'Ditutup' };
  if ((s.daysUntil ?? 0) < leadDays) return { open: false, reason: `Tutup H-${leadDays}` };
  return { open: true, reason: '' };
}

function PackageModal({ pkg, onClose, onChoose, chosen }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="pk-modal" role="dialog" aria-modal="true" aria-labelledby="pk-modal-title" onClick={onClose}>
      <div className="pk-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="pk-modal-head">
          <div>
            <div className="kicker">Rincian paket · {audienceLabel(pkg.audience)}</div>
            <h2 id="pk-modal-title">{pkg.name}</h2>
            <p className="card-desc">
              {pkg.durationMinutes ? `Sekitar ${pkg.durationMinutes} menit` : ''}
              {pkg.minLeadDays ? ` · Pesan paling lambat H-${pkg.minLeadDays}` : ''}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Tutup</button>
        </div>
        <div className="pk-modal-body">
          {pkg.description ? <p className="pk-modal-desc">{pkg.description}</p> : null}

          <h3>Tiket yang termasuk</h3>
          <table className="data">
            <thead><tr><th>Jenis tiket</th><th>Jumlah</th><th>Harga paket / orang</th><th>Subtotal</th></tr></thead>
            <tbody>
              {pkg.items.map((it) => (
                <tr key={it.ticketTypeId}>
                  <td>{it.name}</td>
                  <td>{it.qty} orang</td>
                  <td>
                    {rupiah(it.price)}
                    {it.normalPrice !== it.price ? <small className="pk-strike"> {rupiah(it.normalPrice)}</small> : null}
                  </td>
                  <td>{rupiah(it.qty * it.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pk-total">
            <span>Harga satu paket ({pkg.ticketCount} orang)</span>
            <strong>{rupiah(pkg.total)}</strong>
            {pkg.saving > 0 ? <small>Hemat {rupiah(pkg.saving)} dibanding beli satuan</small> : null}
          </div>

          {pkg.program ? (
            <>
              <h3>Wahana &amp; badge di Lembar Eduventure</h3>
              <div className="lj-prog-badges" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {pkg.program.missions.map((m, i) => <MissionBadge key={m.id} mission={m} preview index={i} compact />)}
              </div>
              {pkg.program.complete ? <p className="hint"><strong>Program lengkap:</strong> semua misi wisata ini, halaman wisata di lembar terisi penuh.</p> : null}
            </>
          ) : null}

          <h3>Pos kunjungan</h3>
          {pkg.posts.length ? (
            <ol className="pk-posts">
              {pkg.posts.map((p) => (
                <li key={p.code}>
                  <span className="pk-post-code">{p.code}</span>
                  <div><strong>{p.title}</strong>{p.description ? <small>{p.description}</small> : null}</div>
                </li>
              ))}
            </ol>
          ) : <p className="hint">Pengelola belum mencantumkan pos.</p>}

          <h3>Yang didapatkan</h3>
          {pkg.benefits.length ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>No</th><th>Fasilitas / Benefit</th><th>Keterangan</th></tr>
                </thead>
                <tbody>
                  {pkg.benefits.map((b, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td><strong>{b.title}</strong></td>
                      <td>{b.description || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="hint">Pengelola belum mencantumkan yang didapatkan.</p>}
        </div>
        <div className="pk-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Kembali</button>
          <button type="button" className="btn btn-primary" onClick={() => onChoose(pkg)}>
            {chosen ? 'Paket ini sudah dipilih' : `Pilih paket ini (${rupiah(pkg.total)})`}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TicketBuyPage({ venueCode, teacher = null, onBack = null }) {
  const draftKey = `kidversa.eduventure.draft.${venueCode}`;
  const savedDraft = useMemo(() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }, [draftKey]);

  const actorName = (teacher && teacher.name) || '';
  const actorPhone = (teacher && teacher.phone) || '';
  const actorEmail = (teacher && teacher.email) || '';
  const hasSchool = Boolean(teacher && teacher.hasSchool);

  const [groupCategory, setGroupCategory] = useState(() => savedDraft?.groupCategory || (hasSchool ? 'school' : 'community'));
  const [institutionName, setInstitutionName] = useState(() => savedDraft?.institutionName || (hasSchool ? (teacher?.schoolName || '') : ''));
  const [picName, setPicName] = useState(() => savedDraft?.picName || actorName);
  const [phone, setPhone] = useState(() => savedDraft?.phone || actorPhone);
  const [picEmail, setPicEmail] = useState(() => savedDraft?.picEmail || actorEmail);
  const [backupPicName, setBackupPicName] = useState(() => savedDraft?.backupPicName || '');
  const [backupPicPhone, setBackupPicPhone] = useState(() => savedDraft?.backupPicPhone || '');

  const buyerType = groupCategory === 'school' ? 'user_guru' : 'umum';
  const [schoolStudents, setSchoolStudents] = useState([]);
  const [schoolClasses, setSchoolClasses] = useState([]);
  const selectableChildren = schoolStudents;

  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  const [step, setStep] = useState(() => (savedDraft?.step && savedDraft.step >= 1 && savedDraft.step <= 2 ? savedDraft.step : 1));
  const [date, setDate] = useState(() => savedDraft?.date || '');
  const [sessionId, setSessionId] = useState(() => savedDraft?.sessionId || null);
  const [extra, setExtra] = useState(() => savedDraft?.extra || {});
  const [rows, setRows] = useState(() => savedDraft?.rows || []);
  const [mode, setMode] = useState(() => savedDraft?.mode || 'satuan');
  const [pkgId, setPkgId] = useState(() => savedDraft?.pkgId || null);
  const [pkgQty, setPkgQty] = useState(() => savedDraft?.pkgQty || 1);
  const [detailPkg, setDetailPkg] = useState(null);
  const [addonSel, setAddonSel] = useState(() => savedDraft?.addonSel || {});
  const [store, setStore] = useState({ items: [], bankAccounts: [] });
  const [idempotencyKey] = useState(() => savedDraft?.idempotencyKey || makeIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [stepError, setStepError] = useState(null);
  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({
        step,
        groupCategory,
        institutionName,
        picName,
        phone,
        picEmail,
        backupPicName,
        backupPicPhone,
        date,
        sessionId,
        extra,
        rows,
        mode,
        pkgId,
        pkgQty,
        addonSel,
        idempotencyKey,
        savedAt: new Date().toISOString(),
      }));
    } catch (e) { /* abaikan */ }
  }, [draftKey, step, groupCategory, institutionName, picName, phone, picEmail, backupPicName, backupPicPhone, date, sessionId, extra, rows, mode, pkgId, pkgQty, addonSel, idempotencyKey]);

  useEffect(() => {
    const controller = new AbortController();
    api.ticketCatalog(venueCode, buyerType, controller.signal)
      .then((data) => {
        setCatalog(data);
        const lead = data.ticketLeadDays || 0;
        if (!date) {
          const firstOpen = data.sessions.find((s) => sessionState(s, lead).open) || data.sessions.find((s) => s.baseOpen);
          const d = firstOpen ? firstOpen.visitDate : '';
          if (d) setDate(d);
          const daySessions = d ? data.sessions.filter((s) => s.visitDate === d) : [];
          const hasPkgOnDay = (data.packages || []).some((p) => programAvailability(p, d, daySessions, lead).ok);
          if (!savedDraft?.mode) setMode(hasPkgOnDay ? 'paket' : 'satuan');
        }
      })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.message); });
    api.storeAddons('wisata', controller.signal)
      .then((data) => setStore({ items: data.items || [], bankAccounts: data.bankAccounts || [] }))
      .catch(() => {});
    if (hasSchool) {
      api.children(controller.signal)
        .then((res) => {
          setSchoolStudents((res && res.children) || []);
          setSchoolClasses((res && res.classes) || []);
        })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [venueCode, buyerType, hasSchool]);

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }, [step]);

  const types = catalog ? catalog.ticketTypes || [] : [];
  const packages = catalog ? catalog.packages || [] : [];
  const programs = catalog ? catalog.programs || [] : [];
  const pkg = mode === 'paket' ? packages.find((p) => p.id === pkgId) || null : null;
  const ticketLead = catalog ? catalog.ticketLeadDays || 0 : 0;
  const leadDays = pkg ? Math.max(pkg.minLeadDays || 0, Object.values(extra).some(Boolean) ? ticketLead : 0) : ticketLead;

  const calendarDays = useMemo(
    () => (catalog ? summarizeDays(catalog.sessions, (s) => (s.baseOpen ? { open: true, reason: '' } : { open: false, reason: s.baseReason || 'Ditutup' })) : new Map()),
    [catalog]
  );

  const sessions = catalog ? catalog.sessions.filter((s) => s.visitDate === date) : [];
  const dateHasFreeSession = useMemo(
    () => sessions.some((s) => s.baseOpen && !s.packageId && (s.daysUntil ?? 0) >= ticketLead),
    [sessions, ticketLead]
  );
  const pkgStatuses = useMemo(
    () => new Map(packages.map((p) => [p.id, programAvailability(p, date, sessions, ticketLead)])),
    [packages, date, sessions, ticketLead]
  );
  const availablePackages = useMemo(
    () => packages.filter((p) => (pkgStatuses.get(p.id) || {}).ok),
    [packages, pkgStatuses]
  );

  const pkgCounts = useMemo(() => {
    const out = {};
    if (pkg) pkg.items.forEach((it) => { out[it.ticketTypeId] = it.qty * pkgQty; });
    return out;
  }, [pkg, pkgQty]);

  const session = catalog ? catalog.sessions.find((s) => s.id === sessionId) : null;
  const sessionMatchesMode = session
    ? (pkg ? (!session.packageId || Number(session.packageId) === Number(pkg.id)) : !session.packageId)
    : false;
  const sessionOk = session ? (sessionState(session, leadDays).open && sessionMatchesMode) : false;
  const count = rows.length;
  const extraTotal = types.reduce((sum, t) => sum + (extra[t.id] || 0) * t.price, 0);
  const ticketTotal = (pkg ? pkg.total * pkgQty : 0) + extraTotal;
  const seatLimit = Math.min(session ? session.remainingSeats : 0, catalog ? catalog.maxParticipants : 100);

  const addonLines = store.items
    .filter((i) => Number(addonSel[i.id]) > 0)
    .map((i) => ({ id: i.id, name: i.name, qty: Number(addonSel[i.id]), price: addonPrice(i) }));
  const kvBank = store.bankAccounts[0] || null;
  const addonFee = addonLines.length && kvBank ? Number(kvBank.adminFee) || 0 : 0;
  const addonTotal = addonLines.length ? addonLines.reduce((sum, a) => sum + a.qty * a.price, 0) + addonFee : 0;
  const grandTotal = ticketTotal + addonTotal;

  useEffect(() => {
    if (session && !sessionOk) setSessionId(null);
  }, [session, sessionOk]);

  function rebuild(nextPkgCounts, nextExtra) {
    setRows((prev) => buildRows(types, nextPkgCounts, nextExtra, prev));
  }

  function changeExtra(type, delta) {
    const current = extra[type.id] || 0;
    if (delta > 0 && count >= seatLimit) return;
    const updated = { ...extra, [type.id]: Math.max(0, current + delta) };
    setExtra(updated);
    rebuild(pkgCounts, updated);
  }

  function countsFor(p, n) {
    const out = {};
    p.items.forEach((it) => { out[it.ticketTypeId] = it.qty * n; });
    return out;
  }

  function choosePackage(p) {
    const st = pkgStatuses.get(p.id);
    if (date && st && !st.ok) return;
    setMode('paket');
    setPkgId(p.id);
    setPkgQty(1);
    setExtra({});
    rebuild(countsFor(p, 1), {});
    if (st && st.sessions && st.sessions.length) {
      const stillOk = sessionId && st.sessions.some((s) => s.id === sessionId);
      if (!stillOk) setSessionId(st.sessions.length === 1 ? st.sessions[0].id : null);
    }
    setDetailPkg(null);
  }

  function handleDateChange(nextDate) {
    setDate(nextDate);
    setSessionId(null);
    if (!catalog) return;
    const nextSessions = catalog.sessions.filter((s) => s.visitDate === nextDate);
    const currentPkg = mode === 'paket' ? packages.find((p) => p.id === pkgId) : null;
    if (currentPkg && !programAvailability(currentPkg, nextDate, nextSessions, ticketLead).ok) {
      setPkgId(null);
      setPkgQty(1);
      setMode('satuan');
      setExtra({});
      setRows([]);
    }
  }

  function changePkgQty(delta) {
    if (!pkg) return;
    const n = Math.max(1, Math.min(20, pkgQty + delta));
    if (delta > 0 && session && count + pkg.ticketCount > seatLimit) return;
    setPkgQty(n);
    rebuild(countsFor(pkg, n), extra);
  }

  function switchMode(next) {
    if (next === mode) return;
    setMode(next);
    setPkgId(null);
    setPkgQty(1);
    setExtra({});
    setRows([]);
  }

  function childAgeText(c) {
    if (c.age !== null && c.age !== undefined && c.age !== '') return String(c.age);
    if (c.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(String(c.birthDate).slice(0, 10))) {
      const now = new Date();
      const [y, m, d] = String(c.birthDate).slice(0, 10).split('-').map(Number);
      let age = now.getFullYear() - y;
      if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
      if (age >= 0 && age <= 120) return String(age);
    }
    return '';
  }

  function preferredTypeFor(kind = 'child') {
    if (!types.length) return null;
    const isChildType = (t) => /(anak|siswa|pelajar|child|kid|tk|sd|paud)/i.test(t.name);
    const isAdultType = (t) => /(dewasa|umum|orang tua|guru|pendamping|wali|adult)/i.test(t.name);
    if (kind === 'child') return types.find(isChildType) || types[0];
    return types.find(isAdultType) || types[types.length - 1] || types[0];
  }

  function toggleFamilyChild(c) {
    const cid = Number(c.id);
    const existingIdx = rows.findIndex((r) => Number(r.childId) === cid);
    if (existingIdx >= 0) {
      removeParticipantRow(existingIdx);
      return;
    }
    const targetType = preferredTypeFor('child');
    const emptyChildIdx = rows.findIndex((r) => !String(r.fullName || '').trim() && !r.childId && targetType && Number(r.ticketTypeId) === Number(targetType.id));
    const emptyAnyIdx = emptyChildIdx >= 0 ? emptyChildIdx : rows.findIndex((r) => !String(r.fullName || '').trim() && !r.childId);
    const patch = {
      childId: cid,
      className: c.className || '',
      fullName: c.name,
      gender: c.gender === 'P' ? 'P' : 'L',
      age: childAgeText(c),
    };
    if (emptyAnyIdx >= 0) {
      setRows((prev) => prev.map((r, i) => (i === emptyAnyIdx ? { ...r, ...patch } : r)));
      return;
    }
    if (!session || !targetType || count >= seatLimit) {
      setStepError(!session ? 'Pilih sesi jam dulu untuk menambah peserta siswa.' : `Sisa kuota sesi ini ${seatLimit} pengunjung.`);
      return;
    }
    if (pkg) {
      if (pkgQty >= 20 || count + pkg.ticketCount > seatLimit) {
        setStepError(`Sisa kuota sesi ini ${seatLimit} pengunjung.`);
        return;
      }
      setStepError(null);
      const added = buildRows(types, countsFor(pkg, 1), {}, []);
      const slotIdx = added.findIndex((r) => Number(r.ticketTypeId) === Number(targetType.id));
      const putAt = slotIdx >= 0 ? slotIdx : 0;
      if (added[putAt]) added[putAt] = { ...added[putAt], ...patch };
      setPkgQty((q) => q + 1);
      setRows((prev) => [...prev, ...added]);
      return;
    }
    setStepError(null);
    const updatedExtra = { ...extra, [targetType.id]: (extra[targetType.id] || 0) + 1 };
    setExtra(updatedExtra);
    setRows((prev) => [...prev, { ticketTypeId: targetType.id, ticketTypeName: targetType.name, inPackage: false, ...patch }]);
  }

  function appendStudentList(studentList) {
    if (!studentList || !studentList.length) return;
    if (!session) {
      setStepError('Pilih tanggal dan sesi jam dulu sebelum menambahkan siswa.');
      return;
    }
    setStepError(null);
    const targetType = preferredTypeFor('child');
    if (!targetType) return;
    const assignedIds = new Set(rows.map((r) => Number(r.childId)).filter(Boolean));
    const toAdd = studentList.filter((c) => !assignedIds.has(Number(c.id)));
    if (!toAdd.length) return;
    let nextRows = [...rows];
    let nextExtra = { ...extra };
    let nextPkgQty = pkgQty;
    for (const c of toAdd) {
      const patch = {
        childId: Number(c.id),
        className: c.className || '',
        fullName: c.name,
        gender: c.gender === 'P' ? 'P' : 'L',
        age: childAgeText(c),
      };
      const emptyIdx = nextRows.findIndex((r) => !String(r.fullName || '').trim() && !r.childId && Number(r.ticketTypeId) === Number(targetType.id));
      const fallbackIdx = emptyIdx >= 0 ? emptyIdx : nextRows.findIndex((r) => !String(r.fullName || '').trim() && !r.childId);
      if (fallbackIdx >= 0) {
        nextRows = nextRows.map((r, i) => (i === fallbackIdx ? { ...r, ...patch } : r));
      } else if (pkg) {
        if (nextPkgQty < 20 && nextRows.length + pkg.ticketCount <= seatLimit) {
          const added = buildRows(types, countsFor(pkg, 1), {}, []);
          const slotIdx = added.findIndex((r) => Number(r.ticketTypeId) === Number(targetType.id));
          const putAt = slotIdx >= 0 ? slotIdx : 0;
          if (added[putAt]) added[putAt] = { ...added[putAt], ...patch };
          nextPkgQty += 1;
          nextRows = [...nextRows, ...added];
        }
      } else if (nextRows.length < seatLimit) {
        nextExtra = { ...nextExtra, [targetType.id]: (nextExtra[targetType.id] || 0) + 1 };
        nextRows.push({ ticketTypeId: targetType.id, ticketTypeName: targetType.name, inPackage: false, ...patch });
      }
    }
    setPkgQty(nextPkgQty);
    setExtra(nextExtra);
    setRows(nextRows);
  }

  function fillAllFamilyChildren() {
    appendStudentList(selectableChildren);
  }

  function removeParticipantRow(index) {
    const target = rows[index];
    if (!target) return;
    if (target.inPackage) {
      setRows((prev) => prev.map((r, i) => (i === index ? { ...r, childId: null, className: '', fullName: '', gender: '', age: '' } : r)));
      return;
    }
    setExtra((prev) => ({
      ...prev,
      [target.ticketTypeId]: Math.max(0, (prev[target.ticketTypeId] || 0) - 1),
    }));
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  function addManualRow(customRow = null) {
    const targetType = (customRow && types.find((t) => Number(t.id) === Number(customRow.ticketTypeId))) || preferredTypeFor('child');
    if (!session || !targetType || count >= seatLimit) {
      setStepError(!session ? 'Pilih sesi jam dulu untuk menambah peserta.' : `Sisa kuota sesi ini ${seatLimit} pengunjung.`);
      return;
    }
    setStepError(null);
    if (pkg && !customRow) {
      if (pkgQty >= 20 || count + pkg.ticketCount > seatLimit) {
        setStepError(`Sisa kuota sesi ini ${seatLimit} pengunjung.`);
        return;
      }
      const added = buildRows(types, countsFor(pkg, 1), {}, []);
      setPkgQty((q) => q + 1);
      setRows((prev) => [...prev, ...added]);
      return;
    }
    setExtra((prev) => ({ ...prev, [targetType.id]: (prev[targetType.id] || 0) + 1 }));
    setRows((prev) => [...prev, {
      ticketTypeId: targetType.id,
      ticketTypeName: targetType.name,
      inPackage: false,
      childId: null,
      className: '',
      fullName: customRow ? customRow.fullName : '',
      gender: customRow ? customRow.gender : '',
      age: customRow ? customRow.age : '',
    }]);
  }

  function clearAllRows() {
    setExtra({});
    setPkgQty(1);
    setRows(pkg ? buildRows(types, countsFor(pkg, 1), {}, []) : []);
  }

  function chooseSession(s) {
    setSessionId(s.id);
    if (count > s.remainingSeats) {
      setExtra({});
      setPkgQty(1);
      setRows(pkg ? buildRows(types, countsFor(pkg, 1), {}, []) : []);
    }
  }

  function handleImport(imported) {
    if (pkg) {
      const result = fillInOrder(rows, imported);
      setRows(result.rows);
      return result.message;
    }
    const byName = new Map(types.map((t) => [t.name.toLowerCase(), t]));
    const fallbackType = preferredTypeFor('child') || types[0];
    if (!fallbackType) throw new Error('Wisata belum mengatur jenis tiket.');
    if (session && imported.length > seatLimit) {
      throw new Error(`Berkas berisi ${imported.length} orang, sisa kuota sesi ini ${seatLimit} pengunjung.`);
    }
    const nextExtra = {};
    const nextRows = imported.map((r) => {
      const matched = byName.get(String(r.ticketType || '').toLowerCase()) || fallbackType;
      nextExtra[matched.id] = (nextExtra[matched.id] || 0) + 1;
      return {
        ticketTypeId: matched.id,
        ticketTypeName: matched.name,
        inPackage: false,
        fullName: r.fullName,
        gender: r.gender || '',
        age: r.age || '',
      };
    });
    setExtra(nextExtra);
    setRows(nextRows);
    return `${nextRows.length} peserta berhasil dimuat & disesuaikan jenis tiketnya.`;
  }

  function step1Problem() {
    if (mode === 'paket' && !pkg) return 'Pilih program dulu.';
    if (!session || !sessionOk) return 'Pilih tanggal dan sesi yang masih tersedia.';
    if (!count) return 'Tambahkan minimal satu tiket.';
    if (count > session.remainingSeats) return `Sisa kuota sesi ini ${session.remainingSeats} pengunjung.`;
    const problems = participantProblems(rows);
    if (problems.length) return problems.slice(0, 3).join(' ');
    return null;
  }

  function goStep(next) {
    setStepError(null);
    if (next > 1) {
      const problem = step1Problem();
      if (problem) { setStep(1); setStepError(problem); return; }
    }
    setStep(next);
  }

  async function submit() {
    setSubmitError(null);
    const problem = step1Problem();
    if (problem) { setStep(1); setStepError(problem); return; }
    if (groupCategory === 'school' && !hasSchool) {
      setSubmitError('Akun Anda belum terhubung ke sekolah. Hubungkan di Profil atau pilih kategori Komunitas / Rombongan lainnya.');
      return;
    }
    if (groupCategory !== 'school' && institutionName.trim().length < 2) {
      setSubmitError('Isi nama komunitas / organisasi / rombongan.');
      return;
    }
    if (picName.trim().length < 2) { setSubmitError('Isi nama penanggung jawab (PIC).'); return; }
    if (String(phone).replace(/[^0-9]/g, '').length < 8) { setSubmitError('Isi nomor WhatsApp PIC (minimal 8 digit).'); return; }
    setSubmitting(true);
    let created = null;
    try {
      const data = await api.ticketCreate({
        venueCode,
        sessionId: session.id,
        groupCategory,
        institutionName: institutionName.trim() || (teacher?.schoolName || ''),
        buyerName: picName.trim(),
        buyerPhone: phone.trim(),
        buyerEmail: picEmail.trim(),
        backupPicName: backupPicName.trim(),
        backupPicPhone: backupPicPhone.trim(),
        idempotencyKey,
        packageId: pkg ? pkg.id : undefined,
        packageQty: pkg ? pkgQty : undefined,
        participants: rows.map((p) => ({
          ticketTypeId: p.ticketTypeId,
          childId: p.childId || undefined,
          fullName: p.fullName.trim(),
          gender: p.gender || undefined,
          age: p.age !== '' && p.age !== null && p.age !== undefined ? Number(p.age) : undefined,
        })),
        addons: addonLines.map((a) => ({ itemId: a.id, qty: a.qty })),
      });
      created = data.ticket;
      try { window.localStorage.removeItem(draftKey); } catch (e) {}

      const code = encodeURIComponent(created.ticketCode);
      let target = `/tiket/${code}`;
      if (created.canPay) target = `/tiket/${code}/bayar`;
      else if (['paid', 'visited'].includes(created.status)) target = `/tiket/${code}/e-tiket`;
      navigate(target);
    } catch (err) {
      if (created) {
        try { window.localStorage.removeItem(draftKey); } catch (e) {}
        navigate(`/tiket/${encodeURIComponent(created.ticketCode)}`);
        return;
      }
      setSubmitError(err.message);
      setSubmitting(false);
    }
  }

  if (error) {
    return (
      <main className="page page-narrow" style={{ maxWidth: 720 }}>
        <div className="alert alert-error">{error}</div>
        <a className="btn btn-ghost" href="/tiket/beli">Kembali ke peta Eduventure</a>
      </main>
    );
  }
  if (!catalog) {
    return (
      <main className="page">
        <div className="skeleton" style={{ height: 180 }} />
        <div className="skeleton" style={{ height: 120, marginTop: 12 }} />
      </main>
    );
  }

  const v = catalog.venue;
  const typeSteppers = (label) => (
    <div className="tk-types">
      {label ? <p className="tk-types-label">{label}</p> : null}
      {types.map((t) => {
        const n = extra[t.id] || 0;
        return (
          <div key={t.id} className={`tk-type ${n ? 'is-on' : ''}`}>
            <div className="tk-type-text">
              <strong>{t.name}</strong>
              {t.description ? <small>{t.description}</small> : null}
              <em>{t.price ? rupiah(t.price) : 'Gratis'}{pkg ? ' (harga normal)' : ''}</em>
            </div>
            <div className="tk-stepper" aria-label={`Jumlah tiket ${t.name}`}>
              <button type="button" onClick={() => changeExtra(t, -1)} disabled={!n} aria-label={`Kurangi tiket ${t.name}`}>-</button>
              <span aria-live="polite">{n}</span>
              <button type="button" onClick={() => changeExtra(t, 1)} disabled={!session || count >= seatLimit} aria-label={`Tambah tiket ${t.name}`}>+</button>
            </div>
          </div>
        );
      })}
      {!session ? <p className="hint">Pilih sesi jam dulu untuk menambah tiket.</p> : null}
      {session && count >= seatLimit ? <p className="hint">Jumlah tiket sudah mencapai sisa kuota sesi ini ({seatLimit} pengunjung).</p> : null}
    </div>
  );

  const ticketComposition = [];
  rows.forEach((r) => {
    const unit = types.find((t) => Number(t.id) === Number(r.ticketTypeId));
    const pPrice = r.inPackage && pkg
      ? ((pkg.items.find((it) => Number(it.ticketTypeId) === Number(r.ticketTypeId)) || {}).price ?? (unit?.price || 0))
      : (unit?.price || 0);
    const label = `${r.ticketTypeName || 'Tiket'}${r.inPackage ? ' (Paket)' : ''}`;
    const found = ticketComposition.find((x) => x.label === label);
    if (found) found.qty += 1;
    else ticketComposition.push({ label, qty: 1, price: pPrice });
  });

  let sub = 0;
  const subNo = () => { sub += 1; return sub; };

  return (
    <>
      <header className="tk-hero">
        <div className="tk-hero-cover">
          {v.coverUrl ? <img src={v.coverUrl} alt={`Foto ${v.name}`} /> : <span>{v.name.slice(0, 1)}</span>}
        </div>
        <div className="tk-hero-text">
          {onBack ? (
            <button type="button" className="tk-back link-btn" onClick={onBack}>Kembali</button>
          ) : (
            <a href="/tiket/beli" className="tk-back">Kembali</a>
          )}
          <h1 className="app-title">{v.name}</h1>
          <p className="app-sub">{[v.city, v.hasPhotobooth ? 'Ada photobooth' : null].filter(Boolean).join(' · ')}</p>
        </div>
      </header>

      <main className="page" style={{ maxWidth: 920 }}>
        <div className="tk-buy-main">
          <nav className="stepper edu-stepper" aria-label="Langkah pemesanan Eduventure">
            {STEPS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`stepper-item ${step === item.key ? 'is-active' : ''} ${step > item.key ? 'is-done' : ''}`}
                onClick={() => goStep(item.key)}
                aria-current={step === item.key ? 'step' : undefined}
              >
                <span className="stepper-num">{item.key}</span>
                <span className="stepper-label">{item.label}</span>
              </button>
            ))}
          </nav>

          {/* ------------------------------------------------ 1. JADWAL -> PROGRAM -> SESI -> PESERTA */}
          {step === 1 ? (
            <>
              <section className="card">
                <div className="tk-step"><span>{subNo()}</span><h2 className="card-title">Pilih tanggal</h2></div>
                {calendarDays.size === 0 ? (
                  <div className="tk-empty">Belum ada jadwal dibuka.</div>
                ) : (
                  <VisitCalendar
                    days={calendarDays}
                    holidays={(catalog.calendar && catalog.calendar.holidays) || []}
                    today={catalog.today}
                    lastDate={catalog.calendar ? catalog.calendar.lastDate : null}
                    value={date}
                    onChange={handleDateChange}
                  />
                )}

                <div className="tk-step tk-step-sub">
                  <span>{subNo()}</span>
                  <h2 className="card-title">
                    Pilih program
                  </h2>
                </div>
                {!date ? (
                  <div className="tk-empty">Pilih tanggal dulu.</div>
                ) : (
                  <>
                    {packages.length ? (
                      <>
                        <div className="tk-mode" role="tablist" aria-label="Cara membeli tiket">
                          <button type="button" role="tab" aria-selected={mode === 'paket'} className={mode === 'paket' ? 'is-on' : ''} onClick={() => switchMode('paket')}>
                            Program
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={mode === 'satuan'}
                            className={mode === 'satuan' ? 'is-on' : ''}
                            disabled={!dateHasFreeSession}
                            onClick={() => switchMode('satuan')}
                          >
                            Tiket satuan
                          </button>
                        </div>

                        {mode === 'paket' ? (
                          <div className="tk-progs">
                            {packages.map((p) => {
                              const prog = p.program || programs.find((x) => Number(x.id) === Number(p.id));
                              const st = pkgStatuses.get(p.id) || { ok: true, reason: '' };
                              return (
                                <ProgramRow
                                  key={p.id}
                                  program={prog}
                                  pkg={p}
                                  active={pkgId === p.id}
                                  disabledReason={st.ok ? '' : st.reason}
                                  onChoose={() => choosePackage(p)}
                                  onDetail={() => setDetailPkg(p)}
                                />
                              );
                            })}
                          </div>
                        ) : null}
                      </>
                    ) : null}

                    {catalog.freeProgram && dateHasFreeSession && mode === 'satuan' ? (
                      <div className="tk-progs">
                        <ProgramRow program={catalog.freeProgram} active />
                      </div>
                    ) : null}

                    {!packages.length && !dateHasFreeSession ? (
                      <div className="tk-empty">Tidak ada program pada tanggal ini.</div>
                    ) : null}
                  </>
                )}

                <div className="tk-step tk-step-sub"><span>{subNo()}</span><h2 className="card-title">Pilih jam</h2></div>
                {!date ? <div className="tk-empty">Pilih tanggal dulu.</div> : (
                  <>
                    <div className="tk-sessions">
                      {sessions.map((s) => {
                        const baseSt = sessionState(s, leadDays);
                        const wrongProgram = Boolean(
                          (pkg && s.packageId && Number(s.packageId) !== Number(pkg.id))
                          || (!pkg && mode === 'satuan' && s.packageId)
                        );
                        const progObj = s.packageId ? programs.find((p) => Number(p.id) === Number(s.packageId)) : null;
                        const st = wrongProgram
                          ? { open: false, reason: progObj ? `Khusus ${progObj.name}` : 'Khusus program lain' }
                          : baseSt;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className={`tk-session ${sessionId === s.id ? 'is-on' : ''}`}
                            disabled={!st.open}
                            onClick={() => chooseSession(s)}
                            aria-pressed={sessionId === s.id}
                          >
                            <strong>{hhmm(s.startTime)}{s.endTime ? ` - ${hhmm(s.endTime)}` : ''}</strong>
                            {s.title && !/^sesi kunjungan$/i.test(s.title.trim()) ? <span>{s.title}</span> : null}
                            {progObj ? (
                              <small className="tk-session-prog">{/^program\s/i.test(progObj.name) ? progObj.name : `Program ${progObj.name}`}</small>
                            ) : null}
                            <small>{st.open ? `Sisa ${s.remainingSeats}` : st.reason}</small>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="tk-step tk-step-sub">
                  <span>{subNo()}</span>
                  <h2 className="card-title">
                    {mode === 'paket' ? 'Jumlah paket' : 'Jumlah tiket'}
                  </h2>
                </div>
                {mode === 'paket' ? (
                  !pkg ? (
                    <div className="tk-empty">Pilih program dulu.</div>
                  ) : !session || !sessionOk ? (
                    <div className="tk-empty">
                      Pilih jam dulu.
                    </div>
                  ) : (
                    <div className="tk-type is-on" style={{ display: 'grid', gap: 10 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                        <div className="tk-type-text">
                          <strong>{pkg.name}</strong>
                          <small>
                            {pkg.items.map((it) => `${it.qty * pkgQty} ${it.name} (${rupiah(it.price)})`).join(' + ')}
                          </small>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                          <div className="tk-stepper" aria-label="Jumlah program">
                            <button type="button" onClick={() => changePkgQty(-1)} disabled={pkgQty <= 1} aria-label="Kurangi jumlah program">-</button>
                            <span aria-live="polite">{pkgQty}x</span>
                            <button type="button" onClick={() => changePkgQty(1)} disabled={pkgQty >= 20 || count + pkg.ticketCount > seatLimit} aria-label="Tambah jumlah program">+</button>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <strong style={{ fontSize: 18, color: 'var(--brand, #4e1d69)' }}>{rupiah(pkg.total * pkgQty)}</strong>
                            {pkg.saving > 0 ? <small style={{ display: 'block', color: 'var(--muted)' }}>Hemat {rupiah(pkg.saving * pkgQty)}</small> : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                ) : types.length === 0 ? (
                  <div className="tk-empty">Jenis tiket belum diatur pengelola.</div>
                ) : typeSteppers('')}

                <div className="tk-step tk-step-sub"><span>{subNo()}</span><h2 className="card-title">Data peserta ({count})</h2></div>
                                <ParticipantsEditor
                  value={rows}
                  onChange={setRows}
                  onImport={handleImport}
                  venueCode={venueCode}
                  types={types}
                  showStudentPicker={groupCategory === 'school' && hasSchool}
                  familyChildren={selectableChildren}
                  schoolClasses={schoolClasses}
                  pickerTitle={`Siswa Sekolah (${schoolStudents.length} Anak)`}
                  pickerNote="Cari nama atau pilih kelas."
                  parentProfile={null}
                  onToggleFamilyChild={toggleFamilyChild}
                  onSelectClassChildren={appendStudentList}
                  onFillAllFamilyChildren={fillAllFamilyChildren}
                  onAddManualRow={addManualRow}
                  onRemoveRow={removeParticipantRow}
                  onClearRows={clearAllRows}
                />

                {stepError ? <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{stepError}</div> : null}
                <div className="step-foot">
                  <span className="step-hint">{count ? `${count} peserta · ${rupiah(ticketTotal)}` : 'Belum ada peserta'}</span>
                  <button type="button" className="btn btn-primary" onClick={() => goStep(2)}>Lanjut</button>
                </div>
              </section>
            </>
          ) : null}

          {/* ------------------------------------------------ 2. ADD-ONS */}
          {step === 2 ? (
            <section className="card">
              <div className="tk-step"><span>2</span><h2 className="card-title">Tambahan (opsional)</h2></div>
              <p className="card-desc">Boleh dilewati. Produk diambil di lokasi.</p>
              {store.items.length ? (
                <KidversaAddonPicker
                  context="wisata"
                  visitDate={date}
                  value={addonSel}
                  onChange={setAddonSel}
                  suggestedQty={count || 1}
                  title="Pilih produk"
                  note="Dibayar sekaligus di langkah pembayaran."
                />
              ) : (
                <div className="tk-empty">Belum ada produk add-on yang tersedia saat ini.</div>
              )}
              <div className="step-foot">
                <button type="button" className="btn btn-ghost" onClick={() => goStep(1)}>Kembali</button>
                <button type="button" className="btn btn-primary" onClick={() => goStep(3)}>
                  {addonLines.length ? 'Lanjut bayar' : 'Lewati'}
                </button>
              </div>
            </section>
          ) : null}

          {/* ------------------------------------------------ 3. PEMBAYARAN */}
          {step === 3 ? (
            <section className="card">
              <div className="tk-step"><span>3</span><h2 className="card-title">Data PIC &amp; ringkasan</h2></div>

              <div className="tk-sum">
                <div>
                  <strong>{date ? dateParts(date).long : '-'}</strong>
                  {' · '}
                  {session ? `${hhmm(session.startTime)}${session.endTime ? ` - ${hhmm(session.endTime)}` : ''}` : '-'}
                  {' · '}
                  {count} peserta
                  {pkg ? ` · ${pkg.name}${pkgQty > 1 ? ` x${pkgQty}` : ''}` : ''}
                </div>
              </div>

              <dl className="tk-dl" style={{ marginBottom: 14 }}>
                {ticketComposition.map((c) => (
                  <div key={c.label}><dt>{c.qty} &times; {c.label} ({rupiah(c.price)})</dt><dd>{rupiah(c.qty * c.price)}</dd></div>
                ))}
                {addonLines.map((a) => (
                  <div key={a.id}><dt>{a.qty} &times; {a.name} (Pickup di lokasi)</dt><dd>{rupiah(a.qty * a.price)}</dd></div>
                ))}
                {addonFee ? <div><dt>Biaya admin add-on</dt><dd>{rupiah(addonFee)}</dd></div> : null}
                <div className="tk-dl-total"><dt>Total</dt><dd><strong>{rupiah(grandTotal)}</strong></dd></div>
              </dl>

              <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--line)', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <strong>Rombongan &amp; PIC</strong>
                  <select
                    className="select"
                    style={{ maxWidth: 240, padding: '4px 8px', fontSize: 12.5 }}
                    value={groupCategory}
                    onChange={(e) => {
                      const next = e.target.value;
                      setGroupCategory(next);
                      if (next === 'school' && hasSchool && !institutionName) {
                        setInstitutionName(teacher?.schoolName || '');
                      }
                    }}
                    aria-label="Kategori rombongan"
                  >
                    {GROUP_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="tk-inst">{groupCategory === 'school' ? 'Nama Sekolah / Lembaga' : 'Nama Komunitas / Rombongan *'}</label>
                    <input
                      id="tk-inst"
                      className="input"
                      placeholder={groupCategory === 'school' ? 'Nama sekolah' : 'Nama komunitas / rombongan'}
                      value={institutionName}
                      onChange={(e) => setInstitutionName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="tk-pic">Nama PIC Utama *</label>
                    <input id="tk-pic" className="input" required value={picName} onChange={(e) => setPicName(e.target.value)} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="tk-phone">Nomor WhatsApp PIC *</label>
                    <input id="tk-phone" className="input" required inputMode="tel" placeholder="08xxxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="tk-email">Email PIC (opsional)</label>
                    <input id="tk-email" className="input" type="email" value={picEmail} onChange={(e) => setPicEmail(e.target.value)} />
                  </div>
                </div>
                <details style={{ marginTop: 10 }}>
                  <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 700 }}>PIC cadangan (opsional)</summary>
                  <div className="form-grid">
                    <div className="field">
                      <label className="label" htmlFor="tk-bpic">Nama</label>
                      <input id="tk-bpic" className="input" value={backupPicName} onChange={(e) => setBackupPicName(e.target.value)} />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="tk-bphone">WhatsApp</label>
                      <input id="tk-bphone" className="input" inputMode="tel" placeholder="08xxxxxxxxxx" value={backupPicPhone} onChange={(e) => setBackupPicPhone(e.target.value)} />
                    </div>
                  </div>
                </details>
              </div>

              <p className="hint">
                {grandTotal > 0 ? 'Berikutnya: surat kunjungan dikirim sistem langsung ke pengelola wisata. Bayar setelah disetujui.' : 'Gratis. E-tiket langsung aktif.'}
              </p>

              {submitError ? <div className="alert alert-error" role="alert" style={{ marginTop: 10 }}>{submitError}</div> : null}

              <div className="step-foot">
                <button type="button" className="btn btn-ghost" onClick={() => goStep(2)} disabled={submitting}>Kembali</button>
                <button type="button" className="btn btn-primary" onClick={submit} disabled={submitting}>
                  {submitting ? 'Memproses pesanan...' : (grandTotal > 0 ? 'Lanjut kirim surat' : 'Terbitkan E-Tiket')}
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </main>

      {detailPkg ? (
        <PackageModal
          pkg={detailPkg}
          chosen={pkgId === detailPkg.id && mode === 'paket'}
          onClose={() => setDetailPkg(null)}
          onChoose={(p) => choosePackage(p)}
        />
      ) : null}
    </>
  );
}
