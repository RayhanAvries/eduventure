import React, { useEffect, useState } from 'react';

const COMMON_BANKS = ['Bank BCA', 'Bank BRI', 'Bank Mandiri', 'Bank BNI', 'Bank BJB', 'Bank BSI'];

/**
 * PayoutBankAccountCard - Form Nomor Rekening Pribadi Guru
 * untuk pencairan honor penugasan Kidversa School Visit & Wisata Edukasi.
 */
export default function PayoutBankAccountCard({
  bankName = '',
  accountNumber = '',
  accountHolder = '',
  defaultHolder = '',
  saving = false,
  onSave,
}) {
  const [form, setForm] = useState({
    bankName: bankName || '',
    accountNumber: accountNumber || '',
    accountHolder: accountHolder || defaultHolder || '',
  });

  useEffect(() => {
    setForm({
      bankName: bankName || '',
      accountNumber: accountNumber || '',
      accountHolder: accountHolder || defaultHolder || '',
    });
  }, [bankName, accountNumber, accountHolder, defaultHolder]);

  const isComplete = Boolean(
    String(bankName || '').trim()
    && String(accountNumber || '').trim().length >= 5
    && String(accountHolder || '').trim().length >= 3
  );

  async function handleSubmit(event) {
    event.preventDefault();
    if (!onSave) return;
    await onSave({
      payout_bank_name: form.bankName.trim(),
      payout_account_number: form.accountNumber.trim(),
      payout_account_holder: form.accountHolder.trim(),
    });
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Rekening Bank Penerimaan Honor</h2>
          <p className="card-desc">
            Isi nomor rekening pribadi Anda untuk menerima pencairan <strong>honor penugasan</strong> saat Anda ditempatkan di wisata edukasi atau memandu School Visit Kidversa.
          </p>
        </div>
        <span className={`chip ${isComplete ? 'chip-ok' : 'chip-warn'}`}>
          {isComplete ? 'Rekening Honor Lengkap' : 'Belum Dilengkapi'}
        </span>
      </div>

      <form onSubmit={handleSubmit} style={{ marginTop: 12 }}>
        <div className="field">
          <label className="label">Nama Bank Tujuan Honor *</label>
          <input
            className="input"
            required
            placeholder="Mis. Bank BCA / Bank BRI / Bank Mandiri"
            value={form.bankName}
            onChange={(e) => setForm((prev) => ({ ...prev, bankName: e.target.value }))}
          />
          <div className="quick-bank-chips">
            {COMMON_BANKS.map((bank) => (
              <button
                key={bank}
                type="button"
                className={`chip ${form.bankName === bank ? 'chip-ok' : 'chip-muted'}`}
                style={{ cursor: 'pointer', border: 'none' }}
                onClick={() => setForm((prev) => ({ ...prev, bankName: bank }))}
              >
                {bank}
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label className="label">Nomor Rekening Penerima *</label>
            <input
              className="input"
              required
              minLength={5}
              placeholder="Contoh: 7750812345"
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontWeight: 700 }}
              value={form.accountNumber}
              onChange={(e) => setForm((prev) => ({ ...prev, accountNumber: e.target.value }))}
            />
          </div>
          <div className="field">
            <label className="label">Atas Nama Pemilik Rekening *</label>
            <input
              className="input"
              required
              minLength={3}
              placeholder="Sesuai buku tabungan"
              value={form.accountHolder}
              onChange={(e) => setForm((prev) => ({ ...prev, accountHolder: e.target.value }))}
            />
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? 'Menyimpan...' : 'Simpan Rekening Honor'}
        </button>
      </form>
    </section>
  );
}
