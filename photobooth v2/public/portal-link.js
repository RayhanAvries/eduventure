/**
 * Sambungan photobooth ke Portal Nino & Nina Adventure.
 *
 * Tiap komputer dipasang di satu lokasi oleh Admin (sekali saja). Layar hanya
 * menampilkan rombongan lokasi itu, tanpa mengetik kode.
 * Pilih rombongan, pilih satu atau beberapa nama, ambil foto, dan foto masuk ke Lembar
 * Eduventure anak yang dipilih. Nama anak tidak disimpan di komputer photobooth.
 */
(function () {
  const CODE_KEY = 'kv-booth-code';
  const PICK_KEY = 'kv-booth-pick';
  const SKIP_KEY = 'kv-booth-skip';
  const PENDING_KEY = 'kv-booth-pending';
  // Memilih anak punya halaman sendiri (/pilih); kamera ada di /booth.
  const PICK_PAGE = window.location.pathname.startsWith('/pilih');
  const store = {
    get(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { /* abaikan */ } },
  };

  const DEVICE_KEY = 'kv-booth-device';
  const readDevice = () => {
    try { return JSON.parse(localStorage.getItem(DEVICE_KEY)) || null; } catch (e) { return null; }
  };

  const params = new URLSearchParams(window.location.search);
  const state = {
    device: readDevice(),
    visits: null,
    otherDates: false,
    choosing: false,
    code: (params.get('kode') || store.get(CODE_KEY)).toUpperCase(),
    session: null,
    picked: new Set(store.get(PICK_KEY).split(',').filter(Boolean)),
    open: false,
    query: '',
    error: '',
    loading: false,
    pendingImage: null,
    timer: null,
    frameAdded: false,
    camera: false,
    scanTimer: null,
    scanned: { text: '', at: 0 },
    notice: '',
  };
  if (params.get('kode')) {
    if (params.get('kode').toUpperCase() !== store.get(CODE_KEY)) state.picked.clear();
    store.set(SKIP_KEY, '');
  }

  function el(tag, props, children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    (children || []).filter(Boolean).forEach((c) => node.appendChild(c));
    return node;
  }

  async function call(url, options) {
    let res;
    try {
      res = await fetch(url, options);
    } catch (e) {
      throw new Error('Photobooth tidak bisa menghubungi server.');
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || !body.success) {
      const err = new Error((body && body.error && body.error.message) || 'Portal tidak merespons.');
      err.status = res.status;
      throw err;
    }
    return body.data;
  }

  const overlay = el('main', { class: 'kv-page', 'aria-label': 'Siapa yang difoto' });
  const bar = el('div', { class: 'kv-bar' });
  const resultBox = el('div', { class: 'kv-result', 'aria-live': 'polite' });

  const present = () => (state.session && state.session.children) || [];
  const maxPer = () => (state.session && state.session.maxPerChild) || 3;
  const isFull = (c) => c.photoCount >= maxPer();
  const pickedNames = () => present().filter((c) => state.picked.has(c.key)).map((c) => c.name);

  function savePick() {
    store.set(PICK_KEY, [...state.picked].join(','));
  }

  function forget() {
    state.code = '';
    state.session = null;
    state.picked.clear();
    savePick();
    store.set(CODE_KEY, '');
  }

  // Daftar rombongan milik lokasi komputer ini saja.
  async function loadVisits() {
    try {
      const data = await call(`/api/portal/device${state.otherDates ? '?semua=1' : ''}`, { headers: { 'x-booth-token': state.device.token } });
      state.visits = data.visits;
      state.device.name = data.location;
      state.error = '';
      if (state.code && !data.visits.some((v) => v.code === state.code)) {
        // Rombongan di luar daftar (lokasi lain atau hari lain) tidak boleh terpakai.
        if (state.otherDates) forget();
        else {
          const all = await call('/api/portal/device?semua=1', { headers: { 'x-booth-token': state.device.token } });
          if (!all.visits.some((v) => v.code === state.code)) forget();
        }
      }
      if (!state.code && !state.choosing && data.visits.length === 1) state.code = data.visits[0].code;
    } catch (err) {
      state.error = err.message;
      state.visits = [];
      forget();
      if (err.status === 404) {
        state.device = null;
        try { localStorage.removeItem(DEVICE_KEY); } catch (e) { /* abaikan */ }
      }
    }
  }

  async function refresh() {
    if (state.device) {
      if (!state.visits) { state.loading = true; render(); }
      await loadVisits();
      state.loading = false;
    }
    if (state.code) await load();
    else render();
  }

  function chooseVisit(code) {
    state.picked.clear();
    savePick();
    state.query = '';
    state.session = null;
    state.code = code;
    state.choosing = false;
    load();
  }

  function changeGroup() {
    stopCamera();
    forget();
    state.choosing = true;
    state.visits = null;
    refresh();
  }

  async function load() {
    if (!state.code) return;
    state.loading = !state.session;
    render();
    try {
      state.session = await call(`/api/portal/session/${encodeURIComponent(state.code)}`);
      state.error = '';
      store.set(CODE_KEY, state.code);
      const valid = new Set(present().filter((c) => !isFull(c)).map((c) => c.key));
      state.picked = new Set([...state.picked].filter((k) => valid.has(k)));
      if (present().length === 1 && !isFull(present()[0])) state.picked.add(present()[0].key);
      limitFrames();
      addVenueFrame();
    } catch (err) {
      state.error = err.message;
      if (err.status === 404) {
        state.session = null;
        state.code = '';
        store.set(CODE_KEY, '');
      }
    }
    state.loading = false;
    render();
  }

  // show(true) = ke halaman pilih anak, show(false) = ke kamera.
  function show(open) {
    if (!PICK_PAGE) {
      if (open) {
        store.set(CODE_KEY, state.code);
        window.location.assign('/pilih');
      }
      return;
    }
    if (!open) {
      stopCamera();
      window.location.assign('/booth');
      return;
    }
    state.open = true;
    state.notice = '';
    refresh();
    window.clearInterval(state.timer);
    // Daftar diperbarui sendiri, agar jumlah foto tiap anak tetap terbaru.
    state.timer = window.setInterval(() => {
      if (document.activeElement && document.activeElement.id === 'kvSearch') return;
      refresh();
    }, 15000);
  }

  // Foto yang belum punya nama, disimpan dari halaman pilih anak.
  async function savePending() {
    const image = state.pendingImage;
    try {
      const data = await call(`/api/portal/session/${encodeURIComponent(state.code)}/photos`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image, childKeys: [...state.picked] }),
      });
      state.pendingImage = null;
      store.set(PENDING_KEY, '');
      state.session = data.session;
      state.picked.clear();
      savePick();
      state.error = '';
      state.notice = `Tersimpan di Lembar Eduventure: ${data.names.join(', ')}`;
    } catch (err) {
      state.error = err.message;
    }
    render();
  }

  function toggle(key) {
    if (state.picked.has(key)) state.picked.delete(key);
    else state.picked.add(key);
    savePick();
    render();
  }

  // Memotret tanpa nama: foto tidak disimpan ke Journey. Kode kunjungan tetap tersambung.
  function withoutNames() {
    state.picked.clear();
    savePick();
    if (!state.session) { state.code = ''; store.set(CODE_KEY, ''); }
    store.set(SKIP_KEY, '1');
    show(false);
  }

  const dayLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
  const skipButton = () => el('button', {
    type: 'button', class: 'kv-link', text: state.pendingImage ? 'Batal' : 'Foto saja, tidak disimpan ke Journey',
    onclick: () => { if (state.pendingImage) { state.pendingImage = null; store.set(PENDING_KEY, ''); show(false); } else withoutNames(); },
  });

  function setupScreen() {
    return el('div', { class: 'kv-card is-small' }, [
      el('h2', { text: 'Komputer belum dipasang' }),
      el('p', { class: 'kv-sub', text: 'Admin cukup memilih lokasi komputer ini satu kali. Setelah itu daftar anak muncul sendiri.' }),
      state.error ? el('p', { class: 'kv-error', text: state.error }) : null,
      el('a', { class: 'kv-primary', href: '/admin#settings', text: 'Pasang lokasi (Admin)' }),
      skipButton(),
    ]);
  }

  function visitScreen() {
    const visits = state.visits || [];
    return el('div', { class: 'kv-card is-small' }, [
      el('p', { class: 'kv-place', text: state.device.name }),
      el('h2', { text: 'Pilih rombongan' }),
      state.error ? el('p', { class: 'kv-error', text: state.error }) : null,
      visits.length
        ? el('div', { class: 'kv-visits' }, visits.map((v) => el('button', { type: 'button', class: 'kv-visit', onclick: () => chooseVisit(v.code) }, [
          el('b', { text: v.group }),
          el('small', { text: [v.title !== v.group ? v.title : '', `${v.childCount} anak`].filter(Boolean).join(' · ') }),
          el('small', { text: v.isToday ? 'Hari ini' : dayLabel(v.date) }),
        ])))
        : el('p', { class: 'kv-empty', text: state.otherDates ? 'Belum ada kunjungan dalam waktu dekat.' : 'Belum ada kunjungan hari ini.' }),
      el('button', {
        type: 'button', class: 'kv-link', text: state.otherDates ? 'Hanya hari ini' : 'Lihat tanggal lain',
        onclick: () => { state.otherDates = !state.otherDates; state.visits = null; refresh(); },
      }),
      skipButton(),
    ]);
  }

  /* ---------------------------------------------------------- scan */
  async function scan(text) {
    try {
      const found = await call(`/api/portal/session/${encodeURIComponent(state.code)}/scan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      });
      if (found.full) state.notice = `${found.name} sudah mencapai batas foto.`;
      else {
        state.picked.add(found.key);
        savePick();
        state.notice = `${found.name} dipilih.`;
        if (navigator.vibrate) navigator.vibrate(40);
      }
      state.error = '';
    } catch (err) {
      state.notice = '';
      state.error = err.message;
    }
    render();
  }

  // Elemen video dipertahankan agar gambar kamera tidak berkedip saat layar digambar ulang.
  const preview = el('video', { class: 'kv-preview', autoplay: true, playsinline: true });
  preview.muted = true;
  const frame = document.createElement('canvas');

  function stopCamera() {
    state.camera = false;
    window.clearInterval(state.scanTimer);
    preview.srcObject = null;
  }

  function startCamera() {
    const source = document.getElementById('video');
    if (!window.jsQR || !source || !source.srcObject) {
      state.error = 'Kamera belum siap. Ketuk nama anak di daftar.';
      render();
      return;
    }
    state.camera = true;
    state.error = '';
    preview.srcObject = source.srcObject;
    preview.play().catch(() => {});
    state.scanTimer = window.setInterval(() => {
      if (!preview.videoWidth) return;
      const scale = Math.min(1, 800 / preview.videoWidth);
      frame.width = Math.round(preview.videoWidth * scale);
      frame.height = Math.round(preview.videoHeight * scale);
      const ctx = frame.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(preview, 0, 0, frame.width, frame.height);
      const hit = window.jsQR(ctx.getImageData(0, 0, frame.width, frame.height).data, frame.width, frame.height);
      if (!hit || !hit.data) return;
      if (hit.data === state.scanned.text && Date.now() - state.scanned.at < 4000) return;
      state.scanned = { text: hit.data, at: Date.now() };
      scan(hit.data);
    }, 350);
    render();
  }

  function scanBar() {
    return el('form', {
      class: 'kv-scan',
      onsubmit: (e) => {
        e.preventDefault();
        const input = e.target.querySelector('input');
        const value = input.value.trim();
        input.value = '';
        if (value) scan(value);
      },
    }, [
      // Alat scan USB mengetik kode lalu menekan Enter di kolom ini.
      el('input', { id: 'kvScan', type: 'text', autocomplete: 'off', placeholder: 'Scan QR anak (boleh dilewati, cukup ketuk nama)', 'aria-label': 'Scan QR anak' }),
      el('button', { type: 'button', text: state.camera ? 'Tutup kamera' : 'Scan kamera', onclick: () => { if (state.camera) { stopCamera(); render(); } else startCamera(); } }),
    ]);
  }

  function childButton(child) {
    const on = state.picked.has(child.key);
    return el('button', {
      disabled: isFull(child),
      type: 'button', class: 'kv-child', 'aria-pressed': String(on), 'data-key': child.key, onclick: () => toggle(child.key),
    }, [
      el('span', { class: 'kv-avatar', 'aria-hidden': 'true', text: on ? '✓' : child.name.trim().charAt(0).toUpperCase() }),
      el('span', { class: 'kv-name' }, [
        el('b', { text: child.name }),
        el('small', { text: [child.info, `${child.photoCount}/${maxPer()} foto`, isFull(child) ? 'penuh' : ''].filter(Boolean).join(' · ') }),
      ]),
    ]);
  }

  function picker() {
    const all = present();
    const q = state.query.trim().toLowerCase();
    const shown = q ? all.filter((c) => c.name.toLowerCase().includes(q)) : all;
    const photographed = all.filter((c) => c.photoCount).length;
    const count = state.picked.size;
    return [
      el('div', { class: 'kv-head' }, [
        state.device ? el('button', { type: 'button', class: 'kv-link', text: `\u2190 Ganti rombongan (${state.device.name})`, onclick: changeGroup }) : null,
        el('h2', { text: 'Siapa yang difoto?' }),
        el('p', { class: 'kv-sub', text: [state.session.title, state.session.place].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ') }),
        el('p', { class: 'kv-stat', text: `${all.length} anak · ${photographed} sudah difoto` }),
      ]),
      el('div', { class: 'kv-tools' }, [
        el('input', {
          id: 'kvSearch', type: 'search', placeholder: 'Cari nama', 'aria-label': 'Cari nama anak', value: state.query,
          oninput: (e) => { state.query = e.target.value; render(); },
        }),
        el('button', { type: 'button', text: 'Pilih semua', onclick: () => { shown.filter((c) => !isFull(c)).forEach((c) => state.picked.add(c.key)); savePick(); render(); } }),
        el('button', { type: 'button', text: 'Kosongkan', onclick: () => { state.picked.clear(); savePick(); render(); } }),
        el('button', { type: 'button', text: 'Muat ulang', onclick: load }),
      ]),
      scanBar(),
      state.camera ? preview : null,
      state.notice ? el('p', { class: 'kv-notice', role: 'status', text: state.notice }) : null,
      state.error ? el('p', { class: 'kv-error', text: state.error }) : null,
      el('div', { class: 'kv-scroll' }, [
        shown.length
          ? el('div', { class: 'kv-grid' }, shown.map(childButton))
          : el('p', { class: 'kv-empty', text: all.length ? 'Nama tidak ditemukan.' : 'Belum ada peserta di kunjungan ini.' }),
      ]),
      el('div', { class: 'kv-foot' }, [
        el('button', {
          type: 'button', class: 'kv-link',
          text: state.pendingImage ? 'Batal' : 'Foto saja, tidak disimpan ke Journey',
          onclick: () => { if (state.pendingImage) { state.pendingImage = null; store.set(PENDING_KEY, ''); show(false); } else withoutNames(); },
        }),
        el('button', {
          type: 'button', class: 'kv-primary', disabled: count === 0,
          text: !count ? 'Ketuk nama anak' : state.pendingImage ? `Simpan foto ke ${count} anak` : `Mulai foto · ${count} anak`,
          onclick: () => {
            if (state.pendingImage) { savePending(); return; }
            store.set(SKIP_KEY, '');
            store.set(CODE_KEY, state.code);
            savePick();
            show(false);
          },
        }),
      ]),
    ];
  }

  function render() {
    renderBar();
    if (!PICK_PAGE || !state.open) return;
    const focusId = document.activeElement && overlay.contains(document.activeElement) ? document.activeElement.id : '';
    const typed = overlay.querySelector('#kvScan')?.value || '';
    const scroller = overlay.querySelector('.kv-scroll');
    const top = scroller ? scroller.scrollTop : 0;
    if (!state.session && !state.loading) {
      overlay.replaceChildren(state.device ? visitScreen() : setupScreen());
      return;
    }
    if (!state.session) {
      overlay.replaceChildren(el('div', { class: 'kv-card is-small' }, [el('p', { class: 'kv-sub', text: 'Memuat daftar anak...' })]));
      return;
    }
    overlay.replaceChildren(el('div', { class: 'kv-card' }, picker()));
    const next = overlay.querySelector('.kv-scroll');
    if (next) next.scrollTop = top;
    const scanInput = overlay.querySelector('#kvScan');
    scanInput.value = typed;
    if (state.camera) preview.play().catch(() => {});
    const input = focusId ? overlay.querySelector(`#${focusId}`) : scanInput;
    if (input) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function renderBar() {
    const names = pickedNames();
    const label = names.length
      ? `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`
      : (state.code ? 'Belum ada nama' : 'Tanpa nama');
    bar.replaceChildren(
      el('span', { text: label, title: names.join(', ') }),
      el('button', { type: 'button', text: state.code ? 'Ganti anak' : 'Pakai nama', onclick: () => { store.set(SKIP_KEY, ''); show(true); } }),
    );
  }

  /* ---------------------------------------------------------- foto */
  function toJpeg(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Foto tidak bisa dibaca.'));
      img.src = dataUrl;
    });
  }

  function status(kind, message, retry) {
    resultBox.className = `kv-result is-${kind}`;
    resultBox.replaceChildren(...[
      el('p', { text: message }),
      retry ? el('button', { type: 'button', text: 'Kirim ulang', onclick: retry }) : null,
      state.code && kind !== 'busy'
        ? el('button', { type: 'button', text: 'Foto anak lain', onclick: () => { state.picked.clear(); savePick(); window.backToBooth(); show(true); } })
        : null,
    ].filter(Boolean));
  }

  async function send(image, keys) {
    status('busy', 'Menyimpan ke Lembar Eduventure...');
    try {
      const data = await call(`/api/portal/session/${encodeURIComponent(state.code)}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: await toJpeg(image), childKeys: keys }),
      });
      state.session = data.session;
      // Anak yang sudah penuh dilepas dari pilihan.
      present().filter(isFull).forEach((c) => state.picked.delete(c.key));
      savePick();
      renderBar();
      status('ok', `Tersimpan di Lembar Eduventure: ${data.names.join(', ')}`);
      showScanQr(data.links || []);
    } catch (err) {
      status('error', err.message, () => send(image, keys));
    }
  }

  // QR hasil foto: diganti dengan tautan ke Lembar Eduventure agar bisa discan orang tua.
  function showScanQr(links) {
    const box = document.getElementById('qrcode');
    if (!box || !links.length || typeof window.QRCode === 'undefined') return;
    const draw = (link) => {
      box.replaceChildren();
      new window.QRCode(box, { text: link.url, width: 180, height: 180, colorDark: '#5c2e8a', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M });
      const logo = document.getElementById('qrLogo');
      if (logo) logo.style.display = 'none';
      const text = document.getElementById('qrUrlText');
      if (text) text.textContent = `Scan untuk membuka: ${link.label}`;
      resultBox.querySelectorAll('[data-link]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.link === link.url)));
    };
    if (links.length > 1) {
      resultBox.appendChild(el('div', { class: 'kv-links' }, links.map((l) => el('button', { type: 'button', 'data-link': l.url, text: l.label, onclick: () => draw(l) }))));
    }
    // Menunggu QR bawaan selesai digambar sebelum diganti.
    window.setTimeout(() => draw(links[0]), 400);
  }

  function photoReady(image) {
    state.pendingImage = null;
    if (!image) {
      resultBox.className = 'kv-result';
      resultBox.replaceChildren();
      return;
    }
    if (state.code && state.picked.size) {
      send(image, [...state.picked]);
      return;
    }
    resultBox.className = 'kv-result is-error';
    resultBox.replaceChildren(...[
      el('p', { text: 'Foto ini belum masuk Digital Journey anak mana pun.' }),
      state.code || state.device
        ? el('button', { type: 'button', text: 'Pilih nama lalu simpan', onclick: () => { toJpeg(image).then((jpeg) => { store.set(PENDING_KEY, jpeg); store.set(SKIP_KEY, ''); show(true); }); } })
        : el('p', { text: 'Komputer ini belum dipasang di lokasi.' }),
    ]);
  }

  /* ---------------------------------------------------------- frame wisata */
  // Admin Kidversa bisa membatasi frame per lokasi. Daftar kosong = semua frame.
  function limitFrames() {
    const allowed = ((state.session && state.session.frameIds) || []).map(String);
    document.querySelectorAll('#frameList .frame-item').forEach((item) => {
      const id = item.dataset.frameId;
      const hidden = Boolean(allowed.length && id && !allowed.includes(id));
      item.style.display = hidden ? 'none' : '';
      if (hidden && item.classList.contains('active')) {
        const none = document.querySelector('#frameList .frame-item.none[data-orientation="landscape"]');
        if (none) none.click();
      }
    });
  }

  function addVenueFrame() {
    const list = document.getElementById('frameList');
    const code = state.session && state.session.frameVenueCode;
    if (!list || !code || list.querySelector('.kv-venue-frame')) return;
    const url = `/api/portal/frame/${encodeURIComponent(code)}`;
    const item = el('div', { class: 'frame-item landscape kv-venue-frame', 'data-frame-id': '', 'data-orientation': 'landscape' }, [
      el('img', { src: url, alt: 'Frame wisata' }),
      el('span', { class: 'badge', text: 'Frame wisata' }),
    ]);
    item.addEventListener('click', () => window.selectFrame(item, '', url, 'landscape'));
    list.appendChild(item);
    if (!state.frameAdded) { state.frameAdded = true; item.click(); }
  }

  window.KvPortal = {
    blocked: () => state.open,
    photoReady,
    framesReady: () => { state.frameAdded = false; limitFrames(); addVenueFrame(); },
  };

  function start() {
    if (PICK_PAGE) {
      document.body.appendChild(overlay);
      state.pendingImage = store.get(PENDING_KEY) || null;
      show(true);
      return;
    }
    const layout = document.querySelector('#boothScreen .booth-layout');
    if (layout) layout.appendChild(bar);
    const actions = document.querySelector('#resultScreen .result-btns');
    if (actions) actions.parentNode.insertBefore(resultBox, actions);
    store.set(PENDING_KEY, '');
    renderBar();
    if (store.get(SKIP_KEY)) return;
    // Sebelum memotret, anak harus dipilih dulu di halaman /pilih.
    if (!state.code || !state.picked.size) {
      store.set(CODE_KEY, state.code);
      window.location.replace('/pilih');
      return;
    }
    (async () => {
      if (state.device) await loadVisits();
      if (state.code) await load();
      if (!state.code || !state.picked.size) window.location.replace('/pilih');
    })();
  }
  start();
})();
