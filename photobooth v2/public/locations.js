/**
 * Setting photobooth: "Dipakai di mana saja".
 * Daftar tempat wisata dan School Visit dari portal, beserta akun fasilitator
 * yang memegang photobooth di sana. Hanya untuk Admin Kidversa.
 * Setelah kode Admin diterima, menu Frames, Photos, dan Sounds ikut terbuka.
 */
(function () {
  const root = document.getElementById('kvLocations');
  if (!root) return;
  const KEY = 'kv-admin-code';
  let code = '';
  try { code = sessionStorage.getItem(KEY) || ''; } catch (e) { /* abaikan */ }
  let rows = null;
  let frames = [];
  let message = '';

  const style = document.createElement('style');
  style.textContent = `
    .kvl-note { color: #6b7280; font-size: 0.85rem; margin-bottom: 12px; }
    .kvl-login { display: flex; gap: 8px; flex-wrap: wrap; }
    .kvl-login input { flex: 1; min-width: 200px; padding: 10px 14px; border: 1px solid #e5e5e5; border-radius: 12px; font: inherit; }
    .kvl-item { border: 1px solid #ece7f3; border-radius: 16px; padding: 14px; margin-bottom: 10px; }
    .kvl-item.is-on { border-color: #cdbbe2; background: #fbf9fe; }
    .kvl-top { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
    .kvl-top b { display: block; color: #1f2937; }
    .kvl-top small { color: #6b7280; }
    .kvl-switch { min-width: 96px; padding: 9px 14px; border-radius: 99px; border: 1.5px solid #cdbbe2; background: #fff; color: #5c2e8a; font: inherit; font-weight: 700; cursor: pointer; }
    .kvl-switch[aria-pressed="true"] { background: #5c2e8a; border-color: #5c2e8a; color: #fff; }
    .kvl-label { margin: 10px 0 6px; font-size: 0.75rem; font-weight: 700; color: #6b7280; }
    .kvl-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .kvl-chip { padding: 5px 12px; border-radius: 99px; background: #f3ecfa; color: #4a2372; font-size: 0.8rem; font-weight: 600; }
    button.kvl-chip { border: 1.5px solid #e5e0ee; background: #fff; cursor: pointer; font-family: inherit; }
    button.kvl-chip[aria-pressed="true"] { border-color: #5c2e8a; background: #f3ecfa; }
    .kvl-step { display: inline-flex; align-items: center; gap: 12px; }
    .kvl-step button { width: 38px; height: 38px; border-radius: 12px; border: 1.5px solid #cdbbe2; background: #fff; color: #5c2e8a; font-size: 1.2rem; font-weight: 800; cursor: pointer; }
    .kvl-device { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 10px; color: #1f6b45; }
    .kvl-msg { color: #b91c1c; font-weight: 600; font-size: 0.9rem; margin-bottom: 8px; }
  `;
  document.head.appendChild(style);

  function el(tag, props, children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    (children || []).filter(Boolean).forEach((c) => node.appendChild(c));
    return node;
  }

  async function call(url, options = {}) {
    const res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'x-admin-key': code } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || !body.success) {
      const err = new Error((body && body.error && body.error.message) || 'Portal tidak merespons.');
      err.status = res.status;
      throw err;
    }
    return body.data;
  }

  async function load() {
    if (!code) { render(); return; }
    try {
      const [list, all] = await Promise.all([
        call('/api/portal/locations'),
        fetch('/api/frames').then((r) => r.json()),
      ]);
      rows = list;
      frames = all.filter((f) => f.active === 1);
      message = '';
      try { sessionStorage.setItem(KEY, code); } catch (e) { /* abaikan */ }
    } catch (err) {
      message = err.message;
      if (err.status === 401 || err.status === 403) {
        code = '';
        rows = null;
        try { sessionStorage.removeItem(KEY); } catch (e) { /* abaikan */ }
      }
    }
    render();
  }

  async function save(row, patch) {
    try {
      rows = await call(`/api/portal/locations/${encodeURIComponent(row.key)}`, { method: 'PUT', body: JSON.stringify(patch) });
      message = '';
    } catch (err) {
      message = err.message;
    }
    render();
  }

  const DEVICE_KEY = 'kv-booth-device';
  const device = () => { try { return JSON.parse(localStorage.getItem(DEVICE_KEY)) || null; } catch (e) { return null; } };

  async function pair(row) {
    try {
      const data = await call(`/api/portal/locations/${encodeURIComponent(row.key)}/device`, { method: 'POST' });
      localStorage.setItem(DEVICE_KEY, JSON.stringify(data));
      message = '';
    } catch (err) {
      message = err.message;
    }
    render();
  }

  function deviceRow(row) {
    const current = device();
    const here = current && current.key === row.key;
    if (!row.enabled && !here) return null;
    return el('div', { class: 'kvl-device' }, here
      ? [
        el('b', { text: 'Komputer ini dipakai di sini' }),
        el('button', { type: 'button', class: 'kvl-chip', text: 'Lepas', onclick: () => { localStorage.removeItem(DEVICE_KEY); render(); } }),
      ]
      : [el('button', { type: 'button', class: 'kvl-switch', text: 'Pakai komputer ini di sini', onclick: () => pair(row) })]);
  }

  function item(row) {
    const frameChips = frames.map((f) => el('button', {
      type: 'button', class: 'kvl-chip', 'aria-pressed': String(row.frameIds.includes(f.id)), text: f.name,
      onclick: () => save(row, {
        frameIds: row.frameIds.includes(f.id) ? row.frameIds.filter((i) => i !== f.id) : [...row.frameIds, f.id],
      }),
    }));
    return el('div', { class: `kvl-item ${row.enabled ? 'is-on' : ''}` }, [
      el('div', { class: 'kvl-top' }, [
        el('div', {}, [el('b', { text: row.name }), el('small', { text: row.detail })]),
        el('button', {
          type: 'button', class: 'kvl-switch', 'aria-pressed': String(row.enabled), text: row.enabled ? 'Dipakai' : 'Mati',
          onclick: () => save(row, { enabled: !row.enabled }),
        }),
      ]),
      deviceRow(row),
      el('div', { class: 'kvl-label', text: `Fasilitator (${row.facilitators.length})` }),
      row.facilitators.length
        ? el('div', { class: 'kvl-chips' }, row.facilitators.map((f) => el('span', { class: 'kvl-chip', title: f.email || '', text: f.name })))
        : el('div', { class: 'kvl-note', text: 'Belum ada fasilitator bersertifikat di sini.' }),
      row.enabled ? el('div', { class: 'kvl-label', text: 'Batas foto per anak' }) : null,
      row.enabled ? el('div', { class: 'kvl-step' }, [
        el('button', { type: 'button', text: '-', 'aria-label': 'Kurangi', onclick: () => save(row, { maxPerChild: Math.max(1, row.maxPerChild - 1) }) }),
        el('b', { text: `${row.maxPerChild} foto` }),
        el('button', { type: 'button', text: '+', 'aria-label': 'Tambah', onclick: () => save(row, { maxPerChild: Math.min(20, row.maxPerChild + 1) }) }),
      ]) : null,
      row.enabled && frames.length
        ? el('div', {}, [
          el('div', { class: 'kvl-label', text: row.frameIds.length ? 'Frame yang dipakai' : 'Frame (belum dipilih = semua dipakai)' }),
          el('div', { class: 'kvl-chips' }, frameChips),
        ])
        : null,
    ]);
  }

  function render() {
    document.body.classList.toggle('is-admin', Boolean(rows));
    const title = document.getElementById('kvTitle');
    if (title) title.textContent = rows ? 'Admin' : 'Pengaturan';
    const head = [
      el('h3', { text: rows ? 'Dipakai di mana saja' : 'Khusus Admin' }),
      el('p', { class: 'kvl-note', text: rows ? 'Pasang tiap komputer di lokasinya satu kali.' : 'Frame, foto, suara, dan lokasi.' }),
      message ? el('p', { class: 'kvl-msg', text: message }) : null,
    ];
    if (!rows) {
      const input = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Kode akses Admin Kidversa', 'aria-label': 'Kode akses Admin Kidversa' });
      root.replaceChildren(...head.filter(Boolean), el('form', {
        class: 'kvl-login',
        onsubmit: (e) => { e.preventDefault(); code = input.value.trim(); load(); },
      }, [input, el('button', { type: 'submit', class: 'btn-primary', text: 'Masuk Admin' })]));
      return;
    }
    root.replaceChildren(...head.filter(Boolean), ...rows.map(item));
  }

  document.querySelectorAll('.tab-btn')[3].addEventListener('click', load);
  render();
  if (code) load();
})();
