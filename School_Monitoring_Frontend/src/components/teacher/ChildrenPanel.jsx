import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api/client.js';
import { useFocusPage } from '../common/FocusPage.jsx';

/**
 * ChildrenPanel - Kelola Data Anak, Kelas Numerik + Kode Sekolah, Kenaikan Kelas, & Excel.
 *
 * Menyesuaikan jenjang sekolah:
 *   - PAUD/TK : Tingkat 1 (KB), 2 (TK A), 3 (TK B) + Kode Rombel
 *   - SD/MI   : Tingkat numerik 1–6 + Kode Rombel (A, B, 1, ...)
 *   - SMP/MTs : Tingkat numerik 7–9 + Kode Rombel
 *   - SMA/SMK : Tingkat numerik 10–12 + Kode Rombel / Jurusan
 */

const EMPTY_FORM = {
  name: '',
  gender: 'L',
  class_name: '',
  entry_status: 'baru',
  academic_year: '2026/2027',
  nisn: '',
  birth_date: '',
  parent_name: '',
  parent_phone: '',
  access_code: '',
};

const ENTRY_STATUS_LABEL = {
  aktif: 'Aktif',
  baru: 'Anak Baru',
  pindahan: 'Pindahan',
  lulus: 'Lulus / Alumni',
};

/** Pratinjau nama kelas: tingkat 5 + huruf A = "5A"; TK A + A = "TK A-A". */
function previewClassName(gradeLevel, classCode, levelConfig) {
  const num = parseInt(gradeLevel, 10);
  if (!Number.isFinite(num)) return '';
  const code = String(classCode || '').trim().toUpperCase();
  if (levelConfig && levelConfig.code === 'PAUD') {
    const grade = (levelConfig.grades || []).find((g) => g.value === num);
    const prefix = grade ? grade.short : `Kelompok ${num}`;
    if (!code) return prefix;
    return /^[A-Z0-9]{1,2}$/.test(code) ? `${prefix}-${code}` : `${prefix} ${code}`;
  }
  if (!code) return String(num);
  return /^[A-Z0-9]{1,3}$/.test(code) ? `${num}${code}` : `${num} ${code}`;
}

const classKey = (child) => child.className || '-';
const classTitle = (name) => (name === '-' ? 'Tanpa kelas' : `Kelas ${name}`);

export default function ChildrenPanel({ data, children, classes, brand, teacher, reload, notify, initialClassFilter = '' }) {
  const [search, setSearch] = useState('');
  const [schoolClasses, setSchoolClasses] = useState([]);
  const [allSchoolClasses, setAllSchoolClasses] = useState([]);
  const [levelConfig, setLevelConfig] = useState(null);
  // Daftar kelas dulu; satu kelas dibuka sebagai halaman sendiri (tombol kembali ponsel berfungsi).
  const [pickedClass, openClass, closeClass] = useFocusPage();
  const [linkedClass, setLinkedClass] = useState(initialClassFilter); // dari tautan ?kelas=
  const classFilter = pickedClass || linkedClass;
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [statusFilter, setStatusFilter] = useState('active_all'); // active_all | all | aktif | baru | pindahan | lulus

  const [modalOpen, setModalOpen] = useState(false);
  // Cari anak yang sudah punya Eduventure Journey Digital (pindahan / naik kelas / didaftarkan orang tua).
  const [lookup, setLookup] = useState({ code: '', nisn: '', name: '', birthDate: '' });
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupProof, setLookupProof] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [importInfo, setImportInfo] = useState(null);
  const fileRef = useRef(null);

  // Modal Kelola Kelas (Tingkat Numerik + Kode Sekolah)
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [newGradeLevel, setNewGradeLevel] = useState('');
  const [newClassCode, setNewClassCode] = useState('A');
  const [classBusy, setClassBusy] = useState('');

  // Modal Naik Kelas Massal & Per-Siswa
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [promoFrom, setPromoFrom] = useState('');
  const [promoTo, setPromoTo] = useState('');
  const [promoGraduate, setPromoGraduate] = useState(false);
  const [promoYear, setPromoYear] = useState('2026/2027');
  const [promoSelectedIds, setPromoSelectedIds] = useState([]);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoPreviewData, setPromoPreviewData] = useState(null);

  // Modal Pindah Kelas (Mutasi Rombel)
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferIds, setTransferIds] = useState([]);
  const [transferToClass, setTransferToClass] = useState('');
  const [transferReason, setTransferReason] = useState('pindah_kelas');
  const [transferYear, setTransferYear] = useState('2026/2027');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  // Modal Riwayat Kelas Siswa
  const [historyModal, setHistoryModal] = useState(null);

  const loadSchoolClasses = useCallback(async () => {
    try {
      const result = await api.classes();
      const cls = result.classes || [];
      setSchoolClasses(cls);
      setAllSchoolClasses(result.allSchoolClasses || cls);
      setLevelConfig(result.levelConfig || null);
      if (result.levelConfig?.grades?.length > 0) {
        setNewGradeLevel((prev) => prev || String(result.levelConfig.grades[0].value));
      }
      return cls;
    } catch (err) {
      setSchoolClasses([]);
      setAllSchoolClasses([]);
      return [];
    } finally {
      setClassesLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadSchoolClasses();
  }, [loadSchoolClasses]);

  const effectiveLevelConfig = levelConfig || (data && data.levelConfig) || null;

  const byStatus = useMemo(() => (children || []).filter((child) => {
    const st = child.entryStatus || 'aktif';
    if (statusFilter === 'active_all') return st !== 'lulus';
    return statusFilter === 'all' || st === statusFilter;
  }), [children, statusFilter]);

  /** Kelas yang dikelola Kepala Sekolah, ditambah kelas lain yang masih dipakai anak. */
  const classCards = useMemo(() => {
    const names = schoolClasses.map((c) => c.name);
    byStatus.forEach((child) => { if (!names.includes(classKey(child))) names.push(classKey(child)); });
    return names.map((name) => {
      const members = byStatus.filter((child) => classKey(child) === name);
      const row = schoolClasses.find((c) => c.name === name);
      return {
        name,
        total: members.length,
        girls: members.filter((child) => child.gender === 'P').length,
        homeroom: (row && row.homeroomTeacherName) || '',
      };
    // Kelas yang sudah ada anaknya tampil lebih dulu; urutan lain tetap.
    }).sort((a, b) => Number(b.total > 0) - Number(a.total > 0));
  }, [schoolClasses, byStatus]);

  const activeClass = classCards.find((c) => c.name === classFilter) || null;
  const showList = Boolean(classFilter) || Boolean(search.trim());

  function leaveClass() {
    setSearch('');
    if (pickedClass) closeClass();
    else setLinkedClass('');
  }

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return byStatus.filter((child) => {
      if (classFilter && classKey(child) !== classFilter) return false;
      if (!keyword) return true;
      return (
        child.name.toLowerCase().includes(keyword)
        || (child.nisn || '').toLowerCase().includes(keyword)
        || (child.accessCode || '').toLowerCase().includes(keyword)
        || (child.className || '').toLowerCase().includes(keyword)
      );
    });
  }, [byStatus, search, classFilter]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      class_name: schoolClasses.some((c) => c.name === classFilter) ? classFilter : (schoolClasses[0]?.name || ''),
    });
    setLookup({ code: '', nisn: '', name: '', birthDate: '' });
    setLookupResult(null);
    setLookupProof(null);
    setModalOpen(true);
  }

  async function runLookup() {
    setLookupBusy(true);
    try {
      const proof = { ...lookup, code: lookup.code.trim().toUpperCase() };
      const data = await api.lookupChild(proof);
      setLookupProof(proof);
      setLookupResult(data.matches || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLookupBusy(false);
    }
  }

  async function claim(match) {
    const target = form.class_name;
    if (!target) { notify('Pilih kelas tujuan dulu di formulir di bawah.', 'error'); return; }
    if (!window.confirm(`Tarik ${match.name} ke kelas ${target}? Lembar Eduventure, cap, dan kode akses orang tua tetap sama.`)) return;
    setLookupBusy(true);
    try {
      const data = await api.claimChild(match.id, { class_name: target, academic_year: form.academic_year, proof: lookupProof || {} });
      notify(data.message);
      setModalOpen(false);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLookupBusy(false);
    }
  }

  function openEdit(child) {
    setEditing(child);
    setForm({
      name: child.name || '',
      gender: child.gender || 'L',
      class_name: child.className || (schoolClasses[0]?.name || ''),
      entry_status: child.entryStatus || 'aktif',
      academic_year: child.academicYear || '2026/2027',
      nisn: child.nisn || '',
      parent_name: child.parentName || '',
      parent_phone: child.parentPhone || '',
      access_code: child.accessCode || '',
      birth_date: child.birthDate || '',
    });
    setModalOpen(true);
  }

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateChild(editing.id, form);
        notify(`Data ${form.name} diperbarui.`);
      } else {
        const result = await api.createChild(form);
        notify(`Akun ${result.child.name} dibuat. Kode: ${result.child.accessCode}`);
      }
      setModalOpen(false);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      if (err.code === 'CHILD_ALREADY_EXISTS' && err.data && err.data.matches) {
        // Tampilkan anak yang sudah ada agar ditarik, bukan dibuat ganda.
        setLookupProof({ name: form.name, birthDate: form.birth_date });
        setLookupResult(err.data.matches);
      }
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function removeChild(child) {
    if (!window.confirm(`Hapus akun ${child.name}? Data anak ini akan terhapus.`)) return;
    try {
      await api.deleteChild(child.id);
      notify(`Akun ${child.name} dihapus.`);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function regenerate(child) {
    if (!window.confirm(`Buat kode baru untuk ${child.name}? Kode lama tidak berlaku.`)) return;
    try {
      const result = await api.regenerateCode(child.id);
      notify(`Kode baru ${child.name}: ${result.child.accessCode}`);
      await reload();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      notify(`Kode ${code} disalin.`);
    } catch (err) {
      notify(`Peramban tidak mengizinkan salin otomatis. Kode: ${code}`, 'ok');
    }
  }

  async function handleImport(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    setBusy('import');
    setImportInfo(null);
    try {
      const result = await api.importChildren(file);
      setImportInfo(result);
      notify(result.message || `${result.imported} anak diimpor.`);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleExport() {
    setBusy('export');
    try {
      const filename = await api.exportChildren();
      notify(`Berkas ${filename} diunduh.`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function handleTemplate() {
    setBusy('template');
    try {
      await api.downloadTemplate();
      notify('Template impor diunduh.');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy('');
    }
  }

  // --- Kelola Kelas ---
  async function handleCreateClass(event) {
    event.preventDefault();
    if (!newGradeLevel) return;
    setClassBusy('add');
    try {
      const res = await api.createClass({
        grade_level: Number(newGradeLevel),
        class_code: newClassCode.trim().toUpperCase(),
      });
      notify(res.message);
      await loadSchoolClasses();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setClassBusy('');
    }
  }

  async function handleSeedClasses() {
    setClassBusy('seed');
    try {
      const res = await api.seedClasses({});
      notify(res.message);
      await loadSchoolClasses();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setClassBusy('');
    }
  }

  async function handleDeleteClass(row) {
    setClassBusy(String(row.id));
    try {
      await api.deleteClass(row.id);
      notify(`Kelas ${row.name} dihapus.`);
      await loadSchoolClasses();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setClassBusy('');
    }
  }

  // --- Naik Kelas Massal ---
  function selectPromoSource(className, clsList = schoolClasses) {
    setPromoFrom(className);
    const activeInClass = (children || [])
      .filter((c) => c.className === className && (c.entryStatus || 'aktif') !== 'lulus')
      .map((c) => c.id);
    setPromoSelectedIds(activeInClass);

    const row = clsList.find((c) => c.name === className);
    if (row?.suggestion?.action === 'graduate') {
      setPromoGraduate(true);
      setPromoTo('');
    } else if (row?.suggestion?.suggestedName) {
      setPromoGraduate(false);
      setPromoTo(row.suggestion.suggestedName);
    } else {
      setPromoGraduate(false);
      setPromoTo('');
    }
  }

  function openPromoteModal() {
    const firstNonEmpty = schoolClasses.find((c) => c.name === classFilter)
      || schoolClasses.find((c) => c.studentCount > 0) || schoolClasses[0];
    if (firstNonEmpty) {
      selectPromoSource(firstNonEmpty.name, schoolClasses);
    } else {
      setPromoFrom('');
      setPromoSelectedIds([]);
      setPromoTo('');
      setPromoGraduate(false);
    }
    setPromoteModalOpen(true);
  }

  const promoCandidates = useMemo(
    () => (children || []).filter((c) => c.className === promoFrom && (c.entryStatus || 'aktif') !== 'lulus'),
    [children, promoFrom]
  );

  function togglePromoChild(id) {
    setPromoPreviewData(null);
    setPromoSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function runPromotePreview() {
    if (!promoFrom) return;
    setPromoBusy(true);
    try {
      const decisions = promoCandidates.map((c) => {
        const picked = promoSelectedIds.includes(c.id);
        return {
          childId: c.id,
          decision: picked ? (promoGraduate ? 'graduate' : 'promote') : 'retain',
          toClassName: picked && !promoGraduate ? promoTo : c.className,
        };
      });
      const res = await api.promoteChildrenPreview({
        from_class_name: promoFrom,
        to_class_name: promoGraduate ? null : promoTo,
        decisions,
        graduate: promoGraduate,
        academic_year: promoYear,
      });
      setPromoPreviewData(res);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setPromoBusy(false);
    }
  }

  async function submitPromote(event) {
    event.preventDefault();
    if (!promoFrom) return;
    setPromoBusy(true);
    try {
      const decisions = promoCandidates.map((c) => {
        const picked = promoSelectedIds.includes(c.id);
        return {
          childId: c.id,
          decision: picked ? (promoGraduate ? 'graduate' : 'promote') : 'retain',
          toClassName: picked && !promoGraduate ? promoTo : c.className,
        };
      });
      const res = await api.promoteChildren({
        from_class_name: promoFrom,
        to_class_name: promoGraduate ? null : promoTo,
        decisions,
        graduate: promoGraduate,
        academic_year: promoYear,
        auto_create_target: true,
      });
      notify(res.message);
      setPromoteModalOpen(false);
      setPromoPreviewData(null);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setPromoBusy(false);
    }
  }

  function openTransferModal(initialChild = null) {
    setTransferIds(initialChild ? [initialChild.id] : []);
    const source = initialChild ? initialChild.className : classFilter;
    const otherClass = allSchoolClasses.find((c) => c.name !== source);
    setTransferToClass(otherClass ? otherClass.name : '');
    setTransferReason('pindah_kelas');
    setTransferNotes('');
    setTransferModalOpen(true);
  }

  async function submitTransfer(event) {
    event.preventDefault();
    if (!transferIds.length || !transferToClass.trim()) return;
    setTransferBusy(true);
    try {
      const res = await api.transferChildClass({
        child_ids: transferIds,
        to_class_name: transferToClass.trim(),
        reason: transferReason,
        academic_year: transferYear,
        notes: transferNotes,
        auto_create_target: true,
      });
      notify(res.message);
      setTransferModalOpen(false);
      await Promise.all([reload(), loadSchoolClasses()]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setTransferBusy(false);
    }
  }

  async function openHistory(child) {
    try {
      const data = await api.childHistory(child.id);
      setHistoryModal(data);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  return (
    <>
      <section className="card">
        {classFilter ? (
          <button type="button" className="focus-back" onClick={leaveClass}>&larr; Semua kelas</button>
        ) : null}
        <div className="card-head">
          <div>
            <h2 className="card-title">{classFilter ? classTitle(classFilter) : 'Data Anak'}</h2>
            <p className="card-desc">
              {classFilter
                ? `${activeClass ? activeClass.total : 0} anak${activeClass && activeClass.homeroom ? ` · Wali: ${activeClass.homeroom}` : ''}`
                : 'Pilih kelas.'}
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreate}>+ Tambah anak</button>
        </div>

        <input
          className="input cp-search"
          type="search"
          placeholder={classFilter ? 'Cari nama di kelas ini' : 'Cari nama atau kode'}
          aria-label="Cari anak"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <details className="cp-more">
          <summary>Lainnya</summary>
          <div className="cp-more-body">
            <button type="button" className="btn btn-ghost" onClick={() => openTransferModal(null)} disabled={(children || []).length === 0}>Pindah kelas</button>
            <button type="button" className="btn btn-ghost" onClick={openPromoteModal} disabled={schoolClasses.length === 0}>Naik kelas</button>
            <button type="button" className="btn btn-ghost" onClick={handleTemplate} disabled={busy === 'template'}>Unduh template Excel</button>
            <button type="button" className="btn btn-ghost" onClick={() => fileRef.current && fileRef.current.click()} disabled={busy === 'import'}>
              {busy === 'import' ? 'Mengimpor...' : 'Impor Excel'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleExport} disabled={busy === 'export' || (children || []).length === 0}>
              {busy === 'export' ? 'Mengekspor...' : 'Ekspor Excel'}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx" className="sr-only" onChange={handleImport} />
            <label className="field" style={{ margin: 0 }}>
              <span className="label">Status anak</span>
              <select className="select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="active_all">Aktif &amp; baru</option>
                <option value="baru">Anak baru</option>
                <option value="pindahan">Pindahan</option>
                <option value="aktif">Aktif</option>
                <option value="lulus">Lulus / alumni</option>
                <option value="all">Semua</option>
              </select>
            </label>
          </div>
        </details>

        {classesLoaded && schoolClasses.length === 0 ? (
          <div className="alert alert-warn" style={{ marginTop: 12 }}>
            Kelas Anda belum ditetapkan. Hubungi <strong>Kepala Sekolah</strong>.
          </div>
        ) : null}

        {importInfo ? (
          <div className="alert alert-ok">
            {importInfo.imported} akun dibuat
            {importInfo.skipped ? `, ${importInfo.skipped} dilewati` : ''}.
          </div>
        ) : null}

        {!showList ? (
          classCards.length ? (
            <ul className="cp-classes">
              {classCards.map((card) => (
                <li key={card.name}>
                  <button type="button" className="cp-class" onClick={() => openClass(card.name)}>
                    <span className="cp-class-mark" aria-hidden="true">{card.name}</span>
                    <span className="cp-class-text">
                      <strong>{classTitle(card.name)}</strong>
                      <small>{card.total ? `${card.total} anak · ${card.total - card.girls} L, ${card.girls} P` : 'Belum ada anak'}</small>
                      {card.homeroom ? <small>Wali: {card.homeroom}</small> : null}
                    </span>
                    <span className="cp-class-go" aria-hidden="true">&rsaquo;</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : classesLoaded ? <div className="empty">Belum ada anak.</div> : <div className="skeleton" style={{ height: 120, marginTop: 14 }} />
        ) : filtered.length === 0 ? (
          <div className="empty">{search.trim() ? 'Tidak ditemukan.' : 'Belum ada anak di kelas ini.'}</div>
        ) : (
          <ol className="cp-list">
            {filtered.map((child, index) => (
              <li key={child.id} className="cp-child">
                <div className="cp-child-top">
                  <span className="cp-no">{index + 1}</span>
                  <div className="cp-child-main">
                    <strong>{child.name}</strong>
                    <small>
                      {classFilter ? '' : `${classTitle(classKey(child))} · `}{child.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
                      {(child.entryStatus || 'aktif') !== 'aktif' ? ` · ${ENTRY_STATUS_LABEL[child.entryStatus] || ''}` : ''}
                    </small>
                  </div>
                </div>
                <div className="cp-child-actions">
                  <button
                    type="button"
                    className={`code-chip ${child.accessCodeActive ? '' : 'is-off'}`}
                    onClick={() => copyCode(child.accessCode)}
                    title="Ketuk untuk menyalin kode orang tua"
                  >
                    {child.accessCode}
                    <small>salin</small>
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(child)}>Ubah</button>
                  <details className="cp-menu">
                    <summary className="btn btn-ghost btn-sm">Lainnya</summary>
                    <div className="cp-menu-body">
                      {(child.entryStatus || 'aktif') !== 'lulus' ? (
                        <button type="button" onClick={() => openTransferModal(child)}>Pindah kelas</button>
                      ) : null}
                      <button type="button" onClick={() => openHistory(child)}>Riwayat kelas</button>
                      <button type="button" onClick={() => regenerate(child)}>Kode baru</button>
                      <button type="button" className="is-danger" onClick={() => removeChild(child)}>Hapus</button>
                    </div>
                  </details>
                </div>
              </li>
            ))}
          </ol>
        )}

        <p className="hint" style={{ marginTop: 12 }}>
          {data && data.totals ? `${data.totals.total} anak terdaftar` : ''}
        </p>
      </section>

      {/* Modal Tambah / Edit Anak */}
      {modalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={save}>
            <div className="modal-head">
              <h3 className="modal-title">
                {editing ? `Ubah Data ${editing.name}` : 'Tambah Anak Baru / Siswa'}
              </h3>
              <button type="button" className="icon-btn" onClick={() => setModalOpen(false)} aria-label="Tutup">
                ×
              </button>
            </div>

            <div className="modal-body">
              {!editing ? (
                <div className="child-lookup">
                  <div>
                    <strong>Anak sudah terdaftar? Cari dulu</strong>
                    <p className="hint" style={{ margin: '2px 0 0' }}>Untuk anak pindahan atau yang didaftarkan orang tua.</p>
                  </div>
                  <div className="child-lookup-form">
                    <label className="field">
                      <span className="label">Kode akses orang tua</span>
                      <input className="input" placeholder="bakiro" value={lookup.code} onChange={(e) => setLookup({ ...lookup, code: e.target.value.toLowerCase() })} />
                    </label>
                    <label className="field">
                      <span className="label">atau NISN</span>
                      <input className="input" inputMode="numeric" value={lookup.nisn} onChange={(e) => setLookup({ ...lookup, nisn: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">atau nama lengkap</span>
                      <input className="input" value={lookup.name} onChange={(e) => setLookup({ ...lookup, name: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="label">+ tanggal lahir</span>
                      <input className="input" type="date" value={lookup.birthDate} onChange={(e) => setLookup({ ...lookup, birthDate: e.target.value })} />
                    </label>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={lookupBusy || !(lookup.code.trim() || lookup.nisn.trim().length >= 8 || (lookup.name.trim() && lookup.birthDate))}
                      onClick={runLookup}
                    >
                      {lookupBusy ? 'Mencari...' : 'Cari anak terdaftar'}
                    </button>
                  </div>
                  {lookupResult ? (
                    lookupResult.length === 0 ? (
                      <p className="hint" style={{ margin: 0 }}>Belum ada yang cocok. Isi data di bawah.</p>
                    ) : lookupResult.map((m) => (
                      <div className="child-lookup-result" key={m.id}>
                        <span className="child-avatar" aria-hidden="true">{m.name[0]}</span>
                        <div className="vm-list-main">
                          <strong>{m.name}</strong>
                          <span>{[m.className ? `Kelas ${m.className}` : '', m.schoolName].filter(Boolean).join(' · ') || 'Belum bersekolah'}</span>
                          <small>
                            Cocok dari {m.matchedBy} · Eduventure Journey Digital: {m.passport.trips} wisata, {m.passport.schoolVisits} School Visit, {m.passport.stars} bintang
                          </small>
                        </div>
                        {m.inMyClass && m.className === form.class_name ? (
                          <span className="chip chip-muted">Sudah di kelas ini</span>
                        ) : (
                          <button type="button" className="btn btn-primary btn-sm" disabled={lookupBusy} onClick={() => claim(m)}>
                            Tarik ke {form.class_name || 'kelas'}
                          </button>
                        )}
                      </div>
                    ))
                  ) : null}
                </div>
              ) : null}

              <div className="field">
                <label className="label" htmlFor="c-name">Nama Anak *</label>
                <input
                  id="c-name"
                  className="input"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  required
                  placeholder="Nama lengkap anak"
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="c-gender">Jenis Kelamin</label>
                  <select
                    id="c-gender"
                    className="select"
                    value={form.gender}
                    onChange={(event) => update('gender', event.target.value)}
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-status">Status Masuk Anak</label>
                  <select
                    id="c-status"
                    className="select"
                    value={form.entry_status}
                    onChange={(event) => update('entry_status', event.target.value)}
                  >
                    <option value="baru">Anak Baru (Siswa Baru)</option>
                    <option value="aktif">Siswa Aktif</option>
                    <option value="pindahan">Siswa Pindahan</option>
                    {editing ? <option value="lulus">Lulus / Alumni</option> : null}
                  </select>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="c-class">Kelas</label>
                  {schoolClasses.length > 0 ? (
                    <select
                      id="c-class"
                      className="select"
                      value={form.class_name}
                      onChange={(event) => update('class_name', event.target.value)}
                    >
                      {schoolClasses.map((item) => (
                        <option key={item.id} value={item.name}>
                          Kelas {item.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        id="c-class"
                        className="input"
                        value={form.class_name}
                        readOnly
                        placeholder="Belum ada kelas"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => { setModalOpen(false); setClassModalOpen(true); }}
                      >
                        Buat
                      </button>
                    </div>
                  )}
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-year">Tahun Ajaran</label>
                  <input
                    id="c-year"
                    className="input"
                    value={form.academic_year}
                    onChange={(event) => update('academic_year', event.target.value)}
                    placeholder="2026/2027"
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="c-nisn">NISN</label>
                  <input
                    id="c-nisn"
                    className="input"
                    value={form.nisn}
                    onChange={(event) => update('nisn', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-birth">Tanggal Lahir</label>
                  <input
                    id="c-birth"
                    className="input"
                    type="date"
                    value={form.birth_date}
                    onChange={(event) => update('birth_date', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-code">Kode Akses (opsional)</label>
                  <input
                    id="c-code"
                    className="input"
                    value={form.access_code}
                    onChange={(event) => update('access_code', event.target.value.toUpperCase())}
                    placeholder="Kosongkan = otomatis"
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="c-parent">Nama Orang Tua</label>
                  <input
                    id="c-parent"
                    className="input"
                    value={form.parent_name}
                    onChange={(event) => update('parent_name', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-phone">No WA Orang Tua</label>
                  <input
                    id="c-phone"
                    className="input"
                    value={form.parent_phone}
                    onChange={(event) => update('parent_phone', event.target.value)}
                    placeholder="08xxxxxxxxxx"
                  />
                </div>
              </div>
            </div>

            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal Kelola Kelas Numerik + Kode Sekolah */}
      {classModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 680 }}>
            <div className="modal-head">
              <div>
                <h3 className="modal-title">
                  Kelola Kelas ({effectiveLevelConfig ? effectiveLevelConfig.label : 'Sekolah'})
                </h3>
                <p className="card-desc">
                  Contoh: tingkat 5 huruf A = 5A.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setClassModalOpen(false)} aria-label="Tutup">
                ×
              </button>
            </div>

            <div className="modal-body">
              <form onSubmit={handleCreateClass} className="toolbar" style={{ marginBottom: 12 }}>
                <select
                  className="select"
                  style={{ maxWidth: 230 }}
                  value={newGradeLevel}
                  onChange={(e) => setNewGradeLevel(e.target.value)}
                >
                  {(effectiveLevelConfig?.grades || [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `Kelas ${n}` }))).map((g) => (
                    <option key={g.value} value={g.value}>{g.label}</option>
                  ))}
                </select>
                <input
                  className="input grow"
                  value={newClassCode}
                  onChange={(e) => setNewClassCode(e.target.value.toUpperCase())}
                  placeholder="Huruf kelas, mis. A (boleh kosong)"
                  aria-label="Huruf kelas"
                  maxLength={16}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={classBusy === 'add' || !newGradeLevel}>
                  {classBusy === 'add' ? 'Menyimpan...' : `Tambah Kelas ${previewClassName(newGradeLevel, newClassCode, effectiveLevelConfig)}`}
                </button>
              </form>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span className="hint" style={{ margin: 0 }}>
                  {schoolClasses.length} kelas aktif terdaftar
                </span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={classBusy === 'seed'} onClick={handleSeedClasses}>
                  {classBusy === 'seed' ? 'Membuat...' : 'Buat Kelas Standar Jenjang'}
                </button>
              </div>

              {schoolClasses.length === 0 ? (
                <div className="empty">Belum ada kelas.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Kelas</th>
                        <th>Siswa</th>
                        <th>Saran Naik Kelas</th>
                        <th style={{ textAlign: 'right' }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {schoolClasses.map((row) => (
                        <tr key={row.id}>
                          <td><span className="vm-code">{row.name}</span></td>
                          <td>{row.studentCount} anak</td>
                          <td className="vm-muted">{row.suggestion ? row.suggestion.suggestedName : '-'}</td>
                          <td className="actions">
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={classBusy === String(row.id) || row.studentCount > 0}
                              title={row.studentCount > 0 ? 'Masih ada siswa aktif' : 'Hapus kelas'}
                              onClick={() => handleDeleteClass(row)}
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Naik Kelas Massal */}
      {promoteModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" style={{ maxWidth: 640 }} onSubmit={submitPromote}>
            <div className="modal-head">
              <div>
                <h3 className="modal-title">Naik Kelas / Kelulusan Massal</h3>
                <p className="card-desc">Pindahkan siswa terpilih ke tingkat berikutnya.</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPromoteModalOpen(false)} aria-label="Tutup">
                ×
              </button>
            </div>

            <div className="modal-body">
              <div className="sv-promote-grid">
                <label className="field">
                  <span className="label">Kelas Asal *</span>
                  <select
                    className="select"
                    value={promoFrom}
                    onChange={(e) => selectPromoSource(e.target.value)}
                    required
                  >
                    <option value="">Pilih kelas asal</option>
                    {schoolClasses.map((c) => (
                      <option key={c.id} value={c.name}>{c.name} ({c.studentCount} anak)</option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span className="label">Kelas Tujuan *</span>
                  <input
                    className="input"
                    disabled={promoGraduate}
                    required={!promoGraduate}
                    value={promoGraduate ? 'Lulus / Alumni' : promoTo}
                    onChange={(e) => setPromoTo(e.target.value)}
                    placeholder="Contoh: 5A atau TK B-A"
                  />
                </label>

                <label className="field">
                  <span className="label">Tahun Ajaran Baru</span>
                  <input
                    className="input"
                    value={promoYear}
                    onChange={(e) => setPromoYear(e.target.value)}
                    placeholder="2026/2027"
                  />
                </label>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', margin: '10px 0' }}>
                <input
                  type="checkbox"
                  checked={promoGraduate}
                  onChange={(e) => setPromoGraduate(e.target.checked)}
                />
                <span>Tandai sebagai <strong>Lulus / Alumni</strong> (untuk tingkat akhir seperti TK B / Kelas 6 / 9 / 12)</span>
              </label>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span className="label" style={{ marginBottom: 0 }}>
                    Pilih Siswa yang Naik ({promoSelectedIds.length}/{promoCandidates.length})
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setPromoSelectedIds(
                      promoSelectedIds.length === promoCandidates.length ? [] : promoCandidates.map((c) => c.id)
                    )}
                  >
                    {promoSelectedIds.length === promoCandidates.length ? 'Batal Semua' : 'Pilih Semua'}
                  </button>
                </div>
                {promoCandidates.length === 0 ? (
                  <div className="empty">Tidak ada siswa aktif di kelas {promoFrom || '-'}.</div>
                ) : (
                  <div className="sv-promote-students">
                    {promoCandidates.map((child) => (
                      <label className="sv-promote-student-item" key={child.id}>
                        <input
                          type="checkbox"
                          checked={promoSelectedIds.includes(child.id)}
                          onChange={() => togglePromoChild(child.id)}
                        />
                        <span>
                          <strong>{child.name}</strong> <span className="vm-muted">({child.accessCode})</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {!promoGraduate && promoTo ? (
                <p className="hint" style={{ marginTop: 8 }}>
                  Siswa yang dicentang akan naik ke <strong>{promoTo}</strong> (otomatis berpindah ke wali kelas {promoTo} bila sudah ditetapkan). Siswa yang tidak dicentang tetap tercatat mengulang/tinggal kelas.
                </p>
              ) : null}

              {promoPreviewData ? (
                <div className="alert alert-info" style={{ marginTop: 10 }}>
                  <strong>Simulasi Dampak:</strong> {promoPreviewData.summary.promoted} naik kelas, {promoPreviewData.summary.retained} tinggal kelas, {promoPreviewData.summary.graduated} lulus.
                  {(promoPreviewData.summary.warnings || []).length > 0 ? (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {promoPreviewData.summary.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setPromoteModalOpen(false)}>
                Batal
              </button>
              <button type="button" className="btn btn-ghost" disabled={promoBusy || promoCandidates.length === 0} onClick={runPromotePreview}>
                Simulasi Dampak
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={promoBusy || promoCandidates.length === 0 || (!promoGraduate && promoSelectedIds.length > 0 && !promoTo.trim())}
              >
                {promoBusy ? 'Memproses...' : `Proses (${promoSelectedIds.length} Naik · ${promoCandidates.length - promoSelectedIds.length} Tetap)`}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal Pindah Kelas / Mutasi Rombel */}
      {transferModalOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" style={{ maxWidth: 620 }} onSubmit={submitTransfer}>
            <div className="modal-head">
              <div>
                <h3 className="modal-title">Pindah Kelas / Mutasi Rombel</h3>
                <p className="card-desc">
                  Pindahkan siswa ke kelas lain.
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setTransferModalOpen(false)} aria-label="Tutup">
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <span className="label">Siswa yang Dipindahkan ({transferIds.length})</span>
                <div className="sv-promote-students">
                  {(children || []).filter((c) => (c.entryStatus || 'aktif') !== 'lulus' && (!classFilter || classKey(c) === classFilter)).map((c) => {
                    const on = transferIds.includes(c.id);
                    return (
                      <label className="sv-promote-student-item" key={`trc-${c.id}`}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setTransferIds((prev) => (on ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
                        />
                        <span><strong>{c.name}</strong> · <span className="vm-code">{c.className}</span></span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="sv-promote-grid" style={{ marginTop: 10 }}>
                <label className="field">
                  <span className="label">Kelas Tujuan *</span>
                  <input
                    className="input"
                    list="tc-target-classes"
                    value={transferToClass}
                    onChange={(e) => setTransferToClass(e.target.value)}
                    placeholder="Contoh: 3B atau 4A"
                    required
                  />
                  <datalist id="tc-target-classes">
                    {allSchoolClasses.map((c) => (
                      <option key={`tcl-${c.id}`} value={c.name}>
                        {c.homeroomTeacherName ? `${c.name} (${c.homeroomTeacherName})` : c.name}
                      </option>
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  <span className="label">Alasan</span>
                  <select className="select" value={transferReason} onChange={(e) => setTransferReason(e.target.value)}>
                    <option value="pindah_kelas">Pindah Kelas / Rombel</option>
                    <option value="penyesuaian_rombel">Penyesuaian Rombel</option>
                    <option value="mutasi_semester">Mutasi Tengah Semester</option>
                    <option value="akselerasi">Akselerasi Tingkat</option>
                  </select>
                </label>
                <label className="field">
                  <span className="label">Tahun Ajaran</span>
                  <input className="input" value={transferYear} onChange={(e) => setTransferYear(e.target.value)} />
                </label>
              </div>
              <label className="field" style={{ marginTop: 8 }}>
                <span className="label">Catatan (opsional)</span>
                <input className="input" value={transferNotes} onChange={(e) => setTransferNotes(e.target.value)} placeholder="Contoh: Penyesuaian rombel semester genap" />
              </label>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setTransferModalOpen(false)}>Batal</button>
              <button type="submit" className="btn btn-primary" disabled={transferBusy || transferIds.length === 0 || !transferToClass.trim()}>
                {transferBusy ? 'Memindahkan...' : `Pindahkan (${transferIds.length} Siswa)`}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal Riwayat Kelas Siswa */}
      {historyModal ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 580 }}>
            <div className="modal-head">
              <div>
                <h3 className="modal-title">Riwayat Kelas · {historyModal.child?.name}</h3>
                <p className="card-desc">Kelas saat ini: {historyModal.child?.className || '-'}{historyModal.child?.academicYear ? ` (TA ${historyModal.child.academicYear})` : ''}</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setHistoryModal(null)} aria-label="Tutup">×</button>
            </div>
            <div className="modal-body">
              {(historyModal.history || []).length === 0 ? (
                <div className="empty">Belum ada riwayat kelas.</div>
              ) : (
                <ol className="family-history">
                  {historyModal.history.map((h, i) => (
                    <li key={`${h.startedAt}-${i}`} className={h.current ? 'is-current' : ''}>
                      <strong>
                        {h.fromClassName && h.fromClassName !== h.className ? `${h.fromClassName} -> ${h.className}` : `Kelas ${h.className || '-'}`}
                        {h.schoolName ? ` · ${h.schoolName}` : ''}
                      </strong>
                      <small>
                        {h.reasonLabel}{h.academicYear ? ` · TA ${h.academicYear}` : ''}{h.teacherName ? ` · Wali: ${h.teacherName}` : ''}{h.actorName ? ` (oleh ${h.actorName})` : ''}
                        {h.notes ? ` · "${h.notes}"` : ''}
                      </small>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <p className="footer-note" style={{ paddingBottom: 0 }}>
        {brand ? `${brand.name} — ${brand.productName}` : null}
      </p>
    </>
  );
}
