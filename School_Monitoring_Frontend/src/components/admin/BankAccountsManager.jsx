import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/client.js';

const BANK_EMPTY = {
  code: '',
  bankName: '',
  accountNumber: '',
  accountHolder: 'PT Kidversa Edukasi Nusantara',
  branch: '',
  adminFee: 0,
  label: '',
  instructionsText: '',
  active: true,
};

/**
 * BankAccountsManager - CRUD Rekening Bank Resmi Admin.
 *
 * Rekening bank yang dikelola di sini menjadi satu-satunya pilihan pembayaran
 * bagi Member Guru dan Merchandise Guru.
 */
export default function BankAccountsManager({ adminKey, onUpdated }) {
  const [accounts, setAccounts] = useState([]);
  const [form, setForm] = useState(null);
  const [editingCode, setEditingCode] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const notify = useCallback((msg) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  }, []);

  const load = useCallback(async () => {
    if (!adminKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminBankAccounts(adminKey);
      setAccounts(res.bankAccounts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setError(null);
    setEditingCode(null);
    setForm({ ...BANK_EMPTY });
  }

  function openEdit(acc) {
    setError(null);
    setEditingCode(acc.code);
    setForm({
      code: acc.code,
      bankName: acc.bankName || acc.label || '',
      accountNumber: acc.accountNumber || acc.prefix || '',
      accountHolder: acc.accountHolder || 'PT Kidversa Edukasi Nusantara',
      branch: acc.branch || '',
      adminFee: Number(acc.adminFee) || 0,
      label: acc.label || '',
      instructionsText: (acc.instructions || []).join('\n'),
      active: Boolean(acc.active),
    });
  }

  async function saveAccount(event) {
    event.preventDefault();
    if (!form) return;
    setBusy('save');
    setError(null);
    try {
      const payload = {
        code: form.code.trim() || undefined,
        bankName: form.bankName.trim(),
        accountNumber: form.accountNumber.trim(),
        accountHolder: form.accountHolder.trim(),
        branch: form.branch.trim(),
        adminFee: Math.max(0, Number(form.adminFee) || 0),
        label: form.label.trim() || `Transfer ${form.bankName.trim()} (Rekening Resmi)`,
        instructions: form.instructionsText,
        active: Boolean(form.active),
      };
      const res = editingCode
        ? await api.adminUpdateBankAccount(adminKey, editingCode, payload)
        : await api.adminCreateBankAccount(adminKey, payload);
      setAccounts(res.bankAccounts || []);
      notify(res.message || 'Rekening bank tersimpan.');
      setForm(null);
      setEditingCode(null);
      if (onUpdated) onUpdated(res.bankAccounts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function toggleActive(acc) {
    setBusy(`tgl-${acc.code}`);
    setError(null);
    try {
      const res = await api.adminUpdateBankAccount(adminKey, acc.code, {
        bankName: acc.bankName,
        accountNumber: acc.accountNumber,
        accountHolder: acc.accountHolder,
        branch: acc.branch,
        adminFee: acc.adminFee,
        label: acc.label,
        instructions: acc.instructions,
        active: !acc.active,
      });
      setAccounts(res.bankAccounts || []);
      notify(res.message);
      if (onUpdated) onUpdated(res.bankAccounts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function removeAccount(acc) {
    if (!window.confirm(`Hapus rekening ${acc.bankName} (${acc.accountNumber})?`)) return;
    setBusy(`del-${acc.code}`);
    setError(null);
    try {
      const res = await api.adminDeleteBankAccount(adminKey, acc.code);
      setAccounts(res.bankAccounts || []);
      notify(res.message);
      if (onUpdated) onUpdated(res.bankAccounts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Kelola Rekening Bank Resmi Kidversa</h2>
          <p className="card-desc">
            Tempat wisata tidak mengelola rekening bank. Daftar rekening di bawah menjadi <strong>satu-satunya rekening masuk</strong> bagi seluruh tiket wisata, paket Pro sekolah, Member Guru, pelatihan fasilitator, dan Toko Kidversa.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load} disabled={loading}>
            Muat Ulang
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
            Tambah Rekening Bank
          </button>
        </div>
      </div>

      {error ? <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div> : null}
      {notice ? <div className="alert alert-ok" style={{ marginTop: 10 }}>{notice}</div> : null}

      {form ? (
        <form className="vm-form" style={{ marginTop: 14, marginBottom: 14 }} onSubmit={saveAccount}>
          <div className="vm-form-grid">
            <label className="field">
              <span className="label">Nama Bank *</span>
              <input
                className="input"
                required
                placeholder="Mis. Bank BCA / Bank BRI / Bank Mandiri / Bank BJB"
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Nomor Rekening *</span>
              <input
                className="input"
                required
                placeholder="Contoh: 7750812345"
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Atas Nama Pemilik Rekening *</span>
              <input
                className="input"
                required
                value={form.accountHolder}
                onChange={(e) => setForm({ ...form, accountHolder: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Cabang Bank (Opsional)</span>
              <input
                className="input"
                placeholder="Mis. KCU Bandung"
                value={form.branch}
                onChange={(e) => setForm({ ...form, branch: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Label Tampilan di Checkout</span>
              <input
                className="input"
                placeholder="Otomatis jika dikosongkan"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="label">Biaya Admin Tambahan (Rp)</span>
              <input
                className="input"
                type="number"
                min="0"
                step="500"
                value={form.adminFee}
                onChange={(e) => setForm({ ...form, adminFee: e.target.value })}
              />
            </label>
          </div>
          <label className="field">
            <span className="label">Panduan Transfer (1 baris = 1 langkah, opsional)</span>
            <textarea
              className="textarea"
              rows={2}
              value={form.instructionsText}
              onChange={(e) => setForm({ ...form, instructionsText: e.target.value })}
              placeholder="Buka m-banking atau ATM, transfer ke nomor rekening di atas, lalu unggah bukti transfer."
            />
          </label>
          <label className="vm-check">
            <input
              type="checkbox"
              checked={Boolean(form.active)}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            <span>Aktif dan ditampilkan ke Guru &amp; Member</span>
          </label>
          <div className="vm-form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Batal</button>
            <button type="submit" className="btn btn-primary" disabled={busy === 'save'}>
              {editingCode ? 'Simpan Perubahan Rekening' : 'Tambah Rekening Resmi'}
            </button>
          </div>
        </form>
      ) : null}

      {accounts.length > 0 ? (
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama Bank</th>
                <th>Nomor Rekening</th>
                <th>Atas Nama</th>
                <th>Cabang &amp; Biaya Admin</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc) => (
                <tr key={acc.code}>
                  <td><span className="vm-code">{acc.code}</span></td>
                  <td><strong>{acc.bankName || acc.label}</strong></td>
                  <td style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontWeight: 700 }}>{acc.accountNumber}</td>
                  <td>{acc.accountHolder}</td>
                  <td>
                    {acc.branch || 'Semua cabang'}
                    <div className="vm-muted" style={{ fontSize: 12 }}>
                      Admin: {Number(acc.adminFee) > 0 ? `Rp ${Number(acc.adminFee).toLocaleString('id-ID')}` : 'Gratis (Rp 0)'}
                    </div>
                  </td>
                  <td>
                    <span className={`chip ${acc.active ? 'chip-ok' : 'chip-danger'}`}>
                      {acc.active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(acc)}>Ubah</button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy === `tgl-${acc.code}`} onClick={() => toggleActive(acc)}>
                      {acc.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy === `del-${acc.code}`} onClick={() => removeAccount(acc)}>
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !loading ? <div className="empty" style={{ marginTop: 12 }}>Belum ada rekening bank terdaftar. Klik Tambah Rekening Bank.</div> : null
      )}
    </section>
  );
}
