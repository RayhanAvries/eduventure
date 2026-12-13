import React, { useMemo, useRef, useState } from 'react';
import api from '../../api/client.js';

/**
 * ParticipantsEditor - Pengelolaan data peserta rombongan Eduventure.
 *
 * Tiga metode input terstruktur:
 *   A. Ambil dari Data Siswa (khusus sekolah: cari, filter kelas, pilih satu/banyak/sekelas, cegah ganda)
 *   B. Impor Excel (unduh template, unggah .xlsx, deteksi duplikat & baris bermasalah, pratinjau sebelum terapkan)
 *   C. Input Manual (nama lengkap & jenis tiket; jenis kelamin/umur opsional jika diperlukan)
 */

export function participantProblems(list) {
  const problems = [];
  list.forEach((p, i) => {
    const label = `Peserta ${i + 1}${p.ticketTypeName ? ` (${p.ticketTypeName})` : ''}`;
    if (String(p.fullName || '').trim().length < 2) problems.push(`${label}: isi nama lengkap (min. 2 huruf).`);
    if (p.age !== '' && p.age !== null && p.age !== undefined) {
      const age = Number(p.age);
      if (!Number.isInteger(age) || age < 0 || age > 120) problems.push(`${label}: umur harus 0 sampai 120.`);
    }
  });
  return problems;
}

export default function ParticipantsEditor({
  value,
  onChange,
  onImport,
  venueCode = '',
  disabled = false,
  types = [],
  familyChildren = [],
  schoolClasses = [],
  pickerTitle = '',
  pickerNote = '',
  parentProfile = null,
  showStudentPicker = true,
  onToggleFamilyChild = null,
  onSelectClassChildren = null,
  onFillAllFamilyChildren = null,
  onFillParentRow = null,
  onAddManualRow = null,
  onRemoveRow = null,
  onClearRows = null,
}) {
  const fileRef = useRef(null);
  const [inputMode, setInputMode] = useState(() => (showStudentPicker && familyChildren.length > 0 ? 'students' : 'manual'));
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);

  // Pencarian siswa sekolah
  const [studentQuery, setStudentQuery] = useState('');
  const [classFilter, setClassFilter] = useState('');

  // Pratinjau & validasi Excel sebelum disimpan
  const [excelPreview, setExcelPreview] = useState(null);

  // Input manual cepat
  const [manualName, setManualName] = useState('');
  const [manualTypeId, setManualTypeId] = useState(() => (types[0] ? String(types[0].id) : ''));

  // Pencarian & filter kategori tiket pada tabel peserta terpilih
  const [rowQuery, setRowQuery] = useState('');

  const selectedChildIds = useMemo(
    () => new Set(value.map((r) => Number(r.childId)).filter(Boolean)),
    [value]
  );

  const activeStudents = useMemo(
    () => (showStudentPicker ? (familyChildren || []).filter((c) => c.entryStatus !== 'lulus') : []),
    [familyChildren, showStudentPicker]
  );

  const classTabs = useMemo(() => {
    const counts = new Map();
    for (const c of activeStudents) {
      const cls = c.className || 'Tanpa Kelas';
      counts.set(cls, (counts.get(cls) || 0) + 1);
    }
    for (const cl of schoolClasses || []) {
      const name = cl.className || cl.name;
      if (name && !counts.has(name)) counts.set(name, 0);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [activeStudents, schoolClasses]);

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return activeStudents.filter((c) => {
      if (classFilter && (c.className || 'Tanpa Kelas') !== classFilter) return false;
      if (q) {
        const hay = `${c.name || ''} ${c.className || ''} ${c.nisn || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeStudents, classFilter, studentQuery]);

  const classRemaining = useMemo(
    () => filteredStudents.filter((c) => !selectedChildIds.has(Number(c.id))),
    [filteredStudents, selectedChildIds]
  );

  const visibleRows = useMemo(() => {
    const q = rowQuery.trim().toLowerCase();
    return value
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => {
        if (!q) return true;
        const hay = `${p.fullName || ''} ${p.className || ''} ${p.ticketTypeName || ''}`.toLowerCase();
        return hay.includes(q);
      });
  }, [value, rowQuery]);

  function update(index, key, val) {
    onChange(value.map((p, i) => {
      if (i !== index) return p;
      if (key === 'ticketTypeId' && types.length) {
        const t = types.find((x) => Number(x.id) === Number(val));
        return { ...p, ticketTypeId: Number(val), ticketTypeName: t ? t.name : p.ticketTypeName };
      }
      return { ...p, [key]: val };
    }));
  }

  async function downloadTemplate() {
    setError(null);
    try {
      await api.ticketTemplate(venueCode);
    } catch (err) {
      setError(err.message);
    }
  }

  async function importFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const data = await api.ticketParseParticipants(file, venueCode);
      const rows = (data.participants || []).map((p) => ({
        rowNumber: p.rowNumber,
        ticketType: p.ticketType || '',
        fullName: p.fullName,
        gender: p.gender || 'L',
        age: p.age === '' || p.age === undefined ? '' : String(p.age),
      }));
      setExcelPreview({
        fileName: file.name,
        rows,
        problems: data.problems || [],
        summary: data.summary || { total: rows.length, problemCount: (data.problems || []).length, duplicateCount: 0 },
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function applyExcelPreview() {
    if (!excelPreview || !excelPreview.rows.length) return;
    setError(null);
    try {
      const message = onImport(excelPreview.rows);
      setInfo(`${excelPreview.rows.length} peserta diterapkan dari ${excelPreview.fileName}.${message ? ` ${message}` : ''}`);
      setExcelPreview(null);
    } catch (err) {
      setError(err.message);
    }
  }

  function submitManualQuick(e) {
    e.preventDefault();
    if (manualName.trim().length < 2) {
      setError('Nama peserta minimal 2 huruf.');
      return;
    }
    setError(null);
    const chosenTypeId = Number(manualTypeId) || (types[0] && types[0].id) || null;
    const chosenType = types.find((t) => Number(t.id) === Number(chosenTypeId)) || types[0] || null;
    const newRow = {
      ticketTypeId: chosenType ? chosenType.id : (value[0]?.ticketTypeId || null),
      ticketTypeName: chosenType ? chosenType.name : (value[0]?.ticketTypeName || 'Tiket'),
      inPackage: false,
      childId: null,
      className: '',
      fullName: manualName.trim().slice(0, 100),
      gender: '',
      age: '',
    };
    if (onAddManualRow) {
      // Isi slot kosong bila ada, atau tambah baris baru via parent callback
      const emptyIdx = value.findIndex((r) => !String(r.fullName || '').trim() && !r.childId);
      if (emptyIdx >= 0) {
        onChange(value.map((r, idx) => (idx === emptyIdx ? { ...r, fullName: newRow.fullName, gender: newRow.gender, age: newRow.age } : r)));
      } else {
        onAddManualRow(newRow);
      }
    } else {
      onChange([...value, newRow]);
    }
    setManualName('');
  }

  const canEditType = (p) => types.length > 1 && !p.inPackage && !disabled;

  return (
    <div className="tk-people">
      {!disabled ? (
        <div className="tk-mode" role="tablist" aria-label="Cara mengisi peserta">
          {activeStudents.length > 0 ? (
            <button type="button" role="tab" aria-selected={inputMode === 'students'} className={inputMode === 'students' ? 'is-on' : ''} onClick={() => setInputMode('students')}>
              Siswa ({activeStudents.length})
            </button>
          ) : null}
          <button type="button" role="tab" aria-selected={inputMode === 'manual'} className={inputMode === 'manual' ? 'is-on' : ''} onClick={() => setInputMode('manual')}>
            Ketik
          </button>
          <button type="button" role="tab" aria-selected={inputMode === 'excel'} className={inputMode === 'excel' ? 'is-on' : ''} onClick={() => setInputMode('excel')}>
            Excel
          </button>
        </div>
      ) : null}

      {info ? <div className="alert alert-ok">{info}</div> : null}
      {error ? <div className="alert alert-error">{error}</div> : null}

      {/* Ambil dari data siswa */}
      {!disabled && inputMode === 'students' && activeStudents.length > 0 ? (
        <div className="tkp-box">
          <div className="tkp-tools">
            <input
              type="search"
              className="input"
              placeholder="Cari nama"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
            />
            {classTabs.length > 1 ? (
              <select className="select" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label="Pilih kelas">
                <option value="">Semua kelas</option>
                {classTabs.map((cl) => <option key={cl.name} value={cl.name}>{cl.name} ({cl.count})</option>)}
              </select>
            ) : null}
          </div>
          <div className="tkp-tools">
            {classFilter && classRemaining.length > 0 && onSelectClassChildren ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onSelectClassChildren(filteredStudents)}>
                Pilih kelas {classFilter} ({classRemaining.length})
              </button>
            ) : null}
            {!classFilter && activeStudents.length > 1 && onFillAllFamilyChildren ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={onFillAllFamilyChildren}>
                Pilih semua ({activeStudents.length})
              </button>
            ) : null}
            {parentProfile && onFillParentRow ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onFillParentRow}>+ Pendamping</button>
            ) : null}
          </div>
          <div className="tkp-chips">
            {filteredStudents.length === 0 ? (
              <p className="hint" style={{ margin: 4 }}>Tidak ada yang cocok.</p>
            ) : filteredStudents.map((c) => {
              const picked = selectedChildIds.has(Number(c.id));
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`tkp-chip ${picked ? 'is-on' : ''}`}
                  aria-pressed={picked}
                  onClick={() => onToggleFamilyChild && onToggleFamilyChild(c)}
                >
                  <span className="tkp-check" aria-hidden="true">{picked ? '✓' : '+'}</span>
                  <span className="tkp-chip-name">{c.name}</span>
                  {c.className && !classFilter ? <small>{c.className}</small> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Impor Excel */}
      {!disabled && inputMode === 'excel' ? (
        <div className="tkp-box">
          <div className="tkp-tools">
            <button type="button" className="btn btn-ghost btn-sm" onClick={downloadTemplate}>Unduh template</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => fileRef.current && fileRef.current.click()} disabled={busy}>
              {busy ? 'Memeriksa...' : 'Unggah Excel'}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={importFile} />
          </div>

          {excelPreview ? (
            <div className="tkp-preview">
              <p className="tkp-preview-head">
                <strong>{excelPreview.summary.total} nama terbaca</strong>
                {excelPreview.summary.duplicateCount > 0 ? <span> · {excelPreview.summary.duplicateCount} mungkin dobel</span> : null}
              </p>
              {excelPreview.problems.length > 0 ? (
                <ul className="tkp-problems">
                  {excelPreview.problems.slice(0, 5).map((msg, i) => <li key={i}>{msg}</li>)}
                </ul>
              ) : null}
              <ol className="tkp-list">
                {excelPreview.rows.map((r, i) => (
                  <li key={i} className="tkp-row">
                    <span className="tkp-no">{i + 1}</span>
                    <input
                      className="input"
                      aria-label={`Nama baris ${i + 1}`}
                      value={r.fullName}
                      onChange={(e) => setExcelPreview((prev) => ({
                        ...prev,
                        rows: prev.rows.map((row, j) => (j === i ? { ...row, fullName: e.target.value } : row)),
                      }))}
                    />
                    <button type="button" className="tkp-x" aria-label={`Hapus baris ${i + 1}`} onClick={() => setExcelPreview((prev) => ({ ...prev, rows: prev.rows.filter((_, j) => j !== i) }))}>&times;</button>
                  </li>
                ))}
              </ol>
              <div className="tkp-tools">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExcelPreview(null)}>Batal</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={applyExcelPreview}>Pakai {excelPreview.rows.length} nama</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Ketik satu per satu */}
      {!disabled && inputMode === 'manual' ? (
        <form onSubmit={submitManualQuick} className="tkp-quick">
          <input
            className="input"
            placeholder="Nama peserta"
            aria-label="Nama peserta baru"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
          />
          {types.length > 1 ? (
            <select className="select" value={manualTypeId} onChange={(e) => setManualTypeId(e.target.value)} aria-label="Jenis tiket">
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          ) : null}
          <button type="submit" className="btn btn-primary btn-sm">Tambah</button>
        </form>
      ) : null}

      {/* Daftar peserta */}
      <div className="tkp-head">
        <strong>Peserta ({value.length})</strong>
        {!disabled ? (
          <span className="tkp-head-actions">
            {onAddManualRow ? <button type="button" className="link-btn" onClick={() => onAddManualRow()}>+ Baris</button> : null}
            {value.length > 0 && onClearRows ? <button type="button" className="link-btn" onClick={onClearRows}>Kosongkan</button> : null}
          </span>
        ) : null}
      </div>

      {value.length > 8 ? (
        <input
          type="search"
          className="input"
          placeholder="Cari peserta"
          value={rowQuery}
          onChange={(e) => setRowQuery(e.target.value)}
        />
      ) : null}

      {value.length === 0 ? (
        <div className="tk-empty">Belum ada peserta.</div>
      ) : (
        <ol className="tkp-list">
          {visibleRows.map(({ p, idx }) => {
            const badName = String(p.fullName || '').trim().length < 2;
            return (
              <li key={`${p.ticketTypeId}-${idx}`} className="tkp-row">
                <span className="tkp-no">{idx + 1}</span>
                <span className="tkp-name">
                  <input
                    className={`input ${badName && p.fullName !== '' ? 'is-invalid' : ''}`}
                    aria-label={`Nama peserta ${idx + 1}`}
                    placeholder="Nama lengkap"
                    value={p.fullName}
                    maxLength={100}
                    disabled={disabled}
                    onChange={(e) => update(idx, 'fullName', e.target.value)}
                  />
                  {canEditType(p) ? (
                    <select className="tkp-type" value={p.ticketTypeId} onChange={(e) => update(idx, 'ticketTypeId', e.target.value)} aria-label={`Jenis tiket peserta ${idx + 1}`}>
                      {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  ) : (
                    <small className="tkp-type-text">{p.ticketTypeName}{p.className ? ` · ${p.className}` : ''}</small>
                  )}
                </span>
                <select
                  className="select tkp-jk"
                  aria-label={`Jenis kelamin peserta ${idx + 1}`}
                  value={p.gender || ''}
                  disabled={disabled}
                  onChange={(e) => update(idx, 'gender', e.target.value)}
                >
                  <option value="">JK</option>
                  <option value="L">L</option>
                  <option value="P">P</option>
                </select>
                <input
                  className="input tkp-age"
                  aria-label={`Umur peserta ${idx + 1}`}
                  type="number"
                  min={0}
                  max={120}
                  inputMode="numeric"
                  placeholder="Umur"
                  value={p.age}
                  disabled={disabled}
                  onChange={(e) => update(idx, 'age', e.target.value)}
                />
                {!disabled && onRemoveRow ? (
                  <button type="button" className="tkp-x" onClick={() => onRemoveRow(idx)} aria-label={`Hapus peserta ${idx + 1}`}>&times;</button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Isi baris yang sudah ada atau ganti dengan daftar Excel (mempertahankan slot paket bila pakai paket). */
export function fillInOrder(slots, rows) {
  if (!slots.length) return { rows: [], message: '' };
  const filled = slots.map((slot, i) => (rows[i]
    ? { ...slot, fullName: rows[i].fullName, gender: rows[i].gender || '', age: rows[i].age || '' }
    : slot));
  const extra = rows.length - slots.length;
  return { rows: filled, message: extra > 0 ? `${extra} baris terakhir melebihi jumlah tiket saat ini.` : '' };
}
