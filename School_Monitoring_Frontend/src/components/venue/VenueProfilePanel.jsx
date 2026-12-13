import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';
import VenueStampEditor from './VenueStampEditor.jsx';
import PhotoboothFrameEditor from './PhotoboothFrameEditor.jsx';
import AddressFields, { EMPTY_ADDRESS } from '../common/AddressFields.jsx';

/** Foto sampul: dipotong tengah ke rasio 3:4 (tegak), 600 x 800 px JPEG. */
function shrinkImage(file, outW = 600, outH = 800) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const sw = img.naturalWidth;
      const sh = img.naturalHeight;
      // Ambil area 3:4 terbesar di tengah foto.
      let cw = sw;
      let ch = (sw * 4) / 3;
      if (ch > sh) { ch = sh; cw = (sh * 3) / 4; }
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      canvas.getContext('2d').drawImage(img, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, outW, outH);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak dapat dibaca.')); };
    img.src = url;
  });
}

/**
 * VenueProfilePanel - profil wisata yang tampil pada halaman guru.
 */
export default function VenueProfilePanel({ notify, onChanged, mode = 'admin' }) {
  // mode 'admin': pengelola wisata (pemilik) mengubah profil wisatanya. mode 'account': ganti kata sandi.
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ old: '', next: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState(null);
  // Status simpan langsung untuk foto sampul & photobooth (tampil di dekat tombolnya).
  const [coverStatus, setCoverStatus] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.venueProfile();
      const venue = data.venue;
      setForm({
        code: venue.code,
        status: venue.status,
        name: venue.name,
        kind: venue.kind || 'Eduwisata',
        city: venue.city || '',
        province: venue.province || '',
        address: venue.address || '',
        // Data lama tanpa alamat terstruktur: isi provinsi/kota yang sudah ada,
        // alamat teks lama dipakai sebagai baris jalan agar tidak hilang.
        addressParts: venue.addressParts && venue.addressParts.city
          ? { ...EMPTY_ADDRESS, ...venue.addressParts }
          : {
            ...EMPTY_ADDRESS,
            province: venue.province || '',
            city: venue.city || '',
            street: venue.address || '',
          },
        description: venue.description || '',
        whatsapp: venue.whatsapp || '',
        email: venue.email || '',
        bankName: venue.bankName || '',
        bankAccountNumber: venue.bankAccountNumber || '',
        bankAccountHolder: venue.bankAccountHolder || '',
        allowOnsitePayment: venue.allowOnsitePayment !== false,
        hasPhotobooth: Boolean(venue.hasPhotobooth),
        photoboothFrameUrl: venue.photoboothFrameUrl || null,
        stampImageUrl: venue.stampImageUrl || null,
        coverImage: venue.coverImage || '',
        managedByKidversa: Boolean(venue.managedByKidversa),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await api.venueUpdateProfile({
        name: form.name,
        kind: form.kind,
        city: form.city,
        province: form.province,
        address: form.address,
        address_parts: form.addressParts,
        description: form.description,
        whatsapp: form.whatsapp,
        email: form.email,
        bank_name: form.bankName,
        bank_account_number: form.bankAccountNumber,
        bank_account_holder: form.bankAccountHolder,
        allow_onsite_payment: form.allowOnsitePayment,
        cover_image: form.coverImage,
      });
      notify('Profil wisata tersimpan.');
      await load();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Simpan foto sampul langsung, tanpa menunggu tombol Simpan Profil. */
  async function saveTicketSetting(patch, okMessage) {
    setCoverStatus({ tone: 'info', text: 'Menyimpan...' });
    try {
      const data = await api.venueUpdateProfile(patch);
      const venue = data && data.venue ? data.venue : null;
      setForm((prev) => ({
        ...prev,
        coverImage: venue ? venue.coverImage || '' : (patch.cover_image ?? prev.coverImage),
        hasPhotobooth: venue ? Boolean(venue.hasPhotobooth) : prev.hasPhotobooth,
      }));
      setCoverStatus({ tone: 'ok', text: okMessage });
      onChanged();
    } catch (err) {
      setCoverStatus({ tone: 'error', text: err.message });
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setPasswordBusy(true);
    setPasswordError(null);
    try {
      await api.venueChangePassword({
        old_password: passwordForm.old,
        new_password: passwordForm.next,
      });
      setPasswordForm({ old: '', next: '' });
      notify('Kata sandi berhasil diubah.');
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setPasswordBusy(false);
    }
  }

  if (loading || !form) {
    return (
      <section className="card">
        <div className="skeleton" style={{ width: '40%', height: 16 }} />
        <div className="skeleton" />
      </section>
    );
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{mode === 'account' ? form.name || 'Akun Wisata' : 'Profil Wisata'}</h2>
          <p className="card-desc">{mode === 'account'
            ? 'Jadwal, program, dan harga tiket diatur Admin Kidversa. Profil wisata Anda ubah sendiri di menu Profil Wisata.'
            : 'Informasi ini tampil saat User memilih wisata ini.'}</p>
        </div>
        <div className="vm-profile-badges">
          <span className="chip">{form.code}</span>
          <span className={`chip ${form.status === 'active' ? 'chip-ok' : 'chip-danger'}`}>
            {form.status === 'active' ? 'Aktif' : 'Ditangguhkan'}
          </span>
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {mode !== 'account' ? (
      <form className="vm-form" onSubmit={submit}>
        <div className="vm-form-grid">
          <label className="field">
            <span className="label">Nama wisata</span>
            <input
              className="input"
              value={form.name}
              required
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="label">Jenis wisata</span>
            <input
              className="input"
              value={form.kind}
              placeholder="Eduwisata Kesiapsiagaan"
              onChange={(event) => setForm({ ...form, kind: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="label">WhatsApp pengelola</span>
            <input
              className="input"
              value={form.whatsapp}
              placeholder="08xxxxxxxxxx"
              onChange={(event) => setForm({ ...form, whatsapp: event.target.value })}
            />
          </label>
          <label className="field">
            <span className="label">Email wisata</span>
            <input
              className="input"
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
          </label>
        </div>

        <fieldset className="auth-fieldset">
          <legend className="label">Alamat wisata</legend>
          <AddressFields
            idPrefix="vp-addr"
            compact
            streetLabel="Jalan dan nomor lokasi wisata"
            value={form.addressParts}
            onChange={(parts, fullText) => setForm((prev) => ({
              ...prev,
              addressParts: parts,
              city: parts.city,
              province: parts.province,
              address: fullText,
            }))}
          />
        </fieldset>

        <div className="pay-settings vm-ticket-settings">
          <h3>Tiket pengunjung umum</h3>
          <p className="card-desc">
            Tampil di peta halaman utama.
          </p>
          <div className="vm-cover">
            <div className="vm-cover-preview">
              {form.coverImage ? <img src={form.coverImage} alt="Foto sampul wisata" /> : <span>Belum ada foto</span>}
            </div>
            <div className="vm-cover-actions">
              <label className="btn btn-ghost btn-sm">
                {form.coverImage ? 'Ganti foto sampul' : 'Pilih foto sampul'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async (event) => {
                    const file = event.target.files && event.target.files[0];
                    event.target.value = '';
                    if (!file) return;
                    let dataUrl;
                    try {
                      dataUrl = await shrinkImage(file);
                    } catch (err) {
                      setCoverStatus({ tone: 'error', text: 'Gambar tidak dapat dibaca. Gunakan foto JPG, PNG, atau WEBP.' });
                      return;
                    }
                    setForm((prev) => ({ ...prev, coverImage: dataUrl }));
                    await saveTicketSetting({ cover_image: dataUrl }, 'Foto sampul tersimpan dan sudah tampil di peta.');
                  }}
                />
              </label>
              {form.coverImage ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => saveTicketSetting({ cover_image: '' }, 'Foto sampul dihapus.')}
                >
                  Hapus foto
                </button>
              ) : null}
              <p className="hint">Ukuran sampul 3:4 (tegak). Foto dipotong tengah otomatis dan langsung tersimpan.</p>
              {coverStatus ? (
                <div className={`alert ${coverStatus.tone === 'error' ? 'alert-error' : coverStatus.tone === 'ok' ? 'alert-ok' : 'alert-info'}`} role="status" style={{ margin: 0 }}>
                  {coverStatus.text}
                </div>
              ) : null}
            </div>
          </div>
          <p className="hint">
            <strong>Photobooth: {form.hasPhotobooth ? 'aktif' : 'belum aktif'}.</strong> Diaktifkan oleh Admin Kidversa dan
            dijalankan fasilitator. Foto masuk ke Eduventure Journey Digital anak yang dipilih.
          </p>
          {form.hasPhotobooth ? <PhotoboothFrameEditor frameUrl={form.photoboothFrameUrl} onChanged={onChanged} /> : null}
          <p className="hint">
            Pembayaran tiket dikelola Kidversa.
          </p>
        </div>

        <div className="pay-settings vm-stamp-settings">
          <h3>Cap Wisata</h3>
          <VenueStampEditor stampUrl={form.stampImageUrl} onChanged={onChanged} />
        </div>

        <label className="field">
          <span className="label">Deskripsi singkat</span>
          <textarea
            className="textarea"
            rows={4}
            value={form.description}
            placeholder="Ringkasan kegiatan yang ditawarkan kepada sekolah."
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        </label>

        <div className="pay-settings">
          <h3>Pengelolaan Keuangan Terpusat Kidversa</h3>
          <p className="card-desc">
            Dana tiket masuk ke rekening Kidversa.
          </p>
        </div>

        <div className="vm-form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Menyimpan...' : 'Simpan Profil'}
          </button>
        </div>
      </form>
      ) : null}

      {mode !== 'admin' ? (
      <div className="vm-security">
        <h3>Keamanan Akun</h3>
        <p className="card-desc">Ubah kata sandi akun pengelola yang sedang digunakan.</p>
        {passwordError ? <div className="alert alert-error">{passwordError}</div> : null}
        <form className="vm-form" onSubmit={changePassword}>
          <div className="vm-form-grid">
            <label className="field">
              <span className="label">Kata sandi lama</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                required
                value={passwordForm.old}
                onChange={(event) => setPasswordForm({ ...passwordForm, old: event.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Kata sandi baru</span>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={passwordForm.next}
                onChange={(event) => setPasswordForm({ ...passwordForm, next: event.target.value })}
              />
            </label>
          </div>
          <div className="vm-form-actions">
            <button type="submit" className="btn btn-ghost" disabled={passwordBusy}>
              {passwordBusy ? 'Menyimpan...' : 'Ubah Kata Sandi'}
            </button>
          </div>
        </form>
      </div>
      ) : null}
    </section>
  );
}
