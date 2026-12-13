import React, { useMemo, useState } from 'react';

/**
 * ChildGroupPicker - memilih anak peserta, dikelompokkan per kelas.
 * Setiap kelompok menampilkan guru yang memegang anak di kelas itu.
 *   - Tampilan "Per kelas" atau "Per guru" (gabungan anak yang dipegang guru)
 *   - Pilih/batalkan satu kelompok sekaligus, cari nama, ciutkan kelompok
 * children: [{ id, name, className, gender, teacherId, teacherName }]
 */

function groupKey(child, mode) {
  if (mode === 'teacher') return `t:${child.teacherId || 0}`;
  return `c:${child.className || ''}`;
}

export default function ChildGroupPicker({ children, selected, onChange, maxHeight = 420 }) {
  const [mode, setMode] = useState('class');
  const [search, setSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [collapsed, setCollapsed] = useState({});

  const teachers = useMemo(() => {
    const map = new Map();
    children.forEach((c) => { if (c.teacherId) map.set(String(c.teacherId), c.teacherName || 'Guru'); });
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [children]);

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = children.filter((c) => (!teacherFilter || String(c.teacherId) === teacherFilter)
      && (!needle || String(c.name || '').toLowerCase().includes(needle)));
    const map = new Map();
    list.forEach((c) => {
      const key = groupKey(c, mode);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    });
    return [...map.entries()].map(([key, items]) => {
      const teacherNames = [...new Set(items.map((c) => c.teacherName).filter(Boolean))];
      const classNames = [...new Set(items.map((c) => c.className).filter(Boolean))].sort();
      const title = mode === 'teacher'
        ? (items[0].teacherName || 'Tanpa guru')
        : (items[0].className ? `Kelas ${items[0].className}` : 'Belum ada kelas');
      const sub = mode === 'teacher'
        ? (classNames.length ? `Kelas ${classNames.join(', ')}` : 'Kelas belum diisi')
        : (teacherNames.length ? `Guru: ${teacherNames.join(', ')}` : 'Guru belum tercatat');
      return { key, title, sub, items: items.sort((a, b) => a.name.localeCompare(b.name)) };
    }).sort((a, b) => a.title.localeCompare(b.title, 'id', { numeric: true }));
  }, [children, mode, search, teacherFilter]);

  const sel = new Set(selected);
  const toggle = (id) => onChange(sel.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleGroup = (items) => {
    const ids = items.map((c) => c.id);
    const all = ids.every((id) => sel.has(id));
    onChange(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  };
  const shownIds = groups.flatMap((g) => g.items.map((c) => c.id));
  const allShown = shownIds.length > 0 && shownIds.every((id) => sel.has(id));

  return (
    <div className="cgp">
      <div className="cgp-bar">
        <div className="cgp-mode" role="tablist" aria-label="Kelompokkan anak">
          <button type="button" role="tab" aria-selected={mode === 'class'} className={mode === 'class' ? 'is-on' : ''} onClick={() => setMode('class')}>Per kelas</button>
          <button type="button" role="tab" aria-selected={mode === 'teacher'} className={mode === 'teacher' ? 'is-on' : ''} onClick={() => setMode('teacher')}>Per guru</button>
        </div>
        <input className="input" placeholder="Cari nama anak" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Cari nama anak" />
        {teachers.length > 1 ? (
          <select className="select" value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)} aria-label="Filter guru">
            <option value="">Semua guru ({teachers.length})</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>Anak yang dipegang {t.name}</option>)}
          </select>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm" disabled={!shownIds.length}
          onClick={() => onChange(allShown ? selected.filter((id) => !shownIds.includes(id)) : [...new Set([...selected, ...shownIds])])}>
          {allShown ? 'Batalkan yang tampil' : `Pilih semua yang tampil (${shownIds.length})`}
        </button>
        <span className="chip">{selected.length} anak dipilih</span>
      </div>

      {groups.length === 0 ? <p className="hint">Tidak ada anak yang cocok.</p> : (
        <div className="cgp-groups" style={{ maxHeight }}>
          {groups.map((g) => {
            const picked = g.items.filter((c) => sel.has(c.id)).length;
            const all = picked === g.items.length;
            const open = !collapsed[g.key];
            return (
              <section className={`cgp-group ${picked ? 'has-picked' : ''}`} key={g.key}>
                <header className="cgp-head">
                  <label className="cgp-check">
                    <input
                      type="checkbox"
                      checked={all}
                      ref={(el) => { if (el) el.indeterminate = picked > 0 && !all; }}
                      onChange={() => toggleGroup(g.items)}
                      aria-label={`Pilih semua ${g.title}`}
                    />
                    <span>
                      <strong>{g.title}</strong>
                      <small>{g.sub}</small>
                    </span>
                  </label>
                  <span className="cgp-count">{picked}/{g.items.length}</span>
                  <button type="button" className="cgp-toggle" aria-expanded={open} onClick={() => setCollapsed({ ...collapsed, [g.key]: open })}>
                    {open ? 'Ciutkan' : 'Buka'}
                  </button>
                </header>
                {open ? (
                  <div className="cgp-items">
                    {g.items.map((c) => (
                      <label key={c.id} className={sel.has(c.id) ? 'is-on' : ''}>
                        <input type="checkbox" checked={sel.has(c.id)} onChange={() => toggle(c.id)} />
                        <span className="cgp-avatar">{String(c.name || '?').charAt(0)}</span>
                        <span className="cgp-name">
                          <strong>{c.name}</strong>
                          <small>{mode === 'teacher' ? (c.className ? `Kelas ${c.className}` : '-') : (c.gender === 'P' ? 'Perempuan' : c.gender === 'L' ? 'Laki-laki' : '')}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
