import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api/client.js';
import { toStampPng } from '../venue/VenueStampEditor.jsx';
import SipCard, {
  SIP_COLOR_THEMES,
  SIP_DEFAULT_DESIGN,
  SIP_PATTERNS,
  SIP_TEMPLATES,
} from '../sip/SipCard.jsx';

/**
 * SipCardDesignAdmin - Admin Kidversa mengatur desain kartu Surat Izin
 * Petualangan (SIP) untuk setiap wisata.
 *
 * HANYA desain visual kartu yang dikelola di sini (template, pola motif, warna,
 * gambar latar 1012x638 px, kop desain). Bagian data pemegang kartu (nama anak /
 * penjelajah, nomor SIP, dan tanggal kunjungan) dikelola otomatis dari pesanan
 * User & Orang Tua.
 */

const CARD_W = 1012; // 85,6 mm pada 300 dpi
const CARD_H = 638; // 54 mm pada 300 dpi

const PRIMARY_PRESETS = ['#4e1d69', '#6d28a8', '#1d4ed8', '#0f766e', '#15803d', '#b45309', '#be185d', '#1e1b2e'];
const ACCENT_PRESETS = ['#f2c46d', '#ffffff', '#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8', '#c4b5fd', '#fca5a5'];

function escapeXml(str) {
  return String(str || '').replace(/[<>&'"]/g, (ch) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '\'': '&apos;', '"': '&quot;' }[ch]
  ));
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Unduh template SVG vektor 1012x638 px (Figma / Illustrator) dengan zona aman User & Orang Tua. */
function downloadTemplateSvg(venue, draft) {
  const code = (venue && venue.code) || 'SIP';
  const primary = (draft && draft.primary) || '#4e1d69';
  const accent = (draft && draft.accent) || '#f2c46d';
  const title = escapeXml((draft && draft.title) || 'Surat Izin Petualang');
  const venueName = escapeXml((venue && venue.name) || 'Wisata Eduventure');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <g id="Area_Desain_Admin">
    <rect x="0" y="0" width="${CARD_W}" height="${CARD_H}" rx="38" fill="${primary}"/>
    <rect x="0" y="${CARD_H - 18}" width="${CARD_W}" height="18" fill="${accent}"/>
  </g>
  <g id="Panduan_Area_Aman">
    <rect x="38" y="38" width="${CARD_W - 76}" height="${CARD_H - 76}" rx="22" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="10 8" opacity="0.8"/>
    <text x="52" y="28" fill="#ffffff" font-family="Arial, sans-serif" font-size="14" opacity="0.85">AREA DESAIN ADMIN (${CARD_W} x ${CARD_H} px / 85,6 x 54 mm · Desain ilustrasi bebas di layer bawah, hindari menutup kotak biru)</text>
  </g>
  <g id="Zona_Terkunci_User_OrangTua">
    <!-- Slot Logo & Judul -->
    <rect x="65" y="59" width="620" height="112" rx="14" fill="#38bdf8" fill-opacity="0.12" stroke="#38bdf8" stroke-width="2" stroke-dasharray="8 6"/>
    <text x="82" y="102" fill="#fde68a" font-family="Arial, sans-serif" font-size="18" font-weight="bold">${title}</text>
    <text x="82" y="138" fill="#ffffff" font-family="Arial, sans-serif" font-size="24" font-weight="bold">${venueName}</text>

    <!-- Slot Brand Kidversa -->
    <rect x="764" y="59" width="183" height="60" rx="10" fill="#38bdf8" fill-opacity="0.12" stroke="#38bdf8" stroke-width="2" stroke-dasharray="8 6"/>
    <text x="855" y="95" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="16" font-weight="bold">LOGO KIDVERSA</text>

    <!-- Zona Nama Penjelajah (Otomatis User / Orang Tua) -->
    <rect x="65" y="232" width="882" height="145" rx="16" fill="#38bdf8" fill-opacity="0.15" stroke="#38bdf8" stroke-width="3" stroke-dasharray="10 6"/>
    <text x="82" y="264" fill="#bae6fd" font-family="Arial, sans-serif" font-size="16" font-weight="bold">ZONA TERKUNCI (OTOMATIS USER / ORANG TUA)</text>
    <text x="82" y="325" fill="#ffffff" font-family="Arial, sans-serif" font-size="38" font-weight="bold">Nama Lengkap Penjelajah</text>

    <!-- Zona No. SIP & Tanggal Kunjungan (Otomatis Sistem / Tiket) -->
    <rect x="65" y="425" width="405" height="140" rx="14" fill="#38bdf8" fill-opacity="0.15" stroke="#38bdf8" stroke-width="3" stroke-dasharray="10 6"/>
    <text x="82" y="458" fill="#bae6fd" font-family="Arial, sans-serif" font-size="15" font-weight="bold">ZONA TERKUNCI · NO. SURAT IZIN</text>
    <text x="82" y="510" fill="#ffffff" font-family="Courier New, monospace" font-size="26" font-weight="bold">SIP/${escapeXml(code)}/0001</text>

    <rect x="495" y="425" width="452" height="140" rx="14" fill="#38bdf8" fill-opacity="0.15" stroke="#38bdf8" stroke-width="3" stroke-dasharray="10 6"/>
    <text x="512" y="458" fill="#bae6fd" font-family="Arial, sans-serif" font-size="15" font-weight="bold">ZONA TERKUNCI · TANGGAL KUNJUNGAN</text>
    <text x="512" y="510" fill="#ffffff" font-family="Arial, sans-serif" font-size="24" font-weight="bold">Sabtu, 10 Oktober 2026</text>
  </g>
</svg>`;
  triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `Template-Kartu-SIP-${code}.svg`);
}

/** Unduh template PNG transparan dengan panduan safe-zone 1012x638 px (Canva / Photoshop). */
function downloadTemplatePng(venue) {
  const code = (venue && venue.code) || 'SIP';
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, CARD_W, CARD_H);

  // Outer bleed border
  ctx.strokeStyle = 'rgba(242, 196, 109, 0.9)';
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 10]);
  ctx.strokeRect(38, 38, CARD_W - 76, CARD_H - 76);

  const drawBox = (x, y, w, h, label) => {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText(label, x + 16, y + 32);
  };

  drawBox(65, 59, 620, 112, 'ZONA KOP & LOGO WISATA');
  drawBox(764, 59, 183, 60, 'LOGO KIDVERSA');
  drawBox(65, 232, 882, 145, 'TERKUNCI (USER / ORANG TUA): NAMA PENJELAJAH');
  drawBox(65, 425, 405, 140, 'TERKUNCI: NO. SURAT IZIN');
  drawBox(495, 425, 452, 140, 'TERKUNCI: TANGGAL KUNJUNGAN');

  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `Panduan-SafeZone-SIP-${code}.png`);
  }, 'image/png');
}

/** Potong tengah gambar ke rasio kartu lalu kecilkan ke 1012 x 638 JPEG. */
function toCardBackground(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      reject(new Error('Pilih gambar JPG, PNG, atau WEBP.'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('Gambar terlalu besar (maks. 15 MB).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = CARD_W / CARD_H;
      let sw = img.width;
      let sh = img.height;
      if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, CARD_W, CARD_H);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca.')); };
    img.src = url;
  });
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function designOf(venue) {
  const d = (venue && venue.sipCard) || {};
  return {
    template: d.template || SIP_DEFAULT_DESIGN.template,
    pattern: d.pattern || SIP_DEFAULT_DESIGN.pattern,
    primary: d.primary || SIP_DEFAULT_DESIGN.primary,
    accent: d.accent || SIP_DEFAULT_DESIGN.accent,
    textTone: d.textTone || SIP_DEFAULT_DESIGN.textTone,
    bgOverlay: d.bgOverlay !== undefined ? Number(d.bgOverlay) : SIP_DEFAULT_DESIGN.bgOverlay,
    title: d.title || SIP_DEFAULT_DESIGN.title,
    subtitle: d.subtitle || '',
    footerNote: d.footerNote || '',
    showLogo: d.showLogo === undefined ? true : Boolean(d.showLogo),
    showBrand: d.showBrand === undefined ? true : Boolean(d.showBrand),
    showSeal: d.showSeal === undefined ? true : Boolean(d.showSeal),
  };
}

function ColorField({ label, value, presets, onChange }) {
  return (
    <div className="sipad-field">
      <span>{label}</span>
      <div className="sipad-colors">
        {presets.map((c) => (
          <button
            key={c}
            type="button"
            className={`sipad-swatch ${value.toLowerCase() === c ? 'is-on' : ''}`}
            style={{ background: c }}
            aria-label={`Pilih warna ${c}`}
            aria-pressed={value.toLowerCase() === c}
            onClick={() => onChange(c)}
          />
        ))}
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} lainnya`} />
        <code>{value}</code>
      </div>
    </div>
  );
}

export default function SipCardDesignAdmin({ adminKey }) {
  const [venues, setVenues] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [bgDraft, setBgDraft] = useState(undefined); // undefined = tidak diubah, null = hapus, string = baru
  const [showGuides, setShowGuides] = useState(true);
  const [copySourceId, setCopySourceId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (signal) => {
    try {
      const res = await api.adminSipCards(adminKey, signal);
      setVenues(res.venues || []);
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message);
    }
  }, [adminKey]);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const active = useMemo(() => (venues || []).find((v) => v.id === activeId) || null, [venues, activeId]);

  const [capBusy, setCapBusy] = useState(false);
  const [capError, setCapError] = useState('');
  useEffect(() => { setCapError(''); }, [activeId]);

  /** Cap tersimpan langsung, terpisah dari desain kartu. image null = hapus. */
  async function saveCap(image) {
    setCapBusy(true);
    setCapError('');
    try {
      const res = await api.adminSaveVenueStamp(adminKey, active.id, image);
      setVenues((list) => list.map((v) => (v.id === res.venue.id ? { ...v, stampImageUrl: res.venue.stampImageUrl } : v)));
    } catch (err) {
      setCapError(err.message);
    } finally {
      setCapBusy(false);
    }
  }

  async function onCap(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const { dataUrl } = await toStampPng(file);
      await saveCap(dataUrl);
    } catch (err) {
      setCapError(err.message);
    }
  }

  useEffect(() => {
    if (!venues || !venues.length) return;
    if (!activeId || !venues.some((v) => v.id === activeId)) setActiveId(venues[0].id);
  }, [venues, activeId]);

  useEffect(() => {
    setDraft(active ? designOf(active) : null);
    setBgDraft(undefined);
    setCopySourceId('');
  }, [active]);

  useEffect(() => { setNotice(null); setError(null); }, [activeId]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const currentBg = bgDraft === undefined ? (active && active.sipCard ? active.sipCard.backgroundUrl : null) : bgDraft;
  const dirty = Boolean(active && draft) && (
    JSON.stringify(draft) !== JSON.stringify(designOf(active)) || bgDraft !== undefined
  );

  async function onBackground(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await toCardBackground(file);
      setBgDraft(dataUrl);
      set({ template: 'gambar' });
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  async function save() {
    if (!active || !draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = { design: draft };
      if (bgDraft !== undefined) payload.background = bgDraft;
      const res = await api.adminUpdateSipCard(adminKey, active.id, payload);
      setVenues((list) => list.map((v) => (v.id === res.venue.id ? res.venue : v)));
      setBgDraft(undefined);
      setNotice(res.message || 'Desain kartu tersimpan.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function applyToAll() {
    if (!venues || !venues.length || !draft) return;
    if (!window.confirm(`Terapkan pengaturan template & warna kartu ini ke seluruh ${venues.length} wisata terdaftar? Data penjelajah dari User & Orang Tua tetap tidak tersentuh.`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updatedList = [];
      for (const v of venues) {
        const payload = { design: { ...draft, subtitle: v.id === active?.id ? draft.subtitle : '' } };
        if (bgDraft !== undefined) payload.background = bgDraft;
        const res = await api.adminUpdateSipCard(adminKey, v.id, payload);
        updatedList.push(res.venue);
      }
      setVenues((list) => list.map((v) => updatedList.find((u) => u.id === v.id) || v));
      setBgDraft(undefined);
      setNotice(`Template desain kartu berhasil diterapkan ke ${updatedList.length} wisata.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleCopyFrom(sourceId) {
    setCopySourceId(sourceId);
    const src = (venues || []).find((v) => String(v.id) === String(sourceId));
    if (!src) return;
    setDraft({ ...designOf(src), subtitle: '' });
  }

  if (!venues) {
    return (
      <section className="card">
        {error ? <div className="alert alert-error">{error}</div> : <div className="skeleton" style={{ height: 320 }} />}
      </section>
    );
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <span className="chip chip-ok">Khusus Pengelola Desain · Admin Kidversa</span>
          <h2 className="card-title" style={{ marginTop: 6 }}>Template &amp; Studio Desain Kartu Surat Izin Petualang (SIP)</h2>
          <p className="card-desc">
            Kelola tampilan visual kartu SIP per wisata (ukuran standar ID <strong>85,6 × 54 mm / 1012 × 638 px</strong>).
            Bagian <strong>Nama Penjelajah, No. Surat Izin, dan Tanggal Kunjungan</strong> dikelola otomatis oleh sistem dari data User &amp; Orang Tua sehingga tidak diubah di studio desain ini.
          </p>
        </div>
        {active ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadTemplateSvg(active, draft)}>
              Unduh Template SVG (Figma/AI)
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadTemplatePng(active)}>
              Unduh Safe-Zone PNG (Canva)
            </button>
          </div>
        ) : null}
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-ok">{notice}</div> : null}

      {!venues.length ? (
        <p className="card-desc">Belum ada wisata terdaftar.</p>
      ) : (
        <div className="sipad">
          <div className="sipad-list" role="list" aria-label="Daftar wisata">
            {venues.map((v) => (
              <button
                key={v.id}
                type="button"
                role="listitem"
                className={`sipad-venue ${v.id === activeId ? 'is-on' : ''}`}
                onClick={() => setActiveId(v.id)}
                aria-current={v.id === activeId}
              >
                <SipCard design={v.sipCard} venueName={v.name} logoUrl={v.coverUrl || null} capUrl={v.stampImageUrl || null} holderName="Nama Anak" sipNo="SIP" visitDate={todayIso()} />
                <span>
                  <strong>{v.name}</strong>
                  <small>{[v.city, v.sipCard && v.sipCard.configured ? 'Desain khusus' : 'Desain bawaan'].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            ))}
          </div>

          {active && draft ? (
            <div className="sipad-editor">
              <div className="sipad-form">
                {venues.length > 1 ? (
                  <label className="sipad-field">
                    <span>Salin gaya desain dari wisata lain (opsional)</span>
                    <select className="select" value={copySourceId} onChange={(e) => handleCopyFrom(e.target.value)}>
                      <option value="">-- Pilih wisata sumber desain --</option>
                      {venues.filter((v) => v.id !== active.id).map((v) => (
                        <option key={`cp-${v.id}`} value={v.id}>{v.name} ({v.sipCard?.template || 'klasik'})</option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="sipad-field">
                  <span>Preset Tema Warna Cepat</span>
                  <div className="sipad-seg">
                    {SIP_COLOR_THEMES.map((theme) => (
                      <button
                        key={theme.label}
                        type="button"
                        className={draft.primary === theme.primary && draft.accent === theme.accent ? 'is-on' : ''}
                        onClick={() => set({ primary: theme.primary, accent: theme.accent, textTone: theme.textTone })}
                      >
                        <i className="sipad-theme-dot" style={{ background: theme.primary, borderColor: theme.accent }} aria-hidden="true" />
                        {theme.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sipad-field">
                  <span>Template Tata Letak Kartu</span>
                  <div className="sipad-seg">
                    {SIP_TEMPLATES.map((t) => (
                      <button key={t.key} type="button" className={draft.template === t.key ? 'is-on' : ''} aria-pressed={draft.template === t.key} onClick={() => set({ template: t.key })}>
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {draft.template === 'gambar' && !currentBg ? <small>Unggah latar 1012×638 px.</small> : null}
                  {draft.template === 'bingkai' || draft.template === 'kapsul' ? <small>Template ini memakai latar terang di area data anak, jadi teks otomatis berwarna gelap.</small> : null}
                </div>

                <div className="sipad-field">
                  <span>Pola Motif Permukaan</span>
                  <div className="sipad-seg">
                    {SIP_PATTERNS.map((pat) => (
                      <button key={pat.key} type="button" className={draft.pattern === pat.key ? 'is-on' : ''} onClick={() => set({ pattern: pat.key })}>
                        {pat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <ColorField label="Warna utama" value={draft.primary} presets={PRIMARY_PRESETS} onChange={(c) => set({ primary: c })} />
                <ColorField label="Warna aksen" value={draft.accent} presets={ACCENT_PRESETS} onChange={(c) => set({ accent: c })} />

                <div className="sipad-field">
                  <span>Warna teks kartu</span>
                  <div className="sipad-seg">
                    <button type="button" className={draft.textTone === 'light' ? 'is-on' : ''} onClick={() => set({ textTone: 'light' })}>Terang (Teks Putih)</button>
                    <button type="button" className={draft.textTone === 'dark' ? 'is-on' : ''} onClick={() => set({ textTone: 'dark' })}>Gelap (Teks Hitam)</button>
                  </div>
                </div>

                <label className="sipad-field">
                  <span>Judul kop kartu</span>
                  <input className="input" type="text" maxLength={40} value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Surat Izin Petualang" />
                </label>

                <label className="sipad-field">
                  <span>Label wisata / subjudul kop</span>
                  <input className="input" type="text" maxLength={60} value={draft.subtitle} onChange={(e) => set({ subtitle: e.target.value })} placeholder={active.name} />
                  <small>Kosongkan untuk memakai nama wisata resmi.</small>
                </label>

                <label className="sipad-field">
                  <span>Catatan kaki desain kartu (opsional)</span>
                  <input className="input" type="text" maxLength={45} value={draft.footerNote} onChange={(e) => set({ footerNote: e.target.value })} placeholder="Contoh: Resmi · Kidversa Eduventure" />
                </label>

                <div className="sipad-field">
                  <span>Cap</span>
                  <div className="sipad-cap">
                    {active.stampImageUrl ? <img src={api.publicAssetUrl(active.stampImageUrl)} alt={`Cap digital ${active.name}`} /> : <small>Belum ada cap</small>}
                    <label className="btn btn-ghost btn-sm sipad-cap-pick">
                      {capBusy ? 'Menyimpan...' : active.stampImageUrl ? 'Ganti cap' : 'Unggah cap'}
                      <input type="file" accept="image/png" disabled={capBusy} onChange={onCap} />
                    </label>
                    {active.stampImageUrl ? <button type="button" className="btn btn-ghost btn-sm" disabled={capBusy} onClick={() => window.confirm('Hapus cap?') && saveCap(null)}>Hapus</button> : null}
                  </div>
                  <small>PNG, berbeda dari gambar wisata. Muncul setelah anak berkunjung.</small>
                  {capError ? <div className="alert alert-error">{capError}</div> : null}
                </div>

                <div className="sipad-toggles">
                  <label>
                    <input type="checkbox" checked={draft.showLogo} onChange={(e) => set({ showLogo: e.target.checked })} />
                    <span>Gambar wisata</span>
                  </label>
                  <label>
                    <input type="checkbox" checked={draft.showBrand} onChange={(e) => set({ showBrand: e.target.checked })} />
                    <span>Logo Kidversa</span>
                  </label>
                  <label>
                    <input type="checkbox" checked={draft.showSeal} onChange={(e) => set({ showSeal: e.target.checked })} />
                    <span>Segel sah dekoratif</span>
                  </label>
                </div>

                <div className="sipad-field">
                  <span>Unggah Gambar Latar Custom (Hasil Desain Figma / Canva)</span>
                  <div className="sipad-bg">
                    <label className="btn btn-ghost btn-sm pp-file">
                      {currentBg ? 'Ganti gambar desain' : 'Unggah gambar desain'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onBackground} />
                    </label>
                    {currentBg ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setBgDraft(null); if (draft.template === 'gambar') set({ template: 'klasik' }); }}>
                        Hapus gambar
                      </button>
                    ) : null}
                  </div>
                  <small>Ukuran 1012 × 638 px.</small>
                </div>

                {draft.template === 'gambar' || currentBg ? (
                  <label className="sipad-field">
                    <span>Kontras lapisan overlay gambar ({draft.bgOverlay ?? 35}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={5}
                      value={draft.bgOverlay ?? 35}
                      onChange={(e) => set({ bgOverlay: Number(e.target.value) })}
                    />
                    <small>Atur agar nama dan nomor SIP tetap terbaca.</small>
                  </label>
                ) : null}

                <div className="sipad-actions">
                  <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={save}>
                    {busy ? 'Menyimpan...' : 'Simpan desain kartu'}
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={busy || !dirty} onClick={() => { setDraft(designOf(active)); setBgDraft(undefined); }}>
                    Batalkan perubahan
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setDraft({ ...SIP_DEFAULT_DESIGN, subtitle: '', backgroundUrl: undefined }); setBgDraft(currentBg ? null : undefined); }}>
                    Reset bawaan
                  </button>
                  {venues.length > 1 ? (
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={applyToAll}>
                      Terapkan ke semua wisata
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="sipad-preview">
                <div className="sipad-preview-bar">
                  <strong>Pratinjau Desain Kartu</strong>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} />
                    <span>Tampilkan zona data User/Orang Tua</span>
                  </label>
                </div>
                <SipCard
                  design={{ ...draft, backgroundUrl: currentBg }}
                  venueName={active.name}
                  logoUrl={active.coverUrl || null}
                  capUrl={active.stampImageUrl || null}
                  holderName="Alya Putri Ramadhani"
                  sipNo={`SIP/${active.code || 'KV'}/0001`}
                  visitDate={todayIso()}
                  showGuides={showGuides}
                />
                <div className="sipad-locked-info">
                  <strong>Bagian yang Tidak Dikelola Admin:</strong>
                  <p>
                    1) Nama Penjelajah, No. SIP, dan Tanggal Kunjungan (zona biru) terisi otomatis dari User / Orang Tua.<br />
                    2) Halaman belakang kartu SIP bersifat <strong>putih polos otomatis</strong> berisi badge wahana &amp; Badge Wisata (tanpa didesainkan Admin).
                  </p>
                </div>
                <div className="sipad-preview-bar" style={{ marginTop: 6 }}>
                  <strong>Halaman Belakang (Putih Polos · Tidak Didesain Admin)</strong>
                </div>
                <SipCard
                  side="back"
                  venueName={active.name}
                  holderName="Alya Putri Ramadhani"
                  sipNo={`SIP/${active.code || 'KV'}/0001`}
                  visitDate={todayIso()}
                  missions={[
                    { id: 1, name: 'Wahana 1', badgeName: 'Wahana 1', color: '#16a34a', done: true },
                    { id: 2, name: 'Wahana 2', badgeName: 'Wahana 2', color: '#0ea5e9', done: true },
                    { id: 3, name: 'Wahana 3', badgeName: 'Wahana 3', color: '#f59e0b', done: false },
                  ]}
                  badgeName={`Badge Wisata · ${active.name}`}
                  badgeColor={draft.primary || '#4e1d69'}
                  badgeEarned
                  badgeAt={todayIso()}
                  missionsDone={2}
                  missionsTotal={3}
                />
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
